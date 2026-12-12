const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const base = (process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/').replace(/\/?$/, '/');
const selector = '#incomplete-local-global-animation';
let browser;
before(async () => {
  browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL });
});
after(async () => { await browser?.close(); });

// Headless Chromium can keep both tabs visible. Exercise the browser's
// visibility event while leaving scrolling and animation frames in real time.
function background(page, hidden) {
  return page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: value ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

// A changing clock alone would not catch a jump straight to the final drawing.
async function moves(root, mark) {
  const samples = new Map();
  const deadline = performance.now() + 10_000;
  while (performance.now() < deadline) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    for (const node of root.querySelectorAll(`[data-lg-scene][aria-hidden=false] [data-lg-${mark}]`)) {
      if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const style = getComputedStyle(node);
      const value = mark === 'window' ? [node.getAttribute('x'), node.getAttribute('y')] :
        [style.strokeDashoffset, style.opacity];
      if (!samples.has(node)) samples.set(node, new Set());
      if (samples.get(node).add(value.join(',')).size >= 4) return true;
    }
  }
  return false;
}

async function exercise(t, lang, mobile, reducedMotion) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, reducedMotion,
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) errors.push(msg.text());
  });
  page.on('response', response => {
    if (response.status() >= 400 && /incomplete-(project|local-global)/.test(response.url())) errors.push(response.url());
  });
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  const url = new URL((lang === 'zh' ? 'zh/' : '') + 'research/incomplete-learning/', base);
  assert.ok((await page.goto(url.href))?.ok());
  await page.evaluate(async () => { await window.MathJax?.startup?.promise; await document.fonts.ready; });
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), reducedMotion === 'reduce');
  const root = page.locator(selector);
  const toggle = root.locator('[data-lg-toggle]');
  const seek = root.locator('[data-lg-seek]');
  const steps = root.locator('[data-lg-step]');
  const center = locator => locator.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const leave = () => page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  const time = async () => Number(await root.getAttribute('data-time'));
  const advancing = from => page.waitForFunction(([id, value]) =>
    Number(document.querySelector(id).dataset.time) > value, [selector, from], { timeout: 3000 });
  async function stopped(expected) {
    await page.evaluate(async () => {
      for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve));
    });
    const start = expected ?? await time();
    await page.waitForTimeout(200);
    assert.equal(await time(), start, 'time stays fixed');
    return start;
  }

  assert.notEqual(await root.getAttribute('data-project-animation'), null);
  assert.equal(await steps.count(), 5);
  const label = await steps.first().evaluate(el => el.getAttribute('aria-label') || el.textContent);
  assert.match(label, lang === 'zh' ? /\p{Script=Han}/u : /[a-z]/i);
  assert.ok(await root.locator('mjx-math').count(), 'MathJax rendered the formulas');
  assert.equal(await root.locator('mjx-merror, [data-mjx-error]').count(), 0);
  await stopped(0);
  await center(root);
  assert.ok(await root.evaluate(moves, 'window'), 'the scan interpolates on first entry');
  await leave();
  const outside = await stopped();
  await center(root);
  await advancing(outside);
  await background(page, true);
  const hidden = await stopped();
  await background(page, false);
  await advancing(hidden);
  await toggle.click();
  const paused = await stopped();
  await leave();
  await stopped(paused);
  await center(root);
  await background(page, true);
  await background(page, false);
  await stopped(paused);

  for (let stage = 0; stage < 5; stage++) {
    await steps.nth(stage).click();
    assert.equal(await root.getAttribute('data-stage'), String(stage));
    const scene = root.locator('[data-lg-scene][aria-hidden=false]');
    assert.equal(await scene.count(), 1);
    assert.ok(await scene.evaluate(el => {
      const container = el.closest('[data-project-animation]');
      const width = document.documentElement.clientWidth;
      const math = container.querySelectorAll('.lg-caption > [aria-hidden=false] mjx-math, [data-lg-scene][aria-hidden=false] mjx-math');
      return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        container.scrollWidth <= container.clientWidth + 1 &&
        [...math].every(m => m.checkVisibility({ visibilityProperty: true, opacityProperty: true })) &&
        [...el.querySelectorAll('mjx-math, [data-lg-arrow]')].every(node => {
          const box = node.getBoundingClientRect();
          return box.left >= -1 && box.right <= width + 1;
        });
    }), `stage ${stage} is visible and fits the viewport`);
    await stopped();
    if (stage === 2) {
      await toggle.click();
      await center(root);
      assert.ok(await root.evaluate(moves, 'arrow'), 'resuming traces the computation paths');
    }
  }

  // A query is a held-out measurement. It must not be needed to reconstruct
  // the missing point. Seek in both directions through the two freeze events.
  for (const [graph, train, infer] of [['.lg-training', 15.6, 21], ['.lg-correction', 47.5, 52]]) {
    for (const [at, frozen] of [[train, false], [infer, true], [train, false]]) {
      await seek.evaluate((slider, t) => {
        slider.value = t;
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }, at);
      const view = await root.locator(graph).evaluate(el => {
        const alpha = node => Number(getComputedStyle(node).opacity);
        return {
          state: el.querySelector('.lg-state [aria-hidden=false]').textContent.trim(),
          loss: [...el.querySelectorAll('.lg-supervision, [data-loss-link]')].map(alpha),
          output: alpha(el.querySelector('.lg-inference')),
        };
      });
      assert.equal(view.state === (lang === 'zh' ? '已冻结' : 'Frozen'), frozen);
      assert.deepEqual(view.loss, Array(4).fill(frozen ? 0 : 1));
      assert.equal(view.output, frozen ? 1 : 0);
    }
  }
  await center(seek);
  const box = await seek.boundingBox();
  const mouse = fraction => page.mouse.move(box.x + fraction * box.width, box.y + box.height / 2, { steps: 8 });
  await mouse(0.03);
  await page.mouse.down();
  assert.equal(await root.getAttribute('data-stage'), '0');
  await mouse(0.95);
  await page.mouse.up();
  assert.equal(await root.getAttribute('data-stage'), '4', 'drag across scene boundaries');
  await seek.press('End');
  const end = await seek.evaluate(el => Number(el.max));
  await stopped(end);
  await seek.press('ArrowLeft');
  await toggle.click();
  await advancing(end - 0.05);
  await stopped(end);
  await root.locator('[data-lg-replay]').click();
  await center(root);
  assert.equal(await root.getAttribute('data-stage'), '0');
  await advancing(0);
}

for (const lang of ['zh', 'en']) {
  for (const mobile of [false, true]) {
    for (const motion of ['no-preference', 'reduce']) {
      test(`A01 ${lang} ${mobile ? 'mobile' : 'desktop'} ${motion}`, { timeout: 90_000 },
        t => exercise(t, lang, mobile, motion));
    }
  }
}
