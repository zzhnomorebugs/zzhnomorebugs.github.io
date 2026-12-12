const test = require("node:test");
const assert = require("node:assert/strict");
const { softmax, sparsemax, scoresAt, simplexPoint } = require("../assets/js/dns-projection.js");

function close(a, b) {
  assert.ok(Math.abs(a - b) < 1e-12, a + " != " + b);
}

test("Both mappings normalize the same scores; only sparsemax can drop a source", () => {
  const scores = [0.5, 0.1, -0.4];
  const dense = softmax(scores);
  close(dense[0] / dense[1], Math.exp(0.4));
  close(dense[1] / dense[2], Math.exp(0.5));
  sparsemax(scores).forEach((w, i) => close(w, [0.7, 0.3, 0][i]));
  assert.equal(sparsemax([0.3, 0.1, -0.3])[2], 0);
  assert.deepEqual(sparsemax([0.6, -0.4, -0.4]), [1, 0, 0]);
  for (const map of [softmax, sparsemax]) {
    const shifted = map(scores.map(s => s + 1000));
    map(scores).forEach((w, i) => close(w, shifted[i]));
  }
});

test("The projection stays on the simplex for arbitrary slider combinations", () => {
  for (let i = -5; i <= 5; ++i) {
    for (let j = -5; j <= 5; ++j) {
      for (let k = -5; k <= 5; ++k) {
        const scores = [i, j, k].map(x => x * 0.3);
        const p = sparsemax(scores), q = softmax(scores);
        assert.ok(p.every(w => w >= 0) && q.every(w => w > 0));
        close(p[0] + p[1] + p[2], 1);
        close(q[0] + q[1] + q[2], 1);
        const threshold = Math.max(...scores) - Math.max(...p);
        p.forEach((w, n) => close(w, Math.max(0, scores[n] - threshold)));
        sparsemax(p).forEach((w, n) => close(w, p[n]));
      }
    }
  }
});

test("Playback visits an edge and a vertex and then restores all three links", () => {
  const support = t => sparsemax(scoresAt(t)).map(w => w > 0);
  assert.deepEqual(scoresAt(0), [0, 0, 0]);
  assert.deepEqual(support(10), [true, true, true]);
  assert.deepEqual(support(13), [true, true, false]);
  assert.deepEqual(support(18), [true, false, false]);
  assert.deepEqual(support(25), [true, true, true]);
  assert.deepEqual(scoresAt(30), scoresAt(0));
  for (let i = 0; i <= 900; i++) {
    const scores = scoresAt(i / 30);
    assert.ok(scores.every(s => s >= -1.5 && s <= 1.5));
    assert.ok(softmax(scores).every(w => w > 0));
  }
});

test("Each plotted point reconstructs the row shown by the three arrows", () => {
  for (const map of [softmax, sparsemax]) {
    for (let i = 0; i <= 900; i++) {
      const row = map(scoresAt(i / 30));
      const [x, y] = simplexPoint(row);
      // Perpendicular distance to the opposite side as a fraction of the altitude.
      const h = 100 * Math.sqrt(3);
      close((h + y - Math.sqrt(3) * x) / (2 * h), row[0]);
      close((h - y) / h, row[1]);
      close((Math.sqrt(3) * x + y - h) / (2 * h), row[2]);
    }
  }
});
