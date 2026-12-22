(function () {
  'use strict';
  const root = document.getElementById('research-timeline');
  if (!root) return;
  const zh = document.documentElement.lang.startsWith('zh');
  const words = zh ? {
    present: '至今', period: '研究周期', publication: '论文 / 发表年份', ongoing: '进行中',
    details: '查看详情', paper: '论文', code: '代码', poster: '海报', record: '论文条目', walkthrough: '项目讲解',
    now: '现在', months: '个月', monthAxis: '月份', gap: '无项目时段', count: '个项目',
    project: '项目', image: '论文示意图', openImage: '查看原图', missing: '更多信息请查看论文。', collapse: '收起详情'
  } : {
    present: 'Present', period: 'Research period', publication: 'Publication / year', ongoing: 'Ongoing',
    details: 'View details', paper: 'Paper', code: 'Code', poster: 'Poster', record: 'Publication entry', walkthrough: 'Project walkthrough',
    now: 'Now', months: 'mo', monthAxis: 'Month', gap: 'No active projects', count: 'projects',
    project: 'Project', image: 'Research figure', openImage: 'Open full figure', missing: 'See the paper for more information.', collapse: 'Collapse details'
  };
  function read(id) { return JSON.parse(document.getElementById(id).textContent); }
  function month(value) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value || '')) return null;
    const parts = value.split('-').map(Number);
    return parts[0] * 12 + parts[1] - 1;
  }
  function dateLabel(index) { return Math.floor(index / 12) + '.' + String(index % 12 + 1).padStart(2, '0'); }
  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function safeUrl(value) {
    if (!value) return null;
    try {
      const url = new URL(value, location.href);
      return /^https?:$/.test(url.protocol) ? url.href : null;
    } catch (_) { return null; }
  }
  let data, columns, range;
  try { data = read('timeline-data'); columns = read('timeline-columns'); range = read('timeline-range') || {}; }
  catch (_) { return; } // The server-rendered project list remains usable.
  if (!Array.isArray(data) || !data.length || !Array.isArray(columns) || !columns.length) return;
  const today = new Date();
  const now = today.getFullYear() * 12 + today.getMonth();
  const projects = data.map(p => ({...p, startIndex: month(p.start), endIndex: p.end ? month(p.end) : now}))
    .filter(p => p.startIndex !== null && p.endIndex !== null && p.endIndex >= p.startIndex && columns[p.lane])
    .sort((a, b) => b.endIndex - a.endIndex || b.startIndex - a.startIndex || a.name.localeCompare(b.name));
  if (!projects.length) return;
  // Keep a fixed, complete extent when filtering so bar lengths stay comparable.
  const first = Math.min(month(range.start) ?? projects[0].startIndex, ...projects.map(p => p.startIndex));
  const last = Math.max(month(range.end) ?? now, ...projects.map(p => p.endIndex));
  const totalMonths = last - first + 1;
  const journey = document.getElementById('timeline-journey');
  const gantt = document.getElementById('timeline-gantt');
  const vertical = document.getElementById('timeline-vertical');
  const journeyContent = document.getElementById('timeline-journey-content');
  const ganttScroll = document.getElementById('timeline-gantt-scroll');
  const verticalScroll = document.getElementById('timeline-vertical-scroll');
  const dialog = document.getElementById('timeline-details');
  const detailContent = document.getElementById('timeline-detail-content');
  const params = new URLSearchParams(location.search);
  const requestedView = params.get('view');
  let view = ['gantt', 'journey'].includes(requestedView) ? requestedView : 'vertical';
  let topic = params.get('topic') || 'all';
  // Molecular projects used lane 3 before merging with retrosynthesis in lane 0.
  if (topic === '3') topic = '0';
  if (!columns.some((_, i) => String(i) === topic)) topic = 'all';
  let opener = null;
  let expandedNode = null;
  let verticalLayout = null;
  const verticalSize = typeof ResizeObserver === 'function' ? new ResizeObserver(([{target: content}]) => {
    if (!content.isConnected) return;
    const plot = content.closest('.vertical-chart__plot');
    const spill = content.getBoundingClientRect().bottom - plot.getBoundingClientRect().bottom;
    const spillHeight = Math.max(0, Math.ceil(spill)) + 'px';
    const chartStyle = verticalScroll.firstElementChild.style;
    if (chartStyle.getPropertyValue('--vertical-spill') !== spillHeight) {
      chartStyle.setProperty('--vertical-spill', spillHeight);
    }
  }) : null;

  function period(p) { return dateLabel(p.startIndex) + ' – ' + (p.end ? dateLabel(p.endIndex) : words.present); }
  function publication(p, compact) {
    if (!p.venue) return p.publicationYear || words.project;
    const venue = compact && p.venue.includes('(TPAMI)') ? 'TPAMI' : p.venue;
    return p.publicationYear && !venue.includes(p.publicationYear) ? venue + ' · ' + p.publicationYear : venue;
  }
  function color(el, lane) { el.style.setProperty('--topic-color', columns[lane].color); return el; }
  function projectButton(p, className) {
    const el = color(node('button', className), p.lane);
    el.type = 'button';
    el.dataset.project = p.id;
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-controls', 'timeline-details');
    el.setAttribute('aria-label', p.name + ', ' + words.period + ': ' + period(p) + ', ' + words.details);
    el.addEventListener('click', () => showDetails(p, el));
    return el;
  }
  function projectImage(p, className) {
    const url = safeUrl(p.image);
    if (!url) return null;
    const img = node('img', className);
    img.src = url;
    img.alt = words.image + ': ' + p.name;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.width = 320;
    img.height = 180;
    return img;
  }
  function renderJourney(list) {
    journeyContent.replaceChildren();
    const years = new Map();
    list.forEach(project => {
      const year = Math.floor(project.endIndex / 12);
      if (!years.has(year)) years.set(year, []);
      years.get(year).push(project);
    });
    years.forEach((matches, year) => {
      matches.sort((a, b) => a.lane - b.lane);
      const section = node('section', 'journey-year');
      section.setAttribute('aria-labelledby', 'journey-year-' + year);
      const label = node('div', 'journey-year__label');
      const heading = node('h2', 'journey-year__heading', year);
      heading.id = 'journey-year-' + year;
      const countLabel = zh ? words.count : (matches.length === 1 ? 'project' : words.count);
      label.append(heading, node('span', 'journey-year__count', matches.length + ' ' + countLabel));
      const cards = node('div', 'journey-projects');
      matches.forEach(p => {
        const card = projectButton(p, 'journey-card');
        const preview = projectImage(p, 'journey-card__image');
        if (preview) card.append(preview);
        else card.classList.add('journey-card--no-image');
        const body = node('span', 'journey-card__body');
        const topicLabel = node('span', 'journey-card__topic');
        const dot = node('span', 'timeline-dot');
        dot.setAttribute('aria-hidden', 'true');
        topicLabel.append(dot, node('span', '', columns[p.lane].label));
        const header = node('span', 'journey-card__header');
        const venue = node('span', 'timeline-venue');
        if (safeUrl(p.venueLogo)) {
          const logo = node('img', 'timeline-venue__logo');
          logo.src = safeUrl(p.venueLogo);
          logo.alt = '';
          logo.width = 20;
          logo.height = 20;
          venue.append(logo);
        }
        venue.append(node('span', '', publication(p, true)));
        header.append(topicLabel, venue);
        body.append(header, node('strong', 'journey-card__name', p.name));
        const footer = node('span', 'journey-card__footer');
        footer.append(node('span', 'journey-card__period', period(p)));
        if (!p.end) footer.append(node('span', 'timeline-ongoing', words.ongoing));
        footer.append(node('span', 'journey-card__more', words.details + ' ↗'));
        body.append(footer);
        card.append(body);
        cards.append(card);
      });
      section.append(label, cards);
      journeyContent.append(section);
    });
  }

  function renderGantt(list) {
    ganttScroll.replaceChildren();
    const chart = node('div', 'gantt-chart');
    chart.style.setProperty('--months', totalMonths);
    const header = node('div', 'gantt-header');
    header.append(node('div', 'gantt-label gantt-label--header', words.project));
    const ticks = node('div', 'gantt-scale');
    // Consecutive grid cells always represent exactly one inclusive calendar month.
    for (let index = first; index <= last; index++) {
      const cell = node('span', 'gantt-month');
      const m = index % 12;
      if (m === 0 || index === first) {
        cell.classList.add('gantt-month--year');
        cell.append(node('strong', 'gantt-year', Math.floor(index / 12)));
      }
      if (m % 3 === 0) {
        cell.classList.add('gantt-month--quarter');
        cell.append(node('span', 'gantt-quarter', 'Q' + (Math.floor(m / 3) + 1)));
      }
      cell.title = dateLabel(index);
      ticks.append(cell);
    }
    header.append(ticks);
    chart.append(header);
    columns.forEach((col, i) => {
      const lane = list.filter(p => p.lane === i);
      if (!lane.length) return;
      const group = color(node('div', 'gantt-group'), i);
      const groupHeader = node('div', 'gantt-group__header');
      groupHeader.append(node('h3', 'gantt-group__heading', col.label));
      const rows = node('div', 'gantt-group__rows');
      const backgroundUrls = (col.backgrounds || []).map(safeUrl).filter(Boolean);
      if (backgroundUrls.length) {
        const background = node('div', 'gantt-group__background');
        const artwork = node('div', 'gantt-group__artwork');
        artwork.classList.toggle('gantt-group__artwork--multiple', backgroundUrls.length > 1);
        backgroundUrls.forEach(url => {
          const image = node('img', 'gantt-group__image');
          image.alt = '';
          image.loading = 'lazy';
          image.decoding = 'async';
          image.src = url;
          artwork.append(image);
        });
        background.append(artwork);
        rows.append(background);
      }
      lane.forEach(p => {
        const row = node('div', 'gantt-row');
        const label = projectButton(p, 'gantt-label gantt-project');
        label.append(node('strong', '', p.name), node('span', '', period(p)));
        const track = node('div', 'gantt-track');
        const bar = projectButton(p, 'gantt-bar');
        const duration = p.endIndex - p.startIndex + 1;
        bar.style.left = ((p.startIndex - first) / totalMonths * 100) + '%';
        bar.style.width = (duration / totalMonths * 100) + '%';
        bar.dataset.months = duration;
        bar.title = p.name + '\n' + period(p) + ' · ' + duration + ' ' + words.months;
        if (!p.end) bar.classList.add('gantt-bar--ongoing');
        if (duration >= 3) bar.append(node('span', '', duration + ' ' + words.months));
        track.append(bar);
        row.append(label, track);
        rows.append(row);
      });
      group.append(groupHeader, rows);
      chart.append(group);
    });
    if (now >= first && now <= last) {
      const marker = node('div', 'gantt-now');
      marker.style.left = 'calc(var(--label-width) + (100% - var(--label-width)) * ' + ((now - first + 0.5) / totalMonths) + ')';
      marker.append(node('span', '', words.now));
      chart.append(marker);
    }
    ganttScroll.append(chart);
  }

  function verticalProject(p, {top, bottom, slots}, boundaries) {
    const card = color(node('article', 'vertical-project'), p.lane);
    card.dataset.project = p.id;
    const duration = bottom - top;
    card.style.setProperty('--frame-top', boundaries[top] + 'px');
    card.style.setProperty('--frame-height', (boundaries[bottom] - boundaries[top]) + 'px');
    if (duration <= 2) card.classList.add('vertical-project--short');
    if (slots > 1) card.classList.add('vertical-project--branched');
    const content = node('div', 'vertical-project__content');
    const toggle = node('button', 'vertical-project__toggle');
    const details = node('div', 'vertical-project__details');
    toggle.type = 'button';
    toggle.id = 'vertical-project-' + p.id;
    details.id = toggle.id + '-details';
    toggle.setAttribute('aria-controls', details.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', () => setExpandedNode(expandedNode === card ? null : card));
    card.addEventListener('click', event => {
      if (event.target !== card) return;
      focusVerticalToggle(toggle);
      toggle.click();
    });

    const preview = projectImage(p, 'vertical-project__image');
    if (preview) {
      preview.alt = '';
      toggle.append(preview);
    }
    const label = node('span', 'vertical-project__label');
    const name = p.shortTitle || p.name;
    const dates = period(p) + ' · ' + duration + ' ' + words.months;
    toggle.title = name;
    toggle.setAttribute('aria-label', name + ', ' + dates);
    label.append(node('strong', 'vertical-project__name', name),
      node('span', 'vertical-project__period', dates));
    // Keep both end layouts intact while one label fades into the other.
    const labels = node('span', 'vertical-project__labels');
    labels.setAttribute('aria-hidden', 'true');
    labels.append(label, label.cloneNode(true));
    label.classList.add('vertical-project__label--visible');
    const chevron = node('span', 'vertical-project__chevron');
    chevron.setAttribute('aria-hidden', 'true');
    toggle.append(labels, chevron);

    details.setAttribute('role', 'region');
    details.setAttribute('aria-labelledby', toggle.id);
    details.setAttribute('aria-hidden', 'true');
    details.inert = true;
    const clip = node('div', 'vertical-project__detail-clip');
    const body = node('div', 'vertical-project__body');
    if (p.title !== name) body.append(node('p', 'vertical-project__title', p.title));
    if (p.venue || p.publicationYear) body.append(node('p', 'vertical-project__publication', publication(p, true)));
    body.append(node('p', 'vertical-project__summary', p.summary || words.missing));
    const links = publicationLinks(p);
    addLink(links, words.openImage, p.image);
    const close = node('button', 'vertical-project__close', words.collapse);
    close.type = 'button';
    close.addEventListener('click', closeExpandedNode);
    body.append(links, close);
    clip.append(body);
    details.append(clip);
    content.append(toggle, details);
    card.append(content);
    return card;
  }

  function verticalProjectGroups(laneProjects) {
    const components = [];
    let componentEnd = -Infinity;
    laneProjects.forEach(project => {
      // Newest first. Keep each connected set of overlapping dates on stable branches.
      const top = last - project.endIndex;
      // The lower edge follows the last occupied row, so both dates are inclusive.
      const bottom = last - project.startIndex + 1;
      if (top >= componentEnd) components.push([]);
      components[components.length - 1].push({project, top, bottom});
      componentEnd = Math.max(componentEnd, bottom);
    });
    return components.map(component => {
      const slotEnds = [];
      const assigned = component.map(interval => {
        const available = slotEnds.findIndex(bottom => bottom <= interval.top);
        const slot = available === -1 ? slotEnds.length : available;
        slotEnds[slot] = interval.bottom;
        return {...interval, slot};
      });
      const slots = slotEnds.length;
      return assigned.map(interval => ({...interval, slots, x: (interval.slot + 0.5) / slots * 100}));
    });
  }

  function verticalTimeScale() {
    const monthHeight = 52;
    const gapHeight = 28;
    const endCap = 24;
    // Use the full project list so filtering a topic does not move any dates.
    const activeMonths = new Uint8Array(totalMonths);
    projects.forEach(p => activeMonths.fill(1, last - p.endIndex, last - p.startIndex + 1));
    const boundaries = [endCap];
    const rows = [];
    let height = endCap;
    for (let row = 0; row < totalMonths;) {
      const gap = !activeMonths[row];
      let end = row + 1;
      if (gap) {
        while (end < totalMonths && !activeMonths[end]) end++;
      }
      const size = gap ? gapHeight : monthHeight;
      rows.push({row, end, y: height, size, gap});
      for (let i = row + 1; i <= end; i++) {
        boundaries[i] = height + size * (i - row) / (end - row);
      }
      height += size;
      row = end;
    }
    return {boundaries, rows, height: height + endCap};
  }

  function renderVerticalScale(plot, rows) {
    const guides = node('div', 'vertical-guides');
    const scale = node('div', 'vertical-scale');
    guides.setAttribute('aria-hidden', 'true');
    scale.setAttribute('aria-hidden', 'true');
    rows.forEach(({row, end, y, size, gap}, i) => {
      const index = last - row;
      if (gap) {
        const strip = node('span', 'vertical-gap');
        const label = node('div', 'vertical-gap-tick');
        const from = dateLabel(last - end + 1);
        const to = dateLabel(index);
        label.append(node('span', '', from === to ? from : from + '–'));
        if (from !== to) label.append(node('span', '', to));
        label.title = words.gap + ' · ' + (from === to ? from : from + ' – ' + to);
        [strip, label].forEach(element => {
          element.style.setProperty('--gap-top', y + 'px');
          element.style.setProperty('--gap-height', size + 'px');
        });
        guides.append(strip);
        scale.append(label);
        return;
      }
      const major = row === 0 || index % 12 === 11 || rows[i - 1]?.gap;
      const quarter = index % 3 === 2;
      const tick = node('span', 'vertical-tick', major || quarter ? dateLabel(index) : String(index % 12 + 1).padStart(2, '0'));
      const guide = node('span', 'vertical-guide');
      if (major || quarter) {
        const suffix = major ? '--year' : '--quarter';
        tick.classList.add('vertical-tick' + suffix);
        guide.classList.add('vertical-guide' + suffix);
      }
      tick.style.setProperty('--tick-top', y + 'px');
      guide.style.setProperty('--tick-top', y + 'px');
      scale.append(tick);
      guides.append(guide);
    });
    plot.append(guides, scale);
  }

  const svgNS = 'http://www.w3.org/2000/svg';
  function verticalPath(graph, className, lane) {
    const stroke = document.createElementNS(svgNS, 'path');
    stroke.setAttribute('class', className);
    color(stroke, lane);
    graph.append(stroke);
    return stroke;
  }

  function prepareVerticalTrack({frames, groups, idle}, height) {
    frames.forEach(frame => {
      frame.content = frame.card.querySelector('.vertical-project__content');
      frame.labels = [...frame.card.querySelectorAll('.vertical-project__label')];
      frame.labelHeight = parseFloat(getComputedStyle(frame.card).getPropertyValue('--vertical-label-height'));
      const short = frame.card.classList.contains('vertical-project--short');
      const hasImage = Boolean(frame.card.querySelector('.vertical-project__image'));
      frame.hasThumbnailRow = hasImage && !short;
      frame.hasInlineThumbnail = hasImage && short;
    });

    const gaps = [];
    let end = 0;
    groups.forEach(group => {
      if (group.top > end) gaps.push(`M 0 ${end} V ${group.top}`);
      end = group.bottom;
      if (group.slots > 1) {
        const divider = Math.ceil(group.slots / 2);
        group.left = group.frames.find(frame => frame.interval.slot === divider - 1);
        group.right = group.frames.find(frame => frame.interval.slot === divider);
      }
    });
    if (end < height) gaps.push(`M 0 ${end} V ${height}`);
    idle.setAttribute('d', gaps.join(' '));
  }

  function threadTurn(x1, y1, x2, y2) {
    if (x1 === x2) return ` V ${y2}`;
    const midY = (y1 + y2) / 2;
    return ` C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }

  function drawVerticalTrack({groups}, restingX) {
    groups.forEach((group, i) => {
      // Leave space for the branch above each card's current marker.
      let firstPort = Infinity, exitRoom = Infinity;
      for (const frame of group.frames) {
        firstPort = Math.min(firstPort, frame.portY);
        exitRoom = Math.min(exitRoom, group.bottom - frame.bottomY + frame.portY - frame.topY - 4);
      }
      const entryRoom = Math.max(0, firstPort - group.top - 4);
      group.straightTop = group.top + Math.min(72, group.slots > 1 ? entryRoom / 2 : entryRoom);
      group.straightBottom = group.bottom - Math.min(72, Math.max(0, exitRoom));
      if (group.slots === 1) group.axis = group.frames[0].center;
      else {
        const leftEdge = group.left.center + group.left.width / 2;
        const rightEdge = group.right.center - group.right.width / 2;
        group.axis = (leftEdge + rightEdge) / 2;
      }
      const previous = groups[i - 1];
      const touching = previous?.bottom === group.top;
      const fromX = touching ? previous.axis : restingX;
      const fromY = touching ? previous.straightBottom : group.top;
      let path = `M ${fromX} ${fromY}` + threadTurn(fromX, fromY, group.axis, group.straightTop);
      path += ` V ${group.straightBottom}`;
      if (groups[i + 1]?.top !== group.bottom) {
        path += threadTurn(group.axis, group.straightBottom, restingX, group.bottom);
      }
      group.spine.setAttribute('d', path);
      if (group.slots > 1) {
        group.frames.forEach(frame => {
          const y = Math.max(group.straightTop, frame.topY, frame.portY - 36);
          frame.span.setAttribute('d', `M ${group.axis} ${y}` + threadTurn(group.axis, y, frame.center, frame.portY));
        });
      }
    });
  }

  let verticalScale;
  function renderVertical(list) {
    const lanes = columns.map((column, index) => ({column, index}))
      .filter(lane => topic === 'all' || String(lane.index) === topic);
    // The scale uses all projects, independent of the active topic.
    const time = verticalScale || (verticalScale = verticalTimeScale());
    const chart = node('div', 'vertical-chart');
    chart.style.setProperty('--lanes', lanes.length);
    chart.style.setProperty('--plot-height', time.height + 'px');
    const header = node('div', 'vertical-chart__head');
    header.append(node('span', 'vertical-chart__date', words.monthAxis));
    const plot = node('div', 'vertical-chart__plot');
    renderVerticalScale(plot, time.rows);
    const graph = document.createElementNS(svgNS, 'svg');
    graph.setAttribute('class', 'vertical-graph');
    graph.setAttribute('aria-hidden', 'true');
    graph.setAttribute('focusable', 'false');
    plot.append(graph);

    const previousId = expandedNode?.dataset.project;
    const tracks = [];
    let replacementNode = null;
    let maxSlots = 1;
    lanes.forEach(({column, index}) => {
      const heading = color(node('h3', 'vertical-chart__topic', column.label), index);
      heading.id = 'timeline-vertical-topic-' + index;
      heading.title = column.label;
      header.append(heading);
      const lane = color(node('div', 'vertical-lane'), index);
      lane.setAttribute('role', 'group');
      lane.setAttribute('aria-labelledby', heading.id);
      const groups = verticalProjectGroups(list.filter(p => p.lane === index)).map(intervals => {
        const frames = intervals.map(interval => {
          const {project, top, bottom} = interval;
          const span = verticalPath(graph, 'vertical-span', index);
          span.dataset.project = project.id;
          const card = verticalProject(project, interval, time.boundaries);
          if (card.dataset.project === previousId) replacementNode = card;
          lane.append(card);
          return {card, span, interval, topY: time.boundaries[top], bottomY: time.boundaries[bottom]};
        });
        const slots = intervals[0].slots;
        maxSlots = Math.max(maxSlots, slots);
        const spine = slots === 1 ? frames[0].span : verticalPath(graph, 'vertical-trunk', index);
        return {frames, slots, spine, top: frames[0].topY, bottom: Math.max(...frames.map(frame => frame.bottomY))};
      });
      tracks.push({heading, groups, frames: groups.flatMap(group => group.frames), idle: verticalPath(graph, 'vertical-trunk', index)});
      plot.append(lane);
    });
    if (maxSlots > 2) chart.style.setProperty('--min-lane-width', maxSlots * 145 + 'px');
    chart.append(header, plot);
    if (verticalLayout) cancelAnimationFrame(verticalLayout.animation);
    verticalSize?.disconnect();
    verticalScroll.replaceChildren(chart);
    tracks.forEach(track => prepareVerticalTrack(track, time.height));
    verticalLayout = {chart, header, plot, tracks, ruler: plot.querySelector('.vertical-scale')};
    expandedNode = null;
    if (replacementNode) setExpandedNode(replacementNode, false);
    else {
      reflowVertical(null, null, false);
      verticalScroll.scrollLeft = (verticalScroll.scrollWidth - verticalScroll.clientWidth) / 2;
    }
  }

  function verticalGeometry({plot, tracks, ruler}, selected) {
    const rulerWidth = ruler.offsetWidth;
    const padding = getComputedStyle(verticalScroll);
    const visible = verticalScroll.clientWidth - rulerWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight);
    const width = plot.clientWidth - rulerWidth;
    const focusedTrack = tracks.findIndex(track => track.frames.some(frame => frame.card === selected));
    const focused = tracks[focusedTrack]?.frames.find(frame => frame.card === selected);
    const hasSiblings = focused && tracks[focusedTrack].frames.length > 1;
    const contextCount = tracks.length - 1 + Number(Boolean(hasSiblings));
    const ratio = tracks.length === 1 ? 0.84 : 2 / 3;
    const focus = contextCount ? Math.min(width * ratio, Math.max(1, visible - 8)) : width;
    const context = contextCount ? (width - focus) / contextCount : 0;
    const sideWidth = hasSiblings ? context : 0;
    const sideFirst = focused?.interval.x > 50;
    const columns = tracks.map((_, i) => {
      if (!focused) return width / tracks.length;
      return i === focusedTrack ? focus + sideWidth : context;
    });
    const positions = [];
    let offset = 0;
    tracks.forEach(({groups}, i) => {
      groups.forEach(group => {
        // Keep each slot on its original side of the spine as a project opens.
        const opening = group.frames.includes(focused);
        let slotWidth = columns[i] / group.slots;
        let left = offset;
        if (opening) {
          slotWidth = group.slots > 1 ? sideWidth / (group.slots - 1) : focus;
        } else if (i === focusedTrack) {
          slotWidth = sideWidth / group.slots;
          if (!sideFirst) left += focus;
        }
        group.frames.forEach(frame => {
          const slot = frame.interval.slot;
          const slotSize = opening && slot === focused.interval.slot ? focus : slotWidth;
          const shift = opening && slot > focused.interval.slot ? focus - slotWidth : 0;
          const gutter = group.slots > 1 ? 16 : 12;
          const cardWidth = slotSize - Math.min(gutter, slotSize * 0.15);
          const width = frame === focused ? cardWidth : Math.min(270, cardWidth);
          let center = left + slot * slotWidth + shift + slotSize / 2;
          // Align capped cards to the inside of their slot so every pair keeps the same gutter.
          if (group.slots > 1) {
            const inward = slot < Math.ceil(group.slots / 2) ? 1 : -1;
            center += inward * (cardWidth - width) / 2;
          }
          const compact = Boolean(focused && frame !== focused && width < 112);
          const height = frame.bottomY - frame.topY;
          const thumbnailHeight = frame.hasThumbnailRow
            ? Math.max(0, Math.min(compact ? 44 : 150, width * 0.8, height * 0.45, height - frame.labelHeight - 26))
            : 0;
          const portY = (frame.topY + frame.bottomY - frame.labelHeight - thumbnailHeight) / 2;
          positions.push({frame, center, width, portY, thumbnailHeight, compact});
        });
      });
      offset += columns[i];
    });
    return {columns, positions, visible, width};
  }

  function applyVerticalGeometry(layout, geometry) {
    layout.geometry = geometry;
    layout.header.style.gridTemplateColumns = 'var(--vertical-ruler-width) ' + geometry.columns.map(width => width + 'px').join(' ');
    geometry.positions.forEach(({frame, center, width, portY}) => {
      if (frame.center !== center) frame.card.style.left = center + 'px';
      if (frame.width !== width) frame.card.style.width = width + 'px';
      if (frame.portY !== portY) frame.content.style.top = (portY - frame.topY - 2) + 'px';
      frame.center = center;
      frame.width = width;
      frame.portY = portY;
    });
    // SVG and cards now share the same pixel positions, including during a focus transition.
    layout.tracks.forEach(track => drawVerticalTrack(track, track.restingX));
  }

  function sizeVerticalLabel(frame, width, compact, expanded, animate) {
    const thumbnail = frame.hasInlineThumbnail && !compact && !expanded;
    if (width === frame.labelWidth && compact === frame.compact && thumbnail === frame.thumbnail) return;
    const previous = frame.label || frame.labels[0];
    const label = animate ? frame.labels.find(item => item !== previous) : previous;
    label.style.width = (width - 2) + 'px';
    label.classList.toggle('vertical-project__label--compact', compact);
    label.classList.toggle('vertical-project__label--thumbnail', thumbnail);
    previous.classList.remove('vertical-project__label--visible');
    label.classList.add('vertical-project__label--visible');
    frame.label = label;
    frame.labelWidth = width;
    frame.compact = compact;
    frame.thumbnail = thumbnail;
  }

  function reflowVertical(selected, anchor, animate) {
    const layout = verticalLayout;
    if (!layout || !verticalScroll.clientWidth) return;
    cancelAnimationFrame(layout.animation);
    layout.viewportWidth = verticalScroll.clientWidth;
    const target = verticalGeometry(layout, selected);
    layout.tracks.forEach((track, i) => {
      track.restingX = target.width / 2 + (i - (layout.tracks.length - 1) / 2) * 14;
      track.idle.setAttribute('transform', `translate(${track.restingX} 0)`);
      track.heading.classList.toggle('vertical-chart__topic--focused', track.frames.some(frame => frame.card === selected));
    });
    target.positions.forEach(({frame, width, thumbnailHeight, compact}) => {
      sizeVerticalLabel(frame, width, compact, frame.card === selected, animate && layout.geometry);
      frame.span.classList.toggle('vertical-span--focused', frame.card === selected);
      frame.card.classList.toggle('vertical-project--compact', compact);
      frame.card.style.setProperty('--vertical-thumbnail-height', thumbnailHeight + 'px');
      if (frame.card === selected) {
        // The reveal clips this fixed reading width in both directions, including on reversal.
        frame.card.style.setProperty('--vertical-detail-width', (width - 2) + 'px');
        const openHeight = Math.max(132, thumbnailHeight, Math.min(380, width * 0.52));
        frame.card.style.setProperty('--vertical-open-image-height', openHeight + 'px');
      }
    });
    const startScroll = verticalScroll.scrollLeft;
    const anchored = target.positions.find(({frame}) => frame.card === anchor);
    let endScroll = startScroll;
    if (anchored) {
      const left = anchored.center - anchored.width / 2;
      const right = anchored.center + anchored.width / 2;
      endScroll = Math.max(0, Math.min(left - 4, Math.max(startScroll, right - target.visible + 4)));
    }
    const initial = layout.geometry;
    const previousSelection = layout.selected;
    const previousMotion = layout.motion;
    layout.selected = selected;
    layout.motion = null;
    if (!initial || !animate) {
      applyVerticalGeometry(layout, target);
      verticalScroll.scrollLeft = endScroll;
      return;
    }
    // Match CSS transition reversal so the card and its contents arrive together after a second click.
    const reversing = previousMotion && selected === previousMotion.from;
    const factor = reversing ? 1 - previousMotion.factor * (1 - previousMotion.eased) : 1;
    // The chart sets this duration in milliseconds for both CSS and the moving tracks.
    const duration = parseFloat(getComputedStyle(layout.chart).getPropertyValue('--vertical-duration')) * factor;
    const motion = {from: previousSelection, factor, eased: 0};
    layout.motion = motion;
    // Reuse the visible geometry on every tick. A second click starts from this exact frame.
    const current = {columns: target.columns.slice(), positions: target.positions.map(position => ({...position}))};
    let started;
    function step(now) {
      if (started === undefined) started = now;
      const t = duration > 0 ? Math.min(1, (now - started) / duration) : 1;
      const ease = t * t * (3 - 2 * t);
      motion.eased = ease;
      const interpolate = (from, to) => from + (to - from) * ease;
      target.columns.forEach((width, i) => { current.columns[i] = interpolate(initial.columns[i], width); });
      current.positions.forEach((position, i) => {
        const from = initial.positions[i];
        const to = target.positions[i];
        position.center = interpolate(from.center, to.center);
        position.width = interpolate(from.width, to.width);
        position.portY = interpolate(from.portY, to.portY);
      });
      applyVerticalGeometry(layout, current);
      if (startScroll !== endScroll) verticalScroll.scrollLeft = interpolate(startScroll, endScroll);
      if (t < 1) layout.animation = requestAnimationFrame(step);
      else layout.motion = null;
    }
    layout.animation = requestAnimationFrame(step);
  }

  function resizeVertical() {
    if (!vertical.hidden && verticalLayout?.viewportWidth !== verticalScroll.clientWidth) {
      reflowVertical(expandedNode, expandedNode, false);
    }
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(resizeVertical).observe(verticalScroll);
  else window.addEventListener('resize', resizeVertical);

  function updateNodeExpansion(card, open) {
    card.classList.toggle('vertical-project--expanded', open);
    card.querySelector('.vertical-project__toggle').setAttribute('aria-expanded', String(open));
    const details = card.querySelector('.vertical-project__details');
    details.setAttribute('aria-hidden', String(!open));
    details.inert = !open;
  }

  function setExpandedNode(next, animate = true) {
    const measuredCard = next || expandedNode;
    if (expandedNode) updateNodeExpansion(expandedNode, false);
    expandedNode = next;
    reflowVertical(next, measuredCard, animate);
    if (next) updateNodeExpansion(next, true);
    verticalScroll.firstElementChild.classList.toggle('vertical-chart--focused', Boolean(next));
    verticalSize?.disconnect();
    if (measuredCard) verticalSize?.observe(measuredCard.querySelector('.vertical-project__content'));
  }

  function closeExpandedNode() {
    if (!expandedNode) return;
    focusVerticalToggle(expandedNode.querySelector('.vertical-project__toggle'));
    setExpandedNode(null);
  }

  function focusVerticalToggle(toggle) {
    toggle.focus({preventScroll: true});
    const top = toggle.getBoundingClientRect().top;
    const masthead = document.querySelector('.masthead')?.offsetHeight || 0;
    if (top < masthead || top > window.innerHeight - 32) {
      window.scrollBy({top: top - masthead - 12,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }
  }

  vertical.addEventListener('keydown', event => {
    if (event.key === 'Escape' && expandedNode) {
      event.preventDefault();
      closeExpandedNode();
    }
  });

  function addLink(parent, label, value) {
    const url = safeUrl(value);
    if (!url) return;
    const a = node('a', 'timeline-detail-link', label + ' ↗');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    parent.append(a);
  }
  function publicationLinks(p) {
    const links = node('div', 'timeline-details__links');
    addLink(links, 'arXiv', p.arxiv);
    addLink(links, words.paper, p.paper);
    addLink(links, words.code, p.code);
    addLink(links, words.poster, p.poster);
    addLink(links, words.record, p.url);
    addLink(links, words.walkthrough, p.walkthrough);
    return links;
  }
  function showDetails(p, button) {
    opener = button;
    color(dialog, p.lane);
    detailContent.replaceChildren();
    detailContent.append(node('p', 'timeline-details__topic', columns[p.lane].label));
    const heading = node('h2', '', p.title);
    heading.id = 'timeline-detail-title';
    detailContent.append(heading);
    const facts = node('dl', 'timeline-details__facts');
    facts.append(node('dt', '', words.period), node('dd', '', period(p)), node('dt', '', words.publication), node('dd', '', publication(p)));
    detailContent.append(facts);
    if (safeUrl(p.image)) {
      const figure = node('figure', 'timeline-details__figure');
      const img = node('img');
      img.src = safeUrl(p.image);
      img.alt = words.image + ': ' + p.name;
      img.decoding = 'async';
      figure.append(img);
      const caption = node('figcaption');
      addLink(caption, words.openImage, p.image);
      figure.append(caption);
      detailContent.append(figure);
    }
    detailContent.append(node('p', 'timeline-details__summary', p.summary || words.missing), publicationLinks(p));
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { if (opener && opener.isConnected) opener.focus({preventScroll: true}); });

  function syncLocation() {
    const url = new URL(location.href);
    // Remove the retired animation setting from bookmarked URLs.
    url.searchParams.delete('motion');
    url.searchParams.set('view', view);
    if (topic === 'all') url.searchParams.delete('topic'); else url.searchParams.set('topic', topic);
    history.replaceState(null, '', url);
    document.querySelectorAll('.masthead a[hreflang]').forEach(link => {
      const target = new URL(link.href);
      target.searchParams.set('view', view);
      if (topic === 'all') target.searchParams.delete('topic'); else target.searchParams.set('topic', topic);
      link.href = target.href;
    });
  }
  const renderedTopic = new Map();
  function update() {
    const list = projects.filter(p => topic === 'all' || String(p.lane) === topic);
    journey.hidden = view !== 'journey';
    gantt.hidden = view !== 'gantt';
    vertical.hidden = view !== 'vertical';
    // Only the visible chart needs to be built. The vertical layout also
    // depends on the viewport, so measure it anew when returning to it.
    if (view === 'vertical') {
      renderVertical(list);
    } else {
      if (verticalLayout) cancelAnimationFrame(verticalLayout.animation);
      verticalSize?.disconnect();
      if (renderedTopic.get(view) !== topic) {
        if (view === 'journey') renderJourney(list);
        else renderGantt(list);
        renderedTopic.set(view, topic);
      }
    }
    // Open the scrollable chart at the most recent months on narrow screens.
    if (view === 'gantt') ganttScroll.scrollLeft = ganttScroll.scrollWidth - ganttScroll.clientWidth;
    root.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    root.querySelectorAll('[data-topic]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.topic === topic)));
    document.getElementById('timeline-count').textContent = list.length + ' / ' + projects.length + ' ' + words.count;
    syncLocation();
  }
  root.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { view = b.dataset.view; update(); }));
  root.querySelectorAll('[data-topic]').forEach(b => b.addEventListener('click', () => { topic = b.dataset.topic; update(); }));
  update();
  root.querySelector('.timeline-toolbar').hidden = false;
  root.querySelector('.timeline-filters').hidden = false;
  document.getElementById('timeline-fallback').hidden = true;
})();
