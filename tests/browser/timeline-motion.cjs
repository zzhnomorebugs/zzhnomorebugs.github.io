const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const baseUrl = process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/';
let browser;
before(async () => {
  browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL });
});
after(async () => { await browser?.close(); });

test('timeline builds views on demand and applies the current topic on return', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(new URL('timeline/?view=vertical', baseUrl).href);
  const journey = page.locator('.journey-card');
  const gantt = page.locator('.gantt-project');
  const all = await page.locator('.vertical-project').count();
  assert.ok(all > 0);
  assert.equal(await journey.count(), 0);
  assert.equal(await gantt.count(), 0);
  const change = view => page.locator(`[data-view="${view}"]`).click();
  const ids = cards => cards.evaluateAll(items => items.map(c => c.dataset.project).sort());
  await change('journey');
  assert.equal(await journey.count(), all);
  await change('gantt');
  await page.locator('[data-topic="0"]').click();
  const filtered = await ids(gantt);
  assert.ok(filtered.length > 0 && filtered.length < all);
  await change('journey');
  assert.deepEqual(await ids(journey), filtered);
  await change('vertical');
  assert.deepEqual(await ids(page.locator('.vertical-project')), filtered);
});

async function sampleMotion(card, reverseAtWidth) {
  const toggle = card.querySelector('.vertical-project__toggle');
  const details = card.querySelector('.vertical-project__details');
  const summary = card.querySelector('.vertical-project__summary');
  const range = document.createRange();
  range.selectNodeContents(summary);
  const neighbor = document.querySelector('article[data-project="physics-mediated-diffusion"]');
  const titles = [card, neighbor].map(project => [...project.querySelectorAll('.vertical-project__name')].map(name => {
    const lines = document.createRange();
    lines.selectNodeContents(name);
    return { name, lines, layouts: new Set(), samples: 0 };
  }));
  function sample() {
    for (const layer of titles.flat()) {
      if (Number(getComputedStyle(layer.name.parentElement).opacity) <= 0.05) continue;
      const rects = layer.lines.getClientRects();
      if (!rects.length || !layer.name.checkVisibility({ visibilityProperty: true })) continue;
      layer.layouts.add([getComputedStyle(layer.name).fontSize, layer.name.clientWidth, rects.length].join('/'));
      layer.samples++;
    }
    const style = getComputedStyle(details);
    const visible = style.visibility === 'visible' && parseFloat(style.opacity) > 0.05 &&
      details.getBoundingClientRect().bottom > summary.getBoundingClientRect().top + 1;
    return {
      width: card.getBoundingClientRect().width,
      text: visible ? [summary.clientWidth, range.getClientRects().length] : null,
    };
  }

  const frames = [sample()];
  const deadline = performance.now() + 3000;
  let reversed = false, moved = false, stableFrames = 0;
  toggle.click();
  do {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const frame = sample();
    const previous = frames.at(-1);
    frames.push(frame);
    if (Math.abs(frame.width - previous.width) > 0.1) {
      moved = true;
      stableFrames = 0;
    } else {
      stableFrames++;
    }
    if (reverseAtWidth && !reversed && frame.width >= reverseAtWidth) {
      toggle.click();
      reversed = true;
      stableFrames = 0;
    }
    if (moved && stableFrames >= 5 && (!reverseAtWidth || reversed)) break;
  } while (performance.now() < deadline);
  const titleSamples = titles.map(layers => layers.map(({ layouts, samples }) => ({ layouts: [...layouts], samples })));
  return { frames, titleSamples, reversed, expanded: toggle.getAttribute('aria-expanded'), inert: details.inert };
}

function assertIntermediateSizes(frames, start, end) {
  const low = Math.min(start, end) + 1;
  const high = Math.max(start, end) - 1;
  const widths = frames.map(frame => Math.round(frame.width)).filter(width => width > low && width < high);
  assert.ok(new Set(widths).size >= 2, 'the card passes through multiple rendered sizes');
}

for (const mobile of [false, true]) {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    test(`timeline text remains composed during motion (${mobile ? 'mobile' : 'desktop'}, ${reducedMotion})`, async t => {
      const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        isMobile: mobile, hasTouch: mobile, reducedMotion,
      });
      t.after(() => page.close());
      const path = mobile ? 'zh/timeline/' : 'timeline/';
      await page.goto(new URL(path, baseUrl.replace(/\/?$/, '/')).href, { waitUntil: 'domcontentloaded' });
      const card = page.locator('article[data-project="differentiable-lc"]');
      await card.locator('.vertical-project__toggle').scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      const open = await card.evaluate(sampleMotion);
      const shut = await card.evaluate(sampleMotion);
      const small = open.frames[0].width;
      const large = open.frames.at(-1).width;
      assert.ok(large > small + 5);
      assertIntermediateSizes(open.frames, small, large);
      assertIntermediateSizes(shut.frames, large, small);
      assert.equal(open.expanded, 'true');
      assert.equal(open.inert, false);
      assert.equal(shut.expanded, 'false');
      assert.equal(shut.inert, true);
      assert.ok(Math.abs(shut.frames.at(-1).width - small) < 1);

      const text = open.frames.at(-1).text;
      assert.ok(text && text[0] > 0 && text[1] > 0, 'expanded summary occupies text lines');
      for (const frame of [...open.frames, ...shut.frames]) {
        if (frame.text) assert.deepEqual(frame.text, text, 'visible summary keeps its width and line count');
      }

      const reversal = await card.evaluate(sampleMotion, small + (large - small) * 0.4);
      assert.ok(reversal.reversed);
      assert.equal(reversal.expanded, 'false');
      assert.equal(reversal.inert, true);
      assert.ok(Math.abs(reversal.frames.at(-1).width - small) < 1);
      for (const motion of [open, shut, reversal]) {
        for (const layers of motion.titleSamples) {
          assert.ok(layers.some(layer => layer.samples >= 2), 'each project has visible title samples');
          for (const layer of layers) {
            assert.ok(layer.layouts.length <= 1, `a visible title layer keeps its type size and wrapping: ${layer.layouts}`);
          }
        }
      }
    });
  }
}
