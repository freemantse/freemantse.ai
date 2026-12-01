/**
 * The player's diver: simple underwater physics + a line-art human rig.
 *
 * Physics per frame:  v += (thrust + buoyancy) · dt ;  v *= e^(−drag·dt)
 * Exponential drag gives a natural top speed (thrust/drag) and a smooth glide.
 * Freedivers float near the surface and sink once deeper (lungs compress).
 *
 * Rig (local space, head → +x, back = −y): a flutter kick driven from the hips.
 * Each leg swings by an angle, the knee bends a little on the up-stroke, and the
 * fin blade flexes behind the motion. Limbs are tapered capsules with outlines,
 * drawn far side → torso → near side.
 */
import type { Look } from "../species/draw";

export type DiveType = "freedive" | "scuba";

type P = [number, number];

export class Diver {
  readonly type: DiveType;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  facing = 1;
  angle = 0;
  phase = 0;
  kick = 0; // 0..1 kick strength (eases in and out)
  /** body length, crown to ankle (px) */
  readonly size: number;
  ix = 0;
  iy = 0;

  constructor(type: DiveType, size: number) {
    this.type = type;
    this.size = size;
  }

  get radius() {
    return this.size * 0.3;
  }

  update(dt: number, metres: number, floorY: number) {
    const free = this.type === "freedive";
    const thrust = free ? 600 : 430;
    const drag = free ? 2.1 : 2.4;
    const moving = this.ix || this.iy ? 1 : 0;
    const m = Math.hypot(this.ix, this.iy) || 1;
    const ax = (this.ix / m) * thrust * moving;
    let ay = (this.iy / m) * thrust * moving;

    if (free) {
      if (metres < 12) ay -= 34 * (1 - metres / 12);
      else if (metres > 15) ay += 26 * Math.min(1, (metres - 15) / 15);
    } else {
      ay += Math.sin(this.phase * 0.13) * 6;
    }
    if (this.y < 6) ay += 40;

    this.vx += ax * dt;
    this.vy += ay * dt;
    const k = Math.exp(-drag * dt);
    this.vx *= k;
    this.vy *= k;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    if (this.y < 0) {
      this.y = 0;
      if (this.vy < 0) this.vy *= -0.2;
    }
    const floor = floorY - this.size * 0.12;
    if (this.y > floor) {
      this.y = floor;
      if (this.vy > 0) this.vy = 0;
    }

    const speed = Math.hypot(this.vx, this.vy);
    if (Math.abs(this.vx) > 12) this.facing += (Math.sign(this.vx) - this.facing) * Math.min(1, dt * 4);
    const target = speed > 25 ? Math.max(-1.35, Math.min(1.35, Math.atan2(this.vy, Math.abs(this.vx)))) : this.angle * 0.97;
    this.angle += (target - this.angle) * Math.min(1, dt * 3.5);
    this.kick += ((moving ? 1 : 0.15) - this.kick) * Math.min(1, dt * 3);
    // freedivers kick slow and long, scuba divers short and quick
    this.phase += dt * (free ? 3.4 : 5.2) * (0.35 + this.kick);
  }

  /** mouth / regulator in world space (for exhaled bubbles) */
  mouth(): P {
    const L = this.size;
    const f = Math.sign(this.facing || 1);
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const lx = L * 0.34;
    const ly = L * 0.05;
    return [this.x + f * (lx * c - ly * s), this.y + (lx * s + ly * c)];
  }

  draw(ctx: CanvasRenderingContext2D, look: Look, camX: number, camY: number) {
    const L = this.size;
    const free = this.type === "freedive";
    ctx.save();
    ctx.translate(this.x - camX, this.y - camY);
    const fv = Math.sign(this.facing || 1) * Math.max(0.15, Math.abs(this.facing));
    ctx.scale(fv, 1);
    ctx.rotate(this.angle);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const lw = Math.max(1.2, look.width * 1.1);
    const ph = this.phase;
    const kick = this.kick;
    const suit = look.dark;
    const P = (x: number, y: number): P => [x * L, y * L];

    /** tapered capsule from a to b (widths in L units), outlined */
    const limb = (a: P, b: P, wa: number, wb: number, fill = suit) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const d = Math.hypot(dx, dy) || 1;
      const nx = -dy / d;
      const ny = dx / d;
      const ra = (wa * L) / 2;
      const rb = (wb * L) / 2;
      const ang = Math.atan2(dy, dx);
      ctx.beginPath();
      ctx.moveTo(a[0] + nx * ra, a[1] + ny * ra);
      ctx.lineTo(b[0] + nx * rb, b[1] + ny * rb);
      ctx.arc(b[0], b[1], rb, ang + Math.PI / 2, ang - Math.PI / 2, true);
      ctx.lineTo(a[0] - nx * ra, a[1] - ny * ra);
      ctx.arc(a[0], a[1], ra, ang - Math.PI / 2, ang + Math.PI / 2, true);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = look.stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    };

    // ---------------- legs ----------------
    const hip: P = P(-0.05, 0.0);
    const thighLen = 0.24 * L;
    const shinLen = 0.23 * L;
    const finLen = (free ? 0.5 : 0.27) * L;
    const legs = [1, -1].map((side) => {
      const s = Math.sin(ph + (side > 0 ? 0 : Math.PI));
      // hip swing (freedivers: long straight-leg kicks; scuba: bent-knee flutter)
      const swing = s * (free ? 0.2 : 0.18) * kick;
      const thighA = Math.PI + (free ? 0.02 : -0.06) + swing;
      const knee: P = [hip[0] + Math.cos(thighA) * thighLen, hip[1] + Math.sin(thighA) * thighLen];
      // the knee bends a little more on the up-stroke; scuba trim keeps fins raised
      const flex = (free ? 0.06 : 0.55) + Math.max(0, Math.sin(ph + (side > 0 ? 0 : Math.PI) + 0.9)) * (free ? 0.18 : 0.3) * kick;
      const shinA = thighA + flex;
      const ankle: P = [knee[0] + Math.cos(shinA) * shinLen, knee[1] + Math.sin(shinA) * shinLen];
      return { side, knee, ankle, shinA, s };
    });

    const drawFin = (l: (typeof legs)[number], near: boolean) => {
      // a tapered blade that continues the shin and flexes behind the kick
      let a = l.shinA + 0.15;
      const bend = Math.sin(ph + (l.side > 0 ? 0 : Math.PI) - 1.3) * (free ? 0.5 : 0.35) * (0.3 + kick);
      const n = 8;
      const seg = finLen / n;
      const top: P[] = [];
      const bot: P[] = [];
      let px = l.ankle[0];
      let py = l.ankle[1];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const w = L * (free ? 0.034 - 0.024 * t : 0.05 - 0.02 * t);
        top.push([px + Math.sin(a) * w, py - Math.cos(a) * w]);
        bot.push([px - Math.sin(a) * w, py + Math.cos(a) * w]);
        a += bend / n;
        px += Math.cos(a) * seg;
        py += Math.sin(a) * seg;
      }
      ctx.beginPath();
      ctx.moveTo(top[0][0], top[0][1]);
      for (const p of top) ctx.lineTo(p[0], p[1]);
      for (let i = bot.length - 1; i >= 0; i--) ctx.lineTo(bot[i][0], bot[i][1]);
      ctx.closePath();
      ctx.fillStyle = near ? look.light : look.fill;
      ctx.fill();
      ctx.strokeStyle = look.stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
      // foot pocket
      limb(l.ankle, [l.ankle[0] + Math.cos(l.shinA + 0.15) * L * 0.07, l.ankle[1] + Math.sin(l.shinA + 0.15) * L * 0.07], 0.05, 0.035);
    };

    const drawLeg = (l: (typeof legs)[number], near: boolean) => {
      drawFin(l, near);
      limb(l.knee, l.ankle, 0.068, 0.042);
      limb(hip, l.knee, 0.095, 0.07);
    };

    // far leg first (slightly darker so the two read apart)
    ctx.globalAlpha *= 0.82;
    drawLeg(legs[0], false);
    ctx.globalAlpha /= 0.82;

    // ---------------- scuba tank (on the back) ----------------
    if (!free) {
      limb(P(0.2, -0.105), P(-0.08, -0.105), 0.12, 0.12, look.light);
      ctx.beginPath();
      ctx.arc(0.255 * L, -0.11 * L, 0.025 * L, 0, Math.PI * 2);
      ctx.fillStyle = look.light;
      ctx.fill();
      ctx.strokeStyle = look.stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    // far arm (scuba: folded under the chest; freedive: overhead, mostly hidden by the head)
    if (free) {
      ctx.globalAlpha *= 0.82;
      limb(P(0.2, -0.035), P(0.36, -0.06), 0.05, 0.042);
      limb(P(0.36, -0.06), P(0.5, -0.05), 0.042, 0.034);
      ctx.globalAlpha /= 0.82;
    }

    // ---------------- torso ----------------
    const spine = [0.25, 0.2, 0.13, 0.05, -0.02, -0.08];
    const back = [0.03, 0.055, 0.06, 0.05, 0.052, 0.045];
    const front = [0.03, 0.065, 0.075, 0.058, 0.05, 0.048];
    const bulk = free ? 1 : 1.12;
    const up: P[] = spine.map((x, i) => P(x, -back[i] * bulk));
    const dn: P[] = spine.map((x, i) => P(x, front[i] * bulk));
    ctx.beginPath();
    ctx.moveTo(up[0][0], up[0][1]);
    for (let i = 1; i < up.length; i++) ctx.quadraticCurveTo(up[i - 1][0], up[i - 1][1], (up[i - 1][0] + up[i][0]) / 2, (up[i - 1][1] + up[i][1]) / 2);
    ctx.lineTo(up[up.length - 1][0], up[up.length - 1][1]);
    ctx.quadraticCurveTo(-0.13 * L, 0, dn[dn.length - 1][0], dn[dn.length - 1][1]);
    for (let i = dn.length - 2; i >= 0; i--) ctx.quadraticCurveTo(dn[i + 1][0], dn[i + 1][1], (dn[i + 1][0] + dn[i][0]) / 2, (dn[i + 1][1] + dn[i][1]) / 2);
    ctx.lineTo(dn[0][0], dn[0][1]);
    ctx.closePath();
    ctx.fillStyle = suit;
    ctx.fill();
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = lw;
    ctx.stroke();

    // weight belt
    ctx.beginPath();
    ctx.moveTo(-0.01 * L, -0.052 * L * bulk);
    ctx.lineTo(-0.015 * L, 0.05 * L * bulk);
    ctx.strokeStyle = look.light;
    ctx.lineWidth = L * 0.02;
    ctx.stroke();
    if (!free) {
      // BCD shoulder strap
      ctx.beginPath();
      ctx.moveTo(0.2 * L, -0.06 * L);
      ctx.lineTo(0.13 * L, 0.075 * L);
      ctx.strokeStyle = look.stroke;
      ctx.lineWidth = lw * 1.3;
      ctx.stroke();
    }

    // near leg in front
    drawLeg(legs[1], true);

    // ---------------- arms + head ----------------
    if (free) {
      // streamline: arms locked straight overhead, hands stacked past the head
      limb(P(0.2, -0.03), P(0.36, -0.055), 0.055, 0.045);
      limb(P(0.36, -0.055), P(0.5, -0.045), 0.045, 0.035);
      limb(P(0.5, -0.045), P(0.56, -0.04), 0.04, 0.03); // hands
    }

    // head (hood) — drawn over the arms so it reads clearly
    const hx = 0.31 * L;
    const hy = 0.012 * L;
    ctx.beginPath();
    ctx.ellipse(hx, hy, L * 0.072, L * 0.062, 0, 0, Math.PI * 2);
    ctx.fillStyle = suit;
    ctx.fill();
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
    // mask (face points forward/down)
    ctx.beginPath();
    if (free) ctx.roundRect(hx + L * 0.03, hy + L * 0.005, L * 0.05, L * 0.036, L * 0.012); // low-volume freediving mask
    else ctx.roundRect(hx + L * 0.025, hy - L * 0.01, L * 0.058, L * 0.05, L * 0.014);
    ctx.fillStyle = look.light;
    ctx.fill();
    ctx.stroke();
    // mask strap
    ctx.beginPath();
    ctx.moveTo(hx + L * 0.03, hy + L * 0.01);
    ctx.lineTo(hx - L * 0.05, hy - L * 0.01);
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = lw;
    ctx.stroke();

    if (!free) {
      // arms folded under the chest
      limb(P(0.2, 0.01), P(0.11, 0.085), 0.05, 0.042);
      limb(P(0.11, 0.085), P(0.24, 0.095), 0.042, 0.034);
      // regulator + hose from the tank valve
      const reg: P = P(0.36, 0.055);
      const valve: P = P(0.27, -0.11);
      ctx.beginPath();
      ctx.moveTo(valve[0], valve[1]);
      ctx.bezierCurveTo(valve[0] + L * 0.12, valve[1] - L * 0.02, reg[0] + L * 0.06, reg[1] - L * 0.07, reg[0], reg[1]);
      ctx.strokeStyle = look.stroke;
      ctx.lineWidth = lw * 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(reg[0], reg[1], L * 0.022, 0, Math.PI * 2);
      ctx.fillStyle = suit;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}
