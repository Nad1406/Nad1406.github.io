import "../css/style.css";
import initWaterFluid from "./water-fluid";
import initLiquidNav from "./liquid-nav";
import initAppleScroll from "./apple-scroll";

initWaterFluid();
initLiquidNav();
initAppleScroll();

// Interactive soft water-glass sheen tracking on crystal surfaces
if (
  window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
  window.matchMedia("(prefers-reduced-motion: no-preference)").matches
) {
  const surfaces = document.querySelectorAll(".crystal-surface");
  surfaces.forEach((surface) => {
    let rect = surface.getBoundingClientRect();
    const ro = new ResizeObserver(() => {
      rect = surface.getBoundingClientRect();
    });
    ro.observe(surface);

    surface.addEventListener(
      "pointerenter",
      () => {
        rect = surface.getBoundingClientRect();
      },
      { passive: true }
    );

    surface.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerType === "touch") return;
        surface.style.setProperty("--mouse-x", `${event.clientX - rect.left}px`);
        surface.style.setProperty("--mouse-y", `${event.clientY - rect.top}px`);
      },
      { passive: true }
    );
  });
}

// Scroll-spy for floating Liquid Glass navbar links
const navLinks = Array.from(document.querySelectorAll("a[data-nav-link]"));
const trackedSections = Array.from(
  document.querySelectorAll("main section[id]")
);

if (navLinks.length > 0 && trackedSections.length > 0) {
  const setActiveNav = (activeId) => {
    navLinks.forEach((link) => {
      const targetId = link.getAttribute("href")?.slice(1);
      if (targetId === activeId) {
        link.setAttribute("aria-current", "location");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  };

  const spyObserver = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio);

      if (visible.length > 0) {
        setActiveNav(visible[0].target.id);
      }
    },
    {
      rootMargin: "-28% 0px -56% 0px",
      threshold: [0.1, 0.35, 0.6],
    }
  );

  trackedSections.forEach((section) => spyObserver.observe(section));
}

// Copy email action with accessible live-region feedback
const copyEmailBtn = document.querySelector("#copy-email-btn");
const copyEmailLabel = document.querySelector("#copy-email-label");
const copyEmailStatus = document.querySelector("#copy-email-status");

if (copyEmailBtn && copyEmailLabel && copyEmailStatus) {
  const emailAddress = "oneone2683@gmail.com";
  let resetTimer = null;

  const fallbackCopy = (text) => {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    document.body.appendChild(helper);
    helper.select();
    document.execCommand("copy");
    document.body.removeChild(helper);
  };

  copyEmailBtn.addEventListener("click", async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(emailAddress);
      } else {
        fallbackCopy(emailAddress);
      }

      copyEmailLabel.textContent = "Email Copied";
      copyEmailStatus.textContent = "Copied to clipboard";

      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        copyEmailLabel.textContent = "Copy Email";
        copyEmailStatus.textContent = "";
      }, 2500);
    } catch {
      copyEmailLabel.textContent = emailAddress;
      copyEmailStatus.textContent = emailAddress;
    }
  });
}
