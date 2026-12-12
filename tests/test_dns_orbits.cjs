const test = require('node:test');
const assert = require('node:assert/strict');
const {dnsOrbit, simulate, project, steps, dt} = require('../assets/js/dns-orbits.js');

test('DNS three-body example conserves mass center and energy and fits the frame', () => {
  const frames = simulate();
  assert.equal(frames.length, 10 * steps + 1);
  const energy = [];
  frames.forEach((p, i) => {
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(p[0][k] + p[1][k] + p[2][k]) < 1e-11);
    }
    for (const body of p) {
      const [x, y] = project(body);
      assert.ok(x > 17 && x < 483 && y > 17 && y < 283);
    }
    if (i === 0 || i === frames.length - 1) return;
    // Recover the velocities independently from neighboring positions.
    const velocities = p.map((body, j) => body.map((_, k) =>
      (frames[i + 1][j][k] - frames[i - 1][j][k]) / (2 * dt)));
    const kinetic = velocities.flat().reduce((sum, v) => sum + v * v / 2, 0);
    const potential = p.reduce((sum, body, j) => sum - 1 / Math.hypot(
      ...body.map((x, k) => x - p[(j + 1) % 3][k])), 0);
    energy.push(kinetic + potential);
  });
  assert.ok(Math.max(...energy) - Math.min(...energy) < 0.0001);
});

test('DNS sampling and scrubbing keep the same three bodies and separate future points', t => {
  const make = () => ({
    children: [],
    attributes: {},
    appendChild(node) { this.children.push(node); },
    setAttribute(key, value) { this.attributes[key] = String(value); }
  });
  global.document = {createElementNS: make};
  t.after(() => { delete global.document; });
  const svg = make();
  const {times, observations, render} = dnsOrbit(svg);
  const frames = simulate();
  const indices = [0, 1, 3, 4, 6, 7];
  assert.deepEqual(times, indices.map(i => i / 7));
  assert.deepEqual(observations, indices.map(i => frames[i * steps].flat()));
  const groups = svg.children.flatMap(layer => layer.children);
  const dots = () => groups.filter(el => el.attributes.cx && el.attributes.opacity === '1').length;
  const paths = groups.flatMap(group => group.children).map(el => el.attributes);
  const dashed = () => paths.filter(p => p['stroke-dasharray'] && p.d).length;
  times.forEach((h, i) => {
    render(h, 0);
    assert.equal(dots(), (i + 1) * 3);
    assert.equal(dashed(), 0);
  });
  const history = JSON.stringify(svg);
  for (let i = 1; i <= 3; i++) {
    render(1, i / 3);
    assert.equal(dots(), (6 + i) * 3);
    assert.equal(dashed(), 3);
  }
  render(1, 0);
  assert.equal(JSON.stringify(svg), history);
});
