/**
 * Command palette, opened with "/" or ⌘K and lazy-loaded on first use.
 * Searches a build-time index (/search.json) plus built-in commands. Every typed
 * word must appear in an item. "cd", "open" and "ls" prefixes are ignored, so
 * `cd thoughts` works.
 */
import { navigate } from "astro:transitions/client";
import { SPECIES, type Rarity } from "../ocean/species/catalog";
import { readLog } from "../ocean/fieldlog";
import { canDive, getOcean } from "../ocean/index";
import { fnv1a } from "../ocean/rng";

interface IndexEntry {
  kind: "page" | "thought" | "project";
  title: string;
  url: string;
  hint?: string;
}

interface Item {
  kind: string;
  label: string;
  detail: string;
  hay: string;
  run: () => void;
  keep?: boolean; // keep the palette open after running
}

let dialog: HTMLDialogElement | null = null;
let input: HTMLInputElement;
let list: HTMLUListElement;
let foot: HTMLParagraphElement;
let items: Item[] = [];
let shown: Item[] = [];
let active = 0;
let indexP: Promise<IndexEntry[]> | null = null;
let view: "search" | "log" = "search";

const RARITY_MARK: Record<Rarity, string> = { common: "·", uncommon: "··", rare: "★", legendary: "★★" };
const fire = (name: string, detail?: unknown) => document.dispatchEvent(new CustomEvent(name, { detail }));
const go = (url: string) => void navigate(url);

function commands(entries: IndexEntry[]): Item[] {
  const cmd = (label: string, detail: string, run: () => void, keep = false, kind = "cmd"): Item => ({
    kind, label, detail, hay: `${label} ${detail}`.toLowerCase(), run, keep,
  });
  const out: Item[] = [cmd("theme", "toggle day / night", () => document.querySelector<HTMLElement>("[data-theme-toggle]")?.click())];
  if (canDive()) out.push(cmd("dive", "explore the sea yourself (WASD)", () => fire("ocean:dive")));
  out.push(
    cmd("reroll", "roll a brand-new random sea", () => fire("ocean:reroll")),
    cmd("species", "every species you've spotted while diving", () => showLog(), true),
    cmd("share", "copy a link to this exact sea", () => {
      const o = getOcean();
      const url = new URL(location.href);
      if (o) url.searchParams.set("seed", String(o.seed));
      void navigator.clipboard?.writeText(url.toString());
    }),
    cmd(document.documentElement.dataset.uiHidden === "true" ? "show ui" : "hide ui", "just watch the ocean", () => document.querySelector<HTMLElement>("[data-ui-toggle]")?.click()),
  );
  const posts = entries.filter((e) => e.kind === "thought");
  if (posts.length) out.push(cmd("random", "open a random thought", () => go(posts[Math.floor(Math.random() * posts.length)].url)));
  out.push(cmd("rss", "subscribe to new thoughts", () => (location.href = "/rss.xml")));
  for (const s of SPECIES) {
    out.push(cmd(`spawn ${s.name}`, `${s.rarity} ${RARITY_MARK[s.rarity]}`, () => fire("ocean:spawn", s.id), false, "spawn"));
  }
  return out;
}

function build(entries: IndexEntry[]) {
  return [
    ...entries.map((e) => ({
      kind: e.kind,
      label: e.title,
      detail: e.url,
      hay: `${e.kind} ${e.title} ${e.hint ?? ""} ${e.url}`.toLowerCase(),
      run: () => go(e.url),
    })),
    ...commands(entries),
  ];
}

function filter(q: string): Item[] {
  const raw = q.trim().toLowerCase();
  const seed = raw.match(/^seed\s+(\S+)/);
  if (seed) {
    const s = /^\d+$/.test(seed[1]) ? Number(seed[1]) >>> 0 : fnv1a(seed[1]);
    return [{ kind: "cmd", label: `seed ${seed[1]}`, detail: "load this exact sea", hay: "", run: () => getOcean()?.reroll(s || 1) }];
  }
  const text = raw.replace(/^(cd|open|ls)\s+/, "").replace(/^~?\//, "");
  if (!text) return items.filter((i) => i.kind === "page" || i.kind === "cmd");
  const words = text.split(/\s+/);
  return items
    .filter((i) => words.every((w) => i.hay.includes(w)))
    .sort((a, b) => Number(b.label.toLowerCase().startsWith(text)) - Number(a.label.toLowerCase().startsWith(text)) || (a.kind === "spawn" ? 1 : 0) - (b.kind === "spawn" ? 1 : 0))
    .slice(0, 9);
}

function row(kind: string, label: string, detail: string, i: number) {
  const li = document.createElement("li");
  li.id = `palette-opt-${i}`;
  li.className = "palette-item";
  li.setAttribute("role", "option");
  li.setAttribute("aria-selected", String(i === active));
  const k = document.createElement("span");
  k.className = "palette-kind";
  k.textContent = kind;
  const l = document.createElement("span");
  l.className = "palette-label";
  l.textContent = label;
  const d = document.createElement("span");
  d.className = "palette-detail";
  d.textContent = detail;
  li.append(k, l, d);
  return li;
}

function render() {
  view = "search";
  shown = filter(input.value);
  active = Math.min(active, Math.max(0, shown.length - 1));
  list.replaceChildren(
    ...shown.map((it, i) => {
      const li = row(it.kind, it.label, it.detail, i);
      li.addEventListener("pointermove", () => select(i));
      li.addEventListener("click", () => run());
      return li;
    }),
  );
  if (!shown.length) {
    const li = document.createElement("li");
    li.className = "palette-empty";
    li.textContent = `command not found: ${input.value.trim()}`;
    list.append(li);
  }
  input.setAttribute("aria-activedescendant", shown.length ? `palette-opt-${active}` : "");
  foot.textContent = "↑↓ select · enter run · esc close";
}

function showLog() {
  view = "log";
  const log = readLog();
  const seen = SPECIES.filter((s) => log[s.id]).length;
  const rows = SPECIES.map((s, i) => {
    const e = log[s.id];
    return row(RARITY_MARK[s.rarity], e ? s.name : "? ? ?", e ? `seen ×${e.count}` : s.rarity, i);
  });
  rows.forEach((r) => r.setAttribute("aria-selected", "false"));
  list.replaceChildren(...rows);
  foot.textContent = `species · ${seen}/${SPECIES.length} spotted · type dive to find more · backspace to go back`;
  input.value = "";
  input.placeholder = "species spotted";
}

function select(i: number) {
  if (i === active || view !== "search") return;
  list.children[active]?.setAttribute("aria-selected", "false");
  active = i;
  list.children[active]?.setAttribute("aria-selected", "true");
  list.children[active]?.scrollIntoView({ block: "nearest" });
  input.setAttribute("aria-activedescendant", `palette-opt-${active}`);
}

function run() {
  const it = shown[active];
  if (!it) return;
  if (!it.keep) dialog?.close();
  it.run();
}

function create() {
  dialog = document.createElement("dialog");
  dialog.className = "palette";
  dialog.setAttribute("aria-label", "Command palette");
  dialog.innerHTML = `
    <div class="palette-input-row">
      <span class="palette-prompt" aria-hidden="true">~/ocean $</span>
      <input class="palette-input" type="text" placeholder="cd thoughts · reroll · dive · spawn orca" autocomplete="off"
        spellcheck="false" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" aria-label="Command" />
    </div>
    <ul id="palette-list" class="palette-list" role="listbox" aria-label="Results"></ul>
    <p class="palette-foot" aria-hidden="true"></p>`;
  input = dialog.querySelector("input")!;
  list = dialog.querySelector("ul")!;
  foot = dialog.querySelector("p")!;
  input.addEventListener("input", () => {
    active = 0;
    input.placeholder = "cd thoughts · reroll · dive · spawn orca";
    render();
  });
  input.addEventListener("keydown", (e) => {
    if (view === "log" && (e.key === "Backspace" || e.key === "Enter")) {
      e.preventDefault();
      input.placeholder = "cd thoughts · reroll · dive · spawn orca";
      render();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (shown.length) select((active + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run();
    }
  });
  dialog.addEventListener("click", (e) => e.target === dialog && dialog?.close());
}

export async function openPalette(mode: "search" | "log" = "search") {
  if (!dialog) create();
  if (!dialog!.isConnected) document.body.append(dialog!);
  if (dialog!.open) return;
  indexP ??= fetch("/search.json")
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .catch(() => {
      indexP = null;
      return [];
    });
  items = build(await indexP);
  input.value = "";
  active = 0;
  render();
  dialog!.showModal();
  if (mode === "log") showLog();
  input.focus();
}
