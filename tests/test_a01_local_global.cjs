const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  size, width, stride, windows, target, inUnion, reconstruct, example
} = require('../assets/js/incomplete-local-global.js');

const { full, reduced, removed } = example();
const mean = values => values.reduce((sum, v) => sum + v, 0) / values.length;
function close(actual, expected, i) {
  assert.ok(Math.abs(actual - expected) < 1e-12, `cell ${i}: expected ${expected}, got ${actual}`);
}

// Build the expected membership by stamping each footprint on an empty field.
const membership = Array.from({ length: size * size }, () => []);
for (let k = 0; k < 9; k++) {
  const start = 16 * (k % 3 + size * Math.floor(k / 3));
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) membership[start + y * size + x].push(k + 1);
  }
}

test('A01 averages only the patches covering each corner, edge and interior cell', () => {
  assert.deepEqual([size, width, stride, windows.length], [64, 32, 16, 9]);
  assert.equal(full.context[target], null);
  assert.equal(membership[target].length, 4);
  for (const { votes, count, prior } of [full, reduced]) {
    membership.forEach((ids, i) => {
      assert.deepEqual(votes[i].map(v => v.id), ids);
      assert.equal(count[i], ids.length);
      close(prior[i], mean(votes[i].map(v => v.value)), i);
    });
  }
});

test('A01 preserves the direct distance weights at every patch offset', () => {
  const edge = v => v % stride === 0 || v % stride === stride - 1;
  const context = membership.map((_, i) => {
    const x = i % size, y = Math.floor(i / size);
    return edge(x) && edge(y) ? { noisy: (x + 3 * y) / 256 } : null;
  });
  const { votes } = reconstruct(context);
  for (const { id } of windows) {
    const cells = membership.flatMap((ids, i) => ids.includes(id) ? [i] : []);
    const samples = cells.filter(i => context[i]);
    for (const i of cells) {
      let sum = 0, norm = 0;
      for (const j of samples) {
        const dx = i % size - j % size, dy = Math.floor(i / size) - Math.floor(j / size);
        const weight = 1 / (36 + dx ** 2 + dy ** 2);
        sum += context[j].noisy * weight;
        norm += weight;
      }
      assert.equal(votes[i].find(v => v.id === id).value, Math.round(100 * (sum / norm)) / 100);
    }
  }
});

test('A01 compares only visible noisy values and uses four neighbors without row wrap', () => {
  for (const { context, prior, discrepancy, boundary } of [full, reduced]) {
    context.forEach((m, i) => {
      const adjacent = [i - size, i + size, i - 1, i + 1]
        .filter(j => context[j] && Math.abs(i % size - j % size) <= 1)
        .map(j => context[j].noisy);
      close(discrepancy[i], m ? Math.abs(m.noisy - prior[i]) : 0, i);
      close(boundary[i], !m && adjacent.length ? Math.abs(mean(adjacent) - prior[i]) : 0, i);
    });
  }
});

test('A01 adds the illustrative residual before restoring exact measurements', () => {
  for (const { context, prior, residual, prediction, output } of [full, reduced]) {
    const globalMean = mean(context.filter(Boolean).map(m => m.noisy));
    context.forEach((m, i) => {
      close(residual[i], Math.round(100 * ((globalMean - prior[i]) / 2)) / 100, i);
      close(prediction[i], prior[i] + residual[i], i);
      assert.equal(output[i], m ? m.value : prediction[i]);
    });
  }
});

test('A01 removes a strict subset of distant observations and recomputes both paths', () => {
  let distant = 0, deleted = 0;
  full.context.forEach((m, i) => {
    const local = membership[i].some(id => membership[target].includes(id));
    assert.equal(inUnion(i), local);
    if (m && !local) distant++;
    if (removed[i]) {
      assert.ok(m && !local);
      deleted++;
    }
    assert.deepEqual(reduced.context[i], removed[i] ? null : m);
  });
  assert.ok(deleted > 0 && deleted < distant);
  assert.deepEqual(full.votes[target], reduced.votes[target]);
  assert.equal(full.prior[target], reduced.prior[target]);
  assert.notEqual(full.prediction[target], reduced.prediction[target]);
  assert.ok(full.prior.some((v, i) => v !== reduced.prior[i]));

  // Also perturb distant inputs without deleting them to check locality independently.
  const changed = reconstruct(full.context.map((m, i) =>
    m && !inUnion(i) ? { ...m, noisy: m.noisy + 0.5 } : m));
  assert.deepEqual(changed.votes[target], full.votes[target]);
  assert.notEqual(changed.prediction[target], full.prediction[target]);
});
