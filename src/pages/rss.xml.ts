import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { getCollection } from "astro:content";

export async function GET(context: APIContext) {
  const posts = (await getCollection("thoughts", ({ data }) => !data.draft)).sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
  return rss({
    title: "Freeman Tse: thoughts",
    description: "Notes and write-ups from freemantse.ai",
    site: context.site ?? "https://freemantse.ai",
    items: posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: `/thoughts/${p.id}/`,
      categories: p.data.tags,
    })),
  });
}
