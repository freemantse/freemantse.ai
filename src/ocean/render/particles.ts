import { SpatialHash } from "../spatialHash";
import type { Rng } from "../rng";
import type { Noise2D } from "../noise";
import type { Theme } from "../colors";

export interface Mover {
  x: number;
  y: number;
  r: number;
}

/**
 * Marine snow and bioluminescent plankton share one particle pool. Positions are
 * world-anchored but wrapped inside a box around the camera, so a few hundred
 * particles fill any size of world.
 *
 * Plankton glow when something swims through them. Each frame the plankton are
 * bucketed in a SpatialHash and every mover (creatures, cursor, diver) lights up
 * only the particles in nearby cells.
 */
export class Particles {
  private n = 0;
  private x = new Float32Array(0);
  private y = new Float32Array(0);
  private s = new Float32Array(0);
  private glow = new Float32Array(0);
  private kind = new Uint8Array(0); // 0 = snow, 1 = plankton
  private hash = new SpatialHash(60);
  private sprite: HTMLCanvasElement | null = null;
  private boxW = 1;
  private boxH = 1;
  private mover: Mover = { x: 0, y: 0, r: 0 };

  reset(rng: Rng, w: number, h: number, snowPerMp: number, planktonPerMp: number, camX: number, camY: number) {
    const mp = (w * h) / 1e6;
    const snow = Math.round(snowPerMp * mp);
    const plankton = Math.round(planktonPerMp * mp);
    this.n = snow + plankton;
    this.x = new Float32Array(this.n);
    this.y = new Float32Array(this.n);
    this.s = new Float32Array(this.n);
    this.glow = new Float32Array(this.n);
    this.kind = new Uint8Array(this.n);
    this.boxW = w + 40;
    this.boxH = h + 40;
    for (let i = 0; i < this.n; i++) {
      this.x[i] = camX - 20 + rng.next() * this.boxW;
      this.y[i] = camY - 20 + rng.next() * this.boxH;
      this.s[i] = rng.range(0.6, 1.8);
      this.kind[i] = i < snow ? 0 : 1;
    }
  }

  update(dt: number, t: number, camX: number, camY: number, current: number, noise: Noise2D, movers: Mover[], surfaceY: number) {
    const { x, y, s, glow, kind } = this;
    for (let i = 0; i < this.n; i++) {
      const wob = noise(x[i] * 0.004 + i, t * 0.1);
      x[i] += (current * (0.4 + s[i] * 0.3) + wob * 6) * dt;
      y[i] += (kind[i] ? wob * 4 : 5 + s[i] * 4) * dt;
      // wrap into the camera box
      if (x[i] < camX - 20) x[i] += this.boxW;
      else if (x[i] > camX - 20 + this.boxW) x[i] -= this.boxW;
      if (y[i] < camY - 20) y[i] += this.boxH;
      else if (y[i] > camY - 20 + this.boxH) y[i] -= this.boxH;
      if (y[i] < surfaceY) y[i] += this.boxH * 0.5;
      glow[i] *= Math.exp(-dt * 0.9);
    }
    if (!movers.length) return;
    this.hash.build(x, y, this.n);
    for (const m of movers) {
      this.mover = m;
      this.hash.query(m.x, m.y, m.r, this.excite);
    }
  }

  private excite = (i: number) => {
    if (!this.kind[i]) return;
    const m = this.mover;
    const dx = this.x[i] - m.x;
    const dy = this.y[i] - m.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < m.r * m.r) {
      const k = 1 - Math.sqrt(d2) / m.r;
      if (k > this.glow[i]) this.glow[i] = k;
    }
  };

  private getSprite() {
    if (this.sprite) return this.sprite;
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(190,255,245,1)");
    grad.addColorStop(0.25, "rgba(110,240,230,0.6)");
    grad.addColorStop(1, "rgba(60,200,220,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    this.sprite = c;
    return c;
  }

  draw(ctx: CanvasRenderingContext2D, camX: number, camY: number, theme: Theme, deepGlow: boolean) {
    const { x, y, s, glow, kind } = this;
    const glowing = theme === "night" || deepGlow;
    ctx.fillStyle = glowing ? "rgba(170,205,230,0.28)" : "rgba(255,255,255,0.45)";
    for (let i = 0; i < this.n; i++) {
      if (kind[i] && !glowing) continue;
      const sz = s[i] * (kind[i] ? 0.9 : 1.1);
      ctx.fillRect(x[i] - camX, y[i] - camY, sz, sz);
    }
    if (!glowing) return;
    const sprite = this.getSprite();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < this.n; i++) {
      if (!kind[i]) continue;
      const g = glow[i];
      const a = 0.12 + g * 0.88;
      if (a < 0.13 && (i & 3)) continue; // idle plankton: only draw a quarter of them as faint dots
      ctx.globalAlpha = a;
      const r = 3 + s[i] * 2 + g * 7;
      ctx.drawImage(sprite, x[i] - camX - r, y[i] - camY - r, r * 2, r * 2);
    }
    ctx.restore();
  }
}

interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  ph: number;
  life: number;
}

/** Rising bubbles: speed grows with size, they wobble and pop at the surface. */
export class Bubbles {
  list: Bubble[] = [];

  burst(x: number, y: number, n: number, size = 1) {
    for (let i = 0; i < n && this.list.length < 400; i++) {
      const r = (1.2 + Math.random() * 3.2) * size;
      this.list.push({
        x: x + (Math.random() - 0.5) * 10 * size,
        y: y + (Math.random() - 0.5) * 8 * size,
        r,
        vy: -(25 + Math.sqrt(r) * 22) * (0.8 + Math.random() * 0.4),
        ph: Math.random() * 6.28,
        life: 6 + Math.random() * 6,
      });
    }
  }

  update(dt: number, current: number, surfaceY: number) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const b = L[i];
      b.ph += dt * 5;
      b.x += (Math.sin(b.ph) * 14 + current * 0.5) * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.y < surfaceY) {
        L[i] = L[L.length - 1];
        L.pop();
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D, camX: number, camY: number, theme: Theme) {
    if (!this.list.length) return;
    ctx.beginPath();
    for (const b of this.list) {
      const x = b.x - camX;
      const y = b.y - camY;
      ctx.moveTo(x + b.r, y);
      ctx.arc(x, y, b.r, 0, Math.PI * 2);
    }
    ctx.strokeStyle = theme === "day" ? "rgba(255,255,255,0.8)" : "rgba(180,235,255,0.55)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    for (const b of this.list) {
      if (b.r < 2) continue;
      const x = b.x - camX;
      const y = b.y - camY;
      ctx.moveTo(x - b.r * 0.15, y - b.r * 0.55);
      ctx.arc(x - b.r * 0.35, y - b.r * 0.35, b.r * 0.3, -2.4, -1.2);
    }
    ctx.stroke();
  }
}
