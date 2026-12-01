// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";

// All pages are prerendered to static HTML. Only /api/contact runs on demand
// (it sets `export const prerender = false`) as a Cloudflare Worker.
export default defineConfig({
  site: "https://freemantse.ai",
  output: "static",
  adapter: cloudflare({ imageService: "compile" }),
  session: false,
  integrations: [mdx(), sitemap()],
  devToolbar: { enabled: false },
  prefetch: { prefetchAll: true, defaultStrategy: "viewport" },
});
