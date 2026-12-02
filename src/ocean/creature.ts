/**
 * A single animal, steered by Reynolds-style behaviours:
 * the current state produces a *desired velocity*, and the creature turns toward it
 * with limited acceleration, which gives smooth, weighty motion.
 *
 * States: swim (per-species behaviour), rest, vertical (sperm-whale nap), loop
 * (seal / sea lion / manta barrel roll), orbit + leave (curious about the diver),
 * flee (shy), hunt + coast (a predator charging through a school of fish, alone or
 * in a feeding frenzy), and following a pod leader.
 */
import type { CreatureDef, Zone } from "./species/catalog";
import type { Look, Pose } from "./species/draw";
import type { Noise2D } from "./noise";

export interface Focus {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Env {
  W: number;
  /** false in dive mode: the world has no left/right edges */
  bounded: boolean;
  H: number;
  mode: "ambient" | "game";
  zone: (z: Zone) => [number, number];
  bedY: (x: number) => number;
  current: number;
  focus: Focus | null;
  frenzy: { x: number; y: number; r: number } | null;
  noise: Noise2D;
  random: () => number;
}

type State = "swim" | "rest" | "vertical" | "loop" | "orbit" | "leave" | "flee" | "hunt" | "coast";

const TAU = Math.PI * 2;
const ROUND = new Set(["mola", "green-turtle", "octopus", "manta", "eagle-ray", "stingray"]);
const wrap = (a: number) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};

export class Creature {
  readonly def: CreatureDef;
  x: number;
  y: number;
  vx: number;
  vy = 0;
  readonly size: number;
  readonly layer: number;
  readonly rand: number;
  readonly speed: number;
  dir: 1 | -1;
  phase: number;
  age = 0;
  facing: number;
  angle = 0;
  bend = 0;
  state: State = "swim";
  stateT = 0;
  cooldown = 4;
  spin: 1 | -1 = 1;
  leader: Creature | null = null;
  offX = 0;
  offY = 0;
  gone = false;
  frenzyHunter = false;
  /** a school this predator decided to hunt on its own (null when not hunting) */
  prey: (() => { x: number; y: number; r: number } | null) | null = null;
  huntLeft = 0;
  /** seconds left of being shoved by the diver (steering mostly off) */
  bumpT = 0;
  private pose: Pose = { phase: 0, time: 0, speed: 0, bend: 0, rand: 0 };

  constructor(def: CreatureDef, x: number, y: number, dir: 1 | -1, size: number, layer: number, rand: number) {
    this.def = def;
    this.x = x;
    this.y = y;
    this.dir = dir;
    this.size = size;
    this.layer = layer;
    this.rand = rand;
    // cruise speed: body lengths/s, kept within a calm on-screen range
    this.speed = Math.min(150, Math.max(10, def.cruise * size)) * (0.85 + rand * 0.3);
    this.vx = dir * this.speed;
    this.facing = def.upright ? 1 : dir;
    this.phase = rand * TAU;
    this.angle = def.upright ? -Math.PI / 2 : 0;
  }

  setState(s: State, t: number) {
    this.state = s;
    this.stateT = t;
  }

  update(dt: number, env: Env) {
    const d = this.def;
    this.age += dt;
    this.stateT -= dt;
    this.cooldown -= dt;
    const s = this.speed;
    let tx = 0; // desired direction
    let ty = 0;
    let sp = s;
    let direct: [number, number] | null = null; // desired velocity given directly
    let free = false;
    let accel = s * 1.3 + 18;

    // ---- reactions to the diver (dive mode only) ----
    const f = env.focus;
    if (f && this.state === "swim" && this.cooldown < 0 && !this.frenzyHunter) {
      const dist = Math.hypot(this.x - f.x, this.y - f.y);
      if (dist < this.size * 0.7 + 280) {
        if (d.reaction === "curious" || d.reaction === "playful") {
          this.setState("orbit", 6 + env.random() * 7);
          this.spin = env.random() < 0.5 ? 1 : -1;
        } else if (d.reaction === "shy") {
          this.setState("flee", 2.5 + env.random() * 2);
          this.cooldown = 10;
        }
      }
    }

    // ---- hunting: alone (prey) or as part of a feeding frenzy ----
    if (this.prey) {
      this.huntLeft -= dt;
      if (this.huntLeft <= 0 || !this.prey()) {
        this.prey = null;
        this.cooldown = 15;
        if (this.state === "hunt" || this.state === "coast") this.setState("swim", 0);
      }
    }
    if (this.frenzyHunter && !env.frenzy) this.frenzyHunter = false;
    const target = this.prey?.() ?? (this.frenzyHunter ? env.frenzy : null);
    if (target && (this.state === "swim" || this.state === "orbit")) this.setState("hunt", 8);
    if (!target && (this.state === "hunt" || this.state === "coast")) this.setState("swim", 0);

    // ---- special behaviours that kick in by themselves ----
    if (this.state === "swim" && this.cooldown < 0 && !this.leader) {
      if (d.special === "loop" && env.random() < dt * 0.08) {
        this.setState("loop", 2.4);
        this.spin = env.random() < 0.5 ? 1 : -1;
        this.cooldown = 8;
      } else if (d.special === "barrel-roll" && env.random() < dt * 0.03) {
        this.setState("loop", 4);
        this.spin = this.dir > 0 ? -1 : 1;
        this.cooldown = 14;
      } else if (d.behaviour === "bottom" && env.random() < dt * 0.06) {
        this.setState("rest", 5 + env.random() * 9);
        this.cooldown = 6;
      }
    }

    // pod followers copy special poses from their leader
    const L = this.leader && !this.leader.gone ? this.leader : null;
    if (L && L.state === "vertical" && this.state !== "vertical") this.setState("vertical", L.stateT);

    switch (this.state) {
      case "rest":
        sp = 0;
        tx = this.dir;
        if (this.stateT < 0) this.setState("swim", 0);
        break;
      case "vertical":
        sp = 0;
        accel = 25;
        if (this.stateT < 0) {
          this.setState("swim", 0);
          this.cooldown = 30;
        }
        break;
      case "loop": {
        free = true;
        const w = (TAU / (d.special === "barrel-roll" ? 4 : 2.4)) * this.spin;
        const c = Math.cos(w * dt);
        const sn = Math.sin(w * dt);
        const vx = this.vx * c - this.vy * sn;
        const vy = this.vx * sn + this.vy * c;
        const m = Math.hypot(vx, vy) || 1;
        const k = (s * 1.4) / m;
        direct = [vx * k, vy * k];
        accel = 1e4;
        if (this.stateT < 0) this.setState("swim", 0);
        break;
      }
      case "orbit": {
        if (!f) {
          this.setState("swim", 0);
          break;
        }
        const rx = this.x - f.x;
        const ry = this.y - f.y;
        const dist = Math.hypot(rx, ry) || 1;
        const R = this.size * 0.55 + (d.reaction === "playful" ? 90 : 170);
        const radial = (R - dist) / R;
        tx = (-ry / dist) * this.spin + (rx / dist) * radial * 1.6;
        ty = (rx / dist) * this.spin + (ry / dist) * radial * 1.6;
        sp = s * 1.35;
        if (d.special === "loop" && env.random() < dt * 0.15) this.setState("loop", 2.4);
        if (this.stateT < 0) {
          this.setState("leave", 5);
          this.cooldown = 22;
        }
        break;
      }
      case "leave":
      case "flee": {
        if (!f) {
          this.setState("swim", 0);
          break;
        }
        const rx = this.x - f.x;
        const ry = this.y - f.y;
        const dist = Math.hypot(rx, ry) || 1;
        tx = rx / dist;
        ty = (ry / dist) * 0.5;
        sp = s * (this.state === "flee" ? 2.2 : 1.2);
        accel *= this.state === "flee" ? 2.5 : 1;
        if (this.stateT < 0) {
          this.dir = tx >= 0 ? 1 : -1;
          this.setState("swim", 0);
        }
        break;
      }
      case "hunt": {
        const fr = target;
        if (!fr) {
          this.setState("swim", 0);
          break;
        }
        const rx = fr.x - this.x;
        const ry = fr.y - this.y;
        const dist = Math.hypot(rx, ry) || 1;
        tx = rx / dist;
        ty = ry / dist;
        sp = s * 2.6;
        accel *= 2.2;
        if (dist < fr.r * 0.3 || this.stateT < 0) this.setState("coast", 1 + env.random() * 0.8);
        break;
      }
      case "coast":
        tx = this.vx;
        ty = this.vy * 0.6;
        sp = s * 2;
        if (this.stateT < 0) this.setState("hunt", 6);
        break;
      default: {
        // ---- swim: per-behaviour cruising ----
        const wob = env.noise(this.rand * 97, this.age * 0.06);
        tx = this.dir;
        ty = wob * 0.35;
        const resident = d.behaviour === "patrol" || d.behaviour === "bottom" || d.behaviour === "surface" || d.behaviour === "drift";
        if (resident && env.bounded) {
          const m = Math.min(env.W * 0.12, 200) + this.size * 0.3;
          if (this.x < m && this.dir < 0) this.dir = 1;
          if (this.x > env.W - m && this.dir > 0) this.dir = -1;
        } else if (resident && env.random() < dt * 0.025) this.dir = this.dir > 0 ? -1 : 1;
        if (d.behaviour === "drift") {
          const a = env.noise(this.rand * 31, this.age * 0.04) * Math.PI;
          tx = Math.cos(a) * 0.5 + this.dir * 0.5;
          ty = Math.sin(a) * 0.5;
          sp = s * 0.7;
          if (d.upright) {
            const pulse = Math.max(0, Math.sin(this.phase));
            ty -= 0.5;
            sp = s * (0.25 + 1.3 * pulse);
          }
        }
        if (d.behaviour === "bottom") {
          const by = env.bedY(this.x);
          if (Number.isFinite(by)) {
            const target = by - this.size * (d.id === "octopus" ? 0.28 : 0.08);
            ty = Math.max(-1, Math.min(1, (target - this.y) / 30));
          }
          sp = s * 0.8;
        }
        if (L) {
          // pod follower: hold a slot relative to the leader
          const gx = L.x + this.offX * Math.sign(L.facing || 1);
          const gy = L.y + this.offY;
          direct = [L.vx + (gx - this.x) * 0.7, L.vy + (gy - this.y) * 0.7];
        }
      }
    }

    // ---- keep to the species' depth zone (soft walls) ----
    if (!direct && this.state !== "hunt" && this.state !== "coast") {
      const [z0, z1] = env.zone(d.zone);
      const band = env.H * 0.08 + 20;
      if (this.y < z0) ty += (z0 - this.y) / band;
      else if (this.y > z1) ty -= (this.y - z1) / band;
      const bed = env.bedY(this.x);
      if (this.y > bed - this.size * 0.1 && d.behaviour !== "bottom") ty -= 1.5;
    }
    // don't break the surface (scaled by body size so big animals stay fully underwater)
    if (this.y < this.size * (d.upright ? 0.5 : 0.32) + 8 && this.state !== "loop") ty += 1.2;

    // ---- steer toward the desired velocity ----
    let dvx: number;
    let dvy: number;
    if (direct) {
      dvx = direct[0];
      dvy = direct[1];
      const m = Math.hypot(dvx, dvy);
      const cap = s * 2.8;
      if (m > cap) {
        dvx *= cap / m;
        dvy *= cap / m;
      }
    } else {
      const m = Math.hypot(tx, ty) || 1;
      dvx = (tx / m) * sp;
      dvy = (ty / m) * sp;
    }
    if (this.bumpT > 0) {
      // just got shoved: mostly coast with the impulse, then recover
      this.bumpT -= dt;
      accel *= 0.12;
      const k = Math.exp(-dt * 1.4);
      this.vx *= k;
      this.vy *= k;
    }
    let ax = dvx - this.vx;
    let ay = dvy - this.vy;
    const am = Math.hypot(ax, ay);
    const maxA = accel * dt;
    if (am > maxA) {
      ax *= maxA / am;
      ay *= maxA / am;
    }
    this.vx += ax;
    this.vy += ay;
    this.x += (this.vx + env.current * 0.25) * dt;
    this.y += this.vy * dt;

    // ---- orientation ----
    const speedNow = Math.hypot(this.vx, this.vy);
    const prev = this.angle;
    if (d.upright) {
      // jellyfish stay mostly bell-up and only lean a little into their drift
      const lean = speedNow > 2 ? Math.max(-0.5, Math.min(0.5, (this.vx / speedNow) * 0.6)) : 0;
      this.angle += wrap(-Math.PI / 2 + lean - this.angle) * Math.min(1, dt * 1.5);
    } else {
      if (!free && Math.abs(this.vx) > s * 0.12) {
        const ft = Math.sign(this.vx);
        this.facing += (ft - this.facing) * Math.min(1, dt * 2.2);
      }
      const fs = this.facing >= 0 ? 1 : -1;
      let target: number;
      if (this.state === "vertical") target = -Math.PI / 2;
      else if (free) target = Math.atan2(this.vy, this.vx * fs);
      else {
        const mp = d.maxPitch ?? 0.5;
        target = speedNow < 2 ? this.angle * 0.98 : Math.max(-mp, Math.min(mp, Math.atan2(this.vy, Math.abs(this.vx))));
      }
      this.angle += wrap(target - this.angle) * Math.min(1, dt * (free ? 12 : 2.5));
    }
    const turn = wrap(this.angle - prev) / Math.max(dt, 1e-3);
    this.bend += (Math.max(-1, Math.min(1, -turn * 0.8)) - this.bend) * Math.min(1, dt * 4);

    const norm = Math.min(1.6, speedNow / s);
    const beat = this.state === "rest" || this.state === "vertical" ? 0.15 : d.beat * (0.45 + 0.75 * norm);
    this.phase += dt * TAU * beat;
  }

  draw(ctx: CanvasRenderingContext2D, look: Look, camX: number, camY: number) {
    const p = this.pose;
    p.phase = this.phase;
    p.time = this.age;
    p.speed = Math.min(1, Math.hypot(this.vx, this.vy) / this.speed);
    p.bend = this.bend;
    p.rand = this.rand;
    ctx.save();
    ctx.translate(this.x - camX, this.y - camY);
    if (this.def.upright) {
      ctx.rotate(this.angle);
    } else {
      const fv = Math.sign(this.facing || 1) * Math.max(0.1, Math.abs(this.facing));
      ctx.scale(fv, 1);
      ctx.rotate(this.angle);
    }
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    this.def.draw(ctx, this.size, p, look);
    ctx.restore();
  }

  /**
   * Collision with the diver (a circle at dx,dy of radius R). Long bodies are
   * capsules along the heading, round ones (mola, rays, jellies…) circles. On
   * overlap the animal is moved out of the way and given a shove.
   */
  pushFrom(dx: number, dy: number, R: number, dvx: number, dvy: number, force = 1) {
    const round = this.def.upright || ROUND.has(this.def.id);
    let qx = this.x;
    let qy = this.y;
    let rr: number;
    if (round) rr = this.size * 0.3;
    else {
      const fs = this.facing >= 0 ? 1 : -1;
      const ux = Math.cos(this.angle) * fs;
      const uy = Math.sin(this.angle);
      const hl = this.size * 0.4;
      const t = Math.max(-hl, Math.min(hl, (dx - this.x) * ux + (dy - this.y) * uy));
      qx = this.x + ux * t;
      qy = this.y + uy * t;
      rr = this.size * 0.085 + 4;
    }
    const ex = qx - dx;
    const ey = qy - dy;
    const dist = Math.hypot(ex, ey) || 0.01;
    const overlap = rr + R - dist;
    if (overlap <= 0) return false;
    const nx = ex / dist;
    const ny = ey / dist;
    this.x += nx * overlap;
    this.y += ny * overlap;
    const into = Math.max(0, dvx * nx + dvy * ny);
    const shove = (50 + into * 0.9 + overlap * 6) * force;
    this.vx += nx * shove;
    this.vy += ny * shove;
    this.bumpT = 0.9;
    if (this.state === "rest" || this.state === "vertical") this.setState("swim", 0);
    return true;
  }

  /** world position of the mouth (for eating) */
  mouth(): [number, number] {
    const fs = this.facing >= 0 ? 1 : -1;
    return [this.x + Math.cos(this.angle) * fs * this.size * 0.45, this.y + Math.sin(this.angle) * this.size * 0.45];
  }

  hit(x: number, y: number) {
    return Math.hypot(x - this.x, y - this.y) < this.size * 0.45 + 10;
  }
}
