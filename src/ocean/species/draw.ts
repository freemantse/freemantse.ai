/**
 * Line-art body renderer.
 *
 * A creature's body is a *spine* of N samples running from the nose (t = 0) to
 * the tail base (t = 1). Swimming is a travelling sine wave along that spine
 * whose amplitude grows toward the tail. The outline is the spine offset along
 * its normals by a per-sample thickness profile. Fins and the tail fin are
 * small polygons attached in the spine's local frame, so they follow the bend.
 *
 * Local space: head points to +x, "up" is -y, units are pixels, origin = body centre.
 */

export interface Look {
  stroke: string;
  fill: string;
  /** dark marking colour (orca patches, fin tips) */
  dark: string;
  /** light marking colour (orca eye patch) */
  light: string;
  /** glow stroke for night (drawn under the main stroke), or null */
  glow: string | null;
  /** bioluminescent accent (lures, photophores), always bright */
  lumen: string;
  width: number;
  night: boolean;
}

export interface Pose {
  /** swim cycle phase in radians */
  phase: number;
  /** seconds since spawn (for idle motion) */
  time: number;
  /** 0..1 normalised speed */
  speed: number;
  /** turning curvature, roughly -1..1 */
  bend: number;
  /** per-individual random 0..1 */
  rand: number;
}

export type Drawer = (ctx: CanvasRenderingContext2D, L: number, pose: Pose, look: Look) => void;

type P = [number, number];

export interface FinSpec {
  at: number;
  side: "top" | "bottom" | "mid";
  pts: P[];
  bulge?: number;
  flap?: number;
  flapRate?: number;
  flapOffset?: number;
  tone?: "body" | "dark" | "light" | "tipDark" | "tipLight";
  behind?: boolean;
}

export interface BodyGeom {
  L: number;
  /** point on the body: t along spine (0 nose .. 1 tail base), v across (-1 bottom surface .. +1 top surface) */
  at(t: number, v: number): P;
  /** local frame at t: position on spine, unit tangent (toward tail), unit normal (up) */
  frame(t: number): { x: number; y: number; dx: number; dy: number; nx: number; ny: number; top: number; bot: number };
}

export type Extra = (ctx: CanvasRenderingContext2D, g: BodyGeom, look: Look, pose: Pose) => void;

export interface ProfileSpec {
  /** half thickness above the spine, fraction of L, sampled nose→tail base */
  top: number[];
  /** half thickness below the spine */
  bottom: number[];
  /** wave amplitude (fraction of L), where along the body it starts, and wavelength factor */
  wave?: { amp: number; from?: number; k?: number };
  tail?: { pts: P[]; flap?: number; bulge?: number; tone?: FinSpec["tone"] };
  fins?: FinSpec[];
  eye?: { at: number; v: number; r: number; glow?: boolean };
  /** how round the nose is (control point push, fraction of L) */
  nose?: number;
  extras?: Extra[];
  /** fill the whole body with the dark tone (orca, etc.) */
  bodyTone?: "body" | "dark";
}

// ---------- tiny geometry helpers ----------

const SAMPLES = 13;

function lerpArr(arr: number[], t: number): number {
  const f = Math.min(Math.max(t, 0), 1) * (arr.length - 1);
  const i = Math.floor(f);
  const j = Math.min(arr.length - 1, i + 1);
  return arr[i] + (arr[j] - arr[i]) * (f - i);
}

export function smoothPath(ctx: CanvasRenderingContext2D, pts: P[], closed: boolean) {
  const n = pts.length;
  if (n < 2) return;
  if (!closed) {
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < n - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    ctx.lineTo(pts[n - 1][0], pts[n - 1][1]);
    return;
  }
  const m0x = (pts[n - 1][0] + pts[0][0]) / 2;
  const m0y = (pts[n - 1][1] + pts[0][1]) / 2;
  ctx.moveTo(m0x, m0y);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  ctx.closePath();
}

/** Polygon whose edges bow outward by `bulge` × edge length. Keeps sharp fin tips. */
export function bulgePath(ctx: CanvasRenderingContext2D, pts: P[], bulge: number) {
  const n = pts.length;
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    if (bulge === 0) {
      ctx.lineTo(b[0], b[1]);
      continue;
    }
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    // outward normal for a clockwise-ish polygon; sign handled by bulge sign
    ctx.quadraticCurveTo(mx + ey * bulge, my - ex * bulge, b[0], b[1]);
  }
  ctx.closePath();
}

export function paint(ctx: CanvasRenderingContext2D, look: Look, fill: string | null, lineScale = 1) {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (look.glow) {
    ctx.strokeStyle = look.glow;
    ctx.lineWidth = look.width * 3.2 * lineScale;
    ctx.stroke();
  }
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * lineScale;
  ctx.stroke();
}

function toneFill(look: Look, tone: FinSpec["tone"] | undefined): string {
  if (tone === "dark") return look.dark;
  if (tone === "light") return look.light;
  return look.fill;
}

// ---------- the profile renderer ----------

export function profile(spec: ProfileSpec): Drawer {
  const waveAmp = spec.wave?.amp ?? 0.05;
  const waveFrom = spec.wave?.from ?? 0.3;
  const waveK = spec.wave?.k ?? 2.4;
  const noseRound = spec.nose ?? 0.02;

  // scratch buffers reused every call (no per-frame allocation)
  const sx = new Float32Array(SAMPLES);
  const sy = new Float32Array(SAMPLES);
  const tx = new Float32Array(SAMPLES);
  const ty = new Float32Array(SAMPLES);
  const topT = new Float32Array(SAMPLES);
  const botT = new Float32Array(SAMPLES);
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / (SAMPLES - 1);
    topT[i] = lerpArr(spec.top, t);
    botT[i] = lerpArr(spec.bottom, t);
  }

  return (ctx, L, pose, look) => {
    const amp = waveAmp * (0.55 + 0.45 * pose.speed);
    for (let i = 0; i < SAMPLES; i++) {
      const t = i / (SAMPLES - 1);
      const env = Math.pow(Math.max(0, (t - waveFrom) / (1 - waveFrom)), 1.4);
      sx[i] = L * (0.5 - t);
      sy[i] = L * (amp * env * Math.sin(pose.phase - t * waveK) + pose.bend * 0.12 * t * t);
    }
    for (let i = 0; i < SAMPLES; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(SAMPLES - 1, i + 1);
      const dx = sx[b] - sx[a];
      const dy = sy[b] - sy[a];
      const d = Math.hypot(dx, dy) || 1;
      tx[i] = dx / d;
      ty[i] = dy / d;
    }

    const frame = (t: number) => {
      const f = Math.min(Math.max(t, 0), 1) * (SAMPLES - 1);
      const i = Math.min(SAMPLES - 2, Math.floor(f));
      const u = f - i;
      const x = sx[i] + (sx[i + 1] - sx[i]) * u;
      const y = sy[i] + (sy[i + 1] - sy[i]) * u;
      let dx = tx[i] + (tx[i + 1] - tx[i]) * u;
      let dy = ty[i] + (ty[i + 1] - ty[i]) * u;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      return {
        x, y, dx, dy,
        nx: -dy, ny: dx, // rotate tangent (head→tail ≈ -x) by +90° → up (-y)
        top: (topT[i] + (topT[i + 1] - topT[i]) * u) * L,
        bot: (botT[i] + (botT[i + 1] - botT[i]) * u) * L,
      };
    };
    const at = (t: number, v: number): P => {
      const f = frame(t);
      const off = v >= 0 ? v * f.top : v * f.bot;
      return [f.x + f.nx * off, f.y + f.ny * off];
    };
    const g: BodyGeom = { L, at, frame };

    const finPoly = (fin: FinSpec): P[] => {
      const f = frame(fin.at);
      const sideV = fin.side === "top" ? 1 : fin.side === "bottom" ? -1 : 0;
      const off = sideV > 0 ? f.top * 0.92 : sideV < 0 ? -f.bot * 0.92 : 0;
      const ox = f.x + f.nx * off;
      const oy = f.y + f.ny * off;
      const outward = sideV >= 0 ? 1 : -1;
      const ang = (fin.flap ?? 0) * Math.sin(pose.phase * (fin.flapRate ?? 1) + (fin.flapOffset ?? 0));
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      return fin.pts.map(([pu, pv]) => {
        const u = pu * ca - pv * outward * sa;
        const v = pu * sa + pv * outward * ca;
        return [ox + (f.dx * u + f.nx * v) * L, oy + (f.dy * u + f.ny * v) * L] as P;
      });
    };

    const drawFin = (fin: FinSpec) => {
      const poly = finPoly(fin);
      ctx.beginPath();
      bulgePath(ctx, poly, fin.bulge ?? 0.12);
      paint(ctx, look, toneFill(look, fin.tone === "tipDark" || fin.tone === "tipLight" ? "body" : fin.tone), 0.9);
      if (fin.tone === "tipDark" || fin.tone === "tipLight") {
        // colour the outer third of the fin
        const tip = poly.reduce((best, p) => (p[0] - poly[0][0]) ** 2 + (p[1] - poly[0][1]) ** 2 > (best[0] - poly[0][0]) ** 2 + (best[1] - poly[0][1]) ** 2 ? p : best, poly[0]);
        const base: P = [(poly[0][0] + poly[poly.length - 1][0]) / 2, (poly[0][1] + poly[poly.length - 1][1]) / 2];
        ctx.save();
        ctx.beginPath();
        bulgePath(ctx, poly, fin.bulge ?? 0.12);
        ctx.clip();
        ctx.beginPath();
        const r = Math.hypot(tip[0] - base[0], tip[1] - base[1]) * 0.4;
        ctx.arc(tip[0], tip[1], r, 0, Math.PI * 2);
        ctx.fillStyle = fin.tone === "tipDark" ? look.dark : look.light;
        ctx.fill();
        ctx.restore();
      }
    };

    const fins = spec.fins ?? [];
    for (const fin of fins) if (fin.behind) drawFin(fin);

    // tail fin, attached at the tail base, continues the body wave
    if (spec.tail) {
      const f = frame(1);
      const ang = (spec.tail.flap ?? 0.25) * Math.sin(pose.phase - waveK * 1.05) * (0.6 + 0.4 * pose.speed);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const poly = spec.tail.pts.map(([pu, pv]) => {
        const u = pu * ca - pv * sa;
        const v = pu * sa + pv * ca;
        return [f.x + (f.dx * u + f.nx * v) * L, f.y + (f.dy * u + f.ny * v) * L] as P;
      });
      ctx.beginPath();
      bulgePath(ctx, poly, spec.tail.bulge ?? 0.1);
      paint(ctx, look, toneFill(look, spec.tail.tone ?? (spec.bodyTone === "dark" ? "dark" : "body")), 0.9);
    }

    // body outline
    const outline: P[] = [];
    for (let i = 0; i < SAMPLES; i++) {
      const off = topT[i] * L;
      outline.push([sx[i] - ty[i] * off, sy[i] + tx[i] * off]);
    }
    for (let i = SAMPLES - 1; i >= 0; i--) {
      const off = -botT[i] * L;
      outline.push([sx[i] - ty[i] * off, sy[i] + tx[i] * off]);
    }
    ctx.beginPath();
    // top edge from nose to tail, then bottom edge back to nose
    const n = outline.length;
    const noseX = sx[0] - tx[0] * noseRound * L;
    const noseY = sy[0] - ty[0] * noseRound * L;
    ctx.moveTo(outline[0][0], outline[0][1]);
    for (let i = 1; i < SAMPLES - 1; i++) {
      ctx.quadraticCurveTo(outline[i][0], outline[i][1], (outline[i][0] + outline[i + 1][0]) / 2, (outline[i][1] + outline[i + 1][1]) / 2);
    }
    ctx.lineTo(outline[SAMPLES - 1][0], outline[SAMPLES - 1][1]);
    ctx.lineTo(outline[SAMPLES][0], outline[SAMPLES][1]);
    for (let i = SAMPLES + 1; i < n - 1; i++) {
      ctx.quadraticCurveTo(outline[i][0], outline[i][1], (outline[i][0] + outline[i + 1][0]) / 2, (outline[i][1] + outline[i + 1][1]) / 2);
    }
    ctx.lineTo(outline[n - 1][0], outline[n - 1][1]);
    ctx.quadraticCurveTo(noseX, noseY, outline[0][0], outline[0][1]);
    ctx.closePath();
    paint(ctx, look, spec.bodyTone === "dark" ? look.dark : look.fill);

    for (const fin of fins) if (!fin.behind) drawFin(fin);

    if (spec.extras) for (const ex of spec.extras) ex(ctx, g, look, pose);

    if (spec.eye) {
      const [ex, ey] = at(spec.eye.at, spec.eye.v);
      ctx.beginPath();
      ctx.arc(ex, ey, Math.max(1.1, spec.eye.r * L), 0, Math.PI * 2);
      ctx.fillStyle = spec.eye.glow ? look.lumen : look.stroke;
      ctx.fill();
    }
  };
}

// ---------- reusable extras ----------

export const gills = (at: number, count: number, spacing: number, from = -0.25, to = 0.45): Extra => (ctx, g, look) => {
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const t = at + i * spacing;
    const a = g.at(t, from);
    const b = g.at(t + 0.008, to);
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  }
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.7;
  ctx.stroke();
};

export const lineAlong = (from: number, to: number, v: number, scale = 0.6): Extra => (ctx, g, look) => {
  const pts: P[] = [];
  for (let i = 0; i <= 8; i++) pts.push(g.at(from + ((to - from) * i) / 8, v));
  ctx.beginPath();
  smoothPath(ctx, pts, false);
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * scale;
  ctx.stroke();
};

export const grooves = (from: number, to: number, count: number): Extra => (ctx, g, look) => {
  ctx.beginPath();
  for (let k = 0; k < count; k++) {
    const v = -0.35 - (k / Math.max(1, count - 1)) * 0.5;
    const pts: P[] = [];
    for (let i = 0; i <= 6; i++) pts.push(g.at(from + ((to - from) * i) / 6, v));
    smoothPath(ctx, pts, false);
  }
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.45;
  ctx.stroke();
};

export const stripes = (from: number, to: number, count: number, v0 = 0.1, v1 = 0.85): Extra => (ctx, g, look) => {
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const t = from + ((to - from) * i) / Math.max(1, count - 1);
    const a = g.at(t, v0);
    const b = g.at(t + 0.02, v1);
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  }
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.55;
  ctx.stroke();
};

/** deterministic dot pattern (whale shark spots, eagle ray spots handled separately) */
export const spots = (from: number, to: number, rows: number, cols: number, r: number): Extra => (ctx, g, look) => {
  ctx.beginPath();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const t = from + ((to - from) * (i + (j % 2) * 0.5)) / cols;
      const v = 0.85 - (j / Math.max(1, rows - 1)) * 1.2;
      const [x, y] = g.at(t, v);
      ctx.moveTo(x + r * g.L, y);
      ctx.arc(x, y, r * g.L, 0, Math.PI * 2);
    }
  }
  ctx.fillStyle = look.stroke;
  ctx.fill();
};

export const mouth = (at: number, len: number, v = -0.3, curve = 0.15): Extra => (ctx, g, look) => {
  const a = g.at(at, v);
  const b = g.at(at + len, v + curve);
  const c = g.at(at + len * 0.5, v - curve * 0.4);
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]);
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.7;
  ctx.stroke();
};

/** a forward-pointing line from the nose (swordfish bill, needle-like snouts) */
export const bill = (len: number): Extra => (ctx, g, look) => {
  const f = g.frame(0);
  ctx.beginPath();
  ctx.moveTo(f.x, f.y);
  ctx.lineTo(f.x - f.dx * len * g.L, f.y - f.dy * len * g.L);
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 1.1;
  ctx.stroke();
  if (look.glow) {
    ctx.strokeStyle = look.glow;
    ctx.lineWidth = look.width * 3;
    ctx.stroke();
  }
};

/** small triangles between the second dorsal and the tail (tuna, mackerel) */
export const finlets = (from: number, to: number, count: number): Extra => (ctx, g, look) => {
  ctx.beginPath();
  for (const side of [1, -1]) {
    for (let i = 0; i < count; i++) {
      const t = from + ((to - from) * i) / Math.max(1, count - 1);
      const f = g.frame(t);
      const off = side > 0 ? f.top : -f.bot;
      const bx = f.x + f.nx * off;
      const by = f.y + f.ny * off;
      const s = g.L * 0.018;
      ctx.moveTo(bx - f.dx * s, by - f.dy * s);
      ctx.lineTo(bx + f.nx * s * 1.4 * side + f.dx * s * 0.6, by + f.ny * s * 1.4 * side + f.dy * s * 0.6);
      ctx.lineTo(bx + f.dx * s, by + f.dy * s);
    }
  }
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.6;
  ctx.stroke();
};

/** hammerhead: a short vertical blade on the front of the head (the cephalofoil, side-on).
 * Its back edge is the blunt head's front edge, so the two don't overlap and only the
 * hammer shows at the front. */
export const hammer: Extra = (ctx, g, look) => {
  const f = g.frame(0);
  const h = g.L * 0.09; // reach above the spine (below it is 0.6 h)
  const w = g.L * 0.055; // how far it sticks out ahead of the head
  // point `fwd` ahead of the head front, `up` above the spine
  const pt = (fwd: number, up: number): [number, number] => [f.x - f.dx * fwd + f.nx * up, f.y - f.dy * fwd + f.ny * up];
  ctx.beginPath();
  ctx.moveTo(...pt(0, f.top));
  ctx.lineTo(...pt(w * 0.35, h));
  ctx.quadraticCurveTo(...pt(w * 1.5, h * 0.2), ...pt(w * 0.3, -h * 0.6));
  ctx.lineTo(...pt(0, -f.bot));
  ctx.closePath();
  paint(ctx, look, look.fill, 0.9);
  // an eye at each end of the hammer
  const r = Math.max(1, g.L * 0.006);
  ctx.beginPath();
  ctx.arc(...pt(w * 0.4, h * 0.8), r, 0, Math.PI * 2);
  const [bx, by] = pt(w * 0.38, -h * 0.45);
  ctx.moveTo(bx + r, by);
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fillStyle = look.stroke;
  ctx.fill();
};

/** dangling barbels / whiskers near the mouth */
export const whiskers = (at: number, count: number, len: number, droop = 0.6): Extra => (ctx, g, look) => {
  const f = g.frame(at);
  const ox = f.x - f.nx * f.bot * 0.2;
  const oy = f.y - f.ny * f.bot * 0.2;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const a = -0.6 + (i / Math.max(1, count - 1)) * 1.2;
    const ex = ox - f.dx * len * g.L * Math.cos(a) - f.nx * len * g.L * (Math.sin(a) * 0.5 - droop * 0.3);
    const ey = oy - f.dy * len * g.L * Math.cos(a) - f.ny * len * g.L * (Math.sin(a) * 0.5 - droop * 0.3);
    ctx.moveTo(ox, oy);
    ctx.lineTo(ex, ey);
  }
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.45;
  ctx.stroke();
};

/** anglerfish lure: a stalk from the forehead ending in a glowing bulb */
export const lure: Extra = (ctx, g, look, pose) => {
  const f = g.frame(0.12);
  const bx = f.x + f.nx * f.top;
  const by = f.y + f.ny * f.top;
  const sway = Math.sin(pose.time * 1.7) * 0.05;
  const tipX = bx - f.dx * g.L * (0.42 + sway) + f.nx * g.L * 0.18;
  const tipY = by - f.dy * g.L * (0.42 + sway) + f.ny * g.L * 0.18;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.quadraticCurveTo(bx + f.nx * g.L * 0.45, by + f.ny * g.L * 0.45, tipX, tipY);
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.7;
  ctx.stroke();
  glowDot(ctx, tipX, tipY, g.L * 0.03, look, 0.8 + 0.2 * Math.sin(pose.time * 3));
};

/** jagged teeth along the jaw */
export const teeth = (from: number, to: number, count: number): Extra => (ctx, g, look) => {
  ctx.beginPath();
  for (let i = 0; i <= count; i++) {
    const t = from + ((to - from) * i) / count;
    const [x, y] = g.at(t, i % 2 ? -0.05 : -0.4);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.6;
  ctx.stroke();
};

/** row of glowing photophores (lanternfish, deep-sea fish) */
export const photophores = (from: number, to: number, count: number, v = -0.55): Extra => (ctx, g, look, pose) => {
  for (let i = 0; i < count; i++) {
    const t = from + ((to - from) * i) / Math.max(1, count - 1);
    const [x, y] = g.at(t, v);
    glowDot(ctx, x, y, g.L * 0.025, look, 0.6 + 0.4 * Math.sin(pose.time * 2 + i));
  }
};

export function glowDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, look: Look, k = 1) {
  const R = Math.max(1.5, r);
  ctx.save();
  ctx.globalCompositeOperation = look.night ? "lighter" : "source-over";
  const grad = ctx.createRadialGradient(x, y, 0, x, y, R * 3.2);
  grad.addColorStop(0, look.lumen);
  grad.addColorStop(0.3, look.lumen);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalAlpha *= k;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, R * 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** filled patch bounded by two v-levels between t0..t1 (orca saddle / eye patch, markings) */
export const patch = (t0: number, t1: number, v0: number, v1: number, tone: "dark" | "light"): Extra => (ctx, g, look) => {
  const pts: P[] = [];
  const steps = 6;
  for (let i = 0; i <= steps; i++) pts.push(g.at(t0 + ((t1 - t0) * i) / steps, v1));
  for (let i = steps; i >= 0; i--) pts.push(g.at(t0 + ((t1 - t0) * i) / steps, v0));
  ctx.beginPath();
  smoothPath(ctx, pts, true);
  ctx.fillStyle = tone === "dark" ? look.dark : look.light;
  ctx.fill();
};
