/**
 * Clean Liquid Glass Droplet Navbar Tracking
 * - Sits behind the nav text (z-index: 2 vs ul z-index: 10) so it softly blurs ONLY
 *   the background behind the droplet — zero text reflection or border doubling.
 * - Glides smoothly across About, Focus, Projects, Honors, Contact with spring physics,
 *   subtle velocity stretch/squish, and directional Apple Fresnel specular highlights.
 */
export default function initLiquidNav() {
  const nav = document.querySelector("[data-liquid-nav]");
  const track = document.querySelector("[data-nav-track]");
  const droplet = document.querySelector("[data-nav-droplet]");
  const activePill = document.querySelector("[data-nav-active-pill]");
  const links = Array.from(document.querySelectorAll("a[data-nav-link]"));

  if (!nav || !track || !droplet || links.length === 0) return;

  const allowMotion = window.matchMedia(
    "(prefers-reduced-motion: no-preference)"
  ).matches;

  let itemMetrics = [];
  let trackRect = track.getBoundingClientRect();
  let navRect = nav.getBoundingClientRect();

  const measure = () => {
    trackRect = track.getBoundingClientRect();
    navRect = nav.getBoundingClientRect();
    itemMetrics = links.map((link) => {
      const r = link.getBoundingClientRect();
      return {
        el: link,
        left: r.left - trackRect.left,
        width: r.width,
        center: r.left - trackRect.left + r.width * 0.5,
      };
    });
    positionActivePill(false);
  };

  const spring = {
    x: 0,
    w: 72,
    vx: 0,
    vw: 0,
    targetX: 0,
    targetW: 72,
    glossPct: 50,
    targetGlossPct: 50,
    rimAngle: 132,
    targetRimAngle: 132,
    visible: false,
    pressed: false,
    initialized: false,
  };

  let rafId = null;
  let lastTime = performance.now();
  let hoveredIndex = -1;

  const findNearestIndex = (localX) => {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < itemMetrics.length; i += 1) {
      const d = Math.abs(localX - itemMetrics[i].center);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const setHoveredLinkClass = (idx) => {
    if (hoveredIndex === idx) return;
    hoveredIndex = idx;
    links.forEach((link, i) => {
      link.classList.toggle("is-droplet-target", i === idx && spring.visible);
    });
  };

  const positionActivePill = (animate = true) => {
    if (!activePill || itemMetrics.length === 0) return;
    const activeIdx = links.findIndex(
      (link) => link.getAttribute("aria-current") === "location"
    );
    if (activeIdx === -1) {
      activePill.style.opacity = "0";
      return;
    }
    const metric = itemMetrics[activeIdx];
    if (!animate) {
      activePill.style.transition = "none";
    }
    activePill.style.opacity = "1";
    activePill.style.width = `${metric.width}px`;
    activePill.style.transform = `translate3d(${metric.left}px, 0, 0)`;
    if (!animate) {
      void activePill.offsetWidth;
      activePill.style.transition = "";
    }
  };

  const stepSpring = (now) => {
    const dt = Math.min(0.032, Math.max(0.008, (now - lastTime) / 1000));
    lastTime = now;

    if (!allowMotion) {
      spring.x = spring.targetX;
      spring.w = spring.targetW;
      spring.vx = 0;
      spring.vw = 0;
      droplet.style.width = `${spring.w}px`;
      droplet.style.transform = `translate3d(${spring.x}px, 0, 0)`;
      rafId = null;
      return;
    }

    const stiffness = 310;
    const damping = 24;

    const ax = (spring.targetX - spring.x) * stiffness - spring.vx * damping;
    const aw = (spring.targetW - spring.w) * stiffness - spring.vw * damping;

    spring.vx += ax * dt;
    spring.vw += aw * dt;
    spring.x += spring.vx * dt;
    spring.w = Math.max(44, spring.w + spring.vw * dt);

    spring.glossPct +=
      (spring.targetGlossPct - spring.glossPct) * Math.min(1, dt * 16);
    spring.rimAngle +=
      (spring.targetRimAngle - spring.rimAngle) * Math.min(1, dt * 14);

    const speed = Math.abs(spring.vx);
    const stretchX = 1 + Math.min(0.15, speed * 0.00024);
    const squishY = 1 - Math.min(0.08, speed * 0.00013);
    const pressX = spring.pressed ? 1.04 : 1.0;
    const pressY = spring.pressed ? 1.06 : 1.0;

    droplet.style.width = `${spring.w.toFixed(2)}px`;
    droplet.style.setProperty("--gloss-x", `${spring.glossPct.toFixed(1)}%`);
    droplet.style.setProperty("--rim-angle", `${spring.rimAngle.toFixed(1)}deg`);
    droplet.style.transform = `translate3d(${spring.x.toFixed(2)}px, 0, 0) scale(${(
      stretchX * pressX
    ).toFixed(4)}, ${(squishY * pressY).toFixed(4)})`;

    const settled =
      Math.abs(spring.targetX - spring.x) < 0.16 &&
      Math.abs(spring.targetW - spring.w) < 0.16 &&
      Math.abs(spring.vx) < 0.45 &&
      Math.abs(spring.vw) < 0.45;

    if (!settled) {
      rafId = window.requestAnimationFrame(stepSpring);
    } else {
      spring.x = spring.targetX;
      spring.w = spring.targetW;
      spring.vx = 0;
      spring.vw = 0;
      droplet.style.width = `${spring.w.toFixed(2)}px`;
      droplet.style.transform = `translate3d(${spring.x.toFixed(2)}px, 0, 0) scale(${
        spring.pressed ? "1.04, 1.06" : "1, 1"
      })`;
      rafId = null;
    }
  };

  const kickSpring = () => {
    if (rafId === null) {
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(stepSpring);
    }
  };

  const clampTarget = (left, width) => {
    const maxX = Math.max(0, trackRect.width - width);
    return Math.max(0, Math.min(maxX, left));
  };

  const trackPointerAt = (clientX, immediate = false) => {
    if (itemMetrics.length === 0) measure();
    const first = itemMetrics[0];
    const last = itemMetrics[itemMetrics.length - 1];
    if (!first || !last) return;

    const barNorm = Math.max(
      0,
      Math.min(1, (clientX - navRect.left) / Math.max(1, navRect.width))
    );
    nav.style.setProperty("--bar-gloss-x", `${(barNorm * 100).toFixed(1)}%`);

    const rawLocalX = clientX - trackRect.left;
    const clampedX = Math.max(
      first.left,
      Math.min(last.left + last.width, rawLocalX)
    );
    const idx = findNearestIndex(clampedX);
    const metric = itemMetrics[idx];

    const offsetFromCenter = clampedX - metric.center;
    const fluidPull = Math.max(-8, Math.min(8, offsetFromCenter * 0.24));
    const desiredW = metric.width;
    const desiredX = clampTarget(metric.left + fluidPull, desiredW);

    spring.targetX = desiredX;
    spring.targetW = desiredW;
    spring.targetGlossPct = Math.max(
      14,
      Math.min(86, ((clampedX - metric.left) / Math.max(1, metric.width)) * 100)
    );
    spring.targetRimAngle = 116 + barNorm * 36;

    if (!spring.initialized || immediate) {
      spring.x = desiredX;
      spring.w = desiredW;
      spring.vx = 0;
      spring.vw = 0;
      spring.rimAngle = spring.targetRimAngle;
      spring.initialized = true;
    }

    if (!spring.visible) {
      spring.visible = true;
      droplet.classList.add("is-active");
      nav.classList.add("has-droplet");
    }

    setHoveredLinkClass(idx);
    kickSpring();
  };

  const hideDroplet = () => {
    spring.visible = false;
    spring.pressed = false;
    droplet.classList.remove("is-active", "is-pressed");
    nav.classList.remove("has-droplet");
    setHoveredLinkClass(-1);
  };

  nav.addEventListener(
    "pointerenter",
    (event) => {
      if (event.pointerType === "touch") return;
      measure();
      trackPointerAt(event.clientX, true);
    },
    { passive: true }
  );

  nav.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType === "touch") return;
      trackPointerAt(event.clientX, false);
    },
    { passive: true }
  );

  nav.addEventListener("pointerleave", hideDroplet);

  nav.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType === "touch") return;
      spring.pressed = true;
      droplet.classList.add("is-pressed");
      trackPointerAt(event.clientX, false);
    },
    { passive: true }
  );

  window.addEventListener(
    "pointerup",
    () => {
      if (!spring.pressed) return;
      spring.pressed = false;
      droplet.classList.remove("is-pressed");
      kickSpring();
    },
    { passive: true }
  );

  links.forEach((link, idx) => {
    link.addEventListener("focus", () => {
      measure();
      const metric = itemMetrics[idx];
      if (!metric) return;
      spring.targetW = metric.width;
      spring.targetX = clampTarget(metric.left, metric.width);
      spring.targetGlossPct = 50;
      spring.targetRimAngle = 132;
      if (!spring.visible) {
        spring.x = spring.targetX;
        spring.w = spring.targetW;
        spring.visible = true;
        spring.initialized = true;
        droplet.classList.add("is-active");
        nav.classList.add("has-droplet");
      }
      setHoveredLinkClass(idx);
      kickSpring();
    });
  });

  nav.addEventListener("focusout", (event) => {
    if (!nav.contains(event.relatedTarget)) {
      hideDroplet();
    }
  });

  const observer = new MutationObserver(() => {
    positionActivePill(true);
  });
  links.forEach((link) => {
    observer.observe(link, {
      attributes: true,
      attributeFilter: ["aria-current"],
    });
  });

  const resizeObserver = new ResizeObserver(measure);
  resizeObserver.observe(track);
  window.addEventListener("resize", measure, { passive: true });
  document.fonts?.ready?.then(measure);
  measure();
}
