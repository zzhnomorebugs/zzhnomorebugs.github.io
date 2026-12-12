const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const base = (process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/').replace(/\/?$/, '/');
const field = 'svg[data-rt-field="sample"]';
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

const press = (root, selector) => root.locator(selector).evaluate(button => button.click());
const jump = (root, step) => press(root, `[data-rt-step="${step}"]`);
const seek = (input, value) => input.evaluate((element, value) => {
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
}, value);

async function checkWidth(root) {
  const overflow = await root.evaluate(element => [document.documentElement, element, element.querySelector('.rt-screen')]
    .map(box => box.scrollWidth - box.clientWidth));
  assert.ok(overflow.every(px => px <= 1), `Horizontal overflow (page, chapter, diagram): ${overflow}`);
}

// Seek close to a transition, then let real frames advance. Verify the moving atom
// or the bond itself changes while the player is running, not just the range value.
async function checkMotion(root, progress, selector, attribute) {
  await root.locator('.rt-screen').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await seek(root.locator('input[id^="rt-progress-"]'), progress);
  const motion = await root.evaluate(async (element, { selector, attribute }) => {
    const play = element.querySelector('[data-rt-play]');
    const item = element.querySelector(selector);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const states = new Set();
    play.click();
    for (let i = 0; i < 30 && states.size < 3; i++) {
      await frame();
      const rect = item.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(item).visibility !== 'visible') continue;
      if (!attribute) states.add([rect.x, rect.y].join(','));
      else {
        const fraction = Number(element.querySelector('[data-rt-field="sample"]').dataset[attribute]);
        const opacity = Number(item.getAttribute('opacity'));
        if (fraction > 0 && fraction < 1 && opacity > 0 && opacity < 1) states.add(opacity);
      }
    }
    play.click();
    return states.size;
  }, { selector, attribute });
  assert.equal(motion, 3, `Expected distinct intermediate frames for ${selector}`);
}

async function alignment(root) {
  return root.evaluate(element => ['source', 'target'].map(side => {
    const row = element.querySelector(`[data-rt-aligned="${side}"]`);
    return [...row.querySelectorAll('[data-rt-token]')].map(({ dataset: d }) =>
      [Number(d.slot), d.rtToken, d.element]).sort((a, b) => a[0] - b[0]);
  }));
}

async function checkOrders(root, data) {
  for (const [index, route] of data.cases.entries()) {
    await jump(root, 0);
    await press(root, `[data-rt-sample="${index}"]`);
    assert.ok(await root.locator(`[data-rt-route-link="${index}"]`).evaluate(path => path.getTotalLength() > 0));
    for (const [option, atom] of route.roots.entries()) {
      await jump(root, 1);
      const button = root.locator(`[data-rt-root-option="${option}"]`);
      assert.equal(await button.getAttribute('data-root'), atom);
      await button.evaluate(el => el.click());
      await jump(root, 2);
      const ids = data.orders[atom].concat([...'MNOPQR']);
      const expected = [false, true].map(target => ids.map((id, i) =>
        [i + 1, id, i < 12 ? data.elements[id] : target ? route.extra[i - 12] : '∅']));
      assert.deepEqual(await alignment(root), expected);
      const mapped = await root.evaluate(el => [...el.querySelectorAll('[data-rt-aligned]')].map(row =>
        [...row.querySelectorAll('[data-rt-bond-id]')].map(path =>
          [path.dataset.rtBondId, path.dataset.slots, path.dataset.order])));
      for (const edges of mapped) {
        for (const [pair, slots] of edges) {
          assert.equal(slots, [...pair].map(id => ids.indexOf(id) + 1).join('-'));
        }
      }
      assert.equal(mapped[1].find(([pair]) => pair === 'BC')[2], index === 2 ? '1' : '2');
      await checkWidth(root);
    }
  }
  // β puts the oxygen with map ID 3 at position 12 even though it is bonded to β.
  await jump(root, 1);
  await press(root, '[data-rt-root-option][data-root="B"]');
  await checkMotion(root, 765, '[data-rt-aligned="source"] [data-rt-token="C"]');
  const slider = root.locator('#rt-progress-a');
  await seek(slider, 975);
  const end = await alignment(root);
  // Check moving arcs against the fixed position numbers in SVG coordinates.
  for (const value of [732, 753, 800, 857]) {
    await seek(slider, value);
    const clear = await root.locator('[data-rt-alignment] svg').evaluate(svg => {
      const { width, height } = svg.viewBox.baseVal;
      return [...svg.querySelectorAll('path')].every(path => {
        const { x, y, width: w, height: h } = path.getBBox();
        return x >= 0 && x + w <= width && y > 15 && y + h <= height;
      });
    });
    assert.ok(clear, 'All bond arcs fit below the position labels and inside the drawing');
  }
  assert.equal(end[0][11][1], 'C');
  await seek(slider, 680);
  assert.equal((await alignment(root))[0][2][1], 'C');
  await seek(slider, 975);
  assert.deepEqual(await alignment(root), end);
}

async function sample(root) {
  return root.locator(field).evaluate(svg => [...svg.querySelectorAll('[data-rt-field-node], [data-rt-field-edge]')]
    .map(({ dataset: d }) => [d.rtFieldNode || d.rtFieldEdge, d.sampledToken]));
}

async function checkFlow(root, data) {
  await checkMotion(root, 230, field + ' [data-rt-field-edge="20-21"]', 'time');
  await checkMotion(root, 417, field + ' [data-rt-field-edge="20-21"]', 'collapse');
  for (const time of [0, 1, 0.45]) {
    await jump(root, 1);
    await seek(root.locator('input[data-rt-time]'), time);
    const svg = root.locator(field);
    const node = svg.locator('[data-rt-field-node="21"]');
    assert.equal(Number(await svg.getAttribute('data-time')), time);
    assert.equal(Number(await node.getAttribute('data-source-probability')), 1 - time);
    assert.equal(Number(await node.getAttribute('data-target-probability')), time);
    assert.equal(Number(await svg.locator('[data-rt-field-edge="20-21"]').getAttribute('opacity')), time);
    assert.equal(Number(await svg.locator('[data-rt-field-edge="1-13"]').getAttribute('opacity')), 1 - time);
    await checkWidth(root);
    await jump(root, 2);
    const draw = Object.fromEntries(await sample(root));
    for (const token of [...data.nodes, ...data.edges]) {
      const id = token.id || `${token.a}-${token.b}`;
      const valid = time === 0 ? [token.source] : time === 1 ? [token.target] : [token.source, token.target];
      assert.ok(valid.includes(draw[id]), `Unexpected token at ${id} for t=${time}: ${draw[id]}`);
    }
  }
  const drawn = await sample(root);
  await jump(root, 3);
  await checkWidth(root);
  assert.deepEqual(await sample(root), drawn);
  const loss = root.locator('.rt-loss'), loop = root.locator('.rt-loop');
  assert.equal(await loss.getAttribute('aria-hidden'), 'false');
  assert.equal(await loop.getAttribute('aria-hidden'), 'true');
  await seek(root.locator('#rt-progress-b'), 670);
  const prediction = Number(await root.locator('[data-rt-predictions]').evaluate(el => el.style.opacity));
  assert.ok(prediction > 0 && prediction < 1);
  await jump(root, 4);
  assert.equal(await loss.getAttribute('aria-hidden'), 'true');
  assert.equal(await loop.getAttribute('aria-hidden'), 'false');
  await checkWidth(root);
  await seek(root.locator('#rt-progress-b'), 840);
  const fan = await root.locator('[data-rt-denoise-links]').evaluate(el => ({
    progress: Number(el.dataset.progress),
    connected: [...el.querySelectorAll('[data-rt-denoise-link]')].filter(path => path.getTotalLength() > 0).length
  }));
  assert.ok(fan.progress > 0 && fan.progress < 1);
  assert.equal(fan.connected, data.nodes.length);
  await seek(root.locator('#rt-progress-b'), 1000);
  assert.equal(await root.locator('[data-rt-clean-endpoint]').getAttribute('opacity'), '1');
  await seek(root.locator('#rt-progress-b'), 550);
  assert.deepEqual(await sample(root), drawn, 'Seeking back must recover the same sample');
}

for (const lang of ['zh', 'en']) for (const reducedMotion of ['no-preference', 'reduce']) {
  const width = (lang === 'zh') === (reducedMotion === 'reduce') ? 390 : 1366;
  test(`retro ${lang} ${width}px ${reducedMotion} graph ordering and sampling`, async t => {
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    page.setDefaultTimeout(8_000);
    const response = await page.goto(base + (lang === 'zh' ? 'zh/' : '') + 'research/retro/', { timeout: 30_000 });
    assert.ok(response?.ok());
    const data = await page.evaluate(async () => {
      await window.MathJax?.startup?.promise;
      await document.fonts.ready;
      return window.RETRO_TRAINING_DATA;
    });
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), reducedMotion === 'reduce');
    const a = page.locator('#retro-order-animation'), b = page.locator('#retro-flow-animation');
    assert.equal(await page.locator('#retro-pipeline-animation mjx-merror').count(), 0);
    assert.ok(await b.locator('.rt-equation mjx-container').count() >= 3);
    for (const root of [a, b]) {
      await root.locator('.rt-screen').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const slider = root.locator('input[id^="rt-progress-"]');
      const start = Number(await slider.inputValue());
      await page.waitForFunction(({ id, start }) => Number(document.getElementById(id).value) > start,
        { id: await slider.getAttribute('id'), start });
      await press(root, '[data-rt-play]');
    }
    await jump(b, 2);
    const original = await sample(b);
    await checkOrders(a, data);
    await press(a, '[data-rt-redraw]');
    assert.deepEqual(await sample(b), original, 'A must not resample B');
    await checkFlow(b, data);
    assert.deepEqual(await sample(b), original, 'Returning to t=0.45 must recover all previous draws');
    // A new independent draw can occasionally match the old one.
    let changed = false;
    for (let i = 0; i < 4 && !changed; i++) {
      await press(b, '[data-rt-redraw]');
      await jump(b, 2);
      const next = await sample(b);
      changed = next.some(([, token], j) => token !== original[j][1]);
    }
    assert.ok(changed, 'Explicit redraw should resample the discrete graph');
    assert.equal(Number(await b.locator(field).getAttribute('data-time')), 0.45);
  });
}
