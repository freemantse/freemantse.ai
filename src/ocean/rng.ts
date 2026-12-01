/**
 * Seeded randomness.
 *
 * - fnv1a: hashes any string to a 32-bit seed (FNV-1a).
 * - mulberry32: tiny, fast PRNG; the same seed always yields the same sequence.
 * - nextSeed: Weyl step by 2^32/φ so consecutive seeds are spread evenly.
 */

export function fnv1a(input: string): number {
  let h = 0x811c9dc5; // 2166136261, FNV offset basis
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193); // 16777619, FNV prime
  }
  return h >>> 0 || 1;
}

export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export const GOLDEN = 0x9e3779b9;
export const nextSeed = (seed: number) => (seed + GOLDEN) >>> 0 || 1;

export class Rng {
  readonly seed: number;
  private gen: () => number;

  constructor(seed: number) {
    this.seed = seed >>> 0 || 1;
    this.gen = mulberry32(this.seed);
  }

  /** float in [0, 1) */
  next(): number {
    return this.gen();
  }
  range(min: number, max: number): number {
    return min + (max - min) * this.gen();
  }
  /** integer in [min, max] inclusive */
  int(min: number, max: number): number {
    return min + Math.floor(this.gen() * (max - min + 1));
  }
  chance(p: number): boolean {
    return this.gen() < p;
  }
  sign(): 1 | -1 {
    return this.gen() < 0.5 ? -1 : 1;
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.gen() * items.length)];
  }
  /** Weighted pick: cumulative-sum scan, O(n). */
  weighted<T>(items: readonly T[], weight: (item: T) => number): T | undefined {
    let total = 0;
    for (const it of items) total += Math.max(0, weight(it));
    if (total <= 0) return undefined;
    let r = this.gen() * total;
    for (const it of items) {
      r -= Math.max(0, weight(it));
      if (r < 0) return it;
    }
    return items[items.length - 1];
  }
  /** Fisher–Yates shuffle (in place). */
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.gen() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  /** Derive an independent child generator (e.g. one per subsystem). */
  fork(label: string): Rng {
    return new Rng(fnv1a(`${this.seed}:${label}`));
  }
}
