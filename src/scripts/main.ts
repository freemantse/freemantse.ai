import { initTheme } from "../theme/theme";
import { bootOcean, canDive, getOcean } from "../ocean/index";
import type { OceanStatus } from "../ocean/engine";

const root = document.documentElement;
const UI_KEY = "freeman-ui-hidden";

// ---------------- theme + ocean ----------------
initTheme();
bootOcean();

// ---------------- hide / show the interface ----------------
function syncUi() {
  const hidden = root.dataset.uiHidden === "true";
  for (const b of document.querySelectorAll<HTMLElement>("[data-ui-toggle]")) {
    b.setAttribute("aria-pressed", String(hidden));
    // buttons with visible text (e.g. "try it yourself") keep it as their name
    if (b.textContent?.trim()) continue;
    b.setAttribute("aria-label", hidden ? "Show interface" : "Hide interface to watch the ocean");
  }
}
function setUiHidden(h: boolean) {
  root.dataset.uiHidden = String(h);
  try {
    sessionStorage.setItem(UI_KEY, h ? "1" : "0");
  } catch {}
  syncUi();
}
document.addEventListener("click", (e) => {
  const t = e.target as Element | null;
  if (t?.closest("[data-ui-toggle]")) {
    setUiHidden(root.dataset.uiHidden !== "true");
    return;
  }
  if (t?.closest("[data-dive]")) {
    document.dispatchEvent(new CustomEvent("ocean:dive"));
  }
  // clicking the water only makes bubbles (the ocean engine handles that); Space starts a dive
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && root.dataset.uiHidden === "true" && getOcean()?.mode === "ambient") setUiHidden(false);
});

// ---------------- Space: start a dive (desktop, interface hidden only) ----------------
// With the interface showing, Space keeps its normal job (scrolling, typing in the palette).
document.addEventListener("keydown", (e) => {
  if (e.key !== " " || e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (root.dataset.uiHidden !== "true") return;
  // leave Space alone where it already means something: typing, buttons, links, open dialogs
  // (the eye button is the exception: it keeps focus after being clicked, so Space would
  // "click" it again and bring the interface back instead of diving)
  const t = e.target as Element | null;
  const eye = t?.closest<HTMLElement>("[data-ui-toggle]");
  if (!eye && t?.closest("input, textarea, select, button, a, summary, [contenteditable], [role=button], dialog")) return;
  if (document.querySelector("dialog[open]")) return;
  if (!canDive() || getOcean()?.mode !== "ambient") return;
  e.preventDefault();
  eye?.blur(); // a focused button would still fire its click on keyup
  document.dispatchEvent(new CustomEvent("ocean:dive"));
});

// ---------------- command palette ----------------
const openPalette = (mode?: "search" | "log") => import("../palette/palette").then((m) => m.openPalette(mode));
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.altKey) return;
  if (getOcean()?.mode === "game") return;
  const typing = (e.target as Element | null)?.closest("input, textarea, select, [contenteditable]");
  const k = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey);
  const slash = e.key === "/" && !typing && !e.metaKey && !e.ctrlKey;
  if (k || slash) {
    e.preventDefault();
    void openPalette();
  }
});
document.addEventListener("click", (e) => {
  if ((e.target as Element | null)?.closest("[data-palette-open]")) void openPalette();
  if ((e.target as Element | null)?.closest("[data-log-open]")) void openPalette("log");
});

// ---------------- footer status bar ----------------
const clockFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Hong_Kong", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function tick() {
  const el = document.querySelector("[data-clock]");
  if (el) el.textContent = `${clockFmt.format(new Date())} HKT`;
  setTimeout(tick, 1000 - (Date.now() % 1000));
}
tick();

let status: OceanStatus | null = null;
function renderStatus() {
  const sea = document.querySelector("[data-sea]");
  const depth = document.querySelector("[data-depth]");
  if (!status) return;
  const c = status.condition;
  if (sea) {
    sea.textContent = c.name;
    sea.setAttribute("title", `${c.blurb} · seed ${status.seed}`);
  }
  if (depth) {
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const f = Math.min(1, Math.max(0, scrollY / max));
    const m = c.depth[0] + (c.depth[1] - c.depth[0]) * (0.25 + f * 0.5);
    depth.textContent = `${Math.round(m)} m`;
  }
}
document.addEventListener("ocean:status", (e) => {
  status = (e as CustomEvent<OceanStatus>).detail;
  renderStatus();
});
addEventListener("scroll", () => requestAnimationFrame(renderStatus), { passive: true });

function pathCrumb() {
  const el = document.querySelector("[data-crumb]");
  if (!el) return;
  const p = location.pathname.replace(/\/$/, "");
  el.textContent = `~/ocean${p || "/overview"}`;
}

// ---------------- page change animation ----------------
// The router swaps the DOM instantly; we animate only what changed, with the Web
// Animations API, so the ocean and glass panels never stop or flash.
let pillFrom: DOMRect | null = null;
document.addEventListener("astro:before-swap", () => {
  pillFrom = document.querySelector(".site-nav a[aria-current='page']")?.getBoundingClientRect() ?? null;
});
document.addEventListener("astro:after-swap", () => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;
  document.querySelector("main")?.animate(
    [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
    { duration: 260, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)" },
  );
  const pill = document.querySelector<HTMLElement>(".site-nav a[aria-current='page']");
  if (pill && pillFrom) {
    const to = pill.getBoundingClientRect();
    const dx = pillFrom.left - to.left;
    if (Math.abs(dx) > 1) {
      pill.animate([{ transform: `translateX(${dx}px)`, width: `${pillFrom.width}px` }, { transform: "none", width: `${to.width}px` }], {
        duration: 300,
        easing: "cubic-bezier(0.22, 0.61, 0.36, 1)",
      });
    }
  }
});

// ---------------- clips: silent loops play only while on screen ----------------
// They ship with preload="none", so no video bytes load until one scrolls into view.
// With reduced motion they stay still and get controls instead.
let clipObserver: IntersectionObserver | null = null;
function watchClips() {
  clipObserver?.disconnect();
  const clips = document.querySelectorAll<HTMLVideoElement>("video[data-inview]");
  if (!clips.length) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const v of clips) v.controls = true;
    return;
  }
  clipObserver = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const v = e.target as HTMLVideoElement;
        if (e.isIntersecting) v.play().catch(() => (v.controls = true));
        else v.pause();
      }
    },
    { threshold: 0.5 },
  );
  for (const v of clips) clipObserver.observe(v);
}

document.addEventListener("astro:page-load", () => {
  pathCrumb();
  syncUi();
  const s = getOcean()?.status();
  if (s) status = s;
  renderStatus();
  watchClips();
});
