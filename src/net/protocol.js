import { PHASES } from '../sim/constants.js';

export function encodeSnapshot(sim, pendingEvents = [], fxWatermark = { lastId: 0 }) {
  const newTexts = [];
  for (const f of sim.floatingTexts) {
    if ((f._fxId || 0) > fxWatermark.lastId) {
      newTexts.push({
        x: Math.round(f.x),
        y: Math.round(f.y),
        vy: f.vy,
        text: f.text,
        color: f.color,
        ttl: f.ttl,
        maxTtl: f.maxTtl,
      });
    }
  }

  const newParticles = [];
  for (const p of sim.particles) {
    if ((p._fxId || 0) > fxWatermark.lastId) {
      newParticles.push({
        x: Math.round(p.x),
        y: Math.round(p.y),
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        radius: p.radius,
        color: p.color,
        ttl: p.ttl,
        maxTtl: p.maxTtl,
      });
    }
  }

  let maxSeen = fxWatermark.lastId;
  for (const f of sim.floatingTexts) maxSeen = Math.max(maxSeen, f._fxId || 0);
  for (const p of sim.particles) maxSeen = Math.max(maxSeen, p._fxId || 0);
  fxWatermark.lastId = maxSeen;

  return {
    type: 'snap',
    phase: sim.phase,
    teamSize: sim.teamSize,
    arenaSize: sim.arenaSize,
    minArenaSize: sim.minArenaSize,
    roundNumber: sim.roundNumber,
    roundTime: Number(sim.roundTime.toFixed(3)),
    suddenDeathActive: sim.suddenDeathActive,
    suddenDeathStart: sim.suddenDeathStart,
    roundWinner: sim.roundWinner,
    hearts: { ...sim.hearts },
    heartsToWin: sim.heartsToWin,
    selectedTeams: {
      1: [...(sim.selectedTeams?.[1] || [sim.selectedBallIds[1]])],
      2: [...(sim.selectedTeams?.[2] || [sim.selectedBallIds[2]])],
    },
    selectedBallIds: { ...sim.selectedBallIds },
    teamRelics: {
      1: [...(sim.teamRelics?.[1] || [])],
      2: [...(sim.teamRelics?.[2] || [])],
    },
    bounds: { ...sim.bounds },
    shakeTimer: sim.shakeTimer,
    shakeIntensity: sim.shakeIntensity,
    balls: sim.balls.map((b) => ({
      id: b.id,
      owner: b.owner,
      slotIndex: b.slotIndex ?? 0,
      aimAngle: b.aimAngle ?? 0,
      ballId: b.ballId,
      name: b.name,
      rarity: b.rarity,
      x: Math.round(b.x * 10) / 10,
      y: Math.round(b.y * 10) / 10,
      vx: Math.round(b.vx * 10) / 10,
      vy: Math.round(b.vy * 10) / 10,
      radius: Math.round(b.radius * 10) / 10,
      _defRadius: b._defRadius ?? b.radius,
      shape: b.shape || 'circle',
      shapeDims: b.shapeDims ? { ...b.shapeDims } : null,
      angle: Math.round((b.angle || 0) * 1000) / 1000,
      angularVel: Math.round((b.angularVel || 0) * 100) / 100,
      facing: b.facing ?? 1,
      hpRadius: b.hpRadius ?? null,
      visualBottomOffset: b.visualBottomOffset ?? 0,
      hp: Math.round(b.hp * 10) / 10,
      maxHp: b.maxHp,
      flashTimer: b.flashTimer,
      stunTimer: b.stunTimer,
      slowTimer: b.slowTimer,
      phaseTimer: b.phaseTimer,
      chillStacks: b.chillStacks,
      shieldAngle: b.shieldAngle,
      shieldHalfWidth: b.shieldHalfWidth,
      poisonTimer: b.poisonTimer,
      dashTimer: b.dashTimer,
      hookSpinTimer: b.hookSpinTimer,
      relicReflectTimer: b.relicReflectTimer || 0,
      tail: b.tail && b.tail.length ? b.tail.map((s) => ({ x: Math.round(s.x), y: Math.round(s.y), r: s.r })) : [],
      state: {
        stage: b.state?.stage,
        cur: b.state?.cur,
        mature: b.state?.mature,
        latchTargetId: b.state?.latchTargetId,
        locking: b.state?.locking,
        lockAngle: b.state?.lockAngle,
        phase: b.state?.phase,
        mode: b.state?.mode,
        charge: b.state?.charge,
        mult: b.state?.mult,
        coins: b.state?.coins,
        slotText: b.state?.slotText,
        _mimicId: b.state?._mimicId,
        drift: b.state?.drift,
        turbo: b.state?.turbo,
        chomp: b.state?.chomp,
        fuel: b.state?.fuel,
        stance: b.state?.stance,
        apm: b.state?.apm,
        beatPhase: b.state?.beatPhase,
        neutralShield: b.state?.neutralShield,
        goldStacks: b.state?.goldStacks,
        monsoon: b.state?.monsoon,
        kickCharge: b.state?.kickCharge,
        desiredAngle: b.state?.desiredAngle,
        forwardSpeed: b.state?.forwardSpeed,
        stacks: b.state?.stacks,
      },
    })),
    hazards: sim.hazards.map((h) => ({
      id: h.id,
      kind: h.kind,
      variant: h.variant,
      owner: h.owner,
      x: h.x,
      y: h.y,
      x1: h.x1,
      y1: h.y1,
      x2: h.x2,
      y2: h.y2,
      nx: h.nx,
      ny: h.ny,
      radius: h.radius,
      currentRadius: h.currentRadius,
      blastRadius: h.blastRadius,
      portalColor: h.portalColor,
      w: h.w,
      h: h.h,
      width: h.width,
      struck: h.struck,
      delay: h.delay,
      fuse: h.fuse,
      roll: h.roll,
      armTimer: h.armTimer,
      telegraph: h.telegraph,
      horizontal: h.horizontal,
      angle: h.angle,
      facing: h.facing,
      flashTimer: h.flashTimer,
      ttl: h.ttl,
    })),
    projectiles: sim.projectiles.map((p) => ({
      id: p.id,
      kind: p.kind,
      piece: p.piece,
      owner: p.owner,
      parentId: p.parentId,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      vx: Math.round(p.vx * 10) / 10,
      vy: Math.round(p.vy * 10) / 10,
      radius: p.radius,
      angle: p.angle,
      color: p.color,
      ttl: p.ttl,
    })),
    helpers: sim.helpers.map((h) => ({
      id: h.id,
      kind: h.kind,
      parentId: h.parentId,
      x: Math.round(h.x * 10) / 10,
      y: Math.round(h.y * 10) / 10,
      orbitAngle: h.orbitAngle,
      orbitRadius: h.orbitRadius,
      hitRadius: h.hitRadius,
      radius: h.radius,
      angle: h.angle,
      facing: h.facing,
      dmg: h.dmg,
      charge: h.charge,
      hitsLeft: h.hitsLeft,
    })),
    texts: newTexts,
    particles: newParticles,
    events: pendingEvents,
  };
}

export function applySnapshot(mirrorSim, snap) {
  const prevTrails = new Map();
  for (const b of mirrorSim.balls) {
    prevTrails.set(b.id, b.trail || []);
  }

  mirrorSim.phase = snap.phase;
  if (snap.teamSize != null) mirrorSim.setTeamSize(snap.teamSize);
  if (snap.arenaSize != null) mirrorSim.arenaSize = snap.arenaSize;
  if (snap.minArenaSize != null) mirrorSim.minArenaSize = snap.minArenaSize;
  mirrorSim.roundNumber = snap.roundNumber;
  mirrorSim.roundTime = snap.roundTime;
  mirrorSim.suddenDeathActive = snap.suddenDeathActive;
  mirrorSim.suddenDeathStart = snap.suddenDeathStart;
  mirrorSim.roundWinner = snap.roundWinner;
  mirrorSim.hearts = { ...snap.hearts };
  mirrorSim.heartsToWin = snap.heartsToWin;
  if (snap.selectedTeams) {
    mirrorSim.selectedTeams = {
      1: [...(snap.selectedTeams[1] || [])],
      2: [...(snap.selectedTeams[2] || [])],
    };
  }
  mirrorSim.selectedBallIds = { ...snap.selectedBallIds };
  if (snap.teamRelics && typeof mirrorSim.setTeamRelics === 'function') {
    mirrorSim.setTeamRelics(snap.teamRelics);
  }
  mirrorSim.bounds = { ...snap.bounds };
  mirrorSim.shakeTimer = Math.max(mirrorSim.shakeTimer || 0, snap.shakeTimer || 0);
  mirrorSim.shakeIntensity = Math.max(mirrorSim.shakeIntensity || 0, snap.shakeIntensity || 0);

  mirrorSim.balls = snap.balls.map((b) => {
    const trail = prevTrails.get(b.id) || [];
    trail.push({ x: b.x, y: b.y });
    if (trail.length > 9) trail.shift();
    return {
      shape: 'circle',
      shapeDims: null,
      angle: 0,
      angularVel: 0,
      facing: 1,
      hpRadius: null,
      visualBottomOffset: 0,
      ...b,
      _defRadius: b._defRadius ?? b.radius,
      trail,
    };
  });

  mirrorSim.hazards = snap.hazards || [];
  mirrorSim.projectiles = snap.projectiles || [];
  mirrorSim.helpers = snap.helpers || [];

  if (snap.texts && snap.texts.length) {
    mirrorSim.floatingTexts.push(...snap.texts);
  }
  if (snap.particles && snap.particles.length) {
    mirrorSim.particles.push(...snap.particles);
  }
}

export function stepMirrorVisuals(mirrorSim, dt) {
  mirrorSim.updateFX(dt);
  if (mirrorSim.phase !== PHASES.FIGHT) return;

  // Light dead-reckoning between 30Hz host snapshots so 60fps canvas stays silky smooth
  const b = mirrorSim.bounds;
  for (const ball of mirrorSim.balls) {
    if (ball.stunTimer > 0) continue;
    if (ball.angularVel) {
      ball.angle = (ball.angle || 0) + ball.angularVel * dt;
    }
    const ext =
      typeof mirrorSim.getBallExtent === 'function'
        ? mirrorSim.getBallExtent(ball)
        : { minX: -ball.radius, maxX: ball.radius, minY: -ball.radius, maxY: ball.radius };
    const eMinX = ext.minX ?? -(ext.halfX ?? ball.radius);
    const eMaxX = ext.maxX ?? (ext.halfX ?? ball.radius);
    const eMinY = ext.minY ?? -(ext.halfY ?? ball.radius);
    const eMaxY = ext.maxY ?? (ext.halfY ?? ball.radius);
    const minX = b.left - eMinX;
    const maxX = b.right - eMaxX;
    const minY = b.top - eMinY;
    const maxY = b.bottom - eMaxY;
    ball.x = minX <= maxX ? Math.max(minX, Math.min(maxX, ball.x + ball.vx * dt)) : (b.left + b.right) * 0.5;
    ball.y = minY <= maxY ? Math.max(minY, Math.min(maxY, ball.y + ball.vy * dt)) : (b.top + b.bottom) * 0.5;
  }
  for (const p of mirrorSim.projectiles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (typeof p.ttl === 'number') p.ttl = Math.max(0, p.ttl - dt);
  }
}
