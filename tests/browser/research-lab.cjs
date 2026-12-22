const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const base = process.env.PROJECT_ANIMATION_URL || 'http://127.0.0.1:4000/';
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.PROJECT_ANIMATION_BROWSER_CHANNEL }); });
after(async () => browser?.close());

async function visit(t, locale, width, motion) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: motion });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(8000);
  const path = (locale === 'zh' ? 'zh/' : '') + 'research/demos/';
  const response = await page.goto(new URL(path, base).href);
  assert.ok(response.ok());
  assert.equal(await page.locator('.research-demo').count(), 5);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  return page;
}

async function seek(input, value) {
  await input.evaluate((el, x) => {
    el.value = x;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

for (const [locale, width] of [['zh', 390], ['en', 1360]]) {
  test(locale + ': observation, interpolation and reconstruction controls', async t => {
    const page = await visit(t, locale, width, 'no-preference');
    const signs = page.locator('.demo-sign:visible');
    assert.equal(await signs.count(), 4);
    await page.locator('label[for="observe-both"]').click();
    await signs.nth(7).waitFor({ state: 'visible' });
    assert.equal(await signs.count(), 8);
    await page.locator('label[for="observe-second"]').click();
    await page.locator('.demo-x1 .demo-sign').first().waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.demo-x1 .demo-sign:visible').count(), 0);
    assert.equal(await page.locator('.demo-x2 .demo-sign:visible').count(), 4);
    const field = page.locator('[data-lab-field]');
    const snapshot = () => field.evaluate(el => [
      ...Array.from(el.querySelectorAll('canvas'), c => c.toDataURL()),
      el.querySelector('[data-rmse]').textContent
    ]);
    const initial = await snapshot();
    for (const fraction of [5, 50, 95]) {
      await seek(page.locator('#lab-gap'), fraction);
      const counts = await page.locator('[data-lab-field] canvas').evaluateAll(list => {
        const [obs, result, ref] = list.map(c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
        let masked = 0, changed = 0;
        for (let i = 0; i < obs.length; i += 4) {
          if (obs[i] === 193 && obs[i+1] === 200 && obs[i+2] === 206) masked++;
          else if (ref[i] !== result[i] || ref[i+1] !== result[i+1] || ref[i+2] !== result[i+2]) changed++;
        }
        return [masked * 400 / obs.length, changed];
      });
      assert.deepEqual(counts, [fraction, 0]);
      assert.ok(Number(await page.locator('[data-rmse]').textContent()) > 0);
    }
    await seek(page.locator('#lab-gap'), 50);
    assert.deepEqual(await snapshot(), initial, 'revisiting a fraction restores the same solution');
    await field.locator('button').click();
    const moved = await snapshot();
    assert.notEqual(moved[0], initial[0], 'moving gaps invalidates the observed field');
    assert.notEqual(moved[1], initial[1], 'moving gaps invalidates the interpolation');
    assert.equal(moved[2], initial[2], 'the reference stays fixed');
    await seek(page.locator('.demo-split input'), 72);
    assert.equal(await page.locator('.demo-split').evaluate(el => el.style.getPropertyValue('--split')), '72%');
  });

  for (const motion of ['no-preference', 'reduce']) {
    test(locale + ' ' + motion + ': synchronized trajectories and manual pause', async t => {
      const page = await visit(t, locale, width, motion);
      for (const id of ['physics', 'molecules']) {
        const panel = page.locator('#' + id + ' .research-demo__panel');
        const button = panel.locator('button');
        const input = panel.locator('input');
        const current = () => input.inputValue();
        const initial = await current();
        await panel.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.waitForFunction(([id, old]) => document.querySelector('#' + id + ' input').value !== old, [id, initial]);
        await button.click();
        const paused = await current();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(200);
        await panel.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.waitForTimeout(1200);
        assert.equal(await current(), paused);
        await seek(input, 4);
        if (id === 'physics') {
          await page.waitForFunction(() => [...document.querySelectorAll('#physics video')].every(v =>
            !v.seeking && Math.abs(v.currentTime - 1.8) < .02));
        } else {
          const snapshots = await panel.evaluate(async el => {
            const canvas = el.querySelector('canvas');
            const input = el.querySelector('input');
            const snapshots = new Set();
            el.querySelector('button').click();
            const deadline = performance.now() + 5000;
            while (input.value === '4' && performance.now() < deadline) {
              await new Promise(requestAnimationFrame);
              snapshots.add(canvas.toDataURL());
            }
            return snapshots.size;
          });
          assert.ok(snapshots > 2, 'should render intermediate frames during transition');
          assert.notEqual(await current(), '4');
          continue;
        }
        await button.click();
        await page.waitForFunction(() => document.querySelector('#physics input').value !== '4');
      }
    });
  }
}
