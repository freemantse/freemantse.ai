/**
 * Day / night theme.
 * - `data-theme` on <html>, saved in localStorage, falls back to the OS setting.
 * - An inline <head> script applies it before first paint (no flash).
 * - Toggling uses the View Transitions API: the new theme spreads out like a
 *   ripple from the toggle button.
 */
import { mix, rgb, type RGB, type Theme } from "../ocean/colors";
import { curve, reduceMotion } from "../scripts/motion";

const THEME_KEY = "freeman-theme";
const root = document.documentElement;
const listeners = new Set<(t: Theme) => void>();
const THEME_COLOR: Record<Theme, string> = { day: "#86dbe2", night: "#0b1f3a" };

export const currentTheme = (): Theme => (root.dataset.theme === "day" ? "day" : "night");

export function onThemeChange(fn: (t: Theme) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "day" || v === "night" ? v : null;
  } catch {
    return null;
  }
}

function syncToggle() {
  const t = currentTheme();
  for (const b of document.querySelectorAll<HTMLElement>("[data-theme-toggle]")) {
    b.setAttribute("aria-pressed", String(t === "night"));
    b.setAttribute("aria-label", t === "night" ? "Switch to day" : "Switch to night");
    b.title = t === "night" ? "surface (day)" : "dive (night)";
  }
}

function applyTheme(t: Theme) {
  root.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[t]);
  syncToggle();
  for (const fn of listeners) fn(t);
}

const RIPPLE_MS = 520;
const SETTLE_MS = 350; // panels easing from their solid stand-in back to glass (global.css)
let busy = false;

function toggleTheme(origin?: Element | null) {
  // One switch at a time: taps while the page is still changing colour are ignored, so
  // quick repeated taps can't pile ripples on top of each other.
  if (busy) return;
  const next: Theme = currentTheme() === "day" ? "night" : "day";
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
  // the API is stashed by the inline head script (page navigation must not use it)
  const startVT = (window as unknown as { __startVT?: Document["startViewTransition"] }).__startVT;
  if (!startVT || reduceMotion()) {
    applyTheme(next);
    return;
  }
  busy = true;
  const r = origin?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : innerWidth / 2;
  const y = r ? r.top + r.height / 2 : 0;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.dataset.vt = "theme";
  let vt: ViewTransition;
  try {
    frostPanels();
    vt = startVT.call(document, () => {
      applyTheme(next);
      frostPanels();
    });
  } catch {
    // no ripple after all: switch straight away rather than leave the toggle locked
    delete root.dataset.vt;
    for (const el of glassPanels()) el.style.removeProperty("--frost");
    busy = false;
    if (currentTheme() !== next) applyTheme(next);
    return;
  }
  vt.ready
    .then(() =>
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: RIPPLE_MS, easing: curve("--ease"), pseudoElement: "::view-transition-new(root)" },
      ),
    )
    .catch(() => {});
  vt.finished.finally(() => {
    root.dataset.vtSettle = "";
    delete root.dataset.vt;
    for (const el of glassPanels()) el.style.removeProperty("--frost");
    setTimeout(() => {
      delete root.dataset.vtSettle;
      busy = false;
    }, SETTLE_MS);
  });
}

// The theme ripple runs on snapshots of the page, and Safari on iPhone leaves the
// panels' backdrop blur out of them, so the glass turned see-through for the whole
// ripple. For the ripple, each panel is filled (--frost) with the colour its glass
// shows: its tint laid over the blurred, saturated sea behind it, sampled from the
// ocean canvas. Then the snapshots look like the live page and nothing shifts after.
// A nav tab draws its glass on ::before (global.css), so its tint is read from there.
const glassPanels = () => document.querySelectorAll<HTMLElement>(".glass, .site-nav a");
const GRID = 48; // the sea is read once, shrunk to a GRID-wide thumbnail

function frostPanels() {
  const sea = document.querySelector<HTMLCanvasElement>("canvas[data-ocean]");
  if (!sea?.width) return;
  const w = GRID;
  const h = Math.max(1, Math.round((GRID * innerHeight) / innerWidth));
  const ctx = Object.assign(document.createElement("canvas"), { width: w, height: h }).getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.imageSmoothingQuality = "high";
  let px: Uint8ClampedArray;
  try {
    ctx.drawImage(sea, 0, 0, w, h);
    px = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return;
  }
  const els = [...glassPanels()];
  for (const el of els) el.style.removeProperty("--frost");
  // read every panel's tint and box first, then write, so style is worked out once
  const plan = els.map((el) => {
    const cs = getComputedStyle(el, el.matches(".site-nav a") ? "::before" : null);
    const filter = cs.backdropFilter || cs.getPropertyValue("-webkit-backdrop-filter"); // iOS 17 and older: prefixed only
    return { el, box: el.getBoundingClientRect(), tint: rgba(cs.backgroundColor), sat: Number(/saturate\(([\d.]+)\)/.exec(filter)?.[1] ?? 1) };
  });
  const gx = w / innerWidth;
  const gy = h / innerHeight;
  for (const { el, box, tint, sat } of plan) {
    const x0 = Math.max(0, Math.floor(box.left * gx)), x1 = Math.min(w, Math.ceil(box.right * gx));
    const y0 = Math.max(0, Math.floor(box.top * gy)), y1 = Math.min(h, Math.ceil(box.bottom * gy));
    if (!tint || x1 <= x0 || y1 <= y0) continue; // off screen: not in the snapshot
    const sum: RGB = [0, 0, 0];
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4;
        sum[0] += px[i];
        sum[1] += px[i + 1];
        sum[2] += px[i + 2];
      }
    const n = (x1 - x0) * (y1 - y0);
    const behind = saturate([sum[0] / n, sum[1] / n, sum[2] / n], sat);
    el.style.setProperty("--frost", rgb(mix(behind, tint.c, tint.a)));
  }
}

function rgba(css: string): { c: RGB; a: number } | null {
  const m = css.match(/[\d.]+/g);
  return m && m.length >= 3 ? { c: [+m[0], +m[1], +m[2]], a: m[3] === undefined ? 1 : +m[3] } : null;
}

// the CSS saturate() filter, as its colour matrix
function saturate([r, g, b]: RGB, s: number): RGB {
  const c = (v: number) => Math.min(255, Math.max(0, v));
  return [
    c((0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b),
    c((0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b),
    c((0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b),
  ];
}

export function initTheme() {
  document.addEventListener("click", (e) => {
    const b = (e.target as Element | null)?.closest("[data-theme-toggle]");
    if (b) toggleTheme(b);
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (!stored()) applyTheme(e.matches ? "night" : "day");
  });
  // ClientRouter swaps <html> attributes: carry the theme over to the new page
  document.addEventListener("astro:before-swap", (e) => {
    const doc = (e as unknown as { newDocument: Document }).newDocument;
    doc.documentElement.dataset.theme = currentTheme();
    if (root.dataset.uiHidden) doc.documentElement.dataset.uiHidden = root.dataset.uiHidden;
  });
  document.addEventListener("astro:page-load", syncToggle);
  syncToggle();
}
