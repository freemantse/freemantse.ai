/**
 * Ocean engine: owns the canvas, the world, every animal, and the frame loop.
 *
 * Ambient mode: the world is exactly the viewport behind the site.
 * Dive mode:    the world is several screens wide and deep, and a camera follows the
 *               diver (the game module plugs in through `GameHook`).
 */
import { CONDITIONS, type Condition, conditionById } from "./conditions";
import { Creature, type Env, type Focus } from "./creature";
import { LAYER_SCALE, type Theme, makeLook, waterAt } from "./colors";
import { createNoise2D, type Noise2D } from "./noise";
import { Rng, fnv1a, nextSeed } from "./rng";
import { BoidSchool, type School, type Threat, VortexSchool } from "./schools";
import { CREATURES, RARITY_WEIGHT, SCHOOLS, type CreatureDef, type SchoolDef, type SpeciesDef, type Zone, speciesById } from "./species/catalog";
import type { Look } from "./species/draw";
import { Flora } from "./render/flora";
import { Bubbles, type Mover, Particles } from "./render/particles";
import { Caustics, type View, drawBackground, drawRays, drawSurface, drawVignette } from "./render/water";

export interface GameHook {
  update(dt: number, engine: Ocean): void;
  /** the diver's body radius (animals that touch it get pushed) */
  radius(): number;
  /** drawn between layer-2 animals and front kelp */
  draw(ctx: CanvasRenderingContext2D, engine: Ocean): void;
  focus(): Focus | null;
}

export interface OceanStatus {
  seed: number;
  condition: Condition;
  mode: "ambient" | "game";
  species: string[];
}

/** radius of the cursor's solid "body" in ambient mode: animals touching it get pushed aside */
const CURSOR_R = 28;
/**
 * How strongly the cursor moves marine life (ambient mode). r = how close (px) before
 * fish react, k = how hard they flee (0 = ignore it). Storms keep the full swirl effect;
 * everything else only gets a faint nudge.
 */
const CURSOR = {
  /** sardine bait balls and barracuda tornadoes */
  storm: { r: 75, k: 0.7 },
  /** ordinary schools of fish */
  school: { r: 70, k: 0.04 },
  /** single animals (sharks, rays, whales…): shove strength (1 = full, 0 = none) and swipe-speed cap in px/s */
  animal: { force: 0.03, maxSpeed: 60 },
};
/**
 * A finger on a touch screen: a softer cursor. Its body grows in over `grow` seconds
 * (so a tap eases fish aside instead of snapping them out) and stays `linger` seconds
 * after the finger lifts, then the finger is gone.
 */
const TOUCH = {
  r: 24,
  grow: 0.25,
  linger: 0.6,
  storm: { r: 70, k: 0.35 },
  school: { r: 60, k: 0.03 },
  animal: { force: 0.015, maxSpeed: 30 },
};

const ZONES: Record<Zone, [number, number]> = {
  surface: [0.02, 0.2],
  upper: [0.06, 0.45],
  mid: [0.18, 0.8],
  lower: [0.45, 0.9],
  bottom: [0.7, 0.98],
  any: [0.06, 0.94],
};

export class Ocean {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  vw = 0;
  vh = 0;
  dpr = 1;
  theme: Theme = "night";
  mode: "ambient" | "game" = "ambient";
  seed = 1;
  rng: Rng = new Rng(1);
  noise: Noise2D = createNoise2D(Math.random);
  condition: Condition = CONDITIONS[0];
  W = 1;
  H = 1;
  camX = 0;
  camY = 0;
  pxPerM = 1;
  private colorScale = 1;
  time = 0;
  creatures: Creature[] = [];
  schools: School[] = [];
  flora = new Flora();
  particles = new Particles();
  bubbles = new Bubbles();
  private caustics: Caustics;
  private respawnT: number[] = [];
  private schoolRespawnT = 0;
  private running = false;
  private raf = 0;
  private last = 0;
  private reduced: MediaQueryList;
  /**
   * cursor: world position (x, y), last screen position (sx, sy), screen velocity in px/s;
   * for a finger, whether it is down and when it touched down / lifted (engine time)
   */
  private pointer = { x: -1e4, y: -1e4, sx: -1e4, sy: -1e4, vx: 0, vy: 0, at: 0, active: false, mouse: false, t: 0, down: false, downT: 0, upT: 0 };
  frenzy: { x: number; y: number; r: number } | null = null;
  private frenzyT = 0;
  private frenzySchool: School | null = null;
  /** countdown to the next chance of a random feeding frenzy */
  private frenzyRoll = 60;
  hook: GameHook | null = null;
  private listeners = new Set<(s: OceanStatus) => void>();
  private lookCache = new Map<string, Look>();
  private env: Env;
  private movers: Mover[] = [];
  private threats: Threat[] = [];
  private unit = 1;
  private paused = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.caustics = new Caustics();
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)");
    this.env = {
      W: 1, H: 1, mode: "ambient", bounded: true,
      zone: (z) => this.zone(z),
      bedY: (x) => this.flora.bedY(x),
      current: 0,
      focus: null,
      frenzy: null,
      noise: (x, y) => this.noise(x, y),
      random: () => this.rng.next(),
    };
  }

  // ---------------- lifecycle ----------------

  start(seed: number, theme: Theme) {
    this.theme = theme;
    this.measure();
    this.reroll(seed);
    addEventListener("resize", this.onResize);
    addEventListener("pointermove", this.onPointer, { passive: true });
    addEventListener("pointerdown", this.onPointerDown, { passive: true });
    addEventListener("pointerup", this.onPointerUp, { passive: true });
    addEventListener("pointercancel", this.onPointerUp, { passive: true });
    document.documentElement.addEventListener("pointerleave", this.onPointerLeave);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.reduced.addEventListener("change", () => this.kick());
    this.kick();
  }

  private kick() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.running = false;
    } else this.kick();
  };

  private resizeTimer = 0;
  private onResize = () => {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => {
      const w = this.vw;
      const h = this.vh;
      this.measure();
      if (this.mode === "ambient" && (Math.abs(w - this.vw) > 40 || Math.abs(h - this.vh) > 120)) this.buildWorld(false);
      this.kick();
    }, 160);
  };

  private onPointer = (e: PointerEvent) => {
    const p = this.pointer;
    const dt = (e.timeStamp - p.at) / 1000;
    if (p.active && dt > 0 && dt < 0.1) {
      // smoothed cursor speed: how hard it shoves the animals it hits
      const k = Math.min(1, dt * 25);
      p.vx += ((e.clientX - p.sx) / dt - p.vx) * k;
      p.vy += ((e.clientY - p.sy) / dt - p.vy) * k;
    } else {
      p.vx = 0;
      p.vy = 0;
    }
    p.sx = e.clientX;
    p.sy = e.clientY;
    p.at = e.timeStamp;
    p.x = e.clientX + this.camX;
    p.y = e.clientY + this.camY;
    p.active = true;
    p.mouse = e.pointerType !== "touch";
    p.t = this.time;
  };

  private onPointerLeave = (e: PointerEvent) => {
    // a lifted finger also "leaves": let it linger instead (see TOUCH)
    if (e.pointerType === "touch") return;
    this.pointer.active = false;
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerType !== "touch" || !this.pointer.down) return;
    this.pointer.down = false;
    this.pointer.upT = this.time;
  };

  private onPointerDown = (e: PointerEvent) => {
    const t = e.target as Element | null;
    if (t?.closest("a, button, input, textarea, select, dialog, label, [data-no-bubbles]")) return;
    if (e.pointerType === "touch") {
      // a tap is where the finger is now: no move event comes before it
      const p = this.pointer;
      p.active = false; // so the jump from the last touch doesn't count as a swipe
      this.onPointer(e);
      p.down = true;
      p.downT = this.time;
    }
    this.bubbles.burst(e.clientX + this.camX, e.clientY + this.camY, 10);
    this.kick();
  };

  private measure() {
    this.vw = innerWidth;
    this.vh = innerHeight;
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.vw * this.dpr);
    this.canvas.height = Math.floor(this.vh * this.dpr);
    this.unit = Math.min(1.12, Math.max(0.5, Math.min(this.vw, 1500) / 1400));
    this.lookCache.clear();
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    this.lookCache.clear();
    // repaint now rather than on the next frame: the theme ripple snapshots the page
    // (and reads the new sea's colours) straight after switching
    try {
      this.draw();
    } catch (err) {
      console.error("[ocean] redraw failed", err);
    }
    this.kick();
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (!p) this.kick();
  }

  onStatus(fn: (s: OceanStatus) => void) {
    this.listeners.add(fn);
    fn(this.status());
    return () => this.listeners.delete(fn);
  }

  status(): OceanStatus {
    const seen = new Set<string>();
    for (const c of this.creatures) seen.add(c.def.id);
    for (const s of this.schools) seen.add(s.def.id);
    return { seed: this.seed, condition: this.condition, mode: this.mode, species: [...seen] };
  }

  private emit() {
    const s = this.status();
    for (const fn of this.listeners) fn(s);
  }

  // ---------------- world ----------------

  /** Roll a new sea from a seed: condition, flora, animals. */
  reroll(seed?: number, conditionId?: string) {
    this.seed = seed ?? nextSeed(this.seed);
    this.rng = new Rng(this.seed);
    const nr = this.rng.fork("noise");
    this.noise = createNoise2D(() => nr.next());
    const forced = conditionId ? conditionById(conditionId) : undefined;
    this.condition = forced ?? this.rng.weighted(CONDITIONS, (c) => c.weight)!;
    this.buildWorld(true);
  }

  private buildWorld(fresh: boolean) {
    const c = this.condition;
    const rng = this.rng.fork(`world:${this.mode}:${this.vw}`);
    if (this.mode === "ambient") {
      this.W = this.vw;
      this.H = c.surface ? this.vh * 0.92 : this.vh;
      this.camX = 0;
      this.camY = c.surface ? -this.vh * 0.08 : 0;
      this.pxPerM = this.H / Math.max(1, c.depth[1] - c.depth[0]);
    } else {
      // dive mode: endless left/right; open water is bottomless
      this.W = Infinity;
      this.pxPerM = Math.min(48, Math.max(28, this.vh / 22));
      this.H = c.diveDepth * this.pxPerM;
      this.colorScale = c.id === "twilight" ? 3.5 : c.id === "abyss" ? 5 : 1;
    }
    this.env.bounded = this.mode === "ambient";
    this.env.W = this.W;
    this.env.H = this.H;
    this.env.mode = this.mode;
    this.env.current = c.current * (this.rng.chance(0.5) ? 1 : -1);
    const bedBase = this.mode === "game" ? this.H : this.H - (c.seabed === "rock" ? 0.11 : 0.085) * Math.min(this.H, 1100);
    this.flora.build(rng.fork("flora"), c, this.W, bedBase, this.unit);
    this.particles.reset(rng.fork("particles"), this.vw, this.vh, c.snow, c.plankton, this.camX, this.camY);
    this.bubbles.list = [];
    this.frenzy = null;
    this.frenzySchool = null;
    this.env.frenzy = null;
    this.frenzyRoll = rng.range(25, 90);
    this.lookCache.clear();
    if (fresh || this.mode === "game") this.populate(rng.fork("life"));
    else {
      // resize: keep the animals, clamp them inside the new world
      for (const cr of this.creatures) cr.x = Math.min(cr.x, this.W);
    }
    this.emit();
  }

  /** depth in metres used for colour at a world y */
  depthAt(y: number) {
    const c = this.condition;
    if (this.mode === "ambient") {
      const f = Math.max(0, y) / this.H;
      return c.depth[0] + f * (c.depth[1] - c.depth[0]);
    }
    return (Math.max(0, y) / this.pxPerM) * this.colorScale;
  }

  /** real depth in metres (dive HUD) */
  metresAt(y: number) {
    return this.mode === "game" ? Math.max(0, y) / this.pxPerM : this.depthAt(y);
  }

  zone(z: Zone): [number, number] {
    const [a, b] = ZONES[z];
    if (z === "bottom" && this.flora.hasBed) return [this.H * 0.55, this.H];
    // bottomless open water in dive mode: deep-going animals can be anywhere below
    if (this.mode === "game" && !this.flora.hasBed && (z === "mid" || z === "lower" || z === "any")) return [a * this.H, Infinity];
    return [a * this.H, b * this.H];
  }

  private creatureBudget() {
    const c = this.condition;
    if (this.mode === "game") return 16;
    const area = this.vw * this.vh;
    return Math.max(3, Math.min(9, Math.round((area / 230000) * c.creatureDensity)));
  }

  private weightFor(def: SpeciesDef) {
    const a = def.habitats[this.condition.id] ?? 0;
    if (a <= 0) return 0;
    if (def.kind === "creature" && def.behaviour === "bottom" && !this.flora.hasBed) return 0;
    const night = this.theme === "night" ? def.night ?? 1 : 1;
    return RARITY_WEIGHT[def.rarity] * a * night;
  }

  private populate(rng: Rng) {
    this.creatures = [];
    this.schools = [];
    this.respawnT = [];
    const budget = this.creatureBudget();
    let used = 0;
    let guard = 0;
    const game = this.mode === "game";
    // dive mode: scatter life around the entry point (x = 0), through the water column
    const around = () => ({ x: rng.range(-this.vw * 2, this.vw * 2), y: rng.range(this.vh * 0.1, Math.max(this.vh, this.H * 0.9)) });
    while (used < budget && guard++ < 80) {
      const def = rng.weighted(CREATURES, (d) => this.weightFor(d));
      if (!def) break;
      used += this.spawnCreature(def, rng, false, undefined, game ? around() : undefined);
    }
    const schoolCount = game ? rng.int(3, 4) : this.vw < 700 ? 1 : rng.int(1, 2);
    for (let i = 0; i < schoolCount; i++) {
      const def = rng.weighted(SCHOOLS, (d) => this.weightFor(d) * (this.schools.some((s) => s.def.id === d.id) ? 0.2 : 1));
      if (def) this.spawnSchool(def, rng, false, game ? around() : undefined);
    }
    // sometimes the sea starts mid-frenzy, when there's a bait ball to feed on
    if (this.mode === "ambient" && this.schools.some((s) => s.def.id === "sardine-storm") && rng.chance(0.18)) this.startFrenzy(rng);
  }

  private pickLayer(def: CreatureDef, rng: Rng) {
    const w = def.length > 8 ? [0.62, 0.33, 0.05] : def.length < 1 ? [0.15, 0.4, 0.45] : [0.33, 0.42, 0.25];
    if (def.behaviour === "bottom") return rng.chance(0.6) ? 2 : 1;
    return rng.weighted([0, 1, 2], (l) => w[l])!;
  }

  sizeFor(def: CreatureDef, layer: number) {
    return this.unit * 88 * Math.pow(def.length, 0.6) * (def.scale ?? 1) * LAYER_SCALE[layer];
  }

  /** Spawns a creature (and its pod). Returns its weight against the budget. */
  spawnCreature(def: CreatureDef, rng: Rng = this.rng, entering = true, near?: { x: number; y: number }, at?: { x: number; y: number }): number {
    const layer = this.pickLayer(def, rng);
    const size = this.sizeFor(def, layer);
    const [z0, z1raw] = this.zone(def.zone);
    const ref = at ?? near;
    const z1 = Number.isFinite(z1raw) ? z1raw : Math.max(z0 + 200, (ref?.y ?? this.H) + this.vh * 0.6);
    let y = rng.range(z0, Math.max(z0 + 1, z1));
    let dir: 1 | -1 = rng.sign();
    let x: number;
    const transient = def.behaviour === "transient";
    if (at) {
      x = at.x;
      y = Math.min(Math.max(at.y, z0), z1);
    } else if (near) {
      // dive mode: appear just off-screen around the camera
      const side = rng.sign();
      x = near.x + side * (this.vw * 0.5 + size * 0.6 + 60);
      y = Math.min(Math.max(near.y + rng.range(-this.vh * 0.6, this.vh * 0.6), z0), z1);
      dir = side > 0 ? -1 : 1;
    } else if (entering && transient) {
      x = dir > 0 ? -size * 0.7 : this.W + size * 0.7;
    } else {
      x = rng.range(this.W * 0.08, this.W * 0.92);
    }
    if (def.behaviour === "bottom" && this.flora.hasBed) y = this.flora.bedY(x) - size * 0.1;

    const lead = new Creature(def, x, y, dir, size, layer, rng.next());
    this.creatures.push(lead);
    if (def.special === "vertical-sleep" && rng.chance(0.3)) lead.setState("vertical", rng.range(25, 50));

    let weight = 1;
    if (def.pod) {
      const extra = rng.int(def.pod[0], def.pod[1]) - 1;
      for (let i = 0; i < extra; i++) {
        const f = new Creature(def, x - dir * size * (0.6 + i * 0.5), y + rng.range(-size * 0.4, size * 0.4), dir, size * rng.range(0.75, 1), layer, rng.next());
        f.leader = lead;
        f.offX = -size * (0.5 + 0.55 * (i + 1)) * (0.8 + rng.next() * 0.4);
        f.offY = rng.range(-size * 0.35, size * 0.35);
        this.creatures.push(f);
        weight += 0.5;
      }
    }
    return weight;
  }

  spawnSchool(def: SchoolDef, rng: Rng = this.rng, entering = true, near?: { x: number; y: number }) {
    const layer = rng.weighted([0, 1, 2], (l) => [0.35, 0.45, 0.2][l])!;
    const scale = this.unit * LAYER_SCALE[layer] * 1.15;
    const [z0, z1raw] = this.zone(def.zone);
    const z1 = Number.isFinite(z1raw) ? z1raw : Math.max(z0 + 400, (near?.y ?? this.H) + this.vh);
    let cy = rng.range(z0 + (z1 - z0) * 0.25, z1 - (z1 - z0) * 0.25);
    if (near && !Number.isFinite(z1raw)) cy = Math.max(z0 + 100, near.y + rng.range(-this.vh * 0.4, this.vh * 0.4));
    const small = this.vw < 700 ? 0.6 : 1;
    const n = Math.round(rng.int(def.count[0], def.count[1]) * small);
    let cx = near ? near.x + rng.sign() * this.vw * 0.7 : rng.range(this.W * 0.3, this.W * 0.7);
    const dir = rng.sign();
    if (def.form === "boids") {
      if (def.transient && entering && Number.isFinite(this.W)) cx = dir > 0 ? -200 : this.W + 200;
      this.schools.push(new BoidSchool(def, n, cx, cy, scale, layer, dir, () => rng.next()));
    } else {
      this.schools.push(new VortexSchool(def, n, cx, cy, scale, layer, () => rng.next()));
    }
  }

  /** A feeding frenzy: 3–5 predators converge on one school (a bait ball if there is one). */
  startFrenzy(rng: Rng = this.rng, target?: School) {
    let ball = target ?? this.schools.find((s) => s.def.id === "sardine-storm") ?? this.schools[0];
    if (!ball) {
      this.spawnSchool(speciesById.get("sardine-storm") as SchoolDef, rng, false, this.mode === "game" ? this.focusPoint() : undefined);
      ball = this.schools[this.schools.length - 1];
    }
    this.frenzySchool = ball;
    const preds = CREATURES.filter((d) => d.predator);
    const n = rng.int(3, 5);
    for (let i = 0; i < n; i++) {
      const def = rng.weighted(preds, (d) => 1 + (d.habitats[this.condition.id] ?? 0) * 2)!;
      const before = this.creatures.length;
      this.spawnCreature(def, rng, true, this.mode === "game" ? this.focusPoint() : undefined);
      for (let k = before; k < this.creatures.length; k++) {
        const c = this.creatures[k];
        c.frenzyHunter = true;
        c.leader = null;
      }
    }
    this.frenzyT = 45;
    this.frenzy = { x: ball.cx, y: ball.cy, r: ball.radius };
    this.emit();
  }

  /** palette command: spawn by species id */
  spawnById(id: string) {
    const def = speciesById.get(id);
    if (!def) return false;
    const near = this.mode === "game" ? this.focusPoint() : undefined;
    if (def.kind === "school") this.spawnSchool(def, this.rng, true, near);
    else this.spawnCreature(def, this.rng, def.behaviour === "transient", near);
    this.emit();
    this.kick();
    return true;
  }

  private focusPoint() {
    const f = this.hook?.focus();
    return f ? { x: f.x, y: f.y } : { x: this.camX + this.vw / 2, y: this.camY + this.vh / 2 };
  }

  // ---------------- dive mode ----------------

  enterGame(hook: GameHook, seed: number) {
    this.hook = hook;
    this.mode = "game";
    this.seed = seed;
    this.rng = new Rng(seed);
    const nr = this.rng.fork("noise");
    this.noise = createNoise2D(() => nr.next());
    this.condition = this.rng.weighted(CONDITIONS, (c) => c.weight)!;
    this.buildWorld(true);
    this.kick();
  }

  exitGame(seed: number, conditionId: string) {
    this.hook = null;
    this.mode = "ambient";
    this.env.focus = null;
    this.measure();
    this.reroll(seed, conditionId);
    this.kick();
  }

  // ---------------- frame ----------------

  private frame = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const still = this.reduced.matches && this.mode === "ambient";
    // one bad frame must never kill the loop: `running` would stay true, so kick()
    // could not restart it and the sea (and any dive) would freeze for good
    try {
      if (!this.paused) {
        if (still) {
          // reduced motion: settle the scene once, then hold a still frame
          if (this.time < 0.5) for (let i = 0; i < 10; i++) this.step(1 / 60);
        } else this.step(dt);
      }
      this.draw();
    } catch (err) {
      console.error("[ocean] frame failed", err);
    }
    if (still || this.paused) {
      this.running = false;
      return;
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  private step(dt: number) {
    this.time += dt;
    const env = this.env;
    env.focus = this.hook?.focus() ?? null;
    if (this.hook) this.hook.update(dt, this);

    // frenzy target follows its school; random frenzies roll every minute or two
    if (this.frenzy) {
      this.frenzyT -= dt;
      const ball = this.frenzySchool;
      if (!ball || ball.gone || this.frenzyT < 0) {
        this.frenzy = null;
        this.frenzySchool = null;
      }
      else {
        this.frenzy.x = ball.cx;
        this.frenzy.y = ball.cy;
        this.frenzy.r = ball.radius;
      }
    }
    else if (this.schools.length && (this.frenzyRoll -= dt) <= 0) {
      this.frenzyRoll = this.rng.range(60, 150);
      if (this.rng.chance(0.55)) {
        const cx = this.camX + this.vw / 2;
        const cy = this.camY + this.vh / 2;
        const near = [...this.schools].sort((a, b) => Math.hypot(a.cx - cx, a.cy - cy) - Math.hypot(b.cx - cx, b.cy - cy))[0];
        this.startFrenzy(this.rng, near);
      }
    }
    env.frenzy = this.frenzy;

    // predators sometimes go hunting on their own when a school is nearby
    for (const c of this.creatures) {
      if (!c.def.predator || c.prey || c.frenzyHunter || c.leader || c.state !== "swim" || c.cooldown > 0) continue;
      if (!this.rng.chance(dt * 0.03)) continue;
      let best: School | null = null;
      let bd = 700 + c.size;
      for (const s of this.schools) {
        const d = Math.hypot(s.cx - c.x, s.cy - c.y);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      if (!best) continue;
      const prey = best;
      c.prey = () => (prey.gone ? null : { x: prey.cx, y: prey.cy, r: prey.radius });
      c.huntLeft = this.rng.range(10, 20);
    }

    // the cursor (ambient mode): fish flee it after it moves, and it is a solid body that
    // every animal, whales included, gets pushed out of. A finger is a softer cursor that
    // only exists while it touches the screen and for a moment after.
    const p = this.pointer;
    if (p.active && !p.mouse && !p.down && this.time - p.upT > TOUCH.linger) p.active = false;
    if (p.active) {
      p.x = p.sx + this.camX;
      p.y = p.sy + this.camY;
      if (this.time - p.t > 0.1) p.vx = p.vy = 0; // the mouse is resting
    }
    const ambient = this.mode === "ambient" && p.active;
    const cursorScares = ambient && this.time - p.t < 2.5;
    const cursorBlocks = ambient;
    const feel = p.mouse ? CURSOR : TOUCH;
    const bodyR = p.mouse ? CURSOR_R : TOUCH.r * Math.min(1, (this.time - p.downT) / TOUCH.grow);

    // threats for fish: big animals, the cursor, the diver
    const th = this.threats;
    th.length = 0;
    for (const c of this.creatures) {
      if (c.size > 50) th.push({ x: c.x, y: c.y, r: c.size * 0.55 + 30, k: c.def.predator ? 1 : 0.5 });
    }
    // the cursor sits in one slot, swapped per school type below (storms react more)
    const cursorAt = cursorScares || cursorBlocks ? th.push({ x: p.x, y: p.y, r: 0, k: 0 }) - 1 : -1;
    const hard = cursorBlocks ? bodyR : 0;
    const stormCursor: Threat = { x: p.x, y: p.y, r: feel.storm.r, k: cursorScares ? feel.storm.k : 0, hard };
    const schoolCursor: Threat = { x: p.x, y: p.y, r: feel.school.r, k: cursorScares ? feel.school.k : 0, hard };
    if (env.focus) th.push({ x: env.focus.x, y: env.focus.y, r: 150, k: 1, hard: this.hook ? this.hook.radius() : 0 });

    for (const c of this.creatures) c.update(dt, env);
    // the diver's body shoves anything it touches, whales included
    if (env.focus && this.hook) {
      const R = this.hook.radius();
      for (const c of this.creatures) c.pushFrom(env.focus.x, env.focus.y, R, env.focus.vx, env.focus.vy);
    }
    // and so does the cursor
    if (cursorBlocks) {
      // barely a nudge: still solid, but a fast swipe doesn't fling anything
      const m = feel.animal.maxSpeed;
      const vx = Math.max(-m, Math.min(m, p.vx));
      const vy = Math.max(-m, Math.min(m, p.vy));
      for (const c of this.creatures) c.pushFrom(p.x, p.y, bodyR, vx, vy, feel.animal.force);
    }
    for (const s of this.schools) {
      if (cursorAt >= 0) th[cursorAt] = s instanceof VortexSchool ? stormCursor : schoolCursor;
      s.update(dt, env, th, this.time);
    }

    // hunting predators actually eat: fish near the mouth disappear in a puff of bubbles
    for (const c of this.creatures) {
      if (c.state !== "hunt" && c.state !== "coast") continue;
      const [mx, my] = c.mouth();
      for (const s of this.schools) {
        if (Math.hypot(s.cx - mx, s.cy - my) > s.radius * 2.2 + c.size) continue;
        if (s.eat(mx, my, c.size * 0.12 + 8, 2)) this.bubbles.burst(mx, my, 3, 0.5);
      }
    }
    if (!env.bounded) this.flora.ensure(this.camX - 300, this.camX + this.vw + 300);

    this.recycle(dt);

    // plankton + bubbles
    const mv = this.movers;
    mv.length = 0;
    const night = this.theme === "night" || this.depthAt(this.camY + this.vh / 2) > 150;
    if (night) {
      for (const c of this.creatures) mv.push({ x: c.x, y: c.y, r: c.size * 0.45 + 12 });
      for (const s of this.schools) s.sample(mv, 6);
      if (this.pointer.active) mv.push({ x: this.pointer.x, y: this.pointer.y, r: 70 });
      if (env.focus) mv.push({ x: env.focus.x, y: env.focus.y, r: 60 });
    }
    this.particles.update(dt, this.time, this.camX, this.camY, env.current, this.noise, mv, 0);
    this.bubbles.update(dt, env.current, 0);
    if (this.condition.turbulence > 0.5 && this.rng.chance(dt * 2)) {
      this.bubbles.burst(this.camX + this.rng.next() * this.vw, this.camY + this.vh + 10, 3, 0.8);
    }
  }

  /** remove animals that swam away and schedule replacements */
  private recycle(dt: number) {
    let removed = 0;
    const margin = (c: Creature) => c.size + 220;
    for (const c of this.creatures) {
      let off: boolean;
      if (this.mode === "game") {
        // endless world: forget animals that are far from the camera, spawn new ones nearby
        off = Math.abs(c.x - (this.camX + this.vw / 2)) > this.vw * 2.6 + c.size || Math.abs(c.y - (this.camY + this.vh / 2)) > this.vh * 2.6 + c.size;
      } else off = c.x < -margin(c) || c.x > this.W + margin(c) || c.y > this.H + margin(c) || c.y < -margin(c);
      if (off) {
        c.gone = true;
        if (!c.leader) removed++;
      }
    }
    if (removed || this.creatures.some((c) => c.gone)) {
      this.creatures = this.creatures.filter((c) => !c.gone);
      for (let i = 0; i < removed; i++) this.respawnT.push(this.mode === "game" ? this.rng.range(0.4, 2.5) : this.rng.range(2, 9));
      this.emit();
    }
    for (let i = this.respawnT.length - 1; i >= 0; i--) {
      this.respawnT[i] -= dt;
      if (this.respawnT[i] <= 0) {
        this.respawnT.splice(i, 1);
        const def = this.rng.weighted(CREATURES, (d) => this.weightFor(d));
        if (def) {
          this.spawnCreature(def, this.rng, true, this.mode === "game" ? this.focusPoint() : undefined);
          this.emit();
        }
      }
    }
    // keep the population topped up (dive mode moves through a big world)
    const leaders = this.creatures.filter((c) => !c.leader).length;
    if (leaders + this.respawnT.length < this.creatureBudget() * 0.8) this.respawnT.push(this.mode === "game" ? this.rng.range(0.3, 1.5) : this.rng.range(1, 5));

    if (this.mode === "game") {
      for (const s of this.schools) {
        if (Math.abs(s.cx - (this.camX + this.vw / 2)) > this.vw * 3 || Math.abs(s.cy - (this.camY + this.vh / 2)) > this.vh * 3) s.gone = true;
      }
    }
    if (this.schools.some((s) => s.gone)) {
      this.schools = this.schools.filter((s) => !s.gone);
      this.schoolRespawnT = this.rng.range(8, 20);
    }
    if (this.mode === "game" && this.schools.length < 3 && this.schoolRespawnT <= 0) this.schoolRespawnT = this.rng.range(0.8, 2);
    if (this.schoolRespawnT > 0) {
      this.schoolRespawnT -= dt;
      if (this.schoolRespawnT <= 0) {
        const def = this.rng.weighted(SCHOOLS, (d) => this.weightFor(d));
        if (def) this.spawnSchool(def, this.rng, true, this.mode === "game" ? this.focusPoint() : undefined);
        this.emit();
      }
    }
  }

  private lookAt(layer: number, worldY: number, alpha = 1): Look {
    const d = this.depthAt(worldY);
    const key = `${layer}:${Math.round(d / 2)}:${alpha}`;
    let l = this.lookCache.get(key);
    if (!l) {
      l = makeLook(this.theme, waterAt(this.theme, d), layer, alpha);
      if (this.lookCache.size > 600) this.lookCache.clear();
      this.lookCache.set(key, l);
    }
    return l;
  }

  view(): View {
    return {
      w: this.vw,
      h: this.vh,
      camX: this.camX,
      camY: this.camY,
      theme: this.theme,
      time: this.time,
      depthAt: (y) => this.depthAt(y),
      light: this.condition.light,
      turbulence: this.condition.turbulence,
      surface: this.mode === "game" || this.condition.surface,
    };
  }

  private draw() {
    const ctx = this.ctx;
    const v = this.view();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawBackground(ctx, v);
    drawRays(ctx, v, this.noise);
    this.caustics.draw(ctx, v, this.noise);

    const { camX, camY, vw, vh } = this;
    const midY = camY + vh / 2;
    const t = this.time;
    const cur = this.env.current;
    const inView = (x: number, y: number, r: number) => x + r > camX && x - r < camX + vw && y + r > camY && y - r < camY + vh;

    for (let layer = 0; layer < 3; layer++) {
      const bedLook = this.lookAt(layer, this.H * 0.95);
      if (layer === 1) this.flora.drawBed(ctx, camX, camY, vw, vh, this.lookAt(1, this.H));
      this.flora.drawCoral(ctx, layer, camX, camY, vw, bedLook);
      this.flora.drawGrass(ctx, layer, camX, camY, vw, t, cur, bedLook);
      for (const s of this.schools) {
        if (s.layer !== layer) continue;
        if (!inView(s.cx, s.cy, s.radius * 3 + 200)) continue;
        s.draw(ctx, this.lookAt(layer, s.cy), this.lookAt(Math.max(0, layer - 1), s.cy, 0.75), camX, camY, t);
      }
      for (const c of this.creatures) {
        if (c.layer !== layer || !inView(c.x, c.y, c.size)) continue;
        c.draw(ctx, this.lookAt(layer, c.y), camX, camY);
      }
      if (layer === 2 && this.hook) this.hook.draw(ctx, this);
      this.flora.drawKelp(ctx, layer, camX, camY, vw, t, cur, this.noise, this.lookAt(layer, midY));
    }

    this.bubbles.draw(ctx, camX, camY, this.theme);
    this.particles.draw(ctx, camX, camY, this.theme, this.depthAt(midY) > 150);
    drawSurface(ctx, v);
    const deep = Math.min(1, Math.max(0, (this.depthAt(midY) - 60) / 400));
    drawVignette(ctx, v, Math.max(this.theme === "night" ? 0.6 : 0, deep));
  }

  // ---------------- queries for the game / UI ----------------

  /** the creature or school under a world point (for spotting) */
  speciesNear(x: number, y: number, r: number): { id: string; dist: number }[] {
    const out: { id: string; dist: number }[] = [];
    for (const c of this.creatures) {
      const d = Math.hypot(c.x - x, c.y - y) - c.size * 0.4;
      if (d < r) out.push({ id: c.def.id, dist: d });
    }
    for (const s of this.schools) {
      const d = Math.hypot(s.cx - x, s.cy - y) - s.radius;
      if (d < r) out.push({ id: s.def.id, dist: d });
    }
    return out;
  }
}

/** Seed for this visit: ?seed= wins, else one random seed kept for the browser session. */
export function visitSeed(): number {
  const q = new URLSearchParams(location.search).get("seed");
  if (q) return /^\d+$/.test(q) ? Number(q) >>> 0 || 1 : fnv1a(q);
  try {
    const s = sessionStorage.getItem("freeman-ocean-seed");
    if (s) return Number(s) >>> 0 || 1;
  } catch {}
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const seed = fnv1a(`${buf[0]}|${Date.now()}`);
  saveSeed(seed);
  return seed;
}

export function saveSeed(seed: number) {
  try {
    sessionStorage.setItem("freeman-ocean-seed", String(seed));
  } catch {}
}
