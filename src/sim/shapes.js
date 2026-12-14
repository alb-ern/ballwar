/**
 * Data-driven polygon silhouettes ("poly" shape) for non-circular balls.
 * Local coordinates are in px at the default radius (50); +x is the "nose".
 * Each ball is a list of convex parts (compound shapes allowed, max 3).
 * `noseAlign` gently steers the nose toward the travel direction (rad/s gain).
 */

const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const reg = (n, R, rot = 0, cx = 0, cy = 0) =>
  Array.from({ length: n }, (_, i) => {
    const a = rot + (i * Math.PI * 2) / n;
    return [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
  });
const mirrorY = (pts) => pts.map(([x, y]) => [x, -y]).reverse();

const barA = [[61.7, -9.4], [50.3, 9.4], [-35.7, -42.6], [-24.3, -61.4]];

export const POLY_SHAPES = {
  // --- Pointy / weapons (nose-forward) ---
  knight: { parts: [[[-44, -46], [18, -46], [58, 0], [18, 46], [-44, 46]]], noseAlign: 2.2 },
  shield: { parts: [[[-46, -30], [-20, -46], [24, -46], [52, -20], [52, 20], [24, 46], [-20, 46], [-46, 30]]], noseAlign: 1.6 },
  icecone: { parts: [[[-46, -40], [64, 0], [-46, 40]]], noseAlign: 3 },
  dondurma: { parts: [[[-8, -34], [66, 0], [-8, 34]], reg(6, 30, 0, -22, 0)], noseAlign: 2.4 },
  drill: { parts: [[[-50, -32], [-10, -36], [70, 0], [-10, 36], [-50, 32]]], noseAlign: 3.2 },
  rocket: {
    parts: [rect(-52, -22, 20, 22), [[20, -22], [66, 0], [20, 22]], [[-62, -36], [-40, -22], [-40, 22], [-62, 36]]],
    noseAlign: 3.4,
  },
  blade: { parts: [[[-56, -16], [-20, -24], [66, 0], [-20, 24], [-56, 16]]], noseAlign: 3 },
  spear: { parts: [rect(-66, -10, 40, 10), [[40, -18], [72, 0], [40, 18]]], noseAlign: 3.2 },
  harpoon: { parts: [rect(-62, -9, 10, 9), [[10, -30], [66, 0], [10, 30]]], noseAlign: 3 },
  axe: { parts: [rect(-60, -8, 34, 8), [[10, -42], [44, -30], [44, 30], [10, 42]]], noseAlign: 1.8 },
  hammer: { parts: [rect(-60, -8, 22, 8), rect(22, -38, 56, 38)], noseAlign: 1.8 },
  anchor: {
    parts: [rect(-52, -8, 40, 8), rect(26, -36, 38, 36), [[-60, -30], [-40, -10], [-40, 10], [-60, 30]]],
    noseAlign: 0,
  },
  boomerang: { parts: [barA, mirrorY(barA)], noseAlign: 0 },

  // --- Blocks / guns ---
  dice: { parts: [rect(-42, -42, 42, 42)], noseAlign: 0 },
  chess: { parts: [rect(-40, -36, 24, 36), rect(24, -36, 50, -14), rect(24, 14, 50, 36)], noseAlign: 0 },
  glass: { parts: [rect(-30, -54, 30, 54)], noseAlign: 0 },
  mirror: { parts: [[[-26, -30], [-12, -52], [12, -52], [26, -30], [26, 30], [12, 52], [-12, 52], [-26, 30]]], noseAlign: 0 },
  cannon: { parts: [rect(-10, -18, 66, 18), rect(-48, -30, -10, 30)], noseAlign: 2.4 },
  machinegun: { parts: [rect(-46, -24, 24, 24), rect(24, -8, 68, 8)], noseAlign: 2.4 },
  shotgun: { parts: [rect(-62, -14, 64, 14), [[-30, 14], [-10, 14], [-16, 36], [-34, 36]]], noseAlign: 2.4 },
  sniper: { parts: [rect(-70, -10, 70, 10), rect(-10, -22, 24, -10)], noseAlign: 2.4 },
  candybox: { parts: [rect(-48, -38, 48, 38)], noseAlign: 0 },
  mimicchest: { parts: [rect(-48, -20, 48, 36), [[-46, -42], [46, -42], [48, -20], [-48, -20]]], noseAlign: 0 },
  nokia: { parts: [[[-30, -46], [-18, -56], [18, -56], [30, -46], [30, 46], [18, 56], [-18, 56], [-30, 46]]], noseAlign: 0 },
  drum: { parts: [rect(-56, -34, 56, 34)], noseAlign: 0 },
  skibidi: { parts: [rect(-48, -40, -14, 40), [[-14, -26], [44, -26], [52, 0], [44, 26], [-14, 26]]], noseAlign: 1.4 },

  // --- Stars / gems / odd ---
  shuriken: { parts: [[[-56, 0], [0, -16], [56, 0], [0, 16]], [[0, -56], [16, 0], [0, 56], [-16, 0]]], noseAlign: 0 },
  gemini: { parts: [[[-58, 0], [0, -24], [58, 0], [0, 24]], [[0, -58], [24, 0], [0, 58], [-24, 0]]], noseAlign: 0 },
  crystal: { parts: [[[-58, 0], [-20, -42], [20, -42], [58, 0], [20, 42], [-20, 42]]], noseAlign: 0 },
  robux: { parts: [reg(6, 50, 0)], noseAlign: 0 },
  chatgpt: { parts: [reg(6, 50, Math.PI / 6)], noseAlign: 0 },
  medic: { parts: [rect(-52, -18, 52, 18), rect(-18, -52, 18, 52)], noseAlign: 0 },
  ufo: { parts: [[[-62, 0], [-36, -18], [36, -18], [62, 0], [36, 18], [-36, 18]], [[-22, -18], [-14, -38], [14, -38], [22, -18]]], noseAlign: 0 },
  tornado: { parts: [[[56, -44], [56, 44], [-60, 0]]], noseAlign: 1.2 },
};

export function applyPolyShapes(defs) {
  for (const def of defs) {
    const spec = POLY_SHAPES[def.id];
    if (!spec || def.shape) continue;
    let maxR = 0;
    for (const part of spec.parts) for (const [x, y] of part) maxR = Math.max(maxR, Math.hypot(x, y));
    def.shape = 'poly';
    def.shapeDims = { parts: spec.parts, noseAlign: spec.noseAlign || 0, maxR };
  }
}
