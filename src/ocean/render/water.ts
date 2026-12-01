import type { Noise2D } from "../noise";
import { SKY, type Theme, rgb, waterAt } from "../colors";

export interface View {
  w: number;
  h: number;
  camX: number;
  camY: number;
  theme: Theme;
  time: number;
  /** colour-depth in metres at a world y */
  depthAt: (worldY: number) => number;
  /** sunlight strength 0..1 for this sea */
  light: number;
  turbulence: number;
  /** world y = 0 is the real sea surface (dive mode, or a 'choppy surface' sea) */
  surface: boolean;
}

/** Vertical water gradient (and sky above the surface if it's on screen). */
export function drawBackground(ctx: CanvasRenderingContext2D, v: View) {
  const surfY = -v.camY; // screen y of world y = 0 (the surface)
  const top = v.surface ? Math.max(0, surfY) : 0;
  if (top > 0) {
    const [s0, s1] = SKY[v.theme];
    const g = ctx.createLinearGradient(0, 0, 0, top);
    g.addColorStop(0, rgb(s0));
    g.addColorStop(1, rgb(s1));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, v.w, top + 1);
    if (v.theme === "night") drawMoon(ctx, v, top);
  }
  const g = ctx.createLinearGradient(0, top, 0, v.h);
  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const sy = top + ((v.h - top) * i) / steps;
    g.addColorStop(i / steps, rgb(waterAt(v.theme, v.depthAt(sy + v.camY))));
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, top, v.w, v.h - top);
}

function drawMoon(ctx: CanvasRenderingContext2D, v: View, top: number) {
  const x = v.w * 0.78 - v.camX * 0.02;
  const y = Math.min(top * 0.45, 70);
  if (y < 12) return;
  ctx.save();
  ctx.fillStyle = "rgba(230,240,255,0.85)";
  ctx.beginPath();
  ctx.arc(x, y, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(230,240,255,0.08)";
  ctx.beginPath();
  ctx.arc(x, y, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The wavy surface line seen from below, with a bright underside. */
export function drawSurface(ctx: CanvasRenderingContext2D, v: View) {
  if (!v.surface) return;
  const sy = -v.camY;
  if (sy < -40 || sy > v.h + 40) return;
  const amp = 3 + v.turbulence * 11;
  ctx.save();
  ctx.beginPath();
  const step = 16;
  for (let x = -step; x <= v.w + step; x += step) {
    const wx = x + v.camX;
    const y =
      sy +
      Math.sin(wx * 0.012 + v.time * 1.3) * amp +
      Math.sin(wx * 0.031 - v.time * 2.1) * amp * 0.45 +
      Math.sin(wx * 0.0047 + v.time * 0.6) * amp * 0.8;
    if (x === -step) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = v.theme === "day" ? "rgba(255,255,255,0.75)" : "rgba(170,215,255,0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.lineTo(v.w + step, sy + 26);
  ctx.lineTo(-step, sy + 26);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, sy - amp, 0, sy + 26);
  g.addColorStop(0, v.theme === "day" ? "rgba(255,255,255,0.35)" : "rgba(140,190,255,0.12)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
}

/** Slanted shafts of sun (or moon) light that drift and flicker. */
export function drawRays(ctx: CanvasRenderingContext2D, v: View, noise: Noise2D) {
  const d = v.depthAt(v.camY + Math.max(0, -v.camY));
  const strength = v.light * Math.exp(-d / 40) * (v.theme === "day" ? 1 : 0.35);
  if (strength < 0.02) return;
  const top = Math.max(0, -v.camY);
  const len = v.h * 0.95;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const count = 7;
  for (let i = 0; i < count; i++) {
    const n = noise(i * 3.1, v.time * 0.08);
    const a = Math.max(0, 0.5 + 0.5 * noise(i * 7.7 + 50, v.time * 0.15));
    const x = ((i + 0.5) / count) * v.w * 1.3 - v.w * 0.15 + n * 60 - (v.camX * 0.15) % (v.w * 1.3 / count);
    const w = 30 + ((i * 53) % 70) + n * 20;
    const slant = 0.32;
    const g = ctx.createLinearGradient(0, top, 0, top + len);
    const col = v.theme === "day" ? "255,255,240" : "180,210,255";
    g.addColorStop(0, `rgba(${col},${0.09 * strength * a})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + w, top);
    ctx.lineTo(x + w * 2.2 + len * slant, top + len);
    ctx.lineTo(x + len * slant, top + len);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Caustics: the dancing net of light under waves. Computed at low resolution from
 * two layers of simplex noise, keeping only values near zero (ridges = bright lines),
 * then scaled up with smoothing. Refreshed every few frames.
 */
export class Caustics {
  private cv: HTMLCanvasElement | OffscreenCanvas;
  private cx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  private img: ImageData;
  private frame = 0;
  readonly W = 192;
  readonly H = 96;

  constructor() {
    this.cv = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(this.W, this.H) : Object.assign(document.createElement("canvas"), { width: this.W, height: this.H });
    this.cx = this.cv.getContext("2d") as CanvasRenderingContext2D;
    this.img = this.cx.createImageData(this.W, this.H);
  }

  private refresh(noise: Noise2D, t: number, offX: number, theme: Theme) {
    const d = this.img.data;
    const [r, g, b] = theme === "day" ? [255, 255, 235] : [170, 210, 255];
    for (let y = 0; y < this.H; y++) {
      // fade toward the bottom of the band is baked into the alpha
      const fade = Math.pow(1 - y / this.H, 1.7) * 150;
      for (let x = 0; x < this.W; x++) {
        const wx = x + offX;
        const n1 = noise(wx * 0.055 + t * 0.25, y * 0.11 - t * 0.18);
        const n2 = noise(wx * 0.047 - t * 0.2 + 31, y * 0.09 + t * 0.22 + 17);
        const c = Math.pow(1 - Math.abs(n1), 6) * 0.8 + Math.pow(1 - Math.abs(n2), 6) * 0.8;
        const i = (y * this.W + x) * 4;
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
        d[i + 3] = Math.min(255, c * c * fade);
      }
    }
    this.cx.putImageData(this.img, 0, 0);
  }

  draw(ctx: CanvasRenderingContext2D, v: View, noise: Noise2D) {
    const top = Math.max(0, -v.camY);
    const d = v.depthAt(v.camY + top);
    const strength = v.light * Math.exp(-d / 14) * (v.theme === "day" ? 1 : 0.25);
    if (strength < 0.03) return;
    if (this.frame++ % 3 === 0) this.refresh(noise, v.time, v.camX * (this.W / v.w), v.theme);
    const bandH = Math.min(v.h - top, v.h * 0.55);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = Math.min(1, strength * 0.6);
    ctx.drawImage(this.cv as CanvasImageSource, 0, top, v.w, bandH);
    ctx.restore();
  }
}

/** Dark vignette in deep / night water, to sell the depth. */
export function drawVignette(ctx: CanvasRenderingContext2D, v: View, k: number) {
  if (k <= 0) return;
  const g = ctx.createRadialGradient(v.w / 2, v.h / 2, Math.min(v.w, v.h) * 0.3, v.w / 2, v.h / 2, Math.max(v.w, v.h) * 0.75);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,4,12,${0.55 * k})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, v.w, v.h);
}
