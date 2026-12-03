/**
 * The species catalogue: what lives here, where, how big, how it moves and how it's drawn.
 * Everything is data, so adding a species means adding one entry.
 */
import type { ConditionId } from "../conditions";
import {
  type Drawer,
  type FinSpec,
  bill,
  gills,
  grooves,
  hammer,
  lineAlong,
  lure,
  mouth,
  profile,
  spots,
  stripes,
  teeth,
  whiskers,
} from "./draw";
import { orca } from "./orca";
import { jelly, mola, octopus, ray, turtle, type SchoolFishShape } from "./custom";

export type Rarity = "common" | "uncommon" | "rare" | "legendary";
export type Zone = "surface" | "upper" | "mid" | "lower" | "bottom" | "any";
export type Behaviour = "transient" | "patrol" | "bottom" | "surface" | "drift";
export type Reaction = "curious" | "ignore" | "playful" | "shy";
export type Group = "shark" | "whale" | "mammal" | "ray" | "fish" | "invert" | "reptile" | "school";

interface Base {
  id: string;
  name: string;
  latin: string;
  group: Group;
  rarity: Rarity;
  habitats: Partial<Record<ConditionId, number>>;
  /** multiplier at night (nocturnal hunters, glowing things) */
  night?: number;
  zone: Zone;
  fact: string;
}

export interface CreatureDef extends Base {
  kind: "creature";
  /** body length in metres (wingspan for rays) */
  length: number;
  /** extra on-screen size multiplier on top of `length` (default 1): makes the giants feel giant */
  scale?: number;
  /** cruise speed in body lengths per second */
  cruise: number;
  /** tail beats per second */
  beat: number;
  behaviour: Behaviour;
  reaction: Reaction;
  maxPitch?: number;
  /** drawn upright, rotated toward travel (jellyfish) */
  upright?: boolean;
  /** pod / group size range */
  pod?: [number, number];
  /** hunts bait balls in a feeding frenzy */
  predator?: boolean;
  /** chance of a special pose (sperm whale vertical sleep) */
  special?: "vertical-sleep" | "barrel-roll" | "loop";
  draw: Drawer;
}

export interface SchoolDef extends Base {
  kind: "school";
  form: "ball" | "tornado" | "boids";
  count: [number, number];
  /** individual fish length in px at scale 1 */
  fishPx: number;
  speed: number; // px/s
  shape: SchoolFishShape;
  transient?: boolean;
}

export type SpeciesDef = CreatureDef | SchoolDef;

export const RARITY_WEIGHT: Record<Rarity, number> = { common: 10, uncommon: 5, rare: 1.8, legendary: 0.5 };

// ---------------- shared shapes ----------------

type P = [number, number];
const SHARK_TOP = [0, 0.052, 0.082, 0.094, 0.09, 0.074, 0.054, 0.034, 0.017];
const SHARK_BOT = [0, 0.04, 0.068, 0.078, 0.072, 0.057, 0.04, 0.025, 0.013];
const SHARK_TAIL: P[] = [[-0.02, 0.022], [0.17, 0.19], [0.12, 0.05], [0.065, 0.0], [0.11, -0.1], [-0.02, -0.022]];
const FORK_TAIL: P[] = [[-0.02, 0.025], [0.13, 0.12], [0.06, 0.0], [0.13, -0.12], [-0.02, -0.025]];
const LUNATE_TAIL: P[] = [[-0.01, 0.02], [0.05, 0.05], [0.12, 0.19], [0.06, 0.0], [0.12, -0.19], [0.05, -0.05], [-0.01, -0.02]];
const FLUKE: P[] = [[-0.01, 0.025], [0.1, 0.045], [0.15, 0.018], [0.12, 0.0], [0.15, -0.018], [0.1, -0.045], [-0.01, -0.025]];
const ROUND_TAIL: P[] = [[-0.02, 0.03], [0.18, 0.055], [0.25, 0.012], [0.2, -0.035], [0.08, -0.04], [-0.02, -0.025]];
const THRESHER_TAIL: P[] = [[-0.02, 0.022], [0.2, 0.12], [0.45, 0.27], [0.62, 0.36], [0.3, 0.14], [0.08, 0.01], [0.09, -0.07], [-0.02, -0.022]];
const FLIPPER_TAIL: P[] = [[-0.02, 0.035], [0.1, 0.075], [0.18, 0.03], [0.09, 0.0], [0.18, -0.03], [0.1, -0.075], [-0.02, -0.035]];
const FAN_TAIL: P[] = [[-0.02, 0.03], [0.1, 0.1], [0.14, 0.03], [0.14, -0.03], [0.1, -0.1], [-0.02, -0.03]];

const dorsal = (at: number, h: number, w = 0.13, tone?: FinSpec["tone"]): FinSpec => ({
  at, side: "top", tone, bulge: 0.08,
  pts: [[-w * 0.5, -0.01], [w * 0.25, h], [w * 0.42, h * 0.86], [w * 0.55, -0.01]],
});
const smallDorsal = (at: number, h = 0.035, tone?: FinSpec["tone"]): FinSpec => ({
  at, side: "top", tone, bulge: 0.1, pts: [[-0.015, -0.005], [0.02, h], [0.035, -0.005]],
});
const pectoral = (at: number, len: number, tone?: FinSpec["tone"], flap = 0.08): FinSpec => ({
  at, side: "bottom", tone, flap, flapRate: 0.5, bulge: 0.07,
  pts: [[-0.04, -0.01], [len * 0.75, len], [len * 0.95, len * 0.85], [0.05, -0.01]],
});
const pelvic = (at: number, s = 0.045, tone?: FinSpec["tone"]): FinSpec => ({
  at, side: "bottom", tone, bulge: 0.1, pts: [[-0.015, -0.005], [0.035, s], [0.05, -0.005]],
});

const sharkBody = (o: {
  dorsalH?: number;
  pecLen?: number;
  top?: number[];
  bottom?: number[];
  tail?: P[];
  tone?: FinSpec["tone"];
  extras?: Parameters<typeof profile>[0]["extras"];
  secondDorsal?: number;
  wave?: number;
  /** how far the snout pokes forward (0 = blunt) */
  nose?: number;
  /** draw the usual eye on the side of the head (the hammerhead's are on its hammer) */
  eye?: boolean;
}) =>
  profile({
    top: o.top ?? SHARK_TOP,
    bottom: o.bottom ?? SHARK_BOT,
    wave: { amp: o.wave ?? 0.045, from: 0.25, k: 2.2 },
    nose: o.nose ?? 0.035,
    tail: { pts: o.tail ?? SHARK_TAIL, flap: 0.32, bulge: 0.06, tone: o.tone === "tipDark" || o.tone === "tipLight" ? undefined : o.tone },
    fins: [
      pectoral(0.3, o.pecLen ?? 0.13, o.tone),
      dorsal(0.36, o.dorsalH ?? 0.13, 0.13, o.tone),
      smallDorsal(0.78, o.secondDorsal ?? 0.032),
      pelvic(0.6),
      pelvic(0.8, 0.025),
    ],
    eye: o.eye === false ? undefined : { at: 0.09, v: 0.25, r: 0.008 },
    extras: [gills(0.17, 5, 0.022), mouth(0.05, 0.07, -0.55, 0.15), ...(o.extras ?? [])],
  });

// ---------------- the catalogue ----------------

export const SPECIES: SpeciesDef[] = [
  // ---------- sharks ----------
  {
    kind: "creature", id: "great-white", name: "great white shark", latin: "Carcharodon carcharias", group: "shark",
    rarity: "rare", habitats: { blue: 1, kelp: 1.2, storm: 0.8 }, zone: "mid",
    length: 5, scale: 1.12, cruise: 0.2, beat: 0.7, behaviour: "transient", reaction: "curious", predator: true,
    fact: "Warm-bodied: it keeps its swimming muscles warmer than the water around it.",
    draw: sharkBody({ dorsalH: 0.14, top: [0, 0.06, 0.092, 0.104, 0.098, 0.08, 0.056, 0.034, 0.017] }),
  },
  {
    kind: "creature", id: "hammerhead", name: "scalloped hammerhead", latin: "Sphyrna lewini", group: "shark",
    rarity: "uncommon", habitats: { blue: 1.5, reef: 1 }, zone: "mid", pod: [1, 4],
    length: 3.2, scale: 1.07, cruise: 0.28, beat: 0.9, behaviour: "transient", reaction: "shy",
    fact: "Its wide head spreads out electroreceptors to sweep the seabed like a metal detector.",
    // blunt head that ends behind the hammer, so only the hammer shows at the front
    draw: sharkBody({
      dorsalH: 0.16, nose: 0, eye: false, extras: [hammer],
      top: [0.03, 0.055, 0.08, 0.092, 0.088, 0.072, 0.054, 0.034, 0.017],
      bottom: [0.025, 0.045, 0.066, 0.076, 0.07, 0.056, 0.04, 0.025, 0.013],
    }),
  },
  {
    kind: "creature", id: "whale-shark", name: "whale shark", latin: "Rhincodon typus", group: "shark",
    rarity: "rare", habitats: { blue: 1, reef: 0.6 }, zone: "upper",
    length: 11, scale: 1.18, cruise: 0.09, beat: 0.35, behaviour: "transient", reaction: "ignore", maxPitch: 0.25,
    fact: "The biggest fish alive, and it lives on plankton.",
    draw: profile({
      top: [0.03, 0.07, 0.09, 0.095, 0.088, 0.072, 0.052, 0.033, 0.016],
      bottom: [0.03, 0.065, 0.08, 0.08, 0.07, 0.055, 0.04, 0.025, 0.013],
      wave: { amp: 0.035, from: 0.3, k: 2 }, nose: 0.01,
      tail: { pts: [[-0.02, 0.022], [0.15, 0.17], [0.11, 0.04], [0.07, 0.0], [0.13, -0.12], [-0.02, -0.022]], flap: 0.25, bulge: 0.05 },
      fins: [pectoral(0.28, 0.14), dorsal(0.5, 0.11, 0.12), smallDorsal(0.82, 0.03), pelvic(0.65)],
      eye: { at: 0.06, v: 0.05, r: 0.005 },
      extras: [mouth(0.0, 0.09, -0.05, 0.02), gills(0.15, 5, 0.02), spots(0.12, 0.85, 4, 16, 0.0045), lineAlong(0.1, 0.9, 0.55, 0.4), lineAlong(0.15, 0.9, 0.2, 0.4)],
    }),
  },
  {
    kind: "creature", id: "tiger", name: "tiger shark", latin: "Galeocerdo cuvier", group: "shark",
    rarity: "uncommon", habitats: { reef: 1, blue: 0.6 }, night: 1.6, zone: "mid",
    length: 4, scale: 1.1, cruise: 0.18, beat: 0.6, behaviour: "patrol", reaction: "curious", predator: true,
    fact: "Nicknamed the ocean's dustbin because it eats almost anything.",
    draw: sharkBody({ dorsalH: 0.12, extras: [stripes(0.3, 0.85, 12)] }),
  },
  {
    kind: "creature", id: "thresher", name: "thresher shark", latin: "Alopias vulpinus", group: "shark",
    rarity: "rare", habitats: { blue: 1.5, storm: 0.5, twilight: 0.6 }, zone: "mid",
    length: 3, scale: 1.07, cruise: 0.25, beat: 0.8, behaviour: "transient", reaction: "shy", predator: true,
    fact: "Stuns sardines with whip-like slaps of its huge tail.",
    draw: profile({
      top: SHARK_TOP, bottom: SHARK_BOT, wave: { amp: 0.05, from: 0.25, k: 2.2 }, nose: 0.03,
      tail: { pts: THRESHER_TAIL, flap: 0.45, bulge: 0.05 },
      fins: [pectoral(0.3, 0.17), dorsal(0.38, 0.11), smallDorsal(0.8, 0.02), pelvic(0.6)],
      eye: { at: 0.09, v: 0.3, r: 0.013 },
      extras: [gills(0.17, 5, 0.02), mouth(0.05, 0.06, -0.55, 0.12)],
    }),
  },
  {
    kind: "creature", id: "bull", name: "bull shark", latin: "Carcharhinus leucas", group: "shark",
    rarity: "uncommon", habitats: { reef: 1, storm: 0.4 }, zone: "lower",
    length: 2.6, scale: 1.05, cruise: 0.24, beat: 0.8, behaviour: "patrol", reaction: "curious", predator: true,
    fact: "Copes with fresh water and has been found thousands of kilometres up rivers.",
    draw: sharkBody({
      dorsalH: 0.12,
      top: [0.01, 0.07, 0.1, 0.11, 0.1, 0.08, 0.057, 0.035, 0.018],
      bottom: [0.01, 0.055, 0.08, 0.088, 0.08, 0.062, 0.043, 0.026, 0.013],
    }),
  },
  {
    kind: "creature", id: "lemon", name: "lemon shark", latin: "Negaprion brevirostris", group: "shark",
    rarity: "uncommon", habitats: { reef: 1.5 }, zone: "lower", pod: [1, 3],
    length: 2.8, scale: 1.05, cruise: 0.22, beat: 0.7, behaviour: "patrol", reaction: "shy",
    fact: "Females return to the nursery where they were born to give birth.",
    draw: sharkBody({ dorsalH: 0.09, secondDorsal: 0.075 }),
  },
  {
    kind: "creature", id: "nurse", name: "nurse shark", latin: "Ginglymostoma cirratum", group: "shark",
    rarity: "common", habitats: { reef: 2 }, night: 1.4, zone: "bottom",
    length: 2.6, scale: 1.05, cruise: 0.12, beat: 0.45, behaviour: "bottom", reaction: "ignore", maxPitch: 0.15,
    fact: "Can lie still on the seabed and pump water over its gills.",
    draw: profile({
      top: [0.02, 0.055, 0.075, 0.08, 0.075, 0.062, 0.045, 0.03, 0.018],
      bottom: [0.02, 0.045, 0.06, 0.065, 0.06, 0.05, 0.038, 0.025, 0.015],
      wave: { amp: 0.05, from: 0.3, k: 2.4 }, nose: 0.02,
      tail: { pts: ROUND_TAIL, flap: 0.25, bulge: 0.05 },
      fins: [pectoral(0.3, 0.1), smallDorsal(0.55, 0.07), smallDorsal(0.7, 0.055), pelvic(0.55, 0.05)],
      eye: { at: 0.08, v: 0.35, r: 0.006 },
      extras: [whiskers(0.02, 2, 0.04, 1), gills(0.16, 4, 0.02)],
    }),
  },
  {
    kind: "creature", id: "blacktip-reef", name: "blacktip reef shark", latin: "Carcharhinus melanopterus", group: "shark",
    rarity: "common", habitats: { reef: 3 }, zone: "mid",
    length: 1.6, cruise: 0.4, beat: 1.1, behaviour: "patrol", reaction: "shy",
    fact: "Easy to spot by the black tips on its fins. It patrols shallow reef flats.",
    draw: sharkBody({ dorsalH: 0.12, tone: "tipDark" }),
  },
  {
    kind: "creature", id: "whitetip-reef", name: "whitetip reef shark", latin: "Triaenodon obesus", group: "shark",
    rarity: "common", habitats: { reef: 3 }, night: 1.5, zone: "lower",
    length: 1.6, cruise: 0.3, beat: 0.9, behaviour: "patrol", reaction: "ignore",
    fact: "Rests in caves by day and hunts through reef crevices at night.",
    draw: sharkBody({ dorsalH: 0.11, tone: "tipLight", top: [0, 0.045, 0.072, 0.082, 0.078, 0.064, 0.047, 0.03, 0.015] }),
  },
  {
    kind: "creature", id: "grey-reef", name: "grey reef shark", latin: "Carcharhinus amblyrhynchos", group: "shark",
    rarity: "common", habitats: { reef: 3, blue: 0.4 }, zone: "mid", pod: [1, 3],
    length: 1.8, cruise: 0.35, beat: 1, behaviour: "patrol", reaction: "curious",
    fact: "Hunches its back in a threat display before it charges.",
    draw: sharkBody({ dorsalH: 0.12 }),
  },
  {
    kind: "creature", id: "guitarfish", name: "giant guitarfish", latin: "Rhynchobatus djiddensis", group: "ray",
    rarity: "uncommon", habitats: { reef: 1.2 }, zone: "bottom",
    length: 2.5, scale: 1.05, cruise: 0.18, beat: 0.6, behaviour: "bottom", reaction: "shy", maxPitch: 0.15,
    fact: "A ray with a shark's tail. It swims with that tail, not with its wings.",
    draw: profile({
      top: [0, 0.025, 0.04, 0.05, 0.055, 0.05, 0.04, 0.028, 0.016],
      bottom: [0, 0.02, 0.03, 0.035, 0.04, 0.038, 0.03, 0.022, 0.013],
      wave: { amp: 0.04, from: 0.35, k: 2.2 }, nose: 0.01,
      tail: { pts: SHARK_TAIL.map(([u, v]) => [u * 0.8, v * 0.8] as P), flap: 0.3, bulge: 0.06 },
      fins: [
        { at: 0.22, side: "bottom", flap: 0.15, flapRate: 0.5, bulge: 0.12, pts: [[-0.14, -0.005], [0.06, 0.07], [0.14, 0.02], [0.12, -0.005]] },
        dorsal(0.45, 0.11, 0.1),
        smallDorsal(0.72, 0.06),
      ],
      eye: { at: 0.12, v: 0.8, r: 0.007 },
      extras: [spots(0.1, 0.45, 2, 7, 0.004)],
    }),
  },

  // ---------- whales & marine mammals ----------
  {
    kind: "creature", id: "blue-whale", name: "blue whale", latin: "Balaenoptera musculus", group: "whale",
    rarity: "legendary", habitats: { blue: 1 }, zone: "upper",
    length: 25, scale: 1.2, cruise: 0.05, beat: 0.18, behaviour: "transient", reaction: "ignore", maxPitch: 0.15,
    fact: "The largest animal known to have ever lived.",
    draw: profile({
      top: [0.01, 0.042, 0.058, 0.064, 0.062, 0.054, 0.042, 0.028, 0.012],
      bottom: [0.01, 0.052, 0.07, 0.07, 0.06, 0.046, 0.034, 0.022, 0.01],
      wave: { amp: 0.04, from: 0.45, k: 1.6 }, nose: 0.015,
      tail: { pts: FLUKE.map(([u, v]) => [u * 0.8, v] as P), flap: 0.45, bulge: 0.08 },
      fins: [pectoral(0.25, 0.07, undefined, 0.15), smallDorsal(0.75, 0.018)],
      eye: { at: 0.11, v: -0.2, r: 0.0035 },
      extras: [grooves(0.05, 0.42, 5), mouth(0.02, 0.1, -0.15, 0.05)],
    }),
  },
  {
    kind: "creature", id: "humpback", name: "humpback whale", latin: "Megaptera novaeangliae", group: "whale",
    rarity: "rare", habitats: { blue: 1.5, storm: 0.8 }, zone: "upper", pod: [1, 2],
    length: 14, scale: 1.15, cruise: 0.07, beat: 0.25, behaviour: "transient", reaction: "ignore", maxPitch: 0.3,
    fact: "Its pectoral fins can be a third as long as its body.",
    draw: profile({
      top: [0.02, 0.06, 0.08, 0.088, 0.084, 0.07, 0.052, 0.033, 0.014],
      bottom: [0.02, 0.07, 0.092, 0.092, 0.078, 0.06, 0.043, 0.027, 0.012],
      wave: { amp: 0.045, from: 0.45, k: 1.6 }, nose: 0.02,
      tail: { pts: FLUKE, flap: 0.5, bulge: 0.1 },
      fins: [
        { at: 0.28, side: "bottom", flap: 0.22, flapRate: 0.5, bulge: 0.06, pts: [[-0.03, -0.01], [0.12, 0.2], [0.22, 0.3], [0.2, 0.26], [0.04, -0.01]] },
        { at: 0.66, side: "top", bulge: 0.2, pts: [[-0.03, -0.005], [0.02, 0.03], [0.04, -0.005]] },
      ],
      eye: { at: 0.15, v: -0.25, r: 0.005 },
      extras: [grooves(0.05, 0.45, 6), (ctx, g, look) => {
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const [x, y] = g.at(0.03 + i * 0.022, 0.92);
          ctx.moveTo(x + g.L * 0.005, y);
          ctx.arc(x, y, g.L * 0.005, 0, Math.PI * 2);
        }
        ctx.fillStyle = look.stroke;
        ctx.fill();
      }],
    }),
  },
  {
    kind: "creature", id: "sperm-whale", name: "sperm whale", latin: "Physeter macrocephalus", group: "whale",
    rarity: "rare", habitats: { twilight: 2, blue: 0.8, abyss: 0.5 }, zone: "mid", pod: [1, 3],
    length: 15, scale: 1.18, cruise: 0.07, beat: 0.25, behaviour: "transient", reaction: "ignore", maxPitch: 0.4, special: "vertical-sleep",
    fact: "Dives past 1,000 m to hunt squid, and naps hanging vertically in the water.",
    draw: profile({
      top: [0.1, 0.11, 0.11, 0.1, 0.085, 0.065, 0.045, 0.028, 0.012],
      bottom: [0.08, 0.085, 0.085, 0.08, 0.07, 0.055, 0.04, 0.025, 0.011],
      wave: { amp: 0.04, from: 0.45, k: 1.6 }, nose: 0.06,
      tail: { pts: FLUKE, flap: 0.45, bulge: 0.08 },
      fins: [pectoral(0.36, 0.05), { at: 0.62, side: "top", bulge: 0.25, pts: [[-0.04, -0.005], [0.0, 0.025], [0.04, -0.005]] }],
      eye: { at: 0.33, v: -0.35, r: 0.004 },
      extras: [
        (ctx, g, look) => {
          // narrow lower jaw under the huge box head
          const a = g.at(0.04, -0.85);
          const b = g.at(0.3, -0.75);
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = look.stroke;
          ctx.lineWidth = look.width * 0.7;
          ctx.stroke();
        },
        lineAlong(0.42, 0.9, 0.3, 0.35),
        lineAlong(0.45, 0.9, -0.2, 0.35),
      ],
    }),
  },
  {
    kind: "creature", id: "orca", name: "orca", latin: "Orcinus orca", group: "whale",
    rarity: "rare", habitats: { blue: 1.2, storm: 1, kelp: 0.5 }, zone: "upper", pod: [3, 6],
    length: 7, scale: 1.18, cruise: 0.16, beat: 0.55, behaviour: "transient", reaction: "curious", predator: true, maxPitch: 0.35,
    fact: "Really the largest member of the dolphin family.",
    // the shape; orca.ts paints it two-tone by day and as line art at night
    draw: orca({
      // blunt, rounded head and a deep chest
      top: [0.03, 0.075, 0.095, 0.1, 0.094, 0.077, 0.055, 0.033, 0.014],
      bottom: [0.03, 0.07, 0.09, 0.093, 0.083, 0.062, 0.043, 0.026, 0.012],
      wave: { amp: 0.05, from: 0.45, k: 1.7 }, nose: 0.05,
      tail: { pts: FLUKE, flap: 0.5, bulge: 0.1 },
      fins: [
        // broad paddle flipper
        { at: 0.27, side: "bottom", flap: 0.15, flapRate: 0.5, bulge: 0.2, pts: [[-0.035, -0.01], [0.02, 0.085], [0.07, 0.115], [0.095, 0.09], [0.05, -0.01]] },
        // tall dorsal, tip swept back
        { at: 0.42, side: "top", bulge: 0.05, pts: [[-0.065, -0.01], [-0.005, 0.18], [0.03, 0.215], [0.045, -0.01]] },
      ],
      eye: { at: 0.1, v: 0.02, r: 0.0045 },
    }),
  },
  {
    kind: "creature", id: "seal", name: "harbour seal", latin: "Phoca vitulina", group: "mammal",
    rarity: "common", habitats: { kelp: 3, storm: 1.5 }, zone: "surface",
    length: 1.6, cruise: 0.5, beat: 1.2, behaviour: "surface", reaction: "playful", maxPitch: 0.9, special: "loop",
    fact: "Slows its heartbeat to save oxygen on long dives.",
    draw: profile({
      top: [0.05, 0.11, 0.12, 0.13, 0.13, 0.115, 0.09, 0.06, 0.03],
      bottom: [0.05, 0.1, 0.11, 0.13, 0.13, 0.11, 0.08, 0.05, 0.028],
      wave: { amp: 0.06, from: 0.4, k: 2 }, nose: 0.05,
      tail: { pts: FLIPPER_TAIL.map(([u, v]) => [u * 1.4, v * 1.3] as P), flap: 0.45, bulge: 0.12 },
      fins: [pectoral(0.33, 0.09, undefined, 0.2)],
      eye: { at: 0.06, v: 0.35, r: 0.016 },
      extras: [whiskers(0.0, 3, 0.06, 0.2), spots(0.2, 0.8, 3, 9, 0.006)],
    }),
  },
  {
    kind: "creature", id: "sea-lion", name: "California sea lion", latin: "Zalophus californianus", group: "mammal",
    rarity: "common", habitats: { kelp: 3, storm: 1.5, blue: 0.8 }, zone: "surface", pod: [1, 3],
    length: 2, cruise: 0.6, beat: 1.1, behaviour: "surface", reaction: "playful", predator: true, maxPitch: 1, special: "loop",
    fact: "Swims with its front flippers. Seals use their back ones.",
    draw: profile({
      top: [0.03, 0.07, 0.07, 0.1, 0.12, 0.11, 0.085, 0.055, 0.028],
      bottom: [0.03, 0.06, 0.06, 0.09, 0.12, 0.1, 0.075, 0.048, 0.025],
      wave: { amp: 0.06, from: 0.4, k: 2 }, nose: 0.04,
      tail: { pts: FLIPPER_TAIL.map(([u, v]) => [u * 1.5, v * 1.3] as P), flap: 0.35, bulge: 0.12 },
      fins: [{ at: 0.34, side: "bottom", flap: 0.55, flapRate: 1, bulge: 0.08, pts: [[-0.04, -0.01], [0.12, 0.17], [0.17, 0.16], [0.06, -0.01]] }],
      eye: { at: 0.05, v: 0.4, r: 0.012 },
      extras: [whiskers(0.0, 3, 0.05, 0.2), (ctx, g, look) => {
        const [x, y] = g.at(0.1, 0.9);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + g.L * 0.012, y - g.L * 0.015);
        ctx.strokeStyle = look.stroke;
        ctx.lineWidth = look.width * 0.8;
        ctx.stroke();
      }],
    }),
  },
  {
    kind: "creature", id: "green-turtle", name: "green sea turtle", latin: "Chelonia mydas", group: "reptile",
    rarity: "uncommon", habitats: { reef: 2.5, blue: 1, storm: 1 }, zone: "upper",
    length: 1.2, cruise: 0.25, beat: 0.45, behaviour: "patrol", reaction: "ignore", maxPitch: 0.4,
    fact: "Can stay underwater for hours while it rests.",
    draw: turtle,
  },

  // ---------- rays ----------
  {
    kind: "creature", id: "manta", name: "manta ray", latin: "Mobula alfredi", group: "ray",
    rarity: "uncommon", habitats: { reef: 1.5, blue: 1 }, zone: "upper",
    length: 4, scale: 1.12, cruise: 0.15, beat: 0.35, behaviour: "patrol", reaction: "curious", maxPitch: 0.35, special: "barrel-roll",
    fact: "Has one of the largest brains, for its body size, of any fish.",
    draw: ray({ span: 1, bodyLen: 0.45, sweep: 0.1, tail: 0.35, cephalic: true, flapAmp: 0.22 }),
  },
  {
    kind: "creature", id: "eagle-ray", name: "spotted eagle ray", latin: "Aetobatus narinari", group: "ray",
    rarity: "uncommon", habitats: { reef: 1.5, blue: 0.5 }, zone: "mid", pod: [2, 5],
    length: 2, scale: 1.05, cruise: 0.3, beat: 0.5, behaviour: "transient", reaction: "shy", maxPitch: 0.35,
    fact: "Sometimes leaps clean out of the water.",
    draw: ray({ span: 1, bodyLen: 0.4, sweep: 0.2, tail: 0.9, snout: true, spots: true, flapAmp: 0.2 }),
  },
  {
    kind: "creature", id: "stingray", name: "southern stingray", latin: "Hypanus americanus", group: "ray",
    rarity: "common", habitats: { reef: 2, kelp: 1 }, zone: "bottom",
    length: 1.2, cruise: 0.2, beat: 0.6, behaviour: "bottom", reaction: "shy", maxPitch: 0.1,
    fact: "Buries itself in sand until only its eyes show.",
    draw: ray({ span: 0.8, bodyLen: 0.6, sweep: 0, tail: 0.8, round: true, barb: true, flapAmp: 0 }),
  },

  // ---------- bony fish & invertebrates ----------
  {
    kind: "creature", id: "mola", name: "ocean sunfish (mola mola)", latin: "Mola mola", group: "fish",
    rarity: "rare", habitats: { blue: 2, kelp: 0.8, storm: 1, reef: 0.2 }, zone: "upper",
    length: 2.2, scale: 1.07, cruise: 0.12, beat: 0.6, behaviour: "drift", reaction: "ignore", maxPitch: 0.2,
    fact: "The heaviest bony fish. It basks on its side at the surface.",
    draw: mola,
  },
  {
    kind: "creature", id: "swordfish", name: "swordfish", latin: "Xiphias gladius", group: "fish",
    rarity: "rare", habitats: { blue: 1.5, twilight: 1.5 }, night: 1.3, zone: "mid",
    length: 3, scale: 1.07, cruise: 0.4, beat: 1.4, behaviour: "transient", reaction: "shy", predator: true,
    fact: "Warms its eyes and brain so it can see in cold, deep water.",
    draw: profile({
      top: [0, 0.05, 0.075, 0.08, 0.072, 0.058, 0.04, 0.024, 0.01],
      bottom: [0, 0.045, 0.065, 0.068, 0.06, 0.046, 0.032, 0.02, 0.009],
      wave: { amp: 0.035, from: 0.4, k: 2 }, nose: 0.01,
      tail: { pts: LUNATE_TAIL, flap: 0.25, bulge: 0.08 },
      fins: [
        { at: 0.2, side: "top", bulge: 0.05, pts: [[-0.03, -0.01], [0.02, 0.17], [0.06, 0.14], [0.08, -0.01]] },
        { at: 0.25, side: "bottom", bulge: 0.05, flap: 0.05, pts: [[-0.02, -0.01], [0.1, 0.13], [0.06, -0.01]] },
      ],
      eye: { at: 0.06, v: 0.2, r: 0.01 },
      extras: [bill(0.32)],
    }),
  },
  {
    kind: "creature", id: "barracuda", name: "great barracuda", latin: "Sphyraena barracuda", group: "fish",
    rarity: "common", habitats: { reef: 2, blue: 0.4 }, zone: "mid",
    length: 1.4, cruise: 0.25, beat: 0.9, behaviour: "patrol", reaction: "curious",
    fact: "An ambush hunter with fang-like teeth, built for short bursts of speed.",
    draw: profile({
      top: [0, 0.035, 0.05, 0.055, 0.055, 0.05, 0.04, 0.028, 0.015],
      bottom: [0, 0.04, 0.05, 0.055, 0.055, 0.05, 0.04, 0.028, 0.015],
      wave: { amp: 0.04, from: 0.3, k: 2.4 }, nose: 0.01,
      tail: { pts: FORK_TAIL, flap: 0.3, bulge: 0.08 },
      fins: [smallDorsal(0.38, 0.06), smallDorsal(0.72, 0.05), pelvic(0.45, 0.04), pelvic(0.72, 0.035), pectoral(0.24, 0.05)],
      eye: { at: 0.08, v: 0.35, r: 0.012 },
      extras: [teeth(0.0, 0.1, 6), lineAlong(0.15, 1, 0, 0.35)],
    }),
  },
  {
    kind: "creature", id: "octopus", name: "common octopus", latin: "Octopus vulgaris", group: "invert",
    rarity: "uncommon", habitats: { reef: 2, kelp: 2 }, night: 1.5, zone: "bottom",
    length: 0.9, cruise: 0.25, beat: 0.6, behaviour: "bottom", reaction: "shy", maxPitch: 0.2,
    fact: "Has three hearts and blue blood.",
    draw: octopus,
  },
  {
    kind: "creature", id: "moon-jelly", name: "moon jellyfish", latin: "Aurelia aurita", group: "invert",
    rarity: "common", habitats: { reef: 0.5, kelp: 1, blue: 1, storm: 2, twilight: 1.5 }, night: 1.4, zone: "any",
    length: 0.35, cruise: 0.25, beat: 0.8, behaviour: "drift", reaction: "ignore", upright: true, pod: [1, 4],
    fact: "Has no brain, no heart and no bones.",
    draw: jelly({ tentacles: 14, tentacleLen: 0.35, rings: true, arms: true }),
  },
  {
    kind: "creature", id: "sea-nettle", name: "Pacific sea nettle", latin: "Chrysaora fuscescens", group: "invert",
    rarity: "uncommon", habitats: { kelp: 2, storm: 1.5, blue: 0.8 }, zone: "upper",
    length: 0.5, cruise: 0.2, beat: 0.7, behaviour: "drift", reaction: "ignore", upright: true,
    fact: "Its stinging tentacles can trail several metres behind it.",
    draw: jelly({ tentacles: 10, tentacleLen: 1.6, arms: true }),
  },
  {
    kind: "creature", id: "atolla", name: "atolla jellyfish", latin: "Atolla wyvillei", group: "invert",
    rarity: "uncommon", habitats: { twilight: 1.5, abyss: 2 }, zone: "any",
    length: 0.3, cruise: 0.2, beat: 0.9, behaviour: "drift", reaction: "ignore", upright: true,
    fact: "When attacked, it flashes a ring of blue light like a burglar alarm, calling in bigger predators.",
    draw: jelly({ tentacles: 18, tentacleLen: 0.5, rings: false }),
  },
  {
    kind: "creature", id: "anglerfish", name: "humpback anglerfish", latin: "Melanocetus johnsonii", group: "fish",
    rarity: "rare", habitats: { abyss: 3, twilight: 0.5 }, zone: "lower",
    length: 0.6, cruise: 0.08, beat: 0.5, behaviour: "drift", reaction: "ignore",
    fact: "Its glowing lure is lit by bioluminescent bacteria.",
    draw: profile({
      top: [0.12, 0.2, 0.24, 0.23, 0.2, 0.15, 0.1, 0.06, 0.035],
      bottom: [0.14, 0.22, 0.24, 0.22, 0.18, 0.13, 0.08, 0.05, 0.03],
      wave: { amp: 0.05, from: 0.45, k: 2 }, nose: 0.06,
      tail: { pts: FAN_TAIL.map(([u, v]) => [u * 1.6, v * 1.6] as P), flap: 0.3, bulge: 0.12 },
      fins: [pectoral(0.45, 0.1, undefined, 0.3), smallDorsal(0.75, 0.08)],
      eye: { at: 0.14, v: 0.45, r: 0.02 },
      extras: [teeth(0.0, 0.3, 9), lure],
    }),
  },

  // ---------- schools & "storms" ----------
  {
    kind: "school", id: "sardine-storm", name: "sardine storm (bait ball)", latin: "Sardinops sagax", group: "school",
    rarity: "uncommon", habitats: { blue: 2.5, storm: 1.5, kelp: 1, reef: 0.4 }, zone: "mid",
    form: "ball", count: [150, 260], fishPx: 13, speed: 60,
    shape: { depth: 0.24, tail: 0.18, fork: 1 },
    fact: "Sardines pack into a spinning bait ball to confuse predators.",
  },
  {
    kind: "school", id: "barracuda-storm", name: "barracuda storm", latin: "Sphyraena qenie", group: "school",
    rarity: "uncommon", habitats: { reef: 1, blue: 0.6 }, zone: "mid",
    form: "tornado", count: [70, 120], fishPx: 34, speed: 30,
    shape: { depth: 0.13, tail: 0.14, fork: 1, slender: true },
    fact: "Chevron barracuda gather by the thousand in slowly turning tornadoes.",
  },
  {
    kind: "school", id: "tuna-storm", name: "tuna storm", latin: "Thunnus albacares", group: "school",
    rarity: "uncommon", habitats: { blue: 2.5, storm: 1.5 }, zone: "upper",
    form: "boids", count: [24, 40], fishPx: 46, speed: 170, transient: true,
    shape: { depth: 0.3, tail: 0.2, fork: 1 },
    fact: "Tuna keep their muscles warm and have to keep swimming to breathe.",
  },
  {
    kind: "school", id: "fusilier", name: "fusilier school", latin: "Caesio teres", group: "school",
    rarity: "common", habitats: { reef: 3, kelp: 0.5 }, zone: "mid",
    form: "boids", count: [40, 80], fishPx: 18, speed: 70,
    shape: { depth: 0.32, tail: 0.17, fork: 0.9 },
    fact: "Fusiliers school by the hundred and pick plankton out of mid-water.",
  },
  {
    kind: "school", id: "lanternfish", name: "lanternfish shoal", latin: "Myctophidae", group: "school",
    rarity: "common", habitats: { twilight: 4, abyss: 2 }, night: 1.5, zone: "any",
    form: "boids", count: [40, 70], fishPx: 14, speed: 45,
    shape: { depth: 0.26, tail: 0.16, fork: 0.6, lumen: true },
    fact: "Among the most abundant vertebrates on Earth.",
  },
];

export const speciesById = new Map(SPECIES.map((s) => [s.id, s]));
export const CREATURES = SPECIES.filter((s): s is CreatureDef => s.kind === "creature");
export const SCHOOLS = SPECIES.filter((s): s is SchoolDef => s.kind === "school");

