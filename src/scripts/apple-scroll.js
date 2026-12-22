/**
 * Apple-Style Scroll Choreography (Flicker-Free)
 * 1. Continuous scroll-scrubbed statement word illumination (Apple keynote editorial effect)
 * 2. Smooth one-time glide-in via IntersectionObserver so glass surfaces never blink/re-fade when scrolling up or down
 * 3. Transform-only depth parallax fallback for browsers without CSS `animation-timeline`
 */
export default function initAppleScroll() {
  const allowMotion = window.matchMedia(
    "(prefers-reduced-motion: no-preference)"
  ).matches;

  const progressBar = document.querySelector("#scroll-progress");
  const supportsScrollTimeline = CSS.supports(
    "(animation-timeline: scroll()) and (animation-range: 0% 100%)"
  );
  const supportsViewTimeline = CSS.supports(
    "(animation-timeline: view()) and (animation-range: entry)"
  );

  if (!allowMotion) return;

  // 1. Apple-style scrubbed statement word illumination
  const statementEl = document.querySelector("[data-apple-statement]");
  const statementSpans = [];

  if (statementEl) {
    const rawText = statementEl.textContent.trim();
    const words = rawText.split(/\s+/);
    statementEl.setAttribute("aria-label", rawText);
    statementEl.textContent = "";

    const frag = document.createDocumentFragment();
    words.forEach((word, index) => {
      const span = document.createElement("span");
      span.className = "apple-word";
      span.setAttribute("aria-hidden", "true");
      span.textContent = index < words.length - 1 ? `${word} ` : word;
      frag.appendChild(span);
      statementSpans.push(span);
    });
    statementEl.appendChild(frag);
  }

  // 2. Smooth one-time Apple glide-in (stays revealed once seen — zero up/down scroll flicker)
  const revealTargets = Array.from(
    document.querySelectorAll("[data-apple-rise]")
  );

  if (revealTargets.length > 0 && "IntersectionObserver" in window) {
    const vh = window.innerHeight || 800;
    revealTargets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top > vh * 0.92) {
        el.classList.add("is-pending");
      } else {
        el.classList.add("is-revealed");
      }
    });

    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.remove("is-pending");
            entry.target.classList.add("is-revealed");
            revealObserver.unobserve(entry.target);
          }
        });
      },
      {
        rootMargin: "0px 0px -8% 0px",
        threshold: 0.06,
      }
    );

    revealTargets.forEach((el) => {
      if (el.classList.contains("is-pending")) {
        revealObserver.observe(el);
      }
    });
  }

  // 3. Scroll choreography updates (header depth, progress fallback, word illumination, transform-only parallax fallback)
  const headerNav = document.querySelector("[data-liquid-nav]");
  const heroInner = document.querySelector("[data-hero-stage]");
  const parallaxFrames = Array.from(
    document.querySelectorAll("[data-apple-parallax]")
  );

  let ticking = false;

  const updateScrollChoreography = () => {
    ticking = false;
    const vh = window.innerHeight || 1;
    const scrollY = window.scrollY;

    if (headerNav) {
      headerNav.classList.toggle("is-scrolled", scrollY > 40);
    }

    if (progressBar && !supportsScrollTimeline) {
      const maxScroll = document.documentElement.scrollHeight - vh;
      const ratio =
        maxScroll > 0 ? Math.min(1, Math.max(0, scrollY / maxScroll)) : 0;
      progressBar.style.transform = `scaleX(${ratio})`;
    }

    if (statementEl && statementSpans.length > 0) {
      const rect = statementEl.getBoundingClientRect();
      const start = vh * 0.88;
      const end = vh * 0.34;
      const progress = Math.min(
        1,
        Math.max(0, (start - rect.top) / Math.max(1, start - end))
      );
      const total = statementSpans.length;

      for (let i = 0; i < total; i += 1) {
        const wordStart = (i / total) * 0.72;
        const wordEnd = wordStart + 0.28;
        const lit = Math.min(
          1,
          Math.max(0, (progress - wordStart) / (wordEnd - wordStart))
        );
        const opacity = 0.36 + lit * 0.64;
        statementSpans[i].style.opacity = opacity.toFixed(3);
      }
    }

    if (!supportsViewTimeline) {
      if (heroInner) {
        const p = Math.min(1, Math.max(0, scrollY / (vh * 0.75)));
        const scale = 1 - p * 0.04;
        const y = -p * 32;
        heroInner.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      }

      for (let i = 0; i < parallaxFrames.length; i += 1) {
        const el = parallaxFrames[i];
        const rect = el.getBoundingClientRect();
        const centerOffset = (rect.top + rect.height * 0.5 - vh * 0.5) / vh;
        const shift = Math.max(-18, Math.min(18, centerOffset * 20));
        el.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
      }
    }
  };

  const requestTick = () => {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(updateScrollChoreography);
    }
  };

  window.addEventListener("scroll", requestTick, { passive: true });
  window.addEventListener("resize", requestTick, { passive: true });
  updateScrollChoreography();
}
