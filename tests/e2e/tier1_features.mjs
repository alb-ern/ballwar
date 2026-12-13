import { BALL_DEFS, BALL_MAP, getBallDef } from '../../src/sim/balls.js';
import { ABILITY_HANDLERS } from '../../src/sim/abilities.js';
import { BALANCE_TUNING, getBallTuning } from '../../src/sim/balanceTuning.js';
import {
  ARENA_SIZE,
  FIXED_DT,
  MODES,
  PHASES,
  RARITY_META,
} from '../../src/sim/constants.js';
import { ArenaSimulation, createSeededRng } from '../../src/sim/physics.js';
import { chooseBotAimAngle, drawRandomBallChoices } from '../../src/sim/ai.js';
import {
  createDefaultProfile,
  getBallMasteryInfo,
  getLockedBallDefs,
  getUnlockedBallIds,
  recordCombatProgress,
  unlockBallDirect,
} from '../../src/sim/progression.js';

const EXISTING_COUNTRYBALLS = ['israel', 'palestine', 'turkey', 'usa', 'china', 'russia'];

const NEW_COUNTRYBALL_SPECS = [
  {
    id: 'chile',
    rarity: 'Legendary',
    shape: 'capsule',
    dims: { halfLen: 72, capRadius: 21 },
    expectedKinds: ['andes_tremor'],
  },
  {
    id: 'germany',
    rarity: 'Legendary',
    shape: 'vehicle',
    dims: { halfW: 54, halfH: 30, kind: 'car' },
    expectedKinds: ['tire_skid'],
  },
  {
    id: 'kazakhstan',
    rarity: 'Epic',
    shape: 'rect',
    dims: { halfW: 60, halfH: 34 },
    expectedKinds: ['uranium_rod'],
  },
  {
    id: 'singapore',
    rarity: 'Epic',
    shape: 'triangle',
    dims: { triRadius: 56 },
    expectedKinds: ['prism_laser'],
  },
  {
    id: 'egypt',
    rarity: 'Legendary',
    shape: 'triangle',
    dims: { triRadius: 58 },
    expectedKinds: ['sand_whirl', 'ra_sunbeam'],
  },
  {
    id: 'nepal',
    rarity: 'Mythic',
    shape: 'nepal',
    dims: { halfW: 52, halfH: 56 },
    expectedKinds: [],
  },
  {
    id: 'poland',
    rarity: 'Epic',
    shape: 'circle',
    dims: null,
    expectedKinds: ['plunger_shot', 'exhaust_plume'],
  },
  {
    id: 'uk',
    rarity: 'Epic',
    shape: 'circle',
    dims: null,
    expectedKinds: ['teacup_mortar', 'broadside_salvo', 'hot_tea'],
  },
  {
    id: 'france',
    rarity: 'Rare',
    shape: 'circle',
    dims: null,
    expectedKinds: ['croissant_caltrop', 'baguette_thrust'],
  },
  {
    id: 'japan',
    rarity: 'Mythic',
    shape: 'circle',
    dims: null,
    expectedKinds: ['katana_cut', 'sakura_petal'],
  },
  {
    id: 'brazil',
    rarity: 'Epic',
    shape: 'circle',
    dims: null,
    expectedKinds: ['soccer_ball'],
  },
  {
    id: 'canada',
    rarity: 'Rare',
    shape: 'circle',
    dims: null,
    expectedKinds: ['ice_rink', 'hockey_puck'],
  },
  {
    id: 'italy',
    rarity: 'Rare',
    shape: 'circle',
    dims: null,
    expectedKinds: ['pizza_slice_wheel', 'boiling_marinara'],
  },
  {
    id: 'switzerland',
    rarity: 'Epic',
    shape: 'rect',
    dims: { halfW: 45, halfH: 45 },
    expectedKinds: ['alpine_fortress'],
  },
  {
    id: 'mongolia',
    rarity: 'Legendary',
    shape: 'vehicle',
    dims: { halfW: 52, halfH: 32, kind: 'horse' },
    expectedKinds: ['horse_bow_arrow', 'hoof_dust'],
  },
  {
    id: 'southkorea',
    rarity: 'Epic',
    shape: 'circle',
    dims: null,
    expectedKinds: ['beat_drop_ring'],
  },
  {
    id: 'india',
    rarity: 'Legendary',
    shape: 'circle',
    dims: null,
    expectedKinds: ['monsoon_cloud', 'lightning_arc', 'chakra_wheel'],
  },
  {
    id: 'mexico',
    rarity: 'Rare',
    shape: 'circle',
    dims: null,
    expectedKinds: ['pinata_effigy', 'fiesta_candy'],
  },
  {
    id: 'greece',
    rarity: 'Exclusive',
    shape: 'circle',
    dims: null,
    expectedKinds: ['spartan_hoplite', 'zeus_pillar'],
  },
];

const CUSTOM_SHAPE_SPECS = NEW_COUNTRYBALL_SPECS.filter((s) => s.shape !== 'circle');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function isFiniteBallState(ball) {
  return (
    Number.isFinite(ball.x) &&
    Number.isFinite(ball.y) &&
    Number.isFinite(ball.vx) &&
    Number.isFinite(ball.vy) &&
    Number.isFinite(ball.hp) &&
    Number.isFinite(ball.maxHp) &&
    Number.isFinite(ball.radius) &&
    Number.isFinite(ball.angle ?? 0) &&
    Number.isFinite(ball.angularVel ?? 0)
  );
}

function runTest(results, id, name, fn) {
  try {
    const metrics = fn();
    results.push({ id, name, passed: true, ...(metrics ? { metrics } : {}) });
  } catch (err) {
    results.push({
      id,
      name,
      passed: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function assertBallExists(id) {
  const def = BALL_MAP[id];
  assert(def, `Missing BALL_MAP entry for '${id}' (BALL_DEFS.length=${BALL_DEFS.length})`);
  assert(ABILITY_HANDLERS[id], `Missing ABILITY_HANDLERS entry for '${id}'`);
  return def;
}

function spawnDuel(p1Id, p2Id, seed = 1001, angle1 = 0.25, angle2 = Math.PI - 0.25, opts = {}) {
  assertBallExists(p1Id);
  assertBallExists(p2Id);
  const sim = new ArenaSimulation({
    mode: MODES.SANDBOX,
    hearts: 1,
    seed,
    headless: Boolean(opts.headless),
    ...(opts.suddenDeathStart != null ? { suddenDeathStart: opts.suddenDeathStart } : {}),
  });
  sim.startMatch({ skipDraft: true });
  sim.setupAimPhase(p1Id, p2Id);
  const b1 = sim.balls.find((b) => b.owner === 1);
  const b2 = sim.balls.find((b) => b.owner === 2);
  assert(b1 && b1.ballId === p1Id, `Expected P1 ballId '${p1Id}', got '${b1?.ballId}'`);
  assert(b2 && b2.ballId === p2Id, `Expected P2 ballId '${p2Id}', got '${b2?.ballId}'`);
  sim.launchRound(angle1, angle2);
  return { sim, b1, b2 };
}

export function runTier() {
  const results = [];

  // =========================================================================
  // Group A: Roster & Global Integration Contracts (10 tests)
  // =========================================================================
  runTest(results, 'T1-ROSTER-01', 'Roster expands to exactly 150 unique balls (unique IDs & names)', () => {
    assert(BALL_DEFS.length === 150, `Expected BALL_DEFS.length === 150, got ${BALL_DEFS.length}`);
    const ids = new Set();
    const names = new Set();
    for (const def of BALL_DEFS) {
      assert(!ids.has(def.id), `Duplicate ball id: ${def.id}`);
      assert(!names.has(def.name), `Duplicate ball name: ${def.name}`);
      ids.add(def.id);
      names.add(def.name);
    }
    return { totalBalls: BALL_DEFS.length };
  });

  runTest(results, 'T1-ROSTER-02', 'All 19 required new Countryball IDs exist in BALL_DEFS & BALL_MAP', () => {
    const missing = NEW_COUNTRYBALL_SPECS.map((s) => s.id).filter((id) => !BALL_MAP[id]);
    assert(missing.length === 0, `Missing Countryball IDs: ${missing.join(', ')}`);
    return { found: NEW_COUNTRYBALL_SPECS.length };
  });

  runTest(results, 'T1-ROSTER-03', 'All 19 new Countryballs have archetype="Countryball" (>= 23 Countryball archetypes, all 25 IDs present)', () => {
    for (const spec of NEW_COUNTRYBALL_SPECS) {
      const def = assertBallExists(spec.id);
      assert(
        def.archetype === 'Countryball',
        `${spec.id} archetype must be 'Countryball', got '${def.archetype}'`
      );
    }
    for (const oldId of EXISTING_COUNTRYBALLS) {
      assert(BALL_MAP[oldId], `Existing Countryball '${oldId}' missing from BALL_MAP`);
    }
    const allCountryballs = BALL_DEFS.filter((b) => b.archetype === 'Countryball');
    assert(
      allCountryballs.length >= 23,
      `Expected >= 23 balls with archetype='Countryball' (19 new + >=4 existing), got ${allCountryballs.length}`
    );
    return { countryballCount: allCountryballs.length, totalCountryballIds: EXISTING_COUNTRYBALLS.length + NEW_COUNTRYBALL_SPECS.length };
  });

  runTest(results, 'T1-ROSTER-04', 'All 19 new Countryballs match exact RARITY_META rarities', () => {
    for (const spec of NEW_COUNTRYBALL_SPECS) {
      const def = assertBallExists(spec.id);
      assert(RARITY_META[def.rarity], `Invalid rarity '${def.rarity}' on ${spec.id}`);
      assert(
        def.rarity === spec.rarity,
        `${spec.id} expected rarity '${spec.rarity}', got '${def.rarity}'`
      );
    }
  });

  runTest(results, 'T1-ROSTER-05', 'All 19 new Countryballs have non-empty metadata, valid stats & handlers', () => {
    for (const spec of NEW_COUNTRYBALL_SPECS) {
      const def = assertBallExists(spec.id);
      assert(typeof def.name === 'string' && def.name.trim().length > 0, `${spec.id} missing name`);
      assert(typeof def.quote === 'string' && def.quote.trim().length >= 8, `${spec.id} missing quote`);
      assert(typeof def.details === 'string' && def.details.trim().length >= 16, `${spec.id} missing details`);
      assert(Number.isFinite(def.hp) && def.hp > 0, `${spec.id} invalid hp: ${def.hp}`);
      assert(Number.isFinite(def.speed) && def.speed > 0, `${spec.id} invalid speed: ${def.speed}`);
      assert(Number.isFinite(def.radius) && def.radius > 0, `${spec.id} invalid radius: ${def.radius}`);
      assert(Number.isFinite(def.contactDmg) && def.contactDmg >= 0, `${spec.id} invalid contactDmg`);
      assert(typeof def.primaryColor === 'string' && def.primaryColor.length > 0, `${spec.id} missing primaryColor`);
      assert(typeof def.secondaryColor === 'string' && def.secondaryColor.length > 0, `${spec.id} missing secondaryColor`);
      assert(typeof def.accentColor === 'string' && def.accentColor.length > 0, `${spec.id} missing accentColor`);
    }
  });

  runTest(results, 'T1-ROSTER-06', 'BALANCE_TUNING defines positive multipliers for all 150 balls & 19 Countryballs', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    for (const def of BALL_DEFS) {
      const entry = BALANCE_TUNING[def.id];
      assert(entry, `Missing BALANCE_TUNING entry for '${def.id}'`);
      assert(
        Number.isFinite(entry.hpMult) && entry.hpMult > 0 &&
        Number.isFinite(entry.dmgMult) && entry.dmgMult > 0 &&
        Number.isFinite(entry.rateMult) && entry.rateMult > 0,
        `Invalid BALANCE_TUNING values for '${def.id}': ${JSON.stringify(entry)}`
      );
    }
  });

  runTest(results, 'T1-ROSTER-07', 'Progression pools recognize all 150 balls & new Countryballs are unlockable', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    const prof = createDefaultProfile(createSeededRng(17));
    const starters = new Set(getUnlockedBallIds(prof));
    const locked = getLockedBallDefs(prof);
    assert(
      starters.size + locked.length === 150,
      `Unlocked (${starters.size}) + locked (${locked.length}) must equal 150`
    );
    prof.sparks = 10000;
    for (const spec of NEW_COUNTRYBALL_SPECS) {
      const res = unlockBallDirect(prof, spec.id);
      assert(res.ok, `Failed to unlock Countryball '${spec.id}': ${res.reason}`);
    }
  });

  runTest(results, 'T1-ROSTER-08', 'New Countryballs (#132-#150) advance play_meme_2 bounty in recordCombatProgress', () => {
    assertBallExists('chile');
    assertBallExists('greece');
    const prof = createDefaultProfile(createSeededRng(33));
    prof.bounties = [{ id: 'play_meme_2', progress: 0, target: 2, claimed: false }];
    recordCombatProgress(prof, {
      mode: MODES.BOT,
      usedBalls: ['chile'],
      wonRound: true,
      dmgDealt: 100,
    });
    recordCombatProgress(prof, {
      mode: MODES.BOT,
      usedBalls: ['greece'],
      wonRound: true,
      dmgDealt: 100,
    });
    assert(
      prof.bounties[0].progress === 2,
      `Expected play_meme_2 bounty progress=2 after Chile & Greece rounds, got ${prof.bounties[0].progress}`
    );
  });

  runTest(results, 'T1-ROSTER-09', 'AI draft pool (drawRandomBallChoices) surfaces new Countryballs across 150 balls', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    const rng = createSeededRng(2026);
    const seenNew = new Set();
    const newSet = new Set(NEW_COUNTRYBALL_SPECS.map((s) => s.id));
    for (let i = 0; i < 300; i++) {
      const picks = drawRandomBallChoices(3, rng);
      assert(picks.length === 3, 'Expected 3 draft choices');
      assert(new Set(picks.map((p) => p.id)).size === 3, 'Draft choices must be distinct');
      for (const p of picks) {
        if (newSet.has(p.id)) seenNew.add(p.id);
      }
    }
    assert(seenNew.size >= 15, `Expected >= 15 new Countryballs seen in 300 drafts, got ${seenNew.size}`);
    return { seenNewCount: seenNew.size };
  });

  runTest(results, 'T1-ROSTER-10', 'ArenaSimulation initializes runtime shape/angle fields and exposes shape helpers', () => {
    const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 99 });
    assert(typeof sim.getBallExtent === 'function', 'ArenaSimulation must expose getBallExtent(ball)');
    assert(typeof sim.closestPointOnBall === 'function', 'ArenaSimulation must expose closestPointOnBall(ball, px, py)');
    sim.startMatch({ skipDraft: true });
    sim.setupAimPhase('verity', 'spider');
    const b = sim.balls[0];
    assert(b.shape === 'circle', `Default circle ball must have shape='circle', got '${b.shape}'`);
    assert(Number.isFinite(b.angle), 'Ball entity must initialize finite angle');
    assert(Number.isFinite(b.angularVel), 'Ball entity must initialize finite angularVel');
    assert(b.facing === 1 || b.facing === -1, `Ball entity must initialize facing 1 or -1, got ${b.facing}`);
  });

  // =========================================================================
  // Group B: Custom Shape Metadata & Rigid-Body Physics Contracts (12 tests)
  // =========================================================================
  runTest(results, 'T1-SHAPE-01', 'Chile Ball declares capsule shapeDims { halfLen: 72, capRadius: 21 }', () => {
    const def = assertBallExists('chile');
    assert(def.shape === 'capsule', `Expected chile.shape='capsule', got '${def.shape}'`);
    assert(def.shapeDims, 'chile missing shapeDims');
    assert(def.shapeDims.halfLen === 72 && def.shapeDims.capRadius === 21, `Unexpected chile shapeDims: ${JSON.stringify(def.shapeDims)}`);
    const span = 2 * (def.shapeDims.halfLen + def.shapeDims.capRadius);
    assert(span <= 220, `Chile capsule span ${span} exceeds Sudden Death 220px limit`);
  });

  runTest(results, 'T1-SHAPE-02', 'Germany Ball declares vehicle shapeDims { halfW: 54, halfH: 30, kind: "car" }', () => {
    const def = assertBallExists('germany');
    assert(def.shape === 'vehicle', `Expected germany.shape='vehicle', got '${def.shape}'`);
    assert(def.shapeDims, 'germany missing shapeDims');
    assert(
      def.shapeDims.halfW === 54 && def.shapeDims.halfH === 30 && def.shapeDims.kind === 'car',
      `Unexpected germany shapeDims: ${JSON.stringify(def.shapeDims)}`
    );
  });

  runTest(results, 'T1-SHAPE-03', 'Kazakhstan Brick declares rect shapeDims { halfW: 60, halfH: 34 }', () => {
    const def = assertBallExists('kazakhstan');
    assert(def.shape === 'rect', `Expected kazakhstan.shape='rect', got '${def.shape}'`);
    assert(def.shapeDims?.halfW === 60 && def.shapeDims?.halfH === 34, `Unexpected kazakhstan shapeDims: ${JSON.stringify(def.shapeDims)}`);
  });

  runTest(results, 'T1-SHAPE-04', 'Tringapore declares triangle shapeDims { triRadius: 56 }', () => {
    const def = assertBallExists('singapore');
    assert(def.shape === 'triangle', `Expected singapore.shape='triangle', got '${def.shape}'`);
    assert(def.shapeDims?.triRadius === 56, `Unexpected singapore shapeDims: ${JSON.stringify(def.shapeDims)}`);
  });

  runTest(results, 'T1-SHAPE-05', 'Egypt Pyramid declares triangle shapeDims { triRadius: 58 }', () => {
    const def = assertBallExists('egypt');
    assert(def.shape === 'triangle', `Expected egypt.shape='triangle', got '${def.shape}'`);
    assert(def.shapeDims?.triRadius === 58, `Unexpected egypt shapeDims: ${JSON.stringify(def.shapeDims)}`);
  });

  runTest(results, 'T1-SHAPE-06', 'Nepalrawr declares nepal shapeDims { halfW: 52, halfH: 56 }', () => {
    const def = assertBallExists('nepal');
    assert(def.shape === 'nepal', `Expected nepal.shape='nepal', got '${def.shape}'`);
    assert(def.shapeDims?.halfW === 52 && def.shapeDims?.halfH === 56, `Unexpected nepal shapeDims: ${JSON.stringify(def.shapeDims)}`);
  });

  runTest(results, 'T1-SHAPE-07', 'Switzerland Square declares rect shapeDims { halfW: 45, halfH: 45 }', () => {
    const def = assertBallExists('switzerland');
    assert(def.shape === 'rect', `Expected switzerland.shape='rect', got '${def.shape}'`);
    assert(def.shapeDims?.halfW === 45 && def.shapeDims?.halfH === 45, `Unexpected switzerland shapeDims: ${JSON.stringify(def.shapeDims)}`);
  });

  runTest(results, 'T1-SHAPE-08', 'Mongolia Horse Archer declares vehicle shapeDims { halfW: 52, halfH: 32, kind: "horse" }', () => {
    const def = assertBallExists('mongolia');
    assert(def.shape === 'vehicle', `Expected mongolia.shape='vehicle', got '${def.shape}'`);
    assert(
      def.shapeDims?.halfW === 52 && def.shapeDims?.halfH === 32 && def.shapeDims?.kind === 'horse',
      `Unexpected mongolia shapeDims: ${JSON.stringify(def.shapeDims)}`
    );
  });

  runTest(results, 'T1-SHAPE-09', 'getBallExtent(ball) returns rotated finite extents <= 110px maxRadius across all 8 custom shapes', () => {
    for (const spec of CUSTOM_SHAPE_SPECS) {
      const { sim, b1 } = spawnDuel(spec.id, 'verity', 501);
      assert(typeof sim.getBallExtent === 'function', 'Missing sim.getBallExtent');
      b1.angle = 0;
      const e0 = sim.getBallExtent(b1);
      assert(
        Number.isFinite(e0.halfX) && Number.isFinite(e0.halfY) && Number.isFinite(e0.maxRadius),
        `${spec.id} extent has non-finite values: ${JSON.stringify(e0)}`
      );
      assert(e0.halfX > 0 && e0.halfY > 0 && e0.maxRadius <= 110, `${spec.id} invalid extent bounds: ${JSON.stringify(e0)}`);
      b1.angle = Math.PI / 2;
      const e90 = sim.getBallExtent(b1);
      assert(Number.isFinite(e90.halfX) && Number.isFinite(e90.halfY), `${spec.id} rotated extent non-finite`);
      if (spec.id === 'chile' || spec.id === 'kazakhstan') {
        assert(Math.abs(e0.halfX - e90.halfX) > 10, `${spec.id} extent must rotate with angle (${e0.halfX} vs ${e90.halfX})`);
      }
    }
  });

  runTest(results, 'T1-SHAPE-10', 'closestPointOnBall(ball, px, py) resolves non-circular geometry contours & unit normals', () => {
    const { sim: sC, b1: chile } = spawnDuel('chile', 'verity', 502);
    assert(typeof sC.closestPointOnBall === 'function', 'Missing sim.closestPointOnBall');
    chile.angle = 0;
    const hitEnd = sC.closestPointOnBall(chile, chile.x + 120, chile.y);
    const hitSide = sC.closestPointOnBall(chile, chile.x, chile.y + 120);
    assert(
      Number.isFinite(hitEnd.x) && Number.isFinite(hitEnd.nx) && Number.isFinite(hitEnd.dist),
      'closestPointOnBall must return finite coordinates and normals'
    );
    const endReach = hitEnd.x - chile.x;
    const sideReach = hitSide.y - chile.y;
    assert(
      endReach > sideReach + 30,
      `Chile capsule end reach (${endReach.toFixed(1)}) must exceed side reach (${sideReach.toFixed(1)})`
    );

    const { sim: sK, b1: kaz } = spawnDuel('kazakhstan', 'verity', 503);
    kaz.angle = 0;
    const kRight = sK.closestPointOnBall(kaz, kaz.x + 120, kaz.y);
    const kTop = sK.closestPointOnBall(kaz, kaz.x, kaz.y - 120);
    assert(
      (kRight.x - kaz.x) > (kaz.y - kTop.y) + 15,
      `Kazakhstan brick width (${(kRight.x - kaz.x).toFixed(1)}) must exceed height (${(kaz.y - kTop.y).toFixed(1)})`
    );
  });

  runTest(results, 'T1-SHAPE-11', 'Chile Ball physically rotates (angularVel/angle) across wall & opponent impacts', () => {
    const { sim, b1 } = spawnDuel('chile', 'verity', 504, 0.55, Math.PI - 0.35);
    const angles = [];
    let maxAngVel = 0;
    for (let t = 0; t < 360 && sim.phase === PHASES.FIGHT; t++) {
      sim.step(FIXED_DT);
      angles.push(b1.angle);
      maxAngVel = Math.max(maxAngVel, Math.abs(b1.angularVel || 0));
    }
    const deltaAngle = Math.max(...angles) - Math.min(...angles);
    assert(deltaAngle > 0.25 && maxAngVel > 0.2, `Chile must physically spin (deltaAngle=${deltaAngle.toFixed(3)}, maxAngVel=${maxAngVel.toFixed(3)})`);
    return { deltaAngle: Number(deltaAngle.toFixed(3)), maxAngVel: Number(maxAngVel.toFixed(3)) };
  });

  runTest(results, 'T1-SHAPE-12', 'Germany Ball steers/drifts as vehicle, aligns heading & leaves tire_skid tracks', () => {
    const { sim, b1 } = spawnDuel('germany', 'turkey', 505, 0.4, Math.PI - 0.4);
    let sawSkid = false;
    let angleMoved = false;
    const initAngle = b1.angle;
    for (let t = 0; t < 480 && sim.phase === PHASES.FIGHT; t++) {
      sim.step(FIXED_DT);
      if (Math.abs(b1.angle - initAngle) > 0.15) angleMoved = true;
      if (sim.hazards.some((h) => h.kind === 'tire_skid' && h.owner === 1)) sawSkid = true;
    }
    assert(angleMoved, 'Germany vehicle angle must steer/rotate during driving & drifting');
    assert(sawSkid, 'Germany vehicle drift/turbo must emit tire_skid hazards');
  });

  // =========================================================================
  // Group C: Per-Countryball Functional Simulation Checks (19 × 5 = 95 tests)
  // =========================================================================
  NEW_COUNTRYBALL_SPECS.forEach((spec, idx) => {
    const oppId = EXISTING_COUNTRYBALLS[idx % EXISTING_COUNTRYBALLS.length];
    const prefix = `T1-CB-${spec.id.toUpperCase()}`;

    // Check 1: Clean spawn + runtime fields
    runTest(results, `${prefix}-01`, `${spec.id} spawns with exact ballId, shape, finite kinematics & positive HP`, () => {
      const { b1 } = spawnDuel(spec.id, oppId, 2000 + idx * 10);
      assert(b1.shape === spec.shape, `${spec.id} expected shape='${spec.shape}', got '${b1.shape}'`);
      if (spec.dims) {
        assert(b1.shapeDims, `${spec.id} runtime entity missing shapeDims`);
      }
      assert(b1.hp > 0 && b1.maxHp > 0, `${spec.id} invalid initial HP: ${b1.hp}/${b1.maxHp}`);
      assert(isFiniteBallState(b1), `${spec.id} non-finite initial state`);
    });

    // Check 2: 12-second duel stability
    runTest(results, `${prefix}-02`, `${spec.id} completes 12s duel vs ${oppId} with zero NaN & bounded coords`, () => {
      const { sim } = spawnDuel(spec.id, oppId, 2100 + idx * 10, 0.35, Math.PI - 0.45);
      for (let t = 0; t < 60 * 12 && sim.phase === PHASES.FIGHT; t++) {
        sim.step(FIXED_DT);
        for (const ball of sim.balls) {
          assert(isFiniteBallState(ball), `Non-finite state at tick ${t} for ${ball.ballId}`);
          assert(
            ball.x >= sim.bounds.left - 5 &&
            ball.x <= sim.bounds.right + 5 &&
            ball.y >= sim.bounds.top - 5 &&
            ball.y <= sim.bounds.bottom + 5,
            `Out-of-bounds escape at tick ${t} for ${ball.ballId}: (${ball.x}, ${ball.y})`
          );
        }
      }
    });

    // Check 3: Signature mechanic / custom entity verification & anti-clone check
    runTest(results, `${prefix}-03`, `${spec.id} triggers signature mechanics/entities without generic bee/shadow_decoy clones`, () => {
      const { sim, b1, b2 } = spawnDuel(spec.id, oppId, 2200 + idx * 10, 0.15, Math.PI - 0.15, { headless: false });
      const seenKinds = new Set();
      let sawGenericClone = null;
      let sawActivity = false;
      let sawPulseOrHeal = false;
      let prevHp1 = b1.hp;
      const initAngle = b1.angle;

      for (let t = 0; t < 60 * 12 && sim.phase === PHASES.FIGHT; t++) {
        sim.step(FIXED_DT);
        for (const h of sim.hazards) {
          if (h.owner === 1) {
            seenKinds.add(h.kind);
            if (h.kind === 'bee' || h.kind === 'shadow_decoy') sawGenericClone = h.kind;
          }
        }
        for (const p of sim.projectiles) {
          if (p.owner === 1) {
            seenKinds.add(p.kind);
            if (p.kind === 'bee' || p.kind === 'shadow_decoy') sawGenericClone = p.kind;
          }
        }
        for (const hl of sim.helpers) {
          if (hl.parentId === b1.id || hl.owner === 1) {
            seenKinds.add(hl.kind);
            if (hl.kind === 'bee' || hl.kind === 'shadow_decoy') sawGenericClone = hl.kind;
          }
        }
        if (b1.hp > prevHp1 + 0.1) sawPulseOrHeal = true;
        prevHp1 = b1.hp;
        if (b2.hp < b2.maxHp || sim.roundStats.dmgDealt[1] > 0 || Math.abs(b1.angle - initAngle) > 0.2) {
          sawActivity = true;
        }
      }

      const eventKinds = sim.events
        .filter((e) => e.owner === 1 || e.sourceOwner === 1)
        .map((e) => e.kind || e.reason || e.type)
        .filter(Boolean);
      const stateKeys = b1.state ? Object.keys(b1.state).filter((k) => b1.state[k] !== 0 && b1.state[k] != null) : [];
      const hasCombatActivity =
        sim.roundStats.dmgDealt[1] > 0 ||
        eventKinds.length > 0 ||
        sawPulseOrHeal ||
        stateKeys.length > 0 ||
        sim.floatingTexts.length > 0;

      assert(!sawGenericClone, `${spec.id} reused banned generic entity '${sawGenericClone}'`);
      if (spec.id === 'switzerland' || spec.id === 'chile') {
        const matchedKind = spec.expectedKinds.some((k) => seenKinds.has(k) || eventKinds.includes(k));
        assert(
          matchedKind || (sawActivity && hasCombatActivity),
          `${spec.id} expected [${spec.expectedKinds.join(', ')}] or verified pulse/armor/combat activity within 12s (seenKinds=[${[...seenKinds].join(',')}], events=[${eventKinds.slice(0, 5).join(',')}], dmg=${sim.roundStats.dmgDealt[1]})`
        );
      } else if (spec.expectedKinds.length > 0) {
        const matched = spec.expectedKinds.some((k) => seenKinds.has(k));
        assert(
          matched,
          `${spec.id} expected one of [${spec.expectedKinds.join(', ')}] within 12s, saw [${[...seenKinds].join(', ')}]`
        );
      } else {
        // Nepalrawr (bite chomp + bleed & lifesteal)
        assert(
          sawActivity && (sim.roundStats.dmgDealt[1] > 0 || b2.hp < b2.maxHp),
          `${spec.id} did not trigger bite/bleed combat damage within 12s`
        );
      }
      return { seenKinds: [...seenKinds], eventKinds: [...new Set(eventKinds)].slice(0, 6) };
    });

    // Check 4: Multi-seed determinism & angle invariance
    runTest(results, `${prefix}-04`, `${spec.id} is deterministic for identical seed & stable across contrasting angles`, () => {
      const runOnce = (seed, a1, a2) => {
        const { sim, b1 } = spawnDuel(spec.id, oppId, seed, a1, a2);
        for (let t = 0; t < 60 * 10 && sim.phase === PHASES.FIGHT; t++) {
          sim.step(FIXED_DT);
        }
        return {
          x: b1.x,
          y: b1.y,
          hp: b1.hp,
          angle: b1.angle,
          roundTime: sim.roundTime,
          winner: sim.roundWinner,
        };
      };

      const rA1 = runOnce(3300 + idx, 0.35, -2.7);
      const rA2 = runOnce(3300 + idx, 0.35, -2.7);
      assert(
        rA1.x === rA2.x && rA1.y === rA2.y && rA1.hp === rA2.hp && rA1.angle === rA2.angle && rA1.roundTime === rA2.roundTime,
        `${spec.id} non-deterministic replay for identical seed`
      );

      const rB = runOnce(3301 + idx, -0.85, 2.25);
      assert(
        Number.isFinite(rB.x) && Number.isFinite(rB.y) && Number.isFinite(rB.hp) && Number.isFinite(rB.angle),
        `${spec.id} produced non-finite state on alternate angle`
      );
    });

    // Check 5: Balance tuning, AI aim & progression mastery compatibility
    runTest(results, `${prefix}-05`, `${spec.id} integrates with BALANCE_TUNING, chooseBotAimAngle & progression mastery`, () => {
      const def = assertBallExists(spec.id);
      const tuning = getBallTuning(spec.id);
      assert(BALANCE_TUNING[spec.id], `Missing explicit BALANCE_TUNING entry for '${spec.id}'`);
      const { sim, b1, b2 } = spawnDuel(spec.id, oppId, 4100 + idx);
      const expectedMaxHp = Math.max(10, Math.round(def.hp * tuning.hpMult));
      assert(
        b1.maxHp === expectedMaxHp,
        `${spec.id} maxHp=${b1.maxHp} does not match tuned def.hp*hpMult=${expectedMaxHp}`
      );
      const aim = chooseBotAimAngle(b1, b2, sim.rng);
      assert(Number.isFinite(aim), `${spec.id} chooseBotAimAngle returned non-finite angle: ${aim}`);

      const prof = createDefaultProfile(createSeededRng(500 + idx));
      const progRes = recordCombatProgress(prof, {
        mode: MODES.BOT,
        usedBalls: [spec.id],
        wonRound: true,
        dmgDealt: 100,
      });
      assert(progRes.ballXpGain > 0, `${spec.id} failed to grant ball mastery XP`);
      const mastery = getBallMasteryInfo(prof, spec.id);
      assert(mastery.xp > 0, `${spec.id} mastery XP remained 0`);
    });
  });

  return {
    tier: 1,
    name: 'Feature & Contract Verification',
    results,
  };
}
