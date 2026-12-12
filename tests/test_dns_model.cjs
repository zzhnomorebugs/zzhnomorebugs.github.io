const { test } = require('node:test');
const assert = require('node:assert/strict');
const { example, spline, weightsAt } = require('../assets/js/dns-model.js');
const { simulate, steps } = require('../assets/js/dns-orbits.js');

test('Each printed row is reproduced at its original time and varies continuously between frames', () => {
  const selected = [
    [5, [.020, .755, .225]], [7, [.374, .460, .166]],
    [8, [.742, .165, .093]], [12, [.034, .801, .165]]
  ];
  for (const [t, row] of selected) {
    weightsAt(t).slice(3, 6).forEach((v, i) => assert.ok(Math.abs(v - row[i]) < 1e-12));
  }
  for (let i = 5; i < 12; i++) {
    const a = weightsAt(i), b = weightsAt(i + 1), mid = weightsAt(i + .5);
    mid.forEach((v, j) => assert.ok(v >= 0 && Math.abs(v - (a[j] + b[j]) / 2) < 1e-12));
    for (const offset of [0, 3, 6]) {
      const sum = mid.slice(offset, offset + 3).reduce((x, y) => x + y);
      assert.ok(Math.abs(sum - 1) < .00101); // rounded case data
    }
  }
});

test('The illustrative spline passes through irregular samples and the same field drives all states', () => {
  const indices = [0, 1, 3, 4, 6, 7];
  const times = indices.map(i => i / 7);
  const sim = simulate();
  const observations = indices.map(i => sim[i * steps].flat());
  for (let j = 0; j < 9; j++) {
    const path = spline(times, observations.map(row => row[j]));
    times.forEach((t, i) => assert.equal(path(t), observations[i][j]));
  }
  const frames = example({ times, observations });
  frames.slice(1).forEach(({ x, z }, k) => {
    const prev = frames[k];
    for (let i = 0; i < 3; i++) {
      const row = prev.A.slice(3 * i, 3 * i + 3);
      assert.ok(row.every(v => v > 0) && Math.abs(row.reduce((a,b) => a + b) - 1) < 1e-12);
      const read = row.reduce((a, v, j) => a + v * prev.z[j], 0);
      const dz = (1 + .6 * Math.tanh(read)) * (x[i] - prev.x[i]);
      assert.ok(Math.abs(z[i] - prev.z[i] - dz) < 1e-12);
    }
  });
});
