/**
 * Dive mode. Plugs into the ocean engine as a GameHook:
 * - rolls a random sea, random animals and a random dive type (freedive / scuba)
 * - WASD / arrows to swim, Shift to kick hard, Esc to end the dive
 * - freedivers manage breath (refill at the surface); scuba divers manage tank
 *   pressure, which drains faster with depth (ambient pressure = 1 + depth/10 atm)
 * - swimming near a species "spots" it and adds it to the field log
 */
import type { GameHook, Ocean } from "../engine";
import { makeLook, waterAt } from "../colors";
import { Rng, fnv1a } from "../rng";
import { speciesById } from "../species/catalog";
import { logSighting } from "../fieldlog";
import { Diver, type DiveType } from "./diver";

const SCUBA_LIMIT = 40; // recreational scuba depth limit (m)
/** tank use at the surface, bar/s (scaled by ambient pressure and effort). 20 m swimming ≈ 100 s, 40 m ≈ 60 s */
const AIR_RATE = 0.45;
const AIR_RESERVE = 60; // bar

const KEYS: Record<string, [number, number]> = {
  w: [0, -1], arrowup: [0, -1],
  s: [0, 1], arrowdown: [0, 1],
  a: [-1, 0], arrowleft: [-1, 0],
  d: [1, 0], arrowright: [1, 0],
};

let active: Session | null = null;

export function startGame(ocean: Ocean) {
  if (active && ocean.mode === "game") return;
  active?.exit(); // a stale session (the engine already left dive mode): tear it down first
  active = new Session(ocean, ocean.seed, ocean.condition.id);
}

class Session implements GameHook {
  private ocean: Ocean;
  private prevSeed: number;
  private prevCond: string;
  private diver!: Diver;
  private type!: DiveType;
  private held = new Set<string>();
  private hud!: HTMLElement;
  private els!: Record<string, HTMLElement>;
  private t = 0;
  private maxDepth = 0;
  private breath = 1;
  private air = 200;
  private spotted: string[] = [];
  private newOnes = new Set<string>();
  private spotTimer = 0;
  private breathT = 0;
  private fastAscentT = 0;
  private ascentWarnings = 0;
  private stopT = 0;
  private stopDone = false;
  private ended = false;
  private hudT = 0;
  private surfacings = 0;
  private wasDeep = false;
  private tooDeepT = 0;

  constructor(ocean: Ocean, prevSeed: number, prevCond: string) {
    this.ocean = ocean;
    this.prevSeed = prevSeed;
    this.prevCond = prevCond;
    this.begin();
    addEventListener("keydown", this.onKey, true);
    addEventListener("keyup", this.onKeyUp, true);
    addEventListener("blur", this.onBlur);
    // A page change (trackpad swipe-back, back/forward, ⌘[) swaps <body>, which would
    // delete the HUD while the dive kept running invisibly. End the dive cleanly first.
    document.addEventListener("astro:before-preparation", this.onNavigate);
  }

  private begin() {
    const seed = fnv1a(`${this.prevSeed}:${Date.now()}:${Math.random()}`);
    const rng = new Rng(seed);
    this.type = rng.chance(0.5) ? "freedive" : "scuba";
    this.diver = new Diver(this.type, Math.max(110, Math.min(160, innerWidth / 10)));
    this.t = 0;
    this.maxDepth = 0;
    this.breath = 1;
    this.air = 200;
    this.spotted = [];
    this.newOnes.clear();
    this.fastAscentT = 0;
    this.ascentWarnings = 0;
    this.stopT = 0;
    this.stopDone = false;
    this.ended = false;
    this.surfacings = 0;
    this.wasDeep = false;
    this.tooDeepT = 0;
    document.documentElement.dataset.diving = "true";
    document.body.style.overflow = "hidden";
    this.ocean.enterGame(this, seed);
    const o = this.ocean;
    this.diver.x = 0;
    this.diver.y = 8;
    this.diver.vy = 140; // giant-stride entry
    o.camX = this.diver.x - o.vw / 2;
    o.camY = -o.vh * 0.3;
    o.bubbles.burst(this.diver.x, 10, 40, 1.3);
    this.buildHud();
  }

  // ---------------- GameHook ----------------

  radius() {
    return this.diver.radius;
  }

  focus() {
    const d = this.diver;
    return this.ended ? null : { x: d.x, y: d.y, vx: d.vx, vy: d.vy };
  }

  update(dt: number, o: Ocean) {
    const d = this.diver;
    if (!this.ended) {
      this.t += dt;
      let ix = 0;
      let iy = 0;
      for (const k of this.held) {
        const v = KEYS[k];
        if (v) {
          ix += v[0];
          iy += v[1];
        }
      }
      d.ix = Math.sign(ix);
      d.iy = Math.sign(iy);
      if (this.intro && (d.ix || d.iy)) {
        const el = this.intro;
        this.intro = null;
        el.classList.add("out");
        setTimeout(() => el.remove(), 450);
      }
    } else {
      d.ix = d.iy = 0;
    }
    const metres = o.metresAt(d.y);
    const floor = o.flora.hasBed ? o.flora.bedY(d.x) : Infinity; // open water has no bottom
    d.update(dt, metres, floor);
    const m = o.metresAt(d.y);
    this.maxDepth = Math.max(this.maxDepth, m);
    const moving = d.ix || d.iy ? 1 : 0;

    if (!this.ended) {
      if (this.type === "freedive") {
        if (d.y < 8) {
          this.breath = Math.min(1, this.breath + dt * 0.28);
          if (this.wasDeep) {
            this.surfacings++;
            this.wasDeep = false;
          }
        } else {
          const drain = (1 / 60) * (1 + moving * 0.35) * (1 + m / 90);
          this.breath -= drain * dt;
          if (m > 3) this.wasDeep = true;
          if (this.breath < 0.18 && Math.random() < dt * 1.5) o.bubbles.burst(...d.mouth(), 2, 0.6);
        }
        if (this.breath <= 0) this.end("blackout");
      } else {
        const ata = 1 + m / 10;
        this.air -= AIR_RATE * ata * (1 + moving * 0.5) * dt;
        // breathing cycle: exhale a cloud of bubbles every few seconds
        this.breathT -= dt;
        if (this.breathT <= 0) {
          this.breathT = 3.4;
          if (d.y > 6) o.bubbles.burst(...d.mouth(), 9, 0.9);
        }
        // ascent rate (real limit ~9 m/min; game-scaled)
        const ascent = -d.vy / o.pxPerM;
        if (ascent > 2.4 && m > 4) {
          this.fastAscentT += dt;
          if (this.fastAscentT > 1.2 && this.fastAscentT - dt <= 1.2) this.ascentWarnings++;
        } else this.fastAscentT = Math.max(0, this.fastAscentT - dt * 2);
        // safety stop at 3–6 m after a dive deeper than 12 m
        if (this.maxDepth > 12 && !this.stopDone && m >= 3 && m <= 6) {
          this.stopT += dt;
          if (this.stopT >= 15) {
            this.stopDone = true;
            this.toast("<b>safety stop</b> complete ✓", "nice: now surface slowly");
          }
        }
        if (m > 3) this.wasDeep = true;
        if (m > SCUBA_LIMIT) this.tooDeepT += dt;
        if (this.air <= 0) {
          this.air = 0;
          this.end("air");
        } else if (d.y < 4 && this.wasDeep && this.t > 8) this.end("surfaced");
      }

      // spotting
      this.spotTimer -= dt;
      if (this.spotTimer <= 0) {
        this.spotTimer = 0.25;
        for (const s of o.speciesNear(d.x, d.y, 300)) {
          if (this.spotted.includes(s.id)) continue;
          this.spotted.push(s.id);
          const def = speciesById.get(s.id);
          if (!def) continue;
          const isNew = logSighting(s.id);
          if (isNew) this.newOnes.add(s.id);
          const rare = def.rarity === "rare" || def.rarity === "legendary";
          this.toast(`spotted: <b>${def.name}</b>${rare ? ` <span class="r">★ ${def.rarity}</span>` : ""}${isNew ? " · new!" : ""}`);
        }
      }
    }

    // camera follows with a little look-ahead
    const tx = d.x + d.vx * 0.35 - o.vw / 2;
    const ty = d.y + d.vy * 0.25 - o.vh / 2;
    const k = 1 - Math.exp(-dt * 3.5);
    o.camX += (tx - o.camX) * k;
    o.camY += (ty - o.camY) * k;
    // endless left/right; only the surface (and a seabed, if this sea has one) limit the camera
    o.camY = Math.max(-o.vh * 0.32, o.camY);
    if (o.flora.hasBed) o.camY = Math.min(o.camY, o.flora.maxBed + 60 - o.vh * 0.55);

    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.1;
      this.renderHud(m);
    }
  }

  draw(ctx: CanvasRenderingContext2D, o: Ocean) {
    const d = this.diver;
    const look = makeLook(o.theme, waterAt(o.theme, o.depthAt(d.y)), 2);
    this.diver.draw(ctx, look, o.camX, o.camY);
  }

  // ---------------- input ----------------

  private onKey = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    // ignore key auto-repeat for the one-shot keys: holding Esc must not end the
    // dive and then instantly leave it, holding R/Enter/Space must not chain restarts
    if (e.repeat && (k === "escape" || k === "r" || k === "enter" || k === " ")) {
      e.preventDefault();
      return;
    }
    if (this.ended) {
      if (k === " " || k === "r" || k === "enter") {
        e.preventDefault();
        this.restart();
      } else if (k === "escape") {
        e.preventDefault();
        this.exit();
      }
      return;
    }
    if (k === "escape") {
      e.preventDefault();
      this.end("ended");
      return;
    }
    if (KEYS[k]) {
      e.preventDefault();
      e.stopPropagation();
      this.held.add(k);
    }
  };
  private onKeyUp = (e: KeyboardEvent) => this.held.delete(e.key.toLowerCase());
  private onBlur = () => this.held.clear();
  private onNavigate = () => this.exit();

  // ---------------- HUD ----------------

  private buildHud() {
    this.hud?.remove();
    const cond = this.ocean.condition;
    const free = this.type === "freedive";
    const hud = document.createElement("div");
    hud.className = "dive-hud";
    hud.innerHTML = `
      <div class="hud-vignette" data-k="vig"></div>
      <div class="hud-top" role="status" aria-live="polite">
        <div class="hud-mode">${free ? "freediving" : "scuba diving"} · ${cond.name}</div>
        <div class="hud-depth"><span data-k="depth">0.0</span><small>m</small></div>
        <div class="hud-row"><span data-k="max">max 0.0 m</span><span data-k="time">00:00</span></div>
        <div class="hud-row"><span>${free ? "breath" : "air"}</span><span data-k="gas"></span></div>
        <div class="hud-meter" data-k="meter"><i data-k="bar"></i></div>
        <div class="hud-warn" data-k="warn"></div>
        <div class="hud-row"><span>spotted</span><span data-k="spotted">0 species</span></div>
      </div>
      <div class="hud-toasts" data-k="toasts"></div>
      <div class="hud-keys">WASD / arrows swim · esc end dive</div>`;
    document.body.append(hud);
    this.hud = hud;
    this.els = {};
    for (const el of hud.querySelectorAll<HTMLElement>("[data-k]")) this.els[el.dataset.k!] = el;
    this.intro = this.toast(
      free ? "<b>freedive</b>: one breath at a time" : "<b>scuba</b>: 200 bar in your tank",
      free ? "Surface to breathe again. There's no depth limit, only your breath." : `Stay above ${SCUBA_LIMIT} m, ascend slowly, and do a safety stop at 3–6 m.`,
      true,
    );
  }

  private renderHud(m: number) {
    const e = this.els;
    if (!e) return;
    e.depth.textContent = m.toFixed(1);
    e.max.textContent = `max ${this.maxDepth.toFixed(1)} m`;
    const s = Math.floor(this.t);
    e.time.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    e.spotted.textContent = `${this.spotted.length} species`;
    let frac: number;
    let warn = "";
    if (this.type === "freedive") {
      frac = Math.max(0, this.breath);
      e.gas.textContent = `${Math.round(frac * 100)}%`;
      if (frac < 0.3 && this.diver.y > 8) warn = "breath low: surface now!";
      else if (this.diver.y < 8 && frac < 1) warn = "breathing at the surface…";
    } else {
      frac = this.air / 200;
      e.gas.textContent = `${Math.round(this.air)} bar`;
      if (m > SCUBA_LIMIT) warn = `too deep (>${SCUBA_LIMIT} m): decompression sickness risk!`;
      else if (this.fastAscentT > 1.2) warn = "slow your ascent!";
      else if (this.air < AIR_RESERVE) warn = "reserve: start ascending";
      else if (this.maxDepth > 12 && !this.stopDone && m >= 3 && m <= 6) warn = `safety stop… ${Math.ceil(15 - this.stopT)}s`;
      else if (this.stopDone) warn = "safety stop ✓";
    }
    e.bar.style.transform = `scaleX(${frac})`;
    e.meter.dataset.low = String(frac < 0.25);
    e.warn.textContent = warn;
    e.vig.style.opacity = String(frac < 0.3 && !this.ended ? (0.3 - frac) * 2.6 : 0);
  }

  /** the dive-type intro stays up until the diver starts swimming */
  private intro: HTMLElement | null = null;

  private toast(html: string, small?: string, sticky = false): HTMLElement | null {
    const box = this.els?.toasts;
    if (!box) return null;
    const t = document.createElement("div");
    t.className = "hud-toast";
    t.innerHTML = html + (small ? `<small>${small}</small>` : "");
    box.prepend(t);
    while (box.children.length > 4) {
      const last = [...box.children].reverse().find((c) => c !== this.intro);
      if (!last) break;
      last.remove();
    }
    if (sticky) t.classList.add("sticky");
    else setTimeout(() => t.remove(), 5200);
    return t;
  }

  private end(reason: "blackout" | "air" | "surfaced" | "ended") {
    if (this.ended) return;
    this.ended = true;
    const titles = {
      blackout: ["Blackout!", "You ran out of breath."],
      air: ["Out of air!", "Your tank ran dry."],
      surfaced: ["Dive complete", "Back on the surface safely."],
      ended: ["Dive ended", "Back to the boat."],
    }[reason];
    const names = this.spotted.map((id) => {
      const def = speciesById.get(id);
      return `<li>${def?.name ?? id}${this.newOnes.has(id) ? " ✦" : ""}</li>`;
    });
    const s = Math.floor(this.t);
    const extra =
      this.type === "scuba"
        ? `<div><dt>safety stop</dt><dd>${this.maxDepth > 12 ? (this.stopDone ? "done ✓" : "skipped") : "not needed"}</dd></div>
           <div><dt>fast ascents</dt><dd>${this.ascentWarnings}</dd></div>
           <div><dt>beyond ${SCUBA_LIMIT} m</dt><dd>${this.tooDeepT > 0 ? `${Math.round(this.tooDeepT)}s (DCS risk)` : "never ✓"}</dd></div>`
        : `<div><dt>surface breaths</dt><dd>${this.surfacings}</dd></div>
           <div><dt>breath left</dt><dd>${Math.max(0, Math.round(this.breath * 100))}%</dd></div>`;
    const card = document.createElement("div");
    card.className = "dive-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Dive summary");
    card.innerHTML = `
      <h2>${titles[0]}</h2>
      <p class="sub">${titles[1]}</p>
      <dl>
        <div><dt>dive</dt><dd>${this.type === "freedive" ? "freedive" : "scuba"} · ${this.ocean.condition.name}</dd></div>
        <div><dt>time</dt><dd>${Math.floor(s / 60)}m ${s % 60}s</dd></div>
        <div><dt>max depth</dt><dd>${this.maxDepth.toFixed(1)} m</dd></div>
        <div><dt>species</dt><dd>${this.spotted.length}${this.newOnes.size ? ` (${this.newOnes.size} new)` : ""}</dd></div>
        ${extra}
      </dl>
      ${names.length ? `<ul>${names.join("")}</ul>` : `<p class="sub">Nothing spotted this time. Swim close to animals to log them.</p>`}
      <div class="btns">
        <button class="primary" type="button" data-act="again">dive again <kbd>space</kbd></button>
        <button type="button" data-act="exit">back to site <kbd>esc</kbd></button>
      </div>`;
    card.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
      if (a === "again") this.restart();
      if (a === "exit") this.exit();
    });
    this.hud.append(card);
    card.querySelector<HTMLButtonElement>("button")?.focus();
  }

  private restart() {
    this.hud?.remove();
    this.held.clear();
    this.begin();
  }

  exit() {
    if (active !== this) return;
    active = null;
    this.hud?.remove();
    removeEventListener("keydown", this.onKey, true);
    removeEventListener("keyup", this.onKeyUp, true);
    removeEventListener("blur", this.onBlur);
    document.removeEventListener("astro:before-preparation", this.onNavigate);
    delete document.documentElement.dataset.diving;
    document.body.style.overflow = "";
    this.ocean.exitGame(this.prevSeed, this.prevCond);
  }
}
