/**
 * Day / night theme.
 * - `data-theme` on <html>, saved in localStorage, falls back to the OS setting.
 * - An inline <head> script applies it before first paint (no flash).
 * - Toggling uses the View Transitions API: the new theme spreads out like a
 *   ripple from the toggle button.
 */
import type { Theme } from "../ocean/colors";

export const THEME_KEY = "freeman-theme";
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

export function applyTheme(t: Theme) {
  root.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[t]);
  syncToggle();
  for (const fn of listeners) fn(t);
}

export function toggleTheme(origin?: Element | null) {
  const next: Theme = currentTheme() === "day" ? "night" : "day";
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // the API is stashed by the inline head script (page navigation must not use it)
  const startVT = (window as unknown as { __startVT?: Document["startViewTransition"] }).__startVT;
  if (!startVT || reduce) {
    applyTheme(next);
    return;
  }
  const r = origin?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : innerWidth / 2;
  const y = r ? r.top + r.height / 2 : 0;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.dataset.vt = "theme";
  const vt = startVT.call(document, () => applyTheme(next));
  vt.ready
    .then(() =>
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
      ),
    )
    .catch(() => {});
  vt.finished.finally(() => delete root.dataset.vt);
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
