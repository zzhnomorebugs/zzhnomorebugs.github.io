// Run after a Jekyll build with TRAVEL_SITE_DIR=_site, or use a local preview.
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const site = process.env.TRAVEL_SITE_DIR && path.resolve(process.env.TRAVEL_SITE_DIR);
const base = new URL(site ? 'http://travel.test/' : process.env.TRAVEL_POSITION_URL || 'http://127.0.0.1:4000/');
const albums = [
  {
    slug: 'iclr-2025-singapore', count: 62, chapter: 'arrival', first: '003',
    start: ['190', '18:09', /松发|Song Fa/i], next: ['197', '12:23'],
    other: ['286', '18:05', /樟宜|Changi/i],
    jump: ['197', '12:23'],
  },
  {
    slug: 'iclr-2026-rio', count: 214, chapter: 'part-flights', first: '001',
    start: ['715', '17:44', /蛇口|Shekou/i], next: ['001', '20:37', /浦东|Pudong/i],
    other: ['081', '13:45', /Riocentro/i],
    jump: ['703', '00:32'],
  },
  {
    slug: 'icml-2026-seoul', count: 136, chapter: 'day-05', first: '001',
    start: ['154', '11:33', /COEX/i], next: ['159', '12:29'],
    other: ['215', '19:32', /鹤洞|Hakdong/i], neighbor: ['226', '21:24', /蚕室|Jamsil/i],
    jump: ['203', '11:26'],
  },
];

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.TRAVEL_POSITION_BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

async function visit(t, pathname, mobile) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: mobile ? 'reduce' : 'no-preference',
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], 'Uncaught page errors');
  });
  page.setDefaultTimeout(8_000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base.origin) return route.abort();
    if (!site) return route.continue();
    const file = path.resolve(site, '.' + decodeURIComponent(url.pathname), url.pathname.endsWith('/') ? 'index.html' : '');
    if (!file.startsWith(site + path.sep) || !existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ path: file });
  });
  const response = await page.goto(new URL(pathname, base).href, { waitUntil: 'load', timeout: 30_000 });
  assert.ok(response?.ok(), pathname + ' returned ' + response?.status());
  return page;
}

async function fits(locator) {
  await locator.waitFor({ state: 'visible' });
  const result = await locator.evaluate(element => {
    const box = element.getBoundingClientRect();
    return box.left >= -1 && box.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1;
  });
  assert.ok(result, 'No horizontal overflow at ' + locator);
}

// A locator click can scroll a sticky control back to its original place in
// the document, changing the active photograph before the pointer lands.
async function press(page, locator, mobile) {
  await locator.waitFor({ state: 'visible' });
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  assert.ok(await locator.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [x, y]),
    'Control is reachable at its current position: ' + locator);
  if (mobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function photoInView(page, id) {
  await page.waitForFunction(id => {
    const target = document.getElementById('photo-' + id).getBoundingClientRect();
    const top = document.querySelector('#journal-dates').getBoundingClientRect().bottom;
    return target.top < innerHeight && target.bottom > top;
  }, id);
}

async function checkPhotoRows(page) {
  const rows = await page.locator('.travel-photos').evaluateAll(groups => groups.flatMap(group => {
    const lines = new Map();
    for (const img of group.querySelectorAll('figure img')) {
      const { top, width, height } = img.getBoundingClientRect();
      if (!lines.has(top)) lines.set(top, []);
      lines.get(top).push({
        id: img.closest('figure').id, height,
        expected: width * img.getAttribute('height') / img.getAttribute('width'),
      });
    }
    return [...lines.values()];
  }));
  assert.ok(rows.some(row => row.length > 1), 'Album contains side-by-side photographs');
  for (const row of rows) for (const { id, height, expected } of row) {
    assert.ok(height > 0 && Math.abs(height - expected) < 1, 'Original aspect ratio for ' + id);
    assert.ok(Math.abs(height - row[0].height) < 1, 'Equal image heights in row with ' + id);
  }
}

async function current(page, [id, time, place], viewer = false) {
  const selector = viewer ? 'dialog[open] .trip-track' : '.trip-track:not(dialog *)';
  const track = page.locator(selector + '[data-photo-id="' + id + '"]');
  await fits(track);
  await track.locator('.trip-mini .trip-pin').waitFor({ state: 'visible' });
  if (time) assert.ok((await track.locator('.trip-time').innerText()).includes(time), 'Local time for ' + id);
  if (place) assert.match(await track.locator('.trip-place').innerText(), place);
  if (viewer) {
    const image = page.locator('dialog[open] #viewer-image');
    await fits(image);
    assert.match(await image.getAttribute('src'), new RegExp(id + '\\.(jpg|webp)$'));
    assert.ok((await image.boundingBox()).height > 100, 'Space left for the photo');
  }
  return track;
}

for (const lang of ['zh', 'en']) for (const mobile of [false, true]) {
  const variant = lang + (mobile ? ' mobile' : ' desktop');
  const albumPath = slug => 'travel/' + slug + (lang === 'en' ? '-en' : '') + '.html';
  test('World map and all three journal links ' + variant, async t => {
    const page = await visit(t, lang === 'zh' ? 'zh/travel/' : 'travel/', mobile);
    const atlas = page.locator('.trip-atlas');
    await fits(atlas);
    await fits(atlas.locator('svg:visible').first());
    const hrefs = await atlas.locator('a[href]').evaluateAll(links => links.map(a => a.getAttribute('href')));
    for (const { slug } of albums) {
      assert.ok(hrefs.some(href => new URL(href, base).pathname === new URL(albumPath(slug), base).pathname), slug);
    }
    const covers = page.locator('.travel-cover');
    const destinations = links => links.map(a => a.pathname);
    assert.deepEqual(await covers.evaluateAll(destinations), await atlas.locator('.trip-years a').evaluateAll(destinations));
    const tops = await covers.evaluateAll(links => links.map(a => a.offsetTop));
    assert.equal(new Set(tops).size, mobile ? albums.length : 1);
  });

  for (const { slug, count, chapter, first, start, next, other, neighbor, jump } of albums) {
    test(slug + ' route, viewer and chapter navigation ' + variant, { timeout: 60_000 }, async t => {
      const page = await visit(t, albumPath(slug) + '#photo-' + start[0], mobile);
      await photoInView(page, start[0]);
      await checkPhotoRows(page);
      const track = await current(page, start);
      const expand = track.locator('.trip-expand');
      const wasOpen = await expand.getAttribute('aria-expanded');
      await press(page, expand, mobile);
      assert.equal(await expand.getAttribute('aria-expanded'), String(wasOpen !== 'true'));
      await fits(track.locator('.trip-chart svg'));
      assert.equal(await page.locator('dialog[open]').count(), 0, 'Map controls do not open the viewer');
      await press(page, expand, mobile);
      assert.equal(await expand.getAttribute('aria-expanded'), wasOpen);
      await page.locator('#photo-' + start[0] + ' .photo-open').click();
      const viewer = await current(page, start, true);
      await page.keyboard.press('ArrowRight');
      await current(page, next, true);
      await page.keyboard.press('ArrowLeft');
      await current(page, start, true);
      await press(page, viewer.locator('.trip-expand'), mobile);
      const direction = viewer.locator('[data-step-day="1"]:enabled');
      await press(page, await direction.count() ? direction : viewer.locator('[data-step-day="-1"]'), mobile);
      await press(page, viewer.locator('[data-stop="' + jump[0] + '"]'), mobile);
      await current(page, jump, true);
      await page.keyboard.press('Escape');
      await page.locator('dialog[open]').waitFor({ state: 'detached' });
      await photoInView(page, jump[0]);
      await current(page, jump);

      // Scroll away from a photo hash. A stale hash must not pin the old location.
      await page.locator('#photo-' + other[0]).evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      await current(page, other);
      if (neighbor) {
        // Scrolling picks the first item in a row. Focus can select its neighbor.
        await photoInView(page, neighbor[0]);
        await page.locator('#photo-' + neighbor[0] + ' .photo-open').focus();
        await current(page, neighbor);
      }
      if (mobile) await press(page, page.locator('#journal-dates summary'), true);
      await press(page, page.locator('#journal-dates a[href="#' + chapter + '"]:visible'), mobile);
      await photoInView(page, first);
      await current(page, [first]);
      const coverage = await page.evaluate(() => {
        const ids = [...document.querySelectorAll('main figure[id^="photo-"]')].map(f => f.id.slice(6));
        for (const photo of window.CONCERT_PAGES || []) ids.push(photo.id);
        const { photos, path, places } = window.travelRouteData;
        const missing = ids.filter(id => !photos[id] || !places[photos[id][2]]);
        return { ids: ids.sort(), route: [...path].sort(), missing };
      });
      assert.equal(coverage.ids.length, count);
      assert.deepEqual(coverage.missing, []);
      assert.deepEqual(coverage.route, coverage.ids, 'One chronological route entry per photo');
    });
  }

  test('Concert carousel and full-screen viewer ' + variant, async t => {
    const page = await visit(t, albumPath('icml-2026-seoul') + '#concert-book', mobile);
    const book = page.locator('#concert-book');
    await current(page, ['266', '18:16']);
    await book.locator('[data-step="1"]').click();
    await current(page, ['270', '18:19']);
    await book.locator('.cc-current [data-photo-id="270"]').click();
    await current(page, ['270', '18:19'], true);
    await page.locator('#viewer-next').click();
    await current(page, ['285', '18:24'], true);
  });
}
