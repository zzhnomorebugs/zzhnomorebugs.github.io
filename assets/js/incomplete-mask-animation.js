(function () {
  "use strict";
  const root = document.querySelector("[data-mask-flow]");
  if (!root || !window.d3 || !window.gsap || !window.ScrollTrigger || !window.incompleteMaskExample) return;
  const find = selector => root.querySelector(selector);
  const all = selector => Array.from(root.querySelectorAll(selector));
  const labels = JSON.parse(find("[data-mask-labels]").textContent);
  const format = (label, values) => labels[label].replace(/\{(\w+)\}/g, (_, key) => values[key]);
  const clamp = x => Math.max(0, Math.min(x, 1));
  const mix = (a, b, t) => a + (b - a) * t;
  const sample = window.incompleteMaskExample();
  const { cols, rows, observed, anchors, initial, steps, unguided } = sample;
  const total = steps.length, cells = Array.from(observed.keys());
  const count = observed.filter(Boolean).length;
  const focus = 12 * cols + 8; // Lower of two adjacent anchors, in column 9.
  const first = steps[0];
  const stage = find("[data-mask-interactive]"), maps = find(".mask-flow__maps");
  const diagram = find("[data-mask-diagram]"), network = find(".mf-network");
  const buttons = all("[data-mask-scene]"), captions = all(".mask-flow__caption p");
  const play = find(".mask-flow__play"), progress = find("[data-mask-progress]");
  const prev = find("[data-mask-prev]"), next = find("[data-mask-next]");
  const mode = find("[data-mask-mode]"), cue = find("[data-mask-cue]");

  // Trace dependencies in the same order as the numerical update. The extra
  // latent-to-base edge matters: the predictor alone does not give the score.
  const nodeTimes = { latent: 0, model: 0.45, prediction: 0.9, base: 1.9,
    target: 2.15, loss: 2.9, gradient: 3.45, next: 3.95 };
  const nodes = {};
  for (const key of Object.keys(nodeTimes)) {
    nodes[key] = find('[data-flow-node="' + key + '"]');
    nodes[key].style.gridArea = key;
  }
  const edgeLayer = d3.select(find(".mf-edges"));
  function edge(name, start, end, guide = false) {
    const group = edgeLayer.append("g").attr("class", guide ? "mf-guidance" : null);
    const path = group.append("path").attr("data-flow-edge", name).attr("fill", "none")
      .attr("stroke", "currentColor").attr("stroke-width", 1.8).attr("pathLength", 1)
      .attr("stroke-dasharray", "1 1");
    const tip = group.append("path").attr("d", "M-7,-4 L0,0 L-7,4").attr("fill", "none")
      .attr("stroke-width", 1.8).attr("stroke", "currentColor").attr("stroke-linejoin", "round");
    return {
      route(points) {
        const [x, y] = points[points.length - 1], [px, py] = points[points.length - 2];
        const angle = Math.atan2(y - py, x - px) * 180 / Math.PI;
        path.attr("d", "M" + points.join(" L"));
        tip.attr("transform", "translate(" + x + "," + y + ") rotate(" + angle + ")");
      },
      trace(t) {
        const amount = clamp((t - start) / (end - start));
        path.attr("stroke-dashoffset", 1 - amount);
        tip.attr("opacity", clamp((amount - 0.72) / 0.28));
      }
    };
  }
  const edges = {
    input: edge("input", 0, 0.45), predict: edge("predict", 0.45, 0.9),
    latent: edge("latent", 1, 1.9), estimate: edge("estimate", 1.3, 1.9),
    anchors: edge("anchors", 2.15, 2.9, true), compare: edge("compare", 2.15, 2.9, true),
    grad: edge("grad", 3, 3.45, true), correction: edge("correction", 3.45, 3.95, true),
    base: edge("base", 3.45, 3.95), loop: edge("loop", 4, 5)
  };
  function routeDiagram() {
    const w = network.offsetWidth, h = network.offsetHeight;
    if (!w || !h) return;
    const boxes = {};
    for (const [key, el] of Object.entries(nodes)) {
      const x = el.offsetLeft, y = el.offsetTop;
      const right = x + el.offsetWidth, bottom = y + el.offsetHeight;
      const cx = (x + right) / 2, cy = (y + bottom) / 2;
      boxes[key] = { left: [x - 2, cy], right: [right + 2, cy], top: [cx, y - 2], bottom: [cx, bottom + 2] };
    }
    const {latent: z, model: f, prediction: p, target: a, base: b, next: n, loss: l, gradient: g} = boxes;
    const vertical = p.top[1] > f.bottom[1];
    const top = z.top[1] / 2, bottom = h - 12;
    edges.input.route([z.right, f.left]);
    if (vertical) {
      edges.predict.route([f.bottom, p.top]);
      edges.latent.route([z.top, [z.top[0], top], [w - 4, top], [w - 4, b.right[1]], b.right]);
      edges.estimate.route([p.bottom, b.top]);
      edges.anchors.route([a.bottom, l.top]);
      const middle = (p.left[0] + l.right[0]) / 2;
      edges.compare.route([p.left, [middle, p.left[1]], [middle, l.right[1]], l.right]);
      edges.grad.route([l.bottom, g.top]);
      edges.base.route([b.bottom, n.top]);
      edges.correction.route([g.right, n.left]);
      edges.loop.route([n.bottom, [n.bottom[0], bottom], [4, bottom], [4, z.left[1]], z.left]);
    } else {
      edges.predict.route([f.right, p.left]);
      edges.latent.route([z.top, [z.top[0], top], [b.top[0], top], b.top]);
      edges.estimate.route([p.right, b.left]);
      edges.anchors.route([a.right, l.left]);
      edges.compare.route([p.bottom, l.top]);
      edges.grad.route([l.right, g.left]);
      edges.base.route([b.right, n.left]);
      const joinX = n.bottom[0] - 0.22 * nodes.next.offsetWidth;
      edges.correction.route([g.right, [joinX, g.right[1]], [joinX, n.bottom[1]]]);
      edges.loop.route([n.bottom, [n.bottom[0], bottom], [z.bottom[0], bottom], z.bottom]);
    }
  }
  const terms = ["base", "gradient", "next"].map(key => ({
    at: nodeTimes[key],
    term: find('[data-term="' + key + '"]'),
    number: find('[data-value="' + key + '"]')
  }));
  const number = x => x.toFixed(2).replace("-", "−");
  terms[0].number.textContent = number(first.baseLogit[focus]);
  const correction = first.gradient[focus];
  terms[1].number.textContent = (correction < 0 ? "− " : "+ ") + number(Math.abs(correction));
  terms[2].number.textContent = "= " + number(first.guidedLogit[focus]);
  function drawDiagram(t) {
    for (const [key, el] of Object.entries(nodes)) {
      el.style.opacity = 0.32 + 0.68 * clamp(1 + (t - nodeTimes[key]) * 4);
    }
    for (const arrow of Object.values(edges)) arrow.trace(t);
    find(".mf-loop").style.opacity = clamp((t - 4.25) * 3);
    for (const {at, term, number} of terms) {
      term.style.opacity = 0.3 + 0.7 * clamp(1 + (t - at) * 4);
      number.style.opacity = clamp(1 + (t - at) * 4);
    }
  }

  // Keep the measurement boundary fixed, including holes inside the footprint.
  const lines = [];
  observed.forEach((v, i) => {
    if (!v) return;
    const x = i % cols, y = Math.floor(i / cols);
    if (!y || !observed[i - cols]) lines.push("M" + x + " " + y + "h1");
    if (y === rows - 1 || !observed[i + cols]) lines.push("M" + x + " " + (y + 1) + "h1");
    if (!x || !observed[i - 1]) lines.push("M" + x + " " + y + "v1");
    if (x === cols - 1 || !observed[i + 1]) lines.push("M" + (x + 1) + " " + y + "v1");
  });
  function color(a, b, t) {
    if (t <= 0 || a === b) return a;
    if (t >= 1) return b;
    return "color-mix(in srgb, " + a + ", " + b + " " + (t * 100).toFixed(1) + "%)";
  }
  const empty = "var(--mf-neutral)", measured = "var(--mf-measured)", generated = "var(--mf-sample)";
  const ramp = Array.from({length: 256}, (_, i) => color(empty, generated, i / 255));
  const baseMap = observed.map(v => v ? measured : empty);
  const results = [unguided, sample].map(({generated: result}) => {
    const n = result.filter(Boolean).length, inside = result.filter((v, i) => v && observed[i]).length;
    return {result, stats: { n, inside, outside: n - inside, percent: Math.round(100 * inside / n), query: count - inside }};
  });
  const views = ["field", "overlay"].map(side => {
    const svg = d3.select(find("[data-mask-" + side + "]"))
      .attr("viewBox", "-0.25 -0.25 " + (cols + 0.5) + " " + (rows + 0.5));
    const hatch = svg.append("defs").append("pattern").attr("id", "mask-hatch-" + side)
      .attr("patternUnits", "userSpaceOnUse").attr("width", 0.5).attr("height", 0.5);
    const stripes = hatch.append("path").attr("d", "M-0.25 0.25l0.5 -0.5M0 0.5l0.5 -0.5M0.25 0.75l0.5 -0.5")
      .attr("stroke", generated).attr("stroke-width", 0.16);
    const tiles = svg.append("g").selectAll("rect").data(cells).join("rect")
      .attr("x", i => i % cols + 0.025).attr("y", i => Math.floor(i / cols) + 0.025)
      .attr("width", 0.95).attr("height", 0.95);
    const border = svg.append("path").attr("d", lines.join("")).attr("fill", "none")
      .attr("stroke", "var(--retro-ink)").attr("stroke-width", 0.1);
    const pins = svg.append("g").selectAll("circle").data(cells.filter(i => anchors[i])).join("circle")
      .attr("cx", i => i % cols + 0.5).attr("cy", i => Math.floor(i / cols) + 0.5)
      .attr("fill", "var(--mf-anchor)").attr("stroke", "var(--retro-paper)").attr("stroke-width", 0.09);
    const box = svg.append("g");
    for (const width of [0.4, 0.19]) {
      box.append("rect").attr("x", focus % cols - 0.09).attr("y", Math.floor(focus / cols) - 1.09)
        .attr("width", 1.18).attr("height", 2.18).attr("fill", "none")
        .attr("stroke", width > 0.2 ? "var(--retro-paper)" : "var(--retro-ink)").attr("stroke-width", width);
    }
    return { tiles, tileNodes: tiles.nodes(), fills: [], split: false,
      stripes, border, pins, box, hatch: "url(#mask-hatch-" + side + ")",
      title: find('[data-side-title="' + side + '"]'), svgTitle: svg.select("title"),
      step: find('[data-side-step="' + side + '"]'), readout: find("#mask-" + side + "-stats") };
  });

  // An overview, one slow reverse update, then the two complete trajectories.
  // Colour only the latent probabilities during sampling. Decode at the end.
  const frames = [], jumps = [];
  function frame(scene, mode, duration, hold, options = {}) {
    frames.push({ scene, mode, duration, hold, graph: 0, dots: [0, 0], boundary: [1, 1],
      focus: 0, decoded: [0, 0], split: 0, round: 0, values: [null, null], ...options });
  }
  frame(0, "noise", 0, 1.55, {values: [null, initial], cue: "noise", boundary: [1, 0]});
  unguided.steps.forEach((step, i) => {
    frame(0, "predict", 0.55, 0.1, {values: [null, step.guided], round: i + 1, boundary: [1, 0], cue: "noise"});
  });
  frame(0, "predict", 1, 3.1, {decoded: [0, 1], jump: true});
  frame(1, "anchor", 1.2, 1, {dots: [1, 0], boundary: [1, 0], blank: true});
  frame(1, "anchor", 1.4, 3, {dots: [1, 1], focus: 1, boundary: [1, 0], blank: true, jump: true});
  const flow = (mode, graph, duration, hold) => frame(2, mode, duration, hold,
    {graph, cue: graph === 4 ? null : mode, jump: graph === 5});
  flow("network", 0, 0.6, 0.2);
  flow("network", 1, 1.6, 2.3);
  flow("base", 2, 1.4, 2);
  flow("loss", 3, 1.5, 2.5);
  flow("gradient", 4, 1.8, 3.4);
  flow("loop", 5, 1.6, 1.4);
  frame(3, "guided", 1, 2, {values: [initial, initial], focus: 1, cue: "start"});
  steps.forEach((step, i) => {
    frame(3, "guided", 1, i === 0 ? 1.7 : 0.5, {round: i + 1, focus: 1,
      values: [unguided.steps[i].guided, step.guided], jump: i === 0});
  });
  frame(3, "decode", 1.1, 3.5, {decoded: [1, 1], focus: 1, cue: "decode"});
  frame(4, "binary", 1.4, 4, {decoded: [1, 1], focus: 1, split: 1, jump: true});

  const keys = all("[data-key]");
  const outcome = find(".mask-flow__outcome");
  const fieldCount = format("count", {n: count}), anchorCount = format("points", {n: anchors.filter(Boolean).length});
  function describe(f) {
    const comparison = f.scene >= 3;
    const live = f.values[1] !== null;
    const legend = f.scene === 1 ? ["observed", "anchor", "focus"] :
      f.split ? ["context", "query", "focus"] :
      live ? ["observed", "state"] : ["observed", "sample", "outside"];
    if (comparison && !f.split) legend.push("focus");
    keys.forEach(key => { key.hidden = !legend.includes(key.dataset.key); });
    mode.textContent = labels[f.mode];
    cue.textContent = f.cue === "loss" ? format("cue_loss", {p: number(first.prediction[focus])}) :
      f.cue ? labels["cue_" + f.cue] : "";
    captions.forEach((p, i) => p.setAttribute("aria-hidden", String(i !== f.scene)));
    captions[f.scene].style.visibility = f.cue ? "hidden" : "";
    buttons.forEach((btn, i) => {
      if (i === f.scene) btn.setAttribute("aria-current", "step");
      else btn.removeAttribute("aria-current");
    });
    prev.disabled = f.scene === 0;
    next.disabled = f.scene === buttons.length - 1;
    diagram.setAttribute("aria-hidden", String(f.scene !== 2));
    maps.setAttribute("aria-hidden", String(f.scene === 2));
    if (f.scene === 2) return;
    views.forEach((v, k) => {
      const {stats, result} = results[comparison ? k : 0];
      const title = comparison ? (k ? labels.treatment : labels.control) :
        !k ? labels.original : f.scene === 1 ? labels.chosen : labels.prior;
      v.title.textContent = title;
      v.svgTitle.text(title);
      v.step.textContent = f.values[k] ? format("reverse", {step: f.round, total}) :
        f.split ? fieldCount : "";
      v.readout.textContent = f.split ? format("split", stats) :
        f.decoded[k] ? format(comparison ? "match" : "result", stats) :
        f.values[k] ? "" : k ? anchorCount : fieldCount;
      if (v.split !== Boolean(f.split)) {
        v.split = Boolean(f.split);
        v.tiles.attr("data-role", i => v.split && observed[i] ? (result[i] ? "context" : "query") : null);
      }
    });
  }
  function fill(f, k, i) {
    if (f.values[k]) return ramp[Math.round(f.values[k][i] * 255)];
    if (f.blank && k) return empty;
    if (!f.decoded[k]) return baseMap[i];
    const selected = results[f.scene >= 3 ? k : 0].result[i];
    if (f.split) return !observed[i] ? empty : selected ? "var(--idcd-context-fill)" : "var(--idcd-query-fill)";
    return selected && observed[i] ? generated : baseMap[i];
  }
  function drawMap(v, k, a, b, t) {
    const hatch = mix(a.decoded[k] - a.split, b.decoded[k] - b.split, t);
    v.stripes.attr("stroke-opacity", hatch);
    const left = a.values[k], right = b.values[k];
    const selected = results[b.scene >= 3 ? k : 0].result;
    const value = i => mix(left[i], right[i], t);
    // Diff the rendered colours, not the probabilities. Nearby values often
    // share a ramp entry, especially when only one of the maps is changing.
    for (let i = 0; i < v.tileNodes.length; i++) {
      const next = left && right ? ramp[Math.round(value(i) * 255)] :
        hatch > 0 && !observed[i] && selected[i] ? v.hatch : color(fill(a, k, i), fill(b, k, i), t);
      if (next === v.fills[i]) continue;
      v.fills[i] = next;
      v.tileNodes[i].setAttribute("fill", next);
    }
    v.border.attr("opacity", mix(a.boundary[k] - a.split, b.boundary[k] - b.split, t));
    v.box.attr("opacity", mix(a.focus, b.focus, t));
    const dots = mix(a.dots[k], b.dots[k], t);
    if (dots !== v.dots) {
      v.dots = dots;
      v.pins.attr("r", i => 0.34 * clamp(2 * dots - ((i * 137) % cells.length) / cells.length));
    }
    if (b.scene === 3 && right && !b.decoded[k]) {
      const read = i => (left ? value(i) : right[i]).toFixed(3);
      v.readout.textContent = labels.top + " " + read(focus - cols) + "　·　" + labels.bottom + " " + read(focus);
    }
  }

  const state = {position: 0};
  const clock = find(".project-animation-controls__time");
  const stamp = time => Math.floor(time / 60) + ":" + String(Math.floor(time % 60)).padStart(2, "0");
  let lastPosition = -1, current = null, lastSecond = -1;
  function draw() {
    const time = timeline.time();
    progress.value = time.toFixed(1);
    if (lastSecond !== Math.floor(time)) {
      lastSecond = Math.floor(time);
      clock.textContent = stamp(time) + " / " + stamp(timeline.duration());
    }
    if (lastPosition === state.position) return;
    lastPosition = state.position;
    const index = Math.floor(state.position);
    const a = frames[index], t = state.position - index;
    const b = t === 0 ? a : frames[index + 1];
    if (b !== current) { current = b; describe(b); }
    // Fade each view out before bringing in the other. Keep the map still
    // during the switch so the arrows never overlap moving cells.
    const graph = mix(Number(a.scene === 2), Number(b.scene === 2), t);
    diagram.style.opacity = clamp(2 * graph - 1);
    maps.style.opacity = clamp(1 - 2 * graph);
    outcome.style.opacity = mix(a.split, b.split, t);
    if (graph > 0.5) drawDiagram(mix(a.graph, b.scene === 2 ? b.graph : a.graph, t));
    if (graph < 0.5) views.forEach((v, k) => drawMap(v, k, a.scene === 2 ? b : a, b.scene === 2 ? a : b, t));
  }

  let ended = false, userPaused = false, inView = false, replayStep = false;
  const timeline = gsap.timeline({
    paused: true, onUpdate: draw,
    onComplete: () => { ended = true; syncPlayback(); }
  });
  frames.forEach((f, i) => {
    if (f.duration) timeline.to(state, {position: i, duration: f.duration, ease: "sine.inOut"});
    if (f.scene === 2 && f.graph === 0) timeline.addLabel("flow-input");
    if (f.jump) jumps[f.scene] = timeline.duration();
    timeline.to(state, {position: i, duration: f.hold, ease: "none"});
  });
  progress.max = timeline.duration();
  function syncPlayback() {
    const playing = Boolean(inView) && !document.hidden && !userPaused && !ended;
    timeline.paused(!playing);
    play.dataset.playing = String(playing);
    play.textContent = ended ? labels.replay : playing ? labels.pause : labels.play;
  }
  function seek(time, restart = false) {
    replayStep = restart;
    ended = time >= timeline.duration();
    userPaused = true;
    timeline.pause(time, true);
    draw();
    syncPlayback();
  }
  function jump(i) {
    // A direct jump presents the completed update. Resume traces it from the input.
    if (i >= 0 && i < buttons.length) seek(jumps[i], i === 2);
  }
  buttons.forEach((btn, i) => btn.addEventListener("click", () => jump(i)));
  prev.addEventListener("click", () => jump(current.scene - 1));
  next.addEventListener("click", () => jump(current.scene + 1));
  progress.addEventListener("input", () => seek(Number(progress.value)));
  play.addEventListener("click", () => {
    if (ended || replayStep) {
      seek(ended ? 0 : timeline.labels["flow-input"]);
      userPaused = false;
    } else {
      userPaused = !timeline.paused();
    }
    syncPlayback();
  });
  draw();
  stage.hidden = false;
  find(".mask-flow__fallback").hidden = true;
  routeDiagram();

  gsap.registerPlugin(ScrollTrigger);
  const viewport = ScrollTrigger.create({
    trigger: find("[data-mask-field]"), endTrigger: find("[data-mask-overlay]"),
    start: "top bottom", end: "bottom top",
    onToggle: self => { inView = self.isActive; syncPlayback(); },
    onRefresh: self => { inView = self.isActive; syncPlayback(); }
  });
  document.addEventListener("visibilitychange", syncPlayback);
  if (window.ResizeObserver) {
    let refreshFrame;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(refreshFrame);
      refreshFrame = requestAnimationFrame(() => { routeDiagram(); viewport.refresh(); });
    });
    observer.observe(root.closest("article") || root.parentElement);
    observer.observe(network);
  }
}());
