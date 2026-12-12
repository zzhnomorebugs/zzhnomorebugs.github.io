// Run with: node --test tests/test_incomplete_mask_sampler.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const window = {};
const script = path.join(__dirname, '../assets/js/incomplete-mask-sampler.js');
vm.runInNewContext(fs.readFileSync(script, 'utf8'), { window });
const guided = window.incompleteMaskExample();
const { unguided, initial, cols, rows, observed, anchors } = guided;
const pair = [338, 368]; // Column 9, rows 12 and 13 of the Black Sea grid.
const sigmoid = z => 1 / (1 + Math.exp(-z));
const initialLogit = initial.map(p => Math.log(p / (1 - p)));

function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be close to ${expected}`);
}

test('the comparison reuses one noise draw, predictor and schedule', () => {
  assert.deepEqual(guided, window.incompleteMaskExample());
  assert.equal(cols, 30);
  assert.equal(rows, 18);
  assert.equal(initial.length, rows * cols);
  assert.equal(guided.steps.length, 7);
  assert.equal(unguided.steps.length, 7);
  assert.deepEqual(guided.steps[0].prediction, unguided.steps[0].prediction);
  assert.deepEqual(guided.steps[0].baseLogit, unguided.steps[0].baseLogit);
  assert.notDeepEqual(guided.steps[1].prediction, unguided.steps[1].prediction);
  for (const step of unguided.steps) {
    assert.ok(step.gradient.every(x => x === 0));
    assert.deepEqual(step.baseLogit, step.guidedLogit);
  }
});

// Independent evaluation of the fixed spatial filter at one output cell.
function predict(latent, i, time) {
  const x = i % cols, y = Math.floor(i / cols);
  let weight = 0, sum = 0;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      if (x + dx < 0 || x + dx >= cols || y + dy < 0 || y + dy >= rows) continue;
      const w = Math.exp(-0.5 * ((dx / 1.75) ** 2 + (dy / 1.1) ** 2));
      weight += w;
      sum += w * latent[i + dx + cols * dy];
    }
  }
  return sigmoid(3.9 * sum / weight + 3.4 - 3.8 * time);
}

test('guidance follows the negative gradient of full-grid mean cross-entropy', () => {
  function lossAt(i, perturbation) {
    const latent = initialLogit.slice();
    latent[i] += perturbation;
    return anchors.reduce((sum, y, j) => {
      const p = predict(latent, j, 1);
      return sum - Math.log(y ? p : 1 - p);
    }, 0) / anchors.length;
  }
  const h = 1e-4;
  for (const i of [0, ...pair]) {
    const slope = (lossAt(i, h) - lossAt(i, -h)) / (2 * h);
    near(guided.steps[0].gradient[i], -90 * slope, 1e-8);
  }
});

test('each corrected logit feeds the next prediction, then decoding uses its final sign', () => {
  for (const { steps, generated } of [guided, unguided]) {
    let input = initialLogit;
    steps.forEach((step, j) => {
      for (const i of [0, ...pair]) {
        near(step.prediction[i], predict(input, i, 1 - j / steps.length));
      }
      step.baseLogit.forEach((z, i) => {
        near(step.guidedLogit[i], z + step.gradient[i]);
        near(step.base[i], sigmoid(z));
        near(step.guided[i], sigmoid(z + step.gradient[i]));
      });
      input = step.guidedLogit;
    });
    assert.deepEqual(generated, input.map(z => Number(z > 0)));
  }
});

test('anchors are soft constraints and the two masks split only measured cells', () => {
  assert.ok(anchors.every((y, i) => !y || observed[i]));
  assert.equal(observed.filter(Boolean).length, 169);
  assert.equal(anchors.filter(Boolean).length, 80);
  assert.ok(pair.every(i => anchors[i] === 1));
  assert.deepEqual(pair.map(i => unguided.generated[i]), [0, 0]);
  assert.deepEqual(pair.map(i => guided.generated[i]), [0, 1]);
  assert.equal(anchors.filter((y, i) => y && guided.generated[i]).length, 48);
  function counts({ generated }) {
    const context = observed.filter((m, i) => m && generated[i]).length;
    const query = observed.filter((m, i) => m && !generated[i]).length;
    const outside = generated.filter((g, i) => g && !observed[i]).length;
    return { total: generated.filter(Boolean).length, context, query, outside };
  }
  assert.deepEqual(counts(unguided), { total: 389, context: 133, query: 36, outside: 256 });
  assert.deepEqual(counts(guided), { total: 119, context: 101, query: 68, outside: 18 });
});
