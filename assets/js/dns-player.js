(function () {
  'use strict';

  // All drawings use an absolute playhead. A seek or a tab switch never
  // leaves an independent animation running behind the controls.
  function attach(root, setup) {
    if (!setup || !window.projectAnimationPlayback) return;
    const toggle = root.querySelector('[data-dns-toggle]');
    const seek = root.querySelector('[data-dns-seek]');
    const clock = root.querySelector('.project-animation-controls__time');
    const steps = [...root.querySelectorAll('[data-dns-step]')];
    const cues = [...root.querySelectorAll('[data-dns-cue]')];
    const starts = steps.map(el => +el.dataset.dnsStep);
    const duration = +seek.max;
    const stamp = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

    let time = 0, frame, last, playback;
    let stage = -1, cue;
    function label(playing) {
      const labels = toggle.dataset;
      toggle.textContent = time >= duration ? labels.restart : playing ? labels.pause : labels.play;
    }
    function pause() {
      playback.pause();
      label(false);
    }
    const render = setup(root, pause);
    function draw(t) {
      time = Math.max(0, Math.min(t, duration));
      const index = starts.findLastIndex(start => time >= start);
      if (index !== stage) {
        stage = index;
        root.dataset.stage = stage;
        steps.forEach((step, i) => step.setAttribute('aria-current', i === stage ? 'step' : 'false'));
      }
      const current = cues.findLast(el => time >= +el.dataset.dnsCue);
      if (cue !== current) {
        if (cue) cue.setAttribute('aria-hidden', 'true');
        cue = current;
        cue.setAttribute('aria-hidden', 'false');
      }
      const position = stamp(time) + ' / ' + stamp(duration);
      if (clock.textContent !== position) {
        clock.textContent = position;
        seek.setAttribute('aria-valuetext', position);
      }
      seek.value = root.dataset.time = time.toFixed(3);
      render(time, stage, starts);
    }
    function tick(now) {
      const delta = last == null ? 0 : (now - last) / 1000;
      last = now;
      draw(time + Math.min(0.1, delta));
      if (time >= duration) pause();
      else frame = requestAnimationFrame(tick);
    }
    function jump(t) {
      draw(t);
      pause();
    }
    function replay() {
      draw(0);
      playback.play();
    }

    draw(0);
    root.hidden = false;
    playback = window.projectAnimationPlayback(root.querySelector('.dns-stage'), playing => {
      cancelAnimationFrame(frame);
      last = null;
      label(playing);
      if (playing) frame = requestAnimationFrame(tick);
    });
    toggle.addEventListener('click', () => {
      if (time >= duration) replay();
      else if (playback.playing) pause();
      else playback.play();
    });
    root.querySelector('[data-dns-replay]').addEventListener('click', replay);
    seek.addEventListener('input', () => jump(+seek.value));
    steps.forEach(step => step.addEventListener('click', () => jump(+step.dataset.jump)));
  }
  attach(document.querySelector('[data-dns="model"]'), window.dnsModel);
  attach(document.querySelector('[data-dns="projection"]'), window.dnsProjection);
}());
