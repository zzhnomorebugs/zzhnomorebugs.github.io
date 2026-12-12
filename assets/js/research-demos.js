(function () {
  "use strict";

  const split = document.querySelector(".demo-split");
  const divider = split.querySelector('input[type="range"]');
  const updateSplit = () => split.style.setProperty("--split", divider.value + "%");
  divider.addEventListener("input", updateSplit);
  updateSplit();

  const stage = document.querySelector("[data-lab-physics]");
  const videos = Array.from(stage.querySelectorAll("video"));
  const controls = stage.querySelector(".research-demo__controls");
  const slider = controls.querySelector("input");
  const counter = controls.querySelector("output");
  const toggle = controls.querySelector("button");
  const plot = stage.querySelector(".demo-energy");
  let started = false;
  let failed = false;
  let running = false;
  let timer;

  // Both recordings contain ten physical time steps, each held for 400 ms
  // with an extra second at the end. Seek both using one clock; a scrub or
  // a slow decoder must never advance one trajectory ahead of the other.
  function showStep(step) {
    slider.value = step;
    counter.textContent = step + " / " + slider.max;
    // Positions of steps 0 and 9 in the original 2500 px energy figure.
    plot.style.setProperty("--step-position", (281.5 + 2071 * step / 9) / 25 + "%");
    videos.forEach(video => {
      if (video.readyState >= 1) video.currentTime = step * 0.4 + 0.2;
    });
  }

  function schedule() {
    clearTimeout(timer);
    if (!running || failed || videos.some(video => video.readyState < 2 || video.seeking)) return;
    const step = Number(slider.value);
    const last = step === Number(slider.max);
    timer = setTimeout(() => showStep(last ? 0 : step + 1), last ? 1400 : 400);
  }

  function fallback() {
    failed = true;
    clearTimeout(timer);
    controls.hidden = true;
    videos.forEach(video => { video.hidden = true; });
    stage.querySelectorAll(".demo-fallback").forEach(link => { link.hidden = false; });
  }

  videos.forEach(video => {
    video.addEventListener("error", fallback);
    video.addEventListener("seeked", schedule);
    video.addEventListener("loadeddata", schedule);
  });

  const playback = window.projectAnimationPlayback(stage, playing => {
    running = playing;
    clearTimeout(timer);
    if (!playing || failed) return;
    if (!started) {
      started = true;
      // Load the two short clips (about 145 kB combined) as seekable blobs.
      // Some static hosts return the whole file for every byte range, which
      // would otherwise reset currentTime to zero on each slider change.
      Promise.all(videos.map(async video => {
        const response = await fetch(video.dataset.src);
        if (!response.ok) throw new Error("Trajectory unavailable");
        return response.blob();
      })).then(clips => {
        videos.forEach((video, index) => {
          video.preload = "auto";
          video.src = URL.createObjectURL(clips[index]);
        });
        controls.hidden = false;
      }).catch(fallback);
    }
    schedule();
  });

  function pause() {
    playback.pause();
    toggle.textContent = toggle.dataset.resume;
  }

  toggle.addEventListener("click", () => {
    if (playback.playing) return pause();
    toggle.textContent = toggle.dataset.pause;
    playback.play();
  });
  slider.addEventListener("input", () => {
    pause();
    showStep(Number(slider.value));
  });
}());
