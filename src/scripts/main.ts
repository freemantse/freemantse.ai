import { initTheme } from "../theme/theme";
import { bootOcean, canDive, getOcean } from "../ocean/index";
import type { OceanStatus } from "../ocean/engine";
import { navMatches } from "../data/nav";
import { curve, reduceMotion } from "./motion";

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
// The router swaps the DOM directly; we animate around it with the Web Animations API,
// so the ocean and glass panels never stop or flash. Pages slide the way you went: a
// tab to the right brings the next page in from the right (a link within the page, or
// Forward, also goes right; Back goes left). On a tap the page slips out while the
// next one loads, then the new panels slide in one after another on a soft spring.
// Meanwhile the highlight pill stretches across to the tapped tab.
const OUT_MS = 150; // the old page slipping out
const IN_MS = 440; // a new panel sliding in
const STAGGER_MS = 40;
const LEAD_MS = 300; // the pill's leading edge
const TRAIL_MS = 500; // its trailing edge, catching up

const tabs = () => [...document.querySelectorAll<HTMLAnchorElement>(".site-nav a")];
const activeTab = () => tabs().find((a) => a.getAttribute("aria-current") === "page");
const tabFor = (url: URL) => tabs().find((a) => navMatches(url.pathname, new URL(a.href).pathname));
// a tab's resting colours, from one that is neither current nor hovered
const restLook = () => {
  const t = document.querySelector(".site-nav a:not([aria-current]):not(:hover)");
  return t && look(t);
};
const look = (el: Element) => {
  const cs = getComputedStyle(el);
  return { color: cs.color, borderColor: cs.borderColor };
};
// The page's glass panels, in order. Animate each panel itself, never an ancestor: an
// ancestor with opacity < 1 cuts the panels off from the ocean, so they lose their blur.
const pagePanels = () => {
  const main = document.querySelector("main");
  return main ? [...main.children].flatMap((c) => (c.matches(".glass") || !c.querySelector(".glass") ? [c] : [...c.querySelectorAll(".glass")])) : [];
};
// The pill stretches: its leading edge sets off first and the trailing edge catches up.
// Offsets are its CSS left/right inside the current tab.
function stretch(pill: HTMLElement, from: [number, number], to: [number, number], fill: FillMode = "none") {
  const rightward = to[0] > from[0];
  const opts = (duration: number) => ({ duration, easing: curve("--spring"), fill });
  return [
    pill.animate([{ right: `${from[1]}px` }, { right: `${to[1]}px` }], opts(rightward ? LEAD_MS : TRAIL_MS)),
    pill.animate([{ left: `${from[0]}px` }, { left: `${to[0]}px` }], opts(rightward ? TRAIL_MS : LEAD_MS)),
  ];
}

let dir = 1; // 1: the next page comes in from the right; -1: from the left
let leaving: Animation[] = []; // the old page slipping out
let sliding: Animation[] = []; // the pill and tab colours, restarted by a second tap
let slide: { from: DOMRect; at: number } | null = null; // where and when the pill set off
let navs = 0; // counts taps, to tell an abandoned navigation from one replaced by a newer tap
document.addEventListener("astro:before-preparation", (ev) => {
  const e = ev as unknown as { to: URL; direction: string; signal: AbortSignal; loader: () => Promise<void> };
  const from = activeTab();
  const to = tabFor(e.to);
  const pill = from?.querySelector<HTMLElement>(".nav-pill");
  const p = pill?.getBoundingClientRect(); // read before cancelling: it may be mid-stretch
  for (const a of sliding) a.cancel();
  sliding = [];
  const all = tabs();
  dir = from && to && to !== from ? Math.sign(all.indexOf(to) - all.indexOf(from)) : e.direction === "back" ? -1 : 1;
  if (reduceMotion()) return;

  // a second tap before the page arrives keeps the exit already under way
  if (!leaving.length) {
    const ease = curve("--ease-out");
    leaving = pagePanels().map((el) => el.animate({ opacity: 0, transform: `translateX(${-dir * 24}px)` }, { duration: OUT_MS, easing: ease, fill: "forwards" }));
  }
  const load = e.loader;
  const wait = leaving.map((a) => a.finished.catch(() => {}));
  e.loader = async () => {
    await Promise.all([load(), ...wait]);
  };
  // abandoned with no newer tap taking over: bring the old page back
  const seq = ++navs;
  e.signal.addEventListener("abort", () =>
    setTimeout(() => {
      if (seq !== navs) return;
      for (const a of [...leaving, ...sliding]) a.cancel();
      leaving = [];
      sliding = [];
      slide = null;
    }, 50),
  );

  // stretch the pill from wherever it is now (perhaps mid-stretch) to the tapped tab
  if (!from || !pill || !p || !to) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (Math.abs(a.top - b.top) > 1) return; // tabs wrapped onto two rows: no sideways slide
  slide = { from: p, at: performance.now() };
  // the pill's CSS inset is -1px (it covers the tab's border), so offsets are 1px out
  sliding.push(...stretch(pill, [p.left - a.left - 1, a.right - p.right - 1], [b.left - a.left - 1, a.right - b.right - 1], "forwards"));
  const off = restLook();
  if (to !== from && off) {
    const on = look(from);
    const opts: KeyframeAnimationOptions = { duration: LEAD_MS, easing: curve("--spring"), fill: "forwards" };
    sliding.push(to.animate([off, on], opts), from.animate([on, off], opts));
  }
});

// Where the pill set off and how far into its stretch it is, so the new page's pill
// carries on the very same movement.
let pillFrom: DOMRect | null = null;
let elapsed = 0;
document.addEventListener("astro:before-swap", () => {
  const tab = activeTab();
  pillFrom = slide?.from ?? (tab?.querySelector(".nav-pill") ?? tab)?.getBoundingClientRect() ?? null;
  elapsed = slide ? performance.now() - slide.at : 0;
});

document.addEventListener("astro:after-swap", () => {
  leaving = []; // they belonged to the old page, which is gone
  sliding = [];
  slide = null;
  if (reduceMotion()) return;
  const spring = curve("--spring");
  pagePanels().forEach((p, i) =>
    p.animate([{ opacity: 0, transform: `translateX(${dir * 36}px)` }, { opacity: 1, transform: "none" }], {
      duration: IN_MS,
      delay: Math.min(i, 4) * STAGGER_MS,
      easing: spring,
      fill: "backwards",
    }),
  );
  carryOnPill();
});

function carryOnPill() {
  const link = activeTab();
  const pill = link?.querySelector<HTMLElement>(".nav-pill");
  if (!link || !pill || !pillFrom || elapsed >= TRAIL_MS) return;
  const to = pill.getBoundingClientRect();
  const left = pillFrom.left - to.left;
  const right = to.right - pillFrom.right;
  if ((Math.abs(left) <= 1 && Math.abs(right) <= 1) || Math.abs(pillFrom.top - to.top) > 1) return;
  const moves = stretch(pill, [left - 1, right - 1], [-1, -1]);
  const off = restLook();
  if (off) moves.push(link.animate([off, look(link)], { duration: LEAD_MS, easing: curve("--spring") }));
  for (const m of moves) m.currentTime = elapsed;
}

// ---------------- clips: silent loops play only while on screen ----------------
// They ship with preload="none", so no video bytes load until one scrolls into view.
// With reduced motion they stay still and get controls instead.
let clipObserver: IntersectionObserver | null = null;
function watchClips() {
  clipObserver?.disconnect();
  const clips = document.querySelectorAll<HTMLVideoElement>("video[data-inview]");
  if (!clips.length) return;
  if (reduceMotion()) {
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

// the sticky head's height, for scroll-padding-top in global.css (the tabs can wrap)
const headObserver = new ResizeObserver(([e]) =>
  document.documentElement.style.setProperty("--head-h", `${Math.ceil(e.borderBoxSize[0].blockSize)}px`),
);

// Links that leave the site (GitHub, LinkedIn, sources in posts) open in a new tab, so the
// sea and the reader's place on this page stay put. Internal links keep the same tab.
function externalLinksInNewTab() {
  for (const a of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (!/^https?:$/.test(a.protocol) || a.host === location.host) continue;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
}

document.addEventListener("astro:page-load", () => {
  externalLinksInNewTab();
  headObserver.disconnect();
  const head = document.querySelector(".site-head");
  if (head) headObserver.observe(head);
  pathCrumb();
  syncUi();
  const s = getOcean()?.status();
  if (s) status = s;
  renderStatus();
  watchClips();
});
