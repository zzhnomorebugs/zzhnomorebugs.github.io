(function () {
  "use strict";

  const observed = { A: [1, 2, 3, 4, 6, 7, 8], B: [0, 1, 4, 5, 6, 7, 8] };
  const retained = [1, 4, 6, 8];
  const tile = 40;
  const xy = i => [i % 3 * tile, Math.floor(i / 3) * tile];
  let instance = 0;

  function fade(t, start, end) {
    const p = Math.min(1, Math.max(0, (t - start) / (end - start)));
    return p * p * (3 - 2 * p);
  }

  function rect(parent, x, y, size, fill) {
    return parent.append("rect").attr("x", x).attr("y", y).attr("width", size)
      .attr("height", size).attr("fill", fill);
  }

  window.createIncompleteStrategyFramework = function (root) {
    const frame = window.d3.select(root.querySelector("[data-idcd-framework]"));
    const board = frame.select("[data-fw-grid]");
    const defs = board.append("defs");
    const id = "idcd-field-" + (++instance) + "-";
    const hatch = defs.append("pattern").attr("id", id + "gap")
      .attr("width", 4).attr("height", 4).attr("patternUnits", "userSpaceOnUse");
    rect(hatch, 0, 0, 4, "var(--idcd-empty)");
    hatch.append("path").attr("d", "M-1 1L1 -1 M0 4L4 0 M3 5L5 3")
      .attr("stroke", "var(--idcd-hatch)").attr("stroke-width", .5);
    const field = defs.append("svg").attr("id", id + "texture").attr("viewBox", "1856 851 397 397")
      .attr("width", 120).attr("height", 120).attr("overflow", "hidden");
    field.append("image").attr("href", root.dataset.fieldArt).attr("width", 2400).attr("height", 1548);

    // Fade the observation underneath the fixed context outline. Only the mask
    // is shared between A and B, not the values at those four locations.
    function sample(key) {
      const layer = board.append("g").attr("data-fw-field", key);
      rect(layer, 0, 0, 120, "url(#" + id + "gap)");
      const clip = defs.append("clipPath").attr("id", id + key);
      observed[key].forEach(i => rect(clip, ...xy(i), tile, "#fff").attr("data-measured", i));
      const texture = layer.append("g").attr("clip-path", "url(#" + id + key + ")")
        .append("use").attr("href", "#" + id + "texture");
      if (key === "B") texture.attr("transform", "translate(120 120) rotate(180)");
      return layer;
    }
    sample("A");
    const alternate = sample("B");
    board.append("path").attr("d", "M40 0v120 M80 0v120 M0 40h120 M0 80h120 M.3 .3h119.4v119.4H.3z")
      .attr("fill", "none").attr("stroke", "var(--idcd-grid)").attr("stroke-width", .6);

    function highlight(i, role) {
      const [x, y] = xy(i);
      const g = board.append("g").attr("transform", "translate(" + x + " " + y + ")")
        .attr("data-fw-" + role, i);
      const color = role === "query" ? "query" : "context";
      rect(g, 1, 1, 38, "var(--idcd-" + color + "-fill)")
        .attr("fill-opacity", role === "pixel" ? .08 : .32)
        .attr("stroke", "var(--idcd-" + color + ")").attr("stroke-width", 1.3)
        .attr("stroke-dasharray", role === "query" ? "3 2" : null);
      return g;
    }

    // One reproducible pixel footprint. Each measurement is counted once,
    // irrespective of how many context pixels that block contains.
    const pixels = observed.A.map((i, rank) => {
      const g = highlight(i, "pixel");
      const positions = [0, 4, 9, 13, 20, 23, 27, 32].map(k => (k + rank * 7) % 36);
      positions.forEach(k => rect(g, 3 + k % 6 * 6, 3 + Math.floor(k / 6) * 6, 4, "#6540bf")
        .attr("stroke", "#fff").attr("stroke-width", .45));
      g.append("circle").attr("cx", 20).attr("cy", 20).attr("r", 5.6)
        .attr("fill", "#6540bf").attr("stroke", "#fff").attr("stroke-width", .65);
      g.append("text").attr("x", 20).attr("y", 22.5).attr("text-anchor", "middle")
        .attr("fill", "#fff").attr("font-size", 7).attr("font-weight", 700).text(rank + 1);
      return g;
    });
    const blocks = retained.map(i => highlight(i, "block"));
    const queries = observed.B.filter(i => !retained.includes(i)).map(i => highlight(i, "query"));

    const focus = board.append("g").attr("data-idcd-focus", "");
    const corners = "M3 11V3h8 M29 3h8v8 M37 29v8h-8 M11 37H3v-8";
    for (const [color, width] of [["#fff", 3.2], ["currentColor", 1.6]]) {
      focus.append("path").attr("d", corners).attr("fill", "none")
        .attr("stroke", color).attr("stroke-width", width);
    }
    focus.append("circle").attr("cx", 20).attr("cy", 20).attr("r", 7)
      .attr("fill", "white").attr("stroke", "currentColor").attr("stroke-width", .85);
    focus.append("text").attr("x", 20).attr("y", 23.5).attr("text-anchor", "middle")
      .attr("fill", "currentColor").attr("font-family", "Georgia, serif")
      .attr("font-style", "italic").attr("font-size", 11).text("i");

    const label = frame.select("[data-fw-sample]");
    const intro = frame.select("[data-fw-intro]");
    const question = frame.select("[data-fw-question]");
    const split = frame.select("[data-fw-split]");
    const count = frame.select("[data-fw-count]");
    const bars = frame.selectAll(".idcd-evidence__bar span");
    const reasons = frame.selectAll("[data-fw-reason]");
    const probability = frame.select("[data-fw-probability]");
    const blockResult = frame.select('[data-fw-result="block"]');
    let lastReason, lastCount, lastSample, lastChapter;

    // Every mark is a function of the playhead, including during reverse seeks.
    return function draw(chapter, t) {
      const pixel = chapter === 1, block = chapter === 2;
      const mix = block ? fade(t, .40, .55) : 0;
      const sample = mix >= .5 ? "B" : "A";
      if (sample !== lastSample) {
        frame.attr("data-sample", sample);
        label.text(sample);
        lastSample = sample;
      }
      alternate.attr("opacity", mix);
      focus.attr("opacity", chapter ? 1 : .1 + .9 * fade(t, .04, .25))
        .attr("color", sample === "B" ? "#994800" : "#213f56");
      if (chapter !== lastChapter) {
        intro.attr("aria-hidden", String(chapter !== 0));
        split.attr("aria-hidden", String(chapter === 0));
        blockResult.attr("aria-hidden", String(!block));
        lastChapter = chapter;
      }
      question.style("opacity", chapter ? 0 : fade(t, .25, .45));
      split.style("opacity", block ? fade(t, .045, .12) : fade(t, 0, .08));

      let n = 0;
      pixels.forEach((mark, k) => {
        const start = .045 + k * .092;
        const amount = pixel ? fade(t, start, start + .08) : block ? 1 - fade(t, 0, .08) : 0;
        mark.attr("opacity", amount);
        if (pixel && amount >= .5) n++;
      });
      blocks.forEach((mark, k) => {
        const start = .08 + k * .05;
        const amount = block ? fade(t, start, start + .08) : 0;
        mark.attr("opacity", amount);
        if (amount >= .5) n++;
      });
      queries.forEach(mark => mark.attr("opacity", block ? fade(t, .54, .63) : 0));
      if (n !== lastCount) {
        frame.attr("data-count", n);
        count.text(n);
        bars.classed("is-counted", (_, k) => k < n);
        lastCount = n;
      }
      const reason = pixel ? (t < .67 ? "pixel" : "excluded") :
        t < .48 ? "block" : t < .72 ? "swap" : "supported";
      if (reason !== lastReason) {
        reasons.attr("aria-hidden", function () { return String(this.dataset.fwReason !== reason); });
        lastReason = reason;
      }
      const reveal = pixel ? fade(t, .69, .77) : block ? fade(t, .73, .81) : 0;
      probability.style("opacity", reveal).attr("aria-hidden", String(reveal === 0));
    };
  };
}());
