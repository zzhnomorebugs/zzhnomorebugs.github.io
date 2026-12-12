(function () {
  "use strict";

  function softmax(scores) {
    const high = Math.max(...scores);
    const values = scores.map(score => Math.exp(score - high));
    const total = values.reduce((a, b) => a + b);
    return values.map(value => value / total);
  }

  function sparsemax(scores) {
    // On a support of size k, the threshold is (sum of the top k scores - 1) / k.
    const high = Math.max(...scores);
    const shifted = scores.map(score => score - high);
    const sorted = shifted.slice().sort((a, b) => b - a);
    let tau = -1;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] <= tau) break;
      tau += (sorted[i] - tau) / (i + 1);
    }
    return shifted.map(score => score - tau > 2 * Number.EPSILON ? score - tau : 0);
  }

  // The three stages share one continuous path in score space. Integer thousandths
  // keep both sliders and the two calculations in sync, including at a boundary.
  const keys = [
    [0, 0, 0, 0], [0.6, 0, 0, 0], [4, 150, 140, -40],
    [9, 250, 100, -150], [10, 250, 100, -150],
    [13, 500, 100, -400], [14, 500, 100, -400],
    [17.5, 1300, -100, -400], [20, 1300, -100, -400],
    [25, 40, 170, 210], [29, 0, 0, 0], [30, 0, 0, 0]
  ];
  function scoresAt(seconds) {
    const end = keys.findIndex(key => key[0] > seconds);
    if (end < 1) return [0, 0, 0];
    const a = keys[end - 1], b = keys[end];
    const t = (seconds - a[0]) / (b[0] - a[0]);
    const u = t * t * (3 - 2 * t);
    return [1, 2, 3].map(i => Math.round(a[i] + u * (b[i] - a[i])) / 1000);
  }

  // Vertices 1, 2 and 3 sit at bottom left, top and bottom right, respectively.
  function simplexPoint([a, b, c]) {
    return [100 * b + 200 * c, 100 * Math.sqrt(3) * (a + c)];
  }

  function paneRenderer(pane) {
    const map = pane.dataset.dnsMap === "softmax" ? softmax : sparsemax;
    const dot = pane.querySelector("[data-dns-dot]");
    const place = pane.querySelector("[data-dns-place]");
    const values = pane.querySelectorAll("[data-dns-weight]");
    const links = pane.querySelectorAll("[data-dns-link]");
    return function update(scores) {
      const weights = map(scores);
      const [x, y] = simplexPoint(weights);
      dot.setAttribute("cx", x);
      dot.setAttribute("cy", y);
      const zeros = weights.filter(w => w === 0).length;
      const label = place.dataset[["inside", "edge", "vertex"][zeros]];
      if (place.textContent !== label) place.textContent = label;
      weights.forEach((w, i) => {
        const nearBoundary = w < 0.001 || w > 0.999;
        const value = w === 0 || w === 1 ? String(w) : w.toFixed(nearBoundary ? 4 : 3);
        if (values[i].textContent !== value) values[i].textContent = value;
        links[i].setAttribute("stroke-width", w === 0 ? 0 : 1.2 + 10 * w);
        links[i].setAttribute("opacity", w === 0 ? 0 : 0.4 + 0.6 * Math.sqrt(w));
      });
    };
  }

  function dnsProjection(root, pause) {
    const controls = Array.from(root.querySelectorAll("[data-dns-logit]"));
    const labels = root.querySelectorAll("[data-dns-score]");
    const panes = Array.from(root.querySelectorAll("[data-dns-map]"), paneRenderer);
    let lastScores;
    function show(scores) {
      if (lastScores && scores.every((s, i) => s === lastScores[i])) return;
      lastScores = scores;
      scores.forEach((s, i) => {
        if (controls[i].valueAsNumber !== s) controls[i].value = s;
        labels[i].textContent = s.toFixed(3);
      });
      panes.forEach(update => update(scores));
    }
    controls.forEach(control => {
      control.addEventListener("input", () => {
        const scores = controls.map(item => item.valueAsNumber);
        pause();
        root.dataset.dnsManual = "true";
        show(scores);
      });
    });
    return function render(seconds) {
      if (root.dataset.dnsManual) delete root.dataset.dnsManual;
      show(scoresAt(seconds));
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { softmax, sparsemax, scoresAt, simplexPoint };
  } else {
    window.dnsProjection = dnsProjection;
  }
}());
