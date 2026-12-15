/**
 * Personality-driven non-homing movement patterns for 20 iconic balls.
 * Strictly zero enemy-targeting: every pattern expresses the ball's personality
 * through crisp, unmistakable arena locomotion (using deterministic sim.rng).
 */

import { ARENA_SIZE, MAX_BALL_SPEED, MIN_BALL_SPEED } from './constants.js';

export const MOVEMENT_PROFILES = Object.freeze({
  // Original 16 signature patterns
  snake: 'slither',
  pacman: 'arcade_grid',
  chess: 'knight_hop',
  ufo: 'saucer_drift',
  ghost: 'wisp_float',
  tornado: 'cyclone_spiral',
  boomerang: 'curved_arc',
  pinata: 'pendulum_swing',
  ninja: 'zig_dash',
  knight: 'joust_charge',
  drill: 'bore_pulse',
  drum: 'beat_hop',
  lagswitch: 'rubberband_jitter',
  skibidi: 'chaotic_bob',
  brainrot: 'hyper_twitch',
  orbital: 'kepler_orbit',

  // Crisp, non-vertigo keepers from wave 2
  electric: 'spark_zig',
  anchor: 'heavy_sink',
  cloud: 'breeze_drift',
  hacker: 'glitch_step',
});

function ensureMoveState(sim, ball) {
  if (!ball._moveState) {
    const dir = sim.rng() < 0.5 ? -1 : 1;
    ball._moveState = {
      t: sim.rng() * 1.4,
      timer: 0.75 + sim.rng() * 0.45,
      phase: 0,
      dir,
      pauseTimer: 0,
      cardinal: Math.round(Math.atan2(ball.vy || 0, ball.vx || 1) / (Math.PI / 2)) & 3,
    };
  }
  return ball._moveState;
}

function rotateVelocity(ball, dAngle) {
  const c = Math.cos(dAngle);
  const s = Math.sin(dAngle);
  const vx = ball.vx;
  const vy = ball.vy;
  ball.vx = vx * c - vy * s;
  ball.vy = vx * s + vy * c;
}

function setVelocityAngle(ball, angle, speed) {
  ball.vx = Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
}

function getCap(ball) {
  return Math.max(MAX_BALL_SPEED, ball.customSpeedCap || 0);
}

function clampNudge(sim, ball, dx, dy) {
  const b = sim.bounds;
  const ext = sim.getBallExtent(ball);
  const minX = b.left - ext.minX;
  const maxX = b.right - ext.maxX;
  const minY = b.top - ext.minY;
  const maxY = b.bottom - ext.maxY;
  ball.x = minX <= maxX ? Math.max(minX, Math.min(maxX, ball.x + dx)) : (b.left + b.right) * 0.5;
  ball.y = minY <= maxY ? Math.max(minY, Math.min(maxY, ball.y + dy)) : (b.top + b.bottom) * 0.5;
}

/**
 * Applies a ball's non-homing personality movement pattern during updateBallMovement.
 * Returns { targetSpeedMult, skipSpeedRelax } hints for physics.js.
 */
export function applyPersonalityMovement(sim, ball, dt) {
  const pattern = MOVEMENT_PROFILES[ball.ballId];
  if (!pattern) return null;
  if (ball.stunTimer > 0 || ball.hookSpinTimer > 0 || ball.trappedCageId) return null;

  const ms = ensureMoveState(sim, ball);
  ms.t += dt;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed < 5) return null;

  const cap = getCap(ball);
  const b = sim.bounds;
  const arenaW = Math.max(180, b.right - b.left);
  const arenaH = Math.max(180, b.bottom - b.top);
  const cx = (b.left + b.right) * 0.5;
  const cy = (b.top + b.bottom) * 0.5;
  const shrinkScale = Math.max(0.45, Math.min(1, arenaW / ARENA_SIZE));

  switch (pattern) {
    case 'slither': {
      // Smooth sidewinding sinusoidal S-curve (signature Snake motion)
      const turnRate = Math.cos(ms.t * 5.2) * 2.55;
      rotateVelocity(ball, turnRate * dt);
      return null;
    }

    case 'arcade_grid': {
      // Classic 4-way cardinal maze runner with crisp 90-degree turns
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 0.85 + sim.rng() * 0.55;
        const turn = sim.rng() < 0.5 ? 1 : 3;
        ms.cardinal = (ms.cardinal + turn) & 3;
        setVelocityAngle(ball, ms.cardinal * (Math.PI / 2), speed);
      } else {
        const targetAng = ms.cardinal * (Math.PI / 2);
        const curAng = Math.atan2(ball.vy, ball.vx);
        let diff = targetAng - curAng;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        rotateVelocity(ball, diff * Math.min(1, dt * 10));
      }
      return null;
    }

    case 'knight_hop': {
      // Periodic rhythmic L-shaped Chess Knight jump bursts (~63.4 deg = atan2(2,1))
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 1.15;
        ms.dir = -ms.dir;
        const lAngle = Math.atan2(2, 1) * ms.dir;
        rotateVelocity(ball, lAngle);
        const burst = Math.min(cap, Math.max(speed * 1.28, (ball.baseSpeed || 320) * 1.32));
        const sp = Math.hypot(ball.vx, ball.vy) || 1;
        ball.vx = (ball.vx / sp) * burst;
        ball.vy = (ball.vy / sp) * burst;
        ms.phase = 0.24;
      }
      if (ms.phase > 0) {
        ms.phase = Math.max(0, ms.phase - dt);
        return { targetSpeedMult: 1.25 };
      }
      return { targetSpeedMult: 0.9 };
    }

    case 'saucer_drift': {
      // Uncanny UFO hover-stop followed by sharp erratic dart
      if (ms.pauseTimer > 0) {
        ms.pauseTimer -= dt;
        const damp = Math.exp(-9 * dt);
        ball.vx *= damp;
        ball.vy *= damp;
        if (ms.pauseTimer <= 0) {
          const dartAng = sim.rng() * Math.PI * 2;
          const dartSp = Math.min(cap, (ball.baseSpeed || 320) * 1.35);
          setVelocityAngle(ball, dartAng, dartSp);
        }
        return { skipSpeedRelax: true };
      }
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 1.45 + sim.rng() * 0.45;
        ms.pauseTimer = 0.17;
      } else {
        rotateVelocity(ball, Math.sin(ms.t * 3.1) * 0.95 * dt);
      }
      return null;
    }

    case 'wisp_float': {
      // Ethereal slow-fast floating waves with gentle lazy curves
      rotateVelocity(ball, Math.sin(ms.t * 1.9) * 1.15 * dt);
      const pulse = 0.85 + 0.3 * (0.5 + 0.5 * Math.sin(ms.t * 2.8));
      return { targetSpeedMult: pulse };
    }

    case 'cyclone_spiral': {
      // Sweeping cyclone loops across the arena (flips handedness on wall bounce)
      const curveRate = (1.55 / Math.max(0.65, shrinkScale)) * ms.dir;
      rotateVelocity(ball, curveRate * dt);
      return null;
    }

    case 'curved_arc': {
      // Sweeping boomerang return curve + lively body spin
      const curveRate = (1.28 / Math.max(0.65, shrinkScale)) * ms.dir;
      rotateVelocity(ball, curveRate * dt);
      if (ball.shape && ball.shape !== 'circle' && Math.abs(ball.angularVel || 0) < 4.5) {
        ball.angularVel = (ball.angularVel || 0) + ms.dir * 8 * dt;
      }
      return null;
    }

    case 'pendulum_swing': {
      // Hanging pinata pendulum pull around upper-center pivot
      const pivotX = cx;
      const pivotY = b.top + arenaH * 0.18;
      const dx = pivotX - ball.x;
      const dy = pivotY - ball.y;
      const d = Math.hypot(dx, dy) || 1;
      ball.vx += (dx / d) * 145 * dt;
      ball.vy += ((dy / d) * 90 + 145) * dt;
      return null;
    }

    case 'zig_dash': {
      // Elusive Ninja shadow zig-zag cutbacks (non-homing)
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 0.72 + sim.rng() * 0.2;
        ms.dir = -ms.dir;
        rotateVelocity(ball, 0.72 * ms.dir);
        const burst = Math.min(cap, Math.max(speed * 1.24, (ball.baseSpeed || 340) * 1.28));
        const sp = Math.hypot(ball.vx, ball.vy) || 1;
        ball.vx = (ball.vx / sp) * burst;
        ball.vy = (ball.vy / sp) * burst;
      }
      return null;
    }

    case 'joust_charge': {
      // Armored Knight cadence: steady trot -> straight high-speed joust gallop
      ms.timer -= dt;
      if (ms.phase === 0) {
        if (ms.timer <= 0) {
          ms.phase = 1;
          ms.timer = 0.65;
          const burst = Math.min(cap, (ball.baseSpeed || 320) * 1.44);
          const sp = Math.hypot(ball.vx, ball.vy) || 1;
          ball.vx = (ball.vx / sp) * burst;
          ball.vy = (ball.vy / sp) * burst;
        }
        return { targetSpeedMult: 0.82 };
      }
      if (ms.timer <= 0) {
        ms.phase = 0;
        ms.timer = 1.2;
      }
      return { targetSpeedMult: 1.42 };
    }

    case 'bore_pulse': {
      // Mechanical Drill rev-and-surge pulses with subtle jackhammer micro-wobble
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 0.9;
        ms.phase = 0.28;
      }
      rotateVelocity(ball, Math.sin(ms.t * 24) * 0.42 * dt);
      if (ms.phase > 0) {
        ms.phase = Math.max(0, ms.phase - dt);
        return { targetSpeedMult: 1.32 };
      }
      return { targetSpeedMult: 0.9 };
    }

    case 'beat_hop': {
      // 120 BPM musical Drum cadence (0.5s beat cycle)
      const beatFrac = (ms.t % 0.5) / 0.5;
      return { targetSpeedMult: beatFrac < 0.28 ? 1.36 : 0.82 };
    }

    case 'rubberband_jitter': {
      // Lag Switch packet-loss micro-freeze then velocity-axis rubberband snap
      if (ms.pauseTimer > 0) {
        ms.pauseTimer -= dt;
        if (ms.pauseTimer <= 0) {
          clampNudge(sim, ball, (ball.lastDirX || 1) * 22, (ball.lastDirY || 0) * 22);
        }
        return { targetSpeedMult: 0.18, skipSpeedRelax: false };
      }
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 1.15 + sim.rng() * 0.45;
        ms.pauseTimer = 0.09;
      }
      return null;
    }

    case 'chaotic_bob': {
      // Erratic Skibidi head-bobbing lateral jitter & speed hiccups
      rotateVelocity(ball, Math.sin(ms.t * 11.5) * 2.1 * dt);
      const hiccup = Math.sin(ms.t * 7.8) > 0.65 ? 1.24 : 0.94;
      return { targetSpeedMult: hiccup };
    }

    case 'hyper_twitch': {
      // Deterministic ADHD Brainrot micro-snaps & speed spikes
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 0.58 + sim.rng() * 0.25;
        const snap = (sim.rng() - 0.5) * 1.22;
        rotateVelocity(ball, snap);
        const burst = Math.min(cap, Math.max(MIN_BALL_SPEED, (ball.baseSpeed || 330) * (0.9 + sim.rng() * 0.45)));
        const sp = Math.hypot(ball.vx, ball.vy) || 1;
        ball.vx = (ball.vx / sp) * burst;
        ball.vy = (ball.vy / sp) * burst;
      }
      return null;
    }

    case 'kepler_orbit': {
      // Gentle Keplerian orbit around the ARENA CENTER (zero enemy targeting!)
      const rx = ball.x - cx;
      const ry = ball.y - cy;
      const r = Math.hypot(rx, ry) || 1;
      const targetOrbitR = Math.min(arenaW, arenaH) * 0.26;
      const tx = (-ry / r) * ms.dir;
      const ty = (rx / r) * ms.dir;
      const radialErr = (targetOrbitR - r) / Math.max(80, targetOrbitR);
      ball.vx += (tx * 210 + (rx / r) * radialErr * 230) * dt;
      ball.vy += (ty * 210 + (ry / r) * radialErr * 230) * dt;
      return null;
    }

    // --- Crisp, non-vertigo keepers from wave 2 ---

    case 'spark_zig': {
      // Electric: crisp crackling lightning-bolt jags every ~0.55s
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 0.52 + sim.rng() * 0.2;
        ms.dir = -ms.dir;
        rotateVelocity(ball, 0.48 * ms.dir);
      }
      return null;
    }

    case 'heavy_sink': {
      // Anchor: heavy iron-weight downward gravity pull across the arena
      ball.vy += 125 * dt;
      return { targetSpeedMult: 0.96 };
    }

    case 'breeze_drift': {
      // Storm Cloud: buoyant sky-float gently lifting toward the top of the arena
      ball.vy -= 90 * dt;
      return { targetSpeedMult: 0.95 };
    }

    case 'glitch_step': {
      // Hacker: crisp perpendicular micro-glitch sidestep every ~1.7s
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 1.65 + sim.rng() * 0.4;
        ms.dir = -ms.dir;
        const px = -(ball.lastDirY || 0) * 16 * ms.dir;
        const py = (ball.lastDirX || 1) * 16 * ms.dir;
        clampNudge(sim, ball, px, py);
      }
      return null;
    }

    default:
      return null;
  }
}

/**
 * Keeps personality movement patterns crisp and corner-proof on wall bounces.
 */
export function onMovementWallHit(sim, ball, wallHit) {
  const pattern = MOVEMENT_PROFILES[ball.ballId];
  if (!pattern || !wallHit) return;
  const ms = ensureMoveState(sim, ball);

  if (pattern === 'arcade_grid') {
    if (Math.abs(wallHit.nx) > 0.5) {
      ms.cardinal = wallHit.nx > 0 ? 0 : 2;
    } else if (Math.abs(wallHit.ny) > 0.5) {
      ms.cardinal = wallHit.ny > 0 ? 1 : 3;
    }
    const sp = Math.max(MIN_BALL_SPEED, Math.hypot(ball.vx, ball.vy));
    setVelocityAngle(ball, ms.cardinal * (Math.PI / 2), sp);
    ms.timer = 0.65 + sim.rng() * 0.5;
  } else if (pattern === 'cyclone_spiral' || pattern === 'curved_arc') {
    ms.dir = -ms.dir;
  } else if (pattern === 'kepler_orbit') {
    if (sim.rng() < 0.35) ms.dir = -ms.dir;
  }
}
