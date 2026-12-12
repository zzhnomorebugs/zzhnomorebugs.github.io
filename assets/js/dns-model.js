(function () {
  'use strict';

  const clamp = x => Math.max(0, Math.min(1, x));
  const ramp = (t, start, end) => clamp((t - start) / (end - start));
  function ease(t, start, end) {
    const x = ramp(t, start, end);
    return x * x * (3 - 2 * x);
  }

  // Fig. 2 of Learning to Decouple Complex Systems, t = 5,...,12.
  // Retain the printed precision, including rows whose rounded sum is 0.999.
  const snapshots = [
    [.998,.001,.001, .020,.755,.225, .038,.278,.683],
    [.998,.001,.001, .110,.681,.209, .067,.271,.662],
    [.999,.001,.000, .374,.460,.166, .103,.260,.637],
    [.988,.006,.005, .742,.165,.093, .154,.229,.617],
    [.521,.291,.187, .621,.257,.121, .232,.232,.536],
    [.722,.182,.096, .109,.698,.193, .152,.280,.568],
    [.782,.165,.052, .038,.791,.171, .135,.291,.574],
    [.194,.652,.155, .034,.801,.165, .185,.275,.539]
  ];
  function weightsAt(t) {
    const low = Math.min(Math.floor(t) - 5, snapshots.length - 2);
    const f = t - 5 - low;
    return snapshots[low].map((x, i) => x + f * (snapshots[low + 1][i] - x));
  }

  // Natural cubic spline on the actual (unequally spaced) observation times.
  function spline(times, values) {
    const n = times.length;
    const gap = times.slice(1).map((x, i) => x - times[i]);
    const slope = gap.map((h, i) => (values[i + 1] - values[i]) / h);
    const m = Array(n).fill(0), c = Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) {
      const pivot = 2 * (gap[i - 1] + gap[i]) - gap[i - 1] * c[i - 1];
      c[i] = gap[i] / pivot;
      m[i] = (6 * (slope[i] - slope[i - 1]) - gap[i - 1] * m[i - 1]) / pivot;
    }
    for (let i = n - 2; i > 0; i--) m[i] -= c[i] * m[i + 1];
    return t => {
      const i = Math.min(times.findLastIndex(x => x <= t), n - 2);
      const b = (t - times[i]) / gap[i], a = 1 - b;
      return a * values[i] + b * values[i + 1] +
        ((a ** 3 - a) * m[i] + (b ** 3 - b) * m[i + 1]) * gap[i] ** 2 / 6;
    };
  }

  // Small illustrative scalar system for the path and readout scenes.
  // All maps read the same vector. The separate case study above uses real A.
  function example({ times, observations }) {
    const maps = [
      [2, -1, 3, 0, -3, -1, -2, -2, 2],
      [-3, 3, -3, 1, 3, -1, 2, 1, 1],
      [1, 2, 0, 0, -1, -3, -2, 0, -1]
    ];
    const drivers = maps.map(p => spline(times,
      observations.map(row => row.reduce((v, x, j) => v + x * p[j], 0))));
    const frames = [];
    let z = [.8, -.9, .3];
    const count = 210;
    for (let k = 0; k <= count; k++) {
      const x = drivers.map(f => f(k / count));
      const A = z.flatMap(q => {
        const scores = z.map(key => Math.exp(1.6 * q * key));
        const sum = scores.reduce((a, b) => a + b);
        return scores.map(s => s / sum);
      });
      frames.push({ x, z, A });
      if (k === count) break;
      z = z.map((v, i) => {
        const read = z.reduce((r, u, j) => r + A[i * 3 + j] * u, 0);
        return v + (1 + .6 * Math.tanh(read)) * (drivers[i]((k + 1) / count) - x[i]);
      });
    }
    return frames;
  }

  function svg(parent, type, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', type);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.appendChild(el);
    return el;
  }

  function samples(scene, orbit) {
    const clock = scene.querySelector('.dns-clock');
    const scan = scene.querySelector('[data-dns-scan]');
    const count = scene.querySelector('[data-sample-count]');
    const dots = Array.from({length: 8}, (_, i) => svg(clock, 'circle', {
      cx: 11 + 54 * i, cy: 14, r: 5, stroke: 'currentColor', 'stroke-width': 1.5
    }));
    const rows = [...scene.querySelectorAll('[data-sample]')];
    rows.forEach((row, i) => {
      row.firstElementChild.textContent = Math.round(7 * orbit.times[i]);
      row.querySelectorAll('span').forEach((cell, j) => {
        const value = orbit.observations[i][j];
        cell.textContent = value.toFixed(1).replace('-0.0', '0.0');
        cell.style.setProperty('--level', (5 + Math.abs(value) * 42) + '%');
        cell.style.setProperty('--hue', value < 0 ? 'var(--dns-purple)' : 'var(--dns-teal)');
      });
    });
    return t => {
      const u = ramp(t, 0, 7.5);
      orbit.render(u);
      const x = 11 + u * 378;
      scan.setAttribute('x1', x);
      scan.setAttribute('x2', x);
      const last = orbit.times.findLastIndex(v => v <= u);
      count.textContent = last + 1;
      rows.forEach((row, i) => {
        row.style.opacity = i > last ? 0 : .6 + .4 * ease(t - 7.5 * orbit.times[i], 0, .28);
        row.classList.toggle('dns-active', last === i);
      });
      dots.forEach((dot, i) => {
        const active = orbit.times.includes(i / 7) && i / 7 <= u;
        dot.setAttribute('fill', active ? 'var(--dns-teal)' : 'var(--retro-paper)');
        dot.setAttribute('opacity', active ? 1 : .35);
      });
      scene.querySelector('.dns-orbit').style.opacity = 1 - .75 * ease(t, 8, 10);
    };
  }

  function paths(scene, frames, orbit) {
    const chart = scene.querySelector('.dns-traces');
    const column = scene.querySelector('.dns-column');
    const max = frames.length - 1;
    const pos = t => 10 + t * 580;
    const guides = orbit.times.map(t => svg(chart, 'line', {
      x1: pos(t), x2: pos(t), y1: 0, y2: 300, stroke: 'currentColor', opacity: .14
    }));
    if (column) {
      orbit.observations[0].forEach(() => column.appendChild(document.createElement('span')));
    }
    const layers = [0, 1, 2].map(i => {
      const group = svg(chart, 'g', { class: 'dns-c' + (i + 1) });
      function points(key, center) {
        const values = frames.map(frame => frame[key][i]);
        const min = Math.min(...values), maxVal = Math.max(...values);
        return values.map((v, j) => [pos(j / max), i * 100 + center + 16 - 32 * (v - min) / (maxVal - min)]);
      }
      const control = points('x', 73);
      const states = points('z', 27);
      const line = {fill: 'none', stroke: 'currentColor', 'vector-effect': 'non-scaling-stroke'};
      const curve = svg(group, 'polyline', {...line, points: control.join(' '), 'stroke-dasharray': '6 4', 'stroke-width': column ? 2 : 1.2});
      const measured = orbit.times.map(t => {
        const [cx, cy] = control[Math.round(t * max)];
        return svg(group, 'circle', {cx, cy, r: 4.2, fill: 'currentColor'});
      });
      const trace = svg(group, 'polyline', {...line, 'stroke-width': column ? 3 : 1.8});
      const dot = svg(group, 'circle', {r: 5.5, fill: 'currentColor'});
      return (k, samples, interpolated, showState) => {
        measured.forEach((el, j) => el.style.opacity = clamp((samples - orbit.times[j]) * 8 + .2 + interpolated));
        curve.style.opacity = interpolated;
        trace.setAttribute('points', states.slice(0, k + 1).join(' '));
        dot.setAttribute('cx', states[k][0]);
        dot.setAttribute('cy', states[k][1]);
        dot.style.opacity = showState;
      };
    });
    const cursor = svg(chart, 'line', {y1: 0, y2: 300, stroke: 'currentColor', 'stroke-width': 2});
    return (sample, interpolated, time, showState) => {
      const index = Math.round(time * max);
      const x = pos(showState ? time : sample);
      cursor.setAttribute('x1', x);
      cursor.setAttribute('x2', x);
      guides.forEach((el, i) => el.style.opacity = sample >= orbit.times[i] ? .17 : .06);
      if (column) {
        const row = orbit.observations[orbit.times.findLastIndex(t => t <= (showState ? time : sample))];
        [...column.children].forEach((el, j) => {
          el.style.background = row[j] < 0 ? 'var(--dns-purple)' : 'var(--dns-teal)';
          el.style.opacity = .12 + Math.abs(row[j]) * .65;
        });
      }
      layers.forEach(update => update(index, sample, interpolated, showState));
      return frames[index].A;
    };
  }

  // Matrix entry (i,j) is an arrow FROM j TO i. The loops include self-reads.
  function network(scene, name) {
    const group = scene.querySelector('[data-dns-edges]');
    // The three centers are 120 degrees apart on a radius-105 circle.
    // Rotate a single set of routes from the top node, mirroring left turns.
    const loop = 'M-14 -126 A24 24 0 1 1 16 -128';
    const outer = 'M25 -101.98 A105 105 0 0 1 101.8 25.75';
    const inner = 'M4 -80 Q12 -8 65 41';
    const arrows = Array.from({ length: 9 }, (_, i) => {
      const source = 1 + i % 3, target = 1 + Math.floor(i / 3);
      const direction = (target - source + 3) % 3 === 2 ? -1 : 1;
      const outside = target === 2 || (source === 1 && target === 3);
      return svg(group, 'path', {
        d: source === target ? loop : outside ? outer : inner,
        transform: 'translate(166 184) rotate(' + (source - 2) * 120 + ') scale(' + direction + ' 1)',
        class: 'dns-c' + source, stroke: 'currentColor', 'data-dns-edge': '',
        'marker-end': 'url(#dns-' + name + '-' + source + ')'
      });
    });
    return (weights, focus) => {
      arrows.forEach((el, i) => {
        const row = Math.floor(i / 3);
        el.setAttribute('stroke-width', 1.2 + 7.5 * weights[i]);
        el.style.opacity = (.4 + .6 * Math.sqrt(weights[i])) * (row === 1 ? 1 : 1 - focus);
      });
    };
  }

  function interaction(scene) {
    const cells = scene.querySelectorAll('[data-dns-weight-cell]');
    const factors = scene.querySelectorAll('[data-factor]');
    const stamp = scene.querySelector('[data-case-time]');
    const graph = network(scene, 'read');
    return seconds => {
      const focus = ease(seconds, 25.2, 27);
      // Give each measured frame a short hold before the next transition.
      const step = Math.max(0, Math.min(7, (seconds - 27.5) / 2));
      const time = 5 + Math.floor(step) + ease(step % 1, 0, .675);
      const weights = weightsAt(time);
      graph(weights, focus);
      stamp.textContent = Number.isInteger(time) ? time : time.toFixed(2);
      cells.forEach((el, i) => {
        const value = weights[i].toFixed(3);
        if (el.textContent !== value) el.textContent = value;
        el.style.setProperty('--level', (6 + 90 * weights[i]) + '%');
        el.classList.toggle('dns-invert', weights[i] > .64);
        if (i >= 3 && i < 6) factors[i - 3].textContent = value;
        else el.style.opacity = 1 - .49 * focus;
      });
      scene.querySelector('.dns-sum').style.opacity = focus;
    };
  }

  function updateStep(scene) {
    const ops = [...scene.querySelectorAll('.dns-op, .dns-result, .dns-advance, .dns-feedback')];
    const starts = [42.5, 45.2, 46.6, 48, 49.8, 51, 52, 53, 54.2, 55.5];
    return t => ops.forEach((el, i) => {
      const progress = ease(t, starts[i], starts[i] + .85);
      el.style.opacity = .14 + .86 * progress;
      el.style.setProperty('--reveal', progress);
    });
  }

  function dnsModel(root) {
    const scenes = [...root.querySelectorAll('[data-dns-scene]')];
    const orbit = window.dnsOrbit(scenes[0].querySelector('.dns-orbit'));
    const forecast = window.dnsOrbit(scenes[4].querySelector('.dns-orbit'));
    const frames = example(orbit);
    const curves = paths(scenes[1], frames, orbit);
    const overview = paths(scenes[4], frames, orbit);
    const graph = network(scenes[4], 'all');
    const renderers = [
      samples(scenes[0], orbit),
      t => curves(ramp(t, 11.4, 14.6), ease(t, 15, 16.9), ramp(t, 18, 23.8), ease(t, 17.7, 18)),
      interaction(scenes[2]),
      updateStep(scenes[3]),
      t => {
        const history = ramp(t, 58, 63.5);
        graph(overview(1, 1, history, 1), 0);
        forecast.render(history, ease(t, 64.5, 68.7));
        scenes[4].querySelector('.dns-head').style.opacity = .18 + .82 * ease(t, 62.7, 64.4);
      }
    ];
    return (t, stage, starts) => {
      const blend = stage === 0 ? 1 : ease(t, starts[stage], starts[stage] + .65);
      scenes.forEach((el, i) => {
        const alpha = i === stage ? blend : i === stage - 1 ? 1 - blend : 0;
        el.setAttribute('aria-hidden', String(i !== stage));
        el.style.opacity = alpha;
        el.style.visibility = alpha > 0 ? 'visible' : 'hidden';
        if (alpha > 0) {
          el.style.transform = 'translateY(' + (i === stage ? 8 * (1 - blend) : -8 * blend) + 'px)';
          renderers[i](t);
        }
      });
    };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { example, spline, weightsAt };
  else window.dnsModel = dnsModel;
}());
