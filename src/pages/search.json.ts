/** Build-time search index for the command palette. */
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";

export const GET: APIRoute = async () => {
  const thoughts = await getCollection("thoughts", ({ data }) => !data.draft);
  const projects = await getCollection("projects", ({ data }) => !data.draft);
  const books = await getCollection("reading", ({ data }) => !data.draft);
  const index = [
    { kind: "page", title: "overview", url: "/", hint: "home about experience education skills" },
    { kind: "page", title: "projects", url: "/projects", hint: "work portfolio gallery" },
    { kind: "page", title: "thoughts", url: "/thoughts", hint: "blog writing posts notes" },
    { kind: "page", title: "reading", url: "/reading", hint: "books bookshelf reading list" },
    { kind: "page", title: "contact", url: "/contact", hint: "email message hire" },
    ...thoughts.map((t) => ({ kind: "thought", title: t.data.title, url: `/thoughts/${t.id}`, hint: `${t.data.tags.join(" ")} ${t.data.description}` })),
    ...projects.map((p) => ({ kind: "project", title: p.data.title, url: `/projects/${p.id}`, hint: `${p.data.tags.join(" ")} ${p.data.description}` })),
    ...books.map((b) => ({ kind: "book", title: b.data.title, url: `/reading#${b.id}`, hint: `${b.data.author} ${b.data.tags.join(" ")} ${b.data.note ?? ""}` })),
  ];
  return new Response(JSON.stringify(index), { headers: { "content-type": "application/json" } });
};
