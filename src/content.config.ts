import { defineCollection, reference } from "astro:content";
import { file, glob } from "astro/loaders";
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
    // the project is this site: show a button that hides the UI instead of a "live" link
    tryHere: z.boolean().default(false),
    draft: z.boolean().default(false),
  }),
});

// one YAML file for the whole shelf: a book is a few lines, not a page
const reading = defineCollection({
  loader: file("./src/content/reading.yaml"),
  schema: z.object({
    title: z.string(),
    author: z.string(),
    status: z.enum(["reading", "finished"]),
    // month finished, e.g. 2026-11 (only for finished books)
    finished: z.coerce.date().optional(),
    // one line on what stuck
    note: z.string().optional(),
    tags: z.array(z.string()).default([]),
    // slug of a thoughts post if I wrote a longer review (the build fails if it doesn't exist)
    thought: reference("thoughts").optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { thoughts, projects, reading };
