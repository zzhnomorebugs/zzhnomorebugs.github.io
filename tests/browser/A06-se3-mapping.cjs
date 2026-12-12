// Run with the same Playwright and PROJECT_ANIMATION_* settings as project-animation.cjs.
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

let browser;
before(async () => {
  browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL });
});
after(async () => { await browser?.close(); });

const base = process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/';
async function exercise(t, lang, width, reducedMotion) {
  const page = await browser.newPage({ viewport: { width, height: 880 }, reducedMotion });
  t.after(() => page.close());
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  const url = new URL((lang === 'zh' ? 'zh/' : '') + 'research/se3-diffusion/', base.replace(/\/?$/, '/'));
  assert.ok((await page.goto(url.href, { timeout: 30000 })).ok());
  await page.evaluate(async () => {
    await window.MathJax.startup.promise;
    await document.fonts.ready;
  });
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
    reducedMotion === 'reduce');
  const root = page.locator('#se3-mapping-animation[data-mapping-ready]');
  const scene = root.locator('[data-mapping-scene]');
  const play = root.locator('[data-mapping-play]');
  const progress = root.locator('[data-mapping-progress]');
  const center = () => scene.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const state = () => root.evaluate(e => ({ ...e.dataset }));
  const click = selector => root.locator(selector).evaluate(e => e.click());
  const seek = frame => progress.evaluate((input, frame) => {
    input.value = frame;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, frame);
  const wait = predicate => page.waitForFunction(predicate, null, { polling: 'raf' });
  const playing = async () => (await play.getAttribute('aria-pressed')) === 'true';
  // Headless Chrome does not reliably hide background tabs on a focus change.
  const hidden = value => page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);

  assert.equal(await playing(), false);
  await center();
  await wait(() => {
    const el = document.querySelector('[data-se3-mapping]');
    return el.dataset.mappingView === 'overview' && Number(el.dataset.mappingPosition) > 0;
  });
  assert.ok(await playing());
  await hidden(true);
  const paused = await progress.inputValue();
  await page.waitForTimeout(100);
  assert.equal(await progress.inputValue(), paused);
  await hidden(false);
  assert.ok(await playing());
  await play.click();
  const manual = await progress.inputValue();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(100);
  await center();
  await hidden(true);
  await hidden(false);
  await page.waitForTimeout(100);
  assert.equal(await playing(), false);
  assert.equal(await progress.inputValue(), manual);

  // Pick a fractional segment and observe the actual camera entering the close-up.
  await seek(5.5 * 18);
  await click('[data-mapping-step-play]');
  await wait(() => {
    const d = document.querySelector('[data-se3-mapping]').dataset;
    return d.mappingView === 'zoom-in' && +d.mappingZoom > 0 && +d.mappingZoom < 1;
  });
  assert.equal((await state()).mappingSample, '6');
  for (const stage of [0, 1, 2, 3]) {
    await click('[data-mapping-jump="' + stage + '"]');
    assert.equal((await state()).mappingStage, String(stage));
    assert.equal(await playing(), false);
    if (stage === 2) {
      assert.equal(await root.locator('[data-tangent-vector="n"]').getAttribute('data-vector-progress'), '1.0000');
    }
  }
  const measured = Number(await progress.inputValue());
  const stops = {};
  for (const part of ['single', 'sum', 'shift']) {
    await click('[data-edge-jump="' + part + '"]');
    const d = await state();
    stops[part] = Number(d.mappingFrame);
    assert.equal(d.edgePart, part);
    assert.equal(d.mappingSample, '6');
    assert.equal(+d.mappingPosition, 6);
    assert.equal(await playing(), false);
    const panel = root.locator('[data-edge-panel="' + part + '"]');
    assert.equal(await panel.getAttribute('aria-hidden'), 'false');
    assert.ok(await panel.locator('mjx-container').count());
    const layout = await panel.evaluate(p => {
      const root = p.closest('[data-se3-mapping]');
      const diagram = root.querySelector('.se3-mapping__diagram').getBoundingClientRect();
      const svg = root.querySelector('[data-edge-plot]').getBoundingClientRect();
      const box = p.getBoundingClientRect();
      const fits = r => r.left >= diagram.left - 1 && r.right <= diagram.right + 1 &&
        r.top >= diagram.top - 1 && r.bottom <= diagram.bottom + 1;
      return {
        fits: [box, svg, ...Array.from(p.querySelectorAll('mjx-container'), e => e.getBoundingClientRect())].every(fits),
        separate: svg.right <= box.left || svg.bottom <= box.top,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        mathErrors: root.querySelectorAll('mjx-merror').length
      };
    });
    assert.deepEqual(layout, { fits: true, separate: true, overflow: 0, mathErrors: 0 });
  }
  assert.equal(await root.locator('[data-edge-proposed]').textContent(), '1.12');
  assert.equal(await root.locator('[data-edge-gain]').textContent(), '+0.04');
  assert.equal(await root.locator('[data-edge-combined]').textContent(), '1.0340');

  // Scrub backward across the scene boundary, then let real animation frames
  // grow the arrows and move both points. Their magnification is display-only.
  // Also drive the native range with the pointer, not just input events.
  await progress.scrollIntoViewIfNeeded();
  const bar = await progress.boundingBox();
  await page.mouse.move(bar.x + bar.width * .78, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width * .37, bar.y + bar.height / 2, { steps: 8 });
  await page.mouse.up();
  assert.equal((await state()).edgePart, 'single');
  assert.equal(await playing(), false);
  await seek(stops.single);
  const x = () => root.locator('[data-edge-point="u"]').evaluate(e => e.cx.baseVal.value);
  const moved = await x();
  assert.equal(await root.locator('[data-edge-length]').textContent(), '1.04');
  await seek(stops.single - 162);
  const start = await x();
  assert.ok(start > moved);
  await center();
  await click('[data-mapping-play]');
  await wait(() => {
    const path = document.querySelector('[data-edge-vector="u"]');
    return path.getTotalLength() > 2 && path.getTotalLength() < 50;
  });
  await wait(() => {
    const x = document.querySelector('[data-edge-point="u"]').cx.baseVal.value;
    return x > 132 && x < 134.9;
  });
  await seek(stops.sum);
  assert.equal(await x(), start);
  const tipError = await root.evaluate(e => {
    const vector = name => e.querySelector('[data-edge-vector="' + name + '"]');
    const end = node => node.getPointAtLength(node.getTotalLength());
    const a = end(vector('term-2')), b = end(vector('shift-0'));
    return Math.hypot(a.x - b.x, a.y - b.y);
  });
  assert.ok(tipError < .01);
  await seek(stops.shift - 150);
  await click('[data-mapping-play]');
  await wait(() => {
    const y = document.querySelector('[data-edge-point="u"]').cy.baseVal.value;
    return y > 199.1 && y < 203;
  });
  await seek(stops.shift);
  assert.equal(await root.locator('[data-edge-length]').textContent(), '1.0340');
  await seek(measured);
  assert.equal(+(await state()).mappingPosition, 7);
  await click('[data-mapping-play]');
  await wait(() => {
    const d = document.querySelector('[data-se3-mapping]').dataset;
    return d.mappingView === 'zoom-out' && +d.mappingZoom > 0 && +d.mappingZoom < 1;
  });
  await wait(() => {
    const d = document.querySelector('[data-se3-mapping]').dataset;
    return d.mappingView === 'overview' && +d.mappingPosition > 7 && +d.mappingPosition < 9;
  });
  // Reinspect near the end of the resumed path. The last segment must
  // return to its own endpoint even when there are no steps left to walk.
  await seek(Number(await progress.getAttribute('max')) - 16);
  await click('[data-mapping-step-play]');
  await click('[data-edge-jump="sum"]');
  assert.equal((await state()).mappingSample, '23');
  await click('[data-mapping-jump="3"]');
  assert.equal(+(await state()).mappingPosition, 24);
  await seek(Number(await progress.getAttribute('max')));
  assert.equal((await state()).mappingView, 'done');
  await click('[data-mapping-play]');
  assert.equal((await state()).mappingView, 'overview');
  assert.ok(+(await state()).mappingPosition < 1);
  await click('[data-mapping-restart]');
  assert.ok(await playing());
  assert.deepEqual(errors, []);
}

for (const lang of ['zh', 'en']) {
  for (const width of [1280, 390]) {
    for (const motion of ['no-preference', 'reduce']) {
      test('SE(3) edge explanation ' + [lang, width, motion].join(' '),
        { timeout: 60000 }, t => exercise(t, lang, width, motion));
    }
  }
}
