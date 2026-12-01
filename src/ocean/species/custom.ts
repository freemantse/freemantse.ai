/**
 * Hand-built drawers for body plans the spine profile can't express:
 * rays (seen at a three-quarter angle from above), mola mola, jellyfish,
 * octopus and sea turtle. Same local space: head → +x, up = -y.
 */
import { type Drawer, type Look, bulgePath, glowDot, paint, smoothPath } from "./draw";

type P = [number, number];

// ---------------- rays ----------------

interface RaySpec {
  span: number; // wingspan / L
  bodyLen: number; // fraction of L
  sweep: number; // how far back the wing tips sit
  tail: number; // tail length / L
  cephalic?: boolean; // manta horns
  snout?: boolean; // eagle ray duck-bill head
  round?: boolean; // stingray disc
  spots?: boolean;
  barb?: boolean;
  flapAmp: number;
}

export function ray(spec: RaySpec): Drawer {
  return (ctx, L, pose, look) => {
    const s = Math.sin(pose.phase);
    const c = Math.cos(pose.phase);
    const half = (L * spec.span) / 2;
    const front = L * spec.bodyLen * 0.5;
    const back = -L * spec.bodyLen * 0.5;
    ctx.save();
    ctx.scale(1, 0.58); // tilt the disc so we see it at three-quarters

    const lift = spec.round ? 0 : -s * spec.flapAmp * L; // both tips rise and fall together
    const tipX = -L * spec.sweep + c * L * 0.03;
    const spanK = spec.round ? 1 : 0.86 + 0.14 * Math.cos(pose.phase * 2) * 0.5;

    // tail first (behind the disc)
    const tailLen = L * spec.tail;
    const tailPts: P[] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      tailPts.push([back - u * tailLen, Math.sin(pose.phase * 0.7 - u * 3) * u * L * 0.05 / 0.58]);
    }
    ctx.beginPath();
    smoothPath(ctx, tailPts, false);
    if (spec.barb) {
      const b = tailPts[3];
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] + L * 0.05, b[1] - L * 0.03);
    }
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = look.width;
    ctx.stroke();

    // disc outline (clockwise from the nose)
    const pts: P[] = [];
    if (spec.round) {
      const r = half;
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2;
        const ripple = 1 + 0.05 * Math.sin(a * 3 - pose.phase * 2);
        pts.push([Math.cos(a) * r * 1.05 * ripple, Math.sin(a) * r * ripple]);
      }
      ctx.beginPath();
      smoothPath(ctx, pts, true);
      paint(ctx, look, look.fill);
    } else {
      const nose: P = [front + (spec.snout ? L * 0.08 : 0), 0];
      const wingA: P = [front * 0.2, -half * 0.55 + lift * 0.4];
      const tipL: P = [tipX, -half * spanK + lift];
      const trailL: P = [back * 0.9, -half * 0.22 + lift * 0.3];
      const tailBase: P = [back, 0];
      const trailR: P = [back * 0.9, half * 0.22 + lift * 0.3];
      const tipR: P = [tipX, half * spanK + lift];
      const wingB: P = [front * 0.2, half * 0.55 + lift * 0.4];
      ctx.beginPath();
      ctx.moveTo(nose[0], nose[1]);
      ctx.quadraticCurveTo(wingA[0], wingA[1] * 0.75, tipL[0], tipL[1]);
      ctx.quadraticCurveTo(trailL[0] + L * 0.05, trailL[1], tailBase[0], tailBase[1]);
      ctx.quadraticCurveTo(trailR[0] + L * 0.05, trailR[1], tipR[0], tipR[1]);
      ctx.quadraticCurveTo(wingB[0], wingB[1] * 0.75, nose[0], nose[1]);
      ctx.closePath();
      paint(ctx, look, look.fill);

      if (spec.cephalic) {
        ctx.beginPath();
        for (const side of [-1, 1]) {
          ctx.moveTo(front * 0.8, side * L * 0.06);
          ctx.quadraticCurveTo(front * 1.25, side * L * 0.09, front * 1.3, side * L * 0.035);
        }
        ctx.strokeStyle = look.stroke;
        ctx.lineWidth = look.width;
        ctx.stroke();
      }
      if (spec.snout) {
        ctx.beginPath();
        ctx.ellipse(front + L * 0.05, 0, L * 0.06, L * 0.05, 0, 0, Math.PI * 2);
        paint(ctx, look, look.fill, 0.9);
      }
    }

    // ridge / spine line
    ctx.beginPath();
    ctx.moveTo(front * 0.7, 0);
    ctx.lineTo(back, 0);
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = look.width * 0.5;
    ctx.stroke();

    if (spec.spots) {
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const u = ((i * 37) % 14) / 14;
        const v = ((i * 53) % 14) / 14 - 0.5;
        const x = front * 0.5 - u * L * 0.45;
        const y = v * half * 1.3;
        ctx.moveTo(x + L * 0.012, y);
        ctx.arc(x, y, L * 0.012, 0, Math.PI * 2);
      }
      ctx.fillStyle = look.stroke;
      ctx.fill();
    }
    ctx.restore();
  };
}

// ---------------- mola mola ----------------

export const mola: Drawer = (ctx, L, pose, look) => {
  const h = L * 0.62;
  const w = L * 0.5;
  const flap = Math.sin(pose.phase) * 0.32;

  const fin = (dir: 1 | -1, ang: number) => {
    const bx = -w * 0.35;
    const by = dir * h * 0.75;
    const len = L * 0.62;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const pts: P[] = [
      [0.06, 0],
      [-0.02, 0.62],
      [-0.12, 0.7],
      [-0.2, 0.15],
    ].map(([u, v]) => {
      const x = u * len;
      const y = v * len * dir;
      return [bx + x * ca - y * sa * dir * 0.2, by + y * 0.9 + x * sa] as P;
    });
    ctx.beginPath();
    bulgePath(ctx, pts, 0.08);
    paint(ctx, look, look.fill, 0.9);
  };
  fin(-1, flap);
  fin(1, -flap);

  // body: tall disc with a scalloped "clavus" instead of a tail
  const pts: P[] = [];
  const steps = 26;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    let x = Math.cos(a) * w;
    const y = Math.sin(a) * h;
    if (x < -w * 0.55) x = -w * 0.55 - Math.abs(Math.sin(a * 7 + pose.time)) * L * 0.035;
    if (x > 0) x *= 1.08;
    pts.push([x, y]);
  }
  ctx.beginPath();
  smoothPath(ctx, pts, true);
  paint(ctx, look, look.fill);

  // pectoral fin, eye, mouth, gill
  ctx.beginPath();
  ctx.ellipse(w * 0.15, h * 0.05, L * 0.06, L * 0.035, Math.sin(pose.phase * 2) * 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.62, -h * 0.2, Math.max(1.2, L * 0.022), 0, Math.PI * 2);
  ctx.fillStyle = look.stroke;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(w * 1.02, h * 0.02, L * 0.02, -1, 1);
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const x = -w * 0.1 - i * w * 0.08;
    ctx.moveTo(x, -h * 0.45);
    ctx.quadraticCurveTo(x - w * 0.05, 0, x, h * 0.45);
  }
  ctx.lineWidth = look.width * 0.35;
  ctx.stroke();
};

// ---------------- jellyfish ----------------

export function jelly(opts: { tentacles: number; tentacleLen: number; rings?: boolean; arms?: boolean }): Drawer {
  return (ctx, L, pose, look) => {
    // drawn upright: bell at -y, tentacles trail toward +y (caller rotates to swim direction)
    const pulse = Math.sin(pose.phase);
    const bw = L * 0.5 * (1 + 0.12 * pulse);
    const bh = L * 0.36 * (1 - 0.1 * pulse);
    ctx.save();
    ctx.rotate(Math.PI / 2); // bell (-y) now points along local +x (forward)

    // tentacles
    ctx.beginPath();
    for (let i = 0; i < opts.tentacles; i++) {
      const x0 = -bw * 0.85 + (i / Math.max(1, opts.tentacles - 1)) * bw * 1.7;
      const pts: P[] = [];
      const len = L * opts.tentacleLen * (0.7 + 0.3 * ((i * 7) % 5) / 4);
      for (let k = 0; k <= 8; k++) {
        const u = k / 8;
        pts.push([x0 * (1 - u * 0.3) + Math.sin(pose.phase * 0.8 - u * 4 + i) * u * L * 0.08, u * len]);
      }
      smoothPath(ctx, pts, false);
    }
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = look.width * 0.45;
    ctx.stroke();
    if (look.glow) {
      ctx.strokeStyle = look.glow;
      ctx.lineWidth = look.width * 1.5;
      ctx.stroke();
    }

    if (opts.arms) {
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const x0 = -bw * 0.25 + i * bw * 0.16;
        const pts: P[] = [];
        for (let k = 0; k <= 8; k++) {
          const u = k / 8;
          pts.push([x0 + Math.sin(pose.phase * 0.6 - u * 5 + i * 2) * L * 0.05, u * L * 0.55]);
        }
        smoothPath(ctx, pts, false);
      }
      ctx.lineWidth = look.width * 1.1;
      ctx.strokeStyle = look.stroke;
      ctx.stroke();
    }

    // bell
    ctx.beginPath();
    ctx.moveTo(-bw, 0);
    ctx.bezierCurveTo(-bw, -bh * 1.35, bw, -bh * 1.35, bw, 0);
    for (let i = 0; i <= 8; i++) {
      const x = bw - (i / 8) * bw * 2;
      ctx.lineTo(x, (i % 2 ? 1 : 0.4) * L * 0.02);
    }
    ctx.closePath();
    const fill = look.night ? look.glow ?? look.fill : look.fill;
    paint(ctx, look, fill);
    if (opts.rings) {
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const cx = -bw * 0.45 + i * bw * 0.3;
        ctx.moveTo(cx + L * 0.04, -bh * 0.45);
        ctx.arc(cx, -bh * 0.45, L * 0.04, 0, Math.PI * 2);
      }
      ctx.lineWidth = look.width * 0.6;
      ctx.strokeStyle = look.stroke;
      ctx.stroke();
    }
    ctx.restore();
  };
}

// ---------------- octopus ----------------

export const octopus: Drawer = (ctx, L, pose, look) => {
  // mantle behind and above the head; 8 arms reaching down/back
  const moving = pose.speed;
  const t = pose.time;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const pts: P[] = [];
    const base: P = [L * 0.05 - i * L * 0.025, L * 0.08];
    const dir = 0.2 + (i / 7) * 2.2 - moving * 0.8;
    for (let k = 0; k <= 7; k++) {
      const u = k / 7;
      const curl = Math.sin(t * 1.3 + i * 1.7 + u * 3) * 0.6 * u + u * u * 0.9;
      const a = Math.PI / 2 + (dir - 1.2) * 0.9 + curl * (i % 2 ? 1 : -1) * 0.5;
      const r = u * L * (0.55 + moving * 0.25);
      pts.push([base[0] + Math.cos(a) * r - moving * u * L * 0.4, base[1] + Math.sin(a) * r * (1 - moving * 0.6)]);
    }
    smoothPath(ctx, pts, false);
  }
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 1.4;
  ctx.lineCap = "round";
  ctx.stroke();
  if (look.glow) {
    ctx.strokeStyle = look.glow;
    ctx.lineWidth = look.width * 3.5;
    ctx.stroke();
  }

  // mantle
  const pulse = 1 + 0.06 * Math.sin(pose.phase);
  ctx.beginPath();
  ctx.ellipse(-L * 0.12, -L * 0.12, L * 0.24 * pulse, L * 0.17 * pulse, -0.5 - moving * 0.8, 0, Math.PI * 2);
  paint(ctx, look, look.fill);
  // head + eye
  ctx.beginPath();
  ctx.ellipse(L * 0.08, L * 0.02, L * 0.11, L * 0.09, 0, 0, Math.PI * 2);
  paint(ctx, look, look.fill);
  ctx.beginPath();
  ctx.arc(L * 0.12, -L * 0.01, Math.max(1.2, L * 0.025), 0, Math.PI * 2);
  ctx.fillStyle = look.stroke;
  ctx.fill();
};

// ---------------- sea turtle ----------------

export const turtle: Drawer = (ctx, L, pose, look) => {
  const flap = Math.sin(pose.phase);
  // rear flipper
  ctx.beginPath();
  bulgePath(ctx, [[-L * 0.28, L * 0.06], [-L * 0.42, L * 0.14 + flap * L * 0.03], [-L * 0.3, L * 0.02]], 0.15);
  paint(ctx, look, look.fill, 0.9);
  // front flipper (big, sweeps up and down)
  const a = -0.5 + flap * 0.6;
  const fx = L * 0.12;
  const fy = L * 0.06;
  const pts: P[] = [
    [0, 0],
    [-0.08, 0.04],
    [-0.42, 0.18],
    [-0.12, -0.03],
  ].map(([u, v]) => [fx + (u * Math.cos(a) - v * Math.sin(a)) * L, fy + (u * Math.sin(a) + v * Math.cos(a)) * L] as P);
  ctx.beginPath();
  bulgePath(ctx, pts, 0.1);
  paint(ctx, look, look.fill, 0.9);
  // shell
  ctx.beginPath();
  ctx.moveTo(L * 0.3, L * 0.04);
  ctx.bezierCurveTo(L * 0.25, -L * 0.24, -L * 0.3, -L * 0.24, -L * 0.36, L * 0.04);
  ctx.quadraticCurveTo(0, L * 0.12, L * 0.3, L * 0.04);
  ctx.closePath();
  paint(ctx, look, look.fill);
  // scutes
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const x = L * 0.15 - i * L * 0.17;
    ctx.moveTo(x, -L * 0.15);
    ctx.lineTo(x - L * 0.05, L * 0.05);
  }
  ctx.moveTo(L * 0.22, -L * 0.06);
  ctx.quadraticCurveTo(0, -L * 0.1, -L * 0.3, -L * 0.03);
  ctx.strokeStyle = look.stroke;
  ctx.lineWidth = look.width * 0.5;
  ctx.stroke();
  // head
  ctx.beginPath();
  ctx.ellipse(L * 0.4, -L * 0.01, L * 0.09, L * 0.055, -0.15, 0, Math.PI * 2);
  paint(ctx, look, look.fill);
  ctx.beginPath();
  ctx.arc(L * 0.43, -L * 0.03, Math.max(1, L * 0.012), 0, Math.PI * 2);
  ctx.fillStyle = look.stroke;
  ctx.fill();
};

// --------------- tiny batched school fish ---------------

export interface SchoolFishShape {
  depth: number; // body depth / length
  tail: number; // tail size / length
  fork: number; // 0 = round, 1 = deep fork
  slender?: boolean;
  lumen?: boolean;
}

/**
 * Appends one small fish to the *current* path (no beginPath/stroke) so a whole
 * school is drawn with a single fill + stroke call.
 */
export function addSchoolFish(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ang: number,
  len: number,
  wag: number,
  shape: SchoolFishShape,
  zScale = 1,
) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const flip = c < 0 ? -1 : 1;
  const L = len * zScale;
  const d = L * shape.depth * 0.5;
  const T = (lx: number, ly: number) => {
    ly *= flip;
    return [x + lx * c - ly * s, y + lx * s + ly * c] as const;
  };
  const nose = T(L * 0.5, 0);
  const top = T(L * 0.05, -d);
  const bot = T(L * 0.05, d * 0.9);
  const base = T(-L * 0.32, wag * L * 0.06);
  const tw = L * shape.tail;
  const tTop = T(-L * 0.32 - tw, -tw * 0.9 + wag * L * 0.18);
  const tBot = T(-L * 0.32 - tw, tw * 0.9 + wag * L * 0.18);
  const tMid = T(-L * 0.32 - tw * (1 - shape.fork * 0.6), wag * L * 0.15);
  ctx.moveTo(nose[0], nose[1]);
  ctx.quadraticCurveTo(top[0], top[1], base[0], base[1]);
  ctx.lineTo(tTop[0], tTop[1]);
  ctx.lineTo(tMid[0], tMid[1]);
  ctx.lineTo(tBot[0], tBot[1]);
  ctx.lineTo(base[0], base[1]);
  ctx.quadraticCurveTo(bot[0], bot[1], nose[0], nose[1]);
}

export function lumenFor(look: Look) {
  return look.lumen;
}

export { glowDot };
