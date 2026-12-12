(function () {
  "use strict";

  const clamp = x => Math.min(1, Math.max(0, x));
  const mix = (a, b, f) => a + (b - a) * f;
  function ramp(p, a, b) {
    const x = clamp((p - a) / (b - a));
    return x * x * (3 - 2 * x);
  }

  // Keep both chapters seekable. A scene button lands after its explanation
  // has appeared, leaving the rest of the hold available for resume.
  function player(root, story) {
    const zh = root.dataset.language === "zh";
    const steps = [...root.querySelectorAll("[data-rt-step]")];
    const scenes = [...root.querySelectorAll("[data-rt-scene]")];
    const play = root.querySelector("[data-rt-play]");
    const prev = root.querySelector("[data-rt-prev]");
    const next = root.querySelector("[data-rt-next]");
    const slider = root.querySelector(".project-animation-controls__progress");
    const timer = root.querySelector("[data-rt-clock]");
    const status = root.querySelector("[data-rt-announcement]");
    const duration = story.seconds * steps.length;
    const format = seconds => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
    let frame, previous, playing, elapsed = 0, stage = -1;

    function controls() {
      play.textContent = playing ? (zh ? "暂停" : "Pause") :
        elapsed >= duration ? (zh ? "重播" : "Replay") : (zh ? "继续播放" : "Resume");
      play.setAttribute("aria-pressed", playing);
    }

    function render(seconds) {
      elapsed = seconds;
      const position = Math.min(duration, elapsed) / story.seconds;
      const index = Math.min(steps.length - 1, Math.floor(position));
      if (index !== stage) {
        stage = index;
        root.dataset.stage = stage;
        scenes.forEach((scene, i) => {
          scene.inert = i !== stage;
          scene.setAttribute("aria-hidden", i !== stage);
          scene.classList.toggle("is-active", i === stage);
          if (i === stage) steps[i].setAttribute("aria-current", "step");
          else steps[i].removeAttribute("aria-current");
        });
        prev.disabled = stage === 0;
        next.disabled = stage === steps.length - 1;
        status.textContent = steps[stage].textContent;
      }
      story.draw(stage, position - index);
      slider.value = Math.round(1000 * position / steps.length);
      timer.textContent = format(Math.min(elapsed, duration)) + " / " + format(duration);
      slider.setAttribute("aria-valuetext", steps[stage].textContent + " · " + timer.textContent);
    }

    function tick(now) {
      if (!playing) return;
      const time = elapsed + (previous === null ? 0 : (now - previous) / 1000);
      previous = now;
      if (time >= duration + 1.5) render(0);
      else if (elapsed < duration) render(time);
      else elapsed = time;
      frame = requestAnimationFrame(tick);
    }

    render(0);
    root.querySelector(".rt-controls").hidden = false;
    const playback = window.projectAnimationPlayback(root.querySelector(".rt-screen"), running => {
      playing = running;
      previous = null;
      if (running) frame = requestAnimationFrame(tick);
      else cancelAnimationFrame(frame);
      controls();
    });
    function seek(time) {
      playback.pause();
      render(time);
      controls();
    }
    function jump(index) {
      seek((index + 0.85) * story.seconds);
    }

    play.addEventListener("click", () => {
      if (playing) playback.pause();
      else {
        if (elapsed >= duration) render(0);
        playback.play();
      }
    });
    slider.addEventListener("input", () => seek(Number(slider.value) / 1000 * duration));
    prev.addEventListener("click", () => jump(stage - 1));
    next.addEventListener("click", () => jump(stage + 1));
    steps.forEach((button, index) => {
      button.disabled = false;
      button.addEventListener("click", () => jump(index));
    });
    story.bind(jump);
  }

  // Map identities, not local SVG indices. Express the product's Kekulé
  // bonds once, then apply the changes depicted in the three reactant drawings.
  function bonds(route) {
    const scaffold = ["AD2", "DE", "EF2", "FG", "GH2", "HA", "FI", "GJ", "JK", "JL2"];
    const changes = {
      source: ["AB", "BC2"],
      0: ["BC2", "BM", "MN", "MO"],
      1: ["BC2", "AM", "BN", "NO", "NP"],
      2: ["AB", "BC"]
    };
    return scaffold.concat(changes[route]);
  }

  function distribution(item, t, u) {
    const changed = item.source !== item.target;
    const weight = changed ? t : 0;
    return {
      source: 1 - weight,
      target: weight,
      sample: u < 1 - weight ? item.source : item.target,
      presence: item.source === "none" ? weight : item.target === "none" ? 1 - weight : 1
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { player, bonds, distribution };
    return;
  }

  const data = window.RETRO_TRAINING_DATA;
  const ids = Object.keys(data.elements).concat([..."MNOPQR"]);
  const sites = { A: "α", B: "β", C: "γ" };
  const mapNumber = id => ids.indexOf(id) + 1;
  const select = (root, selector) => [...root.querySelectorAll(selector)];
  function svgChild(parent, name, attrs, label) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const key in attrs) el.setAttribute(key, attrs[key]);
    if (label) el.textContent = label;
    parent.append(el);
    return el;
  }

  // Lift the traveling atoms above their neighbors, slide each contiguous
  // block into the gap, then settle the travelers. The final order is the
  // precomputed rooted permutation, not a traversal inferred from the drawing.
  function movesFor(root) {
    const passes = root === "B" ? ["BC", "H", "I"] : root === "C" ? ["C", "AH", "I"] : ["H", "I"];
    const end = data.orders[root].concat(ids.slice(12));
    let order = ids;
    return passes.map(pass => {
      const before = order;
      const after = before.filter(id => !pass.includes(id));
      end.forEach((id, index) => {
        if (pass.includes(id)) after.splice(index, 0, id);
      });
      order = after;
      return { before, after, pass };
    });
  }

  // One set of moving coordinates drives both rows and both ends of every bond.
  // On narrow screens the six reserved columns move to a second pair of rows.
  function alignment(root) {
    const svg = root.querySelector("[data-rt-alignment] svg");
    const narrow = window.matchMedia?.("(max-width: 740px)") || { matches: false };
    const state = root.querySelector("[data-rt-order-state]");
    const bond = root.querySelector("[data-rt-bond]");
    const zh = root.dataset.language === "zh";
    let route, moves, rows, amount, chartWidth;

    function layout() {
      const small = narrow.matches;
      chartWidth = small ? 336 : 900;
      const height = small ? 408 : 264;
      const pitch = chartWidth / (small ? 12 : 18);
      svg.setAttribute("viewBox", "0 0 " + chartWidth + " " + height);
      svg.replaceChildren();
      const x = i => small && i >= 12 ? (i - 12 + 0.5) * pitch * 2 : (i + 0.5) * pitch;
      ids.forEach((id, i) => {
        svgChild(svg, "text", { x: x(i), y: small && i >= 12 ? 279 : 15, class: "rt-index" }, i + 1);
      });
      rows = ["source", "target"].map((side, row) => {
        const group = svgChild(svg, "g", { "data-rt-aligned": side });
        const edges = bonds(row ? route : "source").map(key => {
          const path = svgChild(group, "path", {
            "data-rt-bond-id": key.slice(0, 2), "data-order": key[2] || "1",
            class: key.startsWith("BC") ? "rt-arc rt-track" : "rt-arc"
          });
          return { key, path };
        });
        const tokens = ids.map((id, i) => {
          const element = data.elements[id] || (row ? data.cases[route].extra[i - 12] : "∅");
          const tile = svgChild(group, "g", {
            "data-rt-token": id, "data-element": element,
            class: "rt-tile" + (i >= 12 ? " rt-extra" : "") + (element === "∅" ? " rt-empty" : "")
          });
          const w = small && i < 12 ? 25 : 44;
          svgChild(tile, "rect", { x: -w/2, y: -19, width: w, height: 38, rx: 4 });
          svgChild(tile, "text", { y: -3 }, element);
          svgChild(tile, "text", { y: 13, class: "rt-id" }, i + 1);
          return { id, tile, x, y: 109 + row * 48 + (small && i >= 12 ? 195 : 0) };
        });
        return { edges, tokens, row };
      });
      move(amount);
    }
    function move(f) {
      amount = f;
      const slots = {};
      const phase = Math.min(moves.length - 1, Math.floor(f * moves.length));
      const { before, after, pass } = moves[phase];
      const progress = f * moves.length - phase;
      const travel = ramp(progress, 0.16, 0.84);
      const lift = 42 * (ramp(progress, 0, 0.22) - ramp(progress, 0.78, 1));
      ids.forEach(id => { slots[id] = mix(before.indexOf(id), after.indexOf(id), travel) + 1; });
      for (const { edges, tokens, row } of rows) {
        const direction = row ? 1 : -1;
        const points = {};
        for (const { id, tile, x, y } of tokens) {
          const offset = pass.includes(id) ? direction * lift : 0;
          const px = x(slots[id] - 1), py = y + offset;
          points[id] = [px, py + direction * 19];
          tile.setAttribute("transform", "translate(" + px + " " + py + ")");
          tile.dataset.slot = slots[id];
        }
        for (const { key, path } of edges) {
          const [x, y] = points[key[0]], [u, v] = points[key[1]];
          const cross = narrow.matches && mapNumber(key[1]) >= 13 && mapNumber(key[0]) <= 12;
          const arc = d => {
            if (cross) {
              // Follow the gap beside the reserved column to its reactant tile.
              const lane = u - 26;
              return "M" + x + " " + y + " C" + x + " 255 " + lane + " 231 " + lane + " 264 V352 H" + (u - 22);
            }
            const height = direction * (11 + 31 * Math.sqrt(Math.abs(u - x) / chartWidth) + d);
            // The double bond between two lifted atoms needs extra clearance
            // from the fixed position numbers in the compact layout.
            const bend = Math.max(-d, (y + v)/2 + height * 1.45);
            return "M" + x + " " + y + " Q" + (x + u)/2 + " " + bend + " " + u + " " + v;
          };
          path.setAttribute("d", arc(0) + (key[2] ? arc(6) : ""));
          path.dataset.slots = slots[key[0]] + "-" + slots[key[1]];
        }
      }
      state.textContent = f === 1 ? (zh ? "重排后" : "Reordered") :
        f === 0 ? (zh ? "原始顺序" : "Original order") : (zh ? "同步重排" : "Reordering");
      bond.textContent = f > 0 && f < 1 ? (zh ? "β 和 γ 始终相连" : "β and γ stay bonded") :
        (zh ? "β 和 γ 的键连接第 " : "β–γ bond at positions ") + slots.B + (zh ? " 和 " : " and ") + slots.C + (zh ? " 位" : "");
    }
    narrow.addEventListener?.("change", layout);
    return {
      reset(index, atom) {
        route = index;
        moves = movesFor(atom);
        amount = 0;
        layout();
      },
      draw(f) { if (f !== amount) move(f); }
    };
  }

  function ordering(root) {
    const zh = root.dataset.language === "zh";
    const reactions = select(root, "[data-rt-sample]");
    const choices = select(root, "[data-rt-root-option]");
    const paths = select(root, "[data-rt-route-link]");
    const diagram = alignment(root);
    const positions = root.querySelector("[data-rt-positions]");
    const reactants = root.querySelector("[data-rt-reactants]");
    const origin = root.querySelector(".rt-origin");
    const tile = number => {
      const span = document.createElement("span");
      span.textContent = number;
      span.dataset.id = number;
      return span;
    };
    positions.replaceChildren(...ids.slice(0, 12).map(id => tile(mapNumber(id))));
    let selected, rootId;
    function choose(index, atom) {
      selected = index;
      rootId = atom;
      const sample = data.cases[index];
      select(root, "[data-rt-case-name]").forEach(el => { el.textContent = zh ? sample.nameZh : sample.nameEn; });
      reactions.forEach((button, i) => {
        button.classList.toggle("is-selected", i === index);
        button.setAttribute("aria-pressed", i === index);
        paths[i].classList.toggle("is-selected", i === index);
        paths[i].setAttribute("pathLength", 1);
        paths[i].style.strokeDasharray = "1 1";
      });
      reactants.replaceChildren(reactions[index].querySelector("svg").cloneNode(true));
      select(root, "[data-rt-center]").forEach(group => {
        const id = group.dataset.rtCenter;
        group.setAttribute("opacity", (origin.contains(group) ? id === atom : sample.roots.includes(id)) ? 1 : 0.26);
      });
      choices.forEach((button, i) => {
        const id = sample.roots[i];
        button.dataset.root = id;
        button.setAttribute("aria-pressed", id === atom);
        const label = document.createElement("b");
        label.textContent = sites[id];
        const strip = document.createElement("span");
        strip.className = "rt-strip";
        strip.replaceChildren(...data.orders[id].map(item => tile(mapNumber(item))));
        button.replaceChildren(label, strip);
        button.setAttribute("aria-label", (zh ? "起点 " : "Root ") + sites[id] + ", " + data.orders[id].map(mapNumber).join(", "));
      });
      root.querySelector("[data-rt-root-name]").textContent = sites[atom] + " · " + data.elements[atom] + ":" + mapNumber(atom);
      root.querySelector("[data-rt-neighbors]").textContent = (data.orders[atom].indexOf("B") + 1) +
        (zh ? " 和 " : " and ") + (data.orders[atom].indexOf("C") + 1);
      root.querySelector("[data-rt-filled]").textContent = sample.extra.filter(x => x !== "∅").length;
      diagram.reset(selected, rootId);
    }
    choose(1, "B");
    return {
      seconds: 8,
      bind(jump) {
        reactions.forEach((button, i) => button.addEventListener("click", () => {
          if (i !== selected) choose(i, data.cases[i].root);
          jump(0);
        }));
        choices.forEach(button => button.addEventListener("click", () => {
          choose(selected, button.dataset.root);
          jump(1);
        }));
        root.querySelector("[data-rt-redraw]").addEventListener("click", () => {
          const i = (selected + 1 + Math.floor(Math.random() * (data.cases.length - 1))) % data.cases.length;
          choose(i, data.cases[i].roots[Math.floor(Math.random() * 2)]);
          jump(0);
        });
      },
      draw(stage, p) {
        if (stage === 0) {
          paths.forEach((path, i) => {
            const progress = ramp(p, 0, i === selected ? 0.4 : 0.22);
            path.style.strokeDashoffset = 1 - progress;
            path.style.markerEnd = progress < 1 ? "none" : "";
          });
        } else if (stage === 1) {
          origin.style.setProperty("--focus", ramp(p, 0, 0.3));
          choices.forEach(button => {
            const active = button.dataset.root === rootId;
            button.style.opacity = mix(0.35, 1, ramp(p, active ? 0 : 0.23, active ? 0.32 : 0.55));
          });
        } else diagram.draw(clamp((p - 0.12) / 0.56));
      }
    };
  }

  // Both the overview and the live drawing use the Figure 4 coordinates.
  // Probability rings contract together. Seeking never consumes randomness.
  function field(svg, zh) {
    const names = zh ? { none: "无键", single: "单键", double: "双键", aromatic: "芳香键" } :
      { none: "No bond", single: "Single", double: "Double", aromatic: "Aromatic" };
    svg.setAttribute("viewBox", "26 5 880 466");
    const nodes = select(svg, "[data-rt-field-node]").map((group, i) => {
      const id = data.nodes[i].id;
      const index = group.querySelector(".rt-node-index");
      if (id === 20 || id === 21) {
        group.classList.add("rt-tracked");
        index.setAttribute("x", id === 20 ? 37 : 41);
        index.setAttribute("y", -12);
      }
      const rings = select(group, ".rt-prob-ring");
      rings.forEach(ring => {
        ring.setAttribute("r", 20);
        ring.setAttribute("pathLength", 1);
        ring.removeAttribute("stroke-dashoffset");
      });
      group.querySelector(".rt-node-shell").setAttribute("r", 18);
      return { group, rings, symbol: group.querySelector("[data-rt-field-symbol]"), title: group.querySelector("title") };
    });
    const edges = select(svg, "[data-rt-field-edge]").map(group => ({
      group, title: svgChild(group, "title", {})
    }));
    const endpoint = svg.querySelector("[data-rt-clean-endpoint]");
    if (endpoint) {
      svg.insertBefore(endpoint, edges[0].group);
      select(endpoint, "[data-rt-clean-edge]").forEach(edge => {
        edge.querySelector("title").textContent = edge.dataset.rtCleanEdge + " · " + names[edge.dataset.bondType];
      });
    }
    let previous;
    return function render(t, collapse, draws, clean = 0) {
      if (previous && previous.t === t && previous.collapse === collapse && previous.draws === draws && previous.clean === clean) return;
      previous = { t, collapse, draws, clean };
      svg.dataset.time = t;
      svg.dataset.collapse = collapse;
      svg.classList.toggle("is-discrete", collapse === 1);
      if (endpoint) {
        endpoint.setAttribute("opacity", clean);
        endpoint.setAttribute("aria-hidden", clean === 0);
      }
      nodes.forEach(({ group, rings, symbol, title }, i) => {
        const node = data.nodes[i];
        const d = distribution(node, t, draws.nodes[i]);
        const first = mix(d.source, d.sample === node.source ? 1 : 0, collapse);
        rings[0].setAttribute("stroke-dasharray", first + " 1");
        rings[1].setAttribute("stroke-dasharray", (1 - first) + " 1");
        rings[1].setAttribute("stroke-dashoffset", -first);
        group.setAttribute("opacity", node.id === 20 || node.id === 21 ? 1 : 1 - clean);
        group.style.setProperty("--ring", 1 - collapse);
        symbol.textContent = collapse < 0.5 && d.target > 0 && d.target < 1 ? "?" : d.sample;
        group.dataset.sampledToken = d.sample;
        group.dataset.sourceProbability = d.source;
        group.dataset.targetProbability = d.target;
        title.textContent = (zh ? "节点 " : "Node ") + node.id + " · " +
          (collapse === 1 ? d.sample : weights(node, d, x => x));
      });
      edges.forEach(({ group, title }, i) => {
        const edge = data.edges[i];
        const d = distribution(edge, t, draws.edges[i]);
        group.dataset.sampledToken = d.sample;
        group.setAttribute("opacity", mix(d.presence, d.sample === "none" ? 0 : 1, collapse) * (edge.a === 20 ? 1 : 1 - clean));
        title.textContent = edge.a + "–" + edge.b + " · " +
          (collapse === 1 ? names[d.sample] : weights(edge, d, x => names[x]));
      });
    };
  }
  function weights(item, d, name) {
    return name(item.source) + " " + Math.round(d.source * 100) + "%" +
      (item.source === item.target ? "" : " · " + name(item.target) + " " + Math.round(d.target * 100) + "%");
  }

  function flow(root) {
    const zh = root.dataset.language === "zh";
    const get = selector => root.querySelector(selector);
    const start = get('[data-rt-field="probability"]');
    const end = start.cloneNode(true);
    end.dataset.rtField = "target";
    get("[data-rt-end]").append(end);
    const live = get('[data-rt-field="sample"]');
    const graph = field(live, zh);
    const time = get("[data-rt-time]");
    const signal = get("[data-rt-denoise-links]");
    const loss = get(".rt-loss");
    const loop = get(".rt-loop");
    const arrows = select(root, ".rt-chain .rt-arrow");
    const work = get(".rt-work");
    const focus = [
      { el: get('[data-rt-focus="node"]'), index: data.nodes.findIndex(n => n.id === 21), key: "nodes" },
      { el: get('[data-rt-focus="edge"]'), index: data.edges.findIndex(e => e.a === 20 && e.b === 21), key: "edges" }
    ];
    const category = x => x === "none" ? (zh ? "无键" : "No bond") : x === "single" ? (zh ? "单键" : "Single") : x;
    const example = {
      nodes: data.nodes.map((_, i) => (0.137 + i * 0.239) % 1),
      edges: data.edges.map((_, i) => (0.613 + i * 0.317) % 1)
    };
    let draws = example, chosenTime = 0.45;
    field(start, zh)(0, 1, example);
    field(end, zh)(1, 1, example);
    start.setAttribute("aria-label", zh ? "产物图，位置 21 为空" : "Product graph with empty slot 21");
    end.setAttribute("aria-label", zh ? "反应物图，位置 21 为碳" : "Reactant graph with carbon at slot 21");

    let lastReading;
    function explain(t, collapse, inference) {
      const sampled = collapse >= 0.5;
      const reading = [t, sampled, inference].join();
      if (lastReading === reading) return;
      lastReading = reading;
      get(".rt-lens").classList.toggle("is-sampled", sampled);
      get("[data-rt-live-time]").textContent = t.toFixed(2);
      get("[data-rt-mode]").textContent = inference ? (zh ? "已知终点示意" : "Illustrative path") :
        sampled ? (zh ? "抽到的类别" : "Sampled classes") : (zh ? "插值概率" : "Probabilities");
      for (const { el, key, index } of focus) {
        const item = data[key][index];
        const d = distribution(item, t, (inference ? example : draws)[key][index]);
        const left = category(item.source), right = category(item.target);
        el.querySelector("[data-rt-left]").textContent = left + (inference ? "" : " " + Math.round(100 * (1 - t)) + "%");
        el.querySelector("[data-rt-right]").textContent = right + (inference ? "" : " " + Math.round(100 * t) + "%");
        el.querySelector("[data-rt-value]").textContent = collapse >= 0.5 ? category(d.sample) : left + " → " + right;
        el.style.setProperty("--fraction", (inference ? Number(d.sample === item.target) : t) * 100 + "%");
      }
    }

    function network(stage, p) {
      const inference = stage === 4;
      const phase = inference ? Math.min(3, p * 3.7) : p;
      const step = inference && phase < 3 ? phase % 1 : Math.min(1, phase);
      arrows[0].style.setProperty("--reveal", ramp(step, 0, 0.2));
      get("[data-rt-model]").style.opacity = mix(0.35, 1, ramp(step, 0.1, 0.25));
      arrows[1].style.setProperty("--reveal", ramp(step, 0.24, 0.41));
      get("[data-rt-predictions]").style.opacity = ramp(step, 0.3, 0.46);
      loss.style.opacity = inference ? 0 : ramp(p, 0.48, 0.62);
      loss.setAttribute("aria-hidden", inference);
      loop.style.opacity = inference ? ramp(step, 0.35, 0.52) : 0;
      loop.setAttribute("aria-hidden", !inference);
      const row = inference ? loop : loss;
      row.style.setProperty("--reveal", ramp(step, 0.5, 0.75));
      row.querySelector("b").style.opacity = ramp(step, 0.6, 0.8);
      if (inference) row.querySelector("i").style.setProperty("--reveal", ramp(step, 0.73, 0.95));

      // A fixed reconstruction of the known endpoint, independent of training
      // draws. The arrows show the update direction, not a network rollout.
      const fan = inference ? ramp(step, 0.5, 0.84) : 0;
      if (Number(signal.dataset.progress) !== fan) {
        signal.dataset.progress = fan;
        signal.dispatchEvent(new CustomEvent("retro:denoise-progress"));
      }
      signal.setAttribute("opacity", fan ? 1 - ramp(step, 0.84, 1) : 0);
      return Math.min(3, Math.floor(phase + 0.12)) / 3;
    }

    return {
      seconds: 10,
      bind(jump) {
        time.addEventListener("input", () => {
          chosenTime = Number(time.value);
          jump(root.dataset.stage === "2" ? 2 : 1);
        });
        get("[data-rt-redraw]").addEventListener("click", () => {
          draws = { nodes: data.nodes.map(() => Math.random()), edges: data.edges.map(() => Math.random()) };
          lastReading = null;
          jump(2);
        });
      },
      draw(stage, p) {
        work.inert = stage === 0;
        work.classList.toggle("is-active", stage !== 0);
        if (!stage) {
          get("[data-rt-end]").style.opacity = mix(0.25, 1, ramp(p, 0, 0.36));
          return;
        }
        const showNetwork = stage >= 3;
        get(".rt-math").inert = showNetwork;
        get(".rt-network").inert = !showNetwork;
        const inference = stage === 4;
        const stateTime = showNetwork ? network(stage, p) : 0;
        if (!showNetwork && signal.getAttribute("opacity") !== "0") signal.setAttribute("opacity", 0);
        // The teaching time is quantized to exactly match the visible control.
        const t = inference ? stateTime : stage === 1 ?
          Math.round(100 * chosenTime * ramp(p, 0, 0.6)) / 100 : chosenTime;
        const collapse = stage === 1 ? 0 : stage === 2 ? ramp(p, 0, 0.42) : 1;
        if (!showNetwork) {
          time.value = t;
          get('[data-rt-weight="0"]').style.opacity = stage === 1 ? mix(0.3, 1, ramp(p, 0, 0.15)) : 1;
          get('[data-rt-weight="1"]').style.opacity = stage === 1 ? mix(0.3, 1, ramp(p, 0.15, 0.32)) : 1;
          get("[data-rt-draw]").style.opacity = collapse;
        }
        graph(t, collapse, inference ? example : draws, inference ? ramp(p, 0.86, 0.96) : 0);
        explain(t, collapse, inference);
      }
    };
  }

  document.querySelectorAll("[data-retro-training]").forEach(root => {
    player(root, root.dataset.retroTraining === "a" ? ordering(root) : flow(root));
  });
}());
