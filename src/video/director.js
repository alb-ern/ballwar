import { ArenaSimulation, createSeededRng } from '../sim/physics.js';
import { getBallDef } from '../sim/balls.js';
import { chooseBotAimAngle } from '../sim/ai.js';
import { FIXED_DT, MODES, PHASES, SUDDEN_DEATH_START_SEC } from '../sim/constants.js';

function shortName(ballId) {
  return getBallDef(ballId).name.replace(/\s+Ball$/i, '');
}

function teamLabel(ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  if (list.length === 1) return getBallDef(list[0]).name;
  return list.map(shortName).join(' + ');
}

function teamShort(ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  return list.map(shortName).join(' + ');
}

function getTeamHp(sim, owner) {
  let hp = 0;
  let maxHp = 0;
  for (const b of sim.balls) {
    if (b.owner !== owner) continue;
    if (b.hp > 0) hp += b.hp;
    maxHp += b.maxHp;
  }
  return { hp, maxHp: Math.max(1, maxHp) };
}

export function createSimForRun(config) {
  const team1 = Array.isArray(config.team1) ? config.team1 : [config.team1];
  const team2 = Array.isArray(config.team2) ? config.team2 : [config.team2];
  const is2v2 = team1.length === 2 || team2.length === 2;
  const seed = (config.seed >>> 0) || 1337;
  const suddenDeathStart =
    config.suddenDeathStart !== undefined ? config.suddenDeathStart : SUDDEN_DEATH_START_SEC;
  const teamRelics = {
    1: Array.isArray(config.teamRelics?.[1]) ? [...config.teamRelics[1]] : [],
    2: Array.isArray(config.teamRelics?.[2]) ? [...config.teamRelics[2]] : [],
  };

  const sim = new ArenaSimulation({
    mode: MODES.SANDBOX,
    teamSize: is2v2 ? 2 : 1,
    hearts: 1,
    suddenDeathStart,
    seed,
    teamRelics,
  });
  sim.startMatch({
    mode: MODES.SANDBOX,
    teamSize: is2v2 ? 2 : 1,
    hearts: 1,
    suddenDeathStart,
    skipDraft: true,
    teamRelics,
  });
  sim.setupAimPhase(is2v2 ? team1 : team1[0], is2v2 ? team2 : team2[0]);

  let angles1 = config.angles1;
  let angles2 = config.angles2;
  if (angles1 === undefined || angles2 === undefined) {
    const aimRng = createSeededRng((seed ^ 0x9e3779b9) >>> 0);
    const pick = (owner) => {
      const mine = sim.balls.filter((b) => b.owner === owner);
      const foes = sim.balls.filter((b) => b.owner !== owner);
      return mine.map((b, idx) => chooseBotAimAngle(b, foes[idx % foes.length] || foes[0], aimRng));
    };
    const a1 = pick(1);
    const a2 = pick(2);
    angles1 = is2v2 ? a1 : a1[0];
    angles2 = is2v2 ? a2 : a2[0];
  }

  sim.launchRound(angles1, angles2);
  return { sim, team1, team2, is2v2, angles1, angles2, teamRelics, suddenDeathStart };
}

/**
 * Runs one full deterministic fight and returns detailed timeline telemetry for scoring,
 * caption generation, time-remapping, and offline SFX synthesis.
 */
export function recordFightTimeline(config) {
  const setup = createSimForRun(config);
  const { sim, team1, team2, is2v2, angles1, angles2, teamRelics, suddenDeathStart } = setup;

  const maxTicks = Math.round((config.maxSec || 55) / FIXED_DT);
  const events = [];
  const highlights = [];
  const hpCurve = [];
  const seenTextRefs = new Set();

  // Track ball state snapshots for evolution / transformation detection
  const lastStages = new Map();
  for (const b of sim.balls) {
    lastStages.set(b.id, b.state?.stage || 1);
  }

  // Capture initial launch events
  for (const ev of sim.consumeEvents()) {
    events.push({ simT: 0, ...ev });
  }

  let leadOwner = 0;
  let leadChanges = 0;
  let lastActionT = 0;
  let longestGap = 0;
  let firstActionT = null;
  let totalDmgEvents = 0;
  let bigHits = 0;
  let webHits = 0;
  let websPlacedMax = 0;
  let maxStageReached = 1;
  let suddenDeathT = null;
  let prevHp1 = getTeamHp(sim, 1).hp;
  let prevHp2 = getTeamHp(sim, 2).hp;
  let prevBallCount = sim.balls.length;
  let lowHpFlag1 = false;
  let lowHpFlag2 = false;
  let comebackTagged = false;
  let minHp1 = prevHp1;
  let minHp2 = prevHp2;

  hpCurve.push({ simT: 0, hp1: prevHp1, hp2: prevHp2 });

  let ticks = 0;
  while (sim.phase === PHASES.FIGHT && ticks < maxTicks) {
    sim.step(FIXED_DT);
    ticks++;
    const simT = ticks * FIXED_DT;

    const batch = sim.consumeEvents();
    let tickHasAction = false;

    for (const ev of batch) {
      events.push({ simT, ...ev });
      if (ev.type === 'damage') {
        tickHasAction = true;
        totalDmgEvents++;
        if (ev.reason === 'web') webHits++;
        if ((ev.amount || 0) >= 12) {
          bigHits++;
          highlights.push({
            simT,
            kind: 'big_hit',
            priority: 7,
            sourceOwner: ev.sourceOwner,
            targetOwner: ev.targetOwner,
            amount: Math.round(ev.amount),
            reason: ev.reason,
          });
        } else if (ev.reason === 'web' && (webHits === 1 || webHits === 4 || webHits === 8)) {
          highlights.push({
            simT,
            kind: 'web_hit',
            priority: 5,
            sourceOwner: ev.sourceOwner,
            targetOwner: ev.targetOwner,
            amount: Math.round(ev.amount || 6),
            count: webHits,
          });
        } else if (ev.reason === 'hook_wall') {
          highlights.push({
            simT,
            kind: 'wall_slam',
            priority: 6,
            sourceOwner: ev.sourceOwner,
            targetOwner: ev.targetOwner,
            amount: Math.round(ev.amount || 11),
          });
        }
      } else if (ev.type === 'suddenDeath') {
        suddenDeathT = simT;
        tickHasAction = true;
        highlights.push({ simT, kind: 'sudden_death', priority: 9 });
      } else if (ev.type === 'ability') {
        if (ev.kind === 'train' || ev.kind === 'beamFire' || ev.kind === 'shackleSnap' || ev.kind === 'explode') {
          tickHasAction = true;
          highlights.push({ simT, kind: `ability_${ev.kind}`, priority: 6, owner: ev.owner });
        }
      }
    }

    // Detect state evolutions (e.g. Verity Stage 2 / Stage 3 Monster)
    for (const b of sim.balls) {
      const st = b.state?.stage || 1;
      const prevSt = lastStages.get(b.id) || 1;
      if (st > prevSt) {
        lastStages.set(b.id, st);
        maxStageReached = Math.max(maxStageReached, st);
        tickHasAction = true;
        events.push({ simT, type: 'levelUp', owner: b.owner, stage: st });
        highlights.push({
          simT,
          kind: 'evolution',
          priority: st >= 3 ? 10 : 8,
          owner: b.owner,
          ballId: b.ballId,
          stage: st,
          dmg: b.contactDmg,
          radius: b.radius,
        });
      }
    }

    // Track web count milestones
    const curWebs = sim.hazards.filter((h) => h.kind === 'web_line').length;
    if (curWebs > websPlacedMax) {
      websPlacedMax = curWebs;
      if (curWebs === 3) {
        const webOwner = sim.hazards.find((h) => h.kind === 'web_line')?.owner || 2;
        highlights.push({ simT, kind: 'web_setup', priority: 4, owner: webOwner, count: curWebs });
      }
    }

    // Track split / clone spikes
    if (sim.balls.length > prevBallCount) {
      tickHasAction = true;
      const newest = sim.balls[sim.balls.length - 1];
      highlights.push({
        simT,
        kind: 'multiply',
        priority: 6,
        owner: newest?.owner || 1,
        ballId: newest?.ballId,
        count: sim.balls.filter((b) => b.owner === newest?.owner && b.hp > 0).length,
      });
    }
    prevBallCount = sim.balls.length;

    // Inspect new dramatic floating texts for universal 120-ball callouts
    for (const ft of sim.floatingTexts) {
      if (seenTextRefs.has(ft)) continue;
      seenTextRefs.add(ft);
      const txt = String(ft.text || '').trim();
      if (!txt || /^[+-]?\d+$/.test(txt)) continue;
      if (/^(STAGE 2|MONSTER|SUDDEN DEATH|WALL SLAM)/i.test(txt)) continue;
      if (
        /REBIRTH|NUKE|BOOM|SHACKLED|FROZEN|BLADES|HOOKED|TOP 20|SPLIT|REFLECT|GLITCH|JACKPOT|MEGA|CHOMP|QUARANTINE|METEOR|WAAAH|FUSION|ACHOO|COUGH|PORD|PLECCATIVE|KEIS|EUROPA|BAYRAKTAR|KATYUSHA|WINTER|EAGLE STRIKE|GREAT WALL|STEADFAST|EUREKA|ADRENALINE|CAN'T HELP|TERREMOTO|ANDES|AUTOBAHN|DRIFT|POTASSIUM|URANIUM|PRISM|LAH|RA SUNBEAM|SAND WHIRL|RAWR|INTO SPACE|PLUNGER|TEA TIME|BROADSIDE|EN GARDE|PARRY|CROISSANT|IAIJUTSU|SAKURA|GOOOL|SLAPSHOT|ICE RINK|MARINARA|PIZZA|GOLD RESERVE|STEPPE|KHAN|APM|BEAT DROP|MONSOON|CHAKRA|THUNDER|FIESTA|LUCHA|PHALANX|ZEUS|SPARTA/i.test(
          txt
        )
      ) {
        tickHasAction = true;
        highlights.push({
          simT,
          kind: 'callout',
          priority: 6,
          text: txt,
          color: ft.color || '#facc15',
        });
      }
    }

    if (tickHasAction) {
      if (firstActionT === null) firstActionT = simT;
      longestGap = Math.max(longestGap, simT - lastActionT);
      lastActionT = simT;
    }

    const h1 = getTeamHp(sim, 1).hp;
    const h2 = getTeamHp(sim, 2).hp;
    minHp1 = Math.min(minHp1, h1);
    minHp2 = Math.min(minHp2, h2);

    // Lead tracking (require >= 8 HP margin to avoid micro-jitter)
    const curLead = h1 - h2 >= 8 ? 1 : h2 - h1 >= 8 ? 2 : leadOwner;
    if (leadOwner !== 0 && curLead !== 0 && curLead !== leadOwner) {
      leadChanges++;
      highlights.push({
        simT,
        kind: 'lead_change',
        priority: 6,
        owner: curLead,
        hp1: Math.ceil(h1),
        hp2: Math.ceil(h2),
      });
    }
    if (curLead !== 0) leadOwner = curLead;

    // Critical low-HP tension
    if (!lowHpFlag1 && h1 > 0 && h1 <= 28 && prevHp1 > 28) {
      lowHpFlag1 = true;
      highlights.push({ simT, kind: 'low_hp', priority: 7, owner: 1, hp: Math.ceil(h1), otherHp: Math.ceil(h2) });
    }
    if (!lowHpFlag2 && h2 > 0 && h2 <= 28 && prevHp2 > 28) {
      lowHpFlag2 = true;
      highlights.push({ simT, kind: 'low_hp', priority: 7, owner: 2, hp: Math.ceil(h2), otherHp: Math.ceil(h1) });
    }

    if (!comebackTagged && simT > 5) {
      if (minHp1 <= 30 && h1 > h2 + 6 && h1 > 0) {
        comebackTagged = true;
        highlights.push({ simT, kind: 'comeback', priority: 8, owner: 1 });
      } else if (minHp2 <= 30 && h2 > h1 + 6 && h2 > 0) {
        comebackTagged = true;
        highlights.push({ simT, kind: 'comeback', priority: 8, owner: 2 });
      }
    }

    prevHp1 = h1;
    prevHp2 = h2;

    if (ticks % 6 === 0 || sim.phase !== PHASES.FIGHT) {
      hpCurve.push({ simT, hp1: h1, hp2: h2 });
    }
  }

  const durationSec = ticks * FIXED_DT;
  const winner = sim.roundWinner || (prevHp1 > prevHp2 ? 1 : prevHp2 > prevHp1 ? 2 : 0);
  const winnerHp = Math.ceil(winner === 1 ? prevHp1 : winner === 2 ? prevHp2 : 0);
  const loserMinHp = winner === 1 ? minHp1 : minHp2;

  return {
    seed: (config.seed >>> 0) || 1337,
    team1,
    team2,
    is2v2,
    angles1,
    angles2,
    teamRelics,
    suddenDeathStart,
    durationSec,
    totalTicks: ticks,
    winner,
    winnerHp,
    loserMinHp,
    leadChanges,
    longestGap,
    firstActionT: firstActionT ?? 0,
    totalDmgEvents,
    bigHits,
    webHits,
    websPlacedMax,
    maxStageReached,
    suddenDeathT,
    events,
    highlights,
    hpCurve,
  };
}

/**
 * Evaluates a recorded fight's entertainment / highlight score for Shorts videos.
 */
export function scoreFightDrama(tl, opts = {}) {
  if (!tl || tl.winner === 0) return -1000;
  if (opts.preferWinner && tl.winner !== opts.preferWinner) return -500;

  let score = 0;

  // Ideal Shorts highlight length: 11s..26s
  if (tl.durationSec >= 11 && tl.durationSec <= 26) score += 32;
  else if (tl.durationSec >= 8 && tl.durationSec <= 33) score += 16;
  else if (tl.durationSec < 6 || tl.durationSec > 42) score -= 35;

  // Close finish excitement
  if (tl.winnerHp <= 18) score += 34;
  else if (tl.winnerHp <= 32) score += 24;
  else if (tl.winnerHp <= 50) score += 10;
  else if (tl.winnerHp >= 75) score -= 18;

  // Comeback drama (winner survived near-death!)
  if (tl.loserMinHp <= 25) score += 16;

  // Lead changes & back-and-forth momentum
  score += Math.min(4, tl.leadChanges) * 11;

  // Signature ability spectacle (e.g., Verity evolutions, webs, big hits)
  if (tl.maxStageReached >= 3) score += 28;
  else if (tl.maxStageReached === 2) score += 14;
  if (tl.webHits >= 3) score += Math.min(18, tl.webHits * 2.5);
  score += Math.min(6, tl.bigHits) * 5;
  score += Math.min(8, tl.highlights.length) * 2.5;

  // Crisp action density — penalize boring stalls
  const actionRate = tl.totalDmgEvents / Math.max(1, tl.durationSec);
  score += Math.min(16, actionRate * 9);
  if (tl.longestGap > 5.0) score -= (tl.longestGap - 5.0) * 8;
  if (tl.firstActionT > 3.0) score -= (tl.firstActionT - 3.0) * 6;

  // Mild bonus if Sudden Death adds tension right before climax
  if (tl.suddenDeathT !== null && tl.durationSec - tl.suddenDeathT <= 10) {
    score += 8;
  }

  return Number(score.toFixed(2));
}

/**
 * Scouts multiple seeds and picks the highest-drama match for video capture.
 */
export function scoutDramaticSeed(options = {}) {
  const attempts = Math.max(1, Number(options.attempts) || 80);
  const baseSeed = (Number(options.baseSeed) || 20261208) >>> 0;
  let best = null;
  let bestScore = -Infinity;

  for (let i = 0; i < attempts; i++) {
    const seed = (baseSeed + i * 7919 + 17) >>> 0;
    const tl = recordFightTimeline({ ...options, seed });
    const sc = scoreFightDrama(tl, options);
    if (sc > bestScore) {
      bestScore = sc;
      best = tl;
    }
  }

  return { timeline: best, score: bestScore };
}

function buildIntroCaption(team1, team2) {
  const d1 = getBallDef(team1[0]);
  const d2 = getBallDef(team2[0]);
  const name1 = teamShort(team1);
  const name2 = teamShort(team2);

  if (team1.length === 1 && team2.length === 1) {
    if (d1.id === 'verity' && d2.id === 'spider') {
      return {
        text: 'VERITY vs SPIDER!',
        subtext: 'Evolving Monster vs Tripwire Web Trapper — who survives?',
        accent: '#fbbf24',
      };
    }
    if (
      (d1.id === 'hydrogenbaby' && d2.id === 'coughingbomb') ||
      (d1.id === 'coughingbomb' && d2.id === 'hydrogenbaby')
    ) {
      return {
        text: 'HYDROGEN BABY vs COUGHING BOMB!',
        subtext: 'Thermonuclear Tantrum Infant vs Sick Sputtering Warhead — meme flipped!',
        accent: '#fde047',
      };
    }
    if (
      (d1.id === 'humanintelligence' && d2.id === 'claude') ||
      (d1.id === 'claude' && d2.id === 'humanintelligence')
    ) {
      return {
        text: `${name1.toUpperCase()} vs ${name2.toUpperCase()}!`,
        subtext: '300,000 years of evolution vs one polite AI — place your bets',
        accent: '#fde047',
      };
    }
    return {
      text: `${name1.toUpperCase()} vs ${name2.toUpperCase()}!`,
      subtext: `${d1.archetype} vs ${d2.archetype} — place your bets`,
      accent: '#38bdf8',
    };
  }
  return {
    text: `${name1.toUpperCase()} vs ${name2.toUpperCase()}!`,
    subtext: '2v2 Arena Clash — chaos only',
    accent: '#38bdf8',
  };
}

function describeHighlight(h, team1, team2) {
  const n1 = teamShort(team1);
  const n2 = teamShort(team2);
  const ownerName = (o) => (o === 1 ? n1 : n2);
  const otherName = (o) => (o === 1 ? n2 : n1);
  const ownerAccent = (o) => (o === 1 ? '#38bdf8' : '#fb7185');

  switch (h.kind) {
    case 'evolution': {
      const who = ownerName(h.owner);
      if (h.stage >= 3) {
        return {
          text: `BOSS MUSIC STARTS! ${who.toUpperCase()} HITS STAGE 3!`,
          subtext: `Massive ${h.radius}px unit — ${h.dmg} contact DMG per smack`,
          accent: '#ef4444',
        };
      }
      return {
        text: `${who.toUpperCase()} LEVELS UP → STAGE ${h.stage}!`,
        subtext: `Getting bigger (${h.radius}px) & hitting for ${h.dmg} DMG`,
        accent: '#fbbf24',
      };
    }
    case 'web_setup':
      return {
        text: `${ownerName(h.owner)} sets up a web trap!`,
        subtext: 'Every wall bounce stretches another 6-DMG tripwire',
        accent: '#a78bfa',
      };
    case 'web_hit': {
      const victim = ownerName(h.targetOwner);
      const trapper = ownerName(h.sourceOwner);
      if (h.count <= 1) {
        return {
          text: `${victim} walks right into ${trapper}'s web!`,
          subtext: `Tripwire slices for -${h.amount} HP`,
          accent: '#c084fc',
        };
      }
      return {
        text: `${trapper}'s webs are farming ${victim}!`,
        subtext: `${h.count} tripwires triggered so far`,
        accent: '#a78bfa',
      };
    }
    case 'big_hit': {
      const attacker = ownerName(h.sourceOwner);
      const victim = ownerName(h.targetOwner);
      return {
        text: `OUCH! -${h.amount} HP FROM ${attacker.toUpperCase()}!`,
        subtext: `${victim} felt that one in its soul`,
        accent: h.amount >= 30 ? '#ef4444' : ownerAccent(h.sourceOwner),
      };
    }
    case 'wall_slam':
      return {
        text: `WALL SLAM! -${h.amount} HP!`,
        subtext: `${ownerName(h.sourceOwner)} folds ${ownerName(h.targetOwner)} into the arena wall`,
        accent: '#f97316',
      };
    case 'sudden_death':
      return {
        text: 'SUDDEN DEATH! WALLS CLOSING IN!',
        subtext: 'No more running — settle it right now',
        accent: '#f43f5e',
      };
    case 'lead_change':
      return {
        text: `${ownerName(h.owner)} steals the lead!`,
        subtext: `Plot twist: ${n1} ${h.hp1} HP  vs  ${n2} ${h.hp2} HP`,
        accent: ownerAccent(h.owner),
      };
    case 'low_hp':
      return {
        text: `${ownerName(h.owner)} drops to ${h.hp} HP!`,
        subtext: `${otherName(h.owner)} smells victory — plot armor check?!`,
        accent: '#f43f5e',
      };
    case 'comeback':
      return {
        text: `${ownerName(h.owner).toUpperCase()} REFUSES TO LOSE!`,
        subtext: 'Main character arc just kicked in',
        accent: '#4ade80',
      };
    case 'multiply':
      return {
        text: `${ownerName(h.owner)} multiplies! (${h.count} active)`,
        subtext: 'Okay that feels slightly unfair',
        accent: '#34d399',
      };
    case 'callout': {
      let sub = 'Signature move just went off!';
      if (/EUREKA/i.test(h.text)) sub = 'Neuron activation — big brain shockwave!';
      else if (/ADRENALINE/i.test(h.text)) sub = 'Fight-or-flight kicked in — clutch mode!';
      else if (/CAN'T HELP/i.test(h.text)) sub = 'Politely refused that hit & beamed back';
      else if (/BAYRAKTAR TB2/i.test(h.text)) sub = 'Stealth drone slips right past radar!';
      else if (/BAYRAKTAR/i.test(h.text)) sub = 'Homing drone strike incoming!';
      else if (/ÇAY/i.test(h.text)) sub = 'Fresh tea break mid-fight — healed up!';
      return {
        text: `${h.text}`,
        subtext: sub,
        accent: h.color || '#facc15',
      };
    }
    default:
      return null;
  }
}

/**
 * Converts a recorded fight timeline into:
 *  - framePlan: exact simTime for every 60fps video frame (with intro, lull fast-forward, KO slow-mo, outro)
 *  - captions: timed, non-overlapping play-by-play captions mapped to videoTime
 *  - audioEvents: exact SFX triggers mapped to videoTime
 */
export function buildDirectorPlan(tl, opts = {}) {
  const fps = Math.max(24, Number(opts.fps) || 60);
  const dtFrame = 1 / fps;
  const introSec = opts.introSec !== undefined ? Number(opts.introSec) : 0.65;
  const outroSec = opts.outroSec !== undefined ? Number(opts.outroSec) : 2.1;
  const slowMoWindowSim = 0.65;
  const slowMoFactor = 0.36;
  const koFreezeSec = 0.14;

  // Identify quiet gaps (> 2.2s with no damage/suddenDeath/evolution) so we keep only the exciting flow
  const actionTimes = [0];
  for (const ev of tl.events) {
    if (ev.type === 'damage' || ev.type === 'suddenDeath' || ev.type === 'levelUp' || ev.type === 'clash') {
      actionTimes.push(ev.simT);
    }
  }
  actionTimes.push(tl.durationSec);
  actionTimes.sort((a, b) => a - b);

  const fastIntervals = [];
  for (let i = 0; i < actionTimes.length - 1; i++) {
    const a = actionTimes[i];
    const b = actionTimes[i + 1];
    if (b - a > 2.2) {
      fastIntervals.push([a + 0.35, b - 0.35]);
    }
  }

  function speedAtSimT(simT) {
    if (tl.durationSec > 1.2 && simT >= tl.durationSec - slowMoWindowSim) {
      return slowMoFactor;
    }
    for (const [s, e] of fastIntervals) {
      if (simT >= s && simT <= e) return 1.5;
    }
    return 1.0;
  }

  const frames = [];
  const simToVideo = [];

  // 1. Brief intro freeze at simT = 0 (clean arena + VS splash)
  const introFrames = Math.round(introSec * fps);
  for (let i = 0; i < introFrames; i++) {
    frames.push({
      videoT: frames.length * dtFrame,
      simT: 0,
      phase: 'intro',
      introProgress: i / Math.max(1, introFrames - 1),
      speed: 0,
    });
  }

  // 2. Main fight frames from simT = 0 -> tl.durationSec
  let simT = 0;
  while (simT < tl.durationSec) {
    const spd = speedAtSimT(simT);
    const vT = frames.length * dtFrame;
    const isSlowMo = tl.durationSec > 1.2 && simT >= tl.durationSec - slowMoWindowSim;
    frames.push({
      videoT: vT,
      simT,
      phase: isSlowMo ? 'slowmo' : 'fight',
      speed: spd,
    });
    simToVideo.push({ simT, videoT: vT });
    simT = Math.min(tl.durationSec, simT + dtFrame * spd);
    if (simT >= tl.durationSec - 1e-6) break;
  }

  const koVideoT = frames.length * dtFrame;
  simToVideo.push({ simT: tl.durationSec, videoT: koVideoT });

  // 3. Punchy KO impact freeze-frame
  const freezeFrames = Math.round(koFreezeSec * fps);
  for (let i = 0; i < freezeFrames; i++) {
    frames.push({
      videoT: frames.length * dtFrame,
      simT: tl.durationSec,
      phase: 'ko_freeze',
      koFlash: 1 - i / Math.max(1, freezeFrames),
      speed: 0,
    });
  }

  // 4. Clean Victory outro (particles gently linger, zero buttons!)
  const outroFrames = Math.round(outroSec * fps);
  for (let i = 0; i < outroFrames; i++) {
    frames.push({
      videoT: frames.length * dtFrame,
      simT: tl.durationSec,
      phase: 'outro',
      outroProgress: i / Math.max(1, outroFrames - 1),
      speed: 0,
    });
  }

  function mapSimToVideoT(targetSimT) {
    if (targetSimT <= 0) return introSec;
    if (targetSimT >= tl.durationSec) return koVideoT;
    let lo = 0;
    let hi = simToVideo.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (simToVideo[mid].simT < targetSimT) lo = mid + 1;
      else hi = mid;
    }
    return simToVideo[lo].videoT;
  }

  // Map SFX events to videoTime
  const audioEvents = [];
  for (const ev of tl.events) {
    audioEvents.push({
      ...ev,
      videoT: Number(mapSimToVideoT(ev.simT).toFixed(4)),
    });
  }
  // Ensure punchy KO chime at koVideoT
  audioEvents.push({ type: 'matchEnd', winner: tl.winner, videoT: Number(koVideoT.toFixed(4)) });

  // Build non-overlapping play-by-play captions
  const captions = [];
  if (Array.isArray(opts.customCaptions) && opts.customCaptions.length > 0) {
    for (const c of opts.customCaptions) {
      captions.push({
        startT: Number(c.startT) || 0,
        endT: Number(c.endT) || 2.5,
        text: String(c.text || ''),
        subtext: String(c.subtext || ''),
        accent: c.accent || '#38bdf8',
      });
    }
  } else {
    const introCap = buildIntroCaption(tl.team1, tl.team2);
    captions.push({
      startT: 0,
      endT: Math.min(koVideoT - 0.2, introSec + 2.1),
      ...introCap,
      priority: 10,
    });

    // Convert highlights to candidate captions sorted chronologically
    const candidates = [];
    for (const h of tl.highlights) {
      const desc = describeHighlight(h, tl.team1, tl.team2);
      if (!desc) continue;
      const vT = mapSimToVideoT(h.simT);
      if (vT < introSec + 1.2 || vT > koVideoT - 0.55) continue;
      candidates.push({
        startT: Math.max(introSec + 1.4, vT - 0.1),
        priority: h.priority || 5,
        kind: h.kind,
        ...desc,
      });
    }
    candidates.sort((a, b) => a.startT - b.startT || b.priority - a.priority);

    // Greedily select well-spaced captions (min 1.75s unless high-priority climax preempts)
    const chosen = [captions[0]];
    const usedText = new Set([captions[0].text]);
    for (const cand of candidates) {
      if (usedText.has(cand.text)) continue;
      const prev = chosen[chosen.length - 1];
      const gap = cand.startT - prev.startT;
      if (gap < 1.85) {
        if (cand.priority >= prev.priority + 2 && prev !== captions[0] && gap >= 0.9) {
          prev.endT = Math.max(prev.startT + 0.85, cand.startT - 0.05);
        } else {
          continue;
        }
      } else {
        prev.endT = Math.min(prev.endT, cand.startT - 0.05);
      }
      cand.endT = Math.min(koVideoT - 0.08, cand.startT + 2.75);
      if (cand.endT - cand.startT >= 0.75) {
        chosen.push(cand);
        usedText.add(cand.text);
      }
    }

    // Add a tense final countdown caption if there's a quiet stretch right before slow-mo KO
    const lastMid = chosen[chosen.length - 1];
    const slowStartVideoT = mapSimToVideoT(Math.max(0, tl.durationSec - slowMoWindowSim));
    if (slowStartVideoT - lastMid.endT > 1.2) {
      chosen.push({
        startT: Math.max(lastMid.endT + 0.05, slowStartVideoT - 0.9),
        endT: koVideoT - 0.05,
        text: 'ONE HIT DECIDES IT ALL!',
        subtext: 'Hold your breath...',
        accent: '#facc15',
        priority: 9,
      });
    }

    const totalVideoSec = frames.length * dtFrame;
    const winLabel = tl.winner === 1 ? teamLabel(tl.team1) : teamLabel(tl.team2);
    const closeFinish = tl.winnerHp <= 12;
    chosen.push({
      startT: koVideoT,
      endT: totalVideoSec,
      text: closeFinish ? `${winLabel.toUpperCase()} BARELY WINS!` : `KO! ${winLabel.toUpperCase()} TAKES IT!`,
      subtext: closeFinish
        ? `Survived on ${tl.winnerHp} HP — way too close!`
        : `Still standing with ${tl.winnerHp} HP left`,
      accent: tl.winner === 1 ? '#38bdf8' : '#fb7185',
      priority: 10,
    });

    captions.length = 0;
    captions.push(...chosen);
  }

  return {
    fps,
    totalFrames: frames.length,
    totalVideoSec: Number((frames.length * dtFrame).toFixed(3)),
    koVideoT: Number(koVideoT.toFixed(3)),
    introSec,
    outroSec,
    frames,
    captions,
    audioEvents,
  };
}

function fmtSrtTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const whole = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function formatSrt(captions) {
  return captions
    .map((c, idx) => {
      const body = c.subtext ? `${c.text}\n${c.subtext}` : c.text;
      return `${idx + 1}\n${fmtSrtTime(c.startT)} --> ${fmtSrtTime(c.endT)}\n${body}\n`;
    })
    .join('\n');
}
