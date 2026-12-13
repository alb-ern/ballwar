# E2E Test Suite Ready

## Test Runner
- Sim/Physics/Balance/Director E2E Command: `gjs -m tests/e2e/run_e2e.mjs --tier all` (or `--tier 1`, `--tier 2`, `--tier 3`, `--tier 4`)
- Headless Browser E2E Command (`1280×800` desktop + `390×844` mobile): `python3 tests/e2e/browser_e2e.py`
- Expected: all `339` GJS E2E tests + `6` Chrome E2E checks (`345` total) pass with exit code `0` once Implementation Track (M1–M5) completes.

## Coverage Summary
| Tier | Count | Description |
|---|---:|---|
| 1. Feature Coverage | 117 | Roster invariants (150), custom shapes, all 19 Countryball functional duels, zero-clone/anti-bee/anti-shadow_decoy checks |
| 2. Boundary & Corner | 104 | Sudden Death 280px/360px non-wedging, extreme launches/stalls, P2P roundtrip, progression/capsule/balance bounds |
| 3. Cross-Feature | 94 | 25-CB pairwise matchups, custom-shape hitboxes, 2v2, Gauntlet relics, `index.html`/importmap/cache-buster/README parity |
| 4. Real-World Application | 24 | 25-CB tournament (30%–70% WR & StdDev >= 0.28), 19-vs-24 non-CB benchmark, 150-ball stability, Video Director |
| Browser E2E (`B-01..B-06`) | 6 | Chrome `1280×800` & `390×844`: zero console/page errors, `150` UI counts, all 8 custom shapes in Dex/Sandbox/Arena, zero mobile overflow |
| **Total** | **345** | Independently reviewed & approved (`reviewer_e2e_r2`: APPROVE) |
