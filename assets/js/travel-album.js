(() => {
  const header = document.querySelector('.travel-site-header');
  const navigation = header?.querySelector('.greedy-nav');
  const toggle = navigation?.querySelector('.greedy-nav__toggle');
  const dates = document.getElementById('journal-dates');
  if (!header || !navigation || !toggle || !dates) return;

  // Only justify uninterrupted photo groups. Leave prose, solo images and the
  // concert viewer in their original layouts and keep every anchor in place.
  const photos = [...document.querySelectorAll('main figure[id^="photo-"]')];
  const groups = new Set(photos.map(photo => photo.parentElement));
  const narrow = matchMedia('(max-width: 700px)');
  function rowSize(ratios) {
    const left = ratios.length;
    if (narrow.matches) {
      // Prefer pairs. For an odd count, feature one landscape or fit a
      // portrait trio together instead of leaving a tall last image.
      if (left % 2 && ratios[0] > 1) return 1;
      if (left === 3 && ratios[0] < 1 && ratios[2] < 1) return 3;
      return Math.min(2, left);
    }
    // Avoid a single trailing image and put the wider pair in the shorter row.
    if (left === 4) return ratios.filter(r => r < 1).length >= 3 ? 4 : 2;
    if (left === 5 && ratios[0] + ratios[1] > ratios[3] + ratios[4]) return 2;
    return Math.min(3, left);
  }

  const layoutPhotos = () => {
    for (const group of groups) {
      const items = [...group.children];
      if (items.length < 2 || !items.every(item => item.matches('figure[id^="photo-"]'))) continue;

      // The HTML dimensions are available before lazy images have a source.
      const ratios = items.map(item => {
        const img = item.querySelector('img');
        return img?.getAttribute('width') / img?.getAttribute('height');
      });
      if (!ratios.every(r => Number.isFinite(r) && r > 0)) continue;

      group.classList.add('travel-photos');
      group.classList.toggle('portrait-pair', items.length === 2 && ratios.every(r => r < 1));
      for (let start = 0; start < items.length;) {
        const count = rowSize(ratios.slice(start));
        const sum = ratios.slice(start, start + count).reduce((a, b) => a + b);
        for (let i = start; i < start + count; i++) {
          items[i].style.setProperty('--photo-share', ratios[i] / sum);
          items[i].style.setProperty('--photo-gaps', count - 1);
        }
        start += count;
      }
    }
  };
  layoutPhotos();
  narrow.addEventListener('change', layoutPhotos);

  const chinese = document.documentElement.lang === 'zh-CN';
  const mobile = matchMedia('(max-width: 940px)');
  const setMenu = (open) => {
    navigation.dataset.travelMenuOpen = String(open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? (chinese ? '关闭菜单' : 'Close menu') : (chinese ? '打开菜单' : 'Open menu'));
  };

  toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
  mobile.addEventListener('change', () => setMenu(false));
  document.addEventListener('click', (event) => {
    if (!header.contains(event.target) && toggle.getAttribute('aria-expanded') === 'true') setMenu(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      toggle.focus();
    }
  });

  const root = document.documentElement;
  const summary = dates.querySelector('.travel-date-mobile summary');
  const measure = () => {
    root.style.setProperty('--travel-header-height', header.offsetHeight + 'px');
    const openMenu = summary.offsetHeight && dates.querySelector('details[open] .travel-date-list');
    const height = dates.offsetHeight - (openMenu?.offsetHeight || 0);
    root.style.setProperty('--travel-date-height', height + 'px');
  };
  measure();
  dates.addEventListener('travel:track-ready', measure);
  const resize = new ResizeObserver(measure);
  resize.observe(header);
  resize.observe(dates);

  const languageLink = navigation.querySelector('.masthead__menu-item--lang a[hreflang]');
  if (languageLink) {
    const chapters = [...document.querySelectorAll('main :is(.day, .chapter, .part-divider)[id]')];
    const setLanguageHash = () => {
      const hash = location.hash;
      let id;
      try {
        id = decodeURIComponent(hash.slice(1));
      } catch {
        // Fall back to the current scroll position for malformed fragments.
      }
      const readingLine = (parseFloat(getComputedStyle(root).scrollPaddingTop) || 0) + 1;
      const requested = id && document.getElementById(id);
      const position = requested && requested.getBoundingClientRect();
      if (position && position.bottom > readingLine - 15 && position.top < window.innerHeight &&
          (requested.matches('figure, #concert-book') || position.top >= readingLine - 45)) {
        languageLink.hash = hash;
        return;
      }

      const selected = dates.querySelector('.trip-track')?.dataset.photoId;
      const row = photos.filter((photo) => {
        const { top, bottom } = photo.getBoundingClientRect();
        return top <= readingLine && bottom > readingLine;
      });
      const photo = row.find(el => el.id === 'photo-' + selected) || row[0];
      const anchor = photo || chapters.findLast((chapter) => chapter.getBoundingClientRect().top <= readingLine);
      languageLink.hash = anchor?.id || '';
    };
    languageLink.addEventListener('click', setLanguageHash);
    languageLink.addEventListener('auxclick', setLanguageHash);
  }

  const chapterLinks = [...dates.querySelectorAll('a[href^="#"]')];
  const updateCurrent = (hash = location.hash) => {
    for (const link of chapterLinks) {
      if (link.hash === hash) {
        link.setAttribute('aria-current', 'location');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  };

  dates.addEventListener('click', (event) => {
    const anchor = event.target.closest('a[href^="#"]');
    if (!anchor) return;
    updateCurrent(anchor.hash);
    anchor.closest('details')?.removeAttribute('open');
  });
  window.addEventListener('hashchange', () => updateCurrent());
  dates.addEventListener('travel:reposition', () => updateCurrent());
  updateCurrent();
})();
