(function () {
  "use strict";

  const training = [
    { id: "noise", duration: 2.2 },
    { id: "model", duration: 1.9 },
    { id: "predict", duration: 2.4 },
    { id: "loss", duration: 1.5 },
    { id: "update", duration: 2.0 }
  ];
  const generation = [
    { id: "prior", duration: 2.6 },
    { id: "residual", duration: 2.7 },
    { id: "normalize", duration: 2.6 },
    { id: "sample", duration: 2.3 },
    { id: "return", duration: 2.8 }
  ];
  const segment = 0.11;
  const transitionDuration = 1.2;

  function collectStage(root, view) {
    const id = view.dataset.trainingView;
    const button = root.querySelector('[data-training-jump="' + id + '"]');
    const detail = root.querySelector('[data-training-detail="' + id + '"]');
    const beats = id === "generate" ? generation : training;
    const diagrams = window.d3.select(view).selectAll("[data-training-diagram]");
    const marks = diagrams.selectAll("[data-flow-node], path[data-flow-edge]");
    const edges = diagrams.selectAll("path[data-flow-edge]");

    // A short moving stroke shares the original route and its coordinate system.
    // Normalized path lengths also work for the currently hidden responsive SVG.
    const pulses = edges.clone(false).datum(function () {
      return { beat: this.dataset.beat, order: Number(this.dataset.order || 0) };
    })
      .attr("data-flow-pulse", "")
      .attr("data-flow-edge", null)
      .attr("id", null)
      .attr("aria-hidden", "true")
      .attr("pathLength", 1)
      .style("pointer-events", "none")
      .style("marker-start", "none")
      .style("marker-mid", "none")
      .style("marker-end", "none")
      .style("stroke-dasharray", segment + " 2")
      .style("stroke-linecap", "round")
      .style("stroke-width", "6px")
      .style("opacity", 0);

    return {
      id, view, detail,
      button,
      label: view.getAttribute("aria-label") || button.textContent.trim(),
      effects: window.proteinTrainingEffects(view, detail),
      beats: beats.map(beat => {
        const packets = pulses.filter(d => d.beat === beat.id);
        const orders = [...new Set(packets.data().map(d => d.order))].sort((a, b) => a - b);
        packets.each(d => { d.lane = orders.indexOf(d.order); });
        return {
          id: beat.id,
          duration: beat.duration,
          marks: marks.filter(function () { return this.dataset.beat === beat.id; }),
          packets,
          lanes: orders.length
        };
      })
    };
  }

  function drawPackets(beat, progress) {
    // Allow time to read the destination once a packet reaches its arrowhead.
    const sweep = (progress - 0.07) / 0.76 * beat.lanes;
    beat.packets.each(function (d) {
      const position = sweep - d.lane;
      const travelling = position > 0 && position < 1;
      this.style.opacity = travelling ? 1 : 0;
      if (travelling) this.style.strokeDashoffset = segment - (1 + segment) * position;
    });
  }

  function init(root) {
    const play = root.querySelector("[data-training-play]");
    const slider = root.querySelector("[data-training-progress]");
    const stages = Array.from(root.querySelectorAll("[data-training-view]"), view => collectStage(root, view));
    const clock = { position: 0, beat: 0 };
    const timeline = window.gsap.timeline({ paused: true, defaults: { ease: "none" } });
    const morph = window.proteinTrainingTransition(...stages.map(stage => stage.view));
    const frames = [];
    const handoffs = [];

    stages.forEach((stage, index) => {
      if (index) {
        handoffs.push(timeline.duration());
        timeline.to(clock, { position: index, duration: transitionDuration });
      }
      stage.start = timeline.duration();
      timeline.addLabel(stage.id);
      stage.beats.forEach((beat, localIndex) => {
        frames.push({ beat, localIndex });
        timeline.addLabel(stage.id + "-" + beat.id).to(clock, { beat: frames.length, duration: beat.duration });
      });
      stage.end = timeline.duration();
      stage.lastFrame = frames.length - 1;
    });

    const end = timeline.duration();
    slider.max = end;
    let activeFrame;
    let activeStage;
    let lastHandoff;
    let lastTenth = -1;
    let playback;
    let jumpTween;

    function render() {
      const time = timeline.time();
      const left = Math.floor(clock.position);
      const fraction = clock.position - left;
      const mix = (1 - Math.cos(Math.PI * fraction)) / 2;
      const between = fraction > 0;
      const stage = stages[Math.round(clock.position)];
      const index = Math.min(Math.floor(clock.beat), stage.lastFrame);
      const frame = frames[index];
      const progress = clock.beat - index;

      if (activeStage !== stage) {
        activeStage = stage;
        root.dataset.trainingStage = stage.id;
        stages.forEach(item => {
          const active = item === stage;
          item.view.setAttribute("aria-hidden", String(!active));
          item.view.inert = !active;
          item.detail.setAttribute("aria-hidden", String(!active));
          if (!active) item.detail.style.opacity = "";
          if (active) item.button.setAttribute("aria-current", "step");
          else item.button.removeAttribute("aria-current");
        });
        lastTenth = -1;
      }
      const next = between ? null : frame;
      if (activeFrame !== next) {
        if (activeFrame) {
          activeFrame.beat.marks.attr("data-flow-active", null);
          activeFrame.beat.packets.style("opacity", 0);
        }
        root.dataset.trainingPart = next ? next.beat.id : "transition";
        if (next) next.beat.marks.attr("data-flow-active", "");
        activeFrame = next;
      }
      morph(left + mix);
      root.dataset.stageMix = String(between ? mix : Math.min(1, left));
      if (between || lastHandoff != null) {
        stage.detail.style.opacity = between ? String(0.55 + 0.45 * Math.abs(1 - 2 * mix)) : "";
      }
      if (between) {
        // A backwards seek into a handoff must show the same two poses.
        if (lastHandoff !== left) {
          const before = stages[left], after = stages[left + 1];
          before.effects.render("update", 1, before.end - before.start);
          after.effects.render(after.beats[0].id, 0, 0);
        }
        lastHandoff = left;
      } else {
        lastHandoff = null;
        stage.effects.render(frame.beat.id, progress, time - stage.start, frame.localIndex);
        drawPackets(frame.beat, progress);
      }
      const tenth = Math.round(time * 10);
      if (lastTenth !== tenth) {
        lastTenth = tenth;
        slider.value = tenth / 10;
        slider.setAttribute("aria-valuetext", stage.label + " · " + Math.floor(time) + " s");
      }
    }

    function setPlaying(playing) {
      if (jumpTween) jumpTween.paused(!playing);
      else timeline.paused(!playing);
      root.toggleAttribute("data-training-playing", playing);
      play.textContent = playing ? root.dataset.pauseLabel :
        timeline.time() >= end ? root.dataset.replayLabel : root.dataset.playLabel;
    }

    function seek(time) {
      playback.pause();
      if (jumpTween) jumpTween.kill();
      jumpTween = null;
      timeline.time(time, false);
      render();
      setPlaying(false);
    }

    // Traverse only the handoffs on a jump. Skipping the other beats keeps
    // the diagram reversible even when the user interrupts a previous jump.
    function selectStage(stage, resume = false) {
      const target = stages.indexOf(stage);
      const cursor = { position: clock.position };
      function land() {
        jumpTween = null;
        // A direct jump shows the completed comparison. Continuous playback
        // reveals the base, correction and normalization one at a time.
        seek(stage.id === "generate" ? timeline.labels["generate-sample"] - 0.5 : stage.start);
        if (resume) playback.play();
      }
      if (Math.abs(cursor.position - target) < .001) {
        if (jumpTween) jumpTween.kill();
        land();
        return;
      }
      seek(timeline.time());
      jumpTween = window.gsap.to(cursor, {
        position: target, duration: Math.abs(target - cursor.position) * transitionDuration,
        ease: "none", paused: true,
        onUpdate: () => {
          const i = Math.min(Math.floor(cursor.position), handoffs.length - 1);
          timeline.time(handoffs[i] + (cursor.position - i) * transitionDuration);
        },
        onComplete: land
      });
      playback.play();
    }

    root.setAttribute("data-training-ready", "");
    root.querySelectorAll("[data-training-controls]").forEach(node => { node.hidden = false; });
    render();
    timeline.eventCallback("onUpdate", render);
    timeline.eventCallback("onComplete", () => playback.pause());
    playback = window.projectAnimationPlayback(root.querySelector(".protein-training__views"), setPlaying);
    play.addEventListener("click", () => {
      if (playback.playing) playback.pause();
      else if (timeline.time() >= end) selectStage(stages[0], true);
      else playback.play();
    });
    slider.addEventListener("input", () => seek(Number(slider.value)));
    stages.forEach(stage => stage.button.addEventListener("click", () => selectStage(stage)));
  }

  if (window.d3 && window.gsap && window.proteinTrainingEffects &&
      window.proteinTrainingTransition && window.projectAnimationPlayback) {
    document.querySelectorAll("[data-protein-training]").forEach(init);
  }
}());
