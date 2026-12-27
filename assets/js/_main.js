/* ==========================================================================
   jQuery plugin settings and other scripts
   ========================================================================== */

$(document).ready(function(){
  // These should be the same as the settings in _variables.scss
  scssLarge = 925; // pixels

  // Sticky footer
  var bumpIt = function() {
      $("body").css("margin-bottom", $(".page__footer").outerHeight(true));
    },
    didResize = false;

  bumpIt();

  $(window).resize(function() {
    didResize = true;
  });
  setInterval(function() {
    if (didResize) {
      didResize = false;
      bumpIt();
    }
  }, 250);
  
  // FitVids init
  fitvids();

  // Follow menu drop down
  $(".author__urls-wrapper button").on("click", function() {
    var $button = $(this);
    $(".author__urls").fadeToggle("fast", function() {
      var isVisible = $(this).is(":visible");
      $button.attr("aria-expanded", isVisible ? "true" : "false");
    });
    $button.toggleClass("open");
  });

  // Restore the follow menu if toggled on a window resize
  jQuery(window).on('resize', function() {
    if ($('.author__urls.social-icons').css('display') == 'none' && $(window).width() >= scssLarge) {
      $(".author__urls").css('display', 'block')
    }
  });    

  // The publications outline uses native fragment navigation and scroll-margin.
  $('a[href*="#"]:not([href="#"]):not(.image-popup)').not('#publications-nav a').filter(function() {
    return this.hash && document.getElementById(this.hash.slice(1));
  }).smoothScroll({offset: -65});

  // add lightbox class to image links (supports query strings in URL)
  $('a[href]').filter(function() {
    return /\.(jpe?g|png|gif|webp)(\?|#|$)/i.test(this.getAttribute('href'));
  }).addClass('image-popup');

  var imagePopupOptions = {
    type: 'image',
    tLoading: 'Loading image #%curr%...',
    gallery: {
      enabled: true,
      navigateByImgClick: true,
      preload: [0, 1]
    },
    image: {
      tError: '<a href="%url%">Image #%curr%</a> could not be loaded.',
    },
    removalDelay: 500,
    mainClass: 'mfp-zoom-in',
    callbacks: {
      beforeOpen: function() {
        var markup = this.st.image.markup;
        if (markup.indexOf('mfp-with-anim') === -1) {
          this.st.image.markup = markup.replace('mfp-figure', 'mfp-figure mfp-with-anim');
        }
      },
      open: function() {
        $(document).off('focusin.mfp');
      }
    },
    closeOnContentClick: true,
    midClick: true
  };

  $('.recent-highlight-card__poster .image-popup').magnificPopup(imagePopupOptions);
  $('.image-popup').not('.recent-highlight-card__poster .image-popup').magnificPopup(imagePopupOptions);

  // Publications outline
  if ($('#publications-nav').length > 0) {
    var publicationsNav = $('#publications-nav');
    var outline = publicationsNav.closest('.publications-page__nav')[0];
    var publicationsToggle = $('#publications-nav-toggle');
    var navLinks = publicationsNav.find('a');
    var entries = navLinks.map(function() {
      var target = document.getElementById(this.getAttribute('href').slice(1));
      if (!target) return;

      // At a category heading, mark the first paper in that group.
      var link = this.classList.contains('publications-nav__category-title')
        ? $(this).next().find('a')[0] : this;
      return { target: target, link: link };
    });
    var currentLink;

    function setOutlineOpen(open) {
      publicationsNav.toggleClass('is-collapsed', !open);
      publicationsToggle.attr('aria-expanded', String(open));
    }

    publicationsToggle.on('click', function() {
      setOutlineOpen(publicationsNav.hasClass('is-collapsed'));
    });

    navLinks.on('click', function() {
      setOutlineOpen(false);
    });

    $(outline).on('keydown', function(event) {
      if (event.key === 'Escape' && publicationsToggle.is(':visible')) {
        setOutlineOpen(false);
        publicationsToggle.trigger('focus');
      }
    });

    function updateActiveNav(event) {
      if (!entries.length) return;
      var atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
      var index = entries.length - 1;
      var readingLine = 164; // 100px below the fixed masthead
      while (!atBottom && index > 0 && entries[index].target.getBoundingClientRect().top > readingLine) {
        index--;
      }

      var link = entries[index].link;
      if (link !== currentLink) {
        if (currentLink) currentLink.removeAttribute('aria-current');
        currentLink = link;
        link.setAttribute('aria-current', 'location');
      } else if (event && event.type === 'scroll') {
        return;
      }

      if (publicationsToggle.is(':visible')) return;
      var bounds = link.getBoundingClientRect();
      var panel = outline.getBoundingClientRect();
      if (link === entries[0].link) {
        outline.scrollTop = 0;
      } else if (bounds.top < panel.top) {
        outline.scrollTop += bounds.top - panel.top;
      } else if (bounds.bottom > panel.bottom) {
        outline.scrollTop += bounds.bottom - panel.bottom;
      }
    }

    $(window).on('load scroll resize', updateActiveNav);
    updateActiveNav();
  }

  // Research page TOC scroll highlighting
  if ($('.page--research .toc__menu').length > 0) {
    var researchContent = $('.page--research .research-content');
    var tocMenu = $('.page--research .toc__menu');
    var tocLinks = tocMenu.find('a[href^="#"]');
    var tocSections = researchContent.find('h2[id], h3[id], h4[id]');
    var tocSidebar = $('.page--research .sidebar__right');
    var tocOffset = 112;

    function updateResearchToc() {
      var scrollTop = $(window).scrollTop();
      var current = '';

      tocSections.each(function() {
        var section = $(this);
        if (scrollTop >= section.offset().top - tocOffset) {
          current = section.attr('id');
        }
      });

      tocLinks.removeClass('active');
      tocMenu.find('li').removeClass('active');

      if (current) {
        var activeLink = tocLinks.filter('[href="#' + current + '"]');
        activeLink.addClass('active');
        activeLink.parent('li').addClass('active');

        if (tocSidebar.length && activeLink.length) {
          var linkTop = activeLink.offset().top;
          var sidebarTop = tocSidebar.offset().top;
          var sidebarBottom = sidebarTop + tocSidebar.outerHeight();
          var sidebarScroll = tocSidebar.scrollTop();

          if (linkTop < sidebarTop + 48) {
            tocSidebar.scrollTop(sidebarScroll + linkTop - sidebarTop - 48);
          } else if (linkTop > sidebarBottom - 48) {
            tocSidebar.scrollTop(sidebarScroll + linkTop - sidebarBottom + 48);
          }
        }
      }
    }

    $(window).on('scroll', updateResearchToc);
    $(window).on('resize', updateResearchToc);
    updateResearchToc();
  }

});
