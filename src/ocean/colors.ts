import type { Look } from "./species/draw";

export type Theme = "day" | "night";
export type RGB = [number, number, number];

// water colour by depth (metres). Sunlight is absorbed quickly: red first, then green.
const DAY: [number, RGB][] = [
  [0, [134, 219, 226]],
  [6, [86, 194, 212]],
  [18, [44, 147, 184]],
  [45, [24, 100, 150]],
  [120, [58, 98, 152]],
  [350, [54, 78, 132]],
  [900, [32, 46, 92]],
  [4000, [2, 7, 17]],
];
const NIGHT: [number, RGB][] = [
  [0, [22, 54, 90]],
  [6, [17, 44, 78]],
  [18, [12, 34, 64]],
  [45, [9, 26, 52]],
  [120, [6, 18, 39]],
  [350, [4, 11, 26]],
  [900, [2, 6, 16]],
  [4000, [1, 3, 9]],
];

export const SKY: Record<Theme, [RGB, RGB]> = {
  day: [[214, 238, 244], [170, 222, 234]],
  night: [[8, 14, 30], [16, 30, 54]],
};

export function waterAt(theme: Theme, m: number): RGB {
  const ramp = theme === "day" ? DAY : NIGHT;
  if (m <= ramp[0][0]) return ramp[0][1];
  for (let i = 1; i < ramp.length; i++) {
    if (m <= ramp[i][0]) {
      const [m0, c0] = ramp[i - 1];
      const [m1, c1] = ramp[i];
      const t = (m - m0) / (m1 - m0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return ramp[ramp.length - 1][1];
}

export const rgb = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
/** the channels and alpha of an rgba() string made by rgb() */
const parse = (c: string) => c.slice(c.indexOf("(") + 1, -1).split(",").map(Number);
/** the same colour with its alpha multiplied by k */
export function fade(c: string, k: number): string {
  const [r, g, b, a] = parse(c);
  return rgb([r, g, b], Math.min(1, a * k));
}
/** one colour that looks like `top` painted over `bottom`, both see-through */
export function stack(bottom: string, top: string): string {
  const [r0, g0, b0, a0] = parse(bottom);
  const [r1, g1, b1, a1] = parse(top);
  const a = a1 + a0 * (1 - a1);
  const ch = (c0: number, c1: number) => (c1 * a1 + c0 * a0 * (1 - a1)) / a;
  return rgb([ch(r0, r1), ch(g0, g1), ch(b0, b1)], a);
}
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const luminance = (c: RGB) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

const INK: RGB = [6, 40, 58];
const GLOW: RGB = [168, 240, 255];
const LUMEN: RGB = [150, 255, 236];
const BLACK: RGB = [0, 0, 0];
const WHITE: RGB = [255, 255, 255];

/** haze per depth layer: far things fade into the water colour */
const LAYER_HAZE = [0.62, 0.36, 0.1];
export const LAYER_SCALE = [0.5, 0.74, 1];
const LAYER_WIDTH = [0.9, 1.15, 1.45];

/**
 * Builds the line-art "look" for something at a given layer, sitting in water of colour `water`.
 * Light water → dark ink lines; dark water (night, or deep by day) → glowing pale lines.
 */
export function makeLook(theme: Theme, water: RGB, layer: number, opacity = 1): Look {
  const lum = luminance(water);
  const glowing = theme === "night" || lum < 0.22;
  const haze = LAYER_HAZE[layer] ?? 0.3;
  const base = glowing ? GLOW : INK;
  const line = mix(base, water, haze * (glowing ? 0.75 : 1));
  const a = opacity;
  const fillC = glowing ? mix(water, BLACK, 0.25) : mix(water, WHITE, 0.12);
  // light markings (orca belly and eye patch, white fin tips) stay pale in any light
  const light = glowing ? mix(mix(GLOW, water, 0.15 + haze * 0.7), WHITE, 0.2) : mix(water, WHITE, 0.8 - haze * 0.3);
  return {
    stroke: rgb(line, (glowing ? 0.85 : 0.9) * a),
    fill: rgb(fillC, 0.62 * a),
    dark: rgb(glowing ? mix(line, water, 0.55) : mix(INK, water, haze * 0.8), 0.92 * a),
    light: rgb(light, (glowing ? 0.92 : 0.9) * a),
    glow: glowing ? rgb(GLOW, 0.1 * a * (1 - haze)) : null,
    lumen: rgb(LUMEN, 0.95 * a),
    width: LAYER_WIDTH[layer] ?? 1,
    night: glowing,
  };
}
