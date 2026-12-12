(function () {
  'use strict';

  // Illustrative trajectory, not a network output. Equal masses, G = 1.
  // Each unit on the sampling clock covers 1/3 of a simulation time unit.
  const history = [0, 1, 3, 4, 6, 7];
  const future = [8, 9, 10];
  const steps = 60;
  const dt = 1 / (3 * steps);
  const add = (u, v, scale) => u.map((a, i) => a + scale * v[i]);

  function gravity(p) {
    const a = p.map(() => [0, 0, 0]);
    for (let i = 0; i < p.length; ++i) {
      for (let j = i + 1; j < p.length; ++j) {
        const r = add(p[j], p[i], -1);
        const inv = 1 / Math.hypot(...r) ** 3;
        a[i] = add(a[i], r, inv);
        a[j] = add(a[j], r, -inv);
      }
    }
    return a;
  }

  function simulate() {
    let p = [[-1.03, -0.11, 0.59], [0.07, -0.28, 0.08], [0.96, 0.39, -0.67]];
    let v = [[0.42, 0, 0.32], [-0.94, 0.32, -0.5], [0.52, -0.32, 0.18]];
    let a = gravity(p);
    const frames = [p];
    // Velocity Verlet. Keep the time grid fixed even when scrubbing backwards.
    for (let i = 0; i < steps * 10; i++) {
      v = v.map((u, j) => add(u, a[j], dt / 2));
      p = p.map((q, j) => add(q, v[j], dt));
      a = gravity(p);
      v = v.map((u, j) => add(u, a[j], dt / 2));
      frames.push(p);
    }
    return frames;
  }

  // Orthonormal screen axes; the faint grid is the z = 0 reference plane.
  function project([x, y, z]) {
    return [250 + 187 * (0.8 * x - 0.6 * y),
      152 - 187 * (0.24 * x + 0.32 * y + Math.sqrt(0.84) * z)];
  }

  const colors = ['#397bce', '#d64470', '#cf9517'];
  let nextId = 0;
  function dnsOrbit(svg) {
    const frames = simulate();
    svg.setAttribute('viewBox', '0 0 500 300');
    function draw(parent, tag, attributes) {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
      parent.appendChild(el);
      return el;
    }

    const defs = draw(svg, 'defs', {});
    const grid = draw(svg, 'g', {stroke: 'currentColor', opacity: 0.14, 'stroke-width': 1.2});
    const line = (a, b) => draw(grid, 'path', {d: 'M' + project(a) + 'L' + project(b)});
    for (let x = -1.25; x <= 1.25; x += 0.125) line([x, -0.5, 0], [x, 0.5, 0]);
    for (let y = -0.5; y <= 0.5; y += 0.125) line([-1.25, y, 0], [1.25, y, 0]);
    const trails = draw(svg, 'g', {'stroke-linecap': 'round', 'stroke-linejoin': 'round'});
    const heads = draw(svg, 'g', {});
    const bodies = colors.map((color, i) => {
      const id = 'dns-sphere-' + nextId++;
      const gradient = draw(defs, 'radialGradient', {id, cx: '32%', cy: '24%', r: '78%'});
      draw(gradient, 'stop', {offset: 0, 'stop-color': '#fff'});
      draw(gradient, 'stop', {offset: 0.55, 'stop-color': color});
      draw(gradient, 'stop', {offset: 1, 'stop-color': '#10213c'});
      const path = draw(trails, 'g', {stroke: color, 'stroke-width': 4, fill: 'none'});
      const solid = draw(path, 'path', {});
      const dashed = draw(path, 'path', {'stroke-dasharray': '7 8'});
      const samples = history.concat(future).map(t => {
        const [cx, cy] = project(frames[t * steps][i]);
        const dot = draw(trails, 'circle', {cx, cy, r: 5, 'stroke-width': 2.5,
          stroke: color, fill: t <= 7 ? color : 'var(--retro-paper, white)'});
        return {dot, t};
      });
      const stem = draw(trails, 'path', {stroke: color, opacity: 0.48,
        'stroke-width': 1.5, 'stroke-dasharray': '2 5'});
      const foot = draw(trails, 'ellipse', {rx: 5, ry: 2.5, fill: color, opacity: 0.44});
      const head = draw(heads, 'g', {});
      draw(head, 'circle', {r: 17, fill: color, opacity: 0.12});
      draw(head, 'circle', {r: 11, fill: color});
      draw(head, 'circle', {r: 11, fill: 'url(#' + id + ')', opacity: 0.53});

      // A compact polyline for each trace, with the last segment interpolated
      // at the exact playhead so the ball stays attached at any frame rate.
      const stride = 6;
      const points = [];
      for (let k = 0; k < frames.length; k += stride) {
        points.push(project(frames[k][i]).map(n => n.toFixed(2)).join(','));
      }
      return t => {
        const k = t * steps;
        const index = Math.min(frames.length - 2, Math.floor(k));
        const p = frames[index][i].map((a, j) => a + (k - index) * (frames[index + 1][i][j] - a));
        const xy = project(p);
        const cut = 7 * steps / stride;
        const end = Math.floor(k / stride);
        const trace = start => 'M' + points.slice(start, end + 1).join(' ') + ' ' + xy;
        solid.setAttribute('d', t > 7 ? 'M' + points.slice(0, cut + 1).join(' ') : trace(0));
        dashed.setAttribute('d', t > 7 ? trace(cut) : '');
        for (const sample of samples) sample.dot.setAttribute('opacity', t >= sample.t ? 1 : 0);
        const base = project([p[0], p[1], 0]);
        stem.setAttribute('d', 'M' + base + 'L' + xy);
        foot.setAttribute('transform', 'translate(' + base + ')');
        head.setAttribute('transform', 'translate(' + xy + ')');
      };
    });
    let previous;
    function render(historyProgress, forecastProgress = 0) {
      const t = historyProgress < 1 ? Math.max(0, historyProgress) * 7
        : 7 + 3 * Math.max(0, Math.min(1, forecastProgress));
      if (t === previous) return;
      previous = t;
      bodies.forEach(update => update(t));
    }
    render(0);
    return {
      render,
      times: history.map(t => t / 7),
      observations: history.map(t => frames[t * steps].flat())
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {dnsOrbit, simulate, project, steps, dt};
  } else {
    window.dnsOrbit = dnsOrbit;
  }
}());
