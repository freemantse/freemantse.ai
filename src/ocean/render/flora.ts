/**
 * Seabed, kelp and coral.
 *
 * - The seabed is a 1D height field of layered simplex noise.
 * - Kelp and coral positions come from Poisson-disk sampling, so they look
 *   naturally scattered, with no clumps and no grid.
 * - Coral shapes are grown once with seeded recursive branching and cached as
 *   Path2D objects, so drawing them each frame is just translate + stroke.
 * - Kelp is rebuilt every frame because it sways in the current.
 */
import { poissonDisk } from "../poisson";
import { Rng, fnv1a } from "../rng";
import type { Noise2D } from "../noise";
import type { Condition } from "../conditions";
import type { Look } from "../species/draw";

export interface Kelp {
  x: number;
  layer: number;
  height: number;
  nodes: number;
  phase: number;
}

export interface Coral {
  x: number;
  layer: number;
  path: Path2D;
  fillPath?: Path2D;
  scale: number;
}

export interface Grass {
  x: number;
  layer: number;
  blades: number;
  h: number;
  phase: number;
}

const BED_STEP = 12;
const CHUNK = 1600;

interface Chunk {
  kelp: Kelp[];
  coral: Coral[];
  grass: Grass[];
}

/**
 * Flora is generated lazily in 1600 px chunks around the camera, each from its own
 * seed (`seed:chunkIndex`), so a dive can go left or right forever and coming back
 * shows exactly the same reef. The seabed is an analytic sum of sines, so it is
 * defined for any x without storing anything.
 */
export class Flora {
  hasBed = false;
  rocky = false;
  kelp: Kelp[] = [];
  coral: Coral[] = [];
  grass: Grass[] = [];
  private chunks = new Map<number, Chunk>();
  private seed = 1;
  private cond!: Condition;
  private unit = 1;
  private base = 0;
  private amp = 0;
  private ph = 0;
  private W = Infinity;

  /** W = world width (Infinity = endless), bedBase = average seabed y */
  build(rng: Rng, cond: Condition, W: number, bedBase: number, unit: number) {
    this.W = W;
    this.cond = cond;
    this.unit = unit;
    this.seed = rng.int(1, 2 ** 31 - 1);
    this.hasBed = cond.seabed !== "none";
    this.rocky = cond.seabed === "rock";
    this.amp = (this.rocky ? 34 : 14) * unit;
    this.ph = rng.next() * 1000;
    this.base = bedBase;
    this.chunks.clear();
    this.kelp = [];
    this.coral = [];
    this.grass = [];
    if (Number.isFinite(W)) this.ensure(0, W);
  }

  /** make sure chunks covering [x0, x1] exist; drop far-away ones */
  ensure(x0: number, x1: number) {
    if (!this.hasBed) return;
    const a = Math.floor(x0 / CHUNK) - 1;
    const b = Math.floor(x1 / CHUNK) + 1;
    let changed = false;
    for (let i = a; i <= b; i++) {
      if (this.chunks.has(i)) continue;
      if (Number.isFinite(this.W) && (i < 0 || i * CHUNK > this.W)) continue;
      this.chunks.set(i, this.gen(i));
      changed = true;
    }
    for (const i of this.chunks.keys()) {
      if (i < a - 4 || i > b + 4) {
        this.chunks.delete(i);
        changed = true;
      }
    }
    if (changed) {
      this.kelp = [];
      this.coral = [];
      this.grass = [];
      for (const c of this.chunks.values()) {
        this.kelp.push(...c.kelp);
        this.coral.push(...c.coral);
        this.grass.push(...c.grass);
      }
    }
  }

  private gen(i: number): Chunk {
    const rng = new Rng(fnv1a(`${this.seed}:${i}`));
    const c = this.cond;
    const unit = this.unit;
    const ox = i * CHUNK;
    const inside = (x: number) => !Number.isFinite(this.W) || x <= this.W;
    const out: Chunk = { kelp: [], coral: [], grass: [] };
    if (c.kelp > 0) {
      for (const p of scatter(rng, CHUNK, c.kelp, unit)) {
        const x = ox + p.x;
        if (!inside(x)) continue;
        out.kelp.push({
          x,
          layer: p.layer,
          height: Math.min(this.bedY(x), 1400 * unit) * rng.range(0.45, 0.92) * (p.layer === 0 ? 0.85 : 1),
          nodes: rng.int(14, 22),
          phase: rng.range(0, 100),
        });
      }
    }
    if (c.coral > 0) {
      for (const p of scatter(rng, CHUNK, c.coral, unit)) if (inside(ox + p.x)) out.coral.push(growCoral(rng, ox + p.x, p.layer, unit));
    }
    if (c.seagrass > 0) {
      for (const p of scatter(rng, CHUNK, c.seagrass * 3, unit)) {
        if (inside(ox + p.x)) out.grass.push({ x: ox + p.x, layer: Math.max(1, p.layer), blades: rng.int(3, 7), h: rng.range(16, 40) * unit, phase: rng.range(0, 10) });
      }
    }
    return out;
  }

  bedY(x: number): number {
    if (!this.hasBed) return Infinity;
    const n = this.ph;
    const a = Math.sin(x * 0.004 + n) + 0.5 * Math.sin(x * 0.011 + n * 2) + 0.25 * Math.sin(x * 0.027 + n * 3);
    const rock = this.rocky ? Math.max(0, Math.sin(x * 0.0065 + n * 5)) ** 3 * 2 : 0;
    return this.base - (a * 0.5 + rock) * this.amp;
  }

  /** deepest the seabed ever gets (for camera limits) */
  get maxBed() {
    return this.hasBed ? this.base + this.amp : Infinity;
  }

  drawBed(ctx: CanvasRenderingContext2D, camX: number, camY: number, vw: number, vh: number, look: Look) {
    if (!this.hasBed) return;
    const i0 = Math.floor(camX / BED_STEP) - 1;
    const i1 = Math.ceil((camX + vw) / BED_STEP) + 1;
    if (this.base - this.amp * 2 - camY > vh + 20) return;
    ctx.beginPath();
    ctx.moveTo(i0 * BED_STEP - camX, this.bedY(i0 * BED_STEP) - camY);
    for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(i * BED_STEP - camX, this.bedY(i * BED_STEP) - camY);
    ctx.lineTo(i1 * BED_STEP - camX, vh + 10);
    ctx.lineTo(i0 * BED_STEP - camX, vh + 10);
    ctx.closePath();
    ctx.fillStyle = look.fill;
    ctx.fill();
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = look.width;
    ctx.stroke();
    // sand ripples / rock strata
    ctx.beginPath();
    for (let i = i0 - (((i0 % 3) + 3) % 3); i < i1; i += 3) {
      const x = i * BED_STEP - camX;
      const y = this.bedY(i * BED_STEP) - camY + 10 + ((((i * 7) % 5) + 5) % 5) * 4;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 9, y - 3, x + (this.rocky ? 26 : 18), y);
    }
    ctx.lineWidth = look.width * 0.5;
    ctx.stroke();
  }

  drawCoral(ctx: CanvasRenderingContext2D, layer: number, camX: number, camY: number, vw: number, look: Look) {
    for (const c of this.coral) {
      if (c.layer !== layer) continue;
      const sx = c.x - camX;
      if (sx < -160 || sx > vw + 160) continue;
      const y = this.bedY(c.x) + 4 - camY;
      ctx.save();
      ctx.translate(sx, y);
      ctx.scale(c.scale, c.scale);
      if (c.fillPath) {
        ctx.fillStyle = look.fill;
        ctx.fill(c.fillPath);
      }
      if (look.glow) {
        ctx.strokeStyle = look.glow;
        ctx.lineWidth = (look.width * 3) / c.scale;
        ctx.stroke(c.path);
      }
      ctx.strokeStyle = look.stroke;
      ctx.lineWidth = look.width / c.scale;
      ctx.lineCap = "round";
      ctx.stroke(c.path);
      ctx.restore();
    }
  }

  drawGrass(ctx: CanvasRenderingContext2D, layer: number, camX: number, camY: number, vw: number, t: number, current: number, look: Look) {
    ctx.beginPath();
    for (const g of this.grass) {
      if (g.layer !== layer) continue;
      const sx = g.x - camX;
      if (sx < -60 || sx > vw + 60) continue;
      const y = this.bedY(g.x) + 3 - camY;
      for (let b = 0; b < g.blades; b++) {
        const bx = sx + (b - g.blades / 2) * 3;
        const sway = Math.sin(t * 1.2 + g.phase + b) * 6 + current * 0.3;
        const h = g.h * (0.7 + ((b * 37) % 10) / 30);
        ctx.moveTo(bx, y);
        ctx.quadraticCurveTo(bx + sway * 0.3, y - h * 0.6, bx + sway, y - h);
      }
    }
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = look.width * 0.8;
    ctx.stroke();
  }

  drawKelp(ctx: CanvasRenderingContext2D, layer: number, camX: number, camY: number, vw: number, t: number, current: number, noise: Noise2D, look: Look) {
    const stalk = new Path2D();
    const leaves = new Path2D();
    let any = false;
    for (const k of this.kelp) {
      if (k.layer !== layer) continue;
      const sx = k.x - camX;
      if (sx < -220 || sx > vw + 220) continue;
      any = true;
      const by = this.bedY(k.x) + 6 - camY;
      const seg = k.height / k.nodes;
      let x = sx;
      let y = by;
      let ang = -Math.PI / 2;
      stalk.moveTo(x, y);
      for (let i = 1; i <= k.nodes; i++) {
        const u = i / k.nodes;
        const sway = noise(k.phase + u * 0.8, t * 0.18) * 0.32 + Math.sin(t * 0.9 + k.phase + u * 3) * 0.06 + current * 0.004 * u;
        ang = -Math.PI / 2 + sway * (0.4 + u);
        const nx = x + Math.cos(ang) * seg;
        const ny = y + Math.sin(ang) * seg;
        stalk.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
        x = nx;
        y = ny;
        if (i > 1 && i % 2 === 0) {
          const side = i % 4 === 0 ? 1 : -1;
          const la = ang + side * (0.9 + Math.sin(t * 1.4 + i + k.phase) * 0.2);
          const ll = seg * 1.9;
          const lx = x + Math.cos(la) * ll;
          const ly = y + Math.sin(la) * ll;
          const mx = x + Math.cos(la) * ll * 0.5 + Math.cos(la - side * 1.2) * ll * 0.2;
          const my = y + Math.sin(la) * ll * 0.5 + Math.sin(la - side * 1.2) * ll * 0.2;
          leaves.moveTo(x, y);
          leaves.quadraticCurveTo(mx, my, lx, ly);
          const mx2 = x + Math.cos(la) * ll * 0.5 + Math.cos(la + side * 1.2) * ll * 0.15;
          const my2 = y + Math.sin(la) * ll * 0.5 + Math.sin(la + side * 1.2) * ll * 0.15;
          leaves.quadraticCurveTo(mx2, my2, x, y);
        }
      }
      stalk.lineTo(x, y);
    }
    if (!any) return;
    ctx.fillStyle = look.fill;
    ctx.fill(leaves);
    if (look.glow) {
      ctx.strokeStyle = look.glow;
      ctx.lineWidth = look.width * 3;
      ctx.stroke(stalk);
    }
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = look.width * 1.1;
    ctx.stroke(stalk);
    ctx.lineWidth = look.width * 0.7;
    ctx.stroke(leaves);
  }

}

/**
 * Poisson-disk scatter in a 2D band behind the seabed line. The band's depth (y)
 * becomes the layer (far / mid / near), and the minimum distance is chosen so we get
 * about `perThousand` items per 1000 px of width.
 */
function scatter(rng: Rng, W: number, perThousand: number, unit: number) {
  const bandH = 240;
  const n = Math.max(1, (perThousand * W) / 1000);
  const minDist = Math.max(14 * unit, Math.sqrt((W * bandH) / (n * 1.6)));
  return poissonDisk(W, bandH, minDist, () => rng.next()).map((p) => ({ x: p.x, layer: p.y < 80 ? 0 : p.y < 165 ? 1 : 2 }));
}

/** Seeded recursive growth for a handful of coral forms, cached as Path2D. */
function growCoral(rng: Rng, x: number, layer: number, unit: number): Coral {
  const path = new Path2D();
  let fillPath: Path2D | undefined;
  const type = rng.weighted(["branch", "fan", "brain", "tube", "soft"] as const, (t) => ({ branch: 3, fan: 2, brain: 2, tube: 1.5, soft: 2 })[t])!;
  const scale = rng.range(0.7, 1.25) * unit * (layer === 0 ? 0.7 : layer === 1 ? 0.9 : 1.1);

  const branch = (bx: number, by: number, ang: number, len: number, depth: number, spread: number) => {
    const ex = bx + Math.cos(ang) * len;
    const ey = by + Math.sin(ang) * len;
    path.moveTo(bx, by);
    path.quadraticCurveTo(bx + Math.cos(ang + 0.3) * len * 0.5, by + Math.sin(ang + 0.3) * len * 0.5, ex, ey);
    if (depth <= 0) return;
    const kids = rng.int(2, 3);
    for (let i = 0; i < kids; i++) {
      branch(ex, ey, ang + rng.range(-spread, spread), len * rng.range(0.62, 0.8), depth - 1, spread);
    }
  };

  switch (type) {
    case "branch":
      for (let i = 0; i < rng.int(1, 3); i++) branch(rng.range(-10, 10), 0, -Math.PI / 2 + rng.range(-0.4, 0.4), rng.range(18, 30), 4, 0.55);
      break;
    case "fan": {
      // a sea fan: many fine branches inside a flattened fan + cross-mesh
      branch(0, 0, -Math.PI / 2, 14, 5, 0.42);
      const r = rng.range(46, 70);
      for (let i = 0; i < 6; i++) {
        const rr = r * (0.35 + i * 0.12);
        path.moveTo(-rr * 0.8, -rr * 0.55);
        path.quadraticCurveTo(0, -rr * 1.05, rr * 0.8, -rr * 0.55);
      }
      break;
    }
    case "brain": {
      const r = rng.range(16, 28);
      fillPath = new Path2D();
      fillPath.ellipse(0, 0, r * 1.25, r, 0, Math.PI, 0);
      path.ellipse(0, 0, r * 1.25, r, 0, Math.PI, 0);
      for (let i = 1; i < 4; i++) {
        const rr = r * (1 - i * 0.24);
        path.moveTo(-rr * 1.2, 0);
        for (let a = 0; a <= 12; a++) {
          const t = Math.PI + (a / 12) * Math.PI;
          const wob = 1 + Math.sin(a * 2.4 + i) * 0.08;
          path.lineTo(Math.cos(t) * rr * 1.25 * wob, Math.sin(t) * rr * wob);
        }
      }
      break;
    }
    case "tube": {
      fillPath = new Path2D();
      const n = rng.int(2, 4);
      for (let i = 0; i < n; i++) {
        const tx = (i - n / 2) * 12;
        const h = rng.range(28, 56);
        const w = rng.range(5, 8);
        const lean = rng.range(-6, 6);
        const p = new Path2D();
        p.moveTo(tx - w, 0);
        p.quadraticCurveTo(tx - w + lean * 0.5, -h * 0.5, tx - w + lean, -h);
        p.lineTo(tx + w + lean, -h);
        p.quadraticCurveTo(tx + w + lean * 0.5, -h * 0.5, tx + w, 0);
        path.addPath(p);
        fillPath.addPath(p);
        path.moveTo(tx - w + lean + w * 2, -h);
        path.ellipse(tx + lean, -h, w, w * 0.35, 0, 0, Math.PI * 2);
      }
      break;
    }
    case "soft": {
      const n = rng.int(5, 9);
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (i / (n - 1) - 0.5) * 1.6;
        const len = rng.range(20, 36);
        const ex = Math.cos(a) * len;
        const ey = Math.sin(a) * len;
        path.moveTo(0, 0);
        path.quadraticCurveTo(ex * 0.3 + rng.range(-6, 6), ey * 0.6, ex, ey);
        path.moveTo(ex + 3, ey);
        path.arc(ex, ey, 3, 0, Math.PI * 2);
      }
      break;
    }
  }
  return { x, layer, path, fillPath, scale };
}
