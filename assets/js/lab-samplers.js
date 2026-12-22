(function () {
  "use strict";

  function fieldDemo(panel) {
    const side = 80, block = 8, count = side * side;
    const slider = panel.querySelector("input");
    const canvases = panel.querySelectorAll("canvas");
    const rank = Array.from({ length: 100 }, (_, i) => i);
    // At most 19 slider positions share the same ordering of missing blocks.
    const results = new Map();
    // Share one mask ordering across slider positions. Adding gaps never reveals an old gap.
    function shuffle() {
      results.clear();
      for (let i = rank.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rank[i], rank[j]] = [rank[j], rank[i]];
      }
    }
    const reference = Float64Array.from({ length: count }, (_, i) => {
      const x = (i % side + .5) / side, y = (Math.floor(i / side) + .5) / side;
      const a = 13 * x + 2.2 * Math.sin(8 * y), b = 9 * y - 2.5 * Math.cos(7 * x);
      return .51 * Math.sin(a + .48 * b) + .33 * Math.cos(b - .35 * a) + .16 * Math.sin(3 * a - b);
    });

    function colors(values) {
      const pixels = new ImageData(side, side);
      const neutral = [252, 249, 238], blue = [33, 92, 170], red = [192, 63, 39];
      const gap = [193, 200, 206, 255];
      values.forEach((v, i) => {
        if (Number.isNaN(v)) return pixels.data.set(gap, 4 * i);
        const color = v < 0 ? blue : red;
        for (let c = 0; c < 3; c++) {
          pixels.data[4 * i + c] = neutral[c] + Math.abs(v) * (color[c] - neutral[c]);
        }
        pixels.data[4 * i + 3] = 255;
      });
      return pixels;
    }

    // A zero border removes four boundary tests per point per sweep.
    // Divide by the actual number of in-domain neighbors, including at corners.
    const stride = side + 2;
    const grid = new Float64Array(stride * stride);
    const degree = new Uint8Array(grid.length);
    const hidden = new Uint16Array(count);
    for (let y = 1; y <= side; y++) {
      for (let x = 1; x <= side; x++) {
        degree[y * stride + x] = 4 - (x === 1 || x === side) - (y === 1 || y === side);
      }
    }
    function solve(fraction) {
      const estimate = reference.slice();
      let n = 0;
      for (let i = 0; i < count; i++) {
        const x = i % side, y = Math.floor(i / side);
        const k = (y + 1) * stride + x + 1;
        const tile = Math.floor(y / block) * (side / block) + Math.floor(x / block);
        if (rank[tile] < fraction) {
          estimate[i] = NaN;
          hidden[n++] = k;
          grid[k] = 0;
        } else grid[k] = reference[i];
      }
      const observed = colors(estimate);
      // Keep row-major SOR order, fixed observations and the original tolerance.
      for (let sweep = 0; sweep < 500; sweep++) {
        let change = 0;
        for (let j = 0; j < n; j++) {
          const k = hidden[j];
          const sum = grid[k - 1] + grid[k + 1] + grid[k - stride] + grid[k + stride];
          const delta = (degree[k] === 4 ? sum * 0.25 : sum / degree[k]) - grid[k];
          change = Math.max(change, Math.abs(delta));
          grid[k] += 1.85 * delta;
        }
        if (change < 1e-5) break;
      }
      let error = 0;
      for (let j = 0; j < n; j++) {
        const k = hidden[j];
        const i = (Math.floor(k / stride) - 1) * side + k % stride - 1;
        estimate[i] = grid[k];
        error += (estimate[i] - reference[i]) ** 2;
      }
      return { observed, result: colors(estimate), rmse: Math.sqrt(error / n).toFixed(3) };
    }

    function render() {
      const fraction = Number(slider.value);
      if (!results.has(fraction)) results.set(fraction, solve(fraction));
      const { observed, result, rmse } = results.get(fraction);
      panel.querySelector('output[for="lab-gap"]').textContent = fraction + "%";
      canvases[0].getContext("2d").putImageData(observed, 0, 0);
      canvases[1].getContext("2d").putImageData(result, 0, 0);
      panel.querySelector("[data-rmse]").textContent = rmse;
    }

    canvases[2].getContext("2d").putImageData(colors(reference), 0, 0);
    shuffle();
    render();
    panel.hidden = false;
    slider.addEventListener("input", render);
    panel.querySelector("button").addEventListener("click", () => { shuffle(); render(); });
  }

  function trajectoryDemo(panel) {
    const image = panel.querySelector(".lab-molecule-source");
    const controls = panel.querySelector(".research-demo__controls");
    const slider = controls.querySelector("input");
    const button = controls.querySelector("button");
    const output = controls.querySelector("output");
    const contexts = Array.from(panel.querySelectorAll("canvas"), c => c.getContext("2d"));
    // Figure 3 is a 2600 x 682 plate. These cuts fall in the white space
    // between the ten published snapshots, excluding the method labels.
    const edges = [300, 520, 750, 990, 1210, 1430, 1660, 1890, 2120, 2345, 2575];
    const rows = [0, 210, 446, 682];
    const steps = edges.length - 1;
    const hold = 980, fade = 280;
    let elapsed = 0, last = null, frame, shown = -1;
    function paint(index, mix) {
      contexts.forEach((ctx, row) => {
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 230, 230);
        function draw(k) {
          const w = edges[k + 1] - edges[k], h = rows[row + 1] - rows[row];
          const scale = .95;
          ctx.drawImage(image, edges[k], rows[row], w, h,
            (230 - w * scale) / 2, (230 - h * scale) / 2, w * scale, h * scale);
        }
        draw(index);
        if (mix) {
          ctx.globalAlpha = mix;
          draw((index + 1) % steps);
          ctx.globalAlpha = 1;
        }
      });
      if (index !== shown) {
        slider.value = index + 1;
        output.textContent = slider.value + " / " + steps;
      }
      shown = index;
    }
    function tick(now) {
      if (last !== null) elapsed = (elapsed + Math.min(80, now - last)) % (steps * hold);
      last = now;
      const mix = Math.max(0, (elapsed % hold - hold + fade) / fade);
      const index = Math.floor(elapsed / hold);
      if (mix > 0 || shown !== index) paint(index, mix);
      frame = requestAnimationFrame(tick);
    }
    function start() {
      if (!image.naturalWidth || !window.projectAnimationPlayback) return;
      image.hidden = true;
      controls.hidden = false;
      panel.querySelector(".lab-samples").hidden = false;
      paint(0, 0);
      const playback = window.projectAnimationPlayback(panel, playing => {
        cancelAnimationFrame(frame);
        last = null;
        if (playing) frame = requestAnimationFrame(tick);
      });
      const pause = () => {
        playback.pause();
        button.textContent = button.dataset.resume;
      };
      button.addEventListener("click", () => {
        if (playback.playing) return pause();
        button.textContent = button.dataset.pause;
        playback.play();
      });
      slider.addEventListener("input", () => {
        pause();
        elapsed = (Number(slider.value) - 1) * hold;
        paint(Number(slider.value) - 1, 0);
      });
    }
    if (image.complete) start();
    else image.addEventListener("load", start, { once: true });
  }

  fieldDemo(document.querySelector("[data-lab-field]"));
  trajectoryDemo(document.querySelector("[data-lab-molecules]"));
}());
