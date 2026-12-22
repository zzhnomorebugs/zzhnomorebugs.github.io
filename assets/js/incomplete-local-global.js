(function () {
  "use strict";

  const size = 64, width = 32, stride = 16;
  const point = (x, y) => y * size + x;
  const target = point(24, 24);
  const windows = Array.from({ length: 9 }, (_, n) => ({
    id: n + 1, x: n % 3 * stride, y: Math.floor(n / 3) * stride
  }));
  function covers(w, i) {
    const x = i % size - w.x, y = Math.floor(i / size) - w.y;
    return x >= 0 && y >= 0 && x < width && y < width;
  }
  const near = windows.filter(w => covers(w, target));
  const inUnion = i => near.some(w => covers(w, i));
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const round = x => Math.round(100 * x) / 100;

  // A single-channel numerical illustration, not outputs of the NANO networks.
  // The same fixed measurements and noise feed both runs. There is no hidden
  // ground truth array that the predictors or discrepancy maps can read.
  function observations() {
    const islands = [
      [8, 10, 8, 5], [16, 7, 6, 4], [26, 13, 4, 6], [38, 9, 6, 4],
      [7, 26, 4, 8], [15, 29, 6, 3], [35, 22, 5, 6], [41, 27, 3, 4],
      [12, 43, 7, 5], [23, 39, 5, 6], [29, 43, 5, 3], [43, 39, 3, 5],
      [11, 56, 4, 3], [35, 56, 9, 5], [54, 12, 5, 8], [57, 29, 6, 8],
      [54, 40, 5, 6], [52, 56, 6, 5]
    ];
    return Array.from({ length: size * size }, (_, i) => {
      const x = i % size, y = Math.floor(i / size);
      const seen = islands.some(([u, v, a, b]) =>
        ((x - u) / a) ** 2 + ((y - v) / b) ** 2 < 1 + 0.22 * Math.sin(3 * x + y));
      if (!seen) return null;
      const value = round(0.12 + 0.52 * x / size + 0.22 * y / size + 0.12 * Math.sin(y / 5) + (x >= 48 ? 0.18 : 0));
      return { value, noisy: value + 0.012 * Math.cos(i * 31) };
    });
  }

  function neighbors(i) {
    const x = i % size;
    return [x ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size]
      .filter(j => j >= 0 && j < size * size);
  }

  // Within a patch, each coordinate difference is in [1-width, width-1].
  // Tabulate the same double-precision weights once, indexed by displacement.
  const span = 2 * width - 1;
  const center = (width - 1) * (span + 1);
  const kernel = Float64Array.from({ length: span * span }, (_, i) => {
    const dx = i % span - (width - 1), dy = Math.floor(i / span) - (width - 1);
    return 1 / (36 + dx ** 2 + dy ** 2);
  });

  function reconstruct(context) {
    const votes = context.map(() => []);
    // A shared distance-weighted interpolator stands in for the frozen predictor.
    // Round each prediction before averaging so the on-screen arithmetic is exact.
    for (const w of windows) {
      const samples = [], offsets = [];
      context.forEach((m, i) => {
        if (m && covers(w, i)) {
          offsets.push(center - i % size - Math.floor(i / size) * span);
          samples.push(m.noisy);
        }
      });
      for (let y = w.y; y < w.y + width; y++) {
        for (let x = w.x; x < w.x + width; x++) {
          let total = 0, norm = 0;
          const base = x + y * span;
          for (let j = 0; j < samples.length; j++) {
            const weight = kernel[base + offsets[j]];
            total += samples[j] * weight;
            norm += weight;
          }
          votes[point(x, y)].push({ id: w.id, value: norm ? round(total / norm) : 0 });
        }
      }
    }
    const count = votes.map(a => a.length);
    const prior = votes.map(a => mean(a.map(p => p.value)));
    const discrepancy = context.map((m, i) => m ? Math.abs(m.noisy - prior[i]) : 0);
    const boundary = context.map((m, i) => {
      if (m) return 0;
      const adjacent = neighbors(i).filter(j => context[j]).map(j => context[j].noisy);
      return adjacent.length ? Math.abs(mean(adjacent) - prior[i]) : 0;
    });
    // Toy residual for transparent arithmetic. The actual corrector learns
    // from all six inputs shown in the graph, supervised only at queries.
    const globalMean = mean(context.filter(Boolean).map(m => m.noisy));
    const residual = prior.map(v => round((globalMean - v) / 2));
    const prediction = prior.map((v, i) => v + residual[i]);
    const output = context.map((m, i) => m ? m.value : prediction[i]);
    return { context, votes, count, prior, discrepancy, boundary, globalMean, residual, prediction, output };
  }

  function example() {
    const context = observations();
    const removed = context.map((m, i) => Boolean(m && !inUnion(i) && i % size >= 48));
    const full = reconstruct(context);
    const reduced = reconstruct(context.map((m, i) => removed[i] ? null : m));
    return { full, reduced, removed };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { size, width, stride, windows, target, covers, inUnion, neighbors, reconstruct, example };
    return;
  }
  const root = document.getElementById("incomplete-local-global-animation");
  if (!root || !window.projectAnimationPlayback) return;
  const find = (sel, parent = root) => parent.querySelector(sel);
  const all = (sel, parent = root) => Array.from(parent.querySelectorAll(sel));
  const scenes = all("[data-lg-scene]"), steps = all("[data-lg-step]");
  const { full, reduced, removed } = example();
  const estimates = full.votes[target];
  find("[data-lg-covering]").textContent = estimates.map(({id}) => id).join(" · ");
  const format = n => n.toFixed(2);
  const clamp = n => Math.max(0, Math.min(1, n));
  const mix = (a, b, t) => a + (b - a) * t;
  function make(parent, name, className, text) {
    const el = document.createElement(name);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  }
  function svg(parent, name, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, val);
    parent.append(el);
    return el;
  }

  // Rasterize the static grids once. Only the focus, paths and labels move.
  const rgb = hex => [hex >> 16, (hex >> 8) & 255, hex & 255, 255];
  const blank = rgb(0xe9eef0), measured = rgb(0x235359), erased = rgb(0xcb6129);
  const coverage = { 1: rgb(0xe4f2ee), 2: rgb(0xa2d5ca), 4: rgb(0x086e6e) };
  function shade(value, warm = false) {
    const start = warm ? [255, 241, 219] : [184, 230, 218];
    const end = warm ? [162, 55, 12] : [0, 73, 85];
    const channel = i => Math.round(mix(start[i], end[i], clamp(value)));
    return [channel(0), channel(1), channel(2), 255];
  }
  const colors = full.context.map(m => m ? shade(m.noisy + 0.08) : blank);
  const maps = {
    context: colors,
    mask: full.context.map(m => m ? measured : blank),
    prior: full.prior.map(v => shade(v)),
    count: full.count.map(n => coverage[n]),
    discrepancy: full.discrepancy.map(v => v ? shade(v * 6, true) : blank),
    boundary: full.boundary.map(v => v ? shade(v * 6, true) : blank),
    prediction: full.prediction.map(v => shade(v)),
    output: full.output.map(v => shade(v)),
    kept: reduced.context.map((m, i) => m ? colors[i] : blank),
    removed: removed.map(v => v ? erased : null)
  };
  function paint(canvas, palette, x = 0, y = 0, side = size) {
    canvas.width = canvas.height = side;
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(side, side);
    for (let r = 0; r < side; r++) {
      for (let c = 0; c < side; c++) {
        const rgba = palette[point(x + c, y + r)];
        if (rgba) image.data.set(rgba, (r * side + c) * 4);
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  all("[data-map]").forEach(c => paint(c, maps[c.dataset.map]));
  all("[data-number]").forEach(el => {
    const run = el.closest('[data-run="after"]') ? reduced : full;
    el.textContent = format(run[el.dataset.number][target]);
  });
  all("[data-mean]").forEach((el, i) => {
    el.textContent = [full, reduced][i].globalMean.toFixed(3);
  });
  function positionPin(el, x, y, side) {
    el.style.setProperty("--lg-x", 100 * (target % size - x + 0.5) / side + "%");
    el.style.setProperty("--lg-y", 100 * (Math.floor(target / size) - y + 0.5) / side + "%");
  }
  positionPin(root, 0, 0, size);
  function tile(parent, w) {
    const box = make(parent, "div", "lg-tile");
    paint(make(box, "canvas"), colors, w.x, w.y, width);
    make(box, "b", "", w.id);
    if (covers(w, target)) {
      positionPin(box, w.x, w.y, width);
      make(box, "span", "lg-pin");
    }
    return box;
  }
  const tiles = windows.map(w => tile(find("[data-lg-tiles]"), w));
  const outlines = windows.map(w => svg(find("[data-lg-outlines]"), "rect",
    { x: w.x, y: w.y, width, height: width }));
  const moving = find("[data-lg-window]");
  const crops = [], votes = [], terms = [];
  estimates.forEach(({ id, value }, i) => {
    const crop = make(find("[data-lg-crops]"), "div");
    tile(crop, windows[id - 1]);
    make(crop, "strong", "", format(value));
    crops.push(crop);
    const vote = make(find("[data-lg-votes]"), "div", "lg-vote");
    make(vote, "span", "", id);
    make(vote, "b", "", format(value));
    votes.push(vote);
    terms.push(make(find("[data-lg-sum]"), "span", "", (i ? " + " : "") + format(value)));
  });
  find("[data-lg-divisor]").textContent = full.count[target];
  for (let y = 0; y < size; y += stride) {
    for (let x = 0; x < size; x += stride) {
      const n = full.count[point(x, y)];
      make(find(".lg-counts"), "b", n === 4 ? "lg-four" : "", n);
    }
  }
  for (const box of all(".lg-union")) {
    box.style.width = 100 * (Math.max(...near.map(w => w.x)) + width) / size + "%";
    box.style.height = 100 * (Math.max(...near.map(w => w.y)) + width) / size + "%";
  }

  // Route connectors from the actual typeset boxes, including after reflow.
  const nodes = {};
  for (const el of all("[data-node]")) {
    el.style.gridArea = el.dataset.node;
    nodes[el.dataset.node] = el;
  }
  const edges = [];
  function arrow(container, start, color, route, trainingOnly = false) {
    const layer = find(".lg-edges", container) || svg(container, "svg", { class: "lg-edges", "aria-hidden": true });
    const line = trainingOnly ? svg(layer, "g", { "data-loss-link": "" }) : layer;
    const path = svg(line, "path", { "data-lg-arrow": "", pathLength: 1, fill: "none",
      stroke: color, "stroke-width": 1.7, "stroke-linejoin": "round", "stroke-dasharray": 1 });
    const head = svg(line, "path", { d: "M-6 -3.5L0 0L-6 3.5", stroke: color, "stroke-width": 1.7, fill: "none" });
    edges.push({ container, start, path, head, route, scene: container.closest("[data-lg-scene]") });
  }
  const teal = "var(--lg-teal)", rust = "var(--lg-rust)", violet = "var(--idcd-context-ink)";
  const training = find(".lg-training"), joining = find(".lg-join"), correction = find(".lg-correction");
  const narrow = () => matchMedia("(max-width: 760px)").matches;
  const across = (a, b) => [[a.r + 2, a.y], [b.l - 3, b.y]];
  const down = (a, b) => [[a.x, a.b + 2], [b.x, b.t - 3]];
  arrow(training, 0.6, teal, p => across(p.input, p.shared));
  arrow(training, 1.9, teal, p => across(p.shared, p.patch));
  arrow(training, 3.1, violet, p => narrow() ? down(p.patch, p.localLoss) : across(p.patch, p.localLoss), true);
  arrow(training, 3.1, violet, p => narrow() ? across(p.localQuery, p.localLoss) :
    [[p.localQuery.l - 2, p.localQuery.y], [p.localLoss.r + 3, p.localLoss.y]], true);
  votes.forEach((el, i) => arrow(joining, 0.5 + i * 1.18, teal, (p, box) => {
    const a = box(el), b = box(find(".lg-pin", joining));
    const angle = Math.atan2(b.y - a.y, b.x - a.r);
    return [[a.r + 4, a.y], [b.x - 10 * Math.cos(angle), b.y - 10 * Math.sin(angle)]];
  }));
  arrow(correction, 0.6, teal, (p, box) => {
    const a = box(find('[data-input="prior"]')), b = p.sum;
    if (narrow()) {
      const x = p.inputs.r + 13;
      return [[a.r, a.y], [x, a.y], [x, b.y], [b.r + 3, b.y]];
    }
    return [[a.x, a.t - 2], [a.x, 2], [b.x, 2], [b.x, b.t - 3]];
  });
  arrow(correction, 4.6, rust, p => narrow() ?
    [[p.corrector.x, p.inputs.b + 2], [p.corrector.x, p.corrector.t - 3]] :
    [[p.inputs.r + 2, p.corrector.y], [p.corrector.l - 3, p.corrector.y]]);
  arrow(correction, 5.8, rust, p => across(p.corrector, p.residual));
  arrow(correction, 7.1, rust, p => across(p.residual, p.sum));
  arrow(correction, 8.8, violet, p => {
    if (!narrow()) return down(p.sum, p.globalLoss);
    const y = (p.sum.b + p.restore.t) / 2;
    return [[p.sum.x - 14, p.sum.b + 2], [p.sum.x - 14, y], [p.globalLoss.x, y], [p.globalLoss.x, p.globalLoss.t - 3]];
  }, true);
  arrow(correction, 8.8, violet, p => across(p.globalQuery, p.globalLoss), true);
  arrow(correction, 13, teal, p => narrow() ? down(p.sum, p.restore) : across(p.sum, p.restore));

  function layout() {
    for (const container of [training, joining, correction]) {
      const origin = container.getBoundingClientRect();
      function box(el) {
        const r = el.getBoundingClientRect();
        const l = r.left - origin.left, t = r.top - origin.top;
        return { l, t, r: l + r.width, b: t + r.height, x: l + r.width / 2, y: t + r.height / 2 };
      }
      const p = {};
      for (const el of all("[data-node]", container)) p[el.dataset.node] = box(el);
      for (const edge of edges.filter(e => e.container === container)) {
        const points = edge.route(p, box);
        edge.path.setAttribute("d", "M" + points.join("L"));
        const [x, y] = points[points.length - 1], [u, v] = points[points.length - 2];
        edge.head.setAttribute("transform", "translate(" + x + "," + y + ") rotate(" +
          Math.atan2(y - v, x - u) * 180 / Math.PI + ")");
      }
    }
  }

  // All marks are functions of the same clock, including when seeking backwards.
  const starts = [0, 11, 24, 37, 54];
  const stops = [8.5, 10, 10, 14.5, 10];
  const cues = [[7.3], [5.5, 7], [4.7, 8.2], [2.4, 8.4, 11.7], [3.8, 7.2]];
  const duration = 68;
  const seek = find("[data-lg-seek]"), toggle = find("[data-lg-toggle]");
  const replay = find("[data-lg-replay]"), clock = find("time");
  const stamp = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  const ease = n => (1 - Math.cos(Math.PI * clamp(n))) / 2;
  const fade = (el, amount) => { el.style.opacity = amount; };
  const selected = (el, show) => el.setAttribute("aria-hidden", String(!show));
  const lit = (el, t, at, floor = 0.16, opacity = 1) => fade(el, opacity * mix(floor, 1, ease((t - at) / 0.65)));
  // The loss scores held-out measurements during training, never the unobserved
  // target in the example. Derive both paths from time so reverse seeks agree.
  function modelPhase(graph, freezeAt, queryAt, lossAt) {
    const states = all(".lg-state > span", graph);
    const query = find('[data-node$="Query"]', graph);
    const loss = find('[data-node$="Loss"]', graph);
    const links = all("[data-loss-link]", graph);
    const inference = find(".lg-inference", graph);
    return t => {
      const frozen = t >= freezeAt;
      const opacity = ease((freezeAt - t) / 0.5);
      states.forEach((el, i) => selected(el, i === Number(frozen)));
      selected(query, !frozen);
      selected(loss, !frozen);
      lit(query, t, queryAt, 0.16, opacity);
      lit(loss, t, lossAt, 0.16, opacity);
      for (const el of links) fade(el, opacity);
      selected(inference, frozen);
      fade(inference, ease((t - freezeAt) / 0.5));
    };
  }
  const localPhase = modelPhase(training, cues[1][0], 2.6, 3.7);
  const globalPhase = modelPhase(correction, cues[3][2], 8.15, 9.35);
  const inputs = all("[data-input]");
  const counts = find(".lg-count"), priorField = find("canvas", joining);
  const formula = all(".lg-expression > span"), average = find(".lg-values > span");
  const equation = all(".lg-equation > span"), results = all(".lg-result");
  const hits = find("[data-lg-hits]"), deletion = find('[data-run="after"] [data-map="removed"]');
  const sumLine = find(".lg-fraction"), divisor = find("[data-lg-divisor]");
  const captions = all("[data-lg-cue]");
  let time = 0, stage = -1, cue = "", restart = false, lastTick, raf;

  // Serpentine scan: even a change of row advances by exactly one stride.
  const sequence = [0, 1, 2, 5, 4, 3, 6, 7, 8];
  const writeback = find('[data-map="output"]');
  const means = all(".lg-mean");
  function scan(t) {
    const progress = clamp((t - 0.45) / 6.8) * 8;
    const index = Math.floor(progress), f = ease((progress - index - 0.23) / 0.77);
    const a = windows[sequence[index]], b = windows[sequence[Math.min(index + 1, 8)]];
    moving.setAttribute("x", mix(a.x, b.x, f));
    moving.setAttribute("y", mix(a.y, b.y, f));
    fade(moving, 1 - ease((t - 7.4) / 0.8));
    tiles.forEach((tile, i) => {
      const hit = covers(windows[i], target), order = sequence.indexOf(i);
      const dim = !hit && t > 7.3 ? 1 - 0.63 * ease(t - 7.3) : 1;
      fade(tile, dim * (i ? mix(0.08, 1, ease((progress - order + 0.42) / 0.42)) : 1));
      tile.classList.toggle("is-active", t > 7.3 ? hit : index === order);
      fade(outlines[i], (order <= index ? 1 : 0) * (hit ? 1 : 1 - ease(t - 7.3)));
    });
    const ids = estimates.filter(v => sequence.indexOf(v.id - 1) <= index).map(v => v.id).join(" · ");
    if (hits.textContent !== ids) hits.textContent = ids;
  }
  function predict(t) {
    lit(nodes.shared, t, 1.15);
    lit(nodes.patch, t, 2.5);
    localPhase(t);
    crops.forEach((el, i) => lit(el, t, 6.2 + i * 0.98, 0));
  }
  function averageAtPoint(t) {
    votes.forEach((el, i) => {
      lit(el, t, 0.9 * i, 0.32);
      lit(terms[i], t, 0.95 + i * 1.18, 0);
    });
    lit(sumLine, t, 0.6, 0);
    lit(divisor, t, 5.25, 0);
    lit(formula[0], t, 0.4);
    lit(formula[1], t, 5.25, 0.28);
    lit(formula[2], t, 1.75, 0);
    lit(average, t, 6.4, 0);
    priorField.style.clipPath = "circle(" + (5 + 95 * ease((t - 7.1) / 1.9)) + "% at var(--lg-x) var(--lg-y))";
    lit(counts, t, 8.45, 0);
  }
  function correct(t) {
    inputs.forEach((el, i) => lit(el, t, [0.8, 1.3, 0, 1.9, 2.6, 3.4][i]));
    lit(nodes.corrector, t, 5.1);
    lit(nodes.residual, t, 6.45);
    lit(nodes.sum, t, 7.65);
    globalPhase(t);
    lit(nodes.restore, t, 13.35);
    lit(writeback, t, 13.8, 0);
    equation.slice(1).forEach((el, i) => lit(el, t, [0.3, 6.6, 7.8][i], 0));
  }
  function compare(t) {
    means.forEach(el => lit(el, t, 3.25, 0));
    fade(deletion, 1 - ease((t - 1.5) / 1.8));
    results.forEach(result => Array.from(result.children).forEach((el, i) =>
      lit(el, t, [3.65, 6.1, 7.55][i], 0)));
  }
  const paintScene = [scan, predict, averageAtPoint, correct, compare];

  function draw(value, scrubbing = false) {
    time = Math.min(duration, value);
    const index = starts.filter(s => time >= s).length - 1;
    if (index !== stage) {
      stage = index;
      root.dataset.stage = stage;
      scenes.forEach((el, i) => selected(el, stage === i));
      steps.forEach((el, i) => {
        if (stage === i) el.setAttribute("aria-current", "step");
        else el.removeAttribute("aria-current");
      });
    }
    const t = time - starts[stage], remaining = (starts[stage + 1] || Infinity) - time;
    const active = stage + "-" + cues[stage].filter(s => t >= s).length;
    if (cue !== active) {
      cue = active;
      captions.forEach(el => selected(el, el.dataset.lgCue === cue));
    }
    fade(scenes[stage], scrubbing ? 1 : ease(Math.min(stage ? t : 1, remaining) / 0.4));
    paintScene[stage](t);
    edges.forEach(e => {
      if (e.scene !== scenes[stage]) return;
      const progress = ease((t - e.start) / 0.85);
      e.path.setAttribute("stroke-dashoffset", 1 - progress);
      e.head.setAttribute("opacity", clamp(6 * progress - 5));
    });
    root.dataset.time = time.toFixed(3);
    seek.value = time.toFixed(1);
    const label = stamp(time) + " / " + stamp(duration);
    if (clock.textContent !== label) clock.textContent = label;
  }

  function tick(now) {
    if (!playback.playing) return;
    draw(time + (lastTick == null ? 0 : Math.min(0.1, (now - lastTick) / 1000)));
    lastTick = now;
    if (time >= duration) playback.pause();
    else raf = requestAnimationFrame(tick);
  }
  function sync(playing) {
    cancelAnimationFrame(raf);
    lastTick = null;
    toggle.textContent = playing ? toggle.dataset.pause : toggle.dataset.play;
    toggle.disabled = time >= duration;
    if (playing) raf = requestAnimationFrame(tick);
  }
  function pauseAt(value, retrace) {
    playback.pause();
    restart = retrace;
    draw(value, true);
    sync(false);
  }
  seek.max = duration;
  draw(0);
  find(".lg-interactive").hidden = false;
  find(".lg-fallback").hidden = true;
  layout();
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(layout);
    [training, joining, correction].forEach(el => observer.observe(el));
  }
  window.addEventListener("resize", layout);
  const playback = window.projectAnimationPlayback(find(".lg-board"), sync);
  steps.forEach((el, i) => el.addEventListener("click", () => pauseAt(starts[i] + stops[i], true)));
  seek.addEventListener("input", () => pauseAt(Number(seek.value), false));
  toggle.addEventListener("click", () => {
    if (playback.playing) playback.pause();
    else {
      if (restart) draw(starts[stage]);
      restart = false;
      playback.play();
    }
  });
  replay.addEventListener("click", () => {
    restart = false;
    draw(0);
    playback.play();
  });
}());
