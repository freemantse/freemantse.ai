// The primary nav. Hrefs end in "/" so links go straight to the page instead of
// through a redirect (/projects → /projects/).
export const nav = [
  { href: "/", label: "overview" },
  { href: "/projects/", label: "projects" },
  { href: "/thoughts/", label: "thoughts" },
  { href: "/contact/", label: "contact" },
];

const trim = (p: string) => p.replace(/\/$/, "") || "/";

/** Whether the nav entry `href` is the current section for `path` (used on the server
 *  to mark the current tab, and in the browser to know where a tap is heading). */
export const navMatches = (path: string, href: string) => {
  const p = trim(path);
  const h = trim(href);
  return h === "/" ? p === "/" : p.startsWith(h);
};
