// PROJECT_ANIMATION_URL=http://127.0.0.1:4303/ node --test tests/browser/A03-field-results.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/';
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL }); });
after(async () => browser?.close());

async function visit(t, lang, width, reducedMotion) {
  const page = await browser.newPage({ viewport: { width, height: width < 740 ? 844 : 940 }, reducedMotion });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  const prefix = lang === 'zh' ? 'zh/' : '';
  await page.goto(new URL(prefix + 'research/incomplete-learning/', base.replace(/\/?$/, '/')).href);
  await page.evaluate(async () => { await window.MathJax?.startup?.promise; await document.fonts.ready; });
  page.setDefaultTimeout(8000);
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), reducedMotion === 'reduce');
  assert.equal(await page.locator('script[src*="incomplete-field-animation.js"]').count(), 1);
  assert.equal(await page.locator('[data-field-player][data-project-animation]').count(), 3);
  return page;
}

const center = root => root.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
const frame = root => root.evaluate(el => Number(el.querySelector('[data-field-index]').textContent));
const exitView = page => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
async function waitForFrame(root, value, different = false) {
  await root.page().waitForFunction(({ el, value, different }) =>
    el.hasAttribute('data-ready') && (Number(el.querySelector('[data-field-index]').textContent) === value) !== different,
  { el: await root.elementHandle(), value, different });
}
async function visibility(page, hidden) {
  await page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

for (const lang of ['zh', 'en']) for (const width of [1440, 390]) for (const motion of ['no-preference', 'reduce']) {
  test(`Field comparisons: ${lang} ${width} ${motion}`, { timeout: 60000 }, async t => {
    const page = await visit(t, lang, width, motion);
    const players = page.locator('[data-field-player]');
    const first = players.nth(0);
    const second = players.nth(1);
    const play = first.locator('[data-field-play]');
    const range = first.locator('input');
    assert.deepEqual(await players.locator('input').evaluateAll(nodes => nodes.map(n => Number(n.max))), [99, 49, 49]);
    await center(first);
    await waitForFrame(first, 0, true);
    await waitForFrame(first, await frame(first), true);
    await visibility(page, true);
    const frozen = await frame(first);
    await page.waitForTimeout(240);
    assert.equal(await frame(first), frozen);
    await visibility(page, false);
    await waitForFrame(first, frozen, true);

    await play.evaluate(b => b.click());
    assert.equal(await play.textContent(), lang === 'zh' ? '继续' : 'Resume');
    for (let i = 0; i < 2; i++) {
      const paused = await frame(first);
      await exitView(page);
      await page.waitForTimeout(150);
      await center(first);
      await page.waitForTimeout(200);
      assert.equal(await frame(first), paused);
    }
    await range.press('Home');
    await waitForFrame(first, 0);
    await range.press('ArrowRight');
    await waitForFrame(first, 1);
    await range.press('ArrowLeft');
    await waitForFrame(first, 0);
    await range.evaluate(el => {
      for (const index of [95, 12, 74, 46, 8, 83, 7]) {
        el.value = index;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await waitForFrame(first, 7);
    await center(second);
    await waitForFrame(second, 0, true);
    await waitForFrame(second, await frame(second), true);
    assert.equal(await frame(first), 7, 'the second comparison runs independently');
    await center(first);
    const opener = first.locator('.incomplete-animated-panel__viewport').first();
    await opener.click();
    await first.locator('dialog[open]').waitFor();
    assert.equal(await frame(first), 7);
    await page.keyboard.press('Escape');
    await first.locator('dialog').waitFor({ state: 'hidden' });
    await page.waitForTimeout(200);
    assert.equal(await opener.evaluate(el => el === document.activeElement), true);
    assert.equal(await frame(first), 7);
    await play.evaluate(b => b.click());
    await waitForFrame(first, 7, true);
    await exitView(page);
    await page.waitForTimeout(180);
    const stopped = await frame(first);
    await page.waitForTimeout(220);
    assert.equal(await frame(first), stopped);
    await center(first);
    await waitForFrame(first, stopped, true);
    await range.press('End');
    await waitForFrame(first, 99);
    await play.evaluate(b => b.click());
    await page.waitForTimeout(440);
    assert.equal(await frame(first), 99, 'the final source frame has a longer dwell');
    await first.locator('[data-field-replay]').evaluate(b => b.click());
    await waitForFrame(first, 99, true);
    assert.ok(await frame(first) < 20);

    for (const root of await players.all()) {
      await center(root);
      await root.locator('.incomplete-field-colorbar').evaluate(img => img.decode());
      // The colorbar can be cached before the first WebP frame has decoded.
      // Until that frame is ready the poster is visible and the canvases are hidden.
      await root.locator('canvas').first().waitFor({ state: 'visible' });
      const layout = await root.evaluate(el => {
        const [a, b] = Array.from(el.querySelectorAll('canvas'), c => c.getBoundingClientRect());
        return [el.scrollWidth <= el.clientWidth + 1, a.width > 0, Math.abs(a.width - b.width) < 1,
          b.top >= a.bottom, Array.from(el.querySelectorAll('svg[viewBox="0 0 320 320"]')).every(svg => {
            const panel = svg.previousElementSibling.getBoundingClientRect();
            const box = svg.getBoundingClientRect();
            return ['x', 'y', 'width', 'height'].every(k => Math.abs(box[k] - panel[k]) < 0.5);
          })];
      });
      assert.deepEqual(layout, [true, true, true, width < 740, true]);
    }
  });
}

test('Both fields match the original WebP at every T, with outlines only over verified gaps', { timeout: 60000 }, async t => {
  const page = await visit(t, 'zh', 1440, 'reduce');
  for (const [i, root] of (await page.locator('[data-field-player]').all()).entries()) {
    await center(root);
    await root.locator('[data-field-play]').click();
    const compared = await root.evaluate(async (el, sample) => {
      const range = el.querySelector('input');
      const label = el.querySelector('[data-field-index]');
      const panels = Array.from(el.querySelectorAll('canvas'), c => c.getContext('2d'));
      const outlines = Array.from(el.querySelectorAll('svg[viewBox="0 0 320 320"] path:first-child'), p => p.getAttribute('d'));
      if (sample === 0 ? outlines.length : outlines.length !== 2 || outlines[0] !== outlines[1]) throw Error('Wrong outlines');
      const mask = outlines.length && new Path2D(outlines[0]);
      // Use Chromium's complete animation decoder as an independent reference.
      const data = await (await fetch(el.querySelector('a').href)).arrayBuffer();
      const decoder = new ImageDecoder({ data, type: 'image/webp' });
      await decoder.tracks.ready;
      const ref = document.createElement('canvas');
      ref.width = 640;
      ref.height = 352;
      const ctx = ref.getContext('2d', { willReadFrequently: true });
      const count = decoder.tracks.selectedTrack.frameCount;
      for (let index = 0; index < count; index++) {
        range.value = index;
        range.dispatchEvent(new Event('input', { bubbles: true }));
        const { image } = await decoder.decode({ frameIndex: index });
        ctx.drawImage(image, 0, 0);
        image.close();
        while (Number(label.textContent) !== index) await new Promise(requestAnimationFrame);
        for (const [side, panel] of panels.entries()) {
          const expected = ctx.getImageData(side * 320, 0, 320, 320).data;
          const actual = panel.getImageData(0, 0, 320, 320).data;
          for (let k = 0; k < actual.length; k++) {
            if (actual[k] !== expected[k]) throw Error(`Mismatch at T=${index}, panel ${side}, byte ${k}`);
          }
          if (mask && !side) for (let y = 5; y < 320; y += 10) for (let x = 5; x < 320; x += 10) {
            const k = 4 * (y * 320 + x);
            const missing = expected[k] === 255 && expected[k + 1] === 255 && expected[k + 2] === 255;
            if (ctx.isPointInPath(mask, x, y) !== missing) throw Error(`Mask mismatch at ${x},${y}`);
          }
        }
      }
      decoder.close();
      return count;
    }, i);
    assert.equal(compared, [100, 50, 50][i]);
  }
});

test('A real backwards drag pauses, and the last frame holds before looping', { timeout: 30000 }, async t => {
  const page = await visit(t, 'zh', 1280, 'no-preference');
  const root = page.locator('#incomplete-idcd-timeseries [data-field-player]');
  await center(root);
  await waitForFrame(root, 0, true);
  const input = root.locator('input');
  const { x, y, width, height } = await input.boundingBox();
  const drag = fraction => page.mouse.move(x + width * fraction, y + height / 2, { steps: 8 });
  await drag(0.98);
  await page.mouse.down();
  for (const fraction of [0.2, 0.8, 0.1, 0.55, 0]) await drag(fraction);
  await page.mouse.up();
  await waitForFrame(root, 0);
  await page.waitForTimeout(2100);
  assert.equal(await frame(root), 0);
  await input.press('End');
  await waitForFrame(root, 49);
  await root.locator('[data-field-play]').click();
  await page.waitForTimeout(600);
  assert.equal(await frame(root), 49);
  await waitForFrame(root, 49, true);
  assert.ok(await frame(root) < 5);
});

test('Original images remain accessible without a frame decoder', async t => {
  const page = await visit(t, 'en', 320, 'reduce');
  await page.addInitScript(() => { window.createImageBitmap = undefined; });
  await page.reload();
  const roots = page.locator('[data-field-player]');
  for (const root of await roots.all()) {
    await center(root);
    assert.equal(await root.locator('[data-field-play]').isVisible(), false);
    for (const link of await root.locator('.incomplete-animated-panel__viewport').all()) {
      const image = link.locator('img');
      await image.evaluate(img => img.decode());
      assert.equal(await image.isVisible(), true);
      assert.equal(await link.getAttribute('href'), (await image.getAttribute('src')).replace('-poster.webp', '.webp'));
    }
  }
});
