const assert = require('node:assert/strict');
const { test } = require('node:test');
const { edgeUpdate, example } = require('../assets/js/se3-edge-example.js');

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} should be close to ${expected}`);
}

function checkUpdate(points, result, expected) {
  const { displacements, positions, distances } = result;
  for (let k = 0; k < 3; k++) {
    near(displacements.reduce((sum, dx) => sum + dx[k], 0), 0);
  }
  expected.forEach((dx, i) => {
    dx.forEach((value, k) => {
      near(displacements[i][k], value);
      near(positions[i][k], points[i][k] + value);
    });
    positions.forEach(([x, y, z], j) => {
      const [a, b, c] = positions[i];
      near(distances[i][j], Math.sqrt((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2));
    });
  });
}

test('a +0.12 proposal on one edge of four points increases its length by 0.04', () => {
  const { points, proposals } = example;
  assert.deepEqual(proposals[0], [0, 1, 0.12]);
  const single = edgeUpdate(points, [proposals[0]]);
  checkUpdate(points, single, [[-0.02, 0, 0], [0.02, 0, 0], [0, 0, 0], [0, 0, 0]]);
  near(single.distances[0][1], 1.04);
});

test('the three incident edges use the same initial 3D directions in either order', () => {
  const { points, proposals } = example;
  const original = structuredClone(points);
  // All three incident edges have length one. The last proposal shortens uz.
  const expected = [
    [-0.0136, -0.0264, 0.0054],
    [0.02, 0, 0],
    [0.0056, 0.0192, 0],
    [-0.012, 0.0072, -0.0054],
  ];
  for (const edges of [proposals, proposals.map(([i, j, a]) => [j, i, a]).reverse()]) {
    const result = edgeUpdate(points, edges);
    assert.deepEqual(points, original);
    checkUpdate(original, result, expected);
    near(result.distances[0][1], 1.033951198074648);
  }
});

test('two points realize the full proposal along a non-unit edge', () => {
  const points = [[2, 3, 4], [2, 6, 8]];
  const result = edgeUpdate(points, [[0, 1, 0.12]]);
  checkUpdate(points, result, [[0, -0.036, -0.048], [0, 0.036, 0.048]]);
  near(result.distances[0][1], 5.12);
});

test('undefined directions and duplicate undirected edges are rejected', () => {
  const edge = [0, 1, 0.12];
  assert.throws(() => edgeUpdate([[1, 2, 3], [1, 2, 3]], [edge]), RangeError);
  assert.throws(() => edgeUpdate(example.points, [edge, edge]), RangeError);
  assert.throws(() => edgeUpdate(example.points, [edge, [1, 0, 0.12]]), RangeError);
});
