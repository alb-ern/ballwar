/**
 * Personality-driven non-homing movement patterns for 38 iconic balls.
 * Strictly zero enemy-targeting: every pattern expresses the ball's personality
 * through deterministic arena traversal (using sim.rng), from bold signature
 * locomotion to subtle physical quirks.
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

  // 22 additional sensible & subtle personality patterns (38 total)
  spider: 'skitter_step',
  blackspider: 'skitter_step',
  anchor: 'heavy_sink',
  cloud: 'breeze_drift',
  meteor: 'gravity_arc',
  phoenix: 'thermal_glide',
  slime: 'jelly_hop',
  micro: 'dart_flea',
  electric: 'spark_zig',
  tsunami: 'tidal_surge',
  sandstorm: 'desert_gust',
  conductor: 'rail_cruise',
  chronos: 'time_pulse',
  hacker: 'glitch_step',
  sniper: 'perimeter_prowl',
  dice: 'tumble_roll',
  coughingbaby: 'wobble_crawl',
  discordmod: 'lumber_roll',
  brazil: 'samba_feint',
  kebab: 'spit_roast',
  eclipse: 'figure_eight',
  leech: 'inchworm_crawl',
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
      glideAge: 0,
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
  ms.glideAge += dt;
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

    // --- 22 Additional Sensible & Subtle Personality Patterns ---

    case 'skitter_step': {
      // Spider / Black Spider: subtle watchful crouch pause then brisk arachnid scuttle
      if (ms.pauseTimer > 0) {
        ms.pauseTimer -= dt;
        return { targetSpeedMult: 0.42 };
      }
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 1.55 + sim.rng() * 0.45;
        ms.pauseTimer = 0.14;
        ms.phase = 0.34;
        rotateVelocity(ball, (sim.rng() - 0.5) * 0.48);
      }
      if (ms.phase > 0) {
        ms.phase = Math.max(0, ms.phase - dt);
        return { targetSpeedMult: 1.22 };
      }
      return null;
    }

    case 'heavy_sink': {
      // Anchor: gentle iron-weight downward gravity pull across the arena
      ball.vy += 125 * dt;
      return { targetSpeedMult: 0.96 };
    }

    case 'breeze_drift': {
      // Storm Cloud: buoyant sky-float with soft upward lift & lazy crosswind
      ball.vy -= 85 * dt;
      ball.vx += Math.sin(ms.t * 1.45) * 95 * dt;
      return { targetSpeedMult: 0.95 };
    }

    case 'gravity_arc': {
      // Meteor: ballistic falling-star arc with mild downward gravity
      ball.vy += 105 * dt;
      return { targetSpeedMult: 1.04 };
    }

    case 'thermal_glide': {
      // Phoenix: graceful rhythmic wingbeat swells & soaring curved glides
      rotateVelocity(ball, Math.sin(ms.t * 1.65) * 0.72 * dt);
      const wingbeat = 0.9 + 0.24 * (0.5 + 0.5 * Math.sin(ms.t * 4.2));
      return { targetSpeedMult: wingbeat };
    }

    case 'jelly_hop': {
      // Slime: playful rhythmic squish-pause -> boing hop
      const cycle = (ms.t % 0.95) / 0.95;
      return { targetSpeedMult: cycle < 0.32 ? 1.26 : 0.84 };
    }

    case 'dart_flea': {
      // Micro: tiny skittish flea micro-darts
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 0.55 + sim.rng() * 0.25;
        rotateVelocity(ball, (sim.rng() - 0.5) * 0.75);
      }
      return { targetSpeedMult: 1.05 };
    }

    case 'spark_zig': {
      // Electric: subtle crackling lightning jags every ~0.55s
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 0.52 + sim.rng() * 0.2;
        ms.dir = -ms.dir;
        rotateVelocity(ball, 0.44 * ms.dir);
      }
      return null;
    }

    case 'tidal_surge': {
      // Tsunami: rolling ocean ebb & cresting surge with broad wave sway
      rotateVelocity(ball, Math.sin(ms.t * 1.8) * 0.65 * dt);
      const swell = 0.86 + 0.34 * (0.5 + 0.5 * Math.sin(ms.t * 2.4));
      return { targetSpeedMult: swell };
    }

    case 'desert_gust': {
      // Sandstorm: shifting ambient crosswind gusts drifting across the court
      ball.vx += Math.sin(ms.t * 1.25) * 115 * dt;
      ball.vy += Math.cos(ms.t * 0.95) * 115 * dt;
      return null;
    }

    case 'rail_cruise': {
      // Conductor: steady train cruising smoothly along crisp 8-way rail tracks
      const oct = Math.PI / 4;
      const curAng = Math.atan2(ball.vy, ball.vx);
      const snapped = Math.round(curAng / oct) * oct;
      let diff = snapped - curAng;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rotateVelocity(ball, diff * Math.min(1, dt * 4.5));
      return null;
    }

    case 'time_pulse': {
      // Chronos: subtle rhythmic time dilation (slow-mo warp -> fast-forward)
      const cycle = (ms.t % 2.1) / 2.1;
      if (cycle < 0.22) return { targetSpeedMult: 0.68 };
      if (cycle < 0.48) return { targetSpeedMult: 1.32 };
      return null;
    }

    case 'glitch_step': {
      // Hacker: subtle perpendicular micro-glitch sidestep every ~1.8s
      ms.timer -= dt;
      if (ms.timer <= 0) {
        ms.timer = 1.65 + sim.rng() * 0.4;
        ms.dir = -ms.dir;
        const px = -(ball.lastDirY || 0) * 15 * ms.dir;
        const py = (ball.lastDirX || 1) * 15 * ms.dir;
        clampNudge(sim, ball, px, py);
      }
      return null;
    }

    case 'perimeter_prowl': {
      // Sniper: subtly prefers outer arena sightlines (gentle drift away from dead center)
      const rx = ball.x - cx;
      const ry = ball.y - cy;
      const r = Math.hypot(rx, ry);
      const innerR = Math.min(arenaW, arenaH) * 0.22;
      if (r > 8 && r < innerR) {
        ball.vx += (rx / r) * 135 * dt;
        ball.vy += (ry / r) * 135 * dt;
      }
      return null;
    }

    case 'tumble_roll': {
      // Dice: rolls briskly off wall bounces then gently coasts down like a tumbling die
      const fresh = Math.max(0, 1 - ms.glideAge * 0.55);
      return { targetSpeedMult: 0.86 + fresh * 0.26 };
    }

    case 'wobble_crawl': {
      // Coughing Baby: mild uneven wobbly toddle with tiny cough hiccups
      rotateVelocity(ball, Math.sin(ms.t * 4.6) * 0.9 * dt);
      const cough = Math.sin(ms.t * 3.1) > 0.86 ? 0.74 : 1.02;
      return { targetSpeedMult: cough };
    }

    case 'lumber_roll': {
      // Discord Mod: sluggish lumbering acceleration that builds heavy momentum over long glides
      const build = Math.min(0.28, ms.glideAge * 0.14);
      return { targetSpeedMult: 0.86 + build };
    }

    case 'samba_feint': {
      // Brazil: playful subtle football/samba shoulder feints while dribbling
      rotateVelocity(ball, Math.sin(ms.t * 6.0) * 0.95 * dt);
      return null;
    }

    case 'spit_roast': {
      // Doner Kebab: smooth rotisserie sway with gentle rhythmic sizzle cadence
      rotateVelocity(ball, Math.sin(ms.t * 3.8) * 0.55 * dt);
      return { targetSpeedMult: 0.94 + 0.12 * (0.5 + 0.5 * Math.sin(ms.t * 5.0)) };
    }

    case 'figure_eight': {
      // Eclipse: sweeping cosmic figure-8 oscillation alternating CW and CCW arcs
      rotateVelocity(ball, Math.sin(ms.t * 1.35) * 1.45 * dt);
      return null;
    }

    case 'inchworm_crawl': {
      // Leech: subtle wriggling inchworm contract-and-stretch creep
      rotateVelocity(ball, Math.sin(ms.t * 7.2) * 0.65 * dt);
      const crawl = 0.78 + 0.44 * (0.5 + 0.5 * Math.sin(ms.t * 4.8));
      return { targetSpeedMult: crawl };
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
  ms.glideAge = 0;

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
  } else if (pattern === 'tumble_roll') {
    // Fresh energetic roll kick on wall bounce like a tossed die
    const sp = Math.min(getCap(ball), Math.max(Math.hypot(ball.vx, ball.vy) * 1.1, (ball.baseSpeed || 320) * 1.12));
    const cur = Math.hypot(ball.vx, ball.vy) || 1;
    ball.vx = (ball.vx / cur) * sp;
    ball.vy = (ball.vy / cur) * sp;
  }
}
