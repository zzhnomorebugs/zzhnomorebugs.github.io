(function () {
  "use strict";

  if (!window.projectAnimationPlayback || !window.createImageBitmap || !window.fetch) return;

  // These three WebPs store full lossless frames and transparent patches at
  // (0, 0), with no disposal. Wrap each VP8L chunk as a still WebP so browsers
  // without ImageDecoder can seek too. Reject other layouts and keep the poster.
  async function readFrames(url, count) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Field animation unavailable");
    const data = new DataView(await response.arrayBuffer());
    const uint24 = pos => data.getUint32(pos, true) & 0xffffff;
    const frames = [];
    let key = -1;
    for (let pos = 12, size; pos + 8 <= data.byteLength; pos += 8 + size + (size & 1)) {
      size = data.getUint32(pos + 4, true);
      if (data.getUint32(pos) !== 0x414e4d46) continue; // ANMF
      const start = pos + 8;
      const flags = data.getUint8(start + 15);
      const duration = uint24(start + 12);
      if (uint24(start) || uint24(start + 3) || (flags !== 0 && flags !== 2) ||
          data.getUint32(start + 16) !== 0x5650384c || !duration) throw new Error("Unexpected WebP frame");
      if (flags === 2) {
        if (uint24(start + 6) !== 639 || uint24(start + 9) !== 351) throw new Error("Unexpected field size");
        key = frames.length;
      }
      const payload = new Uint8Array(data.buffer, start + 16, size - 16);
      const length = new DataView(new ArrayBuffer(4));
      length.setUint32(0, payload.byteLength + 4, true);
      const image = new Blob(["RIFF", length, "WEBP", payload], { type: "image/webp" });
      frames.push({ key, duration, image });
    }
    if (frames.length !== count || frames[0].key !== 0) throw new Error("Incomplete field sequence");
    return frames;
  }

  // Move the live stage into the dialog. No second decoder or playback clock.
  function enableZoom(root, stage, links) {
    const dialog = root.querySelector("dialog");
    if (!dialog.showModal) return;
    const names = Array.from(links, link => link.getAttribute("aria-label"));
    let opener;
    dialog.querySelector("button").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      root.prepend(stage);
      root.style.height = "";
      links.forEach((link, i) => link.setAttribute("aria-label", names[i]));
      opener.focus({ preventScroll: true });
    });
    for (const link of links) {
      link.addEventListener("click", event => {
        if (!root.hasAttribute("data-ready") || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (dialog.open) return dialog.close();
        opener = link;
        links.forEach(panel => panel.setAttribute("aria-label", dialog.dataset.close));
        root.style.height = root.getBoundingClientRect().height + "px";
        dialog.querySelector("a").href = link.href;
        dialog.append(stage);
        dialog.showModal();
      }, true);
    }
  }

  function init(root) {
    const stage = root.querySelector("[data-field-stage]");
    const links = stage.querySelectorAll(".incomplete-animated-panel__viewport");
    const panels = Array.from(stage.querySelectorAll("canvas"), canvas => canvas.getContext("2d"));
    const play = stage.querySelector("[data-field-play]");
    const range = stage.querySelector("input");
    const label = stage.querySelector("[data-field-index]");
    const scratch = document.createElement("canvas");
    scratch.width = 640;
    scratch.height = 352;
    const context = scratch.getContext("2d");
    if (!context || panels.some(panel => !panel)) return;

    let frames, requested = false, busy = false, active = false, paused = false;
    let current = -1, decoded = -1, target = 0;
    let timer, due, remaining = 0, advancing = false;

    function schedule() {
      if (!active || busy || current < 0) return;
      due = performance.now() + remaining;
      timer = setTimeout(() => {
        timer = undefined;
        seek((current + 1) % frames.length, true);
      }, remaining);
    }

    function fallback() {
      active = false;
      frames = null;
      root.removeAttribute("data-ready");
      label.textContent = range.defaultValue;
    }

    // A scrub can change the target during any decode. Compose only on the
    // scratch canvas until the latest requested frame is complete.
    async function seek(index, tick = false) {
      target = index;
      advancing = tick;
      if (busy) return;
      busy = true;
      try {
        while (decoded !== target) {
          const key = frames[target].key;
          const next = decoded < key || decoded > target ? key : decoded + 1;
          const bitmap = await createImageBitmap(frames[next].image);
          if (next === key) context.clearRect(0, 0, 640, 352);
          context.drawImage(bitmap, 0, 0);
          bitmap.close();
          decoded = next;
          if (target === null) return; // Paused while decoding an automatic advance.
        }
        panels.forEach((panel, side) => panel.drawImage(scratch, side * 320, 0, 320, 320, 0, 0, 320, 320));
        current = target;
        label.textContent = String(current).padStart(2, "0");
        range.value = current;
        root.setAttribute("data-ready", "");
        const lag = advancing ? performance.now() - due : 0;
        remaining = Math.max(0, frames[current].duration - lag);
        advancing = false;
      } catch {
        fallback();
      } finally {
        busy = false;
        schedule();
      }
    }

    const playback = window.projectAnimationPlayback(stage, playing => {
      active = playing;
      if (!playing) {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
          remaining = Math.max(0, due - performance.now());
        }
        if (advancing) {
          target = null;
          remaining = 0;
          advancing = false;
        }
      } else if (!requested) {
        requested = true;
        readFrames(links[0].href, Number(range.max) + 1).then(source => {
          frames = source;
          seek(0);
        }).catch(fallback);
      } else if (frames) {
        schedule();
      }
    });

    function setPaused(value) {
      paused = value;
      if (paused) playback.pause();
      else playback.play();
      play.textContent = paused ? play.dataset.resume : play.dataset.pause;
    }

    play.addEventListener("click", () => setPaused(!paused));
    range.addEventListener("pointerdown", () => setPaused(true));
    range.addEventListener("input", () => {
      setPaused(true);
      seek(range.valueAsNumber);
    });
    stage.querySelector("[data-field-replay]").addEventListener("click", () => {
      setPaused(true);
      seek(0);
      setPaused(false);
    });
    enableZoom(root, stage, links);
  }

  document.querySelectorAll("[data-field-player]").forEach(init);
}());
