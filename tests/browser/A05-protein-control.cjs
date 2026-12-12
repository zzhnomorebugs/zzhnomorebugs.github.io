// Run against a local Jekyll preview with node --test tests/browser/A05-protein-control.cjs
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/';
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

// Check actual SVG path endpoints in screen coordinates, including responsive scaling.
function inspectDiagram(root, stage) {
  const view = root.querySelector('[data-training-view="' + stage + '"]');
  const svg = [...view.querySelectorAll('[data-training-diagram]')].find(el => el.getBoundingClientRect().width);
  const node = id => svg.querySelector('[data-flow-node="' + id + '"]');
  const box = id => node(id).querySelector('.pt-box').getBoundingClientRect();
  const edge = id => svg.querySelector('[data-flow-edge="' + id + '"]');
  const check = (ok, message) => { if (!ok) throw new Error(stage + ': ' + message); };
  check(!view.inert && getComputedStyle(svg).visibility === 'visible', 'active diagram is visible');
  const frozen = stage === 'generate' ? ['prior', 'residual'] : stage === 'adapt' ? ['prior'] : [];
  for (const id of frozen) {
    check(node(id).dataset.networkState === 'frozen' && node(id).querySelector('[data-frozen-overlay]'), id + ' is frozen');
  }
  function route(id, from, to) {
    const line = edge(id);
    check(line && getComputedStyle(line).markerEnd !== 'none', 'missing arrow ' + id);
    for (const [target, distance] of [[from, 0], [to, line.getTotalLength()]]) {
      const p = line.getPointAtLength(distance).matrixTransform(line.getScreenCTM());
      const b = box(target);
      check(p.x >= b.left - 2 && p.x <= b.right + 2 && p.y >= b.top - 2 && p.y <= b.bottom + 2 &&
        Math.min(Math.abs(p.x - b.left), Math.abs(p.x - b.right), Math.abs(p.y - b.top), Math.abs(p.y - b.bottom)) < 2,
        id + ' must touch ' + target);
    }
  }
  if (stage !== 'pretrain') {
    route('prior-output', 'prior', 'sum');
    route('add-guidance', 'residual', 'sum');
    route('merged-output', 'sum', 'prediction');
  }
  if (stage !== 'generate') {
    const target = stage === 'pretrain' ? 'prior' : 'residual';
    check(node(target).dataset.networkState === 'trainable', target + ' trains');
    check(svg.querySelectorAll('[data-flow-edge="learn"]').length === 1 &&
      getComputedStyle(edge('learn')).strokeDasharray !== 'none', 'one dashed update');
    route('supervise', 'clean', 'loss');
    route('learn', 'loss', target);
    return;
  }
  check(!node('loss') && !node('clean') && !edge('learn') && !edge('supervise'), 'no training path');
  route('sample', 'prediction', 'sampler');
  route('return', 'sampler', 'state');
  check(getComputedStyle(edge('return')).strokeDasharray === 'none', 'the loop must not look like backpropagation');
  check([...svg.querySelectorAll('.pt-edge-label')].every(text => text.textContent.trim()), 'edge labels rendered');
  const boxes = ['prior', 'residual', 'sum', 'prediction', 'sampler', 'state'].map(box);
  boxes.push(root.querySelector('[data-training-example]').getBoundingClientRect());
  for (const [index, a] of boxes.entries()) {
    check(a.width && a.height && a.left >= -1 && a.right <= innerWidth + 1, 'box ' + index + ' fits');
    for (const b of boxes.slice(0, index)) {
      check(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1,
        'overlap at box ' + index);
    }
  }
  check(root.scrollWidth <= root.clientWidth + 1, 'no horizontal overflow');
}

// Sample the incoming artwork over successive real frames, not just the clock.
async function playHandoff(root, stage) {
  const incoming = root.querySelector('[data-training-view="' + stage + '"]');
  root.querySelector('[data-training-play]').click();
  const frames = new Set();
  const deadline = performance.now() + 3000;
  while (frames.size < 3 && performance.now() < deadline) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const { opacity, visibility } = getComputedStyle(incoming);
    if (visibility === 'visible' && opacity > 0 && opacity < 1) frames.add(opacity);
  }
  return frames.size;
}

for (const lang of ['zh', 'en']) for (const width of [390, 1440]) for (const reducedMotion of ['reduce', 'no-preference']) {
  test('Protein control ' + [lang, width, reducedMotion].join(' '), { timeout: 60000 }, async t => {
    const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: width < 500, hasTouch: width < 500, reducedMotion });
    t.after(() => page.close());
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => {
      if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource:')) errors.push(msg.text());
    });
    const url = new URL((lang === 'zh' ? 'zh/' : '') + 'research/protein-control/', base.replace(/\/?$/, '/'));
    assert.ok((await page.goto(url.href, { timeout: 30000 })).ok());
    await page.evaluate(async () => { await window.MathJax?.startup?.promise; await document.fonts.ready; });
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), reducedMotion === 'reduce');
    const root = page.locator('[data-protein-training][data-training-ready]');
    const progress = root.locator('[data-training-progress]');
    const play = root.locator('[data-training-play]');
    const center = () => root.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const seek = time => progress.evaluate((el, t) => {
      el.value = t;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, time);
    const advancing = () => page.waitForFunction(() => {
      const value = Number(document.querySelector('[data-training-progress]').value);
      return document.querySelector('[data-training-playing][data-training-stage="pretrain"]') && value > 0 && value < 5;
    });
    // Headless Chromium cannot reliably background a tab on focus changes.
    const hide = hidden => page.evaluate(async value => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
      for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve));
    }, hidden);

    assert.equal(await progress.inputValue(), '0');
    await center();
    await advancing();
    await hide(true);
    assert.equal(await root.getAttribute('data-training-playing'), null);
    await hide(false);
    await advancing();
    await play.click();
    const paused = await progress.inputValue();
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await hide(true);
    await center();
    await hide(false);
    assert.equal(await progress.inputValue(), paused);
    assert.equal(await root.getAttribute('data-training-playing'), null);

    await seek(9.9);
    assert.equal(await root.evaluate(playHandoff, 'adapt'), 3);
    await seek(21.1);
    assert.equal(await root.evaluate(playHandoff, 'generate'), 3);
    const heights = [];
    for (const [time, beat, visible] of [[30, 'normalize', 1], [23, 'prior', 0], [27, 'residual', 0]]) {
      await seek(time);
      const { cues, result, height, glyph } = await root.evaluate(el => {
        const current = [...el.querySelectorAll('[data-training-cue]')].filter(
          cue => getComputedStyle(cue).visibility === 'visible'
        );
        const symbol = current[0].querySelector('mjx-container');
        return {
          cues: current.map(cue => cue.dataset.trainingCue),
          result: Number(getComputedStyle(el.querySelector('[data-guided-prob]')).opacity),
          height: el.offsetHeight,
          glyph: symbol && getComputedStyle(symbol).visibility
        };
      });
      assert.deepEqual(cues, [beat]);
      assert.equal(glyph, 'visible');
      assert.equal(result, visible);
      heights.push(height);
    }
    assert.equal(new Set(heights).size, 1);
    await progress.press('End');
    await root.evaluate(inspectDiagram, 'generate');
    const example = root.locator('[data-training-example]');
    assert.ok(await example.locator('mjx-container').count() > 0);
    assert.equal(await root.locator('mjx-merror').count(), 0);
    const rows = example.locator('[data-example-row]');
    assert.equal(await rows.count(), 2);
    // The zero-residual column normalizes [1, 0]. Guidance adds [0, 2] before softmax.
    for (const [attr, residual] of [['data-prior-prob', 0], ['data-guided-prob', 2]]) {
      const values = (await rows.locator('[' + attr + ']').allTextContents()).map(parseFloat);
      const alpha = Math.E / (Math.E + Math.exp(residual));
      assert.deepEqual(values, [alpha, 1 - alpha].map(p => Math.round(1000 * p) / 10));
      assert.ok(Math.abs(values[0] + values[1] - 100) < 0.01);
    }

    for (const [mid, time, stage] of [[21.8, 20, 'adapt'], [10.6, 9, 'pretrain']]) {
      await seek(mid);
      assert.equal(await root.getAttribute('data-training-part'), 'transition');
      if (mid === 21.8) {
        for (const id of ['loss', 'sampler']) {
          const opacity = await root.locator('[data-training-diagram]:visible [data-flow-node="' + id + '"]').last()
            .evaluate(el => Number(getComputedStyle(el).opacity));
          assert.ok(opacity < 0.01, id + ' fades out before a different label appears');
        }
      }
      await seek(time);
      await root.evaluate(inspectDiagram, stage);
    }
    await root.locator('[data-training-jump="generate"]').click();
    await page.locator('[data-training-stage="generate"]:not([data-training-playing]) [aria-current="step"][data-training-jump="generate"]').waitFor();
    await root.evaluate(inspectDiagram, 'generate');
    await progress.press('End');
    assert.equal(await play.textContent(), await root.getAttribute('data-replay-label'));
    await play.click();
    await advancing();
    await root.evaluate(inspectDiagram, 'pretrain');
    assert.deepEqual(errors, []);
  });
}
