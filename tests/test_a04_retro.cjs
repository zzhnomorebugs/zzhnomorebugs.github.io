const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { distribution, bonds } = require('../assets/js/retro-pipeline.js');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/js/retro-training-data.js'), 'utf8'), { window });
const { nodes, edges, cases } = window.RETRO_TRAINING_DATA;

test('A keeps the ring and substituents and changes just the mapped reaction bonds', () => {
  const source = bonds('source');
  const expected = [
    ['BC2', 'BM', 'MN', 'MO'],
    ['BC2', 'AM', 'BN', 'NO', 'NP'],
    ['AB', 'BC']
  ];
  assert.deepEqual(source.slice(-2), ['AB', 'BC2']);
  cases.forEach((route, i) => {
    const target = bonds(i);
    assert.deepEqual(target, source.slice(0, -2).concat(expected[i]));
    route.extra.forEach((element, j) => {
      const atom = 'MNOPQR'[j];
      assert.equal(target.some(pair => pair.includes(atom)), element !== '∅');
    });
  });
});

test('B uses the same t for all 29 positions and 28 bonds, with deterministic equal endpoints', () => {
  assert.equal(nodes.length, 29);
  assert.equal(edges.length, 28);
  for (const item of nodes.concat(edges)) {
    for (const u of [0, 0.25, 0.55, 0.97]) {
      assert.equal(distribution(item, 0, u).sample, item.source);
      assert.equal(distribution(item, 1, u).sample, item.target);
      const d = distribution(item, 0.45, u);
      assert.equal(d.source + d.target, 1);
      assert.equal(d.source, item.source === item.target ? 1 : 0.55);
      assert.equal(d.sample, u < 0.55 ? item.source : item.target);
    }
  }
  assert.equal(distribution(nodes[20], 0.45, 0.54).sample, '∅');
  assert.equal(distribution(nodes[20], 0.45, 0.55).sample, 'C');
  assert.equal(distribution(edges.find(e => e.a === 20 && e.b === 21), 0.45, 0).presence, 0.45);
  assert.equal(distribution(edges.find(e => e.a === 1 && e.b === 13), 0.45, 0).presence, 0.55);
});
