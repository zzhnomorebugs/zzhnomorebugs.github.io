const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const baseUrl = process.env.TRAVEL_POSITION_URL || 'http://127.0.0.1:4000/';
const channel = process.env.TRAVEL_POSITION_BROWSER_CHANNEL;
const scriptPath = process.env.TRAVEL_POSITION_SCRIPT;
const journals = [
  { slug: 'icml-2026-seoul', chapter: 'day-09', photo: 'photo-207' },
  { slug: 'iclr-2026-rio', chapter: 'part-sunrise', photo: 'photo-268' },
  { slug: 'iclr-2025-singapore', chapter: 'night', photo: 'photo-058' },
];
let browser;

before(async () => {
  browser = await chromium.launch({ channel });
});
after(async () => {
  await browser?.close();
});

function journalUrl(slug, language, anchor = '') {
  const suffix = language === 'en' ? '-en' : '';
  return new URL(`travel/${slug}${suffix}.html${anchor && '#' + anchor}`, baseUrl.replace(/\/?$/, '/'));
}

async function newPage(t, options) {
  const page = await browser.newPage({ reducedMotion: 'reduce', ...options });
  t.after(() => page.close());
  page.setDefaultTimeout(8_000);
  page.setDefaultNavigationTimeout(30_000);
  const script = scriptPath && readFileSync(scriptPath, 'utf8');
  await page.route('**/*', route => {
    const request = route.request();
    if (script && new URL(request.url()).pathname.endsWith('/assets/js/travel-album.js')) {
      return route.fulfill({ contentType: 'text/javascript', body: script });
    }
    // The markup reserves photo space. Skip fetching the albums and web fonts.
    return ['image', 'font'].includes(request.resourceType()) ? route.abort() : route.continue();
  });
  return page;
}

async function visit(page, url) {
  const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  assert.ok(response?.ok(), `${url.href} returned ${response?.status()}`);
}

async function assertDestination(page, url) {
  assert.equal(page.url(), url.href, 'Navigation retains the reading position in the URL');
  if (!url.hash) return;
  await page.waitForFunction(id => {
    const box = document.getElementById(id)?.getBoundingClientRect();
    const header = document.querySelector('.travel-site-header').getBoundingClientRect();
    const contents = document.getElementById('journal-dates').getBoundingClientRect();
    const navigationBottom = Math.max(header.bottom, contents.bottom);
    return box && window.scrollY > 0 && box.top >= navigationBottom - 1 && box.top < window.innerHeight / 2;
  }, url.hash.slice(1));
}

async function switchLanguage(page, url, mobile = false) {
  const link = page.locator('.masthead__menu-item--lang > a');
  const box = await link.boundingBox();
  assert.ok(box, 'The language switch is visible in the masthead');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // Locator clicks can scroll the sticky masthead into view and move the document.
  await Promise.all([
    page.waitForURL(target => target.pathname === url.pathname, { waitUntil: 'domcontentloaded' }),
    mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y),
  ]);
  await assertDestination(page, url);
}

function scrollToReadingPosition(page, anchor) {
  return page.locator(`#${anchor}`).evaluate(element => {
    const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    window.scrollBy({ top: element.getBoundingClientRect().top - padding + 12, behavior: 'instant' });
    return window.scrollY;
  });
}

for (const { slug, chapter, photo } of journals) {
  for (const [from, to] of [['en', 'zh'], ['zh', 'en']]) {
    test(`${slug} ${from} to ${to} preserves chapter and photo positions`, { timeout: 90_000 }, async t => {
      const page = await newPage(t, { viewport: { width: 1440, height: 900 } });
      for (const anchor of [chapter, photo]) {
        const source = journalUrl(slug, from, anchor);
        await visit(page, source);
        await assertDestination(page, source);
        await switchLanguage(page, journalUrl(slug, to, anchor));
      }

      const source = journalUrl(slug, from);
      for (const anchor of [chapter, photo]) {
        await visit(page, source);
        const previousScroll = await scrollToReadingPosition(page, anchor);
        assert.ok(previousScroll > 0, 'Reading position was scrolled into view');
        assert.equal(page.url(), source.href, 'Ordinary scrolling leaves the URL unfragmented');
        const destination = journalUrl(slug, to, anchor);
        await switchLanguage(page, destination);

        if (anchor === photo) {
          await page.goBack({ waitUntil: 'domcontentloaded' });
          await assertDestination(page, source);
          await page.waitForFunction(y => Math.abs(window.scrollY - y) <= 2, previousScroll);

          await page.goForward({ waitUntil: 'domcontentloaded' });
          await assertDestination(page, destination);
        }
      }
    });
  }

  test(`${slug} mobile chapter menu and browser history`, { timeout: 60_000 }, async t => {
    const page = await newPage(t, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const opening = journalUrl(slug, 'en');
    const source = journalUrl(slug, 'en', chapter);
    const destination = journalUrl(slug, 'zh', chapter);
    await visit(page, opening);

    const contents = page.locator('#journal-dates .travel-date-mobile');
    const chapterLink = contents.locator(`a[href="#${chapter}"]`);
    await contents.locator('summary').tap();
    assert.ok(await contents.evaluate(details => details.open), 'Mobile chapter menu opens');
    await chapterLink.tap();
    await assertDestination(page, source);
    assert.equal(await contents.evaluate(details => details.open), false, 'Chapter selection closes the mobile menu');
    assert.equal(await chapterLink.getAttribute('aria-current'), 'location');
    await switchLanguage(page, destination, true);

    await page.goBack({ waitUntil: 'domcontentloaded' });
    await assertDestination(page, source);
    assert.equal(await chapterLink.getAttribute('aria-current'), 'location');
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await assertDestination(page, opening);

    await page.goForward({ waitUntil: 'domcontentloaded' });
    await assertDestination(page, source);
    assert.equal(await chapterLink.getAttribute('aria-current'), 'location');
    await page.goForward({ waitUntil: 'domcontentloaded' });
    await assertDestination(page, destination);
  });
}
