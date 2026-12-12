const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const base = process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/';
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

// Measure the mark on the field, not just the play button or the GSAP clock.
async function enterAndSample(stage) {
  const mark = stage.querySelector('[data-idcd-focus]');
  const samples = new Set();
  stage.scrollIntoView({ block: 'center', behavior: 'instant' });
  const deadline = performance.now() + 4000;
  while (performance.now() < deadline && samples.size < 4) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const opacity = Number(getComputedStyle(mark).opacity);
    if (opacity > 0.1 && opacity < 1 && mark.getBoundingClientRect().width > 0) samples.add(opacity);
  }
  return samples.size;
}

// Chromium's headless tabs do not reliably change visibility on focus changes.
function background(page, hidden) {
  return page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: value ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

async function checkTraining(root) {
  const cells = (board, role) => root.locator(`[data-train-board="${board}"] [data-role="${role}"]`)
    .evaluateAll(nodes => nodes.map(node => Number(node.dataset.tile)));
  assert.deepEqual(await cells('context', 'noisyB'), [1, 4, 6, 8]);
  assert.deepEqual(await cells('prediction', 'predictionB'), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(await cells('targets', 'queryB'), [0, 5, 7]);
  const example = root.locator('[data-train-example]');
  assert.ok(await example.isVisible());
  const numbers = await example.evaluate(node => {
    const { prediction, target, squared } = node.dataset;
    return [prediction, target, squared].map(Number);
  });
  assert.deepEqual(numbers, [0.60, 0.40, 0.04]);
  assert.equal(((numbers[0] - numbers[1]) ** 2).toFixed(2), numbers[2].toFixed(2));
  assert.equal(await root.locator('[data-train-wire="gradient"]').getAttribute('stroke-dashoffset'), '0');
}

async function checkImputation(root) {
  const values = await root.locator('[data-imp-prediction]').evaluateAll(nodes => nodes.map(n => n.dataset.siteValue));
  assert.deepEqual(values, ['0.60', '-0.30', '0.30']);
  assert.equal(await root.locator('[data-imp-mean]').getAttribute('data-site-value'), '0.20');
  const filled = await root.locator('[data-imp-result] [data-imp-gap]').evaluateAll(nodes =>
    nodes.filter(node => Number(getComputedStyle(node).opacity) === 1).map(node => Number(node.dataset.impGap)));
  assert.deepEqual(filled, [0, 5], 'only the two missing blocks of A receive predictions');
  assert.equal(await root.locator('[data-imp-source] [data-imp-site="i"], [data-imp-result] [data-imp-site="i"]').count(), 2);
  const draws = await root.locator('[data-imp-context]').evaluateAll(nodes => nodes.map(n => n.dataset.cells));
  assert.deepEqual(draws, ['1,4,6,8', '2,3,4,7', '1,2,6,7']);
}

for (const lang of ['zh', 'en']) for (const mobile of [false, true]) for (const reducedMotion of ['no-preference', 'reduce']) {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  test(`IDCD ${lang} ${viewport.width}px ${reducedMotion} follows i through training and imputation`, { timeout: 60_000 }, async t => {
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion });
    t.after(() => page.close());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    const url = new URL((lang === 'zh' ? 'zh/' : '') + 'research/incomplete-learning/', base.replace(/\/?$/, '/'));
    const response = await page.goto(url.href, { timeout: 30_000 });
    assert.ok(response?.ok(), `${url.href} returned ${response?.status()}`);
    await page.evaluate(async () => {
      await window.MathJax?.startup?.promise;
      await document.fonts.ready;
    });
    assert.ok((await page.locator('html').getAttribute('lang')).startsWith(lang));
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), reducedMotion === 'reduce');

    const root = page.locator('#incomplete-training-animation[data-project-animation]');
    const play = root.locator('[data-idcd-play]');
    const stage = root.locator('.idcd-stage-viewport');
    const field = root.locator('[data-idcd-framework]');
    const progress = root.locator('[data-idcd-progress]');
    const state = playing => root.locator(`[data-idcd-play][aria-pressed="${playing}"]`).waitFor();
    const center = node => node.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const settle = () => page.evaluate(async () => {
      for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve));
    });
    const toggle = () => play.evaluate(el => el.click());
    const seek = time => progress.evaluate((el, time) => {
      el.value = time;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, time);
    const opacity = selector => root.locator(selector).evaluate(node => Number(getComputedStyle(node).opacity));
    const lit = role => field.evaluate((node, role) => {
      const attr = 'data-fw-' + role;
      return [...node.querySelectorAll('[' + attr + ']')].filter(g => Number(g.getAttribute('opacity')) >= 0.5)
        .map(g => Number(g.getAttribute(attr)));
    }, role);
    const snapshot = () => field.evaluate(el => [el.dataset.sample, Number(el.dataset.count)]);
    const leave = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

    await state(false);
    assert.equal(await progress.inputValue(), '0');
    assert.equal(await stage.evaluate(enterAndSample), 4, 'entering the viewport interpolates the marker on A');
    await state(true);
    await background(page, true);
    await state(false);
    const hidden = await progress.inputValue();
    await settle();
    assert.equal(await progress.inputValue(), hidden);
    await background(page, false);
    await state(true);
    await page.waitForFunction(time => Number(document.querySelector('[data-idcd-progress]').value) > time, Number(hidden));
    await toggle();
    await state(false);
    const paused = await progress.inputValue();
    await leave();
    await settle();
    await center(stage);
    await background(page, true);
    await background(page, false);
    await settle();
    assert.equal(await progress.inputValue(), paused, 'manual pause survives re-entry and foregrounding');

    const initialHeight = await root.evaluate(el => el.clientHeight);
    for (let scene = 0; scene < 5; scene++) {
      const step = root.locator(`[data-idcd-jump="${scene}"]`);
      if (mobile) await step.tap();
      else await step.click();
      await settle();
      assert.equal(await step.getAttribute('aria-current'), 'step');
      assert.equal(await play.getAttribute('aria-pressed'), 'false');
      assert.ok(await root.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `stage ${scene} fits horizontally`);
      assert.equal(await root.evaluate(el => el.clientHeight), initialHeight, 'switching scenes preserves control positions');
      if (scene === 0) assert.equal(await field.getAttribute('data-sample'), 'A');
      if (scene === 1) {
        assert.deepEqual(await snapshot(), ['A', 7]);
        assert.deepEqual(await lit('pixel'), [1, 2, 3, 4, 6, 7, 8]);
        assert.equal(await field.locator('[data-fw-result="block"]').isVisible(), false);
      }
      if (scene === 2) {
        assert.deepEqual(await snapshot(), ['B', 4]);
        assert.deepEqual(await lit('block'), [1, 4, 6, 8]);
        assert.deepEqual(await lit('query'), [0, 5, 7]);
        assert.equal(await field.locator('[data-fw-result="block"]').isVisible(), true);
      }
      if (scene === 3) await checkTraining(root);
      if (scene === 4) await checkImputation(root);
    }

    // Drag backwards across chapters, then check precise positions on both sides of the sample swap.
    await center(progress);
    const box = await progress.boundingBox();
    const move = fraction => page.mouse.move(box.x + box.width * fraction, box.y + box.height / 2, { steps: 6 });
    await move(0.98);
    await page.mouse.down();
    await move(0.04);
    await page.mouse.up();
    assert.equal(await root.getAttribute('data-scene'), '0');
    assert.equal(await field.getAttribute('data-sample'), 'A');
    for (const [time, sample, count] of [[18.5, 'A', 4], [22, 'B', 4], [18.5, 'A', 4], [14, 'A', 7]]) {
      await seek(time);
      assert.deepEqual(await snapshot(), [sample, count], `sample and footprint at ${time}s`);
    }
    await seek(9);
    const [, partial] = await snapshot();
    assert.ok(partial > 0 && partial < 7, 'rewinding clears later blocks');

    for (let n = 1; n <= 7; n++) {
      await seek(6.9 + (n - 1) * .83);
      assert.deepEqual(await snapshot(), ['A', n]);
      assert.equal((await lit('pixel')).length, n);
    }
    await seek(19.8);
    const mix = await opacity('[data-fw-field="B"]');
    assert.ok(mix > 0 && mix < 1, 'measurements change while the context footprint stays fixed');
    assert.deepEqual(await lit('block'), [1, 4, 6, 8]);
    for (const [time, selector] of [[25.3, '[data-idcd-training]'], [39.3, '[data-idcd-imputation]']]) {
      await seek(time);
      const alpha = await opacity(selector);
      assert.ok(alpha > 0 && alpha < 1);
    }
    await seek(36.1);
    assert.equal(await opacity('[data-example-target]'), 1);
    assert.equal(await opacity('[data-example-contribution]'), 0);
    await seek(38.8);
    await checkTraining(root);
    await seek(44.2);
    assert.equal(await opacity('[data-imp-prediction="3"]'), 1);
    assert.equal(await opacity('[data-imp-mean]'), 0);
    await seek(46);
    assert.equal(await opacity('[data-imp-mean]'), 1);
    assert.equal(await opacity('[data-imp-gap="0"]'), 0);

    // Resume a scrubbed frame, let the timeline finish naturally, then replay.
    const duration = Number(await progress.getAttribute('max'));
    await seek(duration - 0.6);
    await center(stage);
    await settle();
    await toggle();
    await state(true);
    await state(false);
    assert.equal(Number(await progress.inputValue()), duration);
    assert.equal(await play.textContent(), await root.getAttribute('data-replay-label'));
    await toggle();
    await state(true);
    assert.equal(await root.getAttribute('data-scene'), '0');
    assert.equal(await field.getAttribute('data-sample'), 'A');
    assert.equal(await root.locator('mjx-merror').count(), 0);
    assert.deepEqual(errors, []);
  });
}
