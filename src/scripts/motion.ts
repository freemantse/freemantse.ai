// Motion shared by the page scripts. The curves live in global.css (:root) so CSS and
// the Web Animations API move alike.
export const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A CSS custom property's value from :root, e.g. curve("--spring"). */
export const curve = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
