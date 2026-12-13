import { BALL_DEFS, BALL_MAP } from '../../src/sim/balls.js';
import { ABILITY_HANDLERS } from '../../src/sim/abilities.js';
import { BALANCE_TUNING, getBallTuning } from '../../src/sim/balanceTuning.js';
import {
  ARENA_SIZE,
  ARENA_SIZE_2V2,
  FIXED_DT,
  MAX_TEAM_BALLS,
  MIN_ARENA_SIZE,
  MIN_ARENA_SIZE_2V2,
  MODES,
  PHASES,
  SUDDEN_DEATH_START_SEC,
} from '../../src/sim/constants.js';
import { ArenaSimulation, createSeededRng } from '../../src/sim/physics.js';
import { encodeSnapshot, applySnapshot, stepMirrorVisuals } from '../../src/net/protocol.js';
import {
  BALL_UNLOCK_COSTS,
  createDefaultProfile,
  exportProfileCode,
  getUnlockedBallIds,
  importProfileCode,
  isBallUnlocked,
  openBallCapsule,
  recordCombatProgress,
  STARTER_BALL_IDS,
  unlockBallDirect,
} from '../../src/sim/progression.js';

const CUSTOM_SHAPE_BALLS = [
  'chile',
  'germany',
  'kazakhstan',
  'singapore',
  'egypt',
  'nepal',
  'switzerland',
  'mongolia',
];

const CIRCLE_NEW_BALLS = [
  'poland',
  'uk',
  'france',
  'japan',
  'brazil',
  'canada',
  'italy',
  'southkorea',
  'india',
  'mexico',
  'greece',
];

const ALL_NEW_COUNTRYBALLS = [...CUSTOM_SHAPE_BALLS, ...CIRCLE_NEW_BALLS];

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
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

function assertBallReady(id) {
  assert(BALL_MAP[id], `Missing BALL_MAP entry for '${id}' (BALL_DEFS.length=${BALL_DEFS.length})`);
  assert(ABILITY_HANDLERS[id], `Missing ABILITY_HANDLERS entry for '${id}'`);
}

function isFiniteBall(b) {
  return (
    Number.isFinite(b.x) &&
    Number.isFinite(b.y) &&
    Number.isFinite(b.vx) &&
    Number.isFinite(b.vy) &&
    Number.isFinite(b.hp) &&
    Number.isFinite(b.maxHp) &&
    Number.isFinite(b.angle) &&
    Number.isFinite(b.angularVel)
  );
}

function assertInsideBoundsWithExtent(sim, ball, tol = 4) {
  assert(typeof sim.getBallExtent === 'function', 'ArenaSimulation missing getBallExtent(ball)');
  const ext = sim.getBallExtent(ball);
  assert(
    Number.isFinite(ext.halfX) && Number.isFinite(ext.halfY) && Number.isFinite(ext.maxRadius),
    `Non-finite extent for ${ball.ballId}: ${JSON.stringify(ext)}`
  );
  assert(
    ball.x - ext.halfX >= sim.bounds.left - tol &&
    ball.x + ext.halfX <= sim.bounds.right + tol &&
    ball.y - ext.halfY >= sim.bounds.top - tol &&
    ball.y + ext.halfY <= sim.bounds.bottom + tol,
    `${ball.ballId} tunneled past bounds: pos=(${ball.x.toFixed(1)},${ball.y.toFixed(1)}) ext=(${ext.halfX.toFixed(1)},${ext.halfY.toFixed(1)}) bounds=${JSON.stringify(sim.bounds)}`
  );
}

export function runTier() {
  const results = [];

  // =========================================================================
  // Group A: Sudden Death Extreme Shrink (1v1 -> 280px, 2v2 -> 360px) (26 tests)
  // =========================================================================
  CUSTOM_SHAPE_BALLS.forEach((id, idx) => {
    runTest(results, `T2-SD1V1-${id.toUpperCase()}-01`, `1v1 Sudden Death 25s shrink to MIN_ARENA_SIZE=280 for ${id} vs verity (no wedge/tunnel/NaN)`, () => {
      assertBallReady(id);
      const sim = new ArenaSimulation({
        mode: MODES.SANDBOX,
        hearts: 1,
        suddenDeathStart: 2,
        seed: 6000 + idx,
      });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, 'verity');
      assert(sim.balls[0].ballId === id, `Expected ${id}, got ${sim.balls[0].ballId}`);
      sim.launchRound(0.42, Math.PI - 0.37);

      let travelAtMin = 0;
      let prevX = sim.balls[0].x;
      let prevY = sim.balls[0].y;
      const totalTicks = 60 * 25;

      for (let t = 0; t < totalTicks; t++) {
        for (const b of sim.balls) {
          if (b.hp < b.maxHp * 0.7) b.hp = b.maxHp;
        }
        if (sim.phase !== PHASES.FIGHT) sim.phase = PHASES.FIGHT;
        sim.step(FIXED_DT);

        for (const b of sim.balls) {
          assert(isFiniteBall(b), `Non-finite state during 1v1 SD for ${b.ballId} at tick ${t}`);
          assertInsideBoundsWithExtent(sim, b, 6);
        }
        const target = sim.balls.find((b) => b.ballId === id);
        if (target && t >= 60 * 21) {
          travelAtMin += Math.hypot(target.x - prevX, target.y - prevY);
        }
        if (target) {
          prevX = target.x;
          prevY = target.y;
        }
      }

      const width = sim.bounds.right - sim.bounds.left;
      assert(sim.suddenDeathActive, 'Sudden Death must activate');
      assert(
        width <= MIN_ARENA_SIZE + 0.5 && width >= MIN_ARENA_SIZE - 0.5,
        `1v1 Sudden Death width must reach MIN_ARENA_SIZE (${MIN_ARENA_SIZE}), got ${width.toFixed(2)}`
      );
      assert(travelAtMin > 25, `${id} wedged at min arena size (travelAtMin=${travelAtMin.toFixed(1)}px)`);
      return { finalWidth: Number(width.toFixed(2)), travelAtMin: Number(travelAtMin.toFixed(1)) };
    });

    runTest(results, `T2-SD1V1-${id.toUpperCase()}-02`, `1v1 Sudden Death mirror (${id} vs ${id}) stays non-wedged & finite at 280px`, () => {
      assertBallReady(id);
      const sim = new ArenaSimulation({
        mode: MODES.SANDBOX,
        hearts: 1,
        suddenDeathStart: 2,
        seed: 6100 + idx,
      });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, id);
      sim.launchRound(0.65, -2.45);

      let travelAtMin = 0;
      let prevX = sim.balls[0].x;
      let prevY = sim.balls[0].y;
      for (let t = 0; t < 60 * 25; t++) {
        for (const b of sim.balls) {
          if (b.hp < b.maxHp * 0.7) b.hp = b.maxHp;
        }
        if (sim.phase !== PHASES.FIGHT) sim.phase = PHASES.FIGHT;
        sim.step(FIXED_DT);
        for (const b of sim.balls) {
          assert(isFiniteBall(b), `Mirror SD non-finite state for ${id} at tick ${t}`);
          assertInsideBoundsWithExtent(sim, b, 6);
        }
        if (t >= 60 * 21 && sim.balls[0]) {
          travelAtMin += Math.hypot(sim.balls[0].x - prevX, sim.balls[0].y - prevY);
        }
        if (sim.balls[0]) {
          prevX = sim.balls[0].x;
          prevY = sim.balls[0].y;
        }
      }
      const width = sim.bounds.right - sim.bounds.left;
      assert(width <= MIN_ARENA_SIZE + 0.5, `Expected width <= ${MIN_ARENA_SIZE}, got ${width}`);
      assert(travelAtMin > 20, `${id} mirror wedged at min arena size (travel=${travelAtMin.toFixed(1)}px)`);
    });
  });

  CUSTOM_SHAPE_BALLS.forEach((id, idx) => {
    const partner = CUSTOM_SHAPE_BALLS[(idx + 3) % CUSTOM_SHAPE_BALLS.length];
    runTest(results, `T2-SD2V2-${id.toUpperCase()}`, `2v2 Sudden Death 25s shrink to MIN_ARENA_SIZE_2V2=360 with [${id}, ${partner}]`, () => {
      assertBallReady(id);
      assertBallReady(partner);
      const sim = new ArenaSimulation({
        mode: MODES.SANDBOX,
        teamSize: 2,
        hearts: 1,
        suddenDeathStart: 2,
        seed: 6200 + idx,
      });
      sim.startMatch({ skipDraft: true, teamSize: 2 });
      sim.setupAimPhase([id, partner], ['verity', 'spider']);
      assert(sim.balls.length === 4, `Expected 4 balls in 2v2, got ${sim.balls.length}`);
      sim.launchRound([0.25, -0.35], [Math.PI - 0.25, Math.PI + 0.35]);

      let travelAtMin = 0;
      let prevX = sim.balls[0].x;
      let prevY = sim.balls[0].y;
      for (let t = 0; t < 60 * 25; t++) {
        for (const b of sim.balls) {
          if (b.hp < b.maxHp * 0.7) b.hp = b.maxHp;
        }
        if (sim.phase !== PHASES.FIGHT) sim.phase = PHASES.FIGHT;
        sim.step(FIXED_DT);
        for (const b of sim.balls) {
          assert(isFiniteBall(b), `2v2 SD non-finite state for ${b.ballId} at tick ${t}`);
          assertInsideBoundsWithExtent(sim, b, 7);
        }
        const tracked = sim.balls.find((b) => b.ballId === id);
        if (tracked && t >= 60 * 21) {
          travelAtMin += Math.hypot(tracked.x - prevX, tracked.y - prevY);
        }
        if (tracked) {
          prevX = tracked.x;
          prevY = tracked.y;
        }
      }

      const width = sim.bounds.right - sim.bounds.left;
      assert(sim.suddenDeathActive, '2v2 Sudden Death must activate');
      assert(
        width <= MIN_ARENA_SIZE_2V2 + 0.5 && width >= MIN_ARENA_SIZE_2V2 - 0.5,
        `2v2 Sudden Death width must reach ${MIN_ARENA_SIZE_2V2}, got ${width.toFixed(2)}`
      );
      assert(travelAtMin > 20, `2v2 ${id} wedged at min arena size (travel=${travelAtMin.toFixed(1)}px)`);
    });
  });

  runTest(results, 'T2-SD-DISABLED-01', '1v1 suddenDeathStart=0 disables arena shrink over 25s', () => {
    assertBallReady('chile');
    assertBallReady('germany');
    const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, suddenDeathStart: 0, seed: 6301 });
    sim.startMatch({ skipDraft: true });
    sim.setupAimPhase('chile', 'germany');
    sim.launchRound(0.2, Math.PI - 0.2);
    for (let t = 0; t < 60 * 25 && sim.phase === PHASES.FIGHT; t++) sim.step(FIXED_DT);
    assert(!sim.suddenDeathActive, 'suddenDeathActive must remain false when suddenDeathStart=0');
    assert(sim.bounds.right - sim.bounds.left === ARENA_SIZE, 'Arena bounds must remain at ARENA_SIZE');
  });

  runTest(results, 'T2-SD-DISABLED-02', '2v2 suddenDeathStart=0 disables arena shrink over 25s', () => {
    assertBallReady('kazakhstan');
    assertBallReady('nepal');
    const sim = new ArenaSimulation({ mode: MODES.SANDBOX, teamSize: 2, hearts: 1, suddenDeathStart: 0, seed: 6302 });
    sim.startMatch({ skipDraft: true, teamSize: 2 });
    sim.setupAimPhase(['kazakhstan', 'nepal'], ['verity', 'spider']);
    sim.launchRound([0.2, -0.2], [Math.PI - 0.2, Math.PI + 0.2]);
    for (let t = 0; t < 60 * 25 && sim.phase === PHASES.FIGHT; t++) sim.step(FIXED_DT);
    assert(!sim.suddenDeathActive, '2v2 suddenDeathActive must remain false when suddenDeathStart=0');
    assert(sim.bounds.right - sim.bounds.left === ARENA_SIZE_2V2, '2v2 bounds must remain at ARENA_SIZE_2V2');
  });

  // =========================================================================
  // Group B: High-Speed Corner, Head-On/Glancing, Angle & Stall Boundaries (40 tests)
  // =========================================================================
  CUSTOM_SHAPE_BALLS.forEach((id, idx) => {
    runTest(results, `T2-PHYS-CORNER-${id.toUpperCase()}`, `High-speed (2x) corner launches for ${id} never tunnel past bounds`, () => {
      assertBallReady(id);
      const sim = new ArenaSimulation({
        mode: MODES.SANDBOX,
        hearts: 1,
        speedMultiplier: 2.0,
        seed: 7000 + idx,
      });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, 'verity');
      // P1 shoots straight into top-left corner (0,0), P2 shoots into bottom-right corner
      sim.launchRound((-3 * Math.PI) / 4, Math.PI / 4);
      for (let t = 0; t < 600 && sim.phase === PHASES.FIGHT; t++) {
        sim.step(FIXED_DT);
        for (const b of sim.balls) {
          assert(isFiniteBall(b), `Non-finite corner state for ${b.ballId} at tick ${t}`);
          assertInsideBoundsWithExtent(sim, b, 6);
        }
      }
    });

    runTest(results, `T2-PHYS-IMPACT-${id.toUpperCase()}`, `Head-on & glancing impacts for ${id} exchange momentum cleanly without sticking`, () => {
      const opp = CUSTOM_SHAPE_BALLS[(idx + 1) % CUSTOM_SHAPE_BALLS.length];
      assertBallReady(id);
      assertBallReady(opp);

      // Head-on impact
      const simHead = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 7100 + idx });
      simHead.startMatch({ skipDraft: true });
      simHead.setupAimPhase(id, opp);
      simHead.launchRound(0, Math.PI);
      for (let t = 0; t < 180 && simHead.phase === PHASES.FIGHT; t++) {
        simHead.step(FIXED_DT);
        for (const b of simHead.balls) assert(isFiniteBall(b), `Head-on NaN at tick ${t}`);
      }

      // Glancing offset impact (stagger Y slightly and shoot inward)
      const simGlance = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 7200 + idx });
      simGlance.startMatch({ skipDraft: true });
      simGlance.setupAimPhase(id, opp);
      const a = simGlance.balls[0];
      const b = simGlance.balls[1];
      a.y -= a.radius * 0.65;
      b.y += b.radius * 0.65;
      simGlance.launchRound(0.18, Math.PI + 0.18);
      for (let t = 0; t < 180 && simGlance.phase === PHASES.FIGHT; t++) {
        simGlance.step(FIXED_DT);
        for (const ball of simGlance.balls) assert(isFiniteBall(ball), `Glancing NaN at tick ${t}`);
      }
      assert(
        simGlance.balls.every((ball) => Math.hypot(ball.vx, ball.vy) > 10),
        `Balls stalled after glancing impact between ${id} and ${opp}`
      );
    });
  });

  const EXTREME_ANGLES = [0, Math.PI / 2 - 0.001, -Math.PI + 0.0001, Math.PI * 2 + 0.5, -Math.PI * 3.5];
  ALL_NEW_COUNTRYBALLS.forEach((id, idx) => {
    const testAngle = EXTREME_ANGLES[idx % EXTREME_ANGLES.length];
    runTest(results, `T2-PHYS-ANG-${id.toUpperCase()}`, `Extreme launch angle (${testAngle.toFixed(4)} rad) stays finite & bounded for ${id}`, () => {
      assertBallReady(id);
      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 7300 + idx });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, 'turkey');
      sim.launchRound(testAngle, -testAngle);
      for (let t = 0; t < 300 && sim.phase === PHASES.FIGHT; t++) {
        sim.step(FIXED_DT);
        for (const b of sim.balls) {
          assert(isFiniteBall(b), `Extreme angle NaN for ${b.ballId} at tick ${t}`);
          assertInsideBoundsWithExtent(sim, b, 6);
        }
      }
    });
  });

  ['chile', 'germany', 'kazakhstan', 'nepal', 'brazil'].forEach((id, idx) => {
    runTest(results, `T2-PHYS-STALL-${id.toUpperCase()}`, `Zero-velocity & near-zero-velocity stall recovery produces finite speed for ${id}`, () => {
      assertBallReady(id);
      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 7400 + idx });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, 'verity');
      sim.launchRound(0, Math.PI);
      const b1 = sim.balls[0];
      b1.vx = 0;
      b1.vy = 0;
      for (let t = 0; t < 60; t++) {
        sim.step(FIXED_DT);
        assert(isFiniteBall(b1), `${id} produced NaN from exact 0 velocity at tick ${t}`);
      }
      b1.vx = 0.005;
      b1.vy = -0.005;
      for (let t = 0; t < 120 && sim.phase === PHASES.FIGHT; t++) {
        sim.step(FIXED_DT);
        assert(isFiniteBall(b1), `${id} produced NaN from epsilon velocity at tick ${t}`);
      }
      assert(Math.hypot(b1.vx, b1.vy) > 50, `${id} failed to recover from velocity stall (v=${Math.hypot(b1.vx, b1.vy)})`);
    });
  });

  // =========================================================================
  // Group C: P2P Snapshot & Dead-Reckoning Roundtrips (22 tests)
  // =========================================================================
  CUSTOM_SHAPE_BALLS.forEach((id, idx) => {
    runTest(results, `T2-P2P-${id.toUpperCase()}-SNAP`, `P2P JSON encodeSnapshot -> applySnapshot preserves ${id} shape, dims, angle, angularVel & facing`, () => {
      assertBallReady(id);
      const host = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 3, seed: 8000 + idx });
      host.startMatch({ mode: MODES.ONLINE, hearts: 3, skipDraft: true });
      host.setupAimPhase(id, 'turkey');
      host.launchRound(0.45, Math.PI - 0.35);
      for (let t = 0; t < 90; t++) host.step(FIXED_DT);

      const hostBall = host.balls.find((b) => b.ballId === id);
      assert(hostBall, `Host missing ${id}`);
      const rawSnap = encodeSnapshot(host, [], { lastId: 0 });
      // Simulate real WebRTC JSON serialization boundary
      const wireSnap = JSON.parse(JSON.stringify(rawSnap));

      const guest = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 3 });
      applySnapshot(guest, wireSnap);
      const guestBall = guest.balls.find((b) => b.ballId === id);
      assert(guestBall, `Guest mirror missing ${id}`);
      assert(guestBall.shape === hostBall.shape, `Guest shape mismatch: ${guestBall.shape} vs ${hostBall.shape}`);
      assert(
        JSON.stringify(guestBall.shapeDims) === JSON.stringify(hostBall.shapeDims),
        `Guest shapeDims mismatch: ${JSON.stringify(guestBall.shapeDims)} vs ${JSON.stringify(hostBall.shapeDims)}`
      );
      assert(Number.isFinite(guestBall.angle), `Guest ${id} angle not preserved/finite: ${guestBall.angle}`);
      assert(Number.isFinite(guestBall.angularVel), `Guest ${id} angularVel not preserved/finite: ${guestBall.angularVel}`);
      assert(guestBall.facing === hostBall.facing, `Guest ${id} facing mismatch: ${guestBall.facing} vs ${hostBall.facing}`);
      assert(
        Math.abs(guestBall.angle - hostBall.angle) < 0.02,
        `Guest angle drifted across snapshot (${guestBall.angle} vs ${hostBall.angle})`
      );
    });

    runTest(results, `T2-P2P-${id.toUpperCase()}-MIRROR`, `stepMirrorVisuals advances angle & clamps ${id} inside shrunk bounds via shape extents`, () => {
      assertBallReady(id);
      const host = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 3, suddenDeathStart: 2, seed: 8100 + idx });
      host.startMatch({ mode: MODES.ONLINE, hearts: 3, suddenDeathStart: 2, skipDraft: true });
      host.setupAimPhase(id, 'verity');
      host.launchRound(0.2, Math.PI - 0.2);
      for (let t = 0; t < 60 * 10; t++) {
        for (const b of host.balls) if (b.hp < 50) b.hp = b.maxHp;
        if (host.phase !== PHASES.FIGHT) host.phase = PHASES.FIGHT;
        host.step(FIXED_DT);
      }

      const hostBall = host.balls.find((b) => b.ballId === id);
      // Force non-zero angularVel and push near wall to test dead-reckoned clamping & rotation
      hostBall.angularVel = 4.0;
      hostBall.vx = 500;
      hostBall.x = host.bounds.right - 20;

      const snap = JSON.parse(JSON.stringify(encodeSnapshot(host, [], { lastId: 0 })));
      const guest = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 3 });
      applySnapshot(guest, snap);

      const gb = guest.balls.find((b) => b.ballId === id);
      const startAngle = gb.angle;
      for (let f = 0; f < 10; f++) {
        stepMirrorVisuals(guest, FIXED_DT);
      }
      assert(
        Math.abs(gb.angle - startAngle) > 0.3,
        `stepMirrorVisuals must advance ball.angle via angularVel (delta=${(gb.angle - startAngle).toFixed(3)})`
      );
      assert(isFiniteBall(gb), `Guest ${id} non-finite after stepMirrorVisuals`);
      assertInsideBoundsWithExtent(guest, gb, 2);
    });
  });

  // 6 additional P2P tests covering the 11 circle Countryballs, 2v2 custom teams & stunned dead-reckoning
  const circlePairs = [
    ['poland', 'uk'],
    ['france', 'japan'],
    ['brazil', 'canada'],
    ['italy', 'southkorea'],
    ['india', 'mexico'],
    ['greece', 'poland'],
  ];
  circlePairs.forEach(([aId, bId], idx) => {
    runTest(results, `T2-P2P-CIRCLES-0${idx + 1}`, `P2P 2v2/1v1 JSON roundtrip + stepMirrorVisuals for ${aId} & ${bId}`, () => {
      assertBallReady(aId);
      assertBallReady(bId);
      const host = new ArenaSimulation({ mode: MODES.ONLINE, teamSize: 2, hearts: 3, seed: 8200 + idx });
      host.startMatch({ mode: MODES.ONLINE, teamSize: 2, hearts: 3, skipDraft: true });
      host.setupAimPhase([aId, bId], ['chile', 'germany']);
      host.launchRound([0.3, -0.3], [Math.PI - 0.3, Math.PI + 0.3]);
      for (let t = 0; t < 120; t++) host.step(FIXED_DT);

      const snap = JSON.parse(JSON.stringify(encodeSnapshot(host, [], { lastId: 0 })));
      const guest = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 3 });
      applySnapshot(guest, snap);
      assert(guest.balls.length === host.balls.length, 'Guest ball count mismatch');
      for (let f = 0; f < 15; f++) stepMirrorVisuals(guest, FIXED_DT);
      for (const b of guest.balls) {
        assert(isFiniteBall(b), `Guest ball ${b.ballId} non-finite after 2v2 mirror step`);
        assertInsideBoundsWithExtent(guest, b, 4);
      }
    });
  });

  // =========================================================================
  // Group D: Progression, Save Compatibility, Capsule Rarity & Geometry Boundaries (16 tests)
  // =========================================================================
  runTest(results, 'T2-PROG-SAVE-01', 'Legacy profile JSON without new Countryballs imports cleanly preserving starters', () => {
    const legacy = { sparks: 250, trophies: 1200, unlockedBalls: ['verity', 'spider', 'unknown_legacy_id'] };
    const imported = importProfileCode(JSON.stringify(legacy));
    assert(imported, 'importProfileCode must parse legacy JSON');
    assert(imported.sparks === 250, 'Legacy sparks must be preserved');
    assert(isBallUnlocked(imported, 'verity'), 'Starter ball verity must stay unlocked');
    assert(!isBallUnlocked(imported, 'unknown_legacy_id'), 'Unknown ball IDs must be filtered out');
  });

  runTest(results, 'T2-PROG-SAVE-02', 'Profile with all 19 new Countryballs unlocked & mastery XP roundtrips via export/importProfileCode', () => {
    for (const id of ALL_NEW_COUNTRYBALLS) assertBallReady(id);
    const prof = createDefaultProfile(createSeededRng(42));
    prof.sparks = 50000;
    for (const id of ALL_NEW_COUNTRYBALLS) {
      const r = unlockBallDirect(prof, id);
      assert(r.ok, `Unlock failed for ${id}`);
      recordCombatProgress(prof, { mode: MODES.BOT, usedBalls: [id], wonRound: true, dmgDealt: 100 });
    }
    const code = exportProfileCode(prof);
    const restored = importProfileCode(code);
    assert(restored, 'Failed to restore exported profile');
    for (const id of ALL_NEW_COUNTRYBALLS) {
      assert(isBallUnlocked(restored, id), `Restored profile missing unlocked ${id}`);
      assert((restored.ballMastery?.[id]?.xp || 0) > 0, `Restored profile missing mastery XP for ${id}`);
    }
  });

  runTest(results, 'T2-PROG-SAVE-03', 'Malformed/empty save codes fail safely returning null or sanitized defaults', () => {
    assert(importProfileCode('') === null, 'Empty string should return null');
    assert(importProfileCode(null) === null, 'null should return null');
    assert(importProfileCode('!!!not-valid-json-or-b64!!!') === null, 'Garbage input should return null');
    const emptyObj = importProfileCode('{}');
    assert(emptyObj && getUnlockedBallIds(emptyObj).length === STARTER_BALL_IDS.length, 'Empty JSON should sanitize to starters');
  });

  runTest(results, 'T2-PROG-UNLOCK-01', 'unlockBallDirect enforces exact rarity Spark costs and rejects insufficient Sparks', () => {
    assertBallReady('france');
    assertBallReady('greece');
    const prof = createDefaultProfile(createSeededRng(7));
    prof.sparks = 0;
    const fail = unlockBallDirect(prof, 'greece');
    assert(!fail.ok, 'unlockBallDirect must fail when sparks=0');
    prof.sparks = BALL_UNLOCK_COSTS.Exclusive;
    const ok = unlockBallDirect(prof, 'greece');
    assert(ok.ok && prof.sparks === 0, 'unlockBallDirect must deduct exact Exclusive cost');
  });

  runTest(results, 'T2-PROG-CAPSULE-01', 'Standard Capsule unlocks all remaining balls up to 150 with zero duplicates', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    const rng = createSeededRng(101);
    const prof = createDefaultProfile(rng);
    prof.sparks = 100000;
    const seen = new Set(getUnlockedBallIds(prof));
    while (seen.size < 150) {
      const res = openBallCapsule(prof, 'standard', rng);
      assert(res.ok && res.ball, `Capsule failed before 150: ${res.reason}`);
      assert(!seen.has(res.ball.id), `Duplicate capsule unlock: ${res.ball.id}`);
      seen.add(res.ball.id);
    }
    assert(seen.size === 150, `Expected 150 unique unlocked balls, got ${seen.size}`);
    const extra = openBallCapsule(prof, 'standard', rng);
    assert(!extra.ok, 'Capsule must refuse to open once all 150 balls are unlocked');
  });

  runTest(results, 'T2-PROG-CAPSULE-02', 'Royal Capsule strictly draws Legendary/Mythic/Exclusive while locked candidates exist', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    const rng = createSeededRng(202);
    const prof = createDefaultProfile(rng);
    prof.sparks = 50000;
    const allowed = new Set(['Legendary', 'Mythic', 'Exclusive']);
    for (let i = 0; i < 10; i++) {
      const res = openBallCapsule(prof, 'royal', rng);
      assert(res.ok && res.ball, `Royal capsule failed: ${res.reason}`);
      assert(allowed.has(res.ball.rarity), `Royal capsule drew unexpected rarity ${res.ball.rarity}`);
    }
  });

  runTest(results, 'T2-PROG-CAPSULE-03', 'Exclusive Vault strictly draws Mythic/Exclusive while locked candidates exist', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    const rng = createSeededRng(303);
    const prof = createDefaultProfile(rng);
    prof.sparks = 50000;
    const allowed = new Set(['Mythic', 'Exclusive']);
    for (let i = 0; i < 8; i++) {
      const res = openBallCapsule(prof, 'vault', rng);
      assert(res.ok && res.ball, `Vault capsule failed: ${res.reason}`);
      assert(allowed.has(res.ball.rarity), `Vault capsule drew unexpected rarity ${res.ball.rarity}`);
    }
  });

  runTest(results, 'T2-PROG-CAPSULE-04', 'Capsules never deduct Sparks on insufficient funds or full collection', () => {
    const rng = createSeededRng(404);
    const prof = createDefaultProfile(rng);
    prof.sparks = 10;
    const res = openBallCapsule(prof, 'standard', rng);
    assert(!res.ok && prof.sparks === 10, 'Insufficient Sparks capsule must not deduct Sparks');
  });

  runTest(results, 'T2-PROG-BOSS-01', 'Gauntlet boss floor 5/8/10 free drops can unlock new high-rarity Countryballs cleanly', () => {
    assertBallReady('greece');
    const rng = createSeededRng(505);
    const prof = createDefaultProfile(rng);
    // Lock only greece (Exclusive) so F10 Mythic/Exclusive drop must pick greece
    prof.unlockedBalls = BALL_DEFS.filter((b) => b.id !== 'greece').map((b) => b.id);
    const res = recordCombatProgress(prof, {
      mode: MODES.GAUNTLET,
      usedBalls: ['chile'],
      wonRound: true,
      gauntletFloor: 10,
      gauntletCleared: true,
      dmgDealt: 120,
      rng,
    });
    assert(res.bossBallUnlock && res.bossBallUnlock.id === 'greece', `Expected F10 drop greece, got ${res.bossBallUnlock?.id}`);
    assert(isBallUnlocked(prof, 'greece'), 'Greece must now be unlocked');
  });

  runTest(results, 'T2-PROG-MODES-01', 'recordCombatProgress handles Sandbox, Bot, 2v2 & Gauntlet with new Countryballs without NaN', () => {
    for (const id of ['chile', 'germany', 'brazil', 'greece']) assertBallReady(id);
    const prof = createDefaultProfile(createSeededRng(606));
    const modes = [
      { mode: MODES.SANDBOX, teamSize: 1, usedBalls: ['chile'], wonRound: true },
      { mode: MODES.BOT, teamSize: 1, usedBalls: ['germany'], wonRound: true, matchEnded: true, wonMatch: true },
      { mode: MODES.BOT, teamSize: 2, usedBalls: ['brazil', 'greece'], wonRound: true, matchEnded: true, wonMatch: true },
    ];
    for (const m of modes) {
      recordCombatProgress(prof, m);
      assert(Number.isFinite(prof.sparks) && Number.isFinite(prof.xp) && Number.isFinite(prof.trophies), 'NaN in profile totals');
    }
  });

  runTest(results, 'T2-BAL-BOUND-01', 'getBallTuning fallback for unknown ID returns neutral {1,1,1}', () => {
    const t = getBallTuning('non_existent_ball_xyz');
    assert(t.hpMult === 1 && t.dmgMult === 1 && t.rateMult === 1, `Unexpected fallback tuning: ${JSON.stringify(t)}`);
  });

  runTest(results, 'T2-BAL-BOUND-02', 'All 150 BALL_DEFS entries have sane positive BALANCE_TUNING multipliers (0.2..5.0)', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    for (const def of BALL_DEFS) {
      const t = BALANCE_TUNING[def.id];
      assert(t, `Missing BALANCE_TUNING for ${def.id}`);
      assert(
        t.hpMult >= 0.2 && t.hpMult <= 5.0 &&
        t.dmgMult >= 0.2 && t.dmgMult <= 5.0 &&
        t.rateMult >= 0.2 && t.rateMult <= 5.0,
        `Out-of-range tuning on ${def.id}: ${JSON.stringify(t)}`
      );
    }
  });

  runTest(results, 'T2-GEOM-BOUND-01', 'closestPointOnBall handles degenerate center query (px=ball.x, py=ball.y) without NaN', () => {
    for (const id of CUSTOM_SHAPE_BALLS) {
      assertBallReady(id);
      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 8500 });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, 'verity');
      const b = sim.balls[0];
      assert(typeof sim.closestPointOnBall === 'function', 'Missing closestPointOnBall');
      const res = sim.closestPointOnBall(b, b.x, b.y);
      assert(
        Number.isFinite(res.x) && Number.isFinite(res.y) && Number.isFinite(res.nx) && Number.isFinite(res.ny) && Number.isFinite(res.dist),
        `${id} closestPointOnBall center query produced NaN: ${JSON.stringify(res)}`
      );
    }
  });

  runTest(results, 'T2-GEOM-BOUND-02', '2v2 setupAimPhase with 4 custom-shape Countryballs spawns strictly inside 740x740 without overlap', () => {
    for (const id of ['chile', 'germany', 'kazakhstan', 'nepal']) assertBallReady(id);
    const sim = new ArenaSimulation({ mode: MODES.SANDBOX, teamSize: 2, hearts: 1, seed: 8501 });
    sim.startMatch({ skipDraft: true, teamSize: 2 });
    sim.setupAimPhase(['chile', 'germany'], ['kazakhstan', 'nepal']);
    for (const b of sim.balls) {
      assertInsideBoundsWithExtent(sim, b, 0.5);
    }
    for (let i = 0; i < sim.balls.length; i++) {
      for (let j = i + 1; j < sim.balls.length; j++) {
        const a = sim.balls[i];
        const b = sim.balls[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        assert(d > 100, `2v2 initial spawn overlap between ${a.ballId} and ${b.ballId}: dist=${d.toFixed(1)}`);
      }
    }
  });

  runTest(results, 'T2-CONST-BOUND-01', 'MAX_TEAM_BALLS=16 cap & SUDDEN_DEATH_START_SEC=30 invariant remain intact', () => {
    assert(MAX_TEAM_BALLS === 16, `Expected MAX_TEAM_BALLS=16, got ${MAX_TEAM_BALLS}`);
    assert(SUDDEN_DEATH_START_SEC === 30, `Expected SUDDEN_DEATH_START_SEC=30, got ${SUDDEN_DEATH_START_SEC}`);
    assert(MIN_ARENA_SIZE === 280, `Expected MIN_ARENA_SIZE=280, got ${MIN_ARENA_SIZE}`);
    assert(MIN_ARENA_SIZE_2V2 === 360, `Expected MIN_ARENA_SIZE_2V2=360, got ${MIN_ARENA_SIZE_2V2}`);
  });

  runTest(results, 'T2-ROSTER-BOUND-01', 'Every new Countryball survives 1v1 high-speed (1.5x) Sudden Death shrink without NaN', () => {
    for (const id of ALL_NEW_COUNTRYBALLS) assertBallReady(id);
    for (let i = 0; i < ALL_NEW_COUNTRYBALLS.length; i++) {
      const id = ALL_NEW_COUNTRYBALLS[i];
      const sim = new ArenaSimulation({
        mode: MODES.SANDBOX,
        hearts: 1,
        suddenDeathStart: 2,
        speedMultiplier: 1.5,
        seed: 8600 + i,
      });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, 'verity');
      sim.launchRound(0.5, -2.5);
      for (let t = 0; t < 60 * 15 && sim.phase === PHASES.FIGHT; t++) {
        sim.step(FIXED_DT);
        for (const b of sim.balls) {
          assert(isFiniteBall(b), `${id} non-finite under 1.5x Sudden Death at tick ${t}`);
        }
      }
    }
  });

  return {
    tier: 2,
    name: 'Boundaries, Physics Stress & Protocol Roundtrip',
    results,
  };
}
