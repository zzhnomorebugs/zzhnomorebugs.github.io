(function () {
  'use strict';

  // Independent tetrahedron, ordered u, v, w, z. The other three entries
  // of the complete graph have zero proposal, but still count towards n.
  const example = {
    points: [[0, 0, 0], [1, 0, 0], [.28, .96, 0], [.8, -.48, .36]],
    proposals: [[0, 1, .12], [0, 2, .12], [0, 3, -.09]]
  };
  const add = (p, v, scale = 1) => p.map((x, k) => x + scale * v[k]);
  const distance = (p, q) => Math.hypot(...add(p, q, -1));

  function edgeUpdate(points, proposals) {
    const displacements = points.map(() => [0, 0, 0]);
    const seen = new Set();
    const contributions = proposals.map(([i, j, alpha]) => {
      const key = Math.min(i, j) + ',' + Math.max(i, j);
      if (seen.has(key)) throw new RangeError('Repeated edge ' + key);
      seen.add(key);
      const d = distance(points[i], points[j]);
      if (!d) throw new RangeError('Undefined direction for edge ' + key);
      // Eq. (13) uses the original coordinates throughout. Alpha already
      // includes the minus sign of the reverse step in Eq. (14).
      const dx = add(points[i], points[j], -1).map(x => alpha * x / (2 * (points.length - 1) * d));
      displacements[i] = add(displacements[i], dx);
      displacements[j] = add(displacements[j], dx, -1);
      return dx;
    });
    const positions = points.map((p, i) => add(p, displacements[i]));
    const distances = positions.map(p => positions.map(q => distance(p, q)));
    return { contributions, displacements, positions, distances };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { edgeUpdate, example };
    return;
  }

  // The parent timeline owns the clock. All times here are milliseconds
  // from the end of the original M → N tangent animation.
  const shiftStart = 10600;
  const duration = 15000;
  const stops = { single: 4200, sum: 9700, shift: 13800 };
  const reveal = (time, start, length) => {
    const t = Math.min(1, Math.max(0, (time - start) / length));
    return t * t * (3 - 2 * t);
  };
  const project = ([x, y, z]) => [135 + 170 * x, 199 - 170 * (.8 * y - .6 * z)];

  function mount(root, instance) {
    const panel = root.querySelector('[data-mapping-edge]');
    const plot = panel.querySelector('[data-edge-plot]');
    const { points, proposals } = example;
    const single = edgeUpdate(points, proposals.slice(0, 1));
    const combined = edgeUpdate(points, proposals);
    const original = distance(points[0], points[1]);
    panel.querySelector('[data-edge-proposed]').textContent = (original + proposals[0][2]).toFixed(2);
    panel.querySelectorAll('[data-edge-single]').forEach(node => {
      node.textContent = single.distances[0][1].toFixed(2);
    });
    panel.querySelector('[data-edge-gain]').textContent = '+' + (single.distances[0][1] - original).toFixed(2);
    panel.querySelector('[data-edge-combined]').textContent = combined.distances[0][1].toFixed(4);

    function svg(tag, attrs, parent = plot) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      parent.appendChild(node);
      return node;
    }
    const opacity = (node, value) => node.setAttribute('opacity', value);
    function segment(node, a, b) {
      node.setAttribute('d', 'M' + a.join(' ') + ' L' + b.join(' '));
    }
    function circle(p, attrs) {
      const [cx, cy] = project(p);
      return svg('circle', { cx, cy, ...attrs });
    }
    const defs = svg('defs', {});
    const colors = ['var(--uv)', 'var(--uw)', 'var(--uz)', 'var(--update)'];
    colors.forEach((color, i) => {
      const marker = svg('marker', {
        id: 'se3-edge-' + instance + '-' + i, markerWidth: 11, markerHeight: 11,
        refX: 10, refY: 5.5, orient: 'auto', markerUnits: 'userSpaceOnUse'
      }, defs);
      svg('path', { d: 'M0 0L11 5.5L0 11Z', fill: color }, marker);
    });
    const edges = [];
    points.forEach((p, i) => {
      for (let j = i + 1; j < points.length; j++) {
        const path = svg('path', { stroke: '#c5cfd1', 'stroke-width': 1.6, 'stroke-dasharray': i === 2 ? '5 5' : 'none' });
        edges.push({ i, j, path });
      }
    });
    const proposal = svg('g', { stroke: 'var(--proposal)', 'stroke-width': 2 });
    const bracket = svg('path', { fill: 'none' }, proposal);
    const delta = svg('text', { x: 220, y: 132, class: 'se3-edge__number', fill: 'var(--proposal)' }, proposal);
    delta.textContent = '+' + proposals[0][2].toFixed(2);
    const readout = svg('text', { x: 220, y: 234, class: 'se3-edge__number', fill: '#26333b', 'data-edge-length': '' });
    const outlines = points.map(p => circle(p, { r: 8, fill: 'white', stroke: '#afbcbd', 'stroke-width': 2 }));
    const vectors = svg('g', { 'stroke-linecap': 'round' });
    function vector(name, color = 3) {
      return svg('path', {
        'data-edge-vector': name, stroke: colors[color], 'stroke-width': color === 3 ? 4 : 3,
        'marker-end': 'url(#se3-edge-' + instance + '-' + color + ')'
      }, vectors);
    }
    const pair = [vector('u'), vector('v')];
    const terms = proposals.map((_, i) => vector('term-' + i, i));
    const updates = points.map((_, i) => vector('shift-' + i));
    const dots = points.map((p, i) => circle(p, {
      r: i === 0 ? 8 : 6.5, stroke: '#fff', 'stroke-width': 1.5, 'data-edge-point': 'uvwz'[i]
    }));
    const labels = [[-16, -16], [16, -16], [-21, -7], [20, 18]];
    points.forEach((p, i) => {
      const [x, y] = add(project(p), labels[i]);
      svg('text', { x, y, class: 'se3-map-math', 'font-size': 26, 'text-anchor': 'middle', fill: '#26333b' }).textContent = 'uvwz'[i];
    });
    const panels = panel.querySelectorAll('[data-edge-panel]');
    const entries = panel.querySelectorAll('[data-edge-term]');
    const jumps = root.querySelectorAll('[data-edge-jump]');
    const lines = panel.querySelectorAll('[data-edge-reveal]');

    // Only the arrows are magnified. The dots and distance readout always
    // use the actual interpolated 3D coordinates, including during scrubbing.
    function draw(node, from, dx, amount, alpha) {
      segment(node, project(from), project(add(from, dx, 16 * amount)));
      opacity(node, amount > .01 ? alpha : 0);
    }
    return function render(ms) {
      const fade = reveal(ms, 0, 480) * (1 - reveal(ms, duration - 480, 480));
      const part = !fade ? '' : ms < 5600 ? 'single' : ms < shiftStart ? 'sum' : 'shift';
      if (!part && !root.dataset.edgePart) return '';
      root.dataset.edgePart = part;
      panel.style.opacity = fade;
      panel.setAttribute('aria-hidden', String(fade < .5));
      jumps.forEach(button => {
        if (part === button.dataset.edgeJump) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
      });
      if (!part) return '';

      const t = (start, length = 500) => reveal(ms, start, length);
      const reset = 1 - t(5000, 600);
      const proposalAmount = t(480, 750);
      const pairAmount = t(1700, 950);
      const spread = t(2400, 1000) * reset;
      const sum = t(8200, 900);
      const shift = t(11400, 1250);
      const measure = t(12650, 500);
      const values = { split: t(1100), pair: t(1800), single: t(3200), sum, distance: measure };
      panels.forEach(node => {
        const key = node.dataset.edgePanel;
        node.setAttribute('aria-hidden', String(key !== part));
        node.style.opacity = key === 'single' ? reset : key === 'sum' ? t(5600) * (1 - t(10200, 400)) : t(shiftStart);
      });
      lines.forEach(node => {
        node.style.opacity = values[node.dataset.edgeReveal];
        node.setAttribute('aria-hidden', String(values[node.dataset.edgeReveal] === 0));
      });
      const positions = points.map((p, i) =>
        add(add(p, single.displacements[i], spread), combined.displacements[i], shift));
      const projected = positions.map(project);
      const extension = 170 * proposals[0][2] * proposalAmount / 2;
      bracket.setAttribute('d', 'M' + (135 - extension) + ' 157v-12H' + (305 + extension) + 'v12');
      opacity(proposal, proposalAmount * reset);
      readout.textContent = distance(positions[0], positions[1]).toFixed(part === 'shift' ? 4 : 2);
      opacity(readout, reset + measure);
      edges.forEach(({ i, j, path }) => {
        segment(path, projected[i], projected[j]);
        if (i !== 0) return;
        const active = t(5800 + 800 * (j - 1)) * (1 - t(shiftStart));
        const color = active ? colors[j - 1] : j === 1 ? (part === 'single' && spread === 0 ? 'var(--proposal)' : '#536d79') : '#c5cfd1';
        path.setAttribute('stroke', color);
        path.setAttribute('stroke-width', active || j === 1 ? 3 : 1.6);
      });
      dots.forEach((node, i) => {
        node.setAttribute('cx', projected[i][0]);
        node.setAttribute('cy', projected[i][1]);
        node.setAttribute('fill', i === 0 || (i === 1 && part === 'single') ? '#26333b' : '#839297');
        opacity(outlines[i], i < 2 ? spread + shift : shift);
      });
      pair.forEach((node, i) => draw(node, points[i], single.displacements[i], pairAmount, reset));
      // Translate the three fixed vectors head to tail without changing
      // the positions used to evaluate any of the derivatives.
      let tail = points[0];
      combined.contributions.forEach((dx, i) => {
        const amount = t(5800 + i * 800, 750);
        entries[i].style.opacity = amount;
        entries[i].setAttribute('aria-hidden', String(!amount));
        draw(terms[i], tail, dx, amount, 1 - t(shiftStart));
        tail = add(tail, dx, 16);
      });
      updates.forEach((node, i) => draw(node, points[i], combined.displacements[i],
        i === 0 ? sum : t(shiftStart, 800), 1 - .42 * measure));
      return part;
    };
  }

  window.se3EdgeExample = { mount, shiftStart, duration, stops };
}());
