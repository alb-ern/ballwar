import {
  ARENA_SIZE,
  ARENA_SIZE_2V2,
  BASE_CONTACT_DMG,
  CONTACT_COOLDOWN_SEC,
  DEFAULT_HEARTS,
  FIXED_DT,
  MAX_BALL_SPEED,
  MAX_TEAM_BALLS,
  MIN_ARENA_SIZE,
  MIN_ARENA_SIZE_2V2,
  MIN_BALL_SPEED,
  MODES,
  PHASES,
  SUDDEN_DEATH_SHRINK_RATE,
  SUDDEN_DEATH_START_SEC,
} from './constants.js';
import { getBallDef } from './balls.js';
import { ABILITY_HANDLERS } from './abilities.js';
import { getBallTuning, getEffectiveBallHp } from './balanceTuning.js';
import {
  applyRelicsOnBallHit,
  applyRelicsOnBeforeDeath,
  applyRelicsOnDamagePrevent,
  applyRelicsOnDealDamage,
  applyRelicsOnEnemyDeath,
  applyRelicsOnInit,
  applyRelicsOnTakeDamage,
  applyRelicsOnUpdate,
  applyRelicsOnWallHit,
  getRelicCollisionImpulseMult,
  getRelicCritMult,
  getRelicDmgMult,
  getRelicEnemyProjSpeedMult,
  getRelicExecuteMult,
  getRelicProjBounceBonus,
  getRelicProjBounceDmgRatio,
  getRelicRadiusMult,
  getRelicShrinkConfig,
  getRelicSpinMult,
  hasCenterMonolithRelic,
  hasCornerPortalsRelic,
  hasHeavyGravityRelic,
  hasSplitShotRelic,
  hasTwinCastRelic,
} from './gauntlet.js';
import { applyPersonalityMovement, onMovementWallHit } from './movement.js';

export function createSeededRng(seed = Date.now()) {
  let s = seed >>> 0 || 123456789;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pointToSegmentDistSq(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-6) {
    const dx = px - x1;
    const dy = py - y1;
    return dx * dx + dy * dy;
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
  const cx = x1 + t * vx;
  const cy = y1 + t * vy;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function normalizeAngle(a) {
  let out = Number.isFinite(a) ? a : 0;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function getShapeScale(ball) {
  const defR = ball._defRadius || ball.radius || 50;
  if (!(defR > 0) || !(ball.radius > 0)) return 1;
  return Math.max(0.5, Math.min(1.75, ball.radius / defR));
}

export function getCapsuleSegment(ball) {
  const s = getShapeScale(ball);
  const d = ball.shapeDims || {};
  const hl = (d.halfLen ?? 72) * s;
  const cr = (d.capRadius ?? 21) * s;
  const ang = Number.isFinite(ball.angle) ? ball.angle : 0;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  return {
    ax: ball.x - ux * hl,
    ay: ball.y - uy * hl,
    bx: ball.x + ux * hl,
    by: ball.y + uy * hl,
    halfLen: hl,
    capRadius: cr,
    ux,
    uy,
  };
}

export function getBallConvexParts(ball) {
  const shape = ball.shape || 'circle';
  if (shape === 'circle' || shape === 'capsule') return null;

  const s = getShapeScale(ball);
  const ang = Number.isFinite(ball.angle) ? ball.angle : 0;
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const d = ball.shapeDims || {};
  const rot = (lx, ly) => ({
    x: ball.x + lx * c - ly * sn,
    y: ball.y + lx * sn + ly * c,
  });

  if (shape === 'rect' || shape === 'vehicle') {
    const hw = (d.halfW ?? ball.radius) * s;
    const hh = (d.halfH ?? ball.radius * 0.6) * s;
    return [[rot(-hw, -hh), rot(hw, -hh), rot(hw, hh), rot(-hw, hh)]];
  }

  if (shape === 'triangle') {
    const R = (d.triRadius ?? ball.radius * 1.15) * s;
    const verts = [];
    for (let k = 0; k < 3; k++) {
      const ak = ang - Math.PI / 2 + (k * Math.PI * 2) / 3;
      verts.push({
        x: ball.x + Math.cos(ak) * R,
        y: ball.y + Math.sin(ak) * R,
      });
    }
    return [verts];
  }

  if (shape === 'poly') {
    const parts = d.parts;
    if (!parts) return null;
    return parts.map((part) => part.map(([lx, ly]) => rot(lx * s, ly * s)));
  }

  if (shape === 'nepal') {
    const hw = (d.halfW ?? 52) * s;
    const hh = (d.halfH ?? 56) * s;
    const upper = [rot(-hw, -hh), rot(hw, -0.16 * hh), rot(-hw, -0.16 * hh)];
    const lower = [rot(-hw, -0.16 * hh), rot(-0.08 * hw, -0.16 * hh), rot(hw, hh), rot(-hw, hh)];
    return [upper, lower];
  }

  return null;
}

export function getBallInertia(ball) {
  const m = Math.max(0.2, ball.mass || 1);
  const s = getShapeScale(ball);
  const d = ball.shapeDims || {};
  let raw;
  switch (ball.shape) {
    case 'capsule': {
      const L = 2 * (d.halfLen ?? 72) * s;
      const cr = (d.capRadius ?? 21) * s;
      raw = m * ((L * L) / 12 + cr * cr * 0.5);
      break;
    }
    case 'rect':
    case 'vehicle': {
      const w = 2 * (d.halfW ?? ball.radius) * s;
      const h = 2 * (d.halfH ?? ball.radius * 0.6) * s;
      raw = (m * (w * w + h * h)) / 12;
      break;
    }
    case 'triangle': {
      const R = (d.triRadius ?? ball.radius * 1.15) * s;
      raw = 0.25 * m * R * R;
      break;
    }
    case 'poly': {
      // Exact 2D shoelace triangle-fan moment of inertia around origin across convex parts
      let totalArea2 = 0;
      let inertiaSum = 0;
      for (const part of d.parts || []) {
        const n = part.length;
        if (n < 3) continue;
        for (let i = 0; i < n; i++) {
          const [x1, y1] = part[i];
          const [x2, y2] = part[(i + 1) % n];
          const cross = Math.abs(x1 * y2 - x2 * y1);
          totalArea2 += cross;
          inertiaSum += cross * (x1 * x1 + x1 * x2 + x2 * x2 + y1 * y1 + y1 * y2 + y2 * y2);
        }
      }
      raw = totalArea2 > 1e-4
        ? (m * (inertiaSum / (6 * totalArea2))) * s * s * 2.0
        : 0.5 * m * ball.radius * ball.radius;
      break;
    }
    case 'nepal': {
      const w = 2 * (d.halfW ?? 52) * s;
      const h = 2 * (d.halfH ?? 56) * s;
      raw = (m * (w * w + h * h)) / 10;
      break;
    }
    default:
      raw = 0.5 * m * ball.radius * ball.radius;
  }
  return Math.max(m * 950, raw);
}

/** Max angular velocity (rad/s) for non-circular shapes so rotation stays slow, heavy, and controlled. */
export const MAX_ANGULAR_VEL = 2.6;
export const MAX_ANGULAR_VEL_CHILE = 4.2;

export function getMaxAngularVel(ball, spinBoost = 1) {
  if (ball?.ballId === 'chile') return MAX_ANGULAR_VEL_CHILE;
  const relicBoost = spinBoost > 1 ? Math.min(0.8, (spinBoost - 1) * 0.8) : 0;
  return MAX_ANGULAR_VEL + relicBoost;
}

export function clampAngularVel(ball, w, spinBoost = 1) {
  if (!Number.isFinite(w)) return 0;
  const cap = getMaxAngularVel(ball, spinBoost);
  return Math.max(-cap, Math.min(cap, w));
}

export function getBallExtent(ball) {
  const shape = ball.shape || 'circle';
  if (shape === 'circle') {
    const r = ball.radius;
    return { halfX: r, halfY: r, minX: -r, maxX: r, minY: -r, maxY: r, maxRadius: r };
  }
  if (shape === 'capsule') {
    const cap = getCapsuleSegment(ball);
    const hx = Math.abs(cap.ux) * cap.halfLen + cap.capRadius;
    const hy = Math.abs(cap.uy) * cap.halfLen + cap.capRadius;
    return {
      halfX: hx,
      halfY: hy,
      minX: -hx,
      maxX: hx,
      minY: -hy,
      maxY: hy,
      maxRadius: cap.halfLen + cap.capRadius,
    };
  }
  if (shape === 'rect' || shape === 'vehicle') {
    const s = getShapeScale(ball);
    const d = ball.shapeDims || {};
    const hw = (d.halfW ?? ball.radius) * s;
    const hh = (d.halfH ?? ball.radius * 0.6) * s;
    const ang = Number.isFinite(ball.angle) ? ball.angle : 0;
    const c = Math.abs(Math.cos(ang));
    const sn = Math.abs(Math.sin(ang));
    const hx = c * hw + sn * hh;
    const hy = sn * hw + c * hh;
    return {
      halfX: hx,
      halfY: hy,
      minX: -hx,
      maxX: hx,
      minY: -hy,
      maxY: hy,
      maxRadius: Math.hypot(hw, hh),
    };
  }
  const parts = getBallConvexParts(ball);
  if (!parts || parts.length === 0) {
    const r = ball.radius;
    return { halfX: r, halfY: r, minX: -r, maxX: r, minY: -r, maxY: r, maxRadius: r };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxRadius = 0;
  for (const verts of parts) {
    for (const v of verts) {
      const rx = v.x - ball.x;
      const ry = v.y - ball.y;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
      const mr = Math.hypot(rx, ry);
      if (mr > maxRadius) maxRadius = mr;
    }
  }
  return {
    halfX: Math.max(Math.abs(minX), Math.abs(maxX)),
    halfY: Math.max(Math.abs(minY), Math.abs(maxY)),
    minX,
    maxX,
    minY,
    maxY,
    maxRadius,
  };
}

function segmentToSegmentClosest(p1x, p1y, q1x, q1y, p2x, p2y, q2x, q2y) {
  const d1x = q1x - p1x;
  const d1y = q1y - p1y;
  const d2x = q2x - p2x;
  const d2y = q2y - p2y;
  const rx = p1x - p2x;
  const ry = p1y - p2y;
  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;
  let s = 0;
  let t = 0;
  if (a <= 1e-8 && e <= 1e-8) {
    s = 0;
    t = 0;
  } else if (a <= 1e-8) {
    s = 0;
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-8) {
      t = 0;
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y;
      const denom = a * e - b * b;
      if (denom > 1e-6 * a * e) {
        s = Math.max(0, Math.min(1, (b * f - c * e) / denom));
        t = (b * s + f) / e;
        if (t < 0) {
          t = 0;
          s = Math.max(0, Math.min(1, -c / a));
        } else if (t > 1) {
          t = 1;
          s = Math.max(0, Math.min(1, (b - c) / a));
        }
      } else {
        // Nearly parallel segments: project B onto A's [0, 1] range and use overlap midpoint
        const s0 = ((p2x - p1x) * d1x + (p2y - p1y) * d1y) / a;
        const s1 = ((q2x - p1x) * d1x + (q2y - p1y) * d1y) / a;
        const lo = Math.max(0, Math.min(s0, s1));
        const hi = Math.min(1, Math.max(s0, s1));
        if (lo <= hi) {
          s = 0.5 * (lo + hi);
        } else {
          s = Math.max(s0, s1) < 0 ? 0 : 1;
        }
        t = Math.max(0, Math.min(1, (b * s + f) / e));
      }
    }
  }
  const c1x = p1x + d1x * s;
  const c1y = p1y + d1y * s;
  const c2x = p2x + d2x * t;
  const c2y = p2y + d2y * t;
  const dx = c2x - c1x;
  const dy = c2y - c1y;
  const distSq = dx * dx + dy * dy;
  return { ax: c1x, ay: c1y, bx: c2x, by: c2y, distSq, dist: Math.sqrt(distSq) };
}

function getPolyCentroid(verts) {
  let cx = 0;
  let cy = 0;
  for (const v of verts) {
    cx += v.x;
    cy += v.y;
  }
  const inv = 1 / verts.length;
  return { x: cx * inv, y: cy * inv };
}

function getPolyEdgeNormals(verts) {
  const c = getPolyCentroid(verts);
  const normals = [];
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const elen = Math.hypot(ex, ey);
    if (elen <= 1e-8) continue;
    let nx = ey / elen;
    let ny = -ex / elen;
    if ((c.x - a.x) * nx + (c.y - a.y) * ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    normals.push({ x: nx, y: ny });
  }
  return normals;
}

function closestPointToConvexPoly(verts, px, py) {
  const c = getPolyCentroid(verts);
  let inside = true;
  let bestDist = Infinity;
  let bestX = verts[0].x;
  let bestY = verts[0].y;
  let bestNx = 1;
  let bestNy = 0;

  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const lenSq = ex * ex + ey * ey;
    const elen = Math.sqrt(lenSq);
    if (elen <= 1e-8) continue;

    let enx = ey / elen;
    let eny = -ex / elen;
    if ((c.x - a.x) * enx + (c.y - a.y) * eny > 0) {
      enx = -enx;
      eny = -eny;
    }

    const planeDist = (px - a.x) * enx + (py - a.y) * eny;
    if (planeDist > 1e-6) {
      inside = false;
    }

    const t = Math.max(0, Math.min(1, ((px - a.x) * ex + (py - a.y) * ey) / lenSq));
    const qx = a.x + t * ex;
    const qy = a.y + t * ey;
    const d = Math.hypot(px - qx, py - qy);
    if (d < bestDist) {
      bestDist = d;
      bestX = qx;
      bestY = qy;
      bestNx = enx;
      bestNy = eny;
    }
  }

  if (inside) {
    return { x: bestX, y: bestY, nx: bestNx, ny: bestNy, dist: 0, insidePen: bestDist };
  }
  const dx = px - bestX;
  const dy = py - bestY;
  const d = bestDist;
  return {
    x: bestX,
    y: bestY,
    nx: d > 1e-6 ? dx / d : bestNx,
    ny: d > 1e-6 ? dy / d : bestNy,
    dist: d,
    insidePen: 0,
  };
}

function pointInConvexPoly(px, py, verts) {
  const c = getPolyCentroid(verts);
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const elen = Math.hypot(ex, ey);
    if (elen <= 1e-8) continue;
    let enx = ey / elen;
    let eny = -ex / elen;
    if ((c.x - a.x) * enx + (c.y - a.y) * eny > 0) {
      enx = -enx;
      eny = -eny;
    }
    if ((px - a.x) * enx + (py - a.y) * eny > 1e-6) return false;
  }
  return true;
}

function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const cross = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = cross(cx, cy, dx, dy, ax, ay);
  const d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy);
  const d4 = cross(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (px, py, qx, qy, rx, ry) =>
    Math.min(px, qx) - 1e-6 <= rx &&
    rx <= Math.max(px, qx) + 1e-6 &&
    Math.min(py, qy) - 1e-6 <= ry &&
    ry <= Math.max(py, qy) + 1e-6;
  if (Math.abs(d1) <= 1e-6 && onSeg(cx, cy, dx, dy, ax, ay)) return true;
  if (Math.abs(d2) <= 1e-6 && onSeg(cx, cy, dx, dy, bx, by)) return true;
  if (Math.abs(d3) <= 1e-6 && onSeg(ax, ay, bx, by, cx, cy)) return true;
  if (Math.abs(d4) <= 1e-6 && onSeg(ax, ay, bx, by, dx, dy)) return true;
  return false;
}

function closestPointOnNepal(ball, px, py, pushRadius = 0) {
  const s = getShapeScale(ball);
  const d = ball.shapeDims || {};
  const hw = (d.halfW ?? 52) * s;
  const hh = (d.halfH ?? 56) * s;
  const ang = Number.isFinite(ball.angle) ? ball.angle : 0;
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const dx = px - ball.x;
  const dy = py - ball.y;
  const lx = dx * c + dy * sn;
  const ly = -dx * sn + dy * c;

  const upperLocal = [
    { x: -hw, y: -hh },
    { x: hw, y: -0.16 * hh },
    { x: -hw, y: -0.16 * hh },
  ];
  const lowerLocal = [
    { x: -hw, y: -0.16 * hh },
    { x: -0.08 * hw, y: -0.16 * hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
  const inside = pointInConvexPoly(lx, ly, upperLocal) || pointInConvexPoly(lx, ly, lowerLocal);

  // Exterior boundary only (excludes internal shared seam [-hw, -0.08*hw] at y = -0.16*hh)
  const extVerts = [
    { x: -hw, y: -hh },
    { x: hw, y: -0.16 * hh },
    { x: -0.08 * hw, y: -0.16 * hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];

  const localBoundaryDist = (plx, ply) => {
    let minD = Infinity;
    for (let i = 0; i < extVerts.length; i++) {
      const va = extVerts[i];
      const vb = extVerts[(i + 1) % extVerts.length];
      const ex = vb.x - va.x;
      const ey = vb.y - va.y;
      const lenSq = ex * ex + ey * ey;
      if (lenSq <= 1e-8) continue;
      const t = Math.max(0, Math.min(1, ((plx - va.x) * ex + (ply - va.y) * ey) / lenSq));
      const distE = Math.hypot(plx - (va.x + t * ex), ply - (va.y + t * ey));
      if (distE < minD) minD = distE;
    }
    return minD;
  };

  if (inside) {
    let bestPen = Infinity;
    let bestLx = extVerts[0].x;
    let bestLy = extVerts[0].y;
    let bestLnx = -1;
    let bestLny = 0;

    for (let i = 0; i < extVerts.length; i++) {
      const va = extVerts[i];
      const vb = extVerts[(i + 1) % extVerts.length];
      const ex = vb.x - va.x;
      const ey = vb.y - va.y;
      const lenSq = ex * ex + ey * ey;
      const elen = Math.sqrt(lenSq);
      if (elen <= 1e-8) continue;
      const enx = ey / elen;
      const eny = -ex / elen;
      const planeDist = (lx - va.x) * enx + (ly - va.y) * eny;
      if (planeDist > 1e-6) continue;
      const tRaw = ((lx - va.x) * ex + (ly - va.y) * ey) / lenSq;
      if (tRaw < -1e-6 || tRaw > 1 + 1e-6) continue;
      const pen = Math.max(0, -planeDist);
      if (pushRadius > 0) {
        const plx = lx + (pen + pushRadius + 1e-3) * enx;
        const ply = ly + (pen + pushRadius + 1e-3) * eny;
        if (
          pointInConvexPoly(plx, ply, upperLocal) ||
          pointInConvexPoly(plx, ply, lowerLocal) ||
          localBoundaryDist(plx, ply) < pushRadius - 1e-2
        ) {
          continue;
        }
      }
      if (pen < bestPen) {
        bestPen = pen;
        const t = Math.max(0, Math.min(1, tRaw));
        bestLx = va.x + t * ex;
        bestLy = va.y + t * ey;
        bestLnx = enx;
        bestLny = eny;
      }
    }

    if (!Number.isFinite(bestPen)) {
      // Fallback to globally-separating hull edges (0: top diag, 3: bottom, 4: left spine)
      for (const i of [0, 3, 4]) {
        const va = extVerts[i];
        const vb = extVerts[(i + 1) % extVerts.length];
        const ex = vb.x - va.x;
        const ey = vb.y - va.y;
        const lenSq = ex * ex + ey * ey;
        const elen = Math.sqrt(lenSq);
        if (elen <= 1e-8) continue;
        const enx = ey / elen;
        const eny = -ex / elen;
        const pen = Math.max(0, -((lx - va.x) * enx + (ly - va.y) * eny));
        if (pen < bestPen) {
          bestPen = pen;
          const t = Math.max(0, Math.min(1, ((lx - va.x) * ex + (ly - va.y) * ey) / lenSq));
          bestLx = va.x + t * ex;
          bestLy = va.y + t * ey;
          bestLnx = enx;
          bestLny = eny;
        }
      }
    }

    return {
      x: ball.x + bestLx * c - bestLy * sn,
      y: ball.y + bestLx * sn + bestLy * c,
      nx: bestLnx * c - bestLny * sn,
      ny: bestLnx * sn + bestLny * c,
      dist: 0,
      insidePen: bestPen,
    };
  }

  let bestDist = Infinity;
  let bestLx = extVerts[0].x;
  let bestLy = extVerts[0].y;
  let bestLnx = -1;
  let bestLny = 0;

  for (let i = 0; i < extVerts.length; i++) {
    const va = extVerts[i];
    const vb = extVerts[(i + 1) % extVerts.length];
    const ex = vb.x - va.x;
    const ey = vb.y - va.y;
    const lenSq = ex * ex + ey * ey;
    const elen = Math.sqrt(lenSq);
    if (elen <= 1e-8) continue;
    const enx = ey / elen;
    const eny = -ex / elen;
    const t = Math.max(0, Math.min(1, ((lx - va.x) * ex + (ly - va.y) * ey) / lenSq));
    const qx = va.x + t * ex;
    const qy = va.y + t * ey;
    const distEdge = Math.hypot(lx - qx, ly - qy);
    if (distEdge < bestDist) {
      bestDist = distEdge;
      bestLx = qx;
      bestLy = qy;
      bestLnx = enx;
      bestLny = eny;
    }
  }

  const wx = ball.x + bestLx * c - bestLy * sn;
  const wy = ball.y + bestLx * sn + bestLy * c;
  const wnx = bestLnx * c - bestLny * sn;
  const wny = bestLnx * sn + bestLny * c;
  const odx = px - wx;
  const ody = py - wy;
  return {
    x: wx,
    y: wy,
    nx: bestDist > 1e-6 ? odx / bestDist : wnx,
    ny: bestDist > 1e-6 ? ody / bestDist : wny,
    dist: bestDist,
    insidePen: 0,
  };
}

export function closestPointOnBall(ball, px, py) {
  const shape = ball.shape || 'circle';
  if (shape === 'circle') {
    const dx = px - ball.x;
    const dy = py - ball.y;
    const d = Math.hypot(dx, dy);
    const nx = d > 1e-6 ? dx / d : 1;
    const ny = d > 1e-6 ? dy / d : 0;
    return {
      x: ball.x + nx * ball.radius,
      y: ball.y + ny * ball.radius,
      nx,
      ny,
      dist: Math.max(0, d - ball.radius),
    };
  }

  if (shape === 'capsule') {
    const cap = getCapsuleSegment(ball);
    const abx = cap.bx - cap.ax;
    const aby = cap.by - cap.ay;
    const lenSq = abx * abx + aby * aby;
    const t = lenSq > 1e-8 ? Math.max(0, Math.min(1, ((px - cap.ax) * abx + (py - cap.ay) * aby) / lenSq)) : 0.5;
    const sx = cap.ax + t * abx;
    const sy = cap.ay + t * aby;
    const dx = px - sx;
    const dy = py - sy;
    const d = Math.hypot(dx, dy);
    const nx = d > 1e-6 ? dx / d : -cap.uy;
    const ny = d > 1e-6 ? dy / d : cap.ux;
    return {
      x: sx + nx * cap.capRadius,
      y: sy + ny * cap.capRadius,
      nx,
      ny,
      dist: Math.max(0, d - cap.capRadius),
    };
  }

  if (shape === 'nepal') {
    const cp = closestPointOnNepal(ball, px, py);
    return { x: cp.x, y: cp.y, nx: cp.nx, ny: cp.ny, dist: cp.dist };
  }

  const parts = getBallConvexParts(ball);
  if (!parts || parts.length === 0) {
    const dx = px - ball.x;
    const dy = py - ball.y;
    const d = Math.hypot(dx, dy);
    const nx = d > 1e-6 ? dx / d : 1;
    const ny = d > 1e-6 ? dy / d : 0;
    return { x: ball.x + nx * ball.radius, y: ball.y + ny * ball.radius, nx, ny, dist: Math.max(0, d - ball.radius) };
  }

  let best = null;
  for (const verts of parts) {
    const cp = closestPointToConvexPoly(verts, px, py);
    if (cp.dist === 0) {
      return { x: cp.x, y: cp.y, nx: cp.nx, ny: cp.ny, dist: 0 };
    }
    if (!best || cp.dist < best.dist) {
      best = cp;
    }
  }
  return { x: best.x, y: best.y, nx: best.nx, ny: best.ny, dist: best.dist };
}

export function segmentDistToBall(ball, x1, y1, x2, y2) {
  const shape = ball.shape || 'circle';
  if (shape === 'circle') {
    return Math.max(0, Math.sqrt(pointToSegmentDistSq(ball.x, ball.y, x1, y1, x2, y2)) - ball.radius);
  }
  if (shape === 'capsule') {
    const cap = getCapsuleSegment(ball);
    const res = segmentToSegmentClosest(x1, y1, x2, y2, cap.ax, cap.ay, cap.bx, cap.by);
    return Math.max(0, res.dist - cap.capRadius);
  }
  const parts = getBallConvexParts(ball);
  if (!parts || parts.length === 0) {
    return Math.max(0, Math.sqrt(pointToSegmentDistSq(ball.x, ball.y, x1, y1, x2, y2)) - ball.radius);
  }
  let minDistSq = Infinity;
  for (const verts of parts) {
    if (pointInConvexPoly(x1, y1, verts) || pointInConvexPoly(x2, y2, verts)) {
      return 0;
    }
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      if (segmentsIntersect(x1, y1, x2, y2, a.x, a.y, b.x, b.y)) {
        return 0;
      }
      const dSq = segmentToSegmentClosest(x1, y1, x2, y2, a.x, a.y, b.x, b.y).distSq;
      if (dSq < minDistSq) minDistSq = dSq;
    }
  }
  return Math.sqrt(minDistSq);
}

function projectVerts(verts, ax, ay) {
  let min = Infinity;
  let max = -Infinity;
  for (const v of verts) {
    const p = v.x * ax + v.y * ay;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return { min, max };
}

function satPolyPoly(vertsA, vertsB, skipDirA = null, skipDirB = null) {
  const axes = [...getPolyEdgeNormals(vertsA), ...getPolyEdgeNormals(vertsB)];
  let minDepth = Infinity;
  let bestNx = 1;
  let bestNy = 0;
  let rawMinDepth = Infinity;
  let rawNx = 1;
  let rawNy = 0;

  for (const axis of axes) {
    const pA = projectVerts(vertsA, axis.x, axis.y);
    const pB = projectVerts(vertsB, axis.x, axis.y);
    const dPlus = pA.max - pB.min;
    const dMinus = pB.max - pA.min;
    if (dPlus <= 0 || dMinus <= 0) return null;
    const sign = dPlus < dMinus ? 1 : -1;
    const overlap = dPlus < dMinus ? dPlus : dMinus;
    const nx = axis.x * sign;
    const ny = axis.y * sign;
    if (overlap < rawMinDepth) {
      rawMinDepth = overlap;
      rawNx = nx;
      rawNy = ny;
    }
    if (
      (skipDirA && nx * skipDirA.x + ny * skipDirA.y > 0.999) ||
      (skipDirB && nx * skipDirB.x + ny * skipDirB.y < -0.999)
    ) {
      continue;
    }
    if (overlap < minDepth) {
      minDepth = overlap;
      bestNx = nx;
      bestNy = ny;
    }
  }

  if (!Number.isFinite(minDepth)) {
    minDepth = rawMinDepth;
    bestNx = rawNx;
    bestNy = rawNy;
  }

  const projA = projectVerts(vertsA, bestNx, bestNy);
  const projB = projectVerts(vertsB, bestNx, bestNy);
  const tol = 1.5;
  const supA = vertsA.filter((v) => v.x * bestNx + v.y * bestNy >= projA.max - tol);
  const supB = vertsB.filter((v) => v.x * bestNx + v.y * bestNy <= projB.min + tol);

  let cx = 0;
  let cy = 0;
  if (supA.length === 1) {
    cx = supA[0].x;
    cy = supA[0].y;
  } else if (supB.length === 1) {
    cx = supB[0].x;
    cy = supB[0].y;
  } else if (supA.length > 0 && supB.length > 0) {
    const tx = -bestNy;
    const ty = bestNx;
    const tAs = supA.map((v) => v.x * tx + v.y * ty);
    const tBs = supB.map((v) => v.x * tx + v.y * ty);
    const tStart = Math.max(Math.min(...tAs), Math.min(...tBs));
    const tEnd = Math.min(Math.max(...tAs), Math.max(...tBs));
    const tMid = tStart <= tEnd ? 0.5 * (tStart + tEnd) : 0.5 * (0.5 * (Math.min(...tAs) + Math.max(...tAs)) + 0.5 * (Math.min(...tBs) + Math.max(...tBs)));
    const nMid = 0.5 * (projA.max + projB.min);
    cx = bestNx * nMid + tx * tMid;
    cy = bestNy * nMid + ty * tMid;
  } else {
    const cA = getPolyCentroid(vertsA);
    const cB = getPolyCentroid(vertsB);
    cx = 0.5 * (cA.x + cB.x);
    cy = 0.5 * (cA.y + cB.y);
  }

  return { nx: bestNx, ny: bestNy, depth: minDepth, cx, cy };
}

function satPolyCapsule(verts, cap, skipDirPoly = null) {
  const axes = [...getPolyEdgeNormals(verts), { x: -cap.uy, y: cap.ux }, { x: cap.ux, y: cap.uy }];
  for (const ep of [
    { x: cap.ax, y: cap.ay },
    { x: cap.bx, y: cap.by },
  ]) {
    const cp = closestPointToConvexPoly(verts, ep.x, ep.y);
    const dx = ep.x - cp.x;
    const dy = ep.y - cp.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) {
      axes.push({ x: dx / d, y: dy / d });
    }
  }

  let minDepth = Infinity;
  let bestNx = 1;
  let bestNy = 0;
  let rawMinDepth = Infinity;
  let rawNx = 1;
  let rawNy = 0;

  for (const axis of axes) {
    const pP = projectVerts(verts, axis.x, axis.y);
    const pA = cap.ax * axis.x + cap.ay * axis.y;
    const pB = cap.bx * axis.x + cap.by * axis.y;
    const minC = Math.min(pA, pB) - cap.capRadius;
    const maxC = Math.max(pA, pB) + cap.capRadius;
    const dPlus = pP.max - minC;
    const dMinus = maxC - pP.min;
    if (dPlus <= 0 || dMinus <= 0) return null;
    const sign = dPlus < dMinus ? 1 : -1;
    const overlap = dPlus < dMinus ? dPlus : dMinus;
    const nx = axis.x * sign;
    const ny = axis.y * sign;
    if (overlap < rawMinDepth) {
      rawMinDepth = overlap;
      rawNx = nx;
      rawNy = ny;
    }
    if (skipDirPoly && nx * skipDirPoly.x + ny * skipDirPoly.y > 0.999) {
      continue;
    }
    if (overlap < minDepth) {
      minDepth = overlap;
      bestNx = nx;
      bestNy = ny;
    }
  }

  if (!Number.isFinite(minDepth)) {
    minDepth = rawMinDepth;
    bestNx = rawNx;
    bestNy = rawNy;
  }

  const dA = cap.ax * bestNx + cap.ay * bestNy;
  const dB = cap.bx * bestNx + cap.by * bestNy;
  const projP = projectVerts(verts, bestNx, bestNy);
  const supP = verts.filter((v) => v.x * bestNx + v.y * bestNy >= projP.max - 1.5);
  const surfOffset = cap.capRadius - minDepth * 0.5;

  let sx;
  let sy;
  if (Math.abs(dA - dB) <= 1.5 && supP.length > 0) {
    const tx = -bestNy;
    const ty = bestNx;
    const tPs = supP.map((v) => v.x * tx + v.y * ty);
    const tMinP = Math.min(...tPs);
    const tMaxP = Math.max(...tPs);
    const tA = cap.ax * tx + cap.ay * ty;
    const tB = cap.bx * tx + cap.by * ty;
    const tMinC = Math.min(tA, tB);
    const tMaxC = Math.max(tA, tB);
    const tStart = Math.max(tMinP, tMinC);
    const tEnd = Math.min(tMaxP, tMaxC);
    const tMid = tStart <= tEnd ? 0.5 * (tStart + tEnd) : Math.max(tMinC, Math.min(tMaxC, 0.5 * (tMinP + tMaxP)));
    const frac = Math.abs(tB - tA) > 1e-6 ? Math.max(0, Math.min(1, (tMid - tA) / (tB - tA))) : 0.5;
    sx = cap.ax + (cap.bx - cap.ax) * frac;
    sy = cap.ay + (cap.by - cap.ay) * frac;
  } else if (dA < dB) {
    sx = cap.ax;
    sy = cap.ay;
  } else {
    sx = cap.bx;
    sy = cap.by;
  }

  return {
    nx: bestNx,
    ny: bestNy,
    depth: minDepth,
    cx: sx - bestNx * surfOffset,
    cy: sy - bestNy * surfOffset,
  };
}

function getNepalPartSkipDir(nepalBall, partIdx, otherMinLocalX = -Infinity) {
  const s = getShapeScale(nepalBall);
  const hw = ((nepalBall.shapeDims || {}).halfW ?? 52) * s;
  const ang = Number.isFinite(nepalBall.angle) ? nepalBall.angle : 0;
  const sn = Math.sin(ang);
  const cs = Math.cos(ang);
  // Local (0, +1) in world space points from upper into lower
  if (partIdx === 1) {
    return { x: sn, y: -cs };
  }
  if (partIdx === 0 && otherMinLocalX < -0.08 * hw + 1e-4) {
    return { x: -sn, y: cs };
  }
  return null;
}

export function collideBallsManifold(a, b) {
  const sA = a.shape || 'circle';
  const sB = b.shape || 'circle';

  if (sA === 'circle' && sB === 'circle') {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const minDist = a.radius + b.radius;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist) return null;
    const dist = Math.sqrt(distSq) || 0.001;
    const nx = dx / dist;
    const ny = dy / dist;
    const depth = minDist - dist;
    return {
      nx,
      ny,
      depth,
      cx: a.x + nx * (a.radius - depth * 0.5),
      cy: a.y + ny * (a.radius - depth * 0.5),
    };
  }

  if (sA === 'capsule' && sB === 'capsule') {
    const capA = getCapsuleSegment(a);
    const capB = getCapsuleSegment(b);
    const res = segmentToSegmentClosest(capA.ax, capA.ay, capA.bx, capA.by, capB.ax, capB.ay, capB.bx, capB.by);
    const R = capA.capRadius + capB.capRadius;
    if (res.dist >= R) return null;
    let nx;
    let ny;
    if (res.dist > 1e-6) {
      nx = (res.bx - res.ax) / res.dist;
      ny = (res.by - res.ay) / res.dist;
    } else {
      nx = -capA.uy;
      ny = capA.ux;
      const cdx = b.x - a.x;
      const cdy = b.y - a.y;
      const cdist = Math.hypot(cdx, cdy);
      const dot = cdx * nx + cdy * ny;
      if (cdist > 1e-6 && Math.abs(dot) <= 1e-6 * cdist) {
        nx = cdx / cdist;
        ny = cdy / cdist;
      } else if (dot < 0) {
        nx = -nx;
        ny = -ny;
      }
    }
    const depth = R - res.dist;
    return {
      nx,
      ny,
      depth,
      cx: res.ax + nx * (capA.capRadius - depth * 0.5),
      cy: res.ay + ny * (capA.capRadius - depth * 0.5),
    };
  }

  if ((sA === 'capsule' && sB === 'circle') || (sA === 'circle' && sB === 'capsule')) {
    const capBall = sA === 'capsule' ? a : b;
    const circBall = sA === 'capsule' ? b : a;
    const cap = getCapsuleSegment(capBall);
    const abx = cap.bx - cap.ax;
    const aby = cap.by - cap.ay;
    const lenSq = abx * abx + aby * aby;
    const t = lenSq > 1e-8 ? Math.max(0, Math.min(1, ((circBall.x - cap.ax) * abx + (circBall.y - cap.ay) * aby) / lenSq)) : 0.5;
    const sx = cap.ax + t * abx;
    const sy = cap.ay + t * aby;
    const dx = circBall.x - sx;
    const dy = circBall.y - sy;
    const d = Math.hypot(dx, dy);
    const R = circBall.radius + cap.capRadius;
    if (d >= R) return null;
    const nxCapToCirc = d > 1e-6 ? dx / d : -cap.uy;
    const nyCapToCirc = d > 1e-6 ? dy / d : cap.ux;
    const depth = R - d;
    const cx = sx + nxCapToCirc * (cap.capRadius - depth * 0.5);
    const cy = sy + nyCapToCirc * (cap.capRadius - depth * 0.5);
    return sA === 'capsule'
      ? { nx: nxCapToCirc, ny: nyCapToCirc, depth, cx, cy }
      : { nx: -nxCapToCirc, ny: -nyCapToCirc, depth, cx, cy };
  }

  if (sA === 'circle' || sB === 'circle') {
    const polyBall = sA === 'circle' ? b : a;
    const circBall = sA === 'circle' ? a : b;
    if (polyBall.shape === 'nepal') {
      const cp = closestPointOnNepal(polyBall, circBall.x, circBall.y, circBall.radius);
      if (cp.dist >= circBall.radius) return null;
      let nxPolyToCirc;
      let nyPolyToCirc;
      let depth;
      if (cp.dist > 1e-6) {
        nxPolyToCirc = (circBall.x - cp.x) / cp.dist;
        nyPolyToCirc = (circBall.y - cp.y) / cp.dist;
        depth = circBall.radius - cp.dist;
      } else {
        nxPolyToCirc = cp.nx;
        nyPolyToCirc = cp.ny;
        depth = circBall.radius + cp.insidePen;
      }
      return {
        nx: sA === 'circle' ? -nxPolyToCirc : nxPolyToCirc,
        ny: sA === 'circle' ? -nyPolyToCirc : nyPolyToCirc,
        depth,
        cx: cp.x,
        cy: cp.y,
      };
    }
    const parts = getBallConvexParts(polyBall);
    if (!parts) return null;
    let best = null;
    for (const verts of parts) {
      const cp = closestPointToConvexPoly(verts, circBall.x, circBall.y);
      if (cp.dist >= circBall.radius) continue;
      let nxPolyToCirc;
      let nyPolyToCirc;
      let depth;
      if (cp.dist > 1e-6) {
        nxPolyToCirc = (circBall.x - cp.x) / cp.dist;
        nyPolyToCirc = (circBall.y - cp.y) / cp.dist;
        depth = circBall.radius - cp.dist;
      } else {
        nxPolyToCirc = cp.nx;
        nyPolyToCirc = cp.ny;
        depth = circBall.radius + cp.insidePen;
      }
      if (!best || depth > best.depth) {
        best = {
          nx: sA === 'circle' ? -nxPolyToCirc : nxPolyToCirc,
          ny: sA === 'circle' ? -nyPolyToCirc : nyPolyToCirc,
          depth,
          cx: cp.x,
          cy: cp.y,
        };
      }
    }
    return best;
  }

  if (sA === 'capsule' || sB === 'capsule') {
    const polyBall = sA === 'capsule' ? b : a;
    const capBall = sA === 'capsule' ? a : b;
    const parts = getBallConvexParts(polyBall);
    if (!parts) return null;
    const cap = getCapsuleSegment(capBall);
    let capMinLocalX = -Infinity;
    if (polyBall.shape === 'nepal') {
      const ang = Number.isFinite(polyBall.angle) ? polyBall.angle : 0;
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      capMinLocalX =
        Math.min(
          (cap.ax - polyBall.x) * ux + (cap.ay - polyBall.y) * uy,
          (cap.bx - polyBall.x) * ux + (cap.by - polyBall.y) * uy
        ) - cap.capRadius;
    }
    let best = null;
    for (let pi = 0; pi < parts.length; pi++) {
      const verts = parts[pi];
      const skipDir = polyBall.shape === 'nepal' ? getNepalPartSkipDir(polyBall, pi, capMinLocalX) : null;
      const res = satPolyCapsule(verts, cap, skipDir);
      if (!res) continue;
      if (!best || res.depth > best.depth) {
        best = sA === 'capsule'
          ? { nx: -res.nx, ny: -res.ny, depth: res.depth, cx: res.cx, cy: res.cy }
          : res;
      }
    }
    return best;
  }

  const partsA = getBallConvexParts(a);
  const partsB = getBallConvexParts(b);
  if (!partsA || !partsB) return null;
  let best = null;
  for (let ia = 0; ia < partsA.length; ia++) {
    const va = partsA[ia];
    for (let ib = 0; ib < partsB.length; ib++) {
      const vb = partsB[ib];
      let skipDirA = null;
      let skipDirB = null;
      if (sA === 'nepal') {
        const ang = Number.isFinite(a.angle) ? a.angle : 0;
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        let minLx = Infinity;
        for (const v of vb) {
          const lx = (v.x - a.x) * ux + (v.y - a.y) * uy;
          if (lx < minLx) minLx = lx;
        }
        skipDirA = getNepalPartSkipDir(a, ia, minLx);
      }
      if (sB === 'nepal') {
        const ang = Number.isFinite(b.angle) ? b.angle : 0;
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        let minLx = Infinity;
        for (const v of va) {
          const lx = (v.x - b.x) * ux + (v.y - b.y) * uy;
          if (lx < minLx) minLx = lx;
        }
        skipDirB = getNepalPartSkipDir(b, ib, minLx);
      }
      const res = satPolyPoly(va, vb, skipDirA, skipDirB);
      if (!res) continue;
      if (!best || res.depth > best.depth) {
        best = res;
      }
    }
  }
  return best;
}

const ZONE_HAZARD_KINDS = new Set([
  'red_zone',
  'tire_skid',
  'uranium_rod',
  'sand_whirl',
  'hot_tea',
  'ice_rink',
  'boiling_marinara',
  'monsoon_cloud',
  'exhaust_plume',
  'hoof_dust',
]);

const RING_HAZARD_KINDS = new Set([
  'ring_wave',
  'andes_tremor',
  'alpine_fortress',
  'beat_drop_ring',
  'lucha_leap',
]);

const SEGMENT_HAZARD_KINDS = new Set([
  'ra_sunbeam',
  'katana_cut',
  'lightning_arc',
  'baguette_thrust',
]);

export class ArenaSimulation {
  constructor(options = {}) {
    this.mode = options.mode || MODES.BOT;
    this.teamSize = options.teamSize === 2 ? 2 : 1;
    this.arenaSize = this.teamSize === 2 ? ARENA_SIZE_2V2 : ARENA_SIZE;
    this.minArenaSize = this.teamSize === 2 ? MIN_ARENA_SIZE_2V2 : MIN_ARENA_SIZE;
    this.heartsToWin = options.hearts ?? DEFAULT_HEARTS;
    this.suddenDeathStart = options.suddenDeathStart ?? SUDDEN_DEATH_START_SEC;
    this.rng = options.rng || createSeededRng(options.seed ?? Date.now());
    this.speedMultiplier = options.speedMultiplier ?? 1;
    this.headless = Boolean(options.headless);

    this.phase = PHASES.LOBBY;
    this.roundNumber = 0;
    this.hearts = { 1: this.heartsToWin, 2: this.heartsToWin };
    this.selectedTeams = { 1: ['verity'], 2: ['spider'] };
    this.selectedBallIds = { 1: 'verity', 2: 'spider' };
    this.teamAimAngles = { 1: [0, 0], 2: [Math.PI, Math.PI] };
    this.aimAngles = { 1: 0, 2: Math.PI };
    this._actingBallId = null;
    this._actingEntityId = null;
    this.teamRelics = {
      1: Array.isArray(options.teamRelics?.[1])
        ? [...options.teamRelics[1]]
        : Array.isArray(options.runRelics)
        ? [...options.runRelics]
        : [],
      2: Array.isArray(options.teamRelics?.[2]) ? [...options.teamRelics[2]] : [],
    };
    this.bossHpScale = options.bossHpScale ?? 1;
    this.bossDmgScale = options.bossDmgScale ?? 1;
    this.bossRateScale = options.bossRateScale ?? 1;

    this.resetRoundEntities();
  }

  get runRelics() {
    return this.teamRelics[1];
  }

  set runRelics(list) {
    this.teamRelics[1] = Array.isArray(list) ? [...list] : [];
  }

  getRelicsForOwner(owner) {
    if (owner === 1 || owner === 2) return this.teamRelics[owner] || [];
    return [];
  }

  setTeamRelics(teamRelics) {
    if (!teamRelics || typeof teamRelics !== 'object') {
      this.teamRelics = { 1: [], 2: [] };
      return;
    }
    this.teamRelics = {
      1: Array.isArray(teamRelics[1]) ? [...teamRelics[1]] : [],
      2: Array.isArray(teamRelics[2]) ? [...teamRelics[2]] : [],
    };
  }

  setTeamSize(teamSize) {
    this.teamSize = teamSize === 2 ? 2 : 1;
    this.arenaSize = this.teamSize === 2 ? ARENA_SIZE_2V2 : ARENA_SIZE;
    this.minArenaSize = this.teamSize === 2 ? MIN_ARENA_SIZE_2V2 : MIN_ARENA_SIZE;
  }

  resetRoundEntities() {
    this.bounds = { left: 0, top: 0, right: this.arenaSize, bottom: this.arenaSize };
    this.roundTime = 0;
    this.suddenDeathActive = false;
    this.nextEntityId = 1;
    this._projShotCounts = { 1: 0, 2: 0 };
    this.balls = [];
    this.hazards = [];
    this.projectiles = [];
    this.helpers = [];
    this.particles = [];
    this.floatingTexts = [];
    this.events = [];
    this.roundWinner = null; // 1, 2, or 0 for draw
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this._actingBallId = null;
    this._actingEntityId = null;
    this._delayedCasts = [];
    this._inTwinCast = false;
    this.roundStats = { dmgDealt: { 1: 0, 2: 0 }, wallHits: { 1: 0, 2: 0 } };
  }

  startMatch(options = {}) {
    if (options.mode) this.mode = options.mode;
    if (options.teamSize != null) this.setTeamSize(options.teamSize);
    if (options.hearts != null) this.heartsToWin = options.hearts;
    if (options.suddenDeathStart != null) this.suddenDeathStart = options.suddenDeathStart;
    if (options.speedMultiplier != null) this.speedMultiplier = options.speedMultiplier;
    if (options.teamRelics) {
      this.setTeamRelics(options.teamRelics);
    } else if (Array.isArray(options.runRelics)) {
      this.teamRelics = { 1: [...options.runRelics], 2: [] };
    } else {
      this.teamRelics = { 1: [], 2: [] };
    }
    this.bossHpScale = this.mode === MODES.GAUNTLET && options.bossHpScale != null ? options.bossHpScale : 1;
    this.bossDmgScale = this.mode === MODES.GAUNTLET && options.bossDmgScale != null ? options.bossDmgScale : 1;
    this.bossRateScale = this.mode === MODES.GAUNTLET && options.bossRateScale != null ? options.bossRateScale : 1;

    this.roundNumber = 1;
    this.hearts = { 1: this.heartsToWin, 2: this.heartsToWin };
    this.resetRoundEntities();
    this.phase = options.skipDraft ? PHASES.AIM : PHASES.DRAFT;
  }

  setupAimPhase(teamOrId1, teamOrId2) {
    const list1 = (Array.isArray(teamOrId1) ? teamOrId1 : [teamOrId1]).filter(Boolean);
    const list2 = (Array.isArray(teamOrId2) ? teamOrId2 : [teamOrId2]).filter(Boolean);
    const inferredTeamSize = Math.max(list1.length, list2.length) >= 2 ? 2 : 1;
    this.setTeamSize(inferredTeamSize);

    this.selectedTeams = { 1: [...list1], 2: [...list2] };
    this.selectedBallIds[1] = list1[0];
    this.selectedBallIds[2] = list2[0];
    this.resetRoundEntities();

    const sz = this.arenaSize;
    this.aimAngles[1] = 0;
    this.aimAngles[2] = Math.PI;
    this.teamAimAngles[1] = list1.map(() => 0);
    this.teamAimAngles[2] = list2.map(() => Math.PI);

    const spawnList = (list, owner) => {
      const x = owner === 1 ? sz * (list.length > 1 ? 0.22 : 0.24) : sz * (list.length > 1 ? 0.78 : 0.76);
      const yOffsets = list.length > 1 ? [sz * 0.31, sz * 0.69] : [sz * 0.5];
      return list.map((ballId, idx) =>
        this.createBallEntity({
          owner,
          slotIndex: idx,
          def: getBallDef(ballId),
          x,
          y: yOffsets[idx % yOffsets.length],
          vx: 0,
          vy: 0,
        })
      );
    };

    this.balls = [...spawnList(list1, 1), ...spawnList(list2, 2)];
    this.phase = PHASES.AIM;
  }

  createBallEntity({
    owner,
    slotIndex = 0,
    def,
    x,
    y,
    vx,
    vy,
    isSplitChild = false,
    generation = 0,
    hpOverride = null,
    radiusOverride = null,
    speedOverride = null,
    contactDmgOverride = null,
  }) {
    const tuning = getBallTuning(def.id);
    const speed = speedOverride ?? def.speed;
    const baseHp = hpOverride ?? getEffectiveBallHp(def);
    const hp =
      this.mode === MODES.GAUNTLET && owner === 2 && !isSplitChild && this.bossHpScale !== 1
        ? Math.max(15, Math.round(baseHp * this.bossHpScale))
        : baseHp;
    const ownerRelics = this.getRelicsForOwner(owner);
    const radiusScale = !radiusOverride && ownerRelics.length > 0 ? getRelicRadiusMult(ownerRelics) : 1;
    const radius = radiusOverride ?? Math.max(12, Math.round(def.radius * radiusScale));
    return {
      id: this.nextEntityId++,
      owner,
      slotIndex,
      ballId: def.id,
      name: def.name,
      rarity: def.rarity,
      aimAngle: owner === 1 ? 0 : Math.PI,
      x,
      y,
      vx,
      vy,
      lastDirX: owner === 1 ? 1 : -1,
      lastDirY: 0,
      radius,
      _defRadius: def.radius || 50,
      shape: def.shape || 'circle',
      shapeDims: def.shapeDims ? { ...def.shapeDims } : null,
      angle: 0,
      angularVel: 0,
      facing: owner === 1 ? 1 : -1,
      hpRadius: def.hpRadius ?? null,
      visualBottomOffset: def.visualBottomOffset ?? 0,
      mass: def.mass ?? 1,
      hp,
      maxHp: hp,
      baseSpeed: speed,
      rateMult: tuning.rateMult,
      contactDmg: contactDmgOverride ?? def.contactDmg ?? BASE_CONTACT_DMG,
      isSplitChild,
      generation,
      trappedCageId: null,
      cageBounceCd: 0,
      stunTimer: 0,
      slowTimer: 0,
      phaseTimer: 0,
      chillStacks: 0,
      chillDecay: 0,
      shieldAngle: 0,
      shieldHalfWidth: 0,
      reflectProj: false,
      steerRate: 0,
      teleportCd: 0,
      customSpeedCap: 0,
      wallSlamBonusTimer: 0,
      wallSlamOwner: 0,
      poisonTimer: 0,
      poisonTick: 0,
      poisonDmg: 0,
      poisonOwner: 0,
      poisonBallId: null,
      dashTimer: 0,
      hookSpinTimer: 0,
      wallSpinGrace: 0,
      relicReflectTimer: 0,
      _glassSpeedTimer: 0,
      _glassEmpowerTimer: 0,
      virusStacks: 0,
      _dmgCarry: 0,
      _burnCarry: 0,
      flashTimer: 0,
      contactCooldowns: {},
      trail: [],
      tail: [],
      state: {},
    };
  }

  launchRound(angle1, angle2) {
    if (Array.isArray(angle1)) {
      this.teamAimAngles[1] = [...angle1];
      if (angle1[0] != null) this.aimAngles[1] = angle1[0];
    } else if (angle1 != null) {
      this.aimAngles[1] = angle1;
      this.teamAimAngles[1] = this.teamSize === 2 ? [angle1, angle1] : [angle1];
    }
    if (Array.isArray(angle2)) {
      this.teamAimAngles[2] = [...angle2];
      if (angle2[0] != null) this.aimAngles[2] = angle2[0];
    } else if (angle2 != null) {
      this.aimAngles[2] = angle2;
      this.teamAimAngles[2] = this.teamSize === 2 ? [angle2, angle2] : [angle2];
    }

    for (const ball of this.balls) {
      const slot = ball.slotIndex ?? 0;
      const teamAngles = this.teamAimAngles[ball.owner];
      const a =
        teamAngles && teamAngles[slot] != null
          ? teamAngles[slot]
          : ball.aimAngle ?? this.aimAngles[ball.owner];
      ball.aimAngle = a;
      ball.vx = Math.cos(a) * ball.baseSpeed;
      ball.vy = Math.sin(a) * ball.baseSpeed;
      ball.lastDirX = Math.cos(a);
      ball.lastDirY = Math.sin(a);
      ball.facing = Math.cos(a) >= 0 ? 1 : -1;
      if (ball.shape === 'vehicle') {
        ball.angle = normalizeAngle(a);
      } else if (ball.shape === 'capsule') {
        ball.angle = normalizeAngle(a * 0.35 + (ball.owner === 1 ? 0.28 : -0.28));
      } else if (ball.shape && ball.shape !== 'circle') {
        const isNose = (ball.shapeDims?.noseAlign || 0) > 0;
        ball.angle = normalizeAngle(isNose ? a : a + 0.35);
      }
      const handler = ABILITY_HANDLERS[ball.ballId];
      if (handler && handler.onInit) {
        this._actingBallId = ball.ballId;
        this._actingEntityId = ball.id;
        try {
          handler.onInit(this, ball);
        } finally {
          this._actingBallId = null;
          this._actingEntityId = null;
        }
      }
      const ballRelics = this.getRelicsForOwner(ball.owner);
      if (ballRelics.length > 0) {
        applyRelicsOnInit(this, ball, ballRelics);
      }
      if (this.mode === MODES.GAUNTLET && ball.owner === 2 && this.bossRateScale !== 1) {
        ball.rateMult = (ball.rateMult || 1) * this.bossRateScale;
      }
    }

    // Arena-wide Run Modifiers (Central Monolith & Warp Corners)
    const sz = this.arenaSize;
    if (hasCenterMonolithRelic(this.teamRelics[1], this.teamRelics[2])) {
      const monoR = this.teamSize === 2 ? 90 : 78;
      this.addHazard(
        {
          kind: 'center_monolith',
          owner: 0,
          fromRelic: true,
          x: sz * 0.5,
          y: sz * 0.5,
          radius: monoR,
          baseRadius: monoR,
          flashTimer: 0,
          ttl: 999,
        },
        1
      );
      // Gently clear any wide custom shape that starts touching the monolith
      for (const ball of this.balls) {
        const cp = this.closestPointOnBall(ball, sz * 0.5, sz * 0.5);
        if (cp.dist < monoR + 4) {
          const push = monoR + 6 - cp.dist;
          const dx = ball.x - sz * 0.5;
          const dy = ball.y - sz * 0.5;
          const d = Math.hypot(dx, dy) || 1;
          ball.x += (dx / d) * push;
          ball.y += (dy / d) * push;
        }
      }
      this.clampAllBallsToBounds();
    }

    if (hasCornerPortalsRelic(this.teamRelics[1], this.teamRelics[2])) {
      const pad = 42;
      const corners = [
        { x: pad, y: pad, pairId: 'corner_a', color: '#38bdf8', cornerIdx: 0 },
        { x: sz - pad, y: sz - pad, pairId: 'corner_a', color: '#38bdf8', cornerIdx: 1 },
        { x: sz - pad, y: pad, pairId: 'corner_b', color: '#f472b6', cornerIdx: 2 },
        { x: pad, y: sz - pad, pairId: 'corner_b', color: '#f472b6', cornerIdx: 3 },
      ];
      for (const c of corners) {
        this.addHazard(
          {
            kind: 'portal_pair',
            owner: 0,
            fromRelic: true,
            cornerPortal: true,
            cornerIdx: c.cornerIdx,
            pairId: c.pairId,
            portalColor: c.color,
            x: c.x,
            y: c.y,
            radius: 30,
            dmg: 0,
            speedBoost: 1.15,
            ttl: 999,
          },
          6
        );
      }
    }

    this.phase = PHASES.FIGHT;
    this.emitEvent('launch', {});
  }

  getBallExtent(ball) {
    return getBallExtent(ball);
  }

  closestPointOnBall(ball, px, py) {
    return closestPointOnBall(ball, px, py);
  }

  segmentDistToBall(ball, x1, y1, x2, y2) {
    return segmentDistToBall(ball, x1, y1, x2, y2);
  }

  getBallInertia(ball) {
    return getBallInertia(ball);
  }

  getBallConvexParts(ball) {
    return getBallConvexParts(ball);
  }

  getCapsuleSegment(ball) {
    return getCapsuleSegment(ball);
  }

  collideBallsManifold(a, b) {
    return collideBallsManifold(a, b);
  }

  _guardBallFinite(ball) {
    const b = this.bounds;
    if (!Number.isFinite(ball.x)) ball.x = (b.left + b.right) * 0.5;
    if (!Number.isFinite(ball.y)) ball.y = (b.top + b.bottom) * 0.5;
    if (!Number.isFinite(ball.vx)) ball.vx = (ball.lastDirX || 1) * (ball.baseSpeed || 240);
    if (!Number.isFinite(ball.vy)) ball.vy = (ball.lastDirY || 0) * (ball.baseSpeed || 240);
    if (!Number.isFinite(ball.angle)) ball.angle = 0;
    if (!Number.isFinite(ball.angularVel)) ball.angularVel = 0;
    const spinBoost = getRelicSpinMult(this.getRelicsForOwner(ball.owner));
    ball.angularVel = clampAngularVel(ball, ball.angularVel, spinBoost);
  }

  clampAllBallsToBounds() {
    const b = this.bounds;
    const wBounds = b.right - b.left;
    const hBounds = b.bottom - b.top;
    for (const ball of this.balls) {
      if (ball.hp <= 0) continue;
      if (!ball.shape || ball.shape === 'circle') {
        const r = ball.radius;
        const minX = b.left + r;
        const maxX = b.right - r;
        const minY = b.top + r;
        const maxY = b.bottom - r;
        ball.x = minX <= maxX ? Math.max(minX, Math.min(maxX, ball.x)) : (b.left + b.right) * 0.5;
        ball.y = minY <= maxY ? Math.max(minY, Math.min(maxY, ball.y)) : (b.top + b.bottom) * 0.5;
      } else {
        const ext = this.getBallExtent(ball);
        if (ext.maxX - ext.minX >= wBounds) {
          ball.x = (b.left + b.right) * 0.5;
        } else {
          ball.x = Math.max(b.left - ext.minX, Math.min(b.right - ext.maxX, ball.x));
        }
        if (ext.maxY - ext.minY >= hBounds) {
          ball.y = (b.top + b.bottom) * 0.5;
        } else {
          ball.y = Math.max(b.top - ext.minY, Math.min(b.bottom - ext.maxY, ball.y));
        }
        this._guardBallFinite(ball);
      }
    }
  }

  consumeEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  emitEvent(type, data) {
    if (this.headless) return;
    this.events.push({ type, ...data });
  }

  emitText(x, y, text, color = '#ffffff') {
    if (this.headless) return;
    this.floatingTexts.push({
      _fxId: this.nextEntityId++,
      x,
      y,
      vy: -42,
      text,
      color,
      ttl: 0.9,
      maxTtl: 0.9,
    });
  }

  addParticleBurst(x, y, color, count = 8) {
    if (this.headless) return;
    for (let i = 0; i < count; i++) {
      const a = this.rng() * Math.PI * 2;
      const sp = 55 + this.rng() * 170;
      this.particles.push({
        _fxId: this.nextEntityId++,
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        radius: 2 + this.rng() * 3,
        color,
        ttl: 0.35 + this.rng() * 0.25,
        maxTtl: 0.6,
      });
    }
  }

  triggerShake(intensity = 6, duration = 0.16) {
    if (this.headless) return;
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  getEnemyBalls(owner) {
    return this.balls.filter((b) => b.owner !== owner && b.hp > 0);
  }

  getClosestEnemy(ball) {
    let best = null;
    let bestDistSq = Infinity;
    for (const other of this.balls) {
      if (other.owner === ball.owner || other.hp <= 0) continue;
      const dSq = (other.x - ball.x) ** 2 + (other.y - ball.y) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = other;
      }
    }
    return best;
  }

  scaleBallSpeed(ball, factor) {
    const maxCap = Math.max(MAX_BALL_SPEED, ball.customSpeedCap || 0);
    ball.baseSpeed = Math.min(maxCap, Math.max(MIN_BALL_SPEED, ball.baseSpeed * factor));
    const cur = Math.hypot(ball.vx, ball.vy);
    if (cur > 1) {
      const next = Math.min(maxCap, cur * factor);
      ball.vx = (ball.vx / cur) * next;
      ball.vy = (ball.vy / cur) * next;
    }
  }

  addHazard(hazard, maxPerOwner = 10) {
    if (!hazard.sourceBallId && this._actingBallId) hazard.sourceBallId = this._actingBallId;
    if (!hazard.sourceEntityId && this._actingEntityId) hazard.sourceEntityId = this._actingEntityId;
    const sameKind = this.hazards.filter(
      (h) => h.owner === hazard.owner && h.kind === hazard.kind
    );
    if (sameKind.length >= maxPerOwner) {
      const oldest = sameKind[0];
      const idx = this.hazards.indexOf(oldest);
      if (idx !== -1) this.hazards.splice(idx, 1);
    }
    hazard.id = this.nextEntityId++;
    this.hazards.push(hazard);

    // Double Cast (twin_cast): re-cast non-permanent active hazards 10ms later
    if (
      !this._inTwinCast &&
      !hazard._isTwinCast &&
      !hazard.fromRelic &&
      (hazard.owner === 1 || hazard.owner === 2) &&
      (hazard.ttl ?? 10) < 30 &&
      hasTwinCastRelic(this.getRelicsForOwner(hazard.owner))
    ) {
      const b = this.bounds;
      const ox = (this.rng() - 0.5) * 26;
      const oy = (this.rng() - 0.5) * 26;
      const clone = {
        ...hazard,
        id: undefined,
        _isTwinCast: true,
        hitIds: hazard.hitIds ? {} : undefined,
        tickTimers: hazard.tickTimers ? {} : undefined,
      };
      if (Number.isFinite(clone.x)) {
        clone.x = Math.max(b.left + 16, Math.min(b.right - 16, clone.x + ox));
      }
      if (Number.isFinite(clone.y)) {
        clone.y = Math.max(b.top + 16, Math.min(b.bottom - 16, clone.y + oy));
      }
      this._delayedCasts.push({
        delay: 0.01,
        kind: 'hazard',
        payload: clone,
        maxPerOwner: maxPerOwner + 2,
        ballId: hazard.sourceBallId,
        entityId: hazard.sourceEntityId,
      });
    }
  }

  addProjectile(proj) {
    if (!proj.sourceBallId && this._actingBallId) proj.sourceBallId = this._actingBallId;
    if (!proj.sourceEntityId && this._actingEntityId) proj.sourceEntityId = this._actingEntityId;
    const ownerRelics = proj.owner === 1 || proj.owner === 2 ? this.getRelicsForOwner(proj.owner) : [];
    if (proj.owner === 1 || proj.owner === 2) {
      const oppOwner = proj.owner === 1 ? 2 : 1;
      const oppRelics = this.getRelicsForOwner(oppOwner);
      if (oppRelics.length > 0) {
        const pMult = getRelicEnemyProjSpeedMult(oppRelics);
        if (pMult !== 1) {
          if (proj.vx != null) proj.vx *= pMult;
          if (proj.vy != null) proj.vy *= pMult;
          if (proj.speed != null) proj.speed *= pMult;
        }
      }
      // Super Bounce (ricochet_barrage): +2 extra wall bounces & +18% DMG per bounce
      if (!proj._isSplitChild && !proj._bounceApplied && !proj.piercing) {
        const bonusBounces = getRelicProjBounceBonus(ownerRelics);
        if (bonusBounces > 0) {
          proj._bounceApplied = true;
          proj.bouncesLeft = (proj.bouncesLeft || 0) + bonusBounces;
          proj._bounceDmgRatio = getRelicProjBounceDmgRatio(ownerRelics);
          proj._bounceCount = 0;
          proj._baseDmg = proj.dmg;
          proj.ttl = Math.max(proj.ttl || 1.6, (proj.ttl || 1.6) + bonusBounces * 0.45);
        }
      }
    }
    proj.id = this.nextEntityId++;
    this.projectiles.push(proj);

    // Double Cast (twin_cast): fire twin projectile 10ms later
    if (
      !this._inTwinCast &&
      !proj._isSplitChild &&
      !proj._isTwinCast &&
      !proj.fromRelic &&
      (proj.owner === 1 || proj.owner === 2) &&
      hasTwinCastRelic(ownerRelics)
    ) {
      const clone = {
        ...proj,
        id: undefined,
        _isTwinCast: true,
        hitIds: proj.hitIds ? {} : undefined,
        hitTimers: undefined,
      };
      if (clone.vx != null && clone.vy != null) {
        const jitter = (this.rng() - 0.5) * 0.07;
        const c = Math.cos(jitter);
        const s = Math.sin(jitter);
        const vx = clone.vx;
        const vy = clone.vy;
        clone.vx = vx * c - vy * s;
        clone.vy = vx * s + vy * c;
      }
      this._delayedCasts.push({
        delay: 0.01,
        kind: 'projectile',
        payload: clone,
        ballId: proj.sourceBallId,
        entityId: proj.sourceEntityId,
      });
    }

    // Prism Splitter: every 3rd projectile splits twin ±11° bolts
    if (
      !proj._isSplitChild &&
      (proj.owner === 1 || proj.owner === 2) &&
      proj.vx != null &&
      proj.vy != null &&
      hasSplitShotRelic(ownerRelics)
    ) {
      this._projShotCounts[proj.owner] = (this._projShotCounts[proj.owner] || 0) + 1;
      if (this._projShotCounts[proj.owner] % 3 === 0) {
        const sp = Math.hypot(proj.vx, proj.vy);
        if (sp > 20) {
          const baseAng = Math.atan2(proj.vy, proj.vx);
          for (const offset of [-0.192, 0.192]) {
            const ang = baseAng + offset;
            this.projectiles.push({
              ...proj,
              id: this.nextEntityId++,
              _isSplitChild: true,
              vx: Math.cos(ang) * sp,
              vy: Math.sin(ang) * sp,
              radius: Math.max(4, Math.round((proj.radius || 7) * 0.78)),
              dmg: Math.max(1, Math.round((proj.dmg || 4) * 0.55)),
            });
          }
        }
      }
    }
  }

  processDelayedCasts(dt) {
    if (!this._delayedCasts || this._delayedCasts.length === 0) return;
    for (let i = this._delayedCasts.length - 1; i >= 0; i--) {
      const entry = this._delayedCasts[i];
      entry.delay -= dt;
      if (entry.delay > 0) continue;
      this._delayedCasts.splice(i, 1);

      const extraDt = Math.max(0, Math.min(dt, -entry.delay));
      const prevBall = this._actingBallId;
      const prevEnt = this._actingEntityId;
      const prevTwin = this._inTwinCast;
      this._actingBallId = entry.ballId || null;
      this._actingEntityId = entry.entityId || null;
      this._inTwinCast = true;
      try {
        if (entry.kind === 'projectile') {
          const p = entry.payload;
          if (extraDt > 0 && p.vx != null && p.vy != null) {
            p.x += p.vx * extraDt;
            p.y += p.vy * extraDt;
          }
          this.addProjectile(p);
        } else if (entry.kind === 'hazard') {
          this.addHazard(entry.payload, entry.maxPerOwner || 10);
        } else if (entry.kind === 'damage') {
          const target = this.balls.find((b) => b.id === entry.targetId && b.hp > 0);
          if (target) {
            this.dealDamage(target, entry.amount, entry.sourceOwner, entry.reason, entry.ballId);
          }
        }
      } finally {
        this._actingBallId = prevBall;
        this._actingEntityId = prevEnt;
        this._inTwinCast = prevTwin;
      }
    }
  }

  addHelper(helper) {
    if (!helper.sourceBallId && this._actingBallId) helper.sourceBallId = this._actingBallId;
    if (!helper.sourceEntityId && this._actingEntityId) helper.sourceEntityId = this._actingEntityId;
    helper.id = this.nextEntityId++;
    this.helpers.push(helper);
  }

  spawnSplitBall(opts) {
    let activeTeam = 0;
    for (const b of this.balls) {
      if (b.owner === opts.owner && b.hp > 0) activeTeam++;
    }
    if (activeTeam >= MAX_TEAM_BALLS * this.teamSize) return null;

    const def = getBallDef(opts.ballId);
    const child = this.createBallEntity({
      owner: opts.owner,
      slotIndex: opts.slotIndex ?? 0,
      def,
      x: opts.x,
      y: opts.y,
      vx: opts.vx,
      vy: opts.vy,
      isSplitChild: true,
      generation: opts.generation || 1,
      hpOverride: opts.hp,
      radiusOverride: opts.radius,
      speedOverride: opts.baseSpeed,
      contactDmgOverride: opts.contactDmg,
    });
    if (opts.mass != null) child.mass = opts.mass;
    const handler = ABILITY_HANDLERS[child.ballId];
    if (handler && handler.onInit && !opts.skipInit) {
      const prevBall = this._actingBallId;
      const prevEnt = this._actingEntityId;
      this._actingBallId = child.ballId;
      this._actingEntityId = child.id;
      try {
        handler.onInit(this, child);
      } finally {
        this._actingBallId = prevBall;
        this._actingEntityId = prevEnt;
      }
    }
    if (opts.state) {
      Object.assign(child.state, opts.state);
    }
    this.balls.push(child);
    return child;
  }

  dealDamage(target, rawAmount, sourceOwner, reason = 'hit', sourceBallId = null) {
    if (!target || target.hp <= 0) return 0;
    let amount = rawAmount;
    let sourceRelics = [];
    let sourceBall = null;
    const resolvedBallId =
      sourceOwner === 1 || sourceOwner === 2
        ? sourceBallId || this._actingBallId || this.selectedBallIds[sourceOwner]
        : null;
    if (sourceOwner === 1 || sourceOwner === 2) {
      if (resolvedBallId) {
        const dmgMult = getBallTuning(resolvedBallId).dmgMult;
        amount *= resolvedBallId === 'vampire' ? Math.max(1, dmgMult) : dmgMult;
      }
      sourceBall =
        (this._actingEntityId &&
          this.balls.find((b) => b.id === this._actingEntityId && b.owner === sourceOwner && b.hp > 0)) ||
        this.balls.find((b) => b.owner === sourceOwner && b.hp > 0) ||
        null;
      sourceRelics = this.getRelicsForOwner(sourceOwner);
      if (sourceRelics.length > 0) {
        amount *= getRelicDmgMult(sourceRelics, sourceBall) * getRelicExecuteMult(sourceRelics, target);
      }
      amount *= getRelicCritMult(this, sourceBall, target, sourceRelics, reason);
      if (this.mode === MODES.GAUNTLET && sourceOwner === 2 && this.bossDmgScale !== 1) {
        amount *= this.bossDmgScale;
      }
    }
    const targetHandler = ABILITY_HANDLERS[target.ballId];
    if (targetHandler && targetHandler.onDamagePrevent) {
      amount = targetHandler.onDamagePrevent(this, target, amount, sourceOwner, reason);
      if (!(amount > 0)) return 0;
    }
    const targetRelics = this.getRelicsForOwner(target.owner);
    if (targetRelics.length > 0) {
      amount = applyRelicsOnDamagePrevent(this, target, amount, targetRelics, reason);
      if (!(amount > 0)) return 0;
    }

    const total = amount + (target._dmgCarry || 0);
    const dmg = Math.max(1, Math.round(total));
    target._dmgCarry = Math.max(-0.5, Math.min(0.5, total - dmg));
    target.hp = Math.max(0, target.hp - dmg);
    if ((sourceOwner === 1 || sourceOwner === 2) && target.owner !== sourceOwner && this.roundStats) {
      this.roundStats.dmgDealt[sourceOwner] += dmg;
    }
    target.flashTimer = 0.12;
    this.emitText(
      target.x + (this.rng() - 0.5) * 18,
      target.y - target.radius - 4,
      `-${dmg}`,
      '#ef4444'
    );
    this.addParticleBurst(target.x, target.y, '#fca5a5', 5);
    if (reason === 'hit' || dmg >= 8) {
      this.triggerShake(Math.min(8, 2 + dmg * 0.35), 0.12);
    }
    this.emitEvent('damage', { targetOwner: target.owner, sourceOwner, amount: dmg, reason });

    // Double Cast (twin_cast) for direct ability-script damage bursts (non-projectile/non-hazard/non-contact)
    if (
      !this._inTwinCast &&
      this._inAbilityDirectCall &&
      target.hp > 0 &&
      target.owner !== sourceOwner &&
      reason !== 'contact' &&
      reason !== 'poison' &&
      reason !== 'orbit' &&
      reason !== 'suddendeath' &&
      reason !== 'wallslam' &&
      !String(reason).startsWith('relic_') &&
      hasTwinCastRelic(sourceRelics)
    ) {
      this._delayedCasts.push({
        delay: 0.01,
        kind: 'damage',
        targetId: target.id,
        amount: rawAmount,
        sourceOwner,
        reason,
        ballId: resolvedBallId,
        entityId: this._actingEntityId,
      });
    }

    if (sourceRelics.length > 0 && target.owner !== sourceOwner) {
      applyRelicsOnDealDamage(this, target, dmg, sourceOwner, sourceRelics, reason, sourceBall);
    }

    const prevBall = this._actingBallId;
    const prevEnt = this._actingEntityId;
    this._actingBallId = target.ballId;
    this._actingEntityId = target.id;
    try {
      if (target.hp > 0 && targetHandler && targetHandler.onTakeDamage) {
        targetHandler.onTakeDamage(this, target, dmg, sourceOwner);
      }
      if (target.hp > 0 && targetRelics.length > 0) {
        applyRelicsOnTakeDamage(this, target, dmg, sourceOwner, targetRelics, reason);
      }
      if (target.hp <= 0 && !target._deathHandled) {
        if (targetHandler && targetHandler.onBeforeDeath && targetHandler.onBeforeDeath(this, target)) {
          return dmg;
        }
        if (targetRelics.length > 0 && applyRelicsOnBeforeDeath(this, target)) {
          return dmg;
        }
        target._deathHandled = true;
        this.addParticleBurst(target.x, target.y, '#ffffff', 16);
        this.triggerShake(9, 0.22);
        if (targetHandler && targetHandler.onDeath) {
          targetHandler.onDeath(this, target);
        }
        if (sourceRelics.length > 0 && target.owner !== sourceOwner) {
          applyRelicsOnEnemyDeath(this, target, sourceOwner, sourceRelics);
        }
        for (const h of this.helpers) {
          if (h.parentId === target.id) h._dead = true;
        }
      }
    } finally {
      this._actingBallId = prevBall;
      this._actingEntityId = prevEnt;
    }
    return dmg;
  }

  applySelfBurn(ball, rawAmount) {
    if (!ball || ball.hp <= 1) return 0;
    const total = rawAmount + (ball._burnCarry || 0);
    const dmg = Math.min(ball.hp - 1, Math.floor(total));
    ball._burnCarry = total - dmg;
    if (dmg <= 0) return 0;
    ball.hp -= dmg;
    return dmg;
  }

  healBall(ball, amount) {
    if (!ball || ball.hp <= 0) return;
    const actual = Math.min(ball.maxHp - ball.hp, Math.round(amount));
    if (actual <= 0) return;
    ball.hp += actual;
    this.emitText(ball.x, ball.y - ball.radius - 8, `+${actual}`, '#4ade80');
    this.emitEvent('heal', { owner: ball.owner, amount: actual });
  }

  applyPoison(ball, dmgPerTick, ticks, sourceOwner = 0, sourceBallId = null) {
    if (!ball || ball.hp <= 0) return;
    ball.poisonDmg = Math.max(ball.poisonDmg, dmgPerTick);
    ball.poisonTimer = Math.max(ball.poisonTimer, ticks * 0.55);
    if (sourceOwner) ball.poisonOwner = sourceOwner;
    const resolvedBall = sourceBallId || this._actingBallId || (sourceOwner ? this.selectedBallIds[sourceOwner] : null);
    if (resolvedBall) ball.poisonBallId = resolvedBall;
    if (ball.poisonTick <= 0) ball.poisonTick = 0.5;
  }

  applyChill(ball, stacks = 1, sourceOwner = 0, sourceBallId = null) {
    if (!ball || ball.hp <= 0 || ball.phaseTimer > 0) return;
    ball.chillStacks = (ball.chillStacks || 0) + stacks;
    ball.chillDecay = 2.6;
    ball.slowTimer = Math.max(ball.slowTimer, 0.55);
    if (ball.chillStacks >= 4) {
      ball.chillStacks = 0;
      ball.stunTimer = Math.max(ball.stunTimer, 0.85);
      this.dealDamage(ball, 7, sourceOwner, 'freeze', sourceBallId || this._actingBallId || null);
      this.emitText(ball.x, ball.y - ball.radius - 12, 'FROZEN!', '#7dd3fc');
      this.addParticleBurst(ball.x, ball.y, '#bae6fd', 12);
    }
  }

  step(dt = FIXED_DT) {
    if (!this.headless) this.updateFX(dt);
    if (this.phase !== PHASES.FIGHT) return;

    const simDt = dt;
    this.roundTime += simDt;

    // 0. Resolve 10ms staggered Double Casts
    this.processDelayedCasts(simDt);

    // Sudden Death shrinking arena walls (Collapse Engine makes SD start earlier & shrink faster)
    const shrinkCfg = getRelicShrinkConfig(this.teamRelics[1], this.teamRelics[2]);
    const effSdStart =
      this.suddenDeathStart > 0 ? Math.max(4, this.suddenDeathStart - shrinkCfg.earlierSec) : 0;
    if (effSdStart > 0 && this.roundTime >= effSdStart) {
      if (!this.suddenDeathActive) {
        this.suddenDeathActive = true;
        this.emitText(this.arenaSize * 0.5, this.arenaSize * 0.22, 'SUDDEN DEATH!', '#f43f5e');
        this.emitEvent('suddenDeath', {});
      }
      const curWidth = this.bounds.right - this.bounds.left;
      if (curWidth > this.minArenaSize) {
        const delta = Math.min(
          SUDDEN_DEATH_SHRINK_RATE * shrinkCfg.rateMult * simDt,
          (curWidth - this.minArenaSize) * 0.5
        );
        this.bounds.left += delta;
        this.bounds.right -= delta;
        this.bounds.top += delta;
        this.bounds.bottom -= delta;
      }
    }

    // 1. Update balls & abilities
    for (const ball of [...this.balls]) {
      if (ball.hp <= 0) continue;
      this.updateBallStatuses(ball, simDt);
      this.updateBallMovement(ball, simDt);
      const handler = ABILITY_HANDLERS[ball.ballId];
      if (handler && handler.onUpdate) {
        const rate = ball.ballId === 'cell' ? Math.max(1, ball.rateMult || 1) : (ball.rateMult || 1);
        this._actingBallId = ball.ballId;
        this._actingEntityId = ball.id;
        this._inAbilityDirectCall = true;
        try {
          handler.onUpdate(this, ball, simDt * rate);
        } finally {
          this._inAbilityDirectCall = false;
          this._actingBallId = null;
          this._actingEntityId = null;
        }
      }
      const ballRelics = this.getRelicsForOwner(ball.owner);
      if (ballRelics.length > 0) {
        applyRelicsOnUpdate(this, ball, simDt, ballRelics);
      }
    }

    // 2. Update & resolve Helpers before rebound so nose weapons strike head-on
    this.updateHelpers(simDt);

    // 3. Ball-to-Ball elastic collisions
    this.resolveBallCollisions();
    this.clampAllBallsToBounds();

    // 4. Update & resolve Hazards
    this.updateHazards(simDt);

    // 5. Update & resolve Projectiles
    this.updateProjectiles(simDt);
    this.clampAllBallsToBounds();

    // 6. Remove dead balls and check win condition
    this.balls = this.balls.filter((b) => b.hp > 0);
    this.checkRoundOutcome();
  }

  updateFX(dt) {
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) this.shakeIntensity = 0;
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.y += f.vy * dt;
      f.ttl -= dt;
      if (f.ttl <= 0) this.floatingTexts.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.ttl -= dt;
      if (p.ttl <= 0) this.particles.splice(i, 1);
    }
  }

  updateBallStatuses(ball, dt) {
    if (ball.flashTimer > 0) ball.flashTimer = Math.max(0, ball.flashTimer - dt);
    if (ball.stunTimer > 0) ball.stunTimer = Math.max(0, ball.stunTimer - dt);
    if (ball.slowTimer > 0) ball.slowTimer = Math.max(0, ball.slowTimer - dt);
    if (ball.phaseTimer > 0) ball.phaseTimer = Math.max(0, ball.phaseTimer - dt);
    if (ball.teleportCd > 0) ball.teleportCd = Math.max(0, ball.teleportCd - dt);
    if (ball.wallSlamBonusTimer > 0) ball.wallSlamBonusTimer = Math.max(0, ball.wallSlamBonusTimer - dt);
    if (ball.dashTimer > 0) ball.dashTimer = Math.max(0, ball.dashTimer - dt);
    if (ball.hookSpinTimer > 0) ball.hookSpinTimer = Math.max(0, ball.hookSpinTimer - dt);
    if (ball.wallSpinGrace > 0) ball.wallSpinGrace = Math.max(0, ball.wallSpinGrace - dt);
    if (ball._glassSpeedTimer > 0) ball._glassSpeedTimer = Math.max(0, ball._glassSpeedTimer - dt);
    if (ball._glassEmpowerTimer > 0) ball._glassEmpowerTimer = Math.max(0, ball._glassEmpowerTimer - dt);
    if (ball.cageBounceCd > 0) ball.cageBounceCd = Math.max(0, ball.cageBounceCd - dt);
    if (ball.chillDecay > 0) {
      ball.chillDecay = Math.max(0, ball.chillDecay - dt);
      if (ball.chillDecay === 0) ball.chillStacks = 0;
    }
    if (ball.shieldRotateSpeed) {
      ball.shieldAngle += ball.shieldRotateSpeed * dt;
    }

    for (const key of Object.keys(ball.contactCooldowns)) {
      ball.contactCooldowns[key] -= dt;
      if (ball.contactCooldowns[key] <= 0) delete ball.contactCooldowns[key];
    }

    if (ball.poisonTimer > 0) {
      ball.poisonTimer -= dt;
      ball.poisonTick -= dt;
      if (ball.poisonTick <= 0) {
        ball.poisonTick = 0.55;
        this.dealDamage(ball, ball.poisonDmg || 2, ball.poisonOwner || 0, 'poison', ball.poisonBallId || null);
      }
    }
  }

  _getWallContactPoint(ball, axis, dir, wallCoord) {
    if (ball.shape === 'capsule') {
      const cap = getCapsuleSegment(ball);
      if (axis === 'x') {
        const wy =
          Math.abs(cap.ax - cap.bx) <= 0.75
            ? 0.5 * (cap.ay + cap.by)
            : dir < 0
            ? cap.ax < cap.bx
              ? cap.ay
              : cap.by
            : cap.ax > cap.bx
            ? cap.ay
            : cap.by;
        return { x: wallCoord, y: wy };
      }
      const wx =
        Math.abs(cap.ay - cap.by) <= 0.75
          ? 0.5 * (cap.ax + cap.bx)
          : dir < 0
          ? cap.ay < cap.by
            ? cap.ax
            : cap.bx
          : cap.ay > cap.by
          ? cap.ax
          : cap.bx;
      return { x: wx, y: wallCoord };
    }
    const parts = getBallConvexParts(ball);
    if (!parts || parts.length === 0) {
      return axis === 'x' ? { x: wallCoord, y: ball.y } : { x: ball.x, y: wallCoord };
    }
    const verts = [];
    for (const p of parts) {
      for (const v of p) verts.push(v);
    }
    if (axis === 'x') {
      let extX = dir < 0 ? Infinity : -Infinity;
      for (const v of verts) {
        if (dir < 0 ? v.x < extX : v.x > extX) extX = v.x;
      }
      let sumY = 0;
      let cnt = 0;
      for (const v of verts) {
        if (Math.abs(v.x - extX) <= 0.75) {
          sumY += v.y;
          cnt++;
        }
      }
      return { x: wallCoord, y: cnt > 0 ? sumY / cnt : ball.y };
    }
    let extY = dir < 0 ? Infinity : -Infinity;
    for (const v of verts) {
      if (dir < 0 ? v.y < extY : v.y > extY) extY = v.y;
    }
    let sumX = 0;
    let cnt = 0;
    for (const v of verts) {
      if (Math.abs(v.y - extY) <= 0.75) {
        sumX += v.x;
        cnt++;
      }
    }
    return { x: cnt > 0 ? sumX / cnt : ball.x, y: wallCoord };
  }

  _applyWallImpulse(ball, wx, wy, nx, ny) {
    const preSpeed = Math.hypot(ball.vx, ball.vy);
    const rx = wx - ball.x;
    const ry = wy - ball.y;
    const wVel = Number.isFinite(ball.angularVel) ? ball.angularVel : 0;
    const wContact = wVel * 0.25;
    const vcx = ball.vx - wContact * ry;
    const vcy = ball.vy + wContact * rx;
    const vn = vcx * nx + vcy * ny;
    if (vn < 0) {
      const invM = 1 / Math.max(0.2, ball.mass || 1);
      const invI = 1 / getBallInertia(ball);
      const spinBoost = getRelicSpinMult(this.getRelicsForOwner(ball.owner));
      const rCrossN = rx * ny - ry * nx;
      const denomN = invM + rCrossN * rCrossN * invI;
      const eWall = 0.96; // Near-elastic energy exchange between linear & rotational KE
      const jN = denomN > 1e-6 ? (-(1 + eWall) * vn) / denomN : 0;
      ball.vx += jN * invM * nx;
      ball.vy += jN * invM * ny;

      // Tangential friction ("english" spin-to-deflection coupling)
      const tx = -ny;
      const ty = nx;
      const vt = vcx * tx + vcy * ty;
      const rCrossT = rx * ty - ry * tx;
      const denomT = invM + rCrossT * rCrossT * invI;
      const muWall = 0.14;
      const rawJt = denomT > 1e-6 ? -vt / denomT : 0;
      const maxJt = muWall * Math.abs(jN);
      const jT = Math.max(-maxJt, Math.min(maxJt, rawJt));
      ball.vx += jT * invM * tx;
      ball.vy += jT * invM * ty;

      // Tightly bounded torque impulse so shapes tilt/turn calmly without spinning fast
      const torqueScale = 0.3;
      const rawDeltaW = (rCrossN * jN + rCrossT * jT) * invI * spinBoost * torqueScale;
      const maxStepDeltaW = 1.4 * Math.min(1.3, spinBoost);
      const deltaW = Math.max(-maxStepDeltaW, Math.min(maxStepDeltaW, rawDeltaW));
      ball.angularVel = clampAngularVel(ball, wVel + deltaW, spinBoost);
    }

    // Ensure crisp outward separation so spinning corners clear the wall instead of chattering
    const postVn = ball.vx * nx + ball.vy * ny;
    if (postVn < 110) {
      ball.vx += (110 - postVn) * nx;
      ball.vy += (110 - postVn) * ny;
    }

    // Preserve rigid-body deflection angle while enforcing linear speed in [0.77 * v0, 1.18 * v0]
    const refSpeed = Math.max(preSpeed, ball.baseSpeed || MIN_BALL_SPEED);
    const minSpeed = refSpeed * 0.77;
    const baseCap = Math.max(MAX_BALL_SPEED, ball.customSpeedCap || 0);
    const maxSpeed = Math.min(baseCap * 1.15, refSpeed * 1.18);
    const postSpeed = Math.hypot(ball.vx, ball.vy);
    if (postSpeed > 1e-6) {
      if (postSpeed < minSpeed) {
        const sc = minSpeed / postSpeed;
        ball.vx *= sc;
        ball.vy *= sc;
      } else if (postSpeed > maxSpeed) {
        const sc = maxSpeed / postSpeed;
        ball.vx *= sc;
        ball.vy *= sc;
      }
    }

    ball.wallSpinGrace = 0.38;
  }

  updateBallMovement(ball, dt) {
    if (ball.stunTimer > 0) {
      ball.vx = 0;
      ball.vy = 0;
      if (ball.shape && ball.shape !== 'circle') ball.angularVel = 0;
      return;
    }

    const isVehicle = ball.shape === 'vehicle';
    const isCustomShape = Boolean(ball.shape && ball.shape !== 'circle');

    // Arena-wide Gravity Core pull toward arena center
    if (hasHeavyGravityRelic(this.teamRelics[1], this.teamRelics[2])) {
      const b = this.bounds;
      const gcx = (b.left + b.right) * 0.5;
      const gcy = (b.top + b.bottom) * 0.5;
      const gdx = gcx - ball.x;
      const gdy = gcy - ball.y;
      const gd = Math.hypot(gdx, gdy);
      if (gd > 26) {
        ball.vx += (gdx / gd) * 140 * dt;
        ball.vy += (gdy / gd) * 140 * dt;
      }
    }

    if (isVehicle) {
      if (ball.hookSpinTimer > 0) {
        const spinAngle = 9.2 * dt;
        const cosA = Math.cos(spinAngle);
        const sinA = Math.sin(spinAngle);
        const nvx = ball.vx * cosA - ball.vy * sinA;
        const nvy = ball.vx * sinA + ball.vy * cosA;
        ball.vx = nvx;
        ball.vy = nvy;
        ball.angle = normalizeAngle((ball.angle || 0) + spinAngle);
      } else {
        const enemy = this.getClosestEnemy(ball);
        const curVelSp = Math.hypot(ball.vx, ball.vy);
        const desiredAngle = Number.isFinite(ball.state?.desiredAngle)
          ? ball.state.desiredAngle
          : enemy
          ? Math.atan2(enemy.y - ball.y, enemy.x - ball.x)
          : curVelSp > 5
          ? Math.atan2(ball.vy, ball.vx)
          : ball.angle || 0;
        const turnRate = ball.state?.turnRate ?? (ball.steerRate > 0 ? ball.steerRate : 3.4);
        const diff = normalizeAngle(desiredAngle - (ball.angle || 0));
        ball.angle = normalizeAngle((ball.angle || 0) + Math.max(-turnRate * dt, Math.min(turnRate * dt, diff)));
        ball.angularVel = (ball.angularVel || 0) * Math.exp(-8 * dt);
        ball.angle = normalizeAngle(ball.angle + ball.angularVel * dt);
        const cosH = Math.cos(ball.angle);
        if (Math.abs(cosH) > 0.12) ball.facing = cosH >= 0 ? 1 : -1;

        const hx = Math.cos(ball.angle);
        const hy = Math.sin(ball.angle);
        const rx = -hy;
        const ry = hx;
        let vForward = ball.vx * hx + ball.vy * hy;
        let vLateral = ball.vx * rx + ball.vy * ry;

        const speedBoost = (this.suddenDeathActive ? 1.15 : 1) * (ball.dashTimer > 0 ? 1.85 : 1);
        const slowFactor = ball.slowTimer > 0 ? 0.65 : 1;
        const baseCap = Math.max(MAX_BALL_SPEED, ball.customSpeedCap || 0);
        const capSpeed = ball.dashTimer > 0 ? baseCap * 1.15 : baseCap;
        const targetSpeed = Math.min(capSpeed, ball.baseSpeed * speedBoost * slowFactor);

        const accel = ball.dashTimer > 0 ? 9.0 : (ball.state?.engineAccel ?? 4.6);
        vForward += (targetSpeed - vForward) * Math.min(1, dt * accel);
        const grip = ball.state?.lateralGrip ?? 5.2;
        vLateral *= Math.exp(-grip * dt);

        const spdBeforeCap = Math.hypot(vForward, vLateral);
        if (!ball.state) ball.state = {};
        ball.state.drift = Number(Math.min(1, (Math.abs(vLateral) / Math.max(80, spdBeforeCap)) * 1.8).toFixed(3));
        ball.state.forwardSpeed = Math.max(0, vForward);

        ball.vx = hx * vForward + rx * vLateral;
        ball.vy = hy * vForward + ry * vLateral;
        const spd = Math.hypot(ball.vx, ball.vy);
        if (spd > capSpeed && spd > 1e-6) {
          ball.vx = (ball.vx / spd) * capSpeed;
          ball.vy = (ball.vy / spd) * capSpeed;
        }
        if (spd > 5) {
          ball.lastDirX = ball.vx / spd;
          ball.lastDirY = ball.vy / spd;
        }
      }
    } else {
      let moveHint = null;
      if (ball.hookSpinTimer > 0) {
        const spinAngle = 9.2 * dt;
        const cosA = Math.cos(spinAngle);
        const sinA = Math.sin(spinAngle);
        const nvx = ball.vx * cosA - ball.vy * sinA;
        const nvy = ball.vx * sinA + ball.vy * cosA;
        ball.vx = nvx;
        ball.vy = nvy;
      } else if (ball.steerRate > 0) {
        const enemy = this.getClosestEnemy(ball);
        if (enemy) {
          const desired = Math.atan2(enemy.y - ball.y, enemy.x - ball.x);
          const curSp = Math.hypot(ball.vx, ball.vy);
          if (curSp > 5) {
            let curA = Math.atan2(ball.vy, ball.vx);
            let diff = desired - curA;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            curA += Math.max(-ball.steerRate * dt, Math.min(ball.steerRate * dt, diff));
            ball.vx = Math.cos(curA) * curSp;
            ball.vy = Math.sin(curA) * curSp;
          }
        }
      } else {
        moveHint = applyPersonalityMovement(this, ball, dt);
      }

      const speedBoost =
        (this.suddenDeathActive ? 1.15 : 1) *
        (ball.dashTimer > 0 ? 1.85 : 1) *
        (ball._glassSpeedTimer > 0 ? 1.15 : 1) *
        (moveHint?.targetSpeedMult ?? 1);
      const slowFactor = ball.slowTimer > 0 ? 0.65 : 1;
      const baseCap = Math.max(MAX_BALL_SPEED, ball.customSpeedCap || 0);
      const capSpeed = ball.dashTimer > 0 || ball._glassSpeedTimer > 0 ? baseCap * 1.15 : baseCap;
      const targetSpeed = Math.min(capSpeed, ball.baseSpeed * speedBoost * slowFactor);

      let speed = Math.hypot(ball.vx, ball.vy);
      if (moveHint?.skipSpeedRelax) {
        if (speed > 5) {
          ball.lastDirX = ball.vx / speed;
          ball.lastDirY = ball.vy / speed;
        }
      } else if (speed < 10) {
        ball.vx = ball.lastDirX * targetSpeed;
        ball.vy = ball.lastDirY * targetSpeed;
        speed = targetSpeed;
      } else {
        ball.lastDirX = ball.vx / speed;
        ball.lastDirY = ball.vy / speed;
        const relaxRate = ball.dashTimer > 0 ? 8 : ball.wallSpinGrace > 0 ? 1.2 : 3.5;
        const nextSpeed = speed + (targetSpeed - speed) * Math.min(1, dt * relaxRate);
        ball.vx = ball.lastDirX * nextSpeed;
        ball.vy = ball.lastDirY * nextSpeed;
      }

      if (isCustomShape) {
        const rawNoseAlign = ball.shape === 'poly' ? ball.shapeDims?.noseAlign || 0 : 0;
        const effNoseAlign = ball.wallSpinGrace > 0 ? rawNoseAlign * 0.35 : rawNoseAlign;
        if (effNoseAlign > 0 && speed > 20) {
          const headDiff = normalizeAngle(Math.atan2(ball.vy, ball.vx) - (ball.angle || 0));
          ball.angle = normalizeAngle((ball.angle || 0) + headDiff * Math.min(1, effNoseAlign * dt));
        }
        const spinBoost = getRelicSpinMult(this.getRelicsForOwner(ball.owner));
        const clampedW = clampAngularVel(ball, ball.angularVel || 0, spinBoost);
        ball.angle = normalizeAngle((ball.angle || 0) + clampedW * dt);
        ball.angularVel = clampedW * Math.exp(-(ball.state?.angDamp ?? 2.4) * dt);
      }
    }

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    if (!this.headless) {
      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 9) ball.trail.shift();
    }

    // Shackles Ball inner cage wall reflection
    if (ball.trappedCageId && !(ball.phaseTimer > 0)) {
      const cage = this.hazards.find((h) => h.id === ball.trappedCageId && h.kind === 'shackle_cage');
      if (!cage) {
        ball.trappedCageId = null;
      } else {
        const dx = ball.x - cage.x;
        const dy = ball.y - cage.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const maxR = Math.max(8, cage.radius - ball.radius);
        if (dist >= maxR) {
          const nx = dx / dist;
          const ny = dy / dist;
          ball.x = cage.x + nx * maxR;
          ball.y = cage.y + ny * maxR;
          const vn = ball.vx * nx + ball.vy * ny;
          if (vn > 0) {
            ball.vx -= 2 * vn * nx;
            ball.vy -= 2 * vn * ny;
          }
          if (ball.cageBounceCd <= 0) {
            ball.cageBounceCd = 0.28;
            this.dealDamage(ball, cage.wallDmg, cage.owner, 'shackle', cage.sourceBallId || null);
            this.addParticleBurst(ball.x + nx * ball.radius, ball.y + ny * ball.radius, '#fb7185', 4);
          }
        }
      }
    }

    // Wall collisions against current arena bounds
    const b = this.bounds;
    let wallHit = null;

    if (!isCustomShape) {
      const r = ball.radius;
      if (ball.x - r < b.left) {
        ball.x = b.left + r;
        ball.vx = Math.abs(ball.vx);
        wallHit = { x: b.left, y: ball.y, nx: 1, ny: 0 };
      } else if (ball.x + r > b.right) {
        ball.x = b.right - r;
        ball.vx = -Math.abs(ball.vx);
        wallHit = { x: b.right, y: ball.y, nx: -1, ny: 0 };
      }

      if (ball.y - r < b.top) {
        ball.y = b.top + r;
        ball.vy = Math.abs(ball.vy);
        wallHit = wallHit || { x: ball.x, y: b.top, nx: 0, ny: 1 };
      } else if (ball.y + r > b.bottom) {
        ball.y = b.bottom - r;
        ball.vy = -Math.abs(ball.vy);
        wallHit = wallHit || { x: ball.x, y: b.bottom, nx: 0, ny: -1 };
      }
    } else {
      const ext = this.getBallExtent(ball);
      const wBounds = b.right - b.left;
      const hBounds = b.bottom - b.top;

      if (ext.maxX - ext.minX >= wBounds) {
        ball.x = (b.left + b.right) * 0.5;
      } else if (ball.x + ext.minX < b.left) {
        ball.x = b.left - ext.minX;
        const cp = this._getWallContactPoint(ball, 'x', -1, b.left);
        this._applyWallImpulse(ball, cp.x, cp.y, 1, 0);
        wallHit = { x: cp.x, y: cp.y, nx: 1, ny: 0 };
      } else if (ball.x + ext.maxX > b.right) {
        ball.x = b.right - ext.maxX;
        const cp = this._getWallContactPoint(ball, 'x', 1, b.right);
        this._applyWallImpulse(ball, cp.x, cp.y, -1, 0);
        wallHit = { x: cp.x, y: cp.y, nx: -1, ny: 0 };
      }

      if (ext.maxY - ext.minY >= hBounds) {
        ball.y = (b.top + b.bottom) * 0.5;
      } else if (ball.y + ext.minY < b.top) {
        ball.y = b.top - ext.minY;
        const cp = this._getWallContactPoint(ball, 'y', -1, b.top);
        this._applyWallImpulse(ball, cp.x, cp.y, 0, 1);
        wallHit = wallHit || { x: cp.x, y: cp.y, nx: 0, ny: 1 };
      } else if (ball.y + ext.maxY > b.bottom) {
        ball.y = b.bottom - ext.maxY;
        const cp = this._getWallContactPoint(ball, 'y', 1, b.bottom);
        this._applyWallImpulse(ball, cp.x, cp.y, 0, -1);
        wallHit = wallHit || { x: cp.x, y: cp.y, nx: 0, ny: -1 };
      }

      if (isVehicle && wallHit) {
        const vFwd = ball.vx * Math.cos(ball.angle) + ball.vy * Math.sin(ball.angle);
        if (vFwd < 0) {
          ball.angle = normalizeAngle(Math.atan2(ball.vy, ball.vx));
          const cosH = Math.cos(ball.angle);
          if (Math.abs(cosH) > 0.12) ball.facing = cosH >= 0 ? 1 : -1;
          const postExt = this.getBallExtent(ball);
          if (postExt.maxX - postExt.minX >= wBounds) {
            ball.x = (b.left + b.right) * 0.5;
          } else {
            ball.x = Math.max(b.left - postExt.minX, Math.min(b.right - postExt.maxX, ball.x));
          }
          if (postExt.maxY - postExt.minY >= hBounds) {
            ball.y = (b.top + b.bottom) * 0.5;
          } else {
            ball.y = Math.max(b.top - postExt.minY, Math.min(b.bottom - postExt.maxY, ball.y));
          }
        }
      }
      this._guardBallFinite(ball);
    }

    if (wallHit) {
      if (ball.ballId !== 'pacman') {
        if (Math.abs(ball.vx) < 35) ball.vx += (ball.vx >= 0 ? 1 : -1) * 45;
        if (Math.abs(ball.vy) < 35) ball.vy += (ball.vy >= 0 ? 1 : -1) * 45;
      }
      onMovementWallHit(this, ball, wallHit);

      if (ball.wallSlamBonusTimer > 0) {
        ball.wallSlamBonusTimer = 0;
        this.dealDamage(ball, 5, ball.wallSlamOwner || 0, 'wallslam', ball.wallSlamBallId || null);
        this.emitText(ball.x, ball.y - ball.radius - 10, 'SLAM!', '#38bdf8');
      }

      if (this.roundStats && (ball.owner === 1 || ball.owner === 2)) {
        this.roundStats.wallHits[ball.owner] += 1;
      }
      this.emitEvent('wall', { owner: ball.owner });
      this.addParticleBurst(wallHit.x, wallHit.y, '#e2e8f0', 4);
      const handler = ABILITY_HANDLERS[ball.ballId];
      if (handler && handler.onWallHit) {
        this._actingBallId = ball.ballId;
        this._actingEntityId = ball.id;
        this._inAbilityDirectCall = true;
        try {
          handler.onWallHit(this, ball, wallHit);
        } finally {
          this._inAbilityDirectCall = false;
          this._actingBallId = null;
          this._actingEntityId = null;
        }
      }
      const ballRelics = this.getRelicsForOwner(ball.owner);
      const oppRelics = this.getRelicsForOwner(ball.owner === 1 ? 2 : 1);
      if (ballRelics.length > 0 || oppRelics.length > 0) {
        applyRelicsOnWallHit(this, ball, ballRelics, oppRelics);
      }
    }
  }

  resolveBallCollisions() {
    for (let i = 0; i < this.balls.length; i++) {
      const a = this.balls[i];
      if (a.hp <= 0 || a.phaseTimer > 0) continue;
      for (let j = i + 1; j < this.balls.length; j++) {
        const b = this.balls[j];
        if (b.hp <= 0 || b.phaseTimer > 0) continue;

        // Skip bounce separation if one Vampire ball is actively latched onto the other
        if (a.state?.latchTargetId === b.id || b.state?.latchTargetId === a.id) {
          continue;
        }

        const aIsCircle = !a.shape || a.shape === 'circle';
        const bIsCircle = !b.shape || b.shape === 'circle';
        let nx;
        let ny;
        let cx;
        let cy;
        let impactRelSpeed;
        let impactFwdA;
        let impactFwdB;

        if (aIsCircle && bIsCircle) {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.radius + b.radius;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq) || 0.001;
          nx = dx / dist;
          ny = dy / dist;
          const overlap = minDist - dist;
          cx = a.x + nx * (a.radius - overlap * 0.5);
          cy = a.y + ny * (a.radius - overlap * 0.5);

          const invA = 1 / Math.max(0.2, a.mass || 1);
          const invB = 1 / Math.max(0.2, b.mass || 1);
          const invSum = invA + invB;
          const wA = invA / invSum;
          const wB = invB / invSum;

          a.x -= nx * (overlap * wA + 0.5);
          a.y -= ny * (overlap * wA + 0.5);
          b.x += nx * (overlap * wB + 0.5);
          b.y += ny * (overlap * wB + 0.5);

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          impactRelSpeed = Math.hypot(rvx, rvy);
          impactFwdA = Math.max(0, a.vx * Math.cos(a.angle || 0) + a.vy * Math.sin(a.angle || 0));
          impactFwdB = Math.max(0, b.vx * Math.cos(b.angle || 0) + b.vy * Math.sin(b.angle || 0));
          const velAlongNormal = rvx * nx + rvy * ny;
          if (velAlongNormal < 0) {
            const impBoost = Math.max(
              getRelicCollisionImpulseMult(this.getRelicsForOwner(a.owner)),
              getRelicCollisionImpulseMult(this.getRelicsForOwner(b.owner))
            );
            const jImp = (-(2 * velAlongNormal) / invSum) * impBoost;
            a.vx -= jImp * invA * nx;
            a.vy -= jImp * invA * ny;
            b.vx += jImp * invB * nx;
            b.vy += jImp * invB * ny;
          } else {
            a.vx -= nx * 40 * wA * 2;
            a.vy -= ny * 40 * wA * 2;
            b.vx += nx * 40 * wB * 2;
            b.vy += ny * 40 * wB * 2;
          }
        } else {
          const manifold = this.collideBallsManifold(a, b);
          if (!manifold) continue;

          nx = manifold.nx;
          ny = manifold.ny;
          cx = manifold.cx;
          cy = manifold.cy;
          const depth = manifold.depth;

          const invA = 1 / Math.max(0.2, a.mass || 1);
          const invB = 1 / Math.max(0.2, b.mass || 1);
          const invSum = invA + invB;
          const wA = invA / invSum;
          const wB = invB / invSum;

          a.x -= nx * (depth * wA + 0.5);
          a.y -= ny * (depth * wA + 0.5);
          b.x += nx * (depth * wB + 0.5);
          b.y += ny * (depth * wB + 0.5);

          const invIA = !aIsCircle ? 1 / getBallInertia(a) : 0;
          const invIB = !bIsCircle ? 1 / getBallInertia(b) : 0;
          const rAx = cx - a.x;
          const rAy = cy - a.y;
          const rBx = cx - b.x;
          const rBy = cy - b.y;
          const wVelA = Number.isFinite(a.angularVel) ? a.angularVel : 0;
          const wVelB = Number.isFinite(b.angularVel) ? b.angularVel : 0;
          const wContactA = wVelA * 0.25;
          const wContactB = wVelB * 0.25;

          const vAx = a.vx - wContactA * rAy;
          const vAy = a.vy + wContactA * rAx;
          const vBx = b.vx - wContactB * rBy;
          const vBy = b.vy + wContactB * rBx;
          const rvx = vBx - vAx;
          const rvy = vBy - vAy;
          impactRelSpeed = Math.hypot(rvx, rvy);
          impactFwdA = Math.max(0, a.vx * Math.cos(a.angle || 0) + a.vy * Math.sin(a.angle || 0));
          impactFwdB = Math.max(0, b.vx * Math.cos(b.angle || 0) + b.vy * Math.sin(b.angle || 0));

          const velAlongNormal = rvx * nx + rvy * ny;
          if (velAlongNormal < 0) {
            const impBoost = Math.max(
              getRelicCollisionImpulseMult(this.getRelicsForOwner(a.owner)),
              getRelicCollisionImpulseMult(this.getRelicsForOwner(b.owner))
            );
            const rACrossN = rAx * ny - rAy * nx;
            const rBCrossN = rBx * ny - rBy * nx;
            const denomN = invSum + rACrossN * rACrossN * invIA + rBCrossN * rBCrossN * invIB;
            const jN = denomN > 1e-6 ? (-(2 * velAlongNormal) / denomN) * impBoost : 0;

            const spinBoostA = getRelicSpinMult(this.getRelicsForOwner(a.owner));
            const spinBoostB = getRelicSpinMult(this.getRelicsForOwner(b.owner));
            a.vx -= jN * invA * nx;
            a.vy -= jN * invA * ny;
            b.vx += jN * invB * nx;
            b.vy += jN * invB * ny;

            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const rACrossT = rAx * ty - rAy * tx;
            const rBCrossT = rBx * ty - rBy * tx;
            const denomT = invSum + rACrossT * rACrossT * invIA + rBCrossT * rBCrossT * invIB;
            const mu = 0.12;
            const rawJt = denomT > 1e-6 ? -vt / denomT : 0;
            const maxJt = mu * Math.abs(jN);
            const jT = Math.max(-maxJt, Math.min(maxJt, rawJt));
            a.vx -= jT * invA * tx;
            a.vy -= jT * invA * ty;
            b.vx += jT * invB * tx;
            b.vy += jT * invB * ty;

            const collideTorqueScale = 0.32;
            if (invIA > 0) {
              const rawDeltaA = -(rACrossN * jN + rACrossT * jT) * invIA * spinBoostA * collideTorqueScale;
              const maxStepA = 1.3 * Math.min(1.3, spinBoostA);
              const deltaA = Math.max(-maxStepA, Math.min(maxStepA, rawDeltaA));
              a.angularVel = clampAngularVel(a, wVelA + deltaA, spinBoostA);
              a.wallSpinGrace = Math.max(a.wallSpinGrace || 0, 0.3);
            }
            if (invIB > 0) {
              const rawDeltaB = (rBCrossN * jN + rBCrossT * jT) * invIB * spinBoostB * collideTorqueScale;
              const maxStepB = 1.3 * Math.min(1.3, spinBoostB);
              const deltaB = Math.max(-maxStepB, Math.min(maxStepB, rawDeltaB));
              b.angularVel = clampAngularVel(b, wVelB + deltaB, spinBoostB);
              b.wallSpinGrace = Math.max(b.wallSpinGrace || 0, 0.3);
            }
          } else {
            a.vx -= nx * 40 * wA * 2;
            a.vy -= ny * 40 * wA * 2;
            b.vx += nx * 40 * wB * 2;
            b.vy += ny * 40 * wB * 2;
          }

          if (!aIsCircle) this._guardBallFinite(a);
          if (!bIsCircle) this._guardBallFinite(b);
        }

        if (a.owner !== b.owner && !a.contactCooldowns[b.id]) {
          a.contactCooldowns[b.id] = CONTACT_COOLDOWN_SEC;
          b.contactCooldowns[a.id] = CONTACT_COOLDOWN_SEC;

          const midX = aIsCircle && bIsCircle ? (a.x + b.x) * 0.5 : cx;
          const midY = aIsCircle && bIsCircle ? (a.y + b.y) * 0.5 : cy;
          this.addParticleBurst(midX, midY, '#fef08a', 6);
          this.emitEvent('clash', {});

          const dmgToB = a.contactDmg;
          const dmgToA = b.contactDmg;
          if (dmgToB > 0) this.dealDamage(b, dmgToB, a.owner, 'contact', a.ballId);
          if (dmgToA > 0) this.dealDamage(a, dmgToA, b.owner, 'contact', b.ballId);

          const contactInfoA = {
            x: cx,
            y: cy,
            nx,
            ny,
            relativeSpeed: impactRelSpeed,
            leverArm: Math.hypot(cx - a.x, cy - a.y),
            forwardSpeed: impactFwdA,
          };
          const contactInfoB = {
            x: cx,
            y: cy,
            nx: -nx,
            ny: -ny,
            relativeSpeed: impactRelSpeed,
            leverArm: Math.hypot(cx - b.x, cy - b.y),
            forwardSpeed: impactFwdB,
          };

          const hA = ABILITY_HANDLERS[a.ballId];
          const hB = ABILITY_HANDLERS[b.ballId];
          if (a.hp > 0 && b.hp > 0 && hA && hA.onBallHit) {
            this._actingBallId = a.ballId;
            this._actingEntityId = a.id;
            this._inAbilityDirectCall = true;
            try {
              hA.onBallHit(this, a, b, contactInfoA);
            } finally {
              this._inAbilityDirectCall = false;
              this._actingBallId = null;
              this._actingEntityId = null;
            }
          }
          if (a.hp > 0 && b.hp > 0 && hB && hB.onBallHit) {
            this._actingBallId = b.ballId;
            this._actingEntityId = b.id;
            this._inAbilityDirectCall = true;
            try {
              hB.onBallHit(this, b, a, contactInfoB);
            } finally {
              this._inAbilityDirectCall = false;
              this._actingBallId = null;
              this._actingEntityId = null;
            }
          }
          if (a.hp > 0 && b.hp > 0) {
            const relA = this.getRelicsForOwner(a.owner);
            const relB = this.getRelicsForOwner(b.owner);
            if (relA.length > 0) applyRelicsOnBallHit(this, a, b, relA);
            if (relB.length > 0) applyRelicsOnBallHit(this, b, a, relB);
          }
        }
      }
    }
  }

  updateHelpers(dt) {
    for (const h of [...this.helpers]) {
      if (h._dead) continue;
      if (h.ttl != null) {
        h.ttl -= dt;
        if (h.ttl <= 0) {
          h._dead = true;
          continue;
        }
      }
      const parent = this.balls.find((b) => b.id === h.parentId && b.hp > 0);
      if (!parent && !h.independent) {
        h._dead = true;
        continue;
      }

      this._actingBallId = h.sourceBallId || parent?.ballId || this.selectedBallIds[h.owner] || null;
      this._actingEntityId = h.sourceEntityId || parent?.id || null;
      try {
        for (const k of Object.keys(h.hitCooldowns)) {
          h.hitCooldowns[k] -= dt;
          if (h.hitCooldowns[k] <= 0) delete h.hitCooldowns[k];
        }

        if (h.kind === 'forge_orb') {
          h.x += h.vx * dt;
          h.y += h.vy * dt;
          const b = this.bounds;
          if (h.x - h.radius < b.left) { h.x = b.left + h.radius; h.vx = Math.abs(h.vx); }
          if (h.x + h.radius > b.right) { h.x = b.right - h.radius; h.vx = -Math.abs(h.vx); }
          if (h.y - h.radius < b.top) { h.y = b.top + h.radius; h.vy = Math.abs(h.vy); }
          if (h.y + h.radius > b.bottom) { h.y = b.bottom - h.radius; h.vy = -Math.abs(h.vy); }

          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0 || h.hitCooldowns[enemy.id]) continue;
            if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
              h.hitCooldowns[enemy.id] = 0.38;
              this.dealDamage(enemy, h.dmg, h.owner, 'helper');
            }
          }
        } else if (h.kind === 'shadow_decoy') {
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0 || h.hitCooldowns[enemy.id]) continue;
            if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
              h.hitCooldowns[enemy.id] = 0.45;
              this.dealDamage(enemy, h.dmg, h.owner, 'ninja');
              this.addParticleBurst(h.x, h.y, '#94a3b8', 6);
            }
          }
        } else if (h.kind === 'mini_turret') {
          const enemy = this.balls.find((ball) => ball.owner !== h.owner && ball.hp > 0);
          if (enemy) {
            h.orbitAngle = Math.atan2(enemy.y - h.y, enemy.x - h.x);
            h.fireTimer -= dt;
            if (h.fireTimer <= 0) {
              h.fireTimer = h.fireRate || 1.15;
              this.addProjectile({
                kind: 'dart',
                owner: h.owner,
                x: h.x + Math.cos(h.orbitAngle) * 20,
                y: h.y + Math.sin(h.orbitAngle) * 20,
                vx: Math.cos(h.orbitAngle) * 440,
                vy: Math.sin(h.orbitAngle) * 440,
                radius: 9,
                dmg: h.dmg || 4,
                bouncesLeft: 0,
                ttl: 1.5,
                color: '#38bdf8',
              });
            }
          }
        } else if (h.kind === 'hook_claw') {
          h.orbitAngle += h.angularSpeed * dt;
          h.x = parent.x + Math.cos(h.orbitAngle) * h.orbitRadius;
          h.y = parent.y + Math.sin(h.orbitAngle) * h.orbitRadius;
          if (h.hookCooldown > 0) h.hookCooldown -= dt;
          if (h.wallHitCd > 0) h.wallHitCd -= dt;

          if (h.hookedId) {
            const target = this.balls.find((ball) => ball.id === h.hookedId && ball.hp > 0);
            if (!target || h.hookTimer <= 0) {
              if (target) {
                const tangent = h.orbitAngle + Math.PI / 2;
                const fling = 620;
                target.vx = parent.vx * 0.4 + Math.cos(tangent) * fling;
                target.vy = parent.vy * 0.4 + Math.sin(tangent) * fling;
                target.wallSlamBonusTimer = 1.0;
                target.wallSlamOwner = h.owner;
                target.wallSlamBallId = parent.ballId || 'hook';
                this.emitText(target.x, target.y - target.radius - 8, 'FLUNG!', '#f97316');
              }
              h.hookedId = null;
              h.hookTimer = 0;
              h.hookCooldown = 0.75;
            } else {
              h.hookTimer -= dt;
              const b = this.bounds;
              // Drag parent subtly toward nearest wall while carrying so victim hits walls
              const dL = parent.x - b.left;
              const dR = b.right - parent.x;
              const dT = parent.y - b.top;
              const dB = b.bottom - parent.y;
              const minD = Math.min(dL, dR, dT, dB);
              const pull = 190 * dt;
              if (minD === dL) parent.vx -= pull;
              else if (minD === dR) parent.vx += pull;
              else if (minD === dT) parent.vy -= pull;
              else parent.vy += pull;

              const ext = this.getBallExtent(target);
              const rawX = h.x + Math.cos(h.orbitAngle) * (target.radius * 0.55);
              const rawY = h.y + Math.sin(h.orbitAngle) * (target.radius * 0.55);
              const minX = b.left - ext.minX;
              const maxX = b.right - ext.maxX;
              const minY = b.top - ext.minY;
              const maxY = b.bottom - ext.maxY;
              const clampedX = minX <= maxX ? Math.max(minX, Math.min(maxX, rawX)) : (b.left + b.right) * 0.5;
              const clampedY = minY <= maxY ? Math.max(minY, Math.min(maxY, rawY)) : (b.top + b.bottom) * 0.5;
              const hitWall =
                rawX <= minX + 1 || rawX >= maxX - 1 || rawY <= minY + 1 || rawY >= maxY - 1;

              target.x = clampedX;
              target.y = clampedY;
              const tangent = h.orbitAngle + Math.PI / 2;
              const spinSp = h.angularSpeed * h.orbitRadius * 0.65;
              target.vx = parent.vx * 0.4 + Math.cos(tangent) * spinSp;
              target.vy = parent.vy * 0.4 + Math.sin(tangent) * spinSp;

              if (hitWall && (h.wallHitCd || 0) <= 0) {
                h.wallHitCd = 0.24;
                this.dealDamage(target, 11, h.owner, 'hook_wall');
                this.addParticleBurst(clampedX, clampedY, '#f97316', 10);
                this.emitText(clampedX, clampedY - target.radius - 10, 'WALL SLAM!', '#f97316');
                this.emitEvent('wall', { owner: target.owner });
              }
            }
          } else if ((h.hookCooldown || 0) <= 0) {
            const sx = parent.x + Math.cos(h.orbitAngle) * (h.orbitRadius * 0.68);
            const sy = parent.y + Math.sin(h.orbitAngle) * (h.orbitRadius * 0.68);
            for (const enemy of this.getEnemyBalls(h.owner)) {
              if (enemy.phaseTimer > 0) continue;
              const hitTip = this.closestPointOnBall(enemy, h.x, h.y).dist <= h.hitRadius;
              const hitShaft = this.closestPointOnBall(enemy, sx, sy).dist <= h.hitRadius * 0.65;
              if (hitTip || hitShaft) {
                const missingFrac = Math.max(0, Math.min(1, 1 - parent.hp / Math.max(1, parent.maxHp)));
                h.hookedId = enemy.id;
                h.hookTimer = 1.0 + missingFrac * 1.7;
                h.wallHitCd = 0.04;
                this.dealDamage(enemy, 4, h.owner, 'hook_latch');
                this.addParticleBurst(enemy.x, enemy.y, '#f97316', 8);
                this.emitText(
                  enemy.x,
                  enemy.y - enemy.radius - 10,
                  `HOOKED! ${h.hookTimer.toFixed(1)}s`,
                  '#f97316'
                );
                this.emitEvent('ability', { kind: 'harpoon', owner: h.owner });
                break;
              }
            }
          }
          } else if (h.kind === 'soccer_ball') {
            const b = this.bounds;
            const drag = Math.pow(0.86, dt);
            h.vx *= drag;
            h.vy *= drag;
            h.x += h.vx * dt;
            h.y += h.vy * dt;
            const sp = Math.hypot(h.vx, h.vy);
            h.angle = ((h.angle || 0) + (sp / 32) * dt) % (Math.PI * 2);

            let bounced = false;
            if (h.x - h.radius < b.left) { h.x = b.left + h.radius; h.vx = Math.abs(h.vx); bounced = true; }
            if (h.x + h.radius > b.right) { h.x = b.right - h.radius; h.vx = -Math.abs(h.vx); bounced = true; }
            if (h.y - h.radius < b.top) { h.y = b.top + h.radius; h.vy = Math.abs(h.vy); bounced = true; }
            if (h.y + h.radius > b.bottom) { h.y = b.bottom - h.radius; h.vy = -Math.abs(h.vy); bounced = true; }
            if (bounced) {
              h.charge = Math.min(6, (h.charge || 0) + 1);
              this.addParticleBurst(h.x, h.y, '#facc15', 4);
            }

            for (const ally of this.balls) {
              if (ally.owner !== h.owner || ally.hp <= 0 || h.hitCooldowns[ally.id]) continue;
              if (this.closestPointOnBall(ally, h.x, h.y).dist <= h.radius + 8) {
                h.hitCooldowns[ally.id] = 0.28;
                const target = this.getClosestEnemy(ally);
                const ang = target
                  ? Math.atan2(target.y - h.y, target.x - h.x)
                  : Math.atan2(h.y - ally.y, h.x - ally.x);
                const kickSp = 560 + Math.min(200, (h.charge || 0) * 35);
                h.vx = Math.cos(ang) * kickSp;
                h.vy = Math.sin(ang) * kickSp;
                this.addParticleBurst(h.x, h.y, '#22c55e', 6);
              }
            }

            for (const enemy of this.getEnemyBalls(h.owner)) {
              if (enemy.phaseTimer > 0 || h.hitCooldowns[enemy.id]) continue;
              if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
                h.hitCooldowns[enemy.id] = 0.36;
                const chg = h.charge || 0;
                const dmg = (h.dmg || 7) + chg * (h.chargeDmg || 2.8);
                this.dealDamage(enemy, dmg, h.owner, 'soccer');
                const dx = enemy.x - h.x;
                const dy = enemy.y - h.y;
                const dist = Math.hypot(dx, dy) || 1;
                const kb = 220 + chg * 55;
                enemy.vx += (dx / dist) * kb;
                enemy.vy += (dy / dist) * kb;
                h.vx = -(dx / dist) * 380;
                h.vy = -(dy / dist) * 380;
                if (chg >= 2) {
                  this.emitText(enemy.x, enemy.y - enemy.radius - 12, 'GOOOL!', '#facc15');
                  this.addParticleBurst(h.x, h.y, '#facc15', 14);
                  this.triggerShake(7, 0.16);
                }
                h.charge = 0;
                break;
              }
            }
          } else if (h.kind === 'pinata_effigy') {
            const b = this.bounds;
            const drag = Math.pow(0.92, dt);
            h.vx *= drag;
            h.vy *= drag;
            h.x += h.vx * dt;
            h.y += h.vy * dt;
            h.angle = ((h.angle || 0) + 1.8 * dt) % (Math.PI * 2);
            if (h.x - h.radius < b.left) { h.x = b.left + h.radius; h.vx = Math.abs(h.vx); }
            if (h.x + h.radius > b.right) { h.x = b.right - h.radius; h.vx = -Math.abs(h.vx); }
            if (h.y - h.radius < b.top) { h.y = b.top + h.radius; h.vy = Math.abs(h.vy); }
            if (h.y + h.radius > b.bottom) { h.y = b.bottom - h.radius; h.vy = -Math.abs(h.vy); }

            for (const ball of this.balls) {
              if (ball.hp <= 0 || ball.phaseTimer > 0 || h.hitCooldowns[ball.id]) continue;
              if (this.closestPointOnBall(ball, h.x, h.y).dist <= h.radius) {
                h.hitCooldowns[ball.id] = 0.48;
                h.hitsLeft = (h.hitsLeft ?? 3) - 1;
                const dx = h.x - ball.x;
                const dy = h.y - ball.y;
                const dist = Math.hypot(dx, dy) || 1;
                h.vx = (dx / dist) * 240;
                h.vy = (dy / dist) * 240;
                if (ball.owner !== h.owner) {
                  this.dealDamage(ball, h.dmg || 3.5, h.owner, 'pinata');
                }
                const candyCount = h.hitsLeft <= 0 ? 4 : 2;
                for (let c = 0; c < candyCount; c++) {
                  const ca = (c * Math.PI * 2) / candyCount + this.rng() * 0.7;
                  this.addHazard(
                    {
                      kind: 'fiesta_candy',
                      owner: h.owner,
                      x: h.x,
                      y: h.y,
                      vx: Math.cos(ca) * (150 + this.rng() * 90),
                      vy: Math.sin(ca) * (150 + this.rng() * 90),
                      radius: 17,
                      heal: 4,
                      speedBoost: 1.07,
                      enemyDmg: 4.5,
                      enemyBurnTicks: 2,
                      allyGrace: 0.25,
                      ttl: 7.5,
                    },
                    6
                  );
                }
                this.addParticleBurst(h.x, h.y, '#f472b6', 10);
                if (h.hitsLeft <= 0) {
                  this.emitText(h.x, h.y - 24, 'FIESTA!', '#facc15');
                  h._dead = true;
                }
                break;
              }
            }
          } else {
          // Orbiting or velocity-aligned weapon helper (orbital, blade, axe, spear, hammer, chainsaw, drill, lance, spartan_hoplite)
          if (h.alignVelocity && parent) {
            const sp = Math.hypot(parent.vx, parent.vy);
            if (sp > 5) h.orbitAngle = Math.atan2(parent.vy, parent.vx);
            const pExtR = parent.shape && parent.shape !== 'circle' ? this.getBallExtent(parent).maxRadius : parent.radius;
            h.orbitRadius = pExtR + (h.protrusion || 16);
          } else {
            h.orbitAngle += h.angularSpeed * dt;
          }
          h.x = parent.x + Math.cos(h.orbitAngle) * h.orbitRadius;
          h.y = parent.y + Math.sin(h.orbitAngle) * h.orbitRadius;

          if (h.blockProj) {
            if (h.blockCd > 0) h.blockCd = Math.max(0, h.blockCd - dt);
            if ((h.blockCd || 0) <= 0) {
              for (let pi = this.projectiles.length - 1; pi >= 0; pi--) {
                const p = this.projectiles[pi];
                if (p.owner === h.owner || p.piercing) continue;
                if (Math.hypot(p.x - h.x, p.y - h.y) <= (h.hitRadius || 18) + p.radius + 8) {
                  h.blockCd = 0.42;
                  this.addParticleBurst(p.x, p.y, '#fde047', 6);
                  this.emitText(h.x, h.y - 18, 'PHALANX!', '#fde047');
                  this.projectiles.splice(pi, 1);
                  break;
                }
              }
            }
          }

          const hasShaft =
            h.longBlade ||
            h.kind === 'axe' ||
            h.kind === 'spear' ||
            h.kind === 'hammer' ||
            h.kind === 'knight_lance' ||
            h.kind === 'hypergamy_symbol' ||
            h.kind === 'dondurma_paddle' ||
            h.kind === 'spartan_hoplite';
          const sx = hasShaft ? parent.x + Math.cos(h.orbitAngle) * (h.orbitRadius * 0.68) : h.x;
          const sy = hasShaft ? parent.y + Math.sin(h.orbitAngle) * (h.orbitRadius * 0.68) : h.y;

          const isHeavyWeapon =
            h.kind === 'axe' ||
            h.kind === 'hypergamy_symbol' ||
            h.kind === 'hammer' ||
            h.kind === 'dondurma_paddle' ||
            h.kind === 'knight_lance';
          const isGrinder = h.kind === 'chainsaw' || h.kind === 'drill';
          const dislocatePx = h.dislocatePx ?? (isHeavyWeapon ? 9 : isGrinder ? 3.5 : 6);
          const tangBias = h.tangBias ?? (isHeavyWeapon ? 0.42 : isGrinder ? 0.25 : 0.36);
          const contactShove = h.contactShove ?? (isHeavyWeapon ? 185 : isGrinder ? 95 : 120);
          const spinKick = isHeavyWeapon ? 1.3 : isGrinder ? 0.65 : 0.9;
          const bBounds = this.bounds;
          const wCap = Math.max(MAX_BALL_SPEED, 720) * 1.15;

          const computeWeaponPushDir = (enemy) => {
            const pdx = enemy.x - parent.x;
            const pdy = enemy.y - parent.y;
            const pdist = Math.hypot(pdx, pdy) || 1;
            const rx = pdx / pdist;
            const ry = pdy / pdist;
            let tx = 0;
            let ty = 0;
            if (h.alignVelocity) {
              tx = parent.lastDirX || Math.cos(h.orbitAngle);
              ty = parent.lastDirY || Math.sin(h.orbitAngle);
            } else if (h.angularSpeed) {
              const sgn = h.angularSpeed >= 0 ? 1 : -1;
              tx = -Math.sin(h.orbitAngle) * sgn;
              ty = Math.cos(h.orbitAngle) * sgn;
            }
            const bx = rx * (1 - tangBias) + tx * tangBias;
            const by = ry * (1 - tangBias) + ty * tangBias;
            const bd = Math.hypot(bx, by) || 1;
            return { px: bx / bd, py: by / bd };
          };

          const nudgeEnemyInBounds = (enemy, dx, dy) => {
            const ext = enemy.shape && enemy.shape !== 'circle' ? this.getBallExtent(enemy) : null;
            const minX = ext ? bBounds.left - ext.minX : bBounds.left + enemy.radius;
            const maxX = ext ? bBounds.right - ext.maxX : bBounds.right - enemy.radius;
            const minY = ext ? bBounds.top - ext.minY : bBounds.top + enemy.radius;
            const maxY = ext ? bBounds.bottom - ext.maxY : bBounds.bottom - enemy.radius;
            enemy.x = minX <= maxX ? Math.max(minX, Math.min(maxX, enemy.x + dx)) : (bBounds.left + bBounds.right) * 0.5;
            enemy.y = minY <= maxY ? Math.max(minY, Math.min(maxY, enemy.y + dy)) : (bBounds.top + bBounds.bottom) * 0.5;
          };

          if (!h.touchTimers) h.touchTimers = {};
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0) continue;
            const hitTip = this.closestPointOnBall(enemy, h.x, h.y).dist <= h.hitRadius;
            const hitShaft = hasShaft && this.closestPointOnBall(enemy, sx, sy).dist <= h.hitRadius * 0.68;
            if (!hitTip && !hitShaft) continue;

            const { px, py } = computeWeaponPushDir(enemy);
            const invMass = 1 / Math.max(0.6, enemy.mass || 1);

            if (!h.hitCooldowns[enemy.id]) {
              h.hitCooldowns[enemy.id] = h.hitCd || 0.38;
              h.touchTimers[enemy.id] = 0.16;
              let hitDmg = h.dmg;
              if (h.speedDmgFactor && parent) {
                const sp = Math.hypot(parent.vx, parent.vy);
                hitDmg += Math.max(0, (sp - 260) * h.speedDmgFactor);
              }
              this.dealDamage(enemy, hitDmg, h.owner, 'orbit');
              if (h.kind === 'hypergamy_symbol' && parent) {
                this.healBall(parent, 2);
                h.upgrades = Math.min(6, (h.upgrades || 0) + 1);
                h.dmg = 9 + h.upgrades * 1.1;
                h.angularSpeed = 4.2 + h.upgrades * 0.45;
                h.orbitRadius = Math.min(198, 162 + h.upgrades * 6);
                this.emitText(enemy.x, enemy.y - enemy.radius - 12, 'TOP 20%!', '#f472b6');
              } else if (h.kind === 'dondurma_paddle') {
                this.applyChill(enemy, 1, h.owner);
              }
              if (h.stunDuration) {
                enemy.stunTimer = Math.max(enemy.stunTimer, h.stunDuration);
                this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'STUN!', '#facc15');
              }
              if (h.knockback) {
                enemy.vx += px * h.knockback * Math.min(1.25, invMass);
                enemy.vy += py * h.knockback * Math.min(1.25, invMass);
                const sp = Math.hypot(enemy.vx, enemy.vy);
                if (sp > wCap) {
                  enemy.vx = (enemy.vx / sp) * wCap;
                  enemy.vy = (enemy.vy / sp) * wCap;
                }
              }
              // Immediate tactile hit dislocation + rotational kick on non-circular enemies
              if (dislocatePx > 0) {
                nudgeEnemyInBounds(enemy, px * dislocatePx, py * dislocatePx);
              }
              if (enemy.shape && enemy.shape !== 'circle') {
                const hitX = hitTip ? h.x : sx;
                const hitY = hitTip ? h.y : sy;
                const cross = (hitX - enemy.x) * py - (hitY - enemy.y) * px;
                const kickDir = cross >= 0 ? 1 : -1;
                const spinBoost = getRelicSpinMult(this.getRelicsForOwner(enemy.owner));
                enemy.angularVel = clampAngularVel(enemy, (enemy.angularVel || 0) + kickDir * spinKick, spinBoost);
                enemy.wallSpinGrace = Math.max(enemy.wallSpinGrace || 0, 0.32);
              }
            } else if (h.touchTimers[enemy.id] > 0) {
              // Continuous soft momentum shove while swinging entity is still touching the hit ball
              h.touchTimers[enemy.id] = Math.max(0, h.touchTimers[enemy.id] - dt);
              enemy.vx += px * contactShove * dt * Math.min(1.2, invMass);
              enemy.vy += py * contactShove * dt * Math.min(1.2, invMass);
              const sp = Math.hypot(enemy.vx, enemy.vy);
              if (sp > wCap) {
                enemy.vx = (enemy.vx / sp) * wCap;
                enemy.vy = (enemy.vy / sp) * wCap;
              }
              nudgeEnemyInBounds(enemy, px * 1.4, py * 1.4);
            }
          }
        }
      } finally {
        this._actingBallId = null;
        this._actingEntityId = null;
      }
    }
    this.helpers = this.helpers.filter((h) => !h._dead);
  }

  updateHazards(dt) {
    const b = this.bounds;
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.ttl -= dt;
      if (h.ttl <= 0) {
        this.hazards.splice(i, 1);
        continue;
      }

      this._actingBallId = h.sourceBallId || this.selectedBallIds[h.owner] || null;
      this._actingEntityId = h.sourceEntityId || null;
      try {
        if (h.kind === 'track') {
          const trackRate = getBallTuning(h.sourceBallId || this.selectedBallIds[h.owner] || 'conductor').rateMult || 1;
          h.telegraph -= dt * trackRate;
        if (h.telegraph <= 0 && !h.fired) {
          h.fired = true;
          this.addProjectile({
            kind: 'train',
            owner: h.owner,
            x: h.x - h.dirX * 30,
            y: h.y - h.dirY * 30,
            vx: h.dirX * 920,
            vy: h.dirY * 920,
            radius: 28,
            dmg: 14,
            knockback: 380,
            bouncesLeft: 0,
            piercing: true,
            hitIds: {},
            ttl: 1.1,
            color: '#fb923c',
          });
          this.emitEvent('ability', { kind: 'train', owner: h.owner });
        }
        continue;
      }

      if (h.kind === 'bomb') {
        if (h.vx || h.vy) {
          h.x += h.vx * dt;
          h.y += h.vy * dt;
          const damp = Math.pow(0.45, dt);
          h.vx *= damp;
          h.vy *= damp;
          if (h.x - h.radius < b.left) { h.x = b.left + h.radius; h.vx = Math.abs(h.vx); }
          if (h.x + h.radius > b.right) { h.x = b.right - h.radius; h.vx = -Math.abs(h.vx); }
          if (h.y - h.radius < b.top) { h.y = b.top + h.radius; h.vy = Math.abs(h.vy); }
          if (h.y + h.radius > b.bottom) { h.y = b.bottom - h.radius; h.vy = -Math.abs(h.vy); }
        }
        if (h.armDelay > 0) h.armDelay = Math.max(0, h.armDelay - dt);
        if (h.armDelay <= 0) {
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius + 6) {
              h.fuse = 0;
              break;
            }
          }
        }
        h.fuse -= dt;
        if (h.fuse <= 0) {
          for (const enemy of this.getEnemyBalls(h.owner)) {
            const dx = enemy.x - h.x;
            const dy = enemy.y - h.y;
            const dist = Math.hypot(dx, dy);
            if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.blastRadius) {
              this.dealDamage(enemy, h.dmg, h.owner, 'bomb');
              if (h.knockback && dist > 0.01) {
                enemy.vx += (dx / dist) * h.knockback;
                enemy.vy += (dy / dist) * h.knockback;
              }
            }
          }
          this.emitText(h.x, h.y - 16, 'BOOM!', '#fb923c');
          this.addParticleBurst(h.x, h.y, '#fbbf24', 18);
          this.triggerShake(7, 0.16);
          this.emitEvent('ability', { kind: 'explode', owner: h.owner });
          this.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'ice_bomb') {
        h.fuse -= dt;
        if (h.fuse <= 0) {
          const base = this.rng() * Math.PI * 2;
          for (let k = 0; k < 8; k++) {
            const a = base + (k * Math.PI * 2) / 8;
            this.addProjectile({
              kind: 'ice_spike',
              owner: h.owner,
              x: h.x,
              y: h.y,
              vx: Math.cos(a) * 400,
              vy: Math.sin(a) * 400,
              radius: 13,
              dmg: 5,
              slowDuration: 1.25,
              bouncesLeft: 0,
              ttl: 1.5,
              color: '#bae6fd',
            });
          }
          this.addParticleBurst(h.x, h.y, '#e0f2fe', 12);
          this.emitEvent('ability', { kind: 'iceBurst', owner: h.owner });
          this.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'turret') {
        h.x = Math.max(b.left + 18, Math.min(b.right - 18, h.x));
        h.y = Math.max(b.top + 18, Math.min(b.bottom - 18, h.y));
        const turretRate = getBallTuning(h.sourceBallId || this.selectedBallIds[h.owner] || 'cannon').rateMult || 1;
        h.fireTimer -= dt * turretRate;
        if (h.fireTimer <= 0) {
          h.fireTimer = h.fireRate;
          const enemy = this.balls.find((ball) => ball.owner !== h.owner && ball.hp > 0);
          if (enemy) {
            const a = Math.atan2(enemy.y - h.y, enemy.x - h.x);
            if (h.beamTurret) {
              const dx = Math.cos(a);
              const dy = Math.sin(a);
              this.addHazard(
                {
                  kind: 'plasma_blast',
                  variant: 'ray',
                  owner: h.owner,
                  x1: h.x,
                  y1: h.y,
                  x2: h.x + dx * 950,
                  y2: h.y + dy * 950,
                  dx,
                  dy,
                  dmg: 4,
                  hitIds: {},
                  ttl: 0.16,
                },
                6
              );
              this.emitEvent('ability', { kind: 'beamFire', owner: h.owner });
            } else {
              this.addProjectile({
                kind: 'cannonball',
                owner: h.owner,
                x: h.x + Math.cos(a) * 24,
                y: h.y + Math.sin(a) * 24,
                vx: Math.cos(a) * 450,
                vy: Math.sin(a) * 450,
                radius: 14,
                dmg: 5,
                bouncesLeft: 0,
                ttl: 1.9,
                color: '#94a3b8',
              });
            }
          }
        }
        continue;
      }

      if (h.kind === 'shackle_cage') {
        if (h.armTimer > 0) {
          h.armTimer -= dt;
          continue;
        }
        for (const enemy of this.getEnemyBalls(h.owner)) {
          if (enemy.trappedCageId) continue;
          const dist = Math.hypot(enemy.x - h.x, enemy.y - h.y);
          if (dist <= h.radius - 10) {
            enemy.trappedCageId = h.id;
            this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'SHACKLED!', '#fb7185');
            this.emitEvent('ability', { kind: 'shackleSnap', owner: h.owner });
          }
        }
        continue;
      }

      if (h.kind === 'web_line') {
        let broken = false;
        for (const enemy of this.getEnemyBalls(h.owner)) {
          if (enemy.phaseTimer > 0) continue;
          if (this.segmentDistToBall(enemy, h.x1, h.y1, h.x2, h.y2) <= 5) {
            this.dealDamage(enemy, h.dmg, h.owner, 'web');
            if (h.slowDuration) {
              enemy.slowTimer = Math.max(enemy.slowTimer, h.slowDuration);
            }
            if (h.healOwner) {
              const ownerBall =
                (h.sourceEntityId && this.balls.find((ball) => ball.id === h.sourceEntityId && ball.hp > 0)) ||
                this.balls.find((ball) => ball.owner === h.owner && ball.hp > 0);
              if (ownerBall) this.healBall(ownerBall, h.healOwner);
            }
            this.addParticleBurst(enemy.x, enemy.y, h.variant === 'black' ? '#fb7185' : '#e2e8f0', 6);
            broken = true;
            break;
          }
        }
        if (broken) this.hazards.splice(i, 1);
        continue;
      }

      if (h.kind === 'laser_beam') {
        if (h.armTimer > 0) {
          h.armTimer -= dt;
          continue;
        }
        for (const k of Object.keys(h.tickTimers)) {
          h.tickTimers[k] -= dt;
          if (h.tickTimers[k] <= 0) delete h.tickTimers[k];
        }
        for (const enemy of this.getEnemyBalls(h.owner)) {
          if (enemy.phaseTimer > 0 || h.tickTimers[enemy.id]) continue;
          if (this.segmentDistToBall(enemy, h.x1, h.y1, h.x2, h.y2) <= 5) {
            h.tickTimers[enemy.id] = h.tickRate;
            this.dealDamage(enemy, h.dmg, h.owner, 'laser');
          }
        }
        continue;
      }

      if (h.kind === 'plasma_blast') {
        for (const enemy of this.getEnemyBalls(h.owner)) {
          if (enemy.phaseTimer > 0 || h.hitIds[enemy.id]) continue;
          if (this.segmentDistToBall(enemy, h.x1, h.y1, h.x2, h.y2) <= 14) {
            h.hitIds[enemy.id] = true;
            this.dealDamage(enemy, h.dmg, h.owner, 'beam');
          }
        }
        continue;
      }

      if (ZONE_HAZARD_KINDS.has(h.kind)) {
        if (h.followParentId) {
          const parent = this.balls.find((ball) => ball.id === h.followParentId && ball.hp > 0);
          if (!parent) {
            this.hazards.splice(i, 1);
            continue;
          }
          h.x = parent.x;
          h.y = parent.y;
        } else if (h.vx || h.vy) {
          h.x += (h.vx || 0) * dt;
          h.y += (h.vy || 0) * dt;
          if (h.x - h.radius * 0.5 < b.left || h.x + h.radius * 0.5 > b.right) h.vx = -(h.vx || 0);
          if (h.y - h.radius * 0.5 < b.top || h.y + h.radius * 0.5 > b.bottom) h.vy = -(h.vy || 0);
        }
        if (h.growRate) {
          h.radius = Math.min(h.maxRadius || 125, h.radius + h.growRate * dt);
        }
        h.tickTimers = h.tickTimers || {};
        for (const k of Object.keys(h.tickTimers)) {
          h.tickTimers[k] -= dt;
          if (h.tickTimers[k] <= 0) delete h.tickTimers[k];
        }
        if (h._allyHealTimers) {
          for (const k of Object.keys(h._allyHealTimers)) {
            h._allyHealTimers[k] -= dt;
            if (h._allyHealTimers[k] <= 0) delete h._allyHealTimers[k];
          }
        }
        if (h.lightningInterval) {
          h.lightningTimer = (h.lightningTimer ?? h.lightningInterval) - dt;
          if (h.lightningTimer <= 0) {
            h.lightningTimer = h.lightningInterval;
            const range = h.lightningRange || 205;
            let bestTarget = null;
            let bestDist = Infinity;
            for (const enemy of this.getEnemyBalls(h.owner)) {
              if (enemy.phaseTimer > 0) continue;
              const d = Math.hypot(enemy.x - h.x, enemy.y - h.y);
              if (d <= range && d < bestDist) {
                bestDist = d;
                bestTarget = enemy;
              }
            }
            if (bestTarget) {
              this.addHazard(
                {
                  kind: 'lightning_arc',
                  owner: h.owner,
                  x1: h.x,
                  y1: h.y,
                  x2: bestTarget.x,
                  y2: bestTarget.y,
                  width: 18,
                  delay: 0,
                  dmg: h.lightningDmg || 6,
                  stunDuration: 0.16,
                  ttl: 0.24,
                  hitIds: {},
                },
                4
              );
              this.emitText(bestTarget.x, bestTarget.y - bestTarget.radius - 10, 'THUNDER!', '#38bdf8');
              this.addParticleBurst(bestTarget.x, bestTarget.y, '#7dd3fc', 8);
            }
          }
        }
        if (h.healOwnerTick) {
          h._allyHealTimers = h._allyHealTimers || {};
          for (const ally of this.balls) {
            if (ally.owner !== h.owner || ally.hp <= 0 || ally.hp >= ally.maxHp) continue;
            if (h._allyHealTimers[ally.id]) continue;
            if (this.closestPointOnBall(ally, h.x, h.y).dist <= h.radius) {
              h._allyHealTimers[ally.id] = h.healRate || 0.72;
              this.healBall(ally, h.healOwnerTick);
            }
          }
        }
        let consumedTrap = false;
        const fieldRange = h.radius * (h.fieldScale || 1.3);
        for (const enemy of this.getEnemyBalls(h.owner)) {
          if (enemy.phaseTimer > 0) continue;
          const dx = enemy.x - h.x;
          const dy = enemy.y - h.y;
          const dist = Math.hypot(dx, dy);
          const cpDist = this.closestPointOnBall(enemy, h.x, h.y).dist;

          // Continuous physics forces (gravity pull, repulsor push, tornado swirl, anchor leash, ice slide)
          if (dist > 0.01 && cpDist <= fieldRange) {
            const nx = dx / dist;
            const ny = dy / dist;
            if (h.pullForce) {
              enemy.vx -= nx * h.pullForce * dt;
              enemy.vy -= ny * h.pullForce * dt;
            }
            if (h.pushForce) {
              enemy.vx += nx * h.pushForce * dt;
              enemy.vy += ny * h.pushForce * dt;
              if (h.wallSlam) {
                enemy.wallSlamBonusTimer = 0.85;
                enemy.wallSlamOwner = h.owner;
                enemy.wallSlamBallId = h.sourceBallId || null;
              }
            }
            if (h.swirlForce) {
              enemy.vx += (-ny * h.swirlForce - nx * h.swirlForce * 0.35) * dt;
              enemy.vy += (nx * h.swirlForce - ny * h.swirlForce * 0.35) * dt;
            }
            if (h.iceSlide && cpDist <= h.radius * 0.95) {
              enemy.vx += -ny * h.iceSlide * dt;
              enemy.vy += nx * h.iceSlide * dt;
            }
            if (h.leashRadius && dist > h.leashRadius) {
              enemy.vx -= nx * (dist - h.leashRadius) * 8.5 * dt;
              enemy.vy -= ny * (dist - h.leashRadius) * 8.5 * dt;
            }
          }

          if (cpDist <= h.radius * 0.88) {
            if (h.trapRoot) {
              this.dealDamage(enemy, h.dmg, h.owner, 'mimic');
              enemy.stunTimer = Math.max(enemy.stunTimer, h.trapRoot);
              this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'CHOMP!', '#fbbf24');
              this.addParticleBurst(h.x, h.y, '#fbbf24', 10);
              consumedTrap = true;
              break;
            }
            if (h.slipSpin) {
              this.dealDamage(enemy, h.dmg, h.owner, 'banana_slip');
              enemy.hookSpinTimer = Math.max(enemy.hookSpinTimer, h.slipSpin);
              enemy.wallSlamBonusTimer = 1.1;
              enemy.wallSlamOwner = h.owner;
              enemy.wallSlamBallId = h.sourceBallId || null;
              this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'SLIP!', '#facc15');
              this.addParticleBurst(h.x, h.y, '#fef08a', 10);
              consumedTrap = true;
              break;
            }
            if (!h.tickTimers[enemy.id]) {
              h.tickTimers[enemy.id] = h.tickRate;
              let dmg = h.speedDmgScale
                ? Math.max(h.dmg, Math.round(Math.hypot(enemy.vx, enemy.vy) * 0.022))
                : h.dmg;
              if (h.rampDmg) {
                h._rampCounts = h._rampCounts || {};
                const cnt = h._rampCounts[enemy.id] || 0;
                dmg = Math.min(h.maxRampDmg || 9, h.dmg + cnt * h.rampDmg);
                h._rampCounts[enemy.id] = cnt + 1;
              }
              if (dmg > 0) this.dealDamage(enemy, dmg, h.owner, 'zone');
              if (h.slipAngular) {
                const dir = this.rng() > 0.5 ? 1 : -1;
                const spinBoost = getRelicSpinMult(this.getRelicsForOwner(enemy.owner));
                enemy.angularVel = clampAngularVel(enemy, (enemy.angularVel || 0) + dir * Math.min(1.8, h.slipAngular), spinBoost);
              }
              if (h.slowDuration) {
                enemy.slowTimer = Math.max(enemy.slowTimer, h.slowDuration);
              }
              if (h.poisonTicks > 0) {
                this.applyPoison(enemy, 2, h.poisonTicks, h.owner);
              }
              if (h.chillStacks > 0) {
                this.applyChill(enemy, h.chillStacks, h.owner);
              }
            }
          }
        }
        if (h.pullProj || h.pushProj) {
          for (const p of this.projectiles) {
            if (p.owner === h.owner || p.piercing) continue;
            const dx = p.x - h.x;
            const dy = p.y - h.y;
            const d = Math.hypot(dx, dy);
            if (d > 4 && d <= h.radius * 1.45) {
              const nx = dx / d;
              const ny = dy / d;
              const f = h.pullProj ? -h.pullProj : h.pushProj;
              p.vx += nx * f * dt;
              p.vy += ny * f * dt;
            }
          }
        }
        if (consumedTrap) this.hazards.splice(i, 1);
        continue;
      }

      if (h.kind === 'portal_pair') {
        if (h.cornerPortal) {
          const pad = Math.min(42, Math.max(24, (b.right - b.left) * 0.1));
          if (h.cornerIdx === 0) { h.x = b.left + pad; h.y = b.top + pad; }
          else if (h.cornerIdx === 1) { h.x = b.right - pad; h.y = b.bottom - pad; }
          else if (h.cornerIdx === 2) { h.x = b.right - pad; h.y = b.top + pad; }
          else if (h.cornerIdx === 3) { h.x = b.left + pad; h.y = b.bottom - pad; }
        }
        const twin = h.cornerPortal
          ? this.hazards.find((o) => o.kind === 'portal_pair' && o.cornerPortal && o.pairId === h.pairId && o.id !== h.id)
          : this.hazards.find(
              (o) =>
                o.kind === 'portal_pair' &&
                o.owner === h.owner &&
                o.id !== h.id &&
                (o.sourceEntityId == null || h.sourceEntityId == null || o.sourceEntityId === h.sourceEntityId)
            );
        if (twin) {
          for (const ball of this.balls) {
            if (ball.hp <= 0 || ball.teleportCd > 0 || ball.phaseTimer > 0) continue;
            const hitPortal =
              !ball.shape || ball.shape === 'circle'
                ? Math.hypot(ball.x - h.x, ball.y - h.y) <= h.radius + ball.radius * 0.45
                : this.closestPointOnBall(ball, h.x, h.y).dist <= h.radius * 0.65;
            if (hitPortal) {
              const ext = this.getBallExtent(ball);
              const minX = b.left - ext.minX;
              const maxX = b.right - ext.maxX;
              const minY = b.top - ext.minY;
              const maxY = b.bottom - ext.maxY;
              ball.x = minX <= maxX ? Math.max(minX, Math.min(maxX, twin.x)) : (b.left + b.right) * 0.5;
              ball.y = minY <= maxY ? Math.max(minY, Math.min(maxY, twin.y)) : (b.top + b.bottom) * 0.5;
              ball.teleportCd = h.cornerPortal ? 1.2 : 0.9;
              if (h.speedBoost && h.speedBoost > 1) {
                this.scaleBallSpeed(ball, h.speedBoost);
              }
              if (ball.owner !== h.owner && h.dmg > 0) {
                this.dealDamage(ball, h.dmg, h.owner, 'portal');
              }
              this.addParticleBurst(twin.x, twin.y, twin.portalColor || '#38bdf8', 8);
              this.emitText(twin.x, twin.y - 20, 'WARP!', twin.portalColor || '#38bdf8');
            }
          }
          for (const p of this.projectiles) {
            if (p.teleportCd > 0) continue;
            if (Math.hypot(p.x - h.x, p.y - h.y) <= h.radius + p.radius) {
              p.x = twin.x;
              p.y = twin.y;
              p.teleportCd = 0.65;
            }
          }
        }
        continue;
      }

      if (h.kind === 'center_monolith') {
        h.x = (b.left + b.right) * 0.5;
        h.y = (b.top + b.bottom) * 0.5;
        if (h.flashTimer > 0) h.flashTimer = Math.max(0, h.flashTimer - dt);
        const minDim = Math.min(b.right - b.left, b.bottom - b.top);
        const targetR = Math.max(0, Math.min(h.baseRadius || 78, minDim * 0.5 - 125));
        if (targetR < 16) {
          this.addParticleBurst(h.x, h.y, '#94a3b8', 18);
          this.emitText(h.x, h.y - 16, 'MONOLITH SHATTERED!', '#cbd5e1');
          this.hazards.splice(i, 1);
          continue;
        }
        h.radius = targetR;
        for (const ball of this.balls) {
          if (ball.hp <= 0 || ball.phaseTimer > 0) continue;
          if (!ball.shape || ball.shape === 'circle') {
            const dx = ball.x - h.x;
            const dy = ball.y - h.y;
            const dist = Math.hypot(dx, dy);
            const minD = h.radius + ball.radius;
            if (dist < minD) {
              const nx = dist > 1e-4 ? dx / dist : 1;
              const ny = dist > 1e-4 ? dy / dist : 0;
              ball.x = h.x + nx * minD;
              ball.y = h.y + ny * minD;
              const vn = ball.vx * nx + ball.vy * ny;
              if (vn < 0) {
                ball.vx -= 2 * vn * nx;
                ball.vy -= 2 * vn * ny;
              }
              const postVn = ball.vx * nx + ball.vy * ny;
              if (postVn < 70) {
                ball.vx += (70 - postVn) * nx;
                ball.vy += (70 - postVn) * ny;
              }
              h.flashTimer = 0.14;
              this.addParticleBurst(h.x + nx * h.radius, h.y + ny * h.radius, '#cbd5e1', 5);
            }
          } else {
            const cp = this.closestPointOnBall(ball, h.x, h.y);
            if (cp.dist < h.radius) {
              const pen = h.radius - cp.dist;
              let bx = cp.dist > 1e-5 ? cp.x - h.x : ball.x - h.x;
              let by = cp.dist > 1e-5 ? cp.y - h.y : ball.y - h.y;
              let bd = Math.hypot(bx, by);
              if (bd <= 1e-5) { bx = 1; by = 0; bd = 1; }
              const nx = bx / bd;
              const ny = by / bd;
              ball.x += nx * (pen + 0.5);
              ball.y += ny * (pen + 0.5);
              this._applyWallImpulse(ball, h.x + nx * h.radius, h.y + ny * h.radius, nx, ny);
              this._guardBallFinite(ball);
              h.flashTimer = 0.14;
              this.addParticleBurst(h.x + nx * h.radius, h.y + ny * h.radius, '#cbd5e1', 5);
            }
          }
        }
        continue;
      }

      if (h.kind === 'pinball_bumper') {
        if (h.hitCooldown > 0) h.hitCooldown = Math.max(0, h.hitCooldown - dt);
        for (const ball of this.balls) {
          if (ball.hp <= 0 || ball.phaseTimer > 0) continue;
          if (!ball.shape || ball.shape === 'circle') {
            const dx = ball.x - h.x;
            const dy = ball.y - h.y;
            const dist = Math.hypot(dx, dy);
            const minD = h.radius + ball.radius;
            if (dist < minD && dist > 0.001) {
              const nx = dx / dist;
              const ny = dy / dist;
              const minX = b.left + ball.radius;
              const maxX = b.right - ball.radius;
              const minY = b.top + ball.radius;
              const maxY = b.bottom - ball.radius;
              ball.x = minX <= maxX ? Math.max(minX, Math.min(maxX, h.x + nx * minD)) : (b.left + b.right) * 0.5;
              ball.y = minY <= maxY ? Math.max(minY, Math.min(maxY, h.y + ny * minD)) : (b.top + b.bottom) * 0.5;
              const sp = Math.min(MAX_BALL_SPEED, Math.max(360, Math.hypot(ball.vx, ball.vy) * 1.24));
              ball.vx = nx * sp;
              ball.vy = ny * sp;
              if (h.hitCooldown <= 0) {
                h.hitCooldown = 0.22;
                this.addParticleBurst(h.x, h.y, '#f472b6', 6);
                if (ball.owner !== h.owner) {
                  this.dealDamage(ball, h.dmg, h.owner, 'bumper');
                }
              }
            }
          } else {
            const cp = this.closestPointOnBall(ball, h.x, h.y);
            if (cp.dist < h.radius) {
              const pen = h.radius - cp.dist;
              let bx = cp.dist > 1e-6 ? cp.x - h.x : ball.x - h.x;
              let by = cp.dist > 1e-6 ? cp.y - h.y : ball.y - h.y;
              let bd = Math.hypot(bx, by);
              if (bd <= 1e-6) { bx = 1; by = 0; bd = 1; }
              const nx = bx / bd;
              const ny = by / bd;
              ball.x += nx * pen;
              ball.y += ny * pen;
              const ext = this.getBallExtent(ball);
              const minX = b.left - ext.minX;
              const maxX = b.right - ext.maxX;
              const minY = b.top - ext.minY;
              const maxY = b.bottom - ext.maxY;
              ball.x = minX <= maxX ? Math.max(minX, Math.min(maxX, ball.x)) : (b.left + b.right) * 0.5;
              ball.y = minY <= maxY ? Math.max(minY, Math.min(maxY, ball.y)) : (b.top + b.bottom) * 0.5;
              const sp = Math.min(MAX_BALL_SPEED, Math.max(360, Math.hypot(ball.vx, ball.vy) * 1.24));
              ball.vx = nx * sp;
              ball.vy = ny * sp;
              if (h.hitCooldown <= 0) {
                h.hitCooldown = 0.22;
                this.addParticleBurst(h.x, h.y, '#f472b6', 6);
                if (ball.owner !== h.owner) {
                  this.dealDamage(ball, h.dmg, h.owner, 'bumper');
                }
              }
            }
          }
        }
        continue;
      }

      if (RING_HAZARD_KINDS.has(h.kind)) {
        if (h.delay > 0) {
          h.delay -= dt;
          if (h.delay <= 0) {
            h.hitIds = h.hitIds || {};
            if (h.variant === 'meteor') {
              for (const enemy of this.getEnemyBalls(h.owner)) {
                if (enemy.phaseTimer > 0) continue;
                const dx = enemy.x - h.x;
                const dy = enemy.y - h.y;
                const dist = Math.hypot(dx, dy);
                if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.blastRadius) {
                  this.dealDamage(enemy, h.dmg, h.owner, 'meteor');
                  if (dist > 0.01) {
                    enemy.vx += (dx / dist) * 320;
                    enemy.vy += (dy / dist) * 320;
                  }
                }
              }
              this.emitText(h.x, h.y - 18, 'IMPACT!', '#fb923c');
              this.addParticleBurst(h.x, h.y, '#f97316', 16);
              this.triggerShake(8, 0.18);
              this.hazards.splice(i, 1);
            } else if (h.variant === 'quake') {
              for (const enemy of this.getEnemyBalls(h.owner)) {
                if (enemy.phaseTimer > 0) continue;
                if (this.segmentDistToBall(enemy, h.x1, h.y1, h.x2, h.y2) <= (h.radius || 28)) {
                  this.dealDamage(enemy, h.dmg, h.owner, 'quake');
                  enemy.vy += (enemy.y < h.y1 ? -1 : 1) * 240;
                  enemy.stunTimer = Math.max(enemy.stunTimer, 0.25);
                }
              }
              this.emitText((h.x1 + h.x2) * 0.5, (h.y1 + h.y2) * 0.5 - 12, 'QUAKE!', '#d97706');
              this.triggerShake(7, 0.16);
              this.hazards.splice(i, 1);
            }
          }
          continue;
        }

        h.hitIds = h.hitIds || {};
        if (h.sweepVx != null || h.sweepVy != null) {
          h.x += (h.sweepVx || 0) * dt;
          h.y += (h.sweepVy || 0) * dt;
          const halfW = (h.w || 44) * 0.5;
          const halfH = (h.h || 240) * 0.5;
          // Tsunami washes away enemy floor traps along its path
          if (h.washHazards) {
            for (let k = this.hazards.length - 1; k >= 0; k--) {
              const oh = this.hazards[k];
              if (oh === h || oh.owner === h.owner) continue;
              if (ZONE_HAZARD_KINDS.has(oh.kind) || oh.kind === 'poison_spike' || oh.kind === 'pickup_drop' || oh.kind === 'croissant_caltrop') {
                if (Math.abs(oh.x - h.x) <= halfW + (oh.radius || 20) && Math.abs(oh.y - h.y) <= halfH + (oh.radius || 20)) {
                  this.hazards.splice(k, 1);
                  if (k < i) i--;
                }
              }
            }
          }
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0) continue;
            const ext = this.getBallExtent(enemy);
            if (Math.abs(enemy.x - h.x) <= halfW + ext.halfX && Math.abs(enemy.y - h.y) <= halfH + ext.halfY) {
              enemy.vx += (h.sweepVx || 0) * 1.4 * dt;
              enemy.vy += (h.sweepVy || 0) * 1.4 * dt;
              if (!h.hitIds[enemy.id]) {
                h.hitIds[enemy.id] = true;
                this.dealDamage(enemy, h.dmg, h.owner, 'wave');
              }
            }
          }
        } else {
          h.currentRadius = (h.currentRadius || 20) + (h.expandSpeed || 240) * dt;
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0 || h.hitIds[enemy.id]) continue;
            const dx = enemy.x - h.x;
            const dy = enemy.y - h.y;
            const dist = Math.hypot(dx, dy);
            const cp = this.closestPointOnBall(enemy, h.x, h.y);
            const ext = this.getBallExtent(enemy);
            if (cp.dist <= h.currentRadius + 16 && dist + ext.maxRadius >= h.currentRadius - 16) {
              h.hitIds[enemy.id] = true;
              this.dealDamage(enemy, h.dmg, h.owner, 'wave');
              if (h.stunDuration) {
                enemy.stunTimer = Math.max(enemy.stunTimer, h.stunDuration);
              }
              if (h.scramble) {
                const ra = (this.rng() - 0.5) * 2 * h.scramble;
                const sp = Math.hypot(enemy.vx, enemy.vy);
                const cur = Math.atan2(enemy.vy, enemy.vx) + ra;
                enemy.vx = Math.cos(cur) * sp;
                enemy.vy = Math.sin(cur) * sp;
              }
              if (h.knockback && dist > 0.01) {
                enemy.vx += (dx / dist) * h.knockback;
                enemy.vy += (dy / dist) * h.knockback;
              }
            }
          }
        }
        continue;
      }

      if (SEGMENT_HAZARD_KINDS.has(h.kind)) {
        if (h.delay > 0) {
          h.delay -= dt;
          continue;
        }
        if (h.rotateSpeed) {
          h.angle = (h.angle || 0) + h.rotateSpeed * dt;
          const len = h.length || 420;
          h.x2 = h.x1 + Math.cos(h.angle) * len;
          h.y2 = h.y1 + Math.sin(h.angle) * len;
        }
        const segW = h.width || 16;
        if (h.tickRate > 0) {
          h.tickTimers = h.tickTimers || {};
          for (const k of Object.keys(h.tickTimers)) {
            h.tickTimers[k] -= dt;
            if (h.tickTimers[k] <= 0) delete h.tickTimers[k];
          }
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0 || h.tickTimers[enemy.id]) continue;
            if (this.segmentDistToBall(enemy, h.x1, h.y1, h.x2, h.y2) <= segW) {
              h.tickTimers[enemy.id] = h.tickRate;
              this.dealDamage(enemy, h.dmg, h.owner, h.kind);
              this.addParticleBurst(enemy.x, enemy.y, '#fde047', 4);
            }
          }
        } else {
          h.hitIds = h.hitIds || {};
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0 || h.hitIds[enemy.id]) continue;
            if (this.segmentDistToBall(enemy, h.x1, h.y1, h.x2, h.y2) <= segW) {
              h.hitIds[enemy.id] = true;
              this.dealDamage(enemy, h.dmg, h.owner, h.kind);
              if (h.stunDuration) {
                enemy.stunTimer = Math.max(enemy.stunTimer, h.stunDuration);
              }
              if (h.slowDuration) {
                enemy.slowTimer = Math.max(enemy.slowTimer, h.slowDuration);
              }
              if (h.knockback) {
                const dx = h.x2 - h.x1;
                const dy = h.y2 - h.y1;
                const dl = Math.hypot(dx, dy) || 1;
                enemy.vx += (dx / dl) * h.knockback;
                enemy.vy += (dy / dl) * h.knockback;
              }
              this.addParticleBurst(enemy.x, enemy.y, '#f8fafc', 7);
            }
          }
        }
        continue;
      }

      if (h.kind === 'zeus_pillar') {
        h.delay -= dt;
        if (h.delay <= 0 && !h.struck) {
          h.struck = true;
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0) continue;
            if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
              this.dealDamage(enemy, h.dmg, h.owner, 'zeus_pillar');
              if (h.stunDuration) enemy.stunTimer = Math.max(enemy.stunTimer, h.stunDuration);
              if (h.knockback) {
                const dx = enemy.x - h.x;
                const dy = enemy.y - h.y;
                const d = Math.hypot(dx, dy) || 1;
                enemy.vx += (dx / d) * h.knockback;
                enemy.vy += (dy / d) * h.knockback;
              }
            }
          }
          this.addParticleBurst(h.x, h.y, '#fde047', 16);
          this.triggerShake(8, 0.16);
          this.emitText(h.x, h.y - 20, 'ZEUS!', '#fde047');
          h.ttl = Math.min(h.ttl, 0.25);
        }
        continue;
      }

      if (h.kind === 'croissant_caltrop') {
        const minX = b.left + 16;
        const maxX = b.right - 16;
        const minY = b.top + 16;
        const maxY = b.bottom - 16;
        h.x = minX <= maxX ? Math.max(minX, Math.min(maxX, h.x)) : (b.left + b.right) * 0.5;
        h.y = minY <= maxY ? Math.max(minY, Math.min(maxY, h.y)) : (b.top + b.bottom) * 0.5;
        let sprung = false;
        for (const enemy of this.getEnemyBalls(h.owner)) {
          if (enemy.phaseTimer > 0) continue;
          if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
            this.dealDamage(enemy, h.dmg, h.owner, 'caltrop');
            if (h.slowDuration) enemy.slowTimer = Math.max(enemy.slowTimer, h.slowDuration);
            if (h.knockback) {
              const dx = enemy.x - h.x;
              const dy = enemy.y - h.y;
              const d = Math.hypot(dx, dy) || 1;
              enemy.vx += (dx / d) * h.knockback;
              enemy.vy += (dy / d) * h.knockback;
            }
            this.addParticleBurst(h.x, h.y, '#fbbf24', 8);
            sprung = true;
            break;
          }
        }
        if (sprung) this.hazards.splice(i, 1);
        continue;
      }

      if (h.kind === 'dice') {
        if (h.hitCooldown > 0) h.hitCooldown = Math.max(0, h.hitCooldown - dt);
        if (h.hitCooldown <= 0) {
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0) continue;
            if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
              h.hitCooldown = 0.55;
              const dmg = h.roll * (h.dmgPerPip || 1);
              this.dealDamage(enemy, dmg, h.owner, 'dice');
              this.emitText(h.x, h.y - 18, `ROLLED ${h.roll}!`, '#c084fc');
              h.roll = 1 + Math.floor(this.rng() * 6);
              break;
            }
          }
        }
        continue;
      }

      if (h.kind === 'cactus') {
        if (h.hitCooldown > 0) h.hitCooldown = Math.max(0, h.hitCooldown - dt);
        if (h.hitCooldown <= 0) {
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0) continue;
            const dx = enemy.x - h.x;
            const dy = enemy.y - h.y;
            const dist = Math.hypot(dx, dy);
            if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
              h.hitCooldown = 0.52;
              this.dealDamage(enemy, h.dmg, h.owner, 'cactus');
              if (h.knockback && dist > 0.01) {
                enemy.vx += (dx / dist) * h.knockback;
                enemy.vy += (dy / dist) * h.knockback;
              }
              break;
            }
          }
        }
        continue;
      }

      if (h.kind === 'pickup_drop' || h.kind === 'fiesta_candy') {
        if (h.vx || h.vy) {
          h.x += h.vx * dt;
          h.y += h.vy * dt;
          const damp = Math.pow(0.55, dt);
          h.vx *= damp;
          h.vy *= damp;
          if (h.x - h.radius < b.left) { h.x = b.left + h.radius; h.vx = Math.abs(h.vx); }
          if (h.x + h.radius > b.right) { h.x = b.right - h.radius; h.vx = -Math.abs(h.vx); }
          if (h.y - h.radius < b.top) { h.y = b.top + h.radius; h.vy = Math.abs(h.vy); }
          if (h.y + h.radius > b.bottom) { h.y = b.bottom - h.radius; h.vy = -Math.abs(h.vy); }
        }
        if (h.allyGrace > 0) h.allyGrace = Math.max(0, h.allyGrace - dt);
        let taken = false;
        for (const enemy of this.getEnemyBalls(h.owner)) {
          if (enemy.phaseTimer > 0) continue;
          if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
            this.dealDamage(enemy, h.enemyDmg, h.owner, 'drop');
            if (h.enemyBurnTicks > 0) {
              this.applyPoison(enemy, 2, h.enemyBurnTicks, h.owner);
            }
            this.addParticleBurst(h.x, h.y, '#fda4af', 6);
            taken = true;
            break;
          }
        }
        if (!taken && !(h.allyGrace > 0)) {
          for (const ally of this.balls) {
            if (ally.owner !== h.owner || ally.hp <= 0) continue;
            if (h.kind === 'pickup_drop' && ally.hp >= ally.maxHp) continue;
            if (h.kind === 'fiesta_candy' && ally.hp >= ally.maxHp && !h.speedBoost) continue;
            if (this.closestPointOnBall(ally, h.x, h.y).dist <= h.radius) {
              this.healBall(ally, h.heal);
              if (h.speedBoost) this.scaleBallSpeed(ally, h.speedBoost);
              this.addParticleBurst(h.x, h.y, '#86efac', 6);
              taken = true;
              break;
            }
          }
        }
        if (taken) this.hazards.splice(i, 1);
        continue;
      }

      if (h.kind === 'poison_spike') {
        h.x = Math.max(b.left + 18, Math.min(b.right - 18, h.x));
        h.y = Math.max(b.top + 18, Math.min(b.bottom - 18, h.y));
        if (h.hitCooldown > 0) h.hitCooldown = Math.max(0, h.hitCooldown - dt);
        if (h.hitCooldown <= 0) {
          for (const enemy of this.getEnemyBalls(h.owner)) {
            if (enemy.phaseTimer > 0) continue;
            if (this.closestPointOnBall(enemy, h.x, h.y).dist <= h.radius) {
              h.hitCooldown = 0.65;
              this.dealDamage(enemy, h.dmg, h.owner, 'spike');
              if (h.poisonTicks > 0) {
                this.applyPoison(enemy, 2, h.poisonTicks, h.owner);
              }
              if (h.slowDuration) {
                enemy.slowTimer = Math.max(enemy.slowTimer, h.slowDuration);
              }
              break;
            }
          }
        }
      }
      } finally {
        this._actingBallId = null;
        this._actingEntityId = null;
      }
    }
  }

  updateProjectiles(dt) {
    const b = this.bounds;
    const spawnHotTea = (p) => {
      const r = p.teaRadius || 70;
      const minX = b.left + 32;
      const maxX = b.right - 32;
      const minY = b.top + 32;
      const maxY = b.bottom - 32;
      const tx = minX <= maxX ? Math.max(minX, Math.min(maxX, p.x)) : (b.left + b.right) * 0.5;
      const ty = minY <= maxY ? Math.max(minY, Math.min(maxY, p.y)) : (b.top + b.bottom) * 0.5;
      this.addHazard(
        {
          kind: 'hot_tea',
          owner: p.owner,
          x: tx,
          y: ty,
          radius: r,
          dmg: p.teaDmg || 3.2,
          slowDuration: 0.5,
          healOwnerTick: p.teaHeal || 2,
          healRate: 0.72,
          tickRate: 0.45,
          ttl: 4.5,
          tickTimers: {},
        },
        3
      );
      this.addParticleBurst(tx, ty, '#d97706', 10);
    };
    const reelPlungerParent = (p, tx, ty) => {
      const parent = this.balls.find((ball) => ball.id === p.parentId && ball.hp > 0);
      if (!parent) return;
      const dx = tx - parent.x;
      const dy = ty - parent.y;
      const dist = Math.hypot(dx, dy) || 1;
      const pullSp = 580;
      parent.vx = (dx / dist) * pullSp;
      parent.vy = (dy / dist) * pullSp;
      parent.dashTimer = Math.max(parent.dashTimer, 0.22);
      this.emitText(parent.x, parent.y - parent.radius - 10, 'PLUNGER!', '#dc143c');
      this.addParticleBurst(tx, ty, '#dc143c', 8);
    };

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.ttl -= dt;
      if (p.ttl <= 0) {
        if (p.kind === 'teacup_mortar') {
          this._actingBallId = p.sourceBallId || this.selectedBallIds[p.owner] || null;
          this._actingEntityId = p.sourceEntityId || null;
          try {
            spawnHotTea(p);
          } finally {
            this._actingBallId = null;
            this._actingEntityId = null;
          }
        }
        this.projectiles.splice(i, 1);
        continue;
      }
      if (p.teleportCd > 0) p.teleportCd = Math.max(0, p.teleportCd - dt);
      if (p.hitTimers) {
        for (const k of Object.keys(p.hitTimers)) {
          p.hitTimers[k] -= dt;
          if (p.hitTimers[k] <= 0) delete p.hitTimers[k];
        }
      }

      this._actingBallId = p.sourceBallId || this.selectedBallIds[p.owner] || null;
      this._actingEntityId = p.sourceEntityId || null;
      try {
        if (p.kind === 'boomerang' || p.kind === 'pizza_slice_wheel') {
          p.returnTimer = (p.returnTimer ?? 0.55) - dt;
          const parent = this.balls.find((ball) => ball.id === p.parentId && ball.hp > 0);
          if (p.returnTimer <= 0 && parent) {
            if (!p._reversed) {
              p._reversed = true;
              p.hitIds = {};
            }
            const dx = parent.x - p.x;
            const dy = parent.y - p.y;
            if (this.closestPointOnBall(parent, p.x, p.y).dist <= p.radius + 6) {
              this.projectiles.splice(i, 1);
              continue;
            }
            const desired = Math.atan2(dy, dx);
            const sp = Math.max(360, Math.hypot(p.vx, p.vy));
            p.vx = Math.cos(desired) * sp;
            p.vy = Math.sin(desired) * sp;
          }
        } else if (p.turnRate) {
          const enemy = this.balls.find((ball) => ball.owner !== p.owner && ball.hp > 0);
          if (enemy) {
            const desired = Math.atan2(enemy.y - p.y, enemy.x - p.x);
            let cur = Math.atan2(p.vy, p.vx);
            let diff = desired - cur;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            cur += Math.max(-p.turnRate * dt, Math.min(p.turnRate * dt, diff));
            const sp = p.speed || Math.hypot(p.vx, p.vy);
            p.vx = Math.cos(cur) * sp;
            p.vy = Math.sin(cur) * sp;
          }
        }

        if (p.zapRadius) {
          p.zapCd = (p.zapCd || 0.42) - dt;
          if (p.zapCd <= 0) {
            p.zapCd = 0.42;
            for (const enemy of this.getEnemyBalls(p.owner)) {
              if (enemy.phaseTimer > 0) continue;
              if (this.closestPointOnBall(enemy, p.x, p.y).dist <= p.zapRadius) {
                this.dealDamage(enemy, p.zapDmg || 3, p.owner, 'plasma_zap');
                this.addParticleBurst(enemy.x, enemy.y, '#93c5fd', 4);
                break;
              }
            }
          }
        }

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.swayAmp) {
          p.swayPhase = (p.swayPhase || 0) + dt * (p.swayFreq || 6.5);
          const sp = Math.hypot(p.vx, p.vy) || 1;
          const sway = Math.cos(p.swayPhase) * p.swayAmp;
          p.x += (-p.vy / sp) * sway * dt;
          p.y += (p.vx / sp) * sway * dt;
        }
        if (p.kind === 'pizza_slice_wheel' || p.kind === 'chakra_wheel') {
          p.angle = ((p.angle || 0) + (p.kind === 'chakra_wheel' ? 14 : 12) * dt) % (Math.PI * 2);
        } else if (p.kind === 'horse_bow_arrow' || p.kind === 'prism_laser') {
          p.angle = Math.atan2(p.vy, p.vx);
        }

        // Wall interaction (harpoon/boomerang/crystal prism bounces)
        if (!p.piercing || p.bouncesLeft > 0) {
          let hitWall = false;
          let wallX = false;
          let wallY = false;
          if (p.x - p.radius < b.left || p.x + p.radius > b.right) {
            if (p.bouncesLeft > 0) {
              p.bouncesLeft -= 1;
              p.vx = -p.vx;
              p.x = Math.max(b.left + p.radius, Math.min(b.right - p.radius, p.x));
              wallX = true;
            } else {
              hitWall = true;
            }
          }
          if (p.y - p.radius < b.top || p.y + p.radius > b.bottom) {
            if (p.bouncesLeft > 0) {
              p.bouncesLeft -= 1;
              p.vy = -p.vy;
              p.y = Math.max(b.top + p.radius, Math.min(b.bottom - p.radius, p.y));
              wallY = true;
            } else {
              hitWall = true;
            }
          }
          if ((wallX || wallY) && p.dmgPerBounce) {
            p.dmg += p.dmgPerBounce;
            const curSp = Math.hypot(p.vx, p.vy);
            if (curSp > 1 && curSp < 780) {
              const boost = Math.min(780, curSp * 1.05) / curSp;
              p.vx *= boost;
              p.vy *= boost;
            }
            this.addParticleBurst(p.x, p.y, '#7dd3fc', 4);
          }
          if ((wallX || wallY) && p._bounceDmgRatio) {
            p._bounceCount = Math.min(3, (p._bounceCount || 0) + 1);
            const baseDmg = p._baseDmg ?? p.dmg;
            p.dmg = Math.round(baseDmg * (1 + Math.min(0.54, p._bounceCount * p._bounceDmgRatio)) * 10) / 10;
            this.addParticleBurst(p.x, p.y, '#38bdf8', 3);
          }
          if ((wallX || wallY) && p.splitOnWall) {
            p.splitOnWall = false;
            const base = Math.atan2(p.vy, p.vx);
            const sp = Math.hypot(p.vx, p.vy) * 0.9;
            for (const off of [-0.36, 0.36]) {
              this.addProjectile({
                kind: 'shard',
                owner: p.owner,
                x: p.x,
                y: p.y,
                vx: Math.cos(base + off) * sp,
                vy: Math.sin(base + off) * sp,
                radius: 9,
                dmg: Math.max(2, Math.round(p.dmg * 0.7)),
                bouncesLeft: 1,
                hitIds: {},
                ttl: 1.4,
                color: off < 0 ? '#f472b6' : '#38bdf8',
              });
            }
          }
          if (hitWall && !p.piercing) {
            if (p.kind === 'plunger_shot') {
              reelPlungerParent(p, p.x, p.y);
            } else if (p.kind === 'teacup_mortar') {
              spawnHotTea(p);
            }
            this.projectiles.splice(i, 1);
            continue;
          }
        }

        // Central Monolith obstacle interaction for non-piercing projectiles
        if (!p.piercing) {
          const monolith = this.hazards.find((h) => h.kind === 'center_monolith');
          if (monolith) {
            const mdx = p.x - monolith.x;
            const mdy = p.y - monolith.y;
            const md = Math.hypot(mdx, mdy);
            const mMin = monolith.radius + (p.radius || 6);
            if (md < mMin) {
              const nx = md > 1e-4 ? mdx / md : 1;
              const ny = md > 1e-4 ? mdy / md : 0;
              monolith.flashTimer = 0.12;
              if (p.bouncesLeft > 0) {
                p.bouncesLeft -= 1;
                p.x = monolith.x + nx * (mMin + 1);
                p.y = monolith.y + ny * (mMin + 1);
                const vn = p.vx * nx + p.vy * ny;
                if (vn < 0) {
                  p.vx -= 2 * vn * nx;
                  p.vy -= 2 * vn * ny;
                }
                if (p._bounceDmgRatio) {
                  p._bounceCount = Math.min(3, (p._bounceCount || 0) + 1);
                  const baseDmg = p._baseDmg ?? p.dmg;
                  p.dmg = Math.round(baseDmg * (1 + Math.min(0.54, p._bounceCount * p._bounceDmgRatio)) * 10) / 10;
                }
                this.addParticleBurst(p.x, p.y, '#cbd5e1', 4);
              } else {
                this.addParticleBurst(p.x, p.y, '#cbd5e1', 5);
                this.projectiles.splice(i, 1);
                continue;
              }
            }
          }
        }

        // Harpoon continuous drag along bouncing projectile flight
        if (p.kind === 'harpoon' && p.dragTargetId) {
          const dragged = this.balls.find((ball) => ball.id === p.dragTargetId && ball.hp > 0);
          if (!dragged) {
            p.dragTargetId = null;
          } else {
            const ext = this.getBallExtent(dragged);
            const minX = b.left - ext.minX;
            const maxX = b.right - ext.maxX;
            const minY = b.top - ext.minY;
            const maxY = b.bottom - ext.maxY;
            dragged.x = minX <= maxX ? Math.max(minX, Math.min(maxX, p.x)) : (b.left + b.right) * 0.5;
            dragged.y = minY <= maxY ? Math.max(minY, Math.min(maxY, p.y)) : (b.top + b.bottom) * 0.5;
            dragged.vx = p.vx * 0.7;
            dragged.vy = p.vy * 0.7;
            p.dragTick -= dt;
            if (p.dragTick <= 0) {
              p.dragTick = 0.25;
              this.dealDamage(dragged, p.dmg, p.owner, 'harpoon');
            }
          }
          continue;
        }

        // Enemy collision
        let consumed = false;
        for (const enemy of this.getEnemyBalls(p.owner)) {
          if (
            enemy.phaseTimer > 0 ||
            (p.hitIds && p.hitIds[enemy.id]) ||
            (p.hitTimers && p.hitTimers[enemy.id] > 0)
          ) {
            continue;
          }
          if (this.closestPointOnBall(enemy, p.x, p.y).dist <= p.radius) {
            // Check Reflector Rim (mirror_shield) 360-degree projectile reflection
            if (enemy.relicReflectTimer > 0 && !p.piercing) {
              const incomingAngle = Math.atan2(p.y - enemy.y, p.x - enemy.x);
              const sp = Math.hypot(p.vx, p.vy) || 360;
              p.vx = Math.cos(incomingAngle) * sp;
              p.vy = Math.sin(incomingAngle) * sp;
              p.owner = enemy.owner;
              p.sourceBallId = enemy.ballId;
              p.sourceEntityId = enemy.id;
              this._actingBallId = enemy.ballId;
              this._actingEntityId = enemy.id;
              p.hitIds = {};
              p.ttl = Math.max(p.ttl, 1.2);
              this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'MIRROR!', '#e2e8f0');
              this.addParticleBurst(p.x, p.y, '#e2e8f0', 6);
              break;
            }
            // Check directional Shield Arc reflection
            if (enemy.shieldHalfWidth > 0 && enemy.reflectProj && !p.piercing) {
              const incomingAngle = Math.atan2(p.y - enemy.y, p.x - enemy.x);
              let aDiff = incomingAngle - enemy.shieldAngle;
              while (aDiff > Math.PI) aDiff -= Math.PI * 2;
              while (aDiff < -Math.PI) aDiff += Math.PI * 2;
              if (Math.abs(aDiff) <= enemy.shieldHalfWidth) {
                const sp = Math.hypot(p.vx, p.vy) || 360;
                p.vx = Math.cos(incomingAngle) * sp;
                p.vy = Math.sin(incomingAngle) * sp;
                p.owner = enemy.owner;
                p.sourceBallId = enemy.ballId;
                p.sourceEntityId = enemy.id;
                this._actingBallId = enemy.ballId;
                this._actingEntityId = enemy.id;
                p.hitIds = {};
                p.ttl = Math.max(p.ttl, 1.2);
                this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'REFLECT!', '#60a5fa');
                this.addParticleBurst(p.x, p.y, '#93c5fd', 5);
                break;
              }
            }

            if (p.pierceCd > 0) {
              p.hitTimers = p.hitTimers || {};
              p.hitTimers[enemy.id] = p.pierceCd;
            } else if (p.hitIds) {
              p.hitIds[enemy.id] = true;
            }
            this.dealDamage(enemy, p.dmg, p.owner, p.kind);

            if (p.poisonTicks) {
              this.applyPoison(enemy, 2, p.poisonTicks, p.owner);
            }
            if (p.chillStacks) {
              this.applyChill(enemy, p.chillStacks, p.owner);
            }
            if (p.slowDuration) {
              enemy.slowTimer = Math.max(enemy.slowTimer, p.slowDuration);
            }
            if (p.glitchScramble) {
              const ra = (this.rng() - 0.5) * 2.2;
              const sp = Math.hypot(enemy.vx, enemy.vy);
              const cur = Math.atan2(enemy.vy, enemy.vx) + ra;
              enemy.vx = Math.cos(cur) * sp;
              enemy.vy = Math.sin(cur) * sp;
              this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'GLITCH!', '#22d3ee');
            }
            if (p.knockback) {
              const pSp = Math.hypot(p.vx, p.vy) || 1;
              enemy.vx += (p.vx / pSp) * p.knockback;
              enemy.vy += (p.vy / pSp) * p.knockback;
            }
            if (p.kind === 'harpoon' && !p.dragTargetId) {
              p.dragTargetId = enemy.id;
              p.dragTick = 0.25;
              p.ttl = Math.min(p.ttl, 0.75);
              this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'HOOKED!', '#38bdf8');
            } else if (p.kind === 'hook') {
              enemy.hookSpinTimer = Math.max(enemy.hookSpinTimer, p.spinDuration || 0.95);
              this.emitText(enemy.x, enemy.y - enemy.radius - 10, 'SPIN OUT!', '#94a3b8');
              this.addParticleBurst(enemy.x, enemy.y, '#cbd5e1', 8);
            } else if (p.kind === 'plunger_shot') {
              reelPlungerParent(p, enemy.x, enemy.y);
            } else if (p.kind === 'teacup_mortar') {
              spawnHotTea(p);
            }

            if (!p.piercing) {
              consumed = true;
              break;
            }
          }
        }
        if (consumed) {
          this.projectiles.splice(i, 1);
        }
      } finally {
        this._actingBallId = null;
        this._actingEntityId = null;
      }
    }
  }

  checkRoundOutcome() {
    const p1Alive = this.balls.some((b) => b.owner === 1 && b.hp > 0);
    const p2Alive = this.balls.some((b) => b.owner === 2 && b.hp > 0);

    if (p1Alive && p2Alive) return;

    if (!p1Alive && !p2Alive) {
      this.roundWinner = 0; // Draw — no hearts lost
      this.phase = PHASES.ROUND_END;
      this.emitEvent('roundEnd', { winner: 0 });
      return;
    }

    const winner = p1Alive ? 1 : 2;
    const loser = winner === 1 ? 2 : 1;
    this.hearts[loser] = Math.max(0, this.hearts[loser] - 1);
    this.roundWinner = winner;

    if (this.hearts[loser] <= 0) {
      this.phase = PHASES.MATCH_END;
      this.emitEvent('matchEnd', { winner, loser });
    } else {
      this.phase = PHASES.ROUND_END;
      this.emitEvent('roundEnd', { winner, loser });
    }
  }
}
