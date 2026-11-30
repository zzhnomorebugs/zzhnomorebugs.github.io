const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const baseUrl = process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/';

// Sample every rendered stroke of this topic across a screen-space row. This
// catches a detour or second branch even if the SVG path commands change.
function measureRoutes({ ids, parallel }) {
  const graph = document.querySelector('.vertical-graph');
  const stems = ids.map(id => graph.querySelector(`[data-project="${id}"]`));
  const cards = ids.map(id => document.querySelector(`article[data-project="${id}"]`));
  const boxes = cards.map(card => card.getBoundingClientRect());
  const color = getComputedStyle(stems[0]).stroke;
  const paths = [...graph.querySelectorAll('path')].filter(path => getComputedStyle(path).stroke === color);
  const inverse = paths.map(path => path.getScreenCTM().inverse());
  const bounds = graph.getBoundingClientRect();
  const crossings = y => {
    const hits = [];
    for (let x = Math.ceil(bounds.left); x < bounds.right; x++) {
      const point = new DOMPoint(x, y);
      if (paths.some((path, i) => path.isPointInStroke(point.matrixTransform(inverse[i])))) hits.push(x);
    }
    return hits;
  };
  if (!parallel) {
    const seam = boxes[1].top;
    return { center: boxes[0].left + boxes[0].width / 2,
      seamGap: seam - boxes[0].bottom, rows: [-24, -8, 0, 8, 24].map(dy => crossings(seam + dy)) };
  }

  const [left, right] = [...boxes].sort((a, b) => a.left - b.left);
  const top = Math.max(left.top, right.top);
  const bottom = Math.min(left.bottom, right.bottom);
  // At a terminal the short branch legitimately crosses the same row as its spine.
  const branchBounds = stems.map(stem => stem.getBoundingClientRect());
  const rows = [];
  for (let y = top + 4; y < bottom - 3 && rows.length < 2; y += 8) {
    if (branchBounds.every(box => y < box.top - 2 || y > box.bottom + 2)) rows.push(crossings(y));
  }
  const terminals = stems.map((stem, i) => {
    const point = length => stem.getPointAtLength(length).matrixTransform(stem.getScreenCTM());
    const start = point(0);
    const end = point(stem.getTotalLength());
    const port = cards[i].querySelector('button').getBoundingClientRect();
    return {
      onSpine: paths.some((path, j) => path !== stem && path.isPointInStroke(start.matrixTransform(inverse[j]))),
      portError: Math.hypot(end.x - (port.left + port.width / 2), end.y - port.top),
    };
  });
  return { left: left.right, right: right.left, rows, terminals };
}

function assertParallel({ left, right, rows, terminals }) {
  assert.equal(rows.length, 2, 'the overlap has a visible stretch of unbranched spine');
  for (const hits of rows) {
    assert.ok(hits.length > 0 && hits.at(-1) - hits[0] <= 2, 'one solid spine crosses the overlap');
    assert.ok(hits[0] > left && hits.at(-1) < right, 'the spine runs in the gutter between cards');
    assert.ok(Math.abs((hits[0] + hits.at(-1)) / 2 - (left + right) / 2) < 1.5, 'the spine bisects the gutter');
  }
  for (const terminal of terminals) {
    assert.ok(terminal.onSpine, 'the branch leaves the continuous spine');
    assert.ok(terminal.portError < 2, 'the branch terminates on its card marker');
  }
}

test('adjacent projects connect directly and simultaneous projects branch once per card', async t => {
  const browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(new URL('timeline/?view=vertical', baseUrl.replace(/\/?$/, '/')).href);
  await page.getByRole('button', { name: /Shifting Scores/ }).waitFor();
  const straight = await page.evaluate(measureRoutes, { ids: ['se3-diffusion', 'shifting-score'] });
  assert.ok(Math.abs(straight.seamGap) < 1, 'the project periods adjoin');
  for (const hits of straight.rows) {
    assert.ok(hits.length && hits.every(x => Math.abs(x - straight.center) <= 1.5),
      'the line stays on the common card center across the seam');
  }

  const green = { ids: ['differentiable-lc', 'physics-mediated-diffusion'], parallel: true };
  const earlierGreen = { ids: ['differentiable-lc', 'generating-under-prior'], parallel: true };
  const red = { ids: ['global-local-field-reconstruction', 'ocean-imputation-mask'], parallel: true };
  assertParallel(await page.evaluate(measureRoutes, green));
  assertParallel(await page.evaluate(measureRoutes, earlierGreen));
  assertParallel(await page.evaluate(measureRoutes, red));
  await page.getByRole('button', { name: /Differentiable Chromatography/ }).click();
  await page.waitForFunction(([a, b]) => {
    const width = id => document.querySelector(`article[data-project="${id}"]`).getBoundingClientRect().width;
    return width(a) > 2 * width(b);
  }, green.ids);
  assertParallel(await page.evaluate(measureRoutes, green));
  assertParallel(await page.evaluate(measureRoutes, earlierGreen));
});
