const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = (process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/').replace(/\/?$/, '/');
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

// Check the actual SVG geometry, not just the clock or the playback label.
async function moves(root, [selector, attr]) {
  const frames = new Set();
  const deadline = performance.now() + 8000;
  while (performance.now() < deadline) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const marks = [...root.querySelectorAll(selector)].filter(node =>
      node.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    const values = marks.map(node => node.getAttribute(attr));
    if (marks.length && frames.add(values.join(',')).size >= 4) return true;
  }
  return false;
}

async function checkPlayer(page, kind, lang) {
  const model = kind === 'model';
  const id = '#dns-' + kind + '-animation';
  const root = page.locator(id + '[data-project-animation]');
  const steps = root.locator('[data-dns-step]');
  const toggle = root.locator('[data-dns-toggle]');
  const seek = root.locator('[data-dns-seek]');
  const center = () => root.locator('.dns-stage').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const leave = () => page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  const time = () => root.evaluate(el => Number(el.dataset.time));
  const running = from => page.waitForFunction(([id, from]) => +document.querySelector(id).dataset.time > from, [id, from]);
  async function stopped(expected) {
    await page.waitForTimeout(100); // Allow the intersection observer to run after scrolling.
    const start = expected ?? await time();
    await page.waitForTimeout(150);
    assert.equal(await time(), start, kind + ' should stay paused');
    return start;
  }
  const background = hidden => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

  assert.equal(await time(), 0);
  assert.equal(await steps.count(), model ? 5 : 3);
  assert.match(await steps.first().textContent(), lang === 'zh' ? /\p{Script=Han}/u : /[a-z]/i);
  assert.ok(await root.locator('mjx-math').count());
  assert.equal(await root.locator('mjx-merror, [data-mjx-error]').count(), 0);
  await center();
  assert.ok(await root.evaluate(moves, model ? ['[data-dns-scan]', 'x1'] : ['[data-dns-dot]', 'cy']), 'autoplay');
  await leave();
  const outside = await stopped();
  await center();
  await running(outside);
  await background(true);
  const hidden = await stopped();
  await background(false);
  await running(hidden);
  await toggle.click();
  const paused = await time();
  await leave();
  await stopped(paused);
  await center();
  await stopped(paused);

  const stageHeight = await root.locator('.dns-stage').evaluate(el => el.clientHeight);
  for (let i = 0; i < await steps.count(); ++i) {
    await steps.nth(i).click();
    assert.equal(await root.getAttribute('data-stage'), String(i));
    const cue = root.locator('.dns-cue > span:visible');
    assert.equal(await cue.count(), 1, 'only the current explanation is visible');
    assert.ok(await cue.evaluate(el => [...el.querySelectorAll('mjx-math')].every(m =>
      m.checkVisibility({ visibilityProperty: true, opacityProperty: true }))), 'the cue includes visible math');
    assert.equal(await root.locator('.dns-stage').evaluate(el => el.clientHeight), stageHeight);
    const scene = root.locator('[data-dns-scene][aria-hidden=false]');
    if (model) assert.equal(await scene.count(), 1);
    if (model && i === 2) {
      const cells = scene.locator('[data-dns-weight-cell]');
      assert.equal(await cells.count(), 9);
      assert.ok(await cells.evaluateAll(nodes => nodes.every(node => {
        const { width, height } = node.getBoundingClientRect();
        return width > 0 && width === height;
      })), 'the nine interaction weights occupy square cells');
    }
    if (model && (i === 2 || i === 4)) {
      const circles = scene.locator('.dns-network svg > circle');
      assert.equal(await circles.count(), 3);
      const sides = await circles.evaluateAll(nodes => {
        const centers = nodes.map(node => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return [x + width / 2, y + height / 2];
        });
        return centers.map(([x, y], j) => {
          const [u, v] = centers[(j + 1) % 3];
          return Math.hypot(x - u, y - v);
        });
      });
      assert.ok(Math.min(...sides) > 0 && Math.max(...sides) - Math.min(...sides) <= 1,
        `scene ${i + 1} network must be equilateral, measured sides ${sides}`);
    }
    assert.ok(await root.evaluate(el => {
      const width = document.documentElement.clientWidth;
      return el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= width + 1 &&
        [...el.querySelectorAll('mjx-math')].every(m => {
          if (!m.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return true;
          const rect = m.getBoundingClientRect();
          return rect.left >= -1 && rect.right <= width + 1;
        });
    }), kind + ' stage ' + i + ' fits');
  }

  await seek.scrollIntoViewIfNeeded();
  const bar = await seek.boundingBox();
  const drag = fraction => page.mouse.move(bar.x + fraction * bar.width, bar.y + bar.height / 2, { steps: 6 });
  await drag(0.04);
  await page.mouse.down();
  assert.equal(await root.getAttribute('data-stage'), '0');
  await drag(0.95);
  await page.mouse.up();
  assert.equal(await root.getAttribute('data-stage'), model ? '4' : '2');
  await seek.press('End');
  await stopped(model ? 70 : 30);
  await seek.evaluate((slider, at) => {
    slider.value = at;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }, model ? 34 : 18);
  assert.equal(await root.getAttribute('data-stage'), model ? '2' : '1');
  await center();
  if (model) {
    await toggle.click();
    assert.ok(await root.evaluate(moves, ['[data-dns-edge]', 'stroke-width']), 'incoming weights change after resume');
  } else {
    const weights = () => root.locator('[data-dns-weight]').evaluateAll(nodes => nodes.map(n => Number(n.textContent)));
    const values = await weights();
    assert.ok(values.slice(0, 3).every(w => w > 0));
    assert.deepEqual(values.slice(3), [1, 0, 0]);
    const logits = root.locator('[data-dns-logit]');
    assert.equal(await logits.count(), 3);
    await toggle.click();
    for (const input of await logits.all()) await input.press('Home');
    assert.equal(await root.getAttribute('data-dns-manual'), 'true');
    await stopped();
    assert.deepEqual(await weights(), Array(6).fill(0.333));
  }
  await root.locator('[data-dns-replay]').click();
  await center();
  assert.equal(await root.getAttribute('data-stage'), '0');
  await running(0);
  assert.notEqual(await root.getAttribute('data-dns-manual'), 'true');
}

for (const lang of ['zh', 'en']) for (const width of [1366, 390]) for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`DNS ${lang} ${width} ${reducedMotion}`, { timeout: 60000 }, async t => {
    const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion, isMobile: width < 600 });
    t.after(() => page.close());
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const url = new URL((lang === 'zh' ? 'zh/' : '') + 'research/learning-to-decouple/', base);
    assert.ok((await page.goto(url.href, { timeout: 30000 })).ok());
    await page.evaluate(async () => { await window.MathJax.startup.promise; await document.fonts.ready; });
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), reducedMotion === 'reduce');
    await checkPlayer(page, 'model', lang);
    await checkPlayer(page, 'projection', lang);
    assert.deepEqual(errors, []);
  });
}
