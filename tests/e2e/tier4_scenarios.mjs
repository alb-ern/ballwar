import { BALL_DEFS, BALL_MAP } from '../../src/sim/balls.js';
import { ABILITY_HANDLERS } from '../../src/sim/abilities.js';
import {
  ARENA_SIZE,
  ARENA_SIZE_2V2,
  FIXED_DT,
  MIN_ARENA_SIZE,
  MODES,
  PHASES,
  RARITY_META,
  SUDDEN_DEATH_START_SEC,
} from '../../src/sim/constants.js';
import { ArenaSimulation, createSeededRng } from '../../src/sim/physics.js';
import { chooseBotAimAngle } from '../../src/sim/ai.js';
import { encodeSnapshot, applySnapshot, stepMirrorVisuals } from '../../src/net/protocol.js';
import { getChallengeDef, getGauntletFloor, GAUNTLET_TOWERS } from '../../src/sim/gauntlet.js';
import {
  createDefaultProfile,
  getUnlockedBallIds,
  openBallCapsule,
  recordCombatProgress,
  unlockBallDirect,
} from '../../src/sim/progression.js';
import {
  buildDirectorPlan,
  formatSrt,
  recordFightTimeline,
  scoutDramaticSeed,
} from '../../src/video/director.js';

const LEGACY_COUNTRYBALL_IDS = ['israel', 'palestine', 'turkey', 'usa', 'china', 'russia'];

const NEW_COUNTRYBALL_IDS = [
  'chile',
  'germany',
  'kazakhstan',
  'singapore',
  'egypt',
  'nepal',
  'poland',
  'uk',
  'france',
  'japan',
  'brazil',
  'canada',
  'italy',
  'switzerland',
  'mongolia',
  'southkorea',
  'india',
  'mexico',
  'greece',
];

const ALL_25_COUNTRYBALL_IDS = [...LEGACY_COUNTRYBALL_IDS, ...NEW_COUNTRYBALL_IDS];

const DIVERSE_NON_COUNTRYBALL_IDS = [
  // Tanks / Juggernauts
  'titan', 'nokia', 'anchor', 'banker',
  // Kiters / Marksmen
  'sniper', 'bow', 'machinegun', 'boomerang',
  // Summoners / Swarms
  'hive', 'necromancer', 'duplicator', 'turret',
  // Beamers / Zoners
  'beam', 'laser', 'solar', 'gravity',
  // Melee / Spinners
  'axe', 'blade', 'chainsaw', 'knight',
  // Brawlers / Tricksters
  'verity', 'vampire', 'ghost', 'claude',
];

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function simulateSingleMatch(p1Id, p2Id, seed, maxSeconds = 45) {
  const sim = new ArenaSimulation({
    mode: MODES.SANDBOX,
    hearts: 1,
    suddenDeathStart: SUDDEN_DEATH_START_SEC,
    seed,
    headless: true,
  });
  sim.startMatch({ skipDraft: true });
  sim.setupAimPhase(p1Id, p2Id);
  assert(sim.balls[0].ballId === p1Id && sim.balls[1].ballId === p2Id,
    `Expected ${p1Id} vs ${p2Id}, got ${sim.balls[0].ballId} vs ${sim.balls[1].ballId}`);

  sim.launchRound(
    chooseBotAimAngle(sim.balls[0], sim.balls[1], sim.rng),
    chooseBotAimAngle(sim.balls[1], sim.balls[0], sim.rng)
  );

  const maxTicks = Math.round(60 * maxSeconds);
  for (let tick = 0; tick < maxTicks && sim.phase === PHASES.FIGHT; tick++) {
    sim.step(FIXED_DT);
    for (const b of sim.balls) {
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.vx) || !Number.isFinite(b.vy) || !Number.isFinite(b.hp)) {
        throw new Error(`NaN/non-finite state in ${p1Id} vs ${p2Id} at tick ${tick}`);
      }
    }
  }
  return { winner: sim.roundWinner, time: sim.roundTime };
}

function runSymmetricGroupTournament(idsA, idsB, matchesPerPair, baseSeed) {
  const sameGroup = idsA === idsB;
  const stats = new Map();
  for (const id of idsA) {
    stats.set(id, { wins: 0, losses: 0, draws: 0, matches: 0, totalTime: 0, oppScores: new Map() });
  }
  if (!sameGroup) {
    for (const id of idsB) {
      stats.set(id, { wins: 0, losses: 0, draws: 0, matches: 0, totalTime: 0, oppScores: new Map() });
    }
  }

  let pairNum = 0;
  for (let i = 0; i < idsA.length; i++) {
    const startJ = sameGroup ? i + 1 : 0;
    for (let j = startJ; j < idsB.length; j++) {
      const idA = idsA[i];
      const idB = idsB[j];
      if (idA === idB) continue;
      pairNum++;

      let scoreA = 0;
      let scoreB = 0;
      for (let m = 0; m < matchesPerPair; m++) {
        const swap = m >= Math.floor(matchesPerPair / 2);
        const p1 = swap ? idB : idA;
        const p2 = swap ? idA : idB;
        const seed = (baseSeed + pairNum * 997 + m * 131) >>> 0;
        const { winner, time } = simulateSingleMatch(p1, p2, seed, 45);

        const sA = stats.get(idA);
        const sB = stats.get(idB);
        sA.matches++;
        sB.matches++;
        sA.totalTime += time;
        sB.totalTime += time;

        if (winner === 1) {
          if (!swap) {
            sA.wins++; sB.losses++; scoreA += 1;
          } else {
            sB.wins++; sA.losses++; scoreB += 1;
          }
        } else if (winner === 2) {
          if (!swap) {
            sB.wins++; sA.losses++; scoreB += 1;
          } else {
            sA.wins++; sB.losses++; scoreA += 1;
          }
        } else {
          sA.draws++; sB.draws++;
          scoreA += 0.5; scoreB += 0.5;
        }
      }
      stats.get(idA).oppScores.set(idB, scoreA / matchesPerPair);
      stats.get(idB).oppScores.set(idA, scoreB / matchesPerPair);
    }
  }

  const rows = [];
  for (const id of idsA) {
    const s = stats.get(id);
    const meanWR = (s.wins + 0.5 * s.draws) / Math.max(1, s.matches);
    let beaten = 0;
    let sumSq = 0;
    const oppEntries = Array.from(s.oppScores.values());
    for (const pij of oppEntries) {
      if (pij > 0.5) beaten += 1;
      else if (pij === 0.5) beaten += 0.5;
      sumSq += (pij - meanWR) ** 2;
    }
    const matchupStdDev = Math.sqrt(sumSq / Math.max(1, oppEntries.length));
    rows.push({
      id,
      meanWR: Number(meanWR.toFixed(4)),
      oppBeatShare: Number((beaten / Math.max(1, oppEntries.length)).toFixed(4)),
      matchupStdDev: Number(matchupStdDev.toFixed(4)),
      wins: s.wins,
      losses: s.losses,
      draws: s.draws,
      avgTime: Number((s.totalTime / Math.max(1, s.matches)).toFixed(2)),
      oppScores: Object.fromEntries(s.oppScores),
    });
  }
  return { rows, pairCount: pairNum, totalMatches: pairNum * matchesPerPair };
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

  let cachedCountryRR = null;
  function getCountryRR() {
    if (!cachedCountryRR) {
      for (const id of ALL_25_COUNTRYBALL_IDS) {
        assert(BALL_MAP[id], `Missing Countryball '${id}' in BALL_DEFS`);
      }
      cachedCountryRR = runSymmetricGroupTournament(ALL_25_COUNTRYBALL_IDS, ALL_25_COUNTRYBALL_IDS, 6, 400001);
    }
    return cachedCountryRR;
  }

  let cachedRosterBench = null;
  function getRosterBench() {
    if (!cachedRosterBench) {
      for (const id of NEW_COUNTRYBALL_IDS) {
        assert(BALL_MAP[id], `Missing Countryball '${id}' in BALL_DEFS`);
      }
      for (const id of DIVERSE_NON_COUNTRYBALL_IDS) {
        assert(BALL_MAP[id], `Missing benchmark opponent '${id}' in BALL_DEFS`);
      }
      cachedRosterBench = runSymmetricGroupTournament(NEW_COUNTRYBALL_IDS, DIVERSE_NON_COUNTRYBALL_IDS, 4, 500001);
    }
    return cachedRosterBench;
  }

  // ==================== SCENARIO A: 25-COUNTRYBALL META & VARIANCE ====================
  runCase('T4-01', 'Scenario A1: 25-Countryball full round-robin win-rate band (0.30 <= meanWR <= 0.70)', () => {
    const rr = getCountryRR();
    const newSet = new Set(NEW_COUNTRYBALL_IDS);
    const outliers = [];
    for (const r of rr.rows) {
      if (newSet.has(r.id) && (r.meanWR < 0.30 || r.meanWR > 0.70)) {
        outliers.push(`${r.id}=${(r.meanWR * 100).toFixed(1)}%`);
      }
    }
    const perBall = {};
    for (const r of rr.rows) {
      perBall[r.id] = { wr: r.meanWR, stdDev: r.matchupStdDev, wld: `${r.wins}-${r.losses}-${r.draws}` };
    }
    assert(outliers.length === 0, `New Countryballs outside 30%-70% WR band: ${outliers.join(', ')}`);
    return { pairCount: rr.pairCount, totalMatches: rr.totalMatches, perBall };
  });

  runCase('T4-02', 'Scenario A2: 25-Countryball high matchup variance gate (avg StdDev >= 0.28)', () => {
    const rr = getCountryRR();
    const avgStdDev = rr.rows.reduce((s, r) => s + r.matchupStdDev, 0) / rr.rows.length;
    const newRows = rr.rows.filter((r) => NEW_COUNTRYBALL_IDS.includes(r.id));
    const newAvgStdDev = newRows.reduce((s, r) => s + r.matchupStdDev, 0) / Math.max(1, newRows.length);
    const minStd = Math.min(...rr.rows.map((r) => r.matchupStdDev));
    const maxStd = Math.max(...rr.rows.map((r) => r.matchupStdDev));
    assert(avgStdDev >= 0.28, `25-Countryball mean matchupStdDev ${avgStdDev.toFixed(4)} < 0.28 target`);
    return {
      avgStdDev: Number(avgStdDev.toFixed(4)),
      newAvgStdDev: Number(newAvgStdDev.toFixed(4)),
      minStdDev: Number(minStd.toFixed(4)),
      maxStdDev: Number(maxStd.toFixed(4)),
    };
  });

  runCase('T4-03', 'Scenario A3: 19 new Countryballs vs 6 legacy Countryballs cross-era balance', () => {
    const rr = getCountryRR();
    const legacySet = new Set(LEGACY_COUNTRYBALL_IDS);
    const crossMeans = {};
    const bad = [];
    for (const r of rr.rows) {
      if (!NEW_COUNTRYBALL_IDS.includes(r.id)) continue;
      let sum = 0;
      let cnt = 0;
      for (const leg of legacySet) {
        if (r.oppScores[leg] != null) {
          sum += r.oppScores[leg];
          cnt++;
        }
      }
      const meanVsLegacy = sum / Math.max(1, cnt);
      crossMeans[r.id] = Number(meanVsLegacy.toFixed(3));
      if (meanVsLegacy < 0.20 || meanVsLegacy > 0.80) {
        bad.push(`${r.id}=${(meanVsLegacy * 100).toFixed(1)}%`);
      }
    }
    assert(bad.length === 0, `Extreme imbalance vs legacy 6 Countryballs: ${bad.join(', ')}`);
    return { crossMeans };
  });

  // ==================== SCENARIO B: 19 NEW VS >= 20 DIVERSE NON-COUNTRYBALLS ====================
  runCase('T4-04', 'Scenario B1: 19 new Countryballs vs 24 diverse non-Countryballs (0.30 <= meanWR <= 0.70)', () => {
    const bench = getRosterBench();
    const outliers = [];
    const perBall = {};
    for (const r of bench.rows) {
      perBall[r.id] = { wr: r.meanWR, stdDev: r.matchupStdDev, wld: `${r.wins}-${r.losses}-${r.draws}` };
      if (r.meanWR < 0.30 || r.meanWR > 0.70) {
        outliers.push(`${r.id}=${(r.meanWR * 100).toFixed(1)}%`);
      }
    }
    assert(outliers.length === 0, `New Countryballs outside 30%-70% WR vs 24-ball roster: ${outliers.join(', ')}`);
    return { opponentsTested: DIVERSE_NON_COUNTRYBALL_IDS.length, totalMatches: bench.totalMatches, perBall };
  });

  runCase('T4-05', 'Scenario B2: Archetype matchup variance across 24-ball diverse roster', () => {
    const bench = getRosterBench();
    const avgStdDev = bench.rows.reduce((s, r) => s + r.matchupStdDev, 0) / Math.max(1, bench.rows.length);
    assert(avgStdDev >= 0.24, `Roster benchmark avgStdDev ${avgStdDev.toFixed(4)} too flat (<0.24)`);
    return { avgStdDev: Number(avgStdDev.toFixed(4)) };
  });

  // ==================== SCENARIO C: FULL 150-BALL STABILITY & NON-REGRESSION ====================
  runCase('T4-06', 'Scenario C1: Full 150-ball multi-seed 25s duel stability (300 fights, zero NaN/exceptions)', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    let fights = 0;
    for (let s = 0; s < 2; s++) {
      for (let i = 0; i < BALL_DEFS.length; i++) {
        const a = BALL_DEFS[i].id;
        const b = BALL_DEFS[(i + 11 + s * 17) % BALL_DEFS.length].id;
        simulateSingleMatch(a, b, 600001 + s * 1000 + i, 25);
        fights++;
      }
    }
    return { ballCount: BALL_DEFS.length, fightsRun: fights };
  });

  runCase('T4-07', 'Scenario C2: Classic roster & Gauntlet baseline non-regression', () => {
    const classics = [
      ['verity', 'spider'],
      ['hydrogenbomb', 'coughingbaby'],
      ['duplicator', 'titan'],
      ['mach', 'gravity'],
    ];
    const times = {};
    for (let i = 0; i < classics.length; i++) {
      const [a, b] = classics[i];
      const res = simulateSingleMatch(a, b, 700001 + i, 35);
      times[`${a}_vs_${b}`] = Number(res.time.toFixed(2));
    }
    // Gauntlet floor 5 & 10 boss setups remain intact
    const f5 = getGauntletFloor(5, 'citadel');
    const f10 = getGauntletFloor(10, 'spire');
    assert(f5.teamSize === 2 && f10.teamSize === 2, 'Gauntlet boss floors must remain 2v2');
    const gSim = new ArenaSimulation({
      mode: MODES.GAUNTLET,
      teamSize: 2,
      hearts: 1,
      runRelics: ['titan_plating', 'overclocked'],
      bossHpScale: f10.bossHpScale,
      seed: 700099,
      headless: true,
    });
    gSim.startMatch({
      mode: MODES.GAUNTLET,
      teamSize: 2,
      hearts: 1,
      runRelics: ['titan_plating', 'overclocked'],
      bossHpScale: f10.bossHpScale,
      skipDraft: true,
    });
    assert(BALL_MAP['verity'] && BALL_MAP['chile'], "Missing 'verity' or 'chile' in BALL_MAP");
    for (const bossId of f10.bossTeam) {
      assert(BALL_MAP[bossId], `Missing Gauntlet F10 boss '${bossId}' in BALL_MAP`);
    }
    gSim.setupAimPhase(['verity', 'chile'], f10.bossTeam);
    assert(
      gSim.balls.some((b) => b.ballId === 'verity') && gSim.balls.some((b) => b.ballId === 'chile'),
      `Gauntlet setupAimPhase failed to spawn 'chile': [${gSim.balls.map((b) => b.ballId).join(', ')}]`
    );
    gSim.launchRound([0.1, -0.1], [Math.PI - 0.1, Math.PI + 0.1]);
    for (let t = 0; t < 60 * 15 && gSim.phase === PHASES.FIGHT; t++) {
      gSim.step(FIXED_DT);
    }
    return { times, gauntletEndPhase: gSim.phase };
  });

  runCase('T4-08', 'Scenario C3: 2v2 custom-shape Countryball tournament stability (12 battles)', () => {
    const matchups = [
      [['chile', 'germany'], ['kazakhstan', 'singapore']],
      [['egypt', 'nepal'], ['switzerland', 'mongolia']],
      [['poland', 'uk'], ['france', 'japan']],
      [['brazil', 'canada'], ['italy', 'southkorea']],
      [['india', 'mexico'], ['greece', 'israel']],
      [['chile', 'brazil'], ['mongolia', 'greece']],
    ];
    let runs = 0;
    for (let idx = 0; idx < matchups.length; idx++) {
      for (let rep = 0; rep < 2; rep++) {
        const [t1, t2] = rep === 0 ? matchups[idx] : [matchups[idx][1], matchups[idx][0]];
        for (const id of [...t1, ...t2]) assert(BALL_MAP[id], `Missing ball '${id}'`);
        const sim = new ArenaSimulation({ mode: MODES.SANDBOX, teamSize: 2, hearts: 1, seed: 710001 + idx * 10 + rep, headless: true });
        sim.startMatch({ skipDraft: true, teamSize: 2, hearts: 1 });
        sim.setupAimPhase(t1, t2);
        sim.launchRound([0.15, -0.15], [Math.PI - 0.15, Math.PI + 0.15]);
        for (let tick = 0; tick < 60 * 25 && sim.phase === PHASES.FIGHT; tick++) {
          sim.step(FIXED_DT);
          for (const b of sim.balls) {
            assert(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.angle ?? 0),
              `Non-finite 2v2 state in ${t1.join('+')} vs ${t2.join('+')}`);
          }
        }
        runs++;
      }
    }
    return { battles2v2: runs };
  });

  // ==================== SCENARIO D: ANTI-CLONE, SHAPES, P2P & DETERMINISM ====================
  runCase('T4-09', 'Scenario D1: 150-ball roster & 19 new Countryballs metadata audit', () => {
    assert(BALL_DEFS.length === 150, `Expected BALL_DEFS.length === 150, got ${BALL_DEFS.length}`);
    const seenIds = new Set();
    const seenNames = new Set();
    for (const def of BALL_DEFS) {
      assert(!seenIds.has(def.id), `Duplicate ID: ${def.id}`);
      assert(!seenNames.has(def.name), `Duplicate Name: ${def.name}`);
      seenIds.add(def.id);
      seenNames.add(def.name);
      assert(RARITY_META[def.rarity], `Invalid rarity on ${def.id}: ${def.rarity}`);
      assert(ABILITY_HANDLERS[def.id], `Missing ability handler on ${def.id}`);
    }
    for (const id of NEW_COUNTRYBALL_IDS) {
      const def = BALL_MAP[id];
      assert(def, `Missing required Countryball: ${id}`);
      assert(def.archetype === 'Countryball', `${id} archetype must be 'Countryball', got '${def.archetype}'`);
      assert(def.quote && def.quote.length >= 10 && def.details && def.details.length >= 15,
        `${id} missing quote/details`);
    }
    return { totalBalls: BALL_DEFS.length, newCountryballs: NEW_COUNTRYBALL_IDS.length };
  });

  runCase('T4-10', 'Scenario D2: Custom non-circular shape diversity gate (>= 5 distinct non-circular/vehicle Countryballs)', () => {
    const customCountryballs = [];
    const distinctShapes = new Set();
    for (const id of NEW_COUNTRYBALL_IDS) {
      const def = BALL_MAP[id];
      assert(def, `Missing Countryball: ${id}`);
      const shape = def.shape || 'circle';
      if (shape !== 'circle') {
        customCountryballs.push({ id, shape, shapeDims: def.shapeDims });
        distinctShapes.add(shape);
        assert(def.shapeDims && typeof def.shapeDims === 'object', `${id} (${shape}) missing shapeDims`);
      }
    }
    assert(BALL_MAP.chile?.shape === 'capsule', `chile must have shape='capsule', got ${BALL_MAP.chile?.shape}`);
    assert(BALL_MAP.germany?.shape === 'vehicle', `germany must have shape='vehicle', got ${BALL_MAP.germany?.shape}`);
    assert(customCountryballs.length >= 5, `Expected >= 5 non-circular/vehicle Countryballs, got ${customCountryballs.length}`);
    assert(distinctShapes.size >= 4, `Expected >= 4 distinct shape types (capsule, vehicle, rect, triangle/nepal), got ${distinctShapes.size}`);

    // Verify all custom shapes stay <= 220px max span so Sudden Death never traps them
    const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, headless: true });
    for (const c of customCountryballs) {
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(c.id, 'verity');
      sim.launchRound(0, Math.PI);
      const ext = sim.getBallExtent(sim.balls[0]);
      assert(ext.halfX * 2 <= 220 && ext.halfY * 2 <= 220,
        `${c.id} span (${(ext.halfX * 2).toFixed(1)}x${(ext.halfY * 2).toFixed(1)}) exceeds 220px Sudden Death limit`);
    }
    return { count: customCountryballs.length, shapes: Array.from(distinctShapes), customCountryballs };
  });

  runCase('T4-11', 'Scenario D3: Anti-clone entity/projectile/helper audit (zero bee/shadow_decoy reuse)', () => {
    const forbiddenKinds = new Set(['bee', 'shadow_decoy', 'skull_wisp']);
    const spawnedKinds = new Set();
    const handlerRefs = new Set();

    for (const id of NEW_COUNTRYBALL_IDS) {
      assert(BALL_MAP[id], `Missing Countryball: ${id}`);
      const h = ABILITY_HANDLERS[id];
      assert(h && !handlerRefs.has(h), `Duplicate or missing handler reference for ${id}`);
      handlerRefs.add(h);

      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed: 810001 + NEW_COUNTRYBALL_IDS.indexOf(id), headless: true });
      sim.startMatch({ skipDraft: true });
      sim.setupAimPhase(id, 'machinegun');
      sim.launchRound(0.25, Math.PI - 0.25);

      for (let t = 0; t < 60 * 12 && sim.phase === PHASES.FIGHT; t++) {
        for (const b of sim.balls) {
          if (b.hp < 50) b.hp = 80;
        }
        sim.step(FIXED_DT);
        for (const p of sim.projectiles) {
          if (p.owner === 1) {
            assert(!forbiddenKinds.has(p.kind), `${id} reused forbidden clone projectile kind '${p.kind}'`);
            spawnedKinds.add(`proj:${p.kind}`);
          }
        }
        for (const hz of sim.hazards) {
          if (hz.owner === 1) {
            assert(!forbiddenKinds.has(hz.kind), `${id} reused forbidden clone hazard kind '${hz.kind}'`);
            spawnedKinds.add(`haz:${hz.kind}${hz.variant ? ':' + hz.variant : ''}`);
          }
        }
        for (const hl of sim.helpers) {
          if (hl.owner === 1) {
            assert(!forbiddenKinds.has(hl.kind), `${id} reused forbidden clone helper kind '${hl.kind}'`);
            spawnedKinds.add(`help:${hl.kind}`);
          }
        }
      }
    }
    assert(spawnedKinds.size >= 14, `Expected >= 14 distinct spawned entity kinds/variants across 19 Countryballs, got ${spawnedKinds.size}`);
    return { uniqueEntityKindsCount: spawnedKinds.size, spawnedKinds: Array.from(spawnedKinds) };
  });

  runCase('T4-12', 'Scenario D4: P2P snapshot roundtrip & dead-reckoning for all custom shapes', () => {
    const customIds = ['chile', 'germany', 'kazakhstan', 'singapore', 'egypt', 'nepal', 'switzerland', 'mongolia'];
    for (const id of customIds) assert(BALL_MAP[id], `Missing custom Countryball '${id}'`);

    const synced = [];
    for (let i = 0; i < customIds.length; i += 2) {
      const a = customIds[i];
      const b = customIds[i + 1];
      const host = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 2, seed: 820001 + i });
      host.startMatch();
      host.setupAimPhase(a, b);
      host.launchRound(0.4, -2.2);
      for (let t = 0; t < 45; t++) host.step(FIXED_DT);

      const events = host.consumeEvents();
      const snap = encodeSnapshot(host, events, { lastId: 0 });
      const guest = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 2 });
      applySnapshot(guest, snap);

      for (let k = 0; k < host.balls.length; k++) {
        const hb = host.balls[k];
        const gb = guest.balls[k];
        assert(gb.shape === hb.shape, `Snapshot shape mismatch on ${hb.ballId}: ${gb.shape} != ${hb.shape}`);
        assert(Math.abs((gb.angle ?? 0) - (hb.angle ?? 0)) < 1e-3, `Snapshot angle mismatch on ${hb.ballId}`);
      }
      for (let s = 0; s < 10; s++) stepMirrorVisuals(guest, FIXED_DT);
      for (const gb of guest.balls) {
        assert(Number.isFinite(gb.x) && Number.isFinite(gb.y) && Number.isFinite(gb.angle ?? 0),
          `Dead-reckoning produced non-finite state on ${gb.ballId}`);
      }
      synced.push(`${a}/${b}`);
    }
    return { syncedPairs: synced };
  });

  runCase('T4-13', 'Scenario D5: Sudden Death wall shrink survival across all 19 new Countryballs', () => {
    const widths = {};
    for (let i = 0; i < NEW_COUNTRYBALL_IDS.length; i++) {
      const id = NEW_COUNTRYBALL_IDS[i];
      assert(BALL_MAP[id], `Missing Countryball '${id}'`);
      const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, suddenDeathStart: 2, seed: 830001 + i, headless: true });
      sim.startMatch({ skipDraft: true, suddenDeathStart: 2 });
      sim.setupAimPhase(id, 'titan');
      sim.launchRound(0.3, Math.PI - 0.3);
      for (let t = 0; t < 60 * 28; t++) {
        if (sim.phase !== PHASES.FIGHT) break;
        for (const b of sim.balls) b.hp = b.maxHp;
        sim.step(FIXED_DT);
        for (const b of sim.balls) {
          assert(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.angle ?? 0),
            `Non-finite state under Sudden Death for ${id}`);
        }
      }
      assert(sim.suddenDeathActive, `Sudden Death failed to activate for ${id}`);
      const w = sim.bounds.right - sim.bounds.left;
      assert(w < ARENA_SIZE && w >= MIN_ARENA_SIZE - 0.2, `Unexpected shrunk width for ${id}: ${w}`);
      widths[id] = Number(w.toFixed(1));
    }
    return { tested: NEW_COUNTRYBALL_IDS.length, widths };
  });

  runCase('T4-14', 'Scenario D6: Deterministic seeded replay for custom-shape Countryballs', () => {
    const pairs = [
      ['chile', 'germany', 840001],
      ['kazakhstan', 'nepal', 840002],
      ['singapore', 'mongolia', 840003],
    ];
    for (const [a, b, seed] of pairs) {
      assert(BALL_MAP[a] && BALL_MAP[b], `Missing ball in ${a} vs ${b}`);
      const runOnce = () => {
        const sim = new ArenaSimulation({ mode: MODES.SANDBOX, hearts: 1, seed, headless: true });
        sim.startMatch({ skipDraft: true });
        sim.setupAimPhase(a, b);
        sim.launchRound(0.35, -2.45);
        for (let t = 0; t < 60 * 15 && sim.phase === PHASES.FIGHT; t++) sim.step(FIXED_DT);
        return {
          roundTime: sim.roundTime,
          winner: sim.roundWinner,
          balls: sim.balls.map((x) => ({ id: x.ballId, hp: x.hp, x: x.x, y: x.y, angle: x.angle ?? 0 })),
        };
      };
      const r1 = runOnce();
      const r2 = runOnce();
      assert(r1.roundTime === r2.roundTime && r1.winner === r2.winner,
        `Non-deterministic outcome for ${a} vs ${b}`);
      assert(JSON.stringify(r1.balls) === JSON.stringify(r2.balls),
        `Non-deterministic final ball state for ${a} vs ${b}`);
    }
    return { deterministicPairs: pairs.length };
  });

  // ==================== SCENARIO E: VIDEO DIRECTOR (FEATURE 29) & E2E MODE FLOWS ====================
  function assertValidDirectorPlan(tl, plan, teamLabelHint) {
    assert(tl && tl.durationSec > 0 && tl.totalTicks > 0, `Invalid fight timeline duration: ${tl?.durationSec}`);
    assert(Array.isArray(tl.hpCurve) && tl.hpCurve.length >= 2, 'Timeline missing hpCurve samples');
    assert(Array.isArray(tl.events) && tl.events.length > 0, 'Timeline captured zero events');
    assert(plan && Array.isArray(plan.frames) && plan.frames.length > 10, 'Director plan missing frames');
    assert(plan.koVideoT > 0 && plan.totalVideoSec > plan.koVideoT, `Invalid koVideoT=${plan.koVideoT} vs totalVideoSec=${plan.totalVideoSec}`);

    let prevVideoT = -1;
    let prevSimT = -1;
    for (const f of plan.frames) {
      assert(Number.isFinite(f.videoT) && f.videoT > prevVideoT, `Non-monotonic videoT at frame ${f.videoT} <= ${prevVideoT}`);
      assert(Number.isFinite(f.simT) && f.simT >= prevSimT - 1e-9, `Non-monotonic simT at ${f.simT} < ${prevSimT}`);
      prevVideoT = f.videoT;
      prevSimT = f.simT;
    }

    assert(Array.isArray(plan.captions) && plan.captions.length >= 2, `Expected >= 2 director captions, got ${plan.captions?.length}`);
    for (let i = 0; i < plan.captions.length; i++) {
      const c = plan.captions[i];
      assert(c.text && c.text.length > 0 && c.endT > c.startT, `Invalid caption at index ${i}: ${JSON.stringify(c)}`);
      if (i > 0) {
        assert(plan.captions[i - 1].endT <= c.startT + 1e-6, `Overlapping captions [${i - 1}] and [${i}]`);
      }
    }
    if (teamLabelHint) {
      assert(
        plan.captions[0].text.toUpperCase().includes(teamLabelHint.toUpperCase()),
        `Intro caption '${plan.captions[0].text}' missing '${teamLabelHint}'`
      );
    }

    const srt = formatSrt(plan.captions);
    assert(srt.includes('1\n00:') && srt.includes(' --> '), 'Invalid SRT subtitle output');
    return srt;
  }

  runCase('T4-15', 'Video Director (Feature 29): recordFightTimeline & buildDirectorPlan for chile vs germany', () => {
    assert(BALL_MAP['chile'] && BALL_MAP['germany'], 'Missing chile or germany in BALL_MAP');
    const tl = recordFightTimeline({ team1: 'chile', team2: 'germany', seed: 9101, maxSec: 35 });
    const plan = buildDirectorPlan(tl);
    const srt = assertValidDirectorPlan(tl, plan, 'CHILE');
    assert(plan.audioEvents.length > 0, 'Expected non-empty audioEvents');
    return {
      durationSec: Number(tl.durationSec.toFixed(2)),
      winner: tl.winner,
      totalFrames: plan.totalFrames,
      captions: plan.captions.length,
      srtLines: srt.split('\n').length,
    };
  });

  runCase('T4-16', 'Video Director (Feature 29): recordFightTimeline & buildDirectorPlan for kazakhstan vs nepal', () => {
    assert(BALL_MAP['kazakhstan'] && BALL_MAP['nepal'], 'Missing kazakhstan or nepal in BALL_MAP');
    const tl = recordFightTimeline({ team1: 'kazakhstan', team2: 'nepal', seed: 9102, maxSec: 35 });
    const plan = buildDirectorPlan(tl);
    assertValidDirectorPlan(tl, plan, 'KAZAKHSTAN');
    assert(tl.totalDmgEvents > 0, 'Expected damage events in kazakhstan vs nepal timeline');
    return {
      durationSec: Number(tl.durationSec.toFixed(2)),
      highlights: tl.highlights.length,
      captions: plan.captions.length,
      audioEvents: plan.audioEvents.length,
    };
  });

  runCase('T4-17', 'Video Director (Feature 29): 2v2 Countryball brawl plan ([chile, singapore] vs [mongolia, greece])', () => {
    for (const id of ['chile', 'singapore', 'mongolia', 'greece']) {
      assert(BALL_MAP[id], `Missing '${id}' in BALL_MAP`);
    }
    const tl = recordFightTimeline({
      team1: ['chile', 'singapore'],
      team2: ['mongolia', 'greece'],
      seed: 9103,
      maxSec: 35,
    });
    const plan = buildDirectorPlan(tl);
    assert(tl.is2v2 === true, 'Expected is2v2=true on 2v2 timeline');
    assertValidDirectorPlan(tl, plan);
    assert(plan.captions[0].subtext.includes('2v2'), `Expected 2v2 subtext, got '${plan.captions[0].subtext}'`);
    return {
      durationSec: Number(tl.durationSec.toFixed(2)),
      totalFrames: plan.totalFrames,
      captions: plan.captions.length,
    };
  });

  runCase('T4-18', 'Video Director (Feature 29): scoutDramaticSeed for custom-shape Countryballs (singapore vs egypt)', () => {
    assert(BALL_MAP['singapore'] && BALL_MAP['egypt'], 'Missing singapore or egypt in BALL_MAP');
    const scouted = scoutDramaticSeed({
      team1: 'singapore',
      team2: 'egypt',
      attempts: 4,
      baseSeed: 20261213,
      maxSec: 30,
    });
    assert(scouted && scouted.timeline && Number.isFinite(scouted.score), 'scoutDramaticSeed failed to return valid result');
    const plan = buildDirectorPlan(scouted.timeline);
    assertValidDirectorPlan(scouted.timeline, plan);
    return { bestSeed: scouted.timeline.seed, score: scouted.score, durationSec: Number(scouted.timeline.durationSec.toFixed(2)) };
  });

  runCase('T4-19', 'Video Director (Feature 29): Deterministic replay parity for frames, captions & SRT (switzerland vs brazil)', () => {
    assert(BALL_MAP['switzerland'] && BALL_MAP['brazil'], 'Missing switzerland or brazil in BALL_MAP');
    const runDirector = () => {
      const tl = recordFightTimeline({ team1: 'switzerland', team2: 'brazil', seed: 9202, maxSec: 30 });
      const plan = buildDirectorPlan(tl);
      const srt = formatSrt(plan.captions);
      return { tl, plan, srt };
    };
    const a = runDirector();
    const b = runDirector();
    assertValidDirectorPlan(a.tl, a.plan, 'SWITZERLAND');
    assert(a.plan.totalFrames === b.plan.totalFrames, `Frame count mismatch: ${a.plan.totalFrames} != ${b.plan.totalFrames}`);
    assert(a.srt === b.srt, 'Director SRT output differed across identical seeds');
    assert(JSON.stringify(a.plan.audioEvents) === JSON.stringify(b.plan.audioEvents), 'Director audioEvents differed across identical seeds');
    return { totalFrames: a.plan.totalFrames, captions: a.plan.captions.length };
  });

  runCase('T4-20', 'Video Director (Feature 29): Circle Countryballs director coverage (poland vs japan, india vs mexico)', () => {
    for (const id of ['poland', 'japan', 'india', 'mexico']) {
      assert(BALL_MAP[id], `Missing '${id}' in BALL_MAP`);
    }
    const tl1 = recordFightTimeline({ team1: 'poland', team2: 'japan', seed: 9203, maxSec: 30 });
    const plan1 = buildDirectorPlan(tl1);
    assertValidDirectorPlan(tl1, plan1, 'POLAND');

    const tl2 = recordFightTimeline({ team1: 'india', team2: 'mexico', seed: 9204, maxSec: 30 });
    const plan2 = buildDirectorPlan(tl2);
    assertValidDirectorPlan(tl2, plan2, 'INDIA');

    return {
      polandJapanFrames: plan1.totalFrames,
      indiaMexicoFrames: plan2.totalFrames,
    };
  });

  runCase('T4-21', 'Scenario E1: Gauntlet Tower I & II Challenge Levels 1-5 compatibility with new Countryballs', () => {
    for (const id of ['chile', 'germany', 'nepal', 'greece']) {
      assert(BALL_MAP[id], `Missing '${id}' in BALL_MAP`);
    }
    for (const tower of GAUNTLET_TOWERS) {
      for (let f = 1; f <= 10; f++) {
        const floor = getGauntletFloor(f, tower.id);
        for (const bid of floor.bossTeam) {
          assert(BALL_MAP[bid], `Tower ${tower.id} F${f} boss '${bid}' missing in BALL_MAP`);
        }
      }
    }
    const ch5 = getChallengeDef(5);
    const f10 = getGauntletFloor(10, 'spire');
    const sim = new ArenaSimulation({
      mode: MODES.GAUNTLET,
      teamSize: 2,
      hearts: ch5.hearts,
      runRelics: ['titan_plating', 'overclocked', 'aegis_start'],
      bossHpScale: f10.bossHpScale * ch5.enemyHpMult,
      bossDmgScale: f10.bossDmgScale * ch5.enemyDmgMult,
      suddenDeathStart: ch5.suddenDeathSec,
      seed: 9301,
      headless: true,
    });
    sim.startMatch({
      mode: MODES.GAUNTLET,
      teamSize: 2,
      hearts: ch5.hearts,
      runRelics: ['titan_plating', 'overclocked', 'aegis_start'],
      bossHpScale: f10.bossHpScale * ch5.enemyHpMult,
      bossDmgScale: f10.bossDmgScale * ch5.enemyDmgMult,
      suddenDeathStart: ch5.suddenDeathSec,
      skipDraft: true,
    });
    sim.setupAimPhase(['chile', 'greece'], f10.bossTeam);
    assert(sim.balls.some((b) => b.ballId === 'chile') && sim.balls.some((b) => b.ballId === 'greece'), 'Failed to spawn Countryballs on Spire F10');
    sim.launchRound([0.1, -0.1], [Math.PI - 0.1, Math.PI + 0.1]);
    for (let t = 0; t < 60 * 10 && sim.phase === PHASES.FIGHT; t++) sim.step(FIXED_DT);
    return { spireF10EndPhase: sim.phase, dmgP1: sim.roundStats.dmgDealt[1] };
  });

  runCase('T4-22', 'Scenario E2: Full 150-ball progression cycle unlocking all 19 Countryballs', () => {
    assert(BALL_DEFS.length === 150, `Expected 150 balls, got ${BALL_DEFS.length}`);
    const rng = createSeededRng(9302);
    const prof = createDefaultProfile(rng);
    for (const id of NEW_COUNTRYBALL_IDS) {
      assert(BALL_MAP[id], `Missing '${id}' in BALL_MAP`);
      recordCombatProgress(prof, {
        mode: MODES.BOT,
        usedBalls: [id],
        wonRound: true,
        matchEnded: true,
        wonMatch: true,
        dmgDealt: 100,
      });
    }
    prof.sparks += 100000;
    for (const id of NEW_COUNTRYBALL_IDS) {
      const res = unlockBallDirect(prof, id);
      assert(res.ok || res.reason === 'Already unlocked', `Failed to unlock ${id}: ${res.reason}`);
    }
    let guard = 0;
    while (getUnlockedBallIds(prof).length < 150 && guard < 160) {
      const cap = openBallCapsule(prof, 'standard', rng);
      if (!cap.ok) break;
      guard++;
    }
    assert(getUnlockedBallIds(prof).length === 150, `Expected 150 unlocked, got ${getUnlockedBallIds(prof).length}`);
    return { unlocked: getUnlockedBallIds(prof).length, xp: prof.xp };
  });

  runCase('T4-23', 'Scenario E3: Cross-mode isolation (Bot & Online ignore Gauntlet relics & boss scaling)', () => {
    for (const id of ['chile', 'germany']) assert(BALL_MAP[id], `Missing '${id}' in BALL_MAP`);
    const makeAndCheck = (mode) => {
      const sim = new ArenaSimulation({
        mode,
        hearts: 1,
        runRelics: ['titan_plating', 'glass_cannon'],
        bossHpScale: 1.5,
        seed: 9303,
        headless: true,
      });
      sim.startMatch({
        mode,
        hearts: 1,
        runRelics: ['titan_plating', 'glass_cannon'],
        bossHpScale: 1.5,
        skipDraft: true,
      });
      sim.setupAimPhase('chile', 'germany');
      return {
        p1Hp: sim.balls[0].maxHp,
        p2Hp: sim.balls[1].maxHp,
        p1Relics: sim.getRelicsForOwner(1).length,
      };
    };
    const bot = makeAndCheck(MODES.BOT);
    const online = makeAndCheck(MODES.ONLINE);
    const gauntlet = makeAndCheck(MODES.GAUNTLET);
    assert(bot.p1Relics === 0 && online.p1Relics === 0, 'Relics leaked into Bot or Online mode');
    assert(gauntlet.p2Hp > online.p2Hp, `Gauntlet bossHpScale 1.5 failed to scale Germany HP (${gauntlet.p2Hp} vs ${online.p2Hp})`);
    return { bot, online, gauntlet };
  });

  runCase('T4-24', 'Scenario E4: P2P ability-active snapshot parity (germany, nepal, switzerland, southkorea, india, greece)', () => {
    const pairs = [
      ['germany', 'nepal'],
      ['switzerland', 'southkorea'],
      ['india', 'greece'],
    ];
    for (const [a, b] of pairs) {
      assert(BALL_MAP[a] && BALL_MAP[b], `Missing '${a}' or '${b}' in BALL_MAP`);
      const host = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 2, seed: 9304 });
      host.startMatch();
      host.setupAimPhase(a, b);
      host.launchRound(0.25, -2.5);
      for (let t = 0; t < 240 && host.phase === PHASES.FIGHT; t++) host.step(FIXED_DT);
      const snap = encodeSnapshot(host, host.consumeEvents(), { lastId: 0 });
      const guest = new ArenaSimulation({ mode: MODES.ONLINE, hearts: 2 });
      applySnapshot(guest, snap);
      for (let k = 0; k < host.balls.length; k++) {
        const hb = host.balls[k];
        const gb = guest.balls[k];
        assert(gb.ballId === hb.ballId && gb.shape === hb.shape, `Shape/ID mismatch on ${hb.ballId}`);
        assert(gb.facing === hb.facing, `Facing mismatch on ${hb.ballId}: ${gb.facing} != ${hb.facing}`);
        for (const val of Object.values(gb.state || {})) {
          if (typeof val === 'number') {
            assert(Number.isFinite(val), `Non-finite synced state value on ${gb.ballId}`);
          }
        }
      }
      stepMirrorVisuals(guest, FIXED_DT);
    }
    return { verifiedPairs: pairs.length };
  });

  return {
    tier: 4,
    name: 'Real-World Acceptance Scenarios',
    results,
  };
}
