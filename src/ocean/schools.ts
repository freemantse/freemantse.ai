/**
 * Fish schools.
 *
 * BoidSchool: Craig Reynolds' boids (1987). Each fish steers by three local rules
 * (separation, alignment, cohesion), plus a moving goal and fleeing from threats.
 * Neighbours are found with a SpatialHash, so the cost is ~O(n) per frame, not O(n²).
 *
 * VortexSchool: "storms". A bait ball (sphere) or barracuda tornado (cylinder) is
 * drawn in pseudo-3D. Each fish orbits a shared centre. Its depth z = sin θ sets its
 * size, brightness and draw order, and its body is foreshortened by |sin θ| when it
 * swims toward or away from you. Predators punch holes in the shape and the
 * displaced fish spring back, so the ball splits and re-forms.
 */
import { SpatialHash } from "./spatialHash";
import type { SchoolDef } from "./species/catalog";
import { addSchoolFish } from "./species/custom";
import { glowDot } from "./species/draw";
import type { Look } from "./species/draw";
import type { Env } from "./creature";

export interface Threat {
  x: number;
  y: number;
  r: number;
  k: number;
  /** solid radius: fish inside it are physically pushed out (the diver's body) */
  hard?: number;
}

export interface School {
  def: SchoolDef;
  layer: number;
  gone: boolean;
  cx: number;
  cy: number;
  radius: number;
  /** fish left / fish at the start (a school breaks up when too few remain) */
  count: number;
  initial: number;
  update(dt: number, env: Env, threats: Threat[], t: number): void;
  /** a predator's mouth at x,y swallows up to `max` fish within r; returns how many */
  eat(x: number, y: number, r: number, max: number): number;
  draw(ctx: CanvasRenderingContext2D, look: Look, back: Look, camX: number, camY: number, t: number): void;
  sample(out: { x: number; y: number; r: number }[], every: number): void;
}

export class BoidSchool implements School {
  readonly def: SchoolDef;
  readonly layer: number;
  gone = false;
  cx: number;
  cy: number;
  radius: number;
  private n: number;
  readonly initial: number;
  private x: Float32Array;
  private y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private ph: Float32Array;
  private fishLen: number;
  private speed: number;
  private dir: 1 | -1;
  private hash: SpatialHash;
  private seed: number;
  // accumulators for the neighbour visit (avoid per-fish closures)
  private i = 0;
  private sx = 0;
  private sy = 0;
  private ax = 0;
  private ay = 0;
  private cxs = 0;
  private cys = 0;
  private cnt = 0;

  constructor(def: SchoolDef, n: number, cx: number, cy: number, scale: number, layer: number, dir: 1 | -1, random: () => number) {
    this.def = def;
    this.layer = layer;
    this.n = n;
    this.initial = n;
    this.cx = cx;
    this.cy = cy;
    this.dir = dir;
    this.fishLen = def.fishPx * scale;
    this.speed = def.speed * (0.6 + 0.4 * scale);
    this.radius = Math.sqrt(n) * this.fishLen * 1.2;
    this.hash = new SpatialHash(this.fishLen * 4);
    this.seed = random() * 1000;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * this.radius;
      this.x[i] = cx + Math.cos(a) * r * 1.4;
      this.y[i] = cy + Math.sin(a) * r * 0.6;
      this.vx[i] = dir * this.speed * (0.8 + random() * 0.4);
      this.vy[i] = (random() - 0.5) * this.speed * 0.2;
      this.ph[i] = random() * 6.28;
    }
  }

  get count() {
    return this.n;
  }

  eat(x: number, y: number, r: number, max: number) {
    let eaten = 0;
    for (let i = this.n - 1; i >= 0 && eaten < max; i--) {
      if ((this.x[i] - x) ** 2 + (this.y[i] - y) ** 2 > r * r) continue;
      const last = --this.n;
      this.x[i] = this.x[last];
      this.y[i] = this.y[last];
      this.vx[i] = this.vx[last];
      this.vy[i] = this.vy[last];
      this.ph[i] = this.ph[last];
      eaten++;
    }
    if (this.n < Math.max(6, this.initial * 0.25)) this.gone = true;
    return eaten;
  }

  private visit = (j: number) => {
    const i = this.i;
    if (j === i) return;
    const dx = this.x[j] - this.x[i];
    const dy = this.y[j] - this.y[i];
    const d2 = dx * dx + dy * dy;
    const R = this.fishLen * 3.2;
    if (d2 > R * R) return;
    const d = Math.sqrt(d2) || 0.01;
    const sepR = this.fishLen * 1.3;
    if (d < sepR) {
      const k = (1 - d / sepR) / d;
      this.sx -= dx * k;
      this.sy -= dy * k;
    }
    this.ax += this.vx[j];
    this.ay += this.vy[j];
    this.cxs += this.x[j];
    this.cys += this.y[j];
    this.cnt++;
  };

  update(dt: number, env: Env, threats: Threat[], t: number) {
    const sp = this.speed;
    // the school's goal drifts across (transient) or wanders around (resident)
    const [z0, z1] = env.zone(this.def.zone);
    if (this.def.transient) {
      this.cx += this.dir * sp * 0.85 * dt;
      this.cy += env.noise(this.seed, t * 0.1) * 30 * dt;
      if (env.bounded && ((this.dir > 0 && this.cx > env.W + this.radius * 3 + 400) || (this.dir < 0 && this.cx < -this.radius * 3 - 400))) this.gone = true;
    } else {
      this.cx += (env.noise(this.seed, t * 0.05) * sp * 0.6 + env.current * 0.3) * dt;
      this.cy += env.noise(this.seed + 9, t * 0.05) * sp * 0.3 * dt;
      if (env.bounded) {
        const m = Math.min(env.W * 0.2, 260);
        this.cx = Math.min(Math.max(this.cx, m), env.W - m);
      }
    }
    this.cy = Math.min(Math.max(this.cy, z0 + this.radius * 0.5), Math.max(z0 + this.radius * 0.5, z1 - this.radius * 0.5));

    this.hash.build(this.x, this.y, this.n);
    const maxS = sp * 1.5;
    const minS = sp * 0.45;
    for (let i = 0; i < this.n; i++) {
      this.i = i;
      this.sx = this.sy = this.ax = this.ay = this.cxs = this.cys = 0;
      this.cnt = 0;
      this.hash.query(this.x[i], this.y[i], this.fishLen * 3.2, this.visit);
      let fx = this.sx * sp * 3.2;
      let fy = this.sy * sp * 3.2;
      if (this.cnt) {
        fx += (this.ax / this.cnt - this.vx[i]) * 1.6;
        fy += (this.ay / this.cnt - this.vy[i]) * 1.6;
        fx += (this.cxs / this.cnt - this.x[i]) * 0.9;
        fy += (this.cys / this.cnt - this.y[i]) * 0.9;
      }
      // goal
      fx += (this.cx - this.x[i]) * 0.35;
      fy += (this.cy - this.y[i]) * 0.5;
      if (this.def.transient) fx += this.dir * sp * 0.6;
      // threats
      let panic = 0;
      for (const th of threats) {
        const dx = this.x[i] - th.x;
        const dy = this.y[i] - th.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < th.r * th.r) {
          const d = Math.sqrt(d2) || 1;
          const k = (1 - d / th.r) * th.k;
          fx += (dx / d) * k * sp * 14;
          fy += (dy / d) * k * sp * 14;
          panic = Math.max(panic, k);
          if (th.hard && d < th.hard) {
            this.x[i] += (dx / d) * (th.hard - d);
            this.y[i] += (dy / d) * (th.hard - d);
          }
        }
      }
      let vx = this.vx[i] + fx * dt;
      let vy = this.vy[i] + fy * dt;
      const v = Math.hypot(vx, vy) || 1;
      const cap = maxS * (1 + panic * 0.9);
      if (v > cap) {
        vx *= cap / v;
        vy *= cap / v;
      } else if (v < minS) {
        vx *= minS / v;
        vy *= minS / v;
      }
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.x[i] += vx * dt;
      this.y[i] += vy * dt;
      this.ph[i] += dt * (6 + v * 0.05) * (1 + panic);
    }
  }

  draw(ctx: CanvasRenderingContext2D, look: Look, _back: Look, camX: number, camY: number) {
    const shape = this.def.shape;
    ctx.beginPath();
    for (let i = 0; i < this.n; i++) {
      const x = this.x[i] - camX;
      const y = this.y[i] - camY;
      if (x < -60 || y < -60 || x > ctx.canvas.width + 60 || y > ctx.canvas.height + 60) continue;
      addSchoolFish(ctx, x, y, Math.atan2(this.vy[i], this.vx[i]), this.fishLen, Math.sin(this.ph[i]), shape);
    }
    ctx.fillStyle = look.fill;
    ctx.fill();
    if (look.glow) {
      ctx.strokeStyle = look.glow;
      ctx.lineWidth = look.width * 2.4;
      ctx.stroke();
    }
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = look.width * 0.75;
    ctx.stroke();
    if (shape.lumen) {
      for (let i = 0; i < this.n; i += 2) {
        glowDot(ctx, this.x[i] - camX, this.y[i] - camY, this.fishLen * 0.09, look, 0.7);
      }
    }
  }

  sample(out: { x: number; y: number; r: number }[], every: number) {
    for (let i = 0; i < this.n; i += every) out.push({ x: this.x[i], y: this.y[i], r: this.fishLen * 1.5 });
  }
}

export class VortexSchool implements School {
  readonly def: SchoolDef;
  readonly layer: number;
  gone = false;
  cx: number;
  cy: number;
  radius: number;
  private height: number;
  private n: number;
  readonly initial: number;
  private theta: Float32Array;
  private omega: Float32Array;
  private rad: Float32Array;
  private hgt: Float32Array;
  private dx: Float32Array;
  private dy: Float32Array;
  private px: Float32Array;
  private py: Float32Array;
  private z: Float32Array;
  private ph: Float32Array;
  private fishLen: number;
  private seed: number;
  private agitation = 0;

  constructor(def: SchoolDef, n: number, cx: number, cy: number, scale: number, layer: number, random: () => number) {
    this.def = def;
    this.layer = layer;
    this.n = n;
    this.initial = n;
    this.cx = cx;
    this.cy = cy;
    this.fishLen = def.fishPx * scale;
    const tornado = def.form === "tornado";
    this.radius = (tornado ? 95 : 85) * scale * (0.85 + random() * 0.3);
    this.height = tornado ? this.radius * 2.6 : this.radius * 2;
    this.seed = random() * 1000;
    this.theta = new Float32Array(n);
    this.omega = new Float32Array(n);
    this.rad = new Float32Array(n);
    this.hgt = new Float32Array(n);
    this.dx = new Float32Array(n);
    this.dy = new Float32Array(n);
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.z = new Float32Array(n);
    this.ph = new Float32Array(n);
    const spin = random() < 0.5 ? 1 : -1;
    const baseW = (def.speed / this.radius) * spin;
    for (let i = 0; i < n; i++) {
      this.theta[i] = random() * Math.PI * 2;
      const h = random() * 2 - 1;
      this.hgt[i] = h;
      const shell = 0.55 + 0.45 * Math.sqrt(random());
      this.rad[i] = tornado ? shell * (0.75 + 0.25 * Math.cos(h * 1.3)) : shell * Math.sqrt(Math.max(0.05, 1 - h * h));
      this.omega[i] = baseW * (0.8 + random() * 0.4);
      this.ph[i] = random() * 6.28;
    }
  }

  get count() {
    return this.n;
  }

  eat(x: number, y: number, r: number, max: number) {
    let eaten = 0;
    const arrays = [this.theta, this.omega, this.rad, this.hgt, this.dx, this.dy, this.px, this.py, this.z, this.ph];
    for (let i = this.n - 1; i >= 0 && eaten < max; i--) {
      if ((this.px[i] - x) ** 2 + (this.py[i] - y) ** 2 > r * r) continue;
      const last = --this.n;
      for (const a of arrays) a[i] = a[last];
      eaten++;
    }
    if (this.n < Math.max(8, this.initial * 0.25)) this.gone = true;
    return eaten;
  }

  update(dt: number, env: Env, threats: Threat[], t: number) {
    // slow wander of the whole ball, dodging away from threats near its centre
    let dodgeX = 0;
    let dodgeY = 0;
    for (const th of threats) {
      const ddx = this.cx - th.x;
      const ddy = this.cy - th.y;
      const d = Math.hypot(ddx, ddy) || 1;
      if (d < this.radius * 2.2) {
        dodgeX += (ddx / d) * th.k * 25;
        dodgeY += (ddy / d) * th.k * 15;
      }
    }
    this.cx += (env.noise(this.seed, t * 0.04) * 18 + env.current * 0.4 + dodgeX) * dt;
    this.cy += (env.noise(this.seed + 5, t * 0.04) * 10 + dodgeY) * dt;
    if (env.bounded) {
      const m = Math.min(env.W * 0.22, 320);
      this.cx = Math.min(Math.max(this.cx, m), env.W - m);
    }
    const [z0, z1] = env.zone(this.def.zone);
    this.cy = Math.min(Math.max(this.cy, z0 + this.height * 0.5), Math.max(z0 + this.height * 0.5, z1 - this.height * 0.5));

    const tornado = this.def.form === "tornado";
    let agit = 0;
    for (let i = 0; i < this.n; i++) {
      this.theta[i] += this.omega[i] * dt * (1 + this.agitation * 0.8);
      const th = this.theta[i];
      const h = this.hgt[i];
      const r = this.radius * this.rad[i];
      const bx = this.cx + Math.cos(th) * r;
      const by = this.cy + h * this.height * 0.5 + (tornado ? Math.sin(th) * r * 0.12 : Math.sin(th * 2 + h * 3) * 4);
      // threats displace fish; a spring pulls them back into formation
      let ddx = this.dx[i];
      let ddy = this.dy[i];
      const fx = bx + ddx;
      const fy = by + ddy;
      for (const tt of threats) {
        const ex = fx - tt.x;
        const ey = fy - tt.y;
        const d2 = ex * ex + ey * ey;
        if (d2 < tt.r * tt.r) {
          const d = Math.sqrt(d2) || 1;
          const k = (1 - d / tt.r) * tt.k;
          ddx += (ex / d) * k * 420 * dt;
          ddy += (ey / d) * k * 420 * dt;
          if (tt.hard && d < tt.hard) {
            ddx += (ex / d) * (tt.hard - d);
            ddy += (ey / d) * (tt.hard - d);
          }
          agit = Math.max(agit, k);
        }
      }
      ddx -= ddx * Math.min(1, dt * 1.4);
      ddy -= ddy * Math.min(1, dt * 1.4);
      this.dx[i] = ddx;
      this.dy[i] = ddy;
      this.px[i] = bx + ddx;
      this.py[i] = by + ddy;
      this.z[i] = Math.sin(th);
      this.ph[i] += dt * 9;
    }
    this.agitation += (agit - this.agitation) * Math.min(1, dt * 2);
  }

  draw(ctx: CanvasRenderingContext2D, look: Look, back: Look, camX: number, camY: number) {
    const shape = this.def.shape;
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let i = 0; i < this.n; i++) {
        const z = this.z[i];
        if ((pass === 0) !== (z < 0)) continue;
        const th = this.theta[i];
        // tangential velocity sign decides which way the fish faces
        const vx = -Math.sin(th) * Math.sign(this.omega[i]);
        const foreshorten = 0.3 + 0.7 * Math.abs(Math.sin(th));
        const ang = (vx >= 0 ? 0 : Math.PI) + (vx >= 0 ? 1 : -1) * this.dy[i] * 0.004;
        const zs = (0.78 + 0.22 * z) * foreshorten;
        addSchoolFish(ctx, this.px[i] - camX, this.py[i] - camY, ang, this.fishLen, Math.sin(this.ph[i]), shape, zs);
      }
      const l = pass === 0 ? back : look;
      ctx.fillStyle = l.fill;
      ctx.fill();
      if (l.glow) {
        ctx.strokeStyle = l.glow;
        ctx.lineWidth = l.width * 2.2;
        ctx.stroke();
      }
      ctx.strokeStyle = l.stroke;
      ctx.lineWidth = l.width * 0.7;
      ctx.stroke();
    }
  }

  sample(out: { x: number; y: number; r: number }[], every: number) {
    for (let i = 0; i < this.n; i += every) out.push({ x: this.px[i], y: this.py[i], r: this.fishLen * 1.4 });
  }
}
