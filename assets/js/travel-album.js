(() => {
  const header = document.querySelector('.travel-site-header');
  const navigation = header?.querySelector('.greedy-nav');
  const toggle = navigation?.querySelector('.greedy-nav__toggle');
  const dates = document.getElementById('journal-dates');
  if (!header || !navigation || !toggle || !dates) return;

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
    const photos = [...document.querySelectorAll('main figure[id^="photo-"]')];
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
