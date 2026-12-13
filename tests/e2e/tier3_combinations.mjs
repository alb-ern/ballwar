import Gio from 'gi://Gio';
import { BALL_DEFS, BALL_MAP } from '../../src/sim/balls.js';
import { getBallTuning } from '../../src/sim/balanceTuning.js';
import {
  ARENA_SIZE,
  ARENA_SIZE_2V2,
  FIXED_DT,
  MIN_ARENA_SIZE_2V2,
  MODES,
  PHASES,
  SUDDEN_DEATH_START_SEC,
} from '../../src/sim/constants.js';
import { ArenaSimulation, createSeededRng } from '../../src/sim/physics.js';
import { chooseBotAimAngle } from '../../src/sim/ai.js';
import { encodeSnapshot, applySnapshot, stepMirrorVisuals } from '../../src/net/protocol.js';
import {
  createDefaultProfile,
  getBallMasteryInfo,
  getLockedBallDefs,
  getUnlockedBallIds,
  isBallUnlocked,
  openBallCapsule,
  recordCombatProgress,
  unlockBallDirect,
} from '../../src/sim/progression.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function expectedBaseHp(id, scale = 1) {
  const def = requireBallExists(id);
  const tuning = getBallTuning(id);
  const raw = Math.max(10, Math.round(def.hp * (tuning.hpMult ?? 1)));
  return scale === 1 ? raw : Math.max(10, Math.round(raw * scale));
}

function requireBallExists(id) {
  assert(Boolean(BALL_MAP[id]), `Missing ball definition in BALL_MAP: '${id}'`);
  return BALL_MAP[id];
}

function assertFiniteBallState(ball, context) {
  assert(Number.isFinite(ball.x) && Number.isFinite(ball.y), `${context}: non-finite position (${ball.x}, ${ball.y}) on ${ball.ballId}`);
  assert(Number.isFinite(ball.vx) && Number.isFinite(ball.vy), `${context}: non-finite velocity (${ball.vx}, ${ball.vy}) on ${ball.ballId}`);
  assert(Number.isFinite(ball.hp) && Number.isFinite(ball.maxHp), `${context}: non-finite hp (${ball.hp}/${ball.maxHp}) on ${ball.ballId}`);
  assert(Number.isFinite(ball.angle ?? 0), `${context}: non-finite angle (${ball.angle}) on ${ball.ballId}`);
  assert(Number.isFinite(ball.angularVel ?? 0), `${context}: non-finite angularVel (${ball.angularVel}) on ${ball.ballId}`);
}

function assertBallsInsideBounds(sim, context) {
  const b = sim.bounds;
  for (const ball of sim.balls) {
    if (ball.hp <= 0) continue;
    assertFiniteBallState(ball, context);
    const tol = 3.5;
    if (typeof sim.getBallExtent === 'function') {
      const ext = sim.getBallExtent(ball);
      assert(ball.x - ext.halfX >= b.left - tol && ball.x + ext.halfX <= b.right + tol,
        `${context}: ${ball.ballId} x-extent [${(ball.x - ext.halfX).toFixed(1)}, ${(ball.x + ext.halfX).toFixed(1)}] outside [${b.left.toFixed(1)}, ${b.right.toFixed(1)}]`);
      assert(ball.y - ext.halfY >= b.top - tol && ball.y + ext.halfY <= b.bottom + tol,
        `${context}: ${ball.ballId} y-extent [${(ball.y - ext.halfY).toFixed(1)}, ${(ball.y + ext.halfY).toFixed(1)}] outside [${b.top.toFixed(1)}, ${b.bottom.toFixed(1)}]`);
    } else {
      assert(ball.x >= b.left - tol && ball.x <= b.right + tol && ball.y >= b.top - tol && ball.y <= b.bottom + tol,
        `${context}: ${ball.ballId} center (${ball.x}, ${ball.y}) outside bounds`);
    }
  }
}

function runDuel(id1, id2, opts = {}) {
  requireBallExists(id1);
  requireBallExists(id2);
  const seconds = opts.seconds ?? 15;
  const seed = opts.seed ?? 4201;
  const sim = new ArenaSimulation({
    mode: opts.mode ?? MODES.SANDBOX,
    hearts: 1,
    suddenDeathStart: opts.suddenDeathStart ?? SUDDEN_DEATH_START_SEC,
    seed,
    headless: opts.headless ?? true,
    teamRelics: opts.teamRelics,
    runRelics: opts.runRelics,
    bossHpScale: opts.bossHpScale,
    bossDmgScale: opts.bossDmgScale,
  });
  sim.startMatch({
    mode: opts.mode ?? MODES.SANDBOX,
    hearts: 1,
    suddenDeathStart: opts.suddenDeathStart ?? SUDDEN_DEATH_START_SEC,
    skipDraft: true,
    teamRelics: opts.teamRelics,
    runRelics: opts.runRelics,
    bossHpScale: opts.bossHpScale,
    bossDmgScale: opts.bossDmgScale,
  });
  sim.setupAimPhase(id1, id2);
  assert(sim.balls[0].ballId === id1 && sim.balls[1].ballId === id2, `Setup mismatch: got ${sim.balls[0].ballId} vs ${sim.balls[1].ballId}`);

  sim.launchRound(
    chooseBotAimAngle(sim.balls[0], sim.balls[1], sim.rng),
    chooseBotAimAngle(sim.balls[1], sim.balls[0], sim.rng)
  );

  let maxAngleDelta = 0;
  const initAngles = new Map(sim.balls.map((b) => [b.id, b.angle ?? 0]));
  let maxEntities = 0;

  const ticks = Math.round(60 * seconds);
  for (let t = 0; t < ticks && sim.phase === PHASES.FIGHT; t++) {
    if (opts.keepAlive) {
      for (const b of sim.balls) {
        if (b.hp < b.maxHp * 0.4) b.hp = b.maxHp;
      }
    }
    sim.step(FIXED_DT);
    assertBallsInsideBounds(sim, `${id1} vs ${id2} tick=${t}`);
    maxEntities = Math.max(maxEntities, sim.balls.length + sim.projectiles.length + sim.hazards.length + sim.helpers.length);
    assert(sim.projectiles.length < 250 && sim.hazards.length < 150 && sim.helpers.length < 60,
      `${id1} vs ${id2}: entity cap runaway (proj=${sim.projectiles.length}, haz=${sim.hazards.length}, help=${sim.helpers.length})`);
    for (const b of sim.balls) {
      if (initAngles.has(b.id)) {
        maxAngleDelta = Math.max(maxAngleDelta, Math.abs((b.angle ?? 0) - initAngles.get(b.id)));
      }
    }
    if (opts.onTick) opts.onTick(sim, t);
  }

  return {
    sim,
    metrics: {
      roundTime: Number(sim.roundTime.toFixed(2)),
      winner: sim.roundWinner,
      dmgP1: sim.roundStats.dmgDealt[1],
      dmgP2: sim.roundStats.dmgDealt[2],
      maxEntities,
      maxAngleDelta: Number(maxAngleDelta.toFixed(3)),
    },
  };
}

function run2v2Duel(team1, team2, opts = {}) {
  for (const id of [...team1, ...team2]) requireBallExists(id);
  const seconds = opts.seconds ?? 20;
  const sim = new ArenaSimulation({
    mode: MODES.SANDBOX,
    teamSize: 2,
    hearts: 1,
    suddenDeathStart: opts.suddenDeathStart ?? 10,
    seed: opts.seed ?? 5201,
    headless: true,
  });
  sim.startMatch({ skipDraft: true, teamSize: 2, hearts: 1, suddenDeathStart: opts.suddenDeathStart ?? 10 });
  sim.setupAimPhase(team1, team2);
  assert(sim.arenaSize === ARENA_SIZE_2V2 && ARENA_SIZE_2V2 === 740, `Expected 740 arenaSize, got ${sim.arenaSize}`);
  assert(sim.balls.length === 4, `Expected 4 balls in 2v2, got ${sim.balls.length}`);

  const pickAngles = (owner) => {
    const mine = sim.balls.filter((b) => b.owner === owner);
    const foes = sim.balls.filter((b) => b.owner !== owner);
    return mine.map((b, idx) => chooseBotAimAngle(b, foes[idx % foes.length] || foes[0], sim.rng));
  };
  sim.launchRound(pickAngles(1), pickAngles(2));

  let maxEntities = 0;
  const ticks = Math.round(60 * seconds);
  for (let t = 0; t < ticks && sim.phase === PHASES.FIGHT; t++) {
    sim.step(FIXED_DT);
    assertBallsInsideBounds(sim, `2v2 ${team1.join('+')} vs ${team2.join('+')} tick=${t}`);
    maxEntities = Math.max(maxEntities, sim.balls.length + sim.projectiles.length + sim.hazards.length + sim.helpers.length);
    assert(sim.projectiles.length < 300 && sim.hazards.length < 180 && sim.helpers.length < 80,
      `2v2 entity cap runaway (proj=${sim.projectiles.length}, haz=${sim.hazards.length}, help=${sim.helpers.length})`);
  }

  return {
    sim,
    metrics: {
      roundTime: Number(sim.roundTime.toFixed(2)),
      winner: sim.roundWinner,
      dmgP1: sim.roundStats.dmgDealt[1],
      dmgP2: sim.roundStats.dmgDealt[2],
      maxEntities,
      finalWidth: Number((sim.bounds.right - sim.bounds.left).toFixed(1)),
    },
  };
}

export function runTier() {
  const results = [];
  const runCase = (id, name, fn) => {
    try {
      const metrics = fn() || {};
      results.push({ id, name, passed: true, metrics });
    } catch (err) {
      results.push({ id, name, passed: false, error: err?.message || String(err) });
    }
  };

  // ==================== 1. CUSTOM-SHAPE VS CUSTOM-SHAPE MATCHUPS ====================
  runCase('T3-01', 'Custom-shape pairwise: chile (capsule) vs germany (vehicle car)', () => {
    const { sim, metrics } = runDuel('chile', 'germany', { seconds: 18, seed: 3001 });
    assert(BALL_MAP.chile.shape === 'capsule', `Expected chile shape='capsule', got ${BALL_MAP.chile.shape}`);
    assert(BALL_MAP.germany.shape === 'vehicle', `Expected germany shape='vehicle', got ${BALL_MAP.germany.shape}`);
    assert(metrics.maxAngleDelta > 0.2, `Expected Chile/Germany to rotate/steer (delta=${metrics.maxAngleDelta})`);
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected real damage exchanged between Chile and Germany');
    assert(sim.balls.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)), 'Non-finite coords');
    return metrics;
  });

  runCase('T3-02', 'Custom-shape pairwise: kazakhstan (rect) vs singapore (triangle)', () => {
    const { metrics } = runDuel('kazakhstan', 'singapore', { seconds: 18, seed: 3002 });
    assert(BALL_MAP.kazakhstan.shape === 'rect', `Expected kazakhstan shape='rect', got ${BALL_MAP.kazakhstan.shape}`);
    assert(BALL_MAP.singapore.shape === 'triangle', `Expected singapore shape='triangle', got ${BALL_MAP.singapore.shape}`);
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected damage exchanged');
    return metrics;
  });

  runCase('T3-03', 'Custom-shape pairwise: egypt (triangle) vs nepal (nepal polygon)', () => {
    const { metrics } = runDuel('egypt', 'nepal', { seconds: 18, seed: 3003 });
    assert(BALL_MAP.egypt.shape === 'triangle', `Expected egypt shape='triangle', got ${BALL_MAP.egypt.shape}`);
    assert(BALL_MAP.nepal.shape === 'nepal', `Expected nepal shape='nepal', got ${BALL_MAP.nepal.shape}`);
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected damage exchanged');
    return metrics;
  });

  runCase('T3-04', 'Custom-shape pairwise: switzerland (square rect) vs mongolia (vehicle horse)', () => {
    const { metrics } = runDuel('switzerland', 'mongolia', { seconds: 18, seed: 3004 });
    assert(BALL_MAP.switzerland.shape === 'rect', `Expected switzerland shape='rect', got ${BALL_MAP.switzerland.shape}`);
    assert(BALL_MAP.mongolia.shape === 'vehicle', `Expected mongolia shape='vehicle', got ${BALL_MAP.mongolia.shape}`);
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected damage exchanged');
    return metrics;
  });

  runCase('T3-05', 'Custom-shape Sudden Death compression: chile (capsule) vs kazakhstan (rect)', () => {
    const { sim, metrics } = runDuel('chile', 'kazakhstan', { seconds: 24, suddenDeathStart: 4, keepAlive: true, seed: 3005 });
    assert(sim.suddenDeathActive, 'Sudden death should activate');
    assert(sim.bounds.right - sim.bounds.left < ARENA_SIZE, 'Arena should shrink');
    return { ...metrics, finalWidth: Number((sim.bounds.right - sim.bounds.left).toFixed(1)) };
  });

  runCase('T3-06', 'Dual vehicle clash: germany (car) vs mongolia (horse)', () => {
    const { metrics } = runDuel('germany', 'mongolia', { seconds: 18, seed: 3006 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected damage exchanged between vehicles');
    return metrics;
  });

  runCase('T3-07', 'Dual triangle clash: singapore vs egypt', () => {
    const { metrics } = runDuel('singapore', 'egypt', { seconds: 18, seed: 3007 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected damage exchanged between triangles');
    return metrics;
  });

  runCase('T3-08', 'Polygon vs square: nepal vs switzerland', () => {
    const { metrics } = runDuel('nepal', 'switzerland', { seconds: 18, seed: 3008 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected damage exchanged');
    return metrics;
  });

  runCase('T3-09', 'Custom-shape Sudden Death compression: chile vs nepal', () => {
    const { sim, metrics } = runDuel('chile', 'nepal', { seconds: 24, suddenDeathStart: 4, keepAlive: true, seed: 3009 });
    assert(sim.suddenDeathActive, 'Sudden death should activate');
    return { ...metrics, finalWidth: Number((sim.bounds.right - sim.bounds.left).toFixed(1)) };
  });

  runCase('T3-10', 'Vehicle vs brick: germany vs kazakhstan', () => {
    const { metrics } = runDuel('germany', 'kazakhstan', { seconds: 18, seed: 3010 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected damage exchanged');
    return metrics;
  });

  // ==================== 2. NEW VS EXISTING 6 COUNTRYBALLS ====================
  runCase('T3-11', 'Legacy Countryball interaction: israel (Iron Dome) vs mongolia (arrows)', () => {
    const { metrics } = runDuel('israel', 'mongolia', { seconds: 18, seed: 3011 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-12', 'Legacy Countryball interaction: israel vs singapore (prism)', () => {
    const { metrics } = runDuel('israel', 'singapore', { seconds: 18, seed: 3012 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-13', 'Legacy Countryball interaction: israel vs uk (salvo/mortars)', () => {
    const { metrics } = runDuel('israel', 'uk', { seconds: 18, seed: 3013 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-14', 'Legacy Countryball interaction: palestine vs france', () => {
    const { metrics } = runDuel('palestine', 'france', { seconds: 18, seed: 3014 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-15', 'Legacy Countryball interaction: turkey vs greece', () => {
    const { metrics } = runDuel('turkey', 'greece', { seconds: 18, seed: 3015 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-16', 'Legacy Countryball interaction: usa vs japan', () => {
    const { metrics } = runDuel('usa', 'japan', { seconds: 18, seed: 3016 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-17', 'Legacy Countryball interaction: china vs india', () => {
    const { metrics } = runDuel('china', 'india', { seconds: 18, seed: 3017 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-18', 'Legacy Countryball interaction: russia vs canada (chill/ice)', () => {
    const { metrics } = runDuel('russia', 'canada', { seconds: 18, seed: 3018 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-19', 'Legacy Countryball interaction: turkey vs brazil (soccer ball)', () => {
    const { metrics } = runDuel('turkey', 'brazil', { seconds: 18, seed: 3019 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  runCase('T3-20', 'Legacy Countryball interaction: usa vs poland (plunger & rocket)', () => {
    const { metrics } = runDuel('usa', 'poland', { seconds: 18, seed: 3020 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return metrics;
  });

  // ==================== 3. 2v2 MULTI-BALL COUNTRYBALL COMBINATIONS ====================
  runCase('T3-21', '2v2 740 arena: [chile, germany] vs [kazakhstan, nepal]', () => {
    const { metrics } = run2v2Duel(['chile', 'germany'], ['kazakhstan', 'nepal'], { seconds: 20, seed: 3021 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-22', '2v2 740 arena: [singapore, mongolia] vs [egypt, switzerland]', () => {
    const { metrics } = run2v2Duel(['singapore', 'mongolia'], ['egypt', 'switzerland'], { seconds: 20, seed: 3022 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-23', '2v2 entity-heavy Countryballs: [brazil, greece] vs [mexico, india]', () => {
    const { metrics } = run2v2Duel(['brazil', 'greece'], ['mexico', 'india'], { seconds: 20, seed: 3023 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-24', '2v2 zone-heavy Countryballs: [uk, italy] vs [canada, southkorea]', () => {
    const { metrics } = run2v2Duel(['uk', 'italy'], ['canada', 'southkorea'], { seconds: 20, seed: 3024 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-25', '2v2 legacy+new Countryballs: [israel, poland] vs [turkey, japan]', () => {
    const { metrics } = run2v2Duel(['israel', 'poland'], ['turkey', 'japan'], { seconds: 20, seed: 3025 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-26', '2v2 Sudden Death shrink with custom shapes: [chile, russia] vs [germany, china]', () => {
    const { sim, metrics } = run2v2Duel(['chile', 'russia'], ['germany', 'china'], { seconds: 25, suddenDeathStart: 4, seed: 3026 });
    assert(sim.suddenDeathActive, 'Sudden Death should activate in 2v2');
    assert(metrics.finalWidth >= MIN_ARENA_SIZE_2V2 - 1, `Arena shrank below MIN_ARENA_SIZE_2V2: ${metrics.finalWidth}`);
    return metrics;
  });

  // ==================== 4. PROGRESSION + GAUNTLET + RELIC INTERACTIONS ====================
  runCase('T3-27', 'Gauntlet defensive/stat relics on chile (capsule) vs germany (vehicle)', () => {
    const { sim, metrics } = runDuel('chile', 'germany', {
      mode: MODES.GAUNTLET,
      runRelics: ['titan_plating', 'overclocked', 'vampiric_walls', 'turbo_boost', 'aegis_start'],
      bossHpScale: 1.25,
      seconds: 15,
      seed: 3027,
    });
    // Check init effects on a fresh sim as well in case one died during 15s
    const checkSim = new ArenaSimulation({
      mode: MODES.GAUNTLET,
      hearts: 1,
      seed: 3027,
      runRelics: ['titan_plating', 'aegis_start'],
      bossHpScale: 1.25,
      headless: true,
    });
    checkSim.startMatch({ mode: MODES.GAUNTLET, hearts: 1, runRelics: ['titan_plating', 'aegis_start'], bossHpScale: 1.25, skipDraft: true });
    checkSim.setupAimPhase('chile', 'germany');
    checkSim.launchRound(0.2, Math.PI - 0.2);
    const p1 = checkSim.balls.find((b) => b.owner === 1);
    const boss = checkSim.balls.find((b) => b.owner === 2);
    const expectedChileHp = Math.max(25, expectedBaseHp('chile') + 10);
    const expectedBossHp = expectedBaseHp('germany', 1.25);
    assert(p1.maxHp === expectedChileHp, `Titan Plating should give Chile +10 HP (expected ${expectedChileHp}, got ${p1.maxHp})`);
    assert(boss.maxHp === expectedBossHp, `Gauntlet bossHpScale 1.25 should give ${expectedBossHp} HP (got ${boss.maxHp})`);
    assert(checkSim.dealDamage(p1, 9, 2, 'test') === 0, 'Aegis Start should block <=10 DMG on Chile');
    return { ...metrics, checkedRelicHp: p1.maxHp, bossHp: boss.maxHp };
  });

  runCase('T3-28', 'Gauntlet Second Wind & Glass Cannon on nepal / switzerland / kazakhstan / singapore', () => {
    const relics = ['glass_cannon', 'sonic_bounce', 'frost_touch', 'thorns_shell', 'second_wind'];
    const { metrics } = runDuel('nepal', 'switzerland', {
      mode: MODES.GAUNTLET,
      runRelics: relics,
      seconds: 14,
      seed: 3028,
    });
    const checkSim = new ArenaSimulation({ mode: MODES.GAUNTLET, hearts: 1, seed: 3028, runRelics: relics, headless: true });
    checkSim.startMatch({ mode: MODES.GAUNTLET, hearts: 1, runRelics: relics, skipDraft: true });
    checkSim.setupAimPhase('kazakhstan', 'singapore');
    checkSim.launchRound(0.3, Math.PI - 0.3);
    const p1 = checkSim.balls.find((b) => b.owner === 1);
    const expectedKazHp = Math.max(25, expectedBaseHp('kazakhstan') - 12);
    assert(p1.maxHp === expectedKazHp, `Glass Cannon should reduce Kazakhstan HP to ${expectedKazHp} (got ${p1.maxHp})`);
    checkSim.dealDamage(p1, 999, 2, 'lethal');
    assert(p1.hp === 10 && p1.phaseTimer > 0, `Second Wind should revive Kazakhstan at 10 HP (got hp=${p1.hp})`);
    return metrics;
  });

  runCase('T3-29', 'Projectile/summon relics (prism_splitter, overclocked, poison_trail) with mongolia & greece', () => {
    const { metrics } = runDuel('mongolia', 'greece', {
      mode: MODES.GAUNTLET,
      runRelics: ['prism_splitter', 'overclocked', 'poison_trail', 'golden_magnet'],
      seconds: 15,
      seed: 3029,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-boosted combat');
    return metrics;
  });

  runCase('T3-30', 'Sandbox symmetric teamRelics isolation on custom shapes (chile vs germany)', () => {
    requireBallExists('chile');
    requireBallExists('germany');
    const sim = new ArenaSimulation({
      mode: MODES.SANDBOX,
      hearts: 1,
      seed: 3030,
      teamRelics: { 1: ['titan_plating'], 2: ['glass_cannon'] },
      headless: true,
    });
    sim.startMatch({ mode: MODES.SANDBOX, hearts: 1, teamRelics: { 1: ['titan_plating'], 2: ['glass_cannon'] }, skipDraft: true });
    sim.setupAimPhase('chile', 'germany');
    sim.launchRound(0, Math.PI);
    const b1 = sim.balls.find((b) => b.owner === 1);
    const b2 = sim.balls.find((b) => b.owner === 2);
    const expectedP1 = Math.max(25, expectedBaseHp('chile') + 10);
    const expectedP2 = Math.max(25, expectedBaseHp('germany') - 12);
    assert(b1.maxHp === expectedP1 && b2.maxHp === expectedP2, `Expected P1=${expectedP1}, P2=${expectedP2}, got P1=${b1.maxHp}, P2=${b2.maxHp}`);
    return { p1Hp: b1.maxHp, p2Hp: b2.maxHp };
  });

  runCase('T3-31', 'Progression compatibility: unlocking & recording mastery for new Countryballs', () => {
    const newIds = ['chile', 'germany', 'kazakhstan', 'singapore', 'egypt', 'nepal', 'greece'];
    for (const id of newIds) requireBallExists(id);
    const rng = createSeededRng(3031);
    const prof = createDefaultProfile(rng);
    prof.sparks = 5000;
    const u1 = unlockBallDirect(prof, 'chile');
    const u2 = unlockBallDirect(prof, 'germany');
    assert(u1.ok && u2.ok && isBallUnlocked(prof, 'chile') && isBallUnlocked(prof, 'germany'),
      'Direct unlock should work for new Countryballs');
    const pull = openBallCapsule(prof, 'standard', rng);
    assert(pull.ok && pull.ball && isBallUnlocked(prof, pull.ball.id), 'Capsule pull should succeed with 150-ball pool');
    recordCombatProgress(prof, {
      mode: MODES.BOT,
      teamSize: 1,
      usedBalls: ['chile'],
      wonRound: true,
      matchEnded: true,
      wonMatch: true,
      dmgDealt: 100,
      wallHits: 6,
      remainingHp: 60,
    });
    const m = getBallMasteryInfo(prof, 'chile');
    assert(m.xp > 0, `Expected mastery XP > 0 for chile, got ${m.xp}`);
    return { unlockedCount: getUnlockedBallIds(prof).length, chileXp: m.xp };
  });

  // ==================== 5. NON-CIRCULAR HITBOX GEOMETRY VERIFICATION ====================
  runCase('T3-32', 'Non-circular hitbox: Chile elongated capsule registers projectile hit along major axis & misses perpendicular', () => {
    requireBallExists('chile');
    const testOrientation = (angle) => {
      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 3032, headless: true });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase('chile', 'machinegun');
      sim.launchRound(0, Math.PI);
      const chile = sim.balls[0];
      chile.x = 300;
      chile.y = 300;
      chile.vx = 0;
      chile.vy = 0;
      chile.angle = angle;
      chile.angularVel = 0;
      chile.phaseTimer = 0;
      chile.hp = 100;
      const hpBefore = chile.hp;
      // Place projectile 68px right of center (inside halfLen+capRadius=93px when horizontal, outside capRadius=21px when vertical!)
      sim.addProjectile({
        kind: 'bullet',
        owner: 2,
        x: 368,
        y: 295,
        vx: 0,
        vy: 300,
        radius: 5,
        dmg: 10,
        bouncesLeft: 0,
        ttl: 1,
      });
      for (let k = 0; k < 4; k++) sim.updateProjectiles(FIXED_DT);
      return hpBefore - chile.hp;
    };

    const dmgHorizontal = testOrientation(0);
    const dmgVertical = testOrientation(Math.PI / 2);
    assert(dmgHorizontal > 0, `Projectile at x+68 should HIT horizontal Chile capsule (dmg=${dmgHorizontal})`);
    assert(dmgVertical === 0, `Projectile at x+68 should MISS vertical Chile capsule (dmg=${dmgVertical})`);
    return { dmgHorizontal, dmgVertical };
  });

  runCase('T3-33', 'Non-circular hitbox: Kazakhstan rect registers projectile hit along wide side & misses narrow side', () => {
    requireBallExists('kazakhstan');
    const testOrientation = (angle) => {
      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 3033, headless: true });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase('kazakhstan', 'machinegun');
      sim.launchRound(0, Math.PI);
      const kz = sim.balls[0];
      kz.x = 300;
      kz.y = 300;
      kz.vx = 0;
      kz.vy = 0;
      kz.angle = angle;
      kz.angularVel = 0;
      kz.phaseTimer = 0;
      kz.hp = 100;
      const hpBefore = kz.hp;
      // halfW=60, halfH=34: point at x+52 is inside when angle=0, outside when angle=PI/2
      sim.addProjectile({
        kind: 'bullet',
        owner: 2,
        x: 352,
        y: 295,
        vx: 0,
        vy: 300,
        radius: 5,
        dmg: 10,
        bouncesLeft: 0,
        ttl: 1,
      });
      for (let k = 0; k < 4; k++) sim.updateProjectiles(FIXED_DT);
      return hpBefore - kz.hp;
    };

    const dmgWide = testOrientation(0);
    const dmgNarrow = testOrientation(Math.PI / 2);
    assert(dmgWide > 0, `Projectile at x+52 should HIT wide Kazakhstan rect (dmg=${dmgWide})`);
    assert(dmgNarrow === 0, `Projectile at x+52 should MISS rotated narrow Kazakhstan rect (dmg=${dmgNarrow})`);
    return { dmgWide, dmgNarrow };
  });

  runCase('T3-34', 'Non-circular hitbox: laser_beam hits rotated Chile tip at +68px & misses when perpendicular', () => {
    requireBallExists('chile');
    const testLaser = (angle) => {
      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 3034, headless: true });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase('chile', 'laser');
      sim.launchRound(0, Math.PI);
      const chile = sim.balls[0];
      chile.x = 300;
      chile.y = 300;
      chile.angle = angle;
      chile.phaseTimer = 0;
      chile.hp = 100;
      sim.addHazard({
        kind: 'laser_beam',
        owner: 2,
        x1: 368,
        y1: 200,
        x2: 368,
        y2: 400,
        dmg: 8,
        armTimer: 0,
        tickRate: 0.4,
        tickTimers: {},
        ttl: 2,
      });
      sim.updateHazards(FIXED_DT);
      return 100 - chile.hp;
    };

    const dmgHit = testLaser(0);
    const dmgMiss = testLaser(Math.PI / 2);
    assert(dmgHit > 0, `Vertical laser at x+68 should HIT horizontal Chile capsule (dmg=${dmgHit})`);
    assert(dmgMiss === 0, `Vertical laser at x+68 should MISS vertical Chile capsule (dmg=${dmgMiss})`);
    return { dmgHit, dmgMiss };
  });

  runCase('T3-35', 'Non-circular hitbox: floor red_zone ticks against rotated Chile tip & misses when perpendicular', () => {
    requireBallExists('chile');
    const testZone = (angle) => {
      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 3035, headless: true });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase('chile', 'zone');
      sim.launchRound(0, Math.PI);
      const chile = sim.balls[0];
      chile.x = 300;
      chile.y = 300;
      chile.angle = angle;
      chile.phaseTimer = 0;
      chile.hp = 100;
      // Place small zone at x=372 (72px from center; capRadius=21 -> distance to tip surface ~0, distance to rotated vertical axis ~51)
      sim.addHazard({
        kind: 'red_zone',
        owner: 2,
        x: 372,
        y: 300,
        radius: 14,
        dmg: 6,
        tickRate: 0.35,
        tickTimers: {},
        ttl: 2,
      });
      sim.updateHazards(FIXED_DT);
      return 100 - chile.hp;
    };

    const dmgHit = testZone(0);
    const dmgMiss = testZone(Math.PI / 2);
    assert(dmgHit > 0, `Floor zone at x+72 should HIT horizontal Chile capsule (dmg=${dmgHit})`);
    assert(dmgMiss === 0, `Floor zone at x+72 should MISS vertical Chile capsule (dmg=${dmgMiss})`);
    return { dmgHit, dmgMiss };
  });

  runCase('T3-36', 'closestPointOnBall & getBallExtent geometric accuracy across all custom shapes', () => {
    const shapes = ['chile', 'germany', 'kazakhstan', 'singapore', 'egypt', 'nepal', 'switzerland', 'mongolia'];
    for (const id of shapes) requireBallExists(id);
    const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 3036, headless: true });
    assert(typeof sim.getBallExtent === 'function', 'ArenaSimulation.getBallExtent must exist');
    assert(typeof sim.closestPointOnBall === 'function', 'ArenaSimulation.closestPointOnBall must exist');

    const extents = {};
    for (const id of shapes) {
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, 'verity');
      sim.launchRound(0, Math.PI);
      const ball = sim.balls[0];
      ball.x = 300;
      ball.y = 300;
      ball.angle = 0;
      const e0 = sim.getBallExtent(ball);
      ball.angle = Math.PI / 2;
      const e90 = sim.getBallExtent(ball);
      assert(e0.halfX > 0 && e0.halfY > 0 && e0.maxRadius > 0, `Invalid extent for ${id}`);
      assert(e0.maxRadius <= 110, `${id} maxRadius ${e0.maxRadius} exceeds 110px (Sudden Death span <= 220px)`);
      const cp = sim.closestPointOnBall(ball, 450, 300);
      assert(Number.isFinite(cp.x) && Number.isFinite(cp.y) && Number.isFinite(cp.dist) && cp.dist > 0,
        `Invalid closestPointOnBall for ${id}`);
      extents[id] = { e0HalfX: Number(e0.halfX.toFixed(1)), e90HalfX: Number(e90.halfX.toFixed(1)) };
    }
    assert(extents.chile.e0HalfX > extents.chile.e90HalfX + 30, 'Chile extent must swap between horizontal and vertical rotation');
    assert(extents.kazakhstan.e0HalfX > extents.kazakhstan.e90HalfX + 15, 'Kazakhstan rect extent must swap on 90deg rotation');
    return extents;
  });

  // ==================== 6. ALL 19 NEW COUNTRYBALLS PAIRWISE RING (T3-37..T3-55) ====================
  const NEW_CB_RING = [
    'chile', 'germany', 'kazakhstan', 'singapore', 'egypt',
    'nepal', 'poland', 'uk', 'france', 'japan',
    'brazil', 'canada', 'italy', 'switzerland', 'mongolia',
    'southkorea', 'india', 'mexico', 'greece',
  ];

  NEW_CB_RING.forEach((cb1, idx) => {
    const cb2 = NEW_CB_RING[(idx + 7) % NEW_CB_RING.length];
    const testId = `T3-${37 + idx}`;
    runCase(testId, `New-vs-New Countryball pairwise duel: ${cb1} vs ${cb2}`, () => {
      const { metrics } = runDuel(cb1, cb2, { seconds: 16, seed: 3100 + idx });
      assert(metrics.dmgP1 + metrics.dmgP2 > 0, `Expected real combat damage in ${cb1} vs ${cb2}`);
      return metrics;
    });
  });

  // ==================== 7. CIRCLE & CUSTOM-SHAPE RELIC SYNERGY PAIRS (T3-56..T3-68) ====================
  runCase('T3-56', 'Relic synergy: poland (ricochet_accel + homing_ricochet) vs uk (kinetic_cushion)', () => {
    const { metrics } = runDuel('poland', 'uk', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['ricochet_accel', 'homing_ricochet'], 2: ['kinetic_cushion'] },
      seconds: 16,
      seed: 3201,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-57', 'Relic synergy: france (parry_plating + pinball_frenzy) vs japan (featherweight_dash)', () => {
    const { metrics } = runDuel('france', 'japan', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['parry_plating', 'pinball_frenzy'], 2: ['featherweight_dash'] },
      seconds: 16,
      seed: 3202,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-58', 'Relic synergy: brazil (split_shot + pinball_frenzy) vs canada (frost_touch + blizzard_aura)', () => {
    const { metrics } = runDuel('brazil', 'canada', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['split_shot', 'pinball_frenzy'], 2: ['frost_touch', 'blizzard_aura'] },
      seconds: 16,
      seed: 3203,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-59', 'Relic synergy: italy (overclocked + poison_trail) vs southkorea (tempo_shift + gyro_stabilizer)', () => {
    const { metrics } = runDuel('italy', 'southkorea', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['overclocked', 'poison_trail'], 2: ['tempo_shift', 'gyro_stabilizer'] },
      seconds: 16,
      seed: 3204,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-60', 'Relic synergy: india (chrono_dampener + magnetic_core) vs mexico (siphon_surge + bumper_shield)', () => {
    const { metrics } = runDuel('india', 'mexico', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['chrono_dampener', 'magnetic_core'], 2: ['siphon_surge', 'bumper_shield'] },
      seconds: 16,
      seed: 3205,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-61', 'Relic synergy: greece (titan_plating + titan_growth) vs egypt (execute_protocol + nova_reactor)', () => {
    const { metrics } = runDuel('greece', 'egypt', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['titan_plating', 'titan_growth'], 2: ['execute_protocol', 'nova_reactor'] },
      seconds: 16,
      seed: 3206,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-62', 'Relic synergy: singapore (split_shot + chrono_dampener) vs machinegun bullet stream', () => {
    const { metrics } = runDuel('singapore', 'machinegun', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['split_shot', 'chrono_dampener'], 2: [] },
      seconds: 16,
      seed: 3207,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-63', 'Relic synergy: switzerland (aegis_start + thorns_shell + bumper_shield) vs chainsaw', () => {
    const { metrics } = runDuel('switzerland', 'chainsaw', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['aegis_start', 'thorns_shell', 'bumper_shield'], 2: [] },
      seconds: 16,
      seed: 3208,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-64', 'Relic synergy: mongolia (turbo_boost + split_shot) vs axe melee spinner', () => {
    const { metrics } = runDuel('mongolia', 'axe', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['turbo_boost', 'split_shot'], 2: [] },
      seconds: 16,
      seed: 3209,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-65', 'Relic synergy: nepal (vampiric_walls + siphon_surge) vs vampire lifesteal duel', () => {
    const { metrics } = runDuel('nepal', 'vampire', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['vampiric_walls', 'siphon_surge'], 2: [] },
      seconds: 16,
      seed: 3210,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-66', 'Relic synergy: chile (pinball_frenzy + sonic_bounce) vs blade spinner', () => {
    const { metrics } = runDuel('chile', 'blade', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['pinball_frenzy', 'sonic_bounce'], 2: [] },
      seconds: 16,
      seed: 3211,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-67', 'Relic synergy: germany (turbo_boost + ricochet_accel) vs mach speedster', () => {
    const { metrics } = runDuel('germany', 'mach', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['turbo_boost', 'ricochet_accel'], 2: [] },
      seconds: 16,
      seed: 3212,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  runCase('T3-68', 'Relic synergy: kazakhstan (titan_plating + wall_curse) vs nokia brick', () => {
    const { metrics } = runDuel('kazakhstan', 'nokia', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['titan_plating', 'wall_curse'], 2: [] },
      seconds: 16,
      seed: 3213,
    });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected relic-modified combat');
    return metrics;
  });

  // ==================== 8. PER-SHAPE GEOMETRY & MECHANIC INTERACTIONS (T3-69..T3-78) ====================
  runCase('T3-69', 'Tringapore (singapore) triangle deflection & prism_laser emission vs cannon', () => {
    const seen = new Set();
    const { metrics } = runDuel('singapore', 'cannon', {
      seconds: 16,
      seed: 3301,
      onTick: (sim) => {
        for (const p of sim.projectiles) if (p.owner === 1) seen.add(p.kind);
        for (const h of sim.hazards) if (h.owner === 1) seen.add(h.kind);
      },
    });
    assert(BALL_MAP.singapore.shape === 'triangle', 'Expected singapore shape=triangle');
    assert(seen.has('prism_laser'), `Expected singapore to emit prism_laser, saw [${[...seen].join(', ')}]`);
    assert(metrics.dmgP1 > 0, 'Expected singapore to deal combat damage');
    return { ...metrics, seen: [...seen] };
  });

  runCase('T3-70', 'Egypt Pyramid (egypt) triangle extent & sand_whirl/ra_sunbeam vs solar', () => {
    const seen = new Set();
    const { sim, metrics } = runDuel('egypt', 'solar', {
      seconds: 16,
      seed: 3302,
      onTick: (s) => {
        for (const h of s.hazards) if (h.owner === 1) seen.add(h.kind);
        for (const p of s.projectiles) if (p.owner === 1) seen.add(p.kind);
      },
    });
    assert(BALL_MAP.egypt.shape === 'triangle', 'Expected egypt shape=triangle');
    assert(seen.has('sand_whirl') || seen.has('ra_sunbeam'), `Expected egypt hazards, saw [${[...seen].join(', ')}]`);
    assert(metrics.dmgP1 > 0, 'Expected egypt to deal damage');
    return { ...metrics, seen: [...seen] };
  });

  runCase('T3-71', 'Nepalrawr (nepal) asymmetric polygon contour + chomp/bleed/lifesteal vs titan', () => {
    requireBallExists('nepal');
    const checkSim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 3303, headless: true });
    checkSim.startMatch({ skipDraft: true });
    checkSim.setupAimPhase('nepal', 'titan');
    checkSim.launchRound(0, Math.PI);
    const nepal = checkSim.balls[0];
    nepal.x = 300;
    nepal.y = 300;
    nepal.angle = 0;
    const cpUpperRight = checkSim.closestPointOnBall(nepal, 370, 260);
    const cpMidRight = checkSim.closestPointOnBall(nepal, 370, 295);
    assert(
      Number.isFinite(cpUpperRight.dist) && Number.isFinite(cpMidRight.dist),
      'Nepal closestPointOnBall must be finite'
    );

    let healed = false;
    let prevHp = null;
    const { metrics } = runDuel('nepal', 'titan', {
      seconds: 16,
      seed: 3303,
      headless: false,
      onTick: (s) => {
        const b1 = s.balls.find((b) => b.owner === 1);
        if (b1) {
          if (prevHp !== null && b1.hp > prevHp + 0.05) healed = true;
          prevHp = b1.hp;
        }
      },
    });
    assert(metrics.dmgP1 > 0, 'Expected nepal chomp/bleed to deal damage');
    return { ...metrics, healed };
  });

  runCase('T3-72', 'Switzerland Square (switzerland) 45deg rect diagonal extent & Armed Neutrality vs axe', () => {
    requireBallExists('switzerland');
    const checkSim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 3304, headless: true });
    checkSim.startMatch({ skipDraft: true });
    checkSim.setupAimPhase('switzerland', 'axe');
    checkSim.launchRound(0, Math.PI);
    const sw = checkSim.balls[0];
    sw.angle = 0;
    const e0 = checkSim.getBallExtent(sw);
    sw.angle = Math.PI / 4;
    const e45 = checkSim.getBallExtent(sw);
    assert(e45.halfX > e0.halfX * 1.25, `Square rotated 45deg must expand halfX (${e0.halfX.toFixed(1)} -> ${e45.halfX.toFixed(1)})`);

    const seen = new Set();
    let healed = false;
    let prevHp = null;
    const { sim, metrics } = runDuel('switzerland', 'axe', {
      seconds: 16,
      seed: 3304,
      headless: false,
      onTick: (s) => {
        for (const h of s.hazards) if (h.owner === 1) seen.add(h.kind);
        for (const p of s.projectiles) if (p.owner === 1) seen.add(p.kind);
        const b1 = s.balls.find((b) => b.owner === 1);
        if (b1) {
          if (prevHp !== null && b1.hp > prevHp + 0.05) healed = true;
          prevHp = b1.hp;
        }
      },
    });
    const evCount = sim.events.filter((e) => e.owner === 1 || e.sourceOwner === 1).length;
    assert(metrics.dmgP1 > 0 && (seen.has('alpine_fortress') || healed || evCount > 0),
      'Switzerland must deal damage and activate Armed Neutrality / Alpine Fortress');
    return { ...metrics, e0: Number(e0.halfX.toFixed(1)), e45: Number(e45.halfX.toFixed(1)), healed };
  });

  runCase('T3-73', 'Mongolia Horse Archer (mongolia) vehicle steering + horse_bow_arrow/hoof_dust vs knight', () => {
    const seen = new Set();
    const { metrics } = runDuel('mongolia', 'knight', {
      seconds: 16,
      seed: 3305,
      onTick: (s) => {
        for (const p of s.projectiles) if (p.owner === 1) seen.add(p.kind);
        for (const h of s.hazards) if (h.owner === 1) seen.add(h.kind);
      },
    });
    assert(BALL_MAP.mongolia.shape === 'vehicle' && BALL_MAP.mongolia.shapeDims?.kind === 'horse',
      'Expected mongolia vehicle kind=horse');
    assert(metrics.maxAngleDelta > 0.15, `Mongolia horse mount must steer/rotate (delta=${metrics.maxAngleDelta})`);
    assert(seen.has('horse_bow_arrow') || seen.has('hoof_dust'), `Expected mongolia entities, saw [${[...seen].join(', ')}]`);
    return { ...metrics, seen: [...seen] };
  });

  runCase('T3-74', 'Brazil Ball (brazil) spawns real bouncing soccer_ball helper & scores damage vs anchor', () => {
    const seen = new Set();
    let maxSoccerSpeed = 0;
    const { metrics } = runDuel('brazil', 'anchor', {
      seconds: 16,
      seed: 3306,
      onTick: (s) => {
        for (const hl of s.helpers) {
          if (hl.owner === 1 || hl.parentId) {
            seen.add(hl.kind);
            if (hl.kind === 'soccer_ball') {
              maxSoccerSpeed = Math.max(maxSoccerSpeed, Math.hypot(hl.vx || 0, hl.vy || 0));
            }
          }
        }
        for (const p of s.projectiles) if (p.owner === 1) seen.add(p.kind);
      },
    });
    assert(seen.has('soccer_ball'), `Expected brazil to spawn soccer_ball, saw [${[...seen].join(', ')}]`);
    assert(metrics.dmgP1 > 0, 'Expected brazil to deal damage');
    return { ...metrics, maxSoccerSpeed: Number(maxSoccerSpeed.toFixed(1)), seen: [...seen] };
  });

  runCase('T3-75', 'Poland Ball (poland) plunger_shot/exhaust_plume & Sudden Death compression vs nokia', () => {
    const seen = new Set();
    const { sim, metrics } = runDuel('poland', 'nokia', {
      seconds: 20,
      suddenDeathStart: 5,
      keepAlive: true,
      seed: 3307,
      onTick: (s) => {
        for (const p of s.projectiles) if (p.owner === 1) seen.add(p.kind);
        for (const h of s.hazards) if (h.owner === 1) seen.add(h.kind);
      },
    });
    assert(sim.suddenDeathActive, 'Sudden death should activate');
    assert(seen.has('plunger_shot') || seen.has('exhaust_plume'), `Expected poland entities, saw [${[...seen].join(', ')}]`);
    return { ...metrics, seen: [...seen] };
  });

  runCase('T3-76', 'Greece Ball (greece) spartan_hoplite & zeus_pillar vs duplicator swarm', () => {
    const seen = new Set();
    const { metrics } = runDuel('greece', 'duplicator', {
      seconds: 16,
      seed: 3308,
      onTick: (s) => {
        for (const hl of s.helpers) if (hl.owner === 1 || hl.parentId) seen.add(hl.kind);
        for (const h of s.hazards) if (h.owner === 1) seen.add(h.kind);
      },
    });
    assert(seen.has('spartan_hoplite') || seen.has('zeus_pillar'), `Expected greece entities, saw [${[...seen].join(', ')}]`);
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return { ...metrics, seen: [...seen] };
  });

  runCase('T3-77', 'Mexico Ball (mexico) pinata_effigy & fiesta_candy vs cactus (zero banned clones)', () => {
    const seen = new Set();
    const { metrics } = runDuel('mexico', 'cactus', {
      seconds: 16,
      seed: 3309,
      onTick: (s) => {
        for (const hl of s.helpers) {
          assert(hl.kind !== 'bee' && hl.kind !== 'shadow_decoy', `Banned clone '${hl.kind}'`);
          if (hl.owner === 1 || hl.parentId) seen.add(hl.kind);
        }
        for (const h of s.hazards) if (h.owner === 1) seen.add(h.kind);
      },
    });
    assert(seen.has('pinata_effigy') || seen.has('fiesta_candy'), `Expected mexico entities, saw [${[...seen].join(', ')}]`);
    assert(metrics.dmgP1 > 0, 'Expected mexico to deal damage');
    return { ...metrics, seen: [...seen] };
  });

  runCase('T3-78', 'Canada vs Italy zone & boomerang clash (ice_rink/hockey_puck vs pizza_slice_wheel/boiling_marinara)', () => {
    const seen1 = new Set();
    const seen2 = new Set();
    const { metrics } = runDuel('canada', 'italy', {
      seconds: 16,
      seed: 3310,
      onTick: (s) => {
        for (const p of s.projectiles) (p.owner === 1 ? seen1 : seen2).add(p.kind);
        for (const h of s.hazards) (h.owner === 1 ? seen1 : seen2).add(h.kind);
      },
    });
    assert(seen1.has('ice_rink') || seen1.has('hockey_puck'), `Expected canada entities, saw [${[...seen1].join(', ')}]`);
    assert(seen2.has('pizza_slice_wheel') || seen2.has('boiling_marinara'), `Expected italy entities, saw [${[...seen2].join(', ')}]`);
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected combat damage');
    return { ...metrics, seen1: [...seen1], seen2: [...seen2] };
  });

  // ==================== 9. 2v2, SUDDEN DEATH & PROTOCOL CROSS-COMBINATIONS (T3-79..T3-90) ====================
  runCase('T3-79', '2v2 custom-shape vs circle Countryballs: [chile, singapore] vs [poland, france]', () => {
    const { metrics } = run2v2Duel(['chile', 'singapore'], ['poland', 'france'], { seconds: 20, seed: 3401 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-80', '2v2 vehicle+polygon vs rect+triangle: [germany, nepal] vs [kazakhstan, egypt]', () => {
    const { metrics } = run2v2Duel(['germany', 'nepal'], ['kazakhstan', 'egypt'], { seconds: 20, seed: 3402 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-81', '2v2 horse+square vs summoners: [mongolia, switzerland] vs [greece, mexico]', () => {
    const { metrics } = run2v2Duel(['mongolia', 'switzerland'], ['greece', 'mexico'], { seconds: 20, seed: 3403 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-82', '2v2 zone/weather chaos: [india, canada] vs [uk, italy]', () => {
    const { metrics } = run2v2Duel(['india', 'canada'], ['uk', 'italy'], { seconds: 20, seed: 3404 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-83', '2v2 high-tempo strikers: [japan, southkorea] vs [brazil, chile]', () => {
    const { metrics } = run2v2Duel(['japan', 'southkorea'], ['brazil', 'chile'], { seconds: 20, seed: 3405 });
    assert(metrics.dmgP1 + metrics.dmgP2 > 0, 'Expected 2v2 damage');
    return metrics;
  });

  runCase('T3-84', '2v2 Collapse Engine (sudden_crush) rapid wall shrink with [chile, germany] vs [nepal, egypt]', () => {
    for (const id of ['chile', 'germany', 'nepal', 'egypt']) requireBallExists(id);
    const sim = new ArenaSimulation({
      mode: MODES.SANDBOX,
      teamSize: 2,
      hearts: 1,
      suddenDeathStart: 20,
      teamRelics: { 1: ['sudden_crush'], 2: [] },
      seed: 3406,
      headless: true,
    });
    sim.startMatch({ skipDraft: true, teamSize: 2, hearts: 1, suddenDeathStart: 20, teamRelics: { 1: ['sudden_crush'], 2: [] } });
    sim.setupAimPhase(['chile', 'germany'], ['nepal', 'egypt']);
    sim.launchRound([0.1, -0.1], [Math.PI - 0.1, Math.PI + 0.1]);
    for (let t = 0; t < 60 * 22 && sim.phase === PHASES.FIGHT; t++) {
      for (const b of sim.balls) if (b.hp < 50) b.hp = b.maxHp;
      sim.step(FIXED_DT);
      assertBallsInsideBounds(sim, `2v2 sudden_crush tick=${t}`);
    }
    assert(sim.suddenDeathActive, 'Collapse Engine should trigger Sudden Death early');
    return { finalWidth: Number((sim.bounds.right - sim.bounds.left).toFixed(1)) };
  });

  runCase('T3-85', '2v2 symmetric teamRelics isolation on circle Countryballs: [uk, france] vs [japan, brazil]', () => {
    for (const id of ['uk', 'france', 'japan', 'brazil']) requireBallExists(id);
    const sim = new ArenaSimulation({
      mode: MODES.SANDBOX,
      teamSize: 2,
      hearts: 1,
      teamRelics: { 1: ['titan_plating'], 2: ['glass_cannon'] },
      seed: 3407,
      headless: true,
    });
    sim.startMatch({ skipDraft: true, teamSize: 2, hearts: 1, teamRelics: { 1: ['titan_plating'], 2: ['glass_cannon'] } });
    sim.setupAimPhase(['uk', 'france'], ['japan', 'brazil']);
    sim.launchRound([0.1, -0.1], [Math.PI - 0.1, Math.PI + 0.1]);
    const t1 = sim.balls.filter((b) => b.owner === 1);
    const t2 = sim.balls.filter((b) => b.owner === 2);
    assert(t1[0].maxHp === Math.max(25, expectedBaseHp('uk') + 10), `UK HP mismatch: ${t1[0].maxHp}`);
    assert(t1[1].maxHp === Math.max(25, expectedBaseHp('france') + 10), `France HP mismatch: ${t1[1].maxHp}`);
    assert(t2[0].maxHp === Math.max(25, expectedBaseHp('japan') - 12), `Japan HP mismatch: ${t2[0].maxHp}`);
    assert(t2[1].maxHp === Math.max(25, expectedBaseHp('brazil') - 12), `Brazil HP mismatch: ${t2[1].maxHp}`);
  });

  runCase('T3-86', 'Custom shapes vs Gauntlet boss archetypes: chile vs nokia & germany vs israel', () => {
    const r1 = runDuel('chile', 'nokia', { mode: MODES.GAUNTLET, bossHpScale: 1.0, seconds: 16, seed: 3408 });
    const r2 = runDuel('germany', 'israel', { mode: MODES.GAUNTLET, bossHpScale: 1.0, seconds: 16, seed: 3409 });
    assert(r1.metrics.dmgP1 + r1.metrics.dmgP2 > 0 && r2.metrics.dmgP1 + r2.metrics.dmgP2 > 0, 'Expected boss combat');
    return { chileVsNokia: r1.metrics, germanyVsIsrael: r2.metrics };
  });

  runCase('T3-87', 'Gauntlet Challenge Lv 5 boss scaling (1.16x HP, 1.12x DMG) on 2v2 Countryballs', () => {
    for (const id of ['uk', 'france', 'japan', 'southkorea']) requireBallExists(id);
    const sim = new ArenaSimulation({
      mode: MODES.GAUNTLET,
      teamSize: 2,
      hearts: 2,
      bossHpScale: 1.16,
      bossDmgScale: 1.12,
      runRelics: ['titan_plating', 'overclocked'],
      seed: 3410,
      headless: true,
    });
    sim.startMatch({
      mode: MODES.GAUNTLET,
      teamSize: 2,
      hearts: 2,
      bossHpScale: 1.16,
      bossDmgScale: 1.12,
      runRelics: ['titan_plating', 'overclocked'],
      skipDraft: true,
    });
    sim.setupAimPhase(['uk', 'france'], ['japan', 'southkorea']);
    sim.launchRound([0.1, -0.1], [Math.PI - 0.1, Math.PI + 0.1]);
    const boss0 = sim.balls.find((b) => b.owner === 2 && b.ballId === 'japan');
    assert(boss0.maxHp === expectedBaseHp('japan', 1.16), `Expected scaled Japan HP ${expectedBaseHp('japan', 1.16)}, got ${boss0.maxHp}`);
    for (let t = 0; t < 60 * 12 && sim.phase === PHASES.FIGHT; t++) {
      sim.step(FIXED_DT);
      assertBallsInsideBounds(sim, `Lv5 2v2 tick=${t}`);
    }
    return { scaledJapanHp: boss0.maxHp, dmgP1: sim.roundStats.dmgDealt[1], dmgP2: sim.roundStats.dmgDealt[2] };
  });

  runCase('T3-88', 'All 8 custom shapes under featherweight_dash (-15% radius) preserve valid getBallExtent & closestPointOnBall', () => {
    const shapes = ['chile', 'germany', 'kazakhstan', 'singapore', 'egypt', 'nepal', 'switzerland', 'mongolia'];
    for (const id of shapes) requireBallExists(id);
    for (const id of shapes) {
      const sim = new ArenaSimulation({
        mode: MODES.SANDBOX,
        hearts: 1,
        teamRelics: { 1: ['featherweight_dash'], 2: [] },
        seed: 3411,
        headless: true,
      });
      sim.startMatch({ skipDraft: true, teamRelics: { 1: ['featherweight_dash'], 2: [] } });
      sim.setupAimPhase(id, 'verity');
      sim.launchRound(0, Math.PI);
      const b = sim.balls[0];
      const ext = sim.getBallExtent(b);
      const cp = sim.closestPointOnBall(b, b.x + 150, b.y);
      assert(ext.halfX > 0 && ext.halfY > 0 && Number.isFinite(cp.dist) && cp.dist > 0,
        `Invalid featherweight geometry on ${id}`);
    }
  });

  runCase('T3-89', 'Custom shapes under titan_growth + Sudden Death stay bounded inside shrinking walls', () => {
    const { sim, metrics } = runDuel('chile', 'switzerland', {
      mode: MODES.SANDBOX,
      teamRelics: { 1: ['titan_growth'], 2: ['titan_growth'] },
      suddenDeathStart: 3,
      keepAlive: true,
      seconds: 18,
      seed: 3412,
    });
    assert(sim.suddenDeathActive, 'Sudden Death should activate');
    return metrics;
  });

  runCase('T3-90', 'P2P snapshot roundtrip & stepMirrorVisuals for all 11 circle Countryballs (#138-#150)', () => {
    const circleIds = ['poland', 'uk', 'france', 'japan', 'brazil', 'canada', 'italy', 'southkorea', 'india', 'mexico', 'greece'];
    for (const id of circleIds) requireBallExists(id);
    for (let i = 0; i < circleIds.length; i++) {
      const a = circleIds[i];
      const b = circleIds[(i + 1) % circleIds.length];
      const host = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 2, seed: 3420 + i });
      host.startMatch();
      host.setupAimPhase(a, b);
      host.launchRound(0.25, -2.5);
      for (let t = 0; t < 180; t++) host.step(FIXED_DT);
      const snap = encodeSnapshot(host, host.consumeEvents(), { lastId: 0 });
      const guest = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 2 });
      applySnapshot(guest, snap);
      for (let s = 0; s < 6; s++) stepMirrorVisuals(guest, FIXED_DT);
      for (const gb of guest.balls) {
        assert(Number.isFinite(gb.x) && Number.isFinite(gb.y) && Number.isFinite(gb.hp), `Invalid P2P state on ${gb.ballId}`);
      }
    }
    return { verifiedCircleCountryballs: circleIds.length };
  });

  // ==================== 10. UI, IMPORTMAP, CACHE-BUSTER & CAPSULE INTEGRATION (T3-91..T3-94) ====================
  runCase('T3-91', 'index.html importmap includes all required modules including abilitiesCountry.js & ballArtCountry.js', () => {
    const file = Gio.File.new_for_path('index.html');
    const [ok, bytes] = file.load_contents(null);
    assert(ok, 'Failed to read index.html');
    const html = new TextDecoder().decode(bytes);
    const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    assert(match, 'Missing <script type="importmap"> in index.html');
    const parsed = JSON.parse(match[1]);
    const imports = parsed.imports || {};
    const requiredKeys = [
      './src/sim/balls.js',
      './src/sim/abilities.js',
      './src/sim/abilitiesCountry.js',
      './src/sim/balanceTuning.js',
      './src/sim/progression.js',
      './src/net/protocol.js',
      './src/render/ballArt.js',
      './src/render/ballArtCountry.js',
      './src/render/arenaRenderer.js',
    ];
    for (const key of requiredKeys) {
      assert(typeof imports[key] === 'string' && imports[key].length > 0, `Missing importmap entry: ${key}`);
      const relPath = imports[key].split('?')[0].replace(/^\.\//, '');
      assert(Gio.File.new_for_path(relPath).query_exists(null), `Importmap target missing on disk: ${relPath}`);
    }
    return { importmapCount: Object.keys(imports).length };
  });

  runCase('T3-92', 'index.html ?v= cache-buster tokens are uniform and updated past 20261209a', () => {
    const file = Gio.File.new_for_path('index.html');
    const [ok, bytes] = file.load_contents(null);
    assert(ok, 'Failed to read index.html');
    const html = new TextDecoder().decode(bytes);
    const versions = [...html.matchAll(/\?v=([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    assert(versions.length >= 18, `Expected >= 18 ?v= cache-buster strings in index.html, got ${versions.length}`);
    const unique = new Set(versions);
    assert(unique.size === 1, `Expected uniform ?v= cache-buster across index.html, found [${[...unique].join(', ')}]`);
    const v = versions[0];
    assert(v !== '20261209a', `Cache-buster ?v=${v} was not bumped past 20261209a`);
    return { version: v, count: versions.length };
  });

  runCase('T3-93', 'index.html & README.md reflect 150 total balls with zero stale 131 UI counts', () => {
    const [okH, bytesH] = Gio.File.new_for_path('index.html').load_contents(null);
    const [okR, bytesR] = Gio.File.new_for_path('README.md').load_contents(null);
    assert(okH && okR, 'Failed to read index.html or README.md');
    const html = new TextDecoder().decode(bytesH);
    const readme = new TextDecoder().decode(bytesR);
    assert(!/\b131\b/.test(html), 'Found stale 131 count in index.html');
    assert((html.match(/\b150\b/g) || []).length >= 5, 'Expected 150 roster count across index.html UI sections');
    assert(/\b150\b/.test(readme), 'Expected 150 ball count in README.md');
    return { html150Matches: (html.match(/\b150\b/g) || []).length };
  });

  runCase('T3-94', 'Progression capsule pool covers all 150 balls & unlocks new Countryballs across rarities', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    const rng = createSeededRng(3494);
    const prof = createDefaultProfile(rng);
    prof.sparks = 100000;
    let pulledCount = 0;
    const pulledIds = new Set();
    while (getLockedBallDefs(prof).length > 0 && pulledCount < 150) {
      const res = openBallCapsule(prof, 'standard', rng);
      assert(res.ok && res.ball, `Capsule pull failed at step ${pulledCount}: ${res.reason}`);
      assert(!pulledIds.has(res.ball.id), `Duplicate capsule pull: ${res.ball.id}`);
      pulledIds.add(res.ball.id);
      pulledCount++;
    }
    assert(getLockedBallDefs(prof).length === 0, 'Expected all locked balls to be unlockable via standard capsules');
    assert(getUnlockedBallIds(prof).length === 150, `Expected 150 unlocked balls, got ${getUnlockedBallIds(prof).length}`);
    for (const id of NEW_CB_RING) {
      assert(isBallUnlocked(prof, id), `New Countryball '${id}' remained locked after draining 150-ball capsule pool`);
    }
    return { totalPulled: pulledCount, finalUnlocked: getUnlockedBallIds(prof).length };
  });

  return {
    tier: 3,
    name: 'Cross-Feature Pairwise Combinations',
    results,
  };
}
