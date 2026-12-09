import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const thoughts = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/thoughts" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
  }),
});

const projects = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/projects" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    // dive log number: explicit so it never shifts when an older project is added later
    log: z.number().int().positive(),
    // http(s) only: these become plain hrefs on the project page
    link: z.url({ protocol: /^https?$/ }).optional(),
    repo: z.url({ protocol: /^https?$/ }).optional(),
    // the project's own app icon, a path under /public, shown beside the title
    icon: z.string().startsWith("/").optional(),
    // the project is this site: show a button that hides the UI instead of a "live" link
    tryHere: z.boolean().default(false),
    draft: z.boolean().default(false),
  }),
});

export const collections = { thoughts, projects };
