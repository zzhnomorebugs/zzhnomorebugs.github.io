(function () {
  "use strict";

  const clamp = x => Math.max(0, Math.min(1, x));

  function generationEffects(view, detail) {
    const cues = detail.querySelectorAll("[data-training-cue]");
    let previous;
    return {
      render(beat, progress, time, index = 0) {
        if (beat !== previous) {
          for (const cue of cues) cue.setAttribute("aria-hidden", String(cue.dataset.trainingCue !== beat));
          previous = beat;
        }
        // Reveal the change to the logits before the new probabilities.
        // All values depend on the playhead, including during reverse seeks.
        const at = index + progress;
        detail.style.setProperty("--pt-res", clamp((at - 1) * 4));
        detail.style.setProperty("--pt-sum", clamp((at - 1.5) * 4));
        detail.style.setProperty("--pt-result", clamp((at - 2.15) * 2));
        view.style.setProperty("--pt-sample", clamp((at - 3) * 4));
        view.style.setProperty("--pt-return", clamp((at - 4) * 4));
      }
    };
  }

  window.proteinTrainingEffects = function (view, detail) {
    if (view.dataset.trainingView === "generate") return generationEffects(view, detail);
    const filters = view.querySelectorAll("[data-noise-blur]");
    const initialHue = view.dataset.trainingView === "pretrain" ? 180 : 12;
    let lastBlur, lastHue;

    return {
      render(beat, progress, time) {
        const focus = beat === "model" ? "noise" : beat === "loss" ? "update" : beat;
        if (detail.dataset.focus !== focus) detail.dataset.focus = focus;
        // Only the residue glyphs in the noisy input lose definition.
        const fraction = beat === "noise" ? clamp(progress) : 1;
        const blur = (3 * fraction * fraction * (3 - 2 * fraction)).toFixed(2);
        if (blur !== lastBlur) {
          for (const filter of filters) filter.setAttribute("stdDeviation", blur);
          lastBlur = blur;
        }

        // Tie the colors to the playhead so pausing or seeking preserves the frame.
        const hue = Math.round(initialHue + time * 24) % 360;
        if (hue !== lastHue) {
          view.style.setProperty("--pt-training-hue", hue);
          lastHue = hue;
        }
      }
    };
  };
}());
