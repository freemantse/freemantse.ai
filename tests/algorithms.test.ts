import { describe, expect, it } from "vitest";
import { GOLDEN, Rng, fnv1a, mulberry32, nextSeed } from "../src/ocean/rng";
import { SpatialHash } from "../src/ocean/spatialHash";
import { poissonDisk } from "../src/ocean/poisson";
import { createNoise2D } from "../src/ocean/noise";
import { CONDITIONS } from "../src/ocean/conditions";
import { SPECIES } from "../src/ocean/species/catalog";

describe("seeded randomness", () => {
  it("fnv1a is deterministic and never 0", () => {
    expect(fnv1a("freeman")).toBe(fnv1a("freeman"));
    expect(fnv1a("freeman")).not.toBe(fnv1a("freemam"));
    expect(fnv1a("")).toBeGreaterThan(0);
  });

  it("mulberry32 replays the same sequence for the same seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 1000; i++) expect(a()).toBe(b());
  });

  it("mulberry32 output is in [0,1) and roughly uniform", () => {
    const r = mulberry32(7);
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 100_000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      buckets[Math.floor(v * 10)]++;
    }
    for (const b of buckets) expect(Math.abs(b - 10_000)).toBeLessThan(500);
  });

  it("nextSeed steps by the golden-ratio constant", () => {
    expect(nextSeed(1)).toBe((1 + GOLDEN) >>> 0);
  });

  it("weighted pick follows the weights", () => {
    const rng = new Rng(123);
    const counts = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 30_000; i++) counts[rng.weighted(["a", "b", "c"] as const, (k) => ({ a: 1, b: 2, c: 7 })[k])!]++;
    expect(counts.a / 30_000).toBeCloseTo(0.1, 1);
    expect(counts.b / 30_000).toBeCloseTo(0.2, 1);
    expect(counts.c / 30_000).toBeCloseTo(0.7, 1);
  });

  it("weighted pick returns undefined when nothing has weight", () => {
    expect(new Rng(1).weighted([1, 2], () => 0)).toBeUndefined();
  });
});

describe("spatial hash", () => {
  it("finds exactly the same neighbours as brute force", () => {
    const rng = new Rng(9);
    const n = 600;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = rng.range(-500, 1500);
      ys[i] = rng.range(0, 900);
    }
    const hash = new SpatialHash(40);
    hash.build(xs, ys, n);
    for (let q = 0; q < 50; q++) {
      const x = rng.range(-500, 1500);
      const y = rng.range(0, 900);
      const r = rng.range(10, 120);
      const got: number[] = [];
      hash.query(x, y, r, (id) => {
        if ((xs[id] - x) ** 2 + (ys[id] - y) ** 2 <= r * r) got.push(id);
      });
      const want: number[] = [];
      for (let i = 0; i < n; i++) if ((xs[i] - x) ** 2 + (ys[i] - y) ** 2 <= r * r) want.push(i);
      expect(got.sort((a, b) => a - b)).toEqual(want);
    }
  });

  it("handles an empty set", () => {
    const hash = new SpatialHash(10);
    hash.build([], [], 0);
    let calls = 0;
    hash.query(0, 0, 100, () => calls++);
    expect(calls).toBe(0);
  });
});

describe("poisson-disk sampling", () => {
  it("never places two points closer than minDist, and stays in bounds", () => {
    const rng = new Rng(5);
    const pts = poissonDisk(800, 300, 30, () => rng.next());
    expect(pts.length).toBeGreaterThan(80);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(800);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(300);
    }
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)).toBeGreaterThanOrEqual(30 - 1e-9);
  });

  it("is deterministic for a seed", () => {
    const a = new Rng(77);
    const b = new Rng(77);
    expect(poissonDisk(500, 200, 25, () => a.next())).toEqual(poissonDisk(500, 200, 25, () => b.next()));
  });
});

describe("simplex noise", () => {
  it("is smooth, bounded and seeded", () => {
    const n1 = createNoise2D(mulberry32(3));
    const n2 = createNoise2D(mulberry32(3));
    for (let i = 0; i < 2000; i++) {
      const x = i * 0.037;
      const y = i * 0.051;
      const v = n1(x, y);
      expect(v).toBe(n2(x, y));
      expect(Math.abs(v)).toBeLessThanOrEqual(1.0001);
      expect(Math.abs(n1(x + 0.001, y) - v)).toBeLessThan(0.05);
    }
  });
});

describe("catalogue", () => {
  it("has unique ids and every species lives in at least one known sea", () => {
    const ids = new Set(SPECIES.map((s) => s.id));
    expect(ids.size).toBe(SPECIES.length);
    const seas = new Set(CONDITIONS.map((c) => c.id));
    for (const s of SPECIES) {
      const homes = Object.entries(s.habitats).filter(([k, v]) => seas.has(k as never) && (v ?? 0) > 0);
      expect(homes.length, s.id).toBeGreaterThan(0);
    }
  });

  it("every sea has animals to spawn", () => {
    for (const c of CONDITIONS) expect(SPECIES.some((s) => (s.habitats[c.id] ?? 0) > 0), c.id).toBe(true);
  });
});
