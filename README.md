# freemantse.ai

Live at **https://freemantse.ai**

The personal site of Freeman Tse. Every visit drops you into a different **procedurally generated ocean**: a seeded random sea (coral reef, kelp forest, open blue, choppy surface, twilight zone or abyss) filled with line-art marine life. There's a `/` command palette, day/night themes, and a playable **WASD dive mode**: each dive randomly makes you a freediver (manage your breath) or a scuba diver (manage your air, ascent rate and safety stop).

**Stack:** Astro 7 + TypeScript · Canvas 2D (no graphics libraries) · MDX content collections · Cloudflare Workers (static assets + one on-demand route) · Cloudflare Turnstile + Cloudflare Email Sending for the contact form · Vitest · GitHub Actions.

## Commands

| command | does |
|---|---|
| `npm run dev` | local dev server at http://localhost:4321 (runs on workerd) |
| `npm test` | unit tests for the algorithms |
| `npm run build` | type-check + production build into `dist/` |
| `npm run deploy` | build and `wrangler deploy` to Cloudflare |

Handy URL parameters: `?seed=42` (reproduce an exact sea), `?theme=day|night`, `?peek=1` (hide the UI).

## How the ocean works

| Piece | Algorithm / data structure | File |
|---|---|---|
| Reproducible randomness | FNV-1a hash → Mulberry32 PRNG. The next sea's seed steps by 2³²/φ (golden-ratio Weyl sequence). Sub-systems use `fork()`ed generators. | `src/ocean/rng.ts` |
| Picking the sea and its animals | Weighted random choice (cumulative sums) over rarity × habitat affinity × night bonus | `engine.ts`, `species/catalog.ts` |
| Fish schools | Reynolds boids (separation, alignment, cohesion, goal seeking, fleeing threats) | `schools.ts` |
| Neighbour search | Uniform-grid spatial hash rebuilt each frame with a counting sort + prefix sums (typed arrays, no allocation), so flocking costs ~O(n), not O(n²). Reused to light up bioluminescent plankton. | `spatialHash.ts`, `render/particles.ts` |
| Bait balls and barracuda tornadoes | Pseudo-3D orbits: depth z = sin θ drives size, brightness, draw order and body foreshortening. Predators displace fish, and a spring pulls them back into formation. | `schools.ts` (`VortexSchool`) |
| Animal movement | Steering behaviours: wander (simplex noise), seek, flee, orbit, pod-following, plus a small state machine (rest, loop, barrel roll, vertical nap, hunt/coast: predators randomly hunt nearby schools and eat fish, sometimes as a full feeding frenzy) | `creature.ts` |
| Swimming animation | A spine of 13 samples with a travelling sine wave. The outline is the spine offset along its normals by a thickness profile. Fins and tails are polygons in the spine's local frame. Each species is pure data. | `species/draw.ts`, `species/catalog.ts` |
| Kelp and coral placement | Bridson's Poisson-disk sampling (O(n), background grid); depth in the band selects the parallax layer | `poisson.ts`, `render/flora.ts` |
| Coral shapes | Seeded recursive branching, cached once as `Path2D` | `render/flora.ts` |
| Light | Depth-based water colour ramp; god rays; caustics from two layers of ridged simplex noise at low resolution, smoothly upscaled | `colors.ts`, `render/water.ts` |
| Dive physics | Thrust + exponential drag (natural terminal velocity), depth-dependent buoyancy, gas use scaled by ambient pressure (1 + depth/10 atm) | `game/diver.ts`, `game/game.ts` |

Performance: a single `requestAnimationFrame` loop, DPR capped at 2, off-screen culling, cached looks, batched paths (each school is one `fill` + `stroke`), pausing when the tab is hidden, and a still frame under `prefers-reduced-motion`.

## Content

- Overview data: `src/data/profile.ts`
- Thoughts: add `src/content/thoughts/<slug>.mdx` with `title`, `description`, `date`, `tags` (set `draft: true` to hide)
- Projects: add `src/content/projects/<slug>.mdx` (same fields plus a required `log` number, optional `link` / `repo` http(s) URLs, and `tryHere: true` for a "try it yourself" button). Screenshots and clips go in `public/media/<slug>/`.
- Reading: add a book to `src/content/reading.yaml` (format at the top of the file). `/reading` is reachable from the command palette, not the nav.

## Deploying (Cloudflare Workers)

`npm run deploy` builds the site and runs `wrangler deploy`. `wrangler.jsonc` attaches `freemantse.ai` and `www.freemantse.ai` as custom domains; Cloudflare creates their DNS records and certificates.

The contact form uses:
- **Turnstile** for anti-spam. The public site key lives in `src/pages/contact.astro`; the secret is a Worker secret (`npx wrangler secret put TURNSTILE_SECRET`).
- **Cloudflare Email Sending** through the `EMAIL` `send_email` binding. No API key is needed. The binding is locked to one sender (`contact@freemantse.ai`) and one recipient.

For local testing, copy `.dev.vars.example` to `.dev.vars` (it holds Cloudflare's always-pass Turnstile test secret).
