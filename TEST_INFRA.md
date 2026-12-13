# E2E Test Infrastructure — BallsWar 150-Ball Countryballs Expansion

## 1. Opaque-Box Testing Methodology
This end-to-end test suite (`tests/e2e/`) verifies the BallsWar 150-Ball Countryballs Expansion strictly as an **opaque-box system** against the authoritative requirements in `.agents/teamwork/ORIGINAL_REQUEST.md` and published contracts in `PROJECT.md § Interface Contracts`.

- **Authoritative Sources of Truth**:
  - `ORIGINAL_REQUEST.md` (R1–R3 & Acceptance Criteria: 150 total balls, 19 new unique Countryballs `#132–#150`, mandatory Chile rotating capsule log & Germany vehicle car, >=3 additional non-circular physical shapes, anti-clone mechanic/visual rule, 25-Countryball & 20+-opponent high-variance balance gates, UI/mobile/video/P2P/progression compatibility).
  - `PROJECT.md § Feature Inventory` & `§ Interface Contracts` (exact ball IDs, rarities, custom `shape`/`shapeDims`, `ArenaSimulation` shape helpers `getBallExtent`/`closestPointOnBall`, P2P `encodeSnapshot`/`applySnapshot`/`stepMirrorVisuals` contract, rendering preview/arena contracts, and custom entity kinds).
- **No Implementation Coupling**: Tests exercise public module exports (`BALL_DEFS`, `BALL_MAP`, `ABILITY_HANDLERS`, `ArenaSimulation`, `BALANCE_TUNING`, `progression.js`, `protocol.js`, `director.js`, and the live DOM/Canvas via headless Chrome) without relying on private helper internals or test-only backdoors.
- **No Facade Assertions**: Because `getBallDef(id)` falls back to `BALL_DEFS[0]` (`verity`) when an ID is missing, every simulation test explicitly asserts `BALL_MAP[id]`, `ABILITY_HANDLERS[id]`, and `ball.ballId === id` before evaluating gameplay behavior.

## 2. Runtime & Tooling Environment
- **Simulation / Protocol / Logic Runtime**: `gjs 1.80.2` (GNOME JavaScript / SpiderMonkey ESM via `gjs -m`). *Note: `node` is not installed in this environment.*
- **Browser / Visual Runtime**: `python3 3.12.3` + `google-chrome --headless=new` serving the workspace over local HTTP and capturing console/page errors, layout geometry, and Canvas screenshots at desktop (`1280×800`) and mobile (`390×844`).
- **Existing Regression Baseline**: `gjs -m tests/sim.test.mjs` (34 unit/integration tests; owned by implementation track).

## 3. Directory Layout (`tests/e2e/`)
```
tests/e2e/
├── run_e2e.mjs              # GJS ESM CLI orchestrator (--tier 1|2|3|4|all)
├── tier1_features.mjs       # Tier 1: Feature & Contract Verification (>= 100 cases)
├── tier2_boundaries.mjs     # Tier 2: Boundaries, Physics Stress & Roundtrips (>= 100 cases)
├── tier3_combinations.mjs   # Tier 3: Feature Combinations, Balance & Anti-Clone Audit
├── tier4_scenarios.mjs      # Tier 4: Multi-Round Modes, Gauntlet & Video Director Scenarios
└── browser_e2e.py           # Headless Chrome UI, Ball Dex, Arena & Mobile Viewport E2E
```

### Runner Interface Contract (`tests/e2e/run_e2e.mjs`)
- Command: `gjs -m tests/e2e/run_e2e.mjs [--tier 1|2|3|4|all] [--verbose]`
- Each tier module (`tier1_features.mjs`..`tier4_scenarios.mjs`) exports `runTier()` returning:
  ```js
  {
    tier: number,
    name: string,
    results: Array<{
      id: string,
      name: string,
      passed: boolean,
      error?: string,
      metrics?: object
    }>
  }
  ```
- Dynamic `await import(...)` loads only the selected tier(s), prints per-tier summaries and failure diagnostics, and exits `0` iff all executed tests pass (exit `1` otherwise).

## 4. Feature Inventory Mapping (N = 29 Features)
| # | Feature / Scope | Primary Tier(s) | Test ID Prefix(es) |
|---|---|---|---|
| 1 | Custom Shape Rigid-Body Physics (`capsule`, `rect`, `triangle`, `nepal`, `vehicle`) | T1, T2 | `T1-SHAPE-*`, `T2-SD*`, `T2-PHYS-*` |
| 2 | Vehicle Driving, Drift & Ramming Physics (`germany`, `mongolia`) | T1, T2, T3 | `T1-SHAPE-02/08/12`, `T1-CB-GERMANY-*`, `T1-CB-MONGOLIA-*`, `T2-PHYS-*` |
| 3 | P2P Snapshot Sync & `stepMirrorVisuals` for Custom Shapes | T1, T2, T4 | `T1-ROSTER-10`, `T2-P2P-*`, `T4-ONLINE-*` |
| 4 | 19 New Countryball Definitions (`BALL_DEFS.length === 150`, `#132–#150`) | T1, T2 | `T1-ROSTER-01..06`, `T2-PROG-*` |
| 5 | Chile Ball (`chile` — `capsule`, `andes_tremor`) | T1, T2, T3 | `T1-CB-CHILE-*`, `T1-SHAPE-01/11`, `T2-SD*-CHILE*`, `T2-P2P-CHILE*` |
| 6 | Germany Ball (`germany` — `vehicle`, `tire_skid`) | T1, T2, T3 | `T1-CB-GERMANY-*`, `T1-SHAPE-02/12`, `T2-SD*-GERMANY*`, `T2-P2P-GERMANY*` |
| 7 | Kazakhstan Brick (`kazakhstan` — `rect`, `uranium_rod`) | T1, T2, T3 | `T1-CB-KAZAKHSTAN-*`, `T1-SHAPE-03`, `T2-SD*-KAZAKHSTAN*` |
| 8 | Tringapore (`singapore` — `triangle`, `prism_laser`) | T1, T2, T3 | `T1-CB-SINGAPORE-*`, `T1-SHAPE-04`, `T2-SD*-SINGAPORE*` |
| 9 | Egypt Pyramid (`egypt` — `triangle`, `sand_whirl`, `ra_sunbeam`) | T1, T2, T3 | `T1-CB-EGYPT-*`, `T1-SHAPE-05`, `T2-SD*-EGYPT*` |
| 10 | Nepalrawr (`nepal` — `nepal`, chomp & bleed) | T1, T2, T3 | `T1-CB-NEPAL-*`, `T1-SHAPE-06`, `T2-SD*-NEPAL*` |
| 11 | Switzerland Square (`switzerland` — `rect`, `alpine_fortress`) | T1, T2, T3 | `T1-CB-SWITZERLAND-*`, `T1-SHAPE-07`, `T2-SD*-SWITZERLAND*` |
| 12 | Mongolia Horse Archer (`mongolia` — `vehicle`, `horse_bow_arrow`, `hoof_dust`) | T1, T2, T3 | `T1-CB-MONGOLIA-*`, `T1-SHAPE-08`, `T2-SD*-MONGOLIA*` |
| 13 | Poland Ball (`poland` — `plunger_shot`, `exhaust_plume`) | T1, T2, T3 | `T1-CB-POLAND-*`, `T2-PHYS-ANG-POLAND`, `T2-P2P-CIRCLES-*` |
| 14 | UK Ball (`uk` — `teacup_mortar`, `broadside_salvo`, `hot_tea`) | T1, T2, T3 | `T1-CB-UK-*`, `T2-PHYS-ANG-UK`, `T2-P2P-CIRCLES-*` |
| 15 | France Ball (`france` — `croissant_caltrop`, `baguette_thrust`) | T1, T2, T3 | `T1-CB-FRANCE-*`, `T2-PHYS-ANG-FRANCE`, `T2-P2P-CIRCLES-*` |
| 16 | Japan Ball (`japan` — `katana_cut`, `sakura_petal`) | T1, T2, T3 | `T1-CB-JAPAN-*`, `T2-PHYS-ANG-JAPAN`, `T2-P2P-CIRCLES-*` |
| 17 | Brazil Ball (`brazil` — `soccer_ball`) | T1, T2, T3 | `T1-CB-BRAZIL-*`, `T2-PHYS-ANG-BRAZIL`, `T2-P2P-CIRCLES-*` |
| 18 | Canada Ball (`canada` — `ice_rink`, `hockey_puck`) | T1, T2, T3 | `T1-CB-CANADA-*`, `T2-PHYS-ANG-CANADA`, `T2-P2P-CIRCLES-*` |
| 19 | Italy Ball (`italy` — `pizza_slice_wheel`, `boiling_marinara`) | T1, T2, T3 | `T1-CB-ITALY-*`, `T2-PHYS-ANG-ITALY`, `T2-P2P-CIRCLES-*` |
| 20 | South Korea Ball (`southkorea` — `beat_drop_ring`) | T1, T2, T3 | `T1-CB-SOUTHKOREA-*`, `T2-PHYS-ANG-SOUTHKOREA`, `T2-P2P-CIRCLES-*` |
| 21 | India Ball (`india` — `monsoon_cloud`, `lightning_arc`, `chakra_wheel`) | T1, T2, T3 | `T1-CB-INDIA-*`, `T2-PHYS-ANG-INDIA`, `T2-P2P-CIRCLES-*` |
| 22 | Mexico Ball (`mexico` — `pinata_effigy`, `fiesta_candy`) | T1, T2, T3 | `T1-CB-MEXICO-*`, `T2-PHYS-ANG-MEXICO`, `T2-P2P-CIRCLES-*` |
| 23 | Greece Ball (`greece` — `spartan_hoplite`, `zeus_pillar`) | T1, T2, T3 | `T1-CB-GREECE-*`, `T2-PHYS-ANG-GREECE`, `T2-P2P-CIRCLES-*` |
| 24 | Shape-Aware Art, Preview Fit & Anti-Reuse Entity Sprites | T1, T4, Browser | `T1-CB-*-03`, `T4-11`, `browser_e2e.py` |
| 25 | Roster Counts, Importmap, Cache-Busters & Progression Compatibility | T1, T2, T3, Browser | `T1-ROSTER-07..09`, `T2-PROG-*`, `T3-91..94`, `browser_e2e.py` |
| 26 | High-Variance Balancing (25 Countryballs + 20+ Diverse Opponents) | T4 | `T4-01..05` |
| 27 | Existing Unit/Regression Suite Parity | Baseline | `gjs -m tests/sim.test.mjs` |
| 28 | E2E Suite Aggregation & `TEST_READY.md` Gate | Runner, T1–T4 | `run_e2e.mjs` |
| 29 | Live Browser UI (1280×800 & 390×844), Broadcast Video Director & 2v2/Gauntlet Flows | T4, Browser | `T4-15..24`, `browser_e2e.py` |

## 5. Coverage Thresholds
For `N = 29` inventoried features:
- **Formula**: `~11 × N + max(5, ceil(N / 2))` = `319 + 15 = 334` minimum target assertions/cases across Tiers 1–4.
- **Implemented Total**: **339 GJS E2E test cases** across Tiers 1–4 (`>= 334` threshold) + **6 headless Chrome E2E checks** (`B-01..B-06`) = **345 total E2E cases**:
  - **Tier 1 (`tier1_features.mjs`)**: **117 test cases** (`T1-ROSTER-01..10`, `T1-SHAPE-01..12`, and `19 × 5 = 95` per-Countryball functional tests `T1-CB-*-01..05`).
  - **Tier 2 (`tier2_boundaries.mjs`)**: **104 test cases** (26 Sudden Death 1v1/2v2 shrink, 40 collision/kinematics boundaries, 22 P2P snapshot/dead-reckoning roundtrips, 16 progression/capsule/balance boundaries).
  - **Tier 3 (`tier3_combinations.mjs`)**: **94 test cases** (`T3-01..94`: custom-shape & legacy-vs-new pairings, 19-ball pairwise ring, 2v2 combinations, dynamic-HP relic synergies, non-circular hitbox geometry, P2P circle sync, and `index.html` importmap/cache-buster/150-count parity).
  - **Tier 4 (`tier4_scenarios.mjs`)**: **24 test cases** (`T4-01..24`: 25-Countryball round-robin balance & variance `30%–70%` mean WR & `StdDev >= 0.28`, 19-vs-24 broader roster balance, 150-ball multi-seed duels, Gauntlet non-regression, anti-clone audit, Feature 29 Video Director timelines/SRT/replay determinism `T4-15..20`, and mode-isolation/P2P state parity).
  - **Browser E2E (`browser_e2e.py`)**: **6 checks** (`B-01..B-06`: Desktop `1280×800` 150-ball counts & Ball Dex preview fit, all 8 custom-shape Countryballs in Sandbox/Arena, and Mobile `390×844` zero-overflow & animated Arena).
- **Release Gate**: `run_e2e.mjs --tier all` (Tiers 1–4), `python3 tests/e2e/browser_e2e.py`, and `gjs -m tests/sim.test.mjs` must all exit `0` with 100% passing checks.
