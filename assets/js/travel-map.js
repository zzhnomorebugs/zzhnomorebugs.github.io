/* Offline maps. Coordinates for places are [lat, lon], coastlines use [lon, lat]. */
(() => {
  'use strict';
  const svgNS = 'http://www.w3.org/2000/svg';
  const zh = document.documentElement.lang.startsWith('zh');
  const node = (parent, name, attrs, text) => {
    const element = document.createElementNS(svgNS, name);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    if (text) element.textContent = text;
    parent.append(element);
    return element;
  };

  // A fixed projection per day keeps the shoreline still when changing photos.
  function frame(host, region, locations, large, home) {
    const w = host.clientWidth, h = host.clientHeight;
    const world = region === 'world';
    const svg = node(host, 'svg', { viewBox: '0 0 ' + w + ' ' + h, width: '100%', height: '100%' });
    const latitudes = locations.map(p => p[0]), longitudes = locations.map(p => p[1]);
    const lat = home ? 10 : (Math.max(...latitudes) + Math.min(...latitudes)) / 2;
    const lon = home ? 25 : (Math.max(...longitudes) + Math.min(...longitudes)) / 2;
    const cos = world ? 1 : Math.cos(lat * Math.PI / 180);
    const pad = large ? Math.min(45, w * .12, h * .2) : 12;
    const minSpan = { kr: .067, sg: .056, rio: .068, world: 16, delta: .20 }[region];
    const scale = home ? Math.min(w / 319, h / 139) : Math.min(
      (w - 2 * pad) / Math.max((Math.max(...longitudes) - Math.min(...longitudes)) * cos, minSpan),
      (h - 2 * pad) / Math.max(Math.max(...latitudes) - Math.min(...latitudes), minSpan * .57)
    );
    const project = ([x, y]) => [
      +(w / 2 + (x - lon) * scale * cos).toFixed(1),
      +(h / 2 - (y - lat) * scale).toFixed(1)
    ];
    const backdrop = node(svg, 'g', { 'aria-hidden': true });
    const geo = window.travelLand?.[region];
    if (geo) {
      for (const part of ['land', 'water', 'rivers']) {
        const d = (geo[part] || []).map(ring => 'M' + ring.map(project).join('L') + (part === 'rivers' ? '' : 'Z')).join('');
        if (d) node(backdrop, 'path', { class: 'trip-' + part, d });
      }
    }
    // Graticule spacing is kept in geographic degrees.
    const step = [0.005,.01,.02,.05,.1,.2,.5,1,2,5,10,15,30,60,90].find(g => g * scale > (home ? 48 : large ? 55 : 20)) || 90;
    const grid = [];
    for (let x = Math.ceil((lon - w / (2 * scale * cos)) / step) * step; x < lon + w / (2 * scale * cos); x += step) {
      grid.push('M' + project([x, lat])[0] + ' 0v' + h);
    }
    for (let y = Math.ceil((lat - h / (2 * scale)) / step) * step; y < lat + h / (2 * scale); y += step) {
      grid.push('M0 ' + project([lon, y])[1] + 'h' + w);
    }
    node(backdrop, 'path', { class: 'trip-grid', d: grid.join('') });
    return { svg, w, h, project: ([y, x]) => project([x, y]) };
  }

  function pin(parent, x, y, size) {
    const g = node(parent, 'g', { transform: 'translate(' + x + ' ' + y + ')', class: 'trip-pin' });
    node(g, 'circle', { r: size * 2.1, opacity: .19 });
    node(g, 'circle', { r: size, stroke: '#fff', 'stroke-width': size > 4 ? 2 : 1.4 });
  }

  const anchors = {
    sg: [[1.36,103.991,'樟宜','Changi'],[1.29,103.85,'市中心','Downtown'],[1.25,103.82,'圣淘沙','Sentosa'],[1.335,103.959,'博览中心','EXPO'],[1.353,103.945,'淡滨尼','Tampines']],
    kr: [[37.51,127.06,'三成洞','Samseong'],[37.518,127.01,'汉江','Han River'],[37.55,126.925,'弘大','Hongdae'],[37.562,126.985,'明洞','Myeongdong'],[37.51,127.084,'蚕室','Jamsil'],[37.493,127.028,'江南','Gangnam'],[37.45,126.45,'仁川','Incheon']],
    rio: [[-22.98,-43.41,'会场','Riocentro'],[-22.91,-43.18,'市中心','Centro'],[-23,-43.34,'巴拉区','Barra'],[-22.977,-43.19,'科帕卡巴纳','Copacabana'],[-22.95,-43.21,'基督像','Christ the Redeemer'],[-23.016,-43.50,'起降场','Pontal']],
    delta: [[22.31,113.93,'香港机场','Hong Kong'],[22.47,113.91,'深圳蛇口','Shekou']],
    world: [[31.14,121.8,'上海','Shanghai'],[50.05,8.57,'法兰克福','Frankfurt'],[-23.43,-46.47,'圣保罗','São Paulo'],[-22.81,-43.25,'里约','Rio'],[8.98,38.8,'亚的斯亚贝巴','Addis Ababa'],[22.31,113.93,'香港','Hong Kong'],[1.36,103.99,'新加坡','Singapore'],[22.63,113.81,'深圳','Shenzhen']]
  };

  function labels(map, region, points, active, name) {
    const {w, h, project, svg} = map;
    const boxes = points.map(([x,y]) => [x-6, y-6, x+6, y+6]);
    const group = node(svg, 'g', { class: 'trip-map-labels' });
    const candidates = [];
    function add([x,y], text, current) {
      if (x < 4 || y < 4 || x > w-4 || y > h-4) return;
      const el = node(group, 'text', { class: current ? 'is-here' : '' }, text);
      candidates.push({x,y,el});
    }
    const [cx,cy] = points[active];
    add(points[active], name, true);
    for (const a of anchors[region]) {
      const [x,y] = project(a);
      if (Math.hypot(x-cx,y-cy) > 24) add([x,y], a[zh ? 2 : 3], false);
    }
    // Measure all labels together before positioning any of them. Interleaving
    // SVG writes with text measurements forces layout for each new label.
    for (const c of candidates) c.width = c.el.getComputedTextLength() + 6;
    candidates.forEach(({x,y,el,width}) => {
      const positions = [[-width/2,-28],[-width/2,10],[12,-10],[-width-12,-10],[12,-26],[-width-12,9]];
      for (const [u,v] of positions) {
        const l = Math.max(3, Math.min(w - width - 3, x+u)), top = y+v;
        if (top < 2 || top+18 > h-2 || width > w-6) continue;
        if (boxes.some(([a,b,c,d]) => l<c && l+width>a && top<d && top+18>b)) continue;
        boxes.push([l-3,top-3,l+width+3,top+21]);
        el.setAttribute('x', l+3);
        el.setAttribute('y', top+13);
        return;
      }
      el.remove();
    });
  }

  // The backdrop is reused while the pointer moves along a day's route.
  const scenes = new WeakMap();
  window.renderTripMap = (host, region, stops, active, large) => {
    if (host.clientWidth <= 24 || host.clientHeight <= 24) return;
    const key = [region,host.clientWidth,host.clientHeight,...stops.map(s => s.key)].join('|');
    let scene = scenes.get(host);
    if (!scene || scene.key !== key) {
      host.replaceChildren();
      const map = frame(host, region, stops.map(s => s.loc), large);
      scene = {key, map, layer: node(map.svg, 'g', {})};
      scenes.set(host, scene);
    }
    const {map, layer} = scene;
    layer.replaceChildren();
    map.svg.querySelector('.trip-map-labels')?.remove();
    const points = stops.map(s => map.project(s.loc));
    for (let i = 1; i < stops.length; i++) {
      const [x,y] = points[i-1], [u,v] = points[i];
      const arc = region === 'world' && Math.abs(x-u) > 40;
      const d = 'M' + x + ',' + y + (arc ? 'Q' + (x+u)/2 + ',' + Math.max(2, (y+v)/2-Math.abs(x-u)*.19) + ' ' : 'L') + u + ',' + v;
      const transit = ['world','delta'].includes(region) || ['air','boat','heli','ride'].includes(stops[i].kind);
      node(layer,'path',{d, class:'trip-leg' + (i>active ? ' ahead' : '') + (transit ? ' transit' : '')});
    }
    points.forEach(([cx,cy],i) => {
      if (i !== active && !stops[i].waypoint) node(layer,'circle',{cx,cy,r:large?3:1.9,class:'trip-dot' + (i>active?' ahead':'')});
    });
    pin(layer,...points[active],large ? 5.5 : 3.7);
    if (large) labels(map, region, points, active, stops[active].name);
  };

  const atlas = document.querySelector('.trip-atlas');
  if (!atlas) return;
  const host = atlas.querySelector('.trip-atlas-map');
  const cities = { singapore:[1.29,103.85], rio:[-22.92,-43.19], seoul:[37.56,126.98] };
  const links = [...atlas.querySelectorAll('[data-city]')].filter(link => cities[link.dataset.city]);
  if (!links.length || !window.travelLand) return;
  host.hidden = false;
  const draw = () => {
    if (!host.clientWidth) return;
    host.replaceChildren();
    const {svg, project, w} = frame(host,'world',[],true,true);
    const points = links.map(a => project(cities[a.dataset.city]));
    points.slice(1).forEach(([x,y],i) => {
      const [u,v] = points[i], bend = (i === 0 ? .11 : -.18) * Math.abs(x-u);
      node(svg,'path',{class:'trip-leg transit',d:'M'+u+','+v+'Q'+(u+x)/2+','+((v+y)/2+bend)+' '+x+','+y});
    });
    links.forEach((a,i) => {
      const [x,y] = points[i], city = a.dataset.city;
      const group = node(svg,'a',{href:a.href, 'aria-label':a.textContent.trim(), 'data-destination':city});
      const dir = city === 'rio' ? -1 : 1;
      const label = node(group,'text',{},a.querySelector('span').textContent);
      const width = label.getComputedTextLength();
      const tx = Math.max(6, Math.min(w-width-6, x+(dir<0 ? -width-10 : 10)));
      label.setAttribute('x',tx);
      label.setAttribute('y',y+(city==='seoul' ? -13 : 20));
      pin(group,x,y,w<500 ? 4 : 5.5);
      node(group,'circle',{cx:x,cy:y,r:15,fill:'transparent'});
      for (const [source, target] of [[group,a],[a,group]]) {
        source.onmouseenter = source.onfocus = () => target.classList.add('is-hot');
        source.onmouseleave = source.onblur = () => target.classList.remove('is-hot');
      }
    });
  };
  new ResizeObserver(draw).observe(host);
  draw();
})();
