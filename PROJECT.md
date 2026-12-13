# Project: BallsWar — 150-Ball Countryballs Expansion

## Architecture
BallsWar is a deterministic 2D physics auto-battler (`ArenaSimulation` in `src/sim/physics.js` at `FIXED_DT = 1/60`) with:
- **Simulation (`src/sim/`)**: `BALL_DEFS` roster (`balls.js`), hook-based abilities (`abilities.js`, `abilitiesExtra.js`, `abilitiesMeme.js`, plus new `abilitiesCountry.js`), `BALANCE_TUNING` (`balanceTuning.js`), bot AI (`ai.js`), progression/unlocking (`progression.js`), and Gauntlet (`gauntlet.js`).
- **Rendering (`src/render/`)**: Shared body renderer `drawBallBody` & `renderBallPreview` (`ballArt.js`), extended patterns (`ballArtExtra.js`, `ballArtMeme.js`, plus new `ballArtCountry.js`), and live arena/entity renderer `renderArena` (`arenaRenderer.js`).
- **Networking (`src/net/`)**: PeerJS WebRTC P2P (`p2p.js`) and snapshot serializer/dead-reckoner (`protocol.js`).
- **UI & Video (`src/ui/app.js`, `src/video/`, `index.html`, `recorder.html`, `styles/main.css`)**: Browser entry point, desktop/mobile responsive arena, Ball Dex, Draft, Sandbox, Capsules, Gauntlet, and WebCodecs headless video broadcast (`director.js`, `broadcastRenderer.js`, `scripts/render_video.py`).

## Code Layout
- `src/sim/physics.js` — `ArenaSimulation`, rigid-body & custom-shape collision engine, Sudden Death bounds, custom entity/hazard/projectile updates
- `src/sim/balls.js` — `BALL_DEFS` (131 → 150 entries, adding `#132–#150`)
- `src/sim/abilitiesCountry.js` — *(NEW)* Ability handlers `COUNTRY_ABILITY_HANDLERS` for `#132–#150`
- `src/sim/abilities.js` — Merges `COUNTRY_ABILITY_HANDLERS` into `ABILITY_HANDLERS`
- `src/sim/balanceTuning.js` — Multipliers `{ hpMult, dmgMult, rateMult }` generated/tuned across 150 balls
- `src/sim/progression.js` — Dynamic unlock pools + updated `play_meme_2` bounty text (`#101–#150`)
- `src/net/protocol.js` — P2P snapshot serialization & dead-reckoning including custom shape/angle/vehicle fields
- `src/render/ballArt.js` — `drawBallBody` & `renderBallPreview` extended with non-circular shape dispatch & preview scaling
- `src/render/ballArtCountry.js` — *(NEW)* Bespoke procedural Countryball bodies, custom shapes, hats, vehicles, and props for `#132–#150`
- `src/render/ballArtMeme.js` — Delegates `default` to `drawCountryBallPattern` (`ballArtCountry.js`)
- `src/render/arenaRenderer.js` — Passes angle/shape/facing to `drawBallBody`, adjusts HP/badge offsets, renders bespoke projectile/helper/hazard kinds for `#132–#150`
- `src/video/broadcastRenderer.js` — Passes `isPreview: true` to `drawBallBody` in `drawFighterCard` and `drawVictoryOverlay`
- `src/video/director.js` — Optional highlight callout keywords for new Countryballs
- `index.html` — Importmap entries for new modules, `131 → 150` counts, `?v=20261213a` cache-busters
- `README.md` — `131 → 150` roster documentation
- `tests/sim.test.mjs` — Unit & integration tests (150 roster, custom shape/vehicle collisions, Sudden Death safety, P2P roundtrip, 150-ball 25s duel checks)
- `tests/e2e/` — *(NEW, E2E Track)* Independent requirement-driven E2E suite (Tiers 1–4 + Tier 5 adversarial tests)

## Feature Inventory
Every feature from `ORIGINAL_REQUEST.md` and the Phase 0 Survey is assigned to a milestone:

| # | Feature | Description | Milestone | Source |
|---|---|---|---|---|
| 1 | Custom Shape Rigid-Body Physics (`capsule`, `rect`, `triangle`, `nepal`, `vehicle`) | Angle, angularVel, inertia, exact rotated wall clamping, shape-pair & shape-circle collisions, Sudden Death safety (`<=220px` span), shared `closestPointOnBall` for projectiles/helpers/hazards | M1 | R1, Survey 1 |
| 2 | Vehicle Driving, Drift & Ramming Physics | Heading-aligned acceleration, forward/lateral grip & drift, steering torque, forward-speed ramming | M1 | R1, Survey 1 |
| 3 | P2P Snapshot Sync for Custom Shapes & Vehicles | Serialize & interpolate `shape`, `angle`, `angularVel`, `facing`, shape dims, and new `state` keys in `src/net/protocol.js` | M1 | R1, R3, Survey 1 & 3 |
| 4 | 19 New Countryball Definitions (#132–#150) | Add 19 unique Countryballs (`BALL_DEFS.length === 150`, `archetype: 'Countryball'`, valid rarities, tooltips, stat/shape specs) including `chile` & `germany` | M2 | R1, Survey 1 |
| 5 | Chile Ball (`chile`) — Rotating Capsule Log | `capsule` (`halfLen: 72, capRadius: 21`), high-torque wall/hit spin, tip-whip bonus damage & Andean Tremor spin pulse | M2, M3 | R1 (Mandatory) |
| 6 | Germany Ball (`germany`) — Autobahn Drift Car | `vehicle` (`halfW: 54, halfH: 30`), authentic driving/steering/drifting leaving `tire_skid` tracks + Autobahn Turbo Ram | M2, M3 | R1 (Mandatory) |
| 7 | Kazakhstan Brick (`kazakhstan`) | `rect` (`halfW: 60, halfH: 34`), high mass wall-crush bonus + `uranium_rod` crystal pillars | M2, M3 | R1 |
| 8 | Tringapore (`singapore`) | `triangle` (`triRadius: 56`), corner-pierce damage + projectile face-deflection into `prism_laser` beams | M2, M3 | R1 |
| 9 | Egypt Pyramid (`egypt`) | `triangle` (`triRadius: 58`), sloped deflection + `sand_whirl` vortex & `ra_sunbeam` sweep | M2, M3 | R1 |
| 10 | Nepalrawr (`nepal`) | `nepal` jagged double-pennant polygon (`halfW: 52, halfH: 56`), chomp bite + bleed & lifesteal | M2, M3 | R1 |
| 11 | Switzerland Square (`switzerland`) | `rect` (`halfW: 45, halfH: 45`), Armed Neutrality armor/heal stacks + `alpine_fortress` gold-reserve counter shockwave | M2, M3 | R1 |
| 12 | Mongolia Horse Archer (`mongolia`) | `vehicle` (`halfW: 52, halfH: 32`), galloping steppe mount kiting & Parthian `horse_bow_arrow` shots + `hoof_dust` | M2, M3 | R1 |
| 13 | Poland Ball (`poland`) | `plunger_shot` wall/enemy grapple reel + "Can Into Space!" rocket thrust & `exhaust_plume` | M2, M3 | R1 |
| 14 | UK Ball (`uk`) | Top-hat & monocle + lobbed `teacup_mortar` bursting into `hot_tea` puddles + perpendicular `broadside_salvo` | M2, M3 | R1 |
| 15 | France Ball (`france`) | Beret + En Garde parry-lunge `baguette_thrust` & `croissant_caltrop` traps | M2, M3 | R1 |
| 16 | Japan Ball (`japan`) | Iaijutsu blink dash leaving delayed `katana_cut` line burst & drifting `sakura_petal` veil | M2, M3 | R1 |
| 17 | Brazil Ball (`brazil`) | Spawns & kicks real physics-bouncing `soccer_ball` entity that charges per bounce into GOOOL! blasts | M2, M3 | R1 |
| 18 | Canada Ball (`canada`) | Mountie/coonskin cap + slippery `ice_rink` zones & bank-scaling `hockey_puck` slapshots | M2, M3 | R1 |
| 19 | Italy Ball (`italy`) | Chef toque + curving boomerang `pizza_slice_wheel` & ramping `boiling_marinara` splash zones | M2, M3 | R1 |
| 20 | South Korea Ball (`southkorea`) | APM combo stacks + timed `beat_drop_ring` rhythm waves that amplify hits & scramble steering | M2, M3 | R1 |
| 21 | India Ball (`india`) | Drifting `monsoon_cloud` rain + conductive `lightning_arc` & spinning 24-spoke `chakra_wheel` | M2, M3 | R1 |
| 22 | Mexico Ball (`mexico`) | Sombrero + bouncing `pinata_effigy` dropping `fiesta_candy` (heal/speed for Mexico, chili-burn for foes) + `lucha_leap` | M2, M3 | R1 |
| 23 | Greece Ball (`greece`) | Spartan Corinthian helmet + `spartan_hoplite` shieldmates wall + `zeus_pillar` strikes + Spartan Kick wall-slam | M2, M3 | R1 |
| 24 | Shape-Aware Art, Preview Fit & Anti-Reuse Entity Sprites | Custom shape `drawBallBody`, `renderBallPreview` & `BroadcastCompositor` scaling, `arenaRenderer.js` bespoke sprites (zero `bee`/`shadow_decoy`/orb clones) | M3 | R1, R3, Survey 2 |
| 25 | Roster Counts, Importmap, Cache-Busters & Progression Compatibility | Update `131 → 150` across `index.html`, `progression.js`, `README.md`; importmap & `?v=20261213a`; `.gitignore` excludes `.agents/` | M4 | R3, Survey 3 |
| 26 | High-Variance Balancing (25 Countryballs + 20+ Opponents) | 25-Countryball round-robin & 19-vs-20+ diverse opponent benchmarks: 30%–70% mean WR & per-ball matchup StdDev >= 0.28; preserve Gauntlet/non-countryball balance | M5 | R2, Survey 1 |
| 27 | Unit Tests (`tests/sim.test.mjs`) | 150-ball roster checks, Chile/Germany/custom shape collision & Sudden Death tests, P2P roundtrip, 150-ball 25s duel checks | M5 | Acceptance Criteria |
| 28 | Independent Opaque-Box E2E Test Suite (Tiers 1–4) & `TEST_READY.md` | Requirement-driven E2E tests covering all 19 Countryballs, shapes, variance/balance gates, desktop/mobile UI & video | E2E Track | Dual Track |
| 29 | Final E2E Pass + Tier 5 Adversarial Hardening + Browser Visual Check + Live Deploy | Pass 100% Tiers 1–4, Tier 5 white-box coverage hardening, Chrome `1280×800` & `390×844` visual verification, commit & push `origin main`, HTTP 200 check | M6 | R3, Acceptance Criteria |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|---|---|---|---|
| M1 | Custom Shape & Vehicle Physics + P2P Sync | `src/sim/physics.js`, `src/net/protocol.js` | none | DONE (Gate Iter 2 PASS: physics.js, protocol.js) |
| M2 | 19 Countryballs Sim Definitions & Unique Mechanics | `src/sim/balls.js`, `src/sim/abilitiesCountry.js`, `src/sim/abilities.js`, `src/sim/physics.js` (new entity kinds), `src/video/director.js` | M1 | DONE (Gate PASS: 19 CBs + 32 entity kinds) |
| M3 | Custom Shapes, Countryball Art & Broadcast/Preview Parity | `src/render/ballArt.js`, `src/render/ballArtMeme.js`, `src/render/ballArtCountry.js`, `src/render/arenaRenderer.js`, `src/video/broadcastRenderer.js` | M2 | DONE (Gate Iter 3 PASS: 19 CBs + 8 custom shapes + 32 entity sprites + broadcast parity) |
| M4 | UI Counts, Cache-Busters, Importmap, Progression & Git Hygiene | `index.html`, `README.md`, `.gitignore`, `src/sim/progression.js` | M2, M3 | IN_PROGRESS |
| M5 | High-Variance Balancing & Comprehensive Unit Tests | `src/sim/balanceTuning.js`, `src/sim/abilitiesCountry.js`, `src/sim/balls.js`, `tests/sim.test.mjs` | M2, M3, M4 | PLANNED |
| E2E | Independent Opaque-Box E2E Testing Track (Tiers 1–4) | `tests/e2e/`, `TEST_INFRA.md`, `TEST_READY.md` | none (parallel) | DONE (345 tests approved; TEST_READY.md published) |
| M6 | Final Milestone: E2E Tiers 1–4 + Tier 5 Hardening + Visual & Live Deploy | All files (fix pass) + Chrome `1280×800` & `390×844` + `git push origin main` + HTTP 200 | M5, E2E | PLANNED |

## Interface Contracts

### 1. Ball Definition Shape Metadata (`src/sim/balls.js` → `src/sim/physics.js`, `src/render/ballArt.js`)
Optional properties on `BALL_DEFS` entries (omitted/undefined defaults to `'circle'`):
- `shape`: `'circle' | 'capsule' | 'rect' | 'triangle' | 'nepal' | 'vehicle'`
- `shapeDims`:
  - For `'capsule'` (`chile`): `{ halfLen: 72, capRadius: 21 }` (total length `2*(72+21) = 186 <= 220`)
  - For `'rect'` (`kazakhstan`: `{ halfW: 60, halfH: 34 }`, `switzerland`: `{ halfW: 45, halfH: 45 }`)
  - For `'triangle'` (`singapore`: `{ triRadius: 56 }`, `egypt`: `{ triRadius: 58 }`)
  - For `'nepal'` (`nepal`): `{ halfW: 52, halfH: 56 }` (jagged dual-pennant polygon convex/composite vertices)
  - For `'vehicle'` (`germany`: `{ halfW: 54, halfH: 30, kind: 'car' }`, `mongolia`: `{ halfW: 52, halfH: 32, kind: 'horse' }`)
- `radius` on custom shapes represents the broadphase/UI nominal radius (e.g., `46–54`), while `hpRadius` (optional, e.g., `24` for `chile`, `32` for `vehicle`) scales HP text cleanly inside narrow silhouettes.

### 2. Simulation Ball Runtime Fields (`src/sim/physics.js` ↔ `src/render/arenaRenderer.js` & `src/net/protocol.js`)
Every ball entity in `ArenaSimulation` includes:
- `shape`: string (`'circle'` default)
- `shapeDims`: object or `null`
- `angle`: number (radians, finite, default `0`)
- `angularVel`: number (radians/sec, finite, clamped e.g. `[-14, 14]`)
- `facing`: number (`1` or `-1` for vehicles/directional sprites)
- `hpRadius`: number (optional visual HP scale)
- `visualBottomOffset`: number (optional badge offset)

`ArenaSimulation` exposes helper methods for shape-aware checks:
- `getBallExtent(ball)` → `{ halfX, halfY, maxRadius }`
- `closestPointOnBall(ball, px, py)` → `{ x, y, nx, ny, dist }` (used by projectiles, helpers, hazards)

### 3. P2P Snapshot Contract (`src/net/protocol.js`)
`encodeSnapshot` preserves on each serialized ball:
- `shape`, `shapeDims`, `angle`, `angularVel`, `facing`, `hpRadius`, `visualBottomOffset`
- Expanded `state` keys for new Countryballs (e.g., `drift`, `turbo`, `chomp`, `fuel`, `stance`, `apm`, `beatPhase`, `neutralShield`, `goldStacks`, `monsoon`, `kickCharge`)
`stepMirrorVisuals` advances `ball.angle += (ball.angularVel || 0) * dt` and clamps dead-reckoned positions using shape `halfX`/`halfY` against `sim.bounds`.

### 4. Rendering Contract (`src/render/ballArt.js`, `ballArtCountry.js`, `arenaRenderer.js`, `broadcastRenderer.js`)
- `drawBallBody(ctx, ballOrDef, x, y, radius, opts)` checks `const shape = ballOrDef.shape || opts.shape || 'circle'`.
- When `shape !== 'circle'` OR `id` is in `#132–#150`, `ballArtCountry.js` draws:
  1. Shape-matched team ring, drop shadow, clipped body/flag pattern, glossy highlight, hit-flash, crisp outline, and stun/mastery indicators.
  2. When `opts.isPreview` is true (from `renderBallPreview` or `BroadcastCompositor`), applies fit scaling + iconic preview pose (e.g. diagonal `-0.42 rad` for Chile log, upright car pose for Germany) so total extent fits comfortably inside `±1.35 * radius`.
- `renderArena` passes `{ owner, time, angle: ball.angle, vx: ball.vx, vy: ball.vy, facing: ball.facing, shape: ball.shape, shapeDims: ball.shapeDims, state: ball.state, ... }` to `drawBallBody`.

### 5. New Countryball IDs & Custom Entity Kinds (M2 ↔ M3 Contract)
Exact IDs (`#132–#150`, all `archetype: 'Countryball'`):
1. `chile` (`Legendary`, `capsule`) — shock-pulse `andes_tremor`
2. `germany` (`Legendary`, `vehicle`) — hazard `tire_skid`
3. `kazakhstan` (`Epic`, `rect`) — hazard `uranium_rod`
4. `singapore` (`Epic`, `triangle`) — projectile `prism_laser`
5. `egypt` (`Legendary`, `triangle`) — hazards `sand_whirl`, `ra_sunbeam`
6. `nepal` (`Mythic`, `nepal`) — bite chomp effect & bleed ticks
7. `poland` (`Epic`, `circle`) — projectile `plunger_shot`, hazard `exhaust_plume`
8. `uk` (`Epic`, `circle`) — projectiles `teacup_mortar`, `broadside_salvo`, hazard `hot_tea`
9. `france` (`Rare`, `circle`) — hazard `croissant_caltrop`, lunge `baguette_thrust`
10. `japan` (`Mythic`, `circle`) — hazard `katana_cut`, projectile `sakura_petal`
11. `brazil` (`Epic`, `circle`) — helper/entity `soccer_ball`
12. `canada` (`Rare`, `circle`) — hazard `ice_rink`, projectile `hockey_puck`
13. `italy` (`Rare`, `circle`) — projectile `pizza_slice_wheel`, hazard `boiling_marinara`
14. `switzerland` (`Epic`, `rect`) — ring/effect `alpine_fortress`
15. `mongolia` (`Legendary`, `vehicle`) — projectile `horse_bow_arrow`, hazard `hoof_dust`
16. `southkorea` (`Epic`, `circle`) — hazard/effect `beat_drop_ring`
17. `india` (`Legendary`, `circle`) — hazard `monsoon_cloud`, `lightning_arc`, helper/projectile `chakra_wheel`
18. `mexico` (`Rare`, `circle`) — helper/entity `pinata_effigy`, hazard `fiesta_candy`
19. `greece` (`Exclusive`, `circle`) — helper `spartan_hoplite`, hazard `zeus_pillar`

*(Zero `bee`, zero `shadow_decoy`, zero generic `orb`/`blade` reuse!)*
