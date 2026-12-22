(function () {
  "use strict";

  var project = document.querySelector("[data-retro-project]");
  if (!project) return;

  var chapters = Array.prototype.slice.call(project.querySelectorAll(".retro-chapter"));
  var outline = Array.prototype.slice.call(project.querySelectorAll(".retro-outline a"));
  var references = Array.prototype.slice.call(project.querySelectorAll('.retro-content a[href^="#reference-"], .incomplete-project .retro-content a[href^="#"]'));
  if (!chapters.length) return;

  var scheduled = false;
  var activeChapter = -1;
  var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function setOutline(index) {
    if (index === activeChapter) return;
    activeChapter = index;
    outline.forEach(function (link) {
      if (link.getAttribute("href") === "#" + chapters[index].id) {
        link.setAttribute("aria-current", "location");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  function readingChapter() {
    // Chapters are stacked in reading order. Read live positions so images
    // and typesetting can change the page height without invalidating offsets.
    var lo = 0, hi = chapters.length;
    while (lo + 1 < hi) {
      var mid = Math.floor((lo + hi) / 2);
      if (chapters[mid].getBoundingClientRect().top <= 170) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  window.addEventListener("scroll", function () {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(function () {
      scheduled = false;
      setOutline(readingChapter());
    });
  }, { passive: true });

  outline.concat(references).forEach(function (link) {
    link.addEventListener("click", function (event) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      var target = document.getElementById(link.getAttribute("href").slice(1));
      if (!target) return;
      event.preventDefault();
      // Respect the project header offset instead of the theme's separate handler.
      event.stopImmediatePropagation();
      var index = chapters.indexOf(target);
      target.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth", block: "start" });
      // Preserve shareable chapter links without adding an entry for every click.
      if (window.history && window.history.replaceState) window.history.replaceState(null, "", "#" + target.id);
      if (index >= 0) setOutline(index);
    }, { capture: true });
  });

  setOutline(readingChapter());
})();
