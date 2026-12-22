/* Sync the three existing readers by photo ID. DOM order and reading order can
   both differ from the itinerary, especially for the Rio and Seoul albums. */
(() => {
  'use strict';
  const data = window.travelRouteData;
  const nav = document.getElementById('journal-dates');
  const viewer = document.getElementById('viewer-image');
  const dialog = viewer?.closest('dialog');
  if (!data || !nav || !dialog || !window.renderTripMap) return;
  const zh = document.documentElement.lang.startsWith('zh');
  const tr = (cn, en) => zh ? cn : en;
  const slug = document.currentScript.dataset.journal;
  const city = slug.endsWith('rio') ? 'rio' : slug.endsWith('seoul') ? 'kr' : 'sg';
  const book = document.getElementById('concert-book');
  const cards = window.CONCERT_PAGES || [];
  const views = [...document.querySelectorAll('main figure[id^="photo-"], main #concert-book')];
  // Chapters stack vertically. Inside a chapter side-by-side photos can have
  // different heights, so keep their original DOM order for ties.
  const sections = [];
  for (const el of views) {
    const section = el.closest('main > *');
    if (sections.at(-1)?.section !== section) sections.push({section, items: []});
    sections.at(-1).items.push(el);
  }
  function* visibleViews(top) {
    // Use live bounds so resizing, lazy images and opening a panel need no cache invalidation.
    let lo = 0, hi = sections.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (sections[mid].section.getBoundingClientRect().bottom < top) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < sections.length; i++) {
      const {section, items} = sections[i];
      if (section.getBoundingClientRect().top > innerHeight) break;
      yield* items;
    }
  }
  const idOf = el => el === book ? el.dataset.currentPhotoId : el.id.slice(6);
  const targetOf = id => document.getElementById('photo-' + id) || (cards.some(c => c.id === id) ? book : null);
  const formatDay = day => {
    const [m,d] = day.split('-').map(Number);
    return zh ? m + '月' + d + '日' : ['Jan','Feb','Mar','Apr','May','Jun','Jul'][m-1] + ' ' + d;
  };
  const hint = {
    estimate: tr('位置估计','Approx. location'), air: tr('航段示意','Flight segment'),
    ride: tr('沿途示意','In transit'), heli: tr('空中游览','Scenic flight'), boat: tr('船程示意','Ferry crossing')
  };
  const photos = new Map(), days = new Map(), stations = [];
  for (const id of data.path) {
    const [day,time,key,kind] = data.photos[id];
    const loc = data.places[key];
    if (!days.has(day)) days.set(day, []);
    const stops = days.get(day);
    let stop = stops.at(-1);
    // Keep a second visit to the same place as its own time entry.
    if (!stop || stop.key !== key || stop.kind !== kind) {
      stop = { day,time,key,kind,id,loc,name:loc[zh ? 2 : 3],ids:[] };
      stops.push(stop);
      stations.push(stop);
    }
    stop.ids.push(id);
    photos.set(id,{id,day,time,stop,stops});
  }
  const dayKeys = [...days.keys()];
  const find = key => stations.find(stop => stop.key === key);
  const routes = {};
  if (city === 'rio') {
    const out = ['pvg','flight-pvg','flight-fra','approach-fra','fra','flight-gru','gru','gig'];
    const back = ['gig','gru','add','hkg'];
    routes.out = out.map(find);
    routes.back = back.map(find);
    // Bend the illustrative ferry line around the western shore of Tuen Mun.
    const channel = [[22.35,113.901],[22.389,113.884],[22.416,113.896],[22.45,113.909]];
    routes.delta = [find('hkg'),find('skypier'),
      ...channel.map((loc,i) => ({key:'ferry'+i,loc,kind:'boat',waypoint:true})),find('shekou')];
  }
  if (city === 'sg') routes.back = ['changi-t1','szx'].map(find);
  function mapPath(photo) {
    const {day,stop,stops} = photo;
    let region = city, line = stops;
    if (city === 'rio') {
      if (day === '04-30') {
        region = 'delta'; line = routes.delta;
      } else if (day < '04-22' || (day === '04-22' && routes.out.some(s => s.key === stop.key))) {
        region = 'world'; line = routes.out;
      } else if (day === '04-29' || (day === '04-28' && routes.back.some(s => s.key === stop.key))) {
        region = 'world'; line = routes.back;
      } else {
        line = stops.filter(s => !['flight-gru','gru'].includes(s.key));
        if (day === '04-26') {
          // Return to the heliport before continuing east by road.
          const afterFlight = line.findIndex(s => s.key === 'west-road');
          if (afterFlight > 0) line.splice(afterFlight, 0, find('pontal'));
        }
      }
    } else if (city === 'sg' && day === '04-29') {
      region = 'world'; line = routes.back;
    }
    const active = line.includes(stop) ? line.indexOf(stop) : line.findIndex(s => s.key === stop.key);
    return {region,line,active};
  }

  function makeTrack(container, inViewer) {
    const track = document.createElement('div');
    const uid = inViewer ? 'trip-viewer' : 'trip-journal';
    track.className = 'trip-track';
    track.hidden = inViewer;
    track.innerHTML = `
      <div class="trip-strip">
        <button type="button" class="trip-expand" aria-expanded="false" aria-controls="${uid}">
          <span class="trip-mini" aria-hidden="true"></span>
          <span class="trip-info">
            <span class="trip-time"></span>
            <span class="trip-place"></span>
          </span>
          <span class="trip-switch">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
              <path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>
            </svg><span></span>
          </span>
        </button>
        <div class="trip-line" aria-label="${tr('按日期跳转','Jump to date')}" role="group"></div>
      </div>
      <div class="trip-detail" id="${uid}" hidden>
        <div class="trip-chart" role="img"></div>
        <div class="trip-list">
          <div class="trip-day-title">
            <button type="button" data-step-day="-1" aria-label="${tr('前一天','Previous day')}">‹</button>
            <strong></strong>
            <button type="button" data-step-day="1" aria-label="${tr('后一天','Next day')}">›</button>
          </div>
          <div class="trip-stops"></div>
        </div>
        <div class="trip-note">${tr('连线仅示意行程 · 住宿标至街区','Illustrative routes · Lodging shown by neighborhood')}</div>
      </div>`;
    container.append(track);
    const get = sel => track.querySelector(sel);
    const toggle = get('.trip-expand'), detail = get('.trip-detail');
    const mini = get('.trip-mini'), chart = get('.trip-chart');
    const line = get('.trip-line'), list = get('.trip-stops');
    let photo = null, selectedDay;
    const buttons = dayKeys.map((day, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label',formatDay(day));
      const [month,date] = day.split('-').map(Number);
      const prefix = document.createElement('span');
      prefix.textContent = month + '.';
      b.append(prefix,String(date));
      b.addEventListener('click', () => go(days.get(day)[0].id, inViewer));
      line.append(b);
      return b;
    });
    function draw() {
      if (!photo || track.hidden) return;
      const {region,line,active} = mapPath(photo);
      window.renderTripMap(mini,region,line,active,false);
      if (!detail.hidden) {
        const preview = selectedDay === photo.day ? photo : photos.get(days.get(selectedDay)[0].id);
        const path = mapPath(preview);
        chart.setAttribute('aria-label',formatDay(preview.day) + ' · ' + preview.stop.name);
        window.renderTripMap(chart,path.region,path.line,path.active,true);
      }
    }
    function showList(day) {
      selectedDay = day;
      const index = dayKeys.indexOf(day);
      get('.trip-day-title strong').textContent = formatDay(day);
      track.querySelectorAll('[data-step-day]').forEach(button => {
        const target = dayKeys[index + Number(button.dataset.stepDay)];
        button.disabled = !target;
        button.onclick = () => { if (target) { showList(target); draw(); } };
      });
      list.replaceChildren();
      for (const stop of days.get(day)) {
        const b = document.createElement('button');
        b.type = 'button';
        const t = document.createElement('time');
        t.textContent = stop.time;
        const label = document.createElement('span');
        label.textContent = stop.name + (stop.kind === 'estimate' ? tr('（估计）',' (approx.)') : '');
        b.append(t,label);
        b.dataset.stop = stop.id;
        b.onclick = () => go(stop.id,inViewer);
        list.append(b);
      }
      highlight();
    }
    function highlight() {
      for (const b of list.children) {
        if (b.dataset.stop === photo.stop.id) {
          b.setAttribute('aria-current','location');
          list.scrollTop = b.offsetTop - (list.clientHeight - b.offsetHeight)/2;
        } else b.removeAttribute('aria-current');
      }
    }
    function expand(open) {
      detail.hidden = !open;
      toggle.setAttribute('aria-expanded',String(open));
      const action = open ? tr('收起地图','Close map') : tr('展开地图','Show map');
      get('.trip-switch span').textContent = action;
      toggle.title = action;
      if (open && photo) {
        if (!inViewer && detail.getBoundingClientRect().bottom > innerHeight) {
          const offset = nav.getBoundingClientRect().top - document.querySelector('.travel-site-header').offsetHeight;
          if (offset > 0) window.scrollBy({top:offset,behavior:'instant'});
        }
        showList(photo.day);
        draw();
      }
    }
    function display(id) {
      const next = photos.get(id);
      if (!next) return;
      const previous = photo;
      photo = next;
      track.hidden = false;
      track.dataset.photoId = id;
      const {stop,time,day} = photo;
      const note = hint[stop.kind] || '';
      const when = formatDay(day) + ' · ' + time;
      get('.trip-time').textContent = when + (note ? ' · ' + note : '');
      get('.trip-place').textContent = stop.name;
      toggle.setAttribute('aria-label', [when,stop.name,note,tr('切换路线地图','Toggle route map')].filter(Boolean).join(' · '));
      const dayIndex = dayKeys.indexOf(day);
      buttons.forEach((b,i) => {
        b.classList.toggle('is-past', i < dayIndex);
        if (i === dayIndex) b.setAttribute('aria-current', 'date');
        else b.removeAttribute('aria-current');
      });
      if (!detail.hidden && previous?.stop !== stop) {
        if (selectedDay !== day) showList(day);
        else highlight();
      }
      if (previous?.stop !== stop || inViewer) draw();
    }
    expand(false);
    toggle.onclick = () => expand(detail.hidden);
    const resize = new ResizeObserver(draw);
    resize.observe(mini);
    resize.observe(chart);
    return {track, toggle, display, expand, detail};
  }

  const body = makeTrack(nav,false);
  nav.dispatchEvent(new Event('travel:track-ready'));
  const zoom = makeTrack(dialog.querySelector('.viewer') || dialog,true);
  const tracks = [body,zoom];
  document.addEventListener('pointerdown', e => {
    for (const t of tracks) if (!t.detail.hidden && !t.track.contains(e.target)) t.expand(false);
  }, true);
  document.addEventListener('keydown', e => {
    const t = dialog.open ? zoom : body;
    if (e.key === 'Escape' && !t.detail.hidden) {
      e.preventDefault();
      e.stopPropagation();
      t.expand(false);
      t.toggle.focus({preventScroll:true});
    }
  },true);

  let lastCard = null, pinned = null, scheduled = false;
  // A direct jump wins over an adjacent picture in the same grid row.
  function select(el) {
    if (!el || !photos.has(idOf(el))) return;
    const id = idOf(el);
    if (body.track.dataset.photoId !== id) body.display(id);
    lastCard = el;
  }
  function follow() {
    scheduled = false;
    if (dialog.open) return;
    const top = Math.max(nav.getBoundingClientRect().bottom,0);
    const readingLine = Math.min(innerHeight - 8, top + Math.min(110,(innerHeight-top)*.23));
    const anchor = document.getElementById(location.hash.slice(1));
    let best, bestDistance = Infinity;
    for (const el of visibleViews(top)) {
      const box = el.getBoundingClientRect();
      if (!box.height || box.bottom < top || box.top > innerHeight) continue;
      const distance = Math.max(box.top - readingLine, readingLine - box.bottom, 0);
      const priority = (el === pinned || el === anchor) ? 1 : 0;
      const weight = distance - priority * 2;
      if (weight < bestDistance) { bestDistance = weight; best = el; }
    }
    if (pinned) {
      const b = pinned.getBoundingClientRect();
      if (b.bottom > top && b.top < innerHeight) best = pinned;
      else pinned = null;
    }
    if (!best && anchor) {
      const rect = anchor.getBoundingClientRect();
      if (rect.top >= top-20 && rect.top < innerHeight/2) {
        best = views.find(el => anchor === el || (anchor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
      }
    }
    if (best) select(best);
    else if (scrollY < nav.offsetHeight || nav.getBoundingClientRect().top > 90) select(views[0]);
  }
  function schedule() {
    if (!scheduled) { scheduled = true; requestAnimationFrame(follow); }
  }
  function anchorChanged() {
    const el = document.getElementById(location.hash.slice(1));
    pinned = views.includes(el) ? el : null;
    if (pinned) select(pinned);
    else if (el) select(views.find(v => el.compareDocumentPosition(v) & Node.DOCUMENT_POSITION_FOLLOWING));
    schedule();
  }
  function turnBook(id) {
    const index = cards.findIndex(c => c.id === id);
    if (index >= 0) book.__concertCarousel?.navigateTo(index);
  }
  function jump(id) {
    const el = targetOf(id);
    if (!el) return;
    if (el === book) turnBook(id);
    pinned = el;
    if (el.id && location.hash !== '#' + el.id) {
      history.replaceState(history.state,'','#' + el.id);
      nav.dispatchEvent(new Event('travel:reposition'));
    }
    el.scrollIntoView({block:'start',behavior:'instant'});
    body.display(id);
    el.querySelector('.photo-open')?.focus({preventScroll:true});
    schedule();
  }
  function go(id,inViewer) {
    if (!inViewer) {
      body.expand(false);
      jump(id);
      return;
    }
    zoom.expand(false);
    const el = targetOf(id);
    if (el === book) {
      // The carousel owns a moving subset of the 22 buttons. Use its reader
      // entry point directly instead of trying to click an off-screen card.
      document.dispatchEvent(new CustomEvent('travel:concert-photo',{detail:id}));
    } else el?.querySelector('.photo-open')?.click();
    viewer.focus({preventScroll:true});
  }
  addEventListener('scroll', schedule, {passive:true});
  addEventListener('resize',schedule);
  addEventListener('pageshow', e => {
    // A first fragment scroll may have run before the measured bar existed.
    if (!e.persisted && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
      const target = document.getElementById(location.hash.slice(1));
      if (target && target.closest('main')) target.scrollIntoView({block:'start',behavior:'instant'});
    }
    anchorChanged();
  });
  addEventListener('hashchange',anchorChanged);
  for (const event of ['wheel','touchstart','pointerdown','keydown']) {
    document.addEventListener(event,e => { if (!dialog.open && !body.track.contains(e.target)) pinned = null; },{passive:true,capture:true});
  }
  document.addEventListener('focusin',e => {
    if (!dialog.open) select(e.target.closest('figure[id^="photo-"], #concert-book'));
  });
  document.addEventListener('pointerover',e => {
    if (dialog.open || e.pointerType !== 'mouse' || pinned) return;
    const el = e.target.closest('figure[id^="photo-"], #concert-book');
    if (el && el !== lastCard) select(el);
  });
  if (book) new MutationObserver(() => {
    if (!dialog.open && (book === lastCard || book.matches(':focus-within, :hover'))) select(book);
  }).observe(book,{attributes:true,attributeFilter:['data-current-photo-id']});

  let firstViewed, lastViewed;
  function syncViewer() {
    if (!dialog.open) return;
    const match = viewer.getAttribute('src')?.match(/(?:^|\/)(?:photo-)?(\d{3})\.(?:jpg|webp)(?:[?#].*)?$/i);
    const id = !viewer.hidden && match?.[1];
    if (!photos.has(id)) {
      zoom.track.hidden = true;
      return;
    }
    firstViewed ||= id;
    lastViewed = id;
    zoom.display(id);
  }
  const observer = new MutationObserver(syncViewer);
  observer.observe(viewer,{attributes:true,attributeFilter:['src','hidden']});
  observer.observe(dialog,{attributes:true,attributeFilter:['open']});
  dialog.addEventListener('close', () => {
    zoom.expand(false);
    zoom.track.hidden = true;
    if (lastViewed && lastViewed !== firstViewed) jump(lastViewed);
    else if (lastViewed) select(targetOf(lastViewed));
    firstViewed = lastViewed = null;
  });
  select(views[0]);
  anchorChanged();
  syncViewer();
})();
