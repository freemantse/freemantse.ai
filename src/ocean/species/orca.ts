/**
 * The orca's markings. Every other species is one outline over a see-through body, and so is
 * the orca, but by day its black and white show as two tones of the water: a deep shade on the
 * back, fins and tail, a pale belly and eye patch, and a softer outline. At night (or in deep,
 * dark water) it is plain line art: the patches drawn as outlines.
 */
import { fade, stack } from "../colors";
import { type Drawer, type Extra, type Look, type ProfileSpec, marking, oval, profile, smoothPath } from "./draw";

type P = [number, number];

/** the day look */
const TONE = {
  /** body outline strength, thickness (× the usual) and the faint halo under it */
  outline: 0.5,
  weight: 0.8,
  halo: 0.6,
  /** how dark the black is; how pale the belly and eye patch are */
  depth: 0.6,
  belly: 0.32,
  eye: 0.66,
  /** the fine line where black meets white */
  line: 0.3,
  /** width of the blend from black to white, in body units */
  feather: 0.06,
};

// patches in body space: t along the spine (0 nose .. 1 tail base), v across (-1 belly .. +1 back)
/** where the white belly meets the black, chin to vent */
const BELLY_EDGE: P[] = [
  [0.012, -0.02], [0.05, -0.12], [0.12, -0.28], [0.22, -0.5], [0.32, -0.7], [0.4, -0.78],
  [0.48, -0.55], [0.53, -0.1], [0.58, 0.22], [0.62, 0.26], [0.66, 0.05], [0.7, -0.45], [0.76, -0.9], [0.8, -1.05],
];
/** closes the belly below the body; the body clip trims it to the outline */
const BELLY_UNDER: P[] = [[0.6, -1.1], [0.4, -1.1], [0.2, -1.1], [0.06, -1.05], [0.0, -0.6]];
/** the grey saddle behind the dorsal fin, left out of the black */
const SADDLE: P[] = [[0.44, 1.02], [0.5, 0.64], [0.56, 0.56], [0.63, 0.7], [0.68, 1.02], [0.56, 1.1]];
const eyePatch = (k = 1): P[] => oval(0.185, 0.3, 0.05 * k, 0.12 * k, 1.4);

// the night line art keeps the patches as first drawn
const NIGHT_SADDLE: P[] = [[0.45, 0.96], [0.5, 0.62], [0.56, 0.55], [0.63, 0.7], [0.67, 0.96], [0.56, 1.0]];
const NIGHT_BELLY: P[] = [...BELLY_EDGE.slice(0, 13), [0.6, -1.0], [0.4, -1.0], [0.2, -1.0], [0.06, -0.95], [0.01, -0.6]];

// The blend from black to white is a few faint passes with the belly edge nudged a little each
// time; together they add up to the full strength (no canvas blur).
const PASSES = TONE.feather > 0 ? 5 : 1;
const OFFSETS = Array.from({ length: PASSES }, (_, i) => (PASSES === 1 ? 0 : (i / (PASSES - 1) - 0.5) * TONE.feather));
const perPass = (a: number) => 1 - (1 - a) ** (1 / PASSES);

interface DayTints { black: string; belly: string; eye: string; line: string }
/** day looks and their tints, keyed by the engine's cached looks */
const dayLooks = new WeakMap<Look, Look>();
const tints = new WeakMap<Look, DayTints>();

/** The day look: a softer outline, and `dark` as the body's black (fill plus tint) for the fins and tail. */
function dayLook(look: Look): Look {
  let l = dayLooks.get(look);
  if (!l) {
    // look.dark and look.light come at 0.92 and 0.9 alpha: scale them to the wanted strength
    const black = fade(look.dark, TONE.depth / 0.92);
    l = {
      ...look,
      stroke: fade(look.stroke, TONE.outline),
      width: look.width * TONE.weight,
      glow: fade(look.stroke, TONE.halo * 0.22),
      dark: stack(look.fill, black),
    };
    dayLooks.set(look, l);
    tints.set(l, {
      black: fade(look.dark, perPass(TONE.depth) / 0.92),
      belly: fade(look.light, perPass(TONE.belly) / 0.9),
      eye: fade(look.light, perPass(TONE.eye) / 0.9),
      line: fade(l.stroke, TONE.line),
    });
  }
  return l;
}

/** Black and white as tints over the body, for a look from dayLook(). */
const twoTone: Extra = (ctx, g, look) => {
  const tint = tints.get(look)!;
  const path = (pts: P[]) => smoothPath(ctx, pts.map(([t, v]) => g.at(t, v)), true);
  const bellyAt = (d: number) => [...BELLY_EDGE.map(([t, v]) => [t, v + d] as P), ...BELLY_UNDER];
  for (const off of OFFSETS) {
    ctx.beginPath(); // everything but the belly, eye patch and saddle
    ctx.rect(-g.L * 2, -g.L * 2, g.L * 4, g.L * 4);
    path(bellyAt(off));
    path(eyePatch(1 + off * 3));
    path(SADDLE);
    ctx.fillStyle = tint.black;
    ctx.fill("evenodd");
    ctx.beginPath();
    path(bellyAt(off));
    ctx.fillStyle = tint.belly;
    ctx.fill();
    ctx.beginPath();
    path(eyePatch(1 + off * 3));
    ctx.fillStyle = tint.eye;
    ctx.fill();
  }
  ctx.beginPath();
  smoothPath(ctx, BELLY_EDGE.map(([t, v]) => g.at(t, v)), false);
  ctx.strokeStyle = tint.line;
  ctx.lineWidth = look.width * 0.45;
  ctx.stroke();
};

/** The orca drawer from its shape (outline, fins, tail, eye): two-tone by day, line art at night. */
export function orca(shape: ProfileSpec): Drawer {
  const day = profile({
    ...shape,
    tail: shape.tail && { ...shape.tail, tone: "dark" },
    fins: shape.fins?.map((f) => ({ ...f, tone: "dark" })),
    markings: [twoTone],
  });
  const night = profile({
    ...shape,
    markings: [marking(NIGHT_SADDLE, 0.45), marking(NIGHT_BELLY, 0.6), marking(eyePatch(), 0.6, true)],
  });
  return (ctx, L, pose, look) => (look.night ? night(ctx, L, pose, look) : day(ctx, L, pose, dayLook(look)));
}
