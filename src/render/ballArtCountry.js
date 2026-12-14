/**
 * Bespoke procedural Countryball artwork, custom non-circular shapes,
 * mounted vehicles/riders, and hats/helmets for Countryballs #132 - #150.
 */

function getPreviewFitScale(id, dims) {
  if (dims && dims.parts) return Math.min(1, 46 / (dims.maxR || 50));
  switch (id) {
    case 'chile':
      return 0.64;
    case 'germany':
      return 0.80;
    case 'mongolia':
      return 0.76;
    case 'kazakhstan':
      return 0.84;
    case 'switzerland':
      return 0.90;
    case 'singapore':
      return 0.90;
    case 'egypt':
      return 0.88;
    case 'nepal':
      return 0.80;
    default:
      return 0.90;
  }
}

function getPreviewAngle(id) {
  switch (id) {
    case 'chile':
      return -0.42;
    case 'kazakhstan':
      return -0.06;
    default:
      return 0;
  }
}

function drawFivePointStar(ctx, cx, cy, outerR, innerR, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawCountryEyes(ctx, x, y, scale, opts = {}) {
  const {
    spread = 0.24,
    eyeY = -0.1,
    eyeR = 0.13,
    browTilt = 0,
    angry = false,
    happy = false,
    wide = false,
  } = opts;

  const lx = x - scale * spread;
  const rx = x + scale * spread;
  const cy = y + scale * eyeY;
  const r = Math.max(2, scale * eyeR);

  for (const [idx, ex] of [[0, lx], [1, rx]]) {
    const dir = idx === 0 ? -1 : 1;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1.3, scale * 0.045);

    if (happy) {
      ctx.beginPath();
      ctx.arc(ex, cy + r * 0.18, r * 0.92, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    const ry = wide ? r * 1.16 : angry ? r * 0.88 : r * 1.04;
    ctx.beginPath();
    ctx.ellipse(ex, cy, r * 0.92, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pupil
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(ex + dir * r * 0.08, cy + r * 0.06, Math.max(1, r * 0.34), 0, Math.PI * 2);
    ctx.fill();

    // Angry or determined slanted eyelid
    if (angry || browTilt !== 0) {
      const tilt = angry ? 0.42 : browTilt;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(ex - r * 1.08, cy - r * (0.65 - dir * tilt * 0.65));
      ctx.lineTo(ex + r * 1.08, cy - r * (0.65 + dir * tilt * 0.65));
      ctx.lineWidth = Math.max(1.6, scale * 0.06);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawDapperMustache(ctx, x, y, r, color = '#1e293b') {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(1, r * 0.03);
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dir * r * 0.18, y - r * 0.1, x + dir * r * 0.36, y + r * 0.03);
    ctx.quadraticCurveTo(x + dir * r * 0.24, y + r * 0.15, x, y + r * 0.06);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawMapleLeaf(ctx, cx, cy, r) {
  const pts = [
    [0, -0.98],
    [0.14, -0.58],
    [0.42, -0.68],
    [0.32, -0.34],
    [0.78, -0.4],
    [0.64, -0.14],
    [0.86, 0.04],
    [0.44, 0.22],
    [0.48, 0.42],
    [0.08, 0.36],
    [0.06, 0.88],
    [-0.06, 0.88],
    [-0.08, 0.36],
    [-0.48, 0.42],
    [-0.44, 0.22],
    [-0.86, 0.04],
    [-0.64, -0.14],
    [-0.78, -0.4],
    [-0.32, -0.34],
    [-0.42, -0.68],
    [-0.14, -0.58],
  ];
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const px = cx + pts[i][0] * r;
    const py = cy + pts[i][1] * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function traceShapePath(ctx, shape, dims, scale, pad = 0, extraChomp = 0) {
  ctx.beginPath();
  if (shape === 'capsule') {
    const hl = (dims.halfLen ?? 72) * scale;
    const cr = Math.max(2, (dims.capRadius ?? 21) * scale + pad);
    ctx.arc(-hl, 0, cr, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(hl, 0, cr, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.closePath();
    return;
  }

  if (shape === 'rect') {
    const hw = (dims.halfW ?? 50) * scale + pad;
    const hh = (dims.halfH ?? 40) * scale + pad;
    const corner = Math.min(hw * 0.2, hh * 0.2, 6);
    ctx.roundRect(-hw, -hh, hw * 2, hh * 2, Math.max(2, corner));
    return;
  }

  if (shape === 'triangle') {
    const R = (dims.triRadius ?? 56) * scale + pad * 1.15;
    for (let k = 0; k < 3; k++) {
      const ak = -Math.PI / 2 + (k * Math.PI * 2) / 3;
      const vx = Math.cos(ak) * R;
      const vy = Math.sin(ak) * R;
      if (k === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    return;
  }

  if (shape === 'poly') {
    for (const part of dims.parts || []) {
      for (let i = 0; i < part.length; i++) {
        const vx = part[i][0] * scale;
        const vy = part[i][1] * scale;
        if (i === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
    }
    return;
  }

  if (shape === 'nepal') {
    const hw = (dims.halfW ?? 52) * scale;
    const hh = (dims.halfH ?? 56) * scale;
    const jawLift = extraChomp * scale * 4;
    if (pad === 0) {
      ctx.moveTo(-hw, -hh);
      ctx.lineTo(hw, -0.16 * hh - jawLift);
      ctx.lineTo(-0.08 * hw, -0.16 * hh);
      ctx.lineTo(hw, hh + jawLift * 0.5);
      ctx.lineTo(-hw, hh);
      ctx.closePath();
    } else {
      const sPad = pad * 0.92;
      ctx.moveTo(-hw - sPad, -hh - sPad);
      ctx.lineTo(hw + sPad * 1.3, -0.16 * hh - jawLift);
      ctx.lineTo(-0.08 * hw + sPad * 0.4, -0.16 * hh);
      ctx.lineTo(hw + sPad * 1.3, hh + sPad + jawLift * 0.5);
      ctx.lineTo(-hw - sPad, hh + sPad);
      ctx.closePath();
    }
    return;
  }

  if (shape === 'vehicle') {
    const hw = (dims.halfW ?? 54) * scale + pad;
    const isHorse = dims.kind === 'horse';
    const hh = (dims.halfH ?? 30) * scale;
    const rx = hw * 1.08;
    const topY = -hh * (isHorse ? 1.42 : 1.22) - pad;
    const botY = hh * (isHorse ? 1.02 : 1.04) + pad;
    const hullH = botY - topY;
    const corner = Math.min(rx * 0.44, hullH * 0.42);
    ctx.roundRect(-rx, topY, rx * 2, hullH, Math.max(4, corner));
    return;
  }

  const r = 50 * scale + pad;
  ctx.arc(0, 0, r, 0, Math.PI * 2);
}

function getWorldTopExtent(shape, dims, scale, angle) {
  if (shape === 'capsule') {
    const hl = (dims.halfLen ?? 72) * scale;
    const cr = (dims.capRadius ?? 21) * scale;
    return Math.abs(Math.sin(angle)) * hl + cr;
  }
  if (shape === 'rect') {
    const hw = (dims.halfW ?? 50) * scale;
    const hh = (dims.halfH ?? 40) * scale;
    return Math.abs(Math.sin(angle)) * hw + Math.abs(Math.cos(angle)) * hh;
  }
  if (shape === 'vehicle') {
    const hw = (dims.halfW ?? 54) * scale * 1.08;
    const topMult = dims.kind === 'horse' ? 1.44 : 1.24;
    const hh = (dims.halfH ?? 30) * scale * topMult;
    return Math.abs(Math.sin(angle)) * hw + Math.abs(Math.cos(angle)) * hh;
  }
  if (shape === 'triangle') {
    const R = (dims.triRadius ?? 56) * scale;
    let minY = Infinity;
    for (let k = 0; k < 3; k++) {
      const ak = angle - Math.PI / 2 + (k * Math.PI * 2) / 3;
      minY = Math.min(minY, Math.sin(ak) * R);
    }
    return Math.max(20 * scale, -minY);
  }
  if (shape === 'poly') {
    let minY = 0;
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    for (const part of dims.parts || []) {
      for (const [lx, ly] of part) minY = Math.min(minY, (lx * sn + ly * c) * scale);
    }
    return Math.max(20 * scale, -minY);
  }
  if (shape === 'nepal') {
    const hw = (dims.halfW ?? 52) * scale;
    const hh = (dims.halfH ?? 56) * scale;
    return Math.abs(Math.sin(angle)) * hw + Math.abs(Math.cos(angle)) * hh;
  }
  return 50 * scale;
}

function getMaxExtentRadius(shape, dims, scale) {
  if (shape === 'capsule') {
    return (dims.halfLen ?? 72) * scale + (dims.capRadius ?? 21) * scale;
  }
  if (shape === 'rect' || shape === 'vehicle') {
    return Math.hypot((dims.halfW ?? 54) * scale, (dims.halfH ?? 34) * scale);
  }
  if (shape === 'triangle') {
    return (dims.triRadius ?? 56) * scale;
  }
  if (shape === 'poly') {
    return (dims.maxR ?? 56) * scale;
  }
  if (shape === 'nepal') {
    return Math.hypot((dims.halfW ?? 52) * scale, (dims.halfH ?? 56) * scale);
  }
  return 50 * scale;
}

function drawCustomBodyPattern(ctx, def, dims, scale, state, opts) {
  const id = def.id;

  if (id === 'chile') {
    const hl = (dims.halfLen ?? 72) * scale;
    const cr = (dims.capRadius ?? 21) * scale;
    const spanX = hl + cr;
    // Top right white, bottom red, top-left blue canton with 5-point white star
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-spanX - 2, -cr - 2, spanX * 2 + 4, cr + 2);
    ctx.fillStyle = '#d52b1e';
    ctx.fillRect(-spanX - 2, 0, spanX * 2 + 4, cr + 2);

    const cantonW = spanX * 0.62;
    ctx.fillStyle = '#0039a6';
    ctx.fillRect(-spanX - 2, -cr - 2, cantonW + 2, cr + 2);

    ctx.fillStyle = '#ffffff';
    drawFivePointStar(ctx, -spanX + cantonW * 0.5, -cr * 0.48, cr * 0.36, cr * 0.15);
    ctx.fill();

    // Expressive eyes near center-upper chile log
    drawCountryEyes(ctx, hl * 0.15, -cr * 0.05, cr * 1.45, {
      spread: 0.32,
      eyeY: -0.05,
      eyeR: 0.17,
      browTilt: 0.15,
    });
    return;
  }

  if (id === 'kazakhstan') {
    const hw = (dims.halfW ?? 60) * scale;
    const hh = (dims.halfH ?? 34) * scale;
    // Turquoise brick field
    ctx.fillStyle = '#00afca';
    ctx.fillRect(-hw - 2, -hh - 2, hw * 2 + 4, hh * 2 + 4);

    // Subtle brick bevel lines
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(-hw, -hh, hw * 2, hh * 0.16);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.16)';
    ctx.fillRect(-hw, hh * 0.82, hw * 2, hh * 0.18);

    // Left ornamental golden Kazakh scroll column
    ctx.fillStyle = '#fec50c';
    const bandX = -hw * 0.82;
    const bandW = hw * 0.14;
    for (let k = -2; k <= 2; k++) {
      const cy = k * hh * 0.36;
      ctx.beginPath();
      ctx.moveTo(bandX, cy - hh * 0.14);
      ctx.lineTo(bandX + bandW * 0.6, cy);
      ctx.lineTo(bandX, cy + hh * 0.14);
      ctx.lineTo(bandX - bandW * 0.6, cy);
      ctx.closePath();
      ctx.fill();
    }

    // Center Steppe Sun + Rays + Soaring Eagle
    const sunX = hw * 0.06;
    const sunY = hh * 0.04;
    const sunR = hh * 0.32;
    ctx.strokeStyle = '#fec50c';
    ctx.lineWidth = Math.max(1.2, scale * 1.6);
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16;
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(a) * sunR * 1.1, sunY + Math.sin(a) * sunR * 1.1);
      ctx.lineTo(sunX + Math.cos(a) * sunR * 1.48, sunY + Math.sin(a) * sunR * 1.48);
      ctx.stroke();
    }
    ctx.fillStyle = '#fec50c';
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Soaring steppe eagle wings under sun
    ctx.beginPath();
    ctx.moveTo(sunX - hw * 0.36, sunY + hh * 0.42);
    ctx.quadraticCurveTo(sunX - hw * 0.14, sunY + hh * 0.25, sunX, sunY + hh * 0.48);
    ctx.quadraticCurveTo(sunX + hw * 0.14, sunY + hh * 0.25, sunX + hw * 0.36, sunY + hh * 0.42);
    ctx.quadraticCurveTo(sunX, sunY + hh * 0.66, sunX - hw * 0.36, sunY + hh * 0.42);
    ctx.fill();

    drawCountryEyes(ctx, hw * 0.06, -hh * 0.12, hh * 1.28, {
      spread: 0.35,
      eyeY: -0.14,
      eyeR: 0.16,
    });
    return;
  }

  if (id === 'switzerland') {
    const hw = (dims.halfW ?? 45) * scale;
    const hh = (dims.halfH ?? 45) * scale;
    ctx.fillStyle = '#da291c';
    ctx.fillRect(-hw - 2, -hh - 2, hw * 2 + 4, hh * 2 + 4);

    // Bold Swiss white cross
    ctx.fillStyle = '#ffffff';
    const arm = hw * 0.56;
    const thick = hw * 0.22;
    ctx.fillRect(-thick, -arm, thick * 2, arm * 2);
    ctx.fillRect(-arm, -thick, arm * 2, thick * 2);

    // Gold reserve shimmer / pips when neutralShield or goldStacks active
    const stacks = state?.goldStacks || 0;
    if (state?.neutralShield > 0) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = Math.max(1.5, scale * 2.5);
      ctx.strokeRect(-hw + 3, -hh + 3, hw * 2 - 6, hh * 2 - 6);
    }
    for (let i = 0; i < Math.min(3, stacks); i++) {
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1;
      const gx = -hw * 0.34 + i * hw * 0.34;
      const gy = hh * 0.72;
      ctx.beginPath();
      ctx.arc(gx, gy, Math.max(2.2, hw * 0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    drawCountryEyes(ctx, 0, -hh * 0.16, hw, {
      spread: 0.34,
      eyeY: -0.1,
      eyeR: 0.14,
      browTilt: 0.15,
    });
    return;
  }

  if (id === 'singapore') {
    const R = (dims.triRadius ?? 56) * scale;
    // Upper red, lower white
    ctx.fillStyle = '#ef3340';
    ctx.fillRect(-R - 2, -R - 2, R * 2 + 4, R * 1.05);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-R - 2, R * 0.02, R * 2 + 4, R * 0.9);

    // White crescent + 5 stars in upper crimson field
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-R * 0.1, -R * 0.38, R * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef3340';
    ctx.beginPath();
    ctx.arc(-R * 0.03, -R * 0.38, R * 0.18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      drawFivePointStar(
        ctx,
        R * 0.1 + Math.cos(a) * R * 0.14,
        -R * 0.38 + Math.sin(a) * R * 0.14,
        R * 0.055,
        R * 0.025
      );
      ctx.fill();
    }

    drawCountryEyes(ctx, 0, R * 0.12, R * 0.85, {
      spread: 0.24,
      eyeY: 0.02,
      eyeR: 0.13,
      browTilt: 0.2,
    });
    return;
  }

  if (id === 'egypt') {
    const R = (dims.triRadius ?? 58) * scale;
    // Tricolor horizontal bands across pyramid height [-R .. +0.5*R]
    ctx.fillStyle = '#ce1126';
    ctx.fillRect(-R - 2, -R - 2, R * 2 + 4, R * 0.56);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-R - 2, -R * 0.44, R * 2 + 4, R * 0.52);
    ctx.fillStyle = '#111827';
    ctx.fillRect(-R - 2, R * 0.08, R * 2 + 4, R * 0.52);

    // Subtle limestone pyramid masonry lines
    ctx.strokeStyle = 'rgba(192, 147, 0, 0.25)';
    ctx.lineWidth = Math.max(1, scale * 1.2);
    for (const py of [-R * 0.68, -R * 0.44, -R * 0.18, R * 0.08, R * 0.32]) {
      ctx.beginPath();
      ctx.moveTo(-R, py);
      ctx.lineTo(R, py);
      ctx.stroke();
    }

    // Golden Eagle of Saladin emblem in center white band
    ctx.fillStyle = '#c09300';
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.26);
    ctx.lineTo(R * 0.18, -R * 0.12);
    ctx.lineTo(R * 0.12, R * 0.05);
    ctx.lineTo(-R * 0.12, R * 0.05);
    ctx.lineTo(-R * 0.18, -R * 0.12);
    ctx.closePath();
    ctx.fill();

    drawCountryEyes(ctx, 0, -R * 0.18, R * 0.86, {
      spread: 0.24,
      eyeY: -0.02,
      eyeR: 0.13,
      browTilt: 0.24,
    });
    return;
  }

  if (id === 'nepal') {
    const hw = (dims.halfW ?? 52) * scale;
    const hh = (dims.halfH ?? 56) * scale;
    const chomp = state?.chomp > 0 ? 1 : 0;

    // Crimson field inside royal blue border
    ctx.fillStyle = '#003893';
    ctx.fillRect(-hw - 6, -hh - 6, hw * 2 + 12, hh * 2 + 12);

    ctx.save();
    traceShapePath(ctx, 'nepal', dims, scale, -Math.max(2.5, scale * 4.5), chomp);
    ctx.fillStyle = '#dc143c';
    ctx.fill();
    ctx.restore();

    // Upper white crescent moon (nudged higher/left so eyes stay completely clear)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-hw * 0.58, -hh * 0.60, hw * 0.14, 0, Math.PI, false);
    ctx.fill();

    // Lower white 12-point sun
    const sx = -hw * 0.44;
    const sy = hh * 0.42;
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      const rad = i % 2 === 0 ? hw * 0.25 : hw * 0.14;
      const px = sx + Math.cos(a) * rad;
      const py = sy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Fierce Nepalrawr eyes centered inside upper pennant below crescent
    drawCountryEyes(ctx, -hw * 0.40, -hh * 0.28, hw * 0.78, {
      spread: 0.25,
      eyeY: 0,
      eyeR: 0.13,
      angry: true,
    });
    return;
  }
}

function drawNepalTeeth(ctx, dims, scale, chomp) {
  const hw = (dims.halfW ?? 52) * scale;
  const hh = (dims.halfH ?? 56) * scale;
  const jawLift = chomp * scale * 4;

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(0.85, scale * 1.15);
  ctx.lineJoin = 'round';
  const toothCount = 4;
  for (let t = 0; t < toothCount; t++) {
    const f0 = 0.14 + (t / toothCount) * 0.78;
    const f1 = f0 + 0.17;
    const fm = (f0 + f1) * 0.5;
    const xStart = -0.08 * hw;
    const xSpan = hw * 1.08;
    const ux0 = xStart + xSpan * f0;
    const ux1 = xStart + xSpan * f1;
    const uxm = xStart + xSpan * fm;

    // Upper jaw edge: (-0.08*hw, -0.16*hh) -> (hw, -0.16*hh - jawLift)
    const uy0 = -0.16 * hh - jawLift * f0;
    const uy1 = -0.16 * hh - jawLift * f1;
    const uym = -0.16 * hh - jawLift * fm;

    // Lower jaw edge: (-0.08*hw, -0.16*hh) -> (hw, hh + jawLift * 0.5)
    const lySlope = 1.16 * hh + jawLift * 0.5;
    const ly0 = -0.16 * hh + lySlope * f0;
    const ly1 = -0.16 * hh + lySlope * f1;
    const lym = -0.16 * hh + lySlope * fm;

    const gap = Math.max(0, lym - uym);
    const toothH = Math.min(hh * (0.14 + 0.08 * fm), gap * 0.44);

    // Upper jaw teeth pointing downward into open V-notch
    ctx.beginPath();
    ctx.moveTo(ux0, uy0 - 0.5);
    ctx.lineTo(uxm, uym + toothH);
    ctx.lineTo(ux1, uy1 - 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Lower jaw teeth pointing upward into open V-notch
    ctx.beginPath();
    ctx.moveTo(ux0, ly0 + 0.5);
    ctx.lineTo(uxm, lym - toothH * 0.92);
    ctx.lineTo(ux1, ly1 + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

let _vehicleFlashCanvas = null;
let _vehicleFlashCtx = null;

function drawVehicleArtwork(ctx, id, hw, hh, scale, time, speed, state, opts, isPreview) {

  if (id === 'germany') {
    const turboOn = Boolean(state.turbo > 0 || opts.dashTimer > 0);
    const wheelSpin = isPreview ? 0.5 : time * (4 + speed * 0.045);

    // Exhaust flames (Autobahn turbo or preview idle spark)
    if (turboOn || isPreview) {
      const fLen = turboOn ? hw * (0.48 + 0.14 * Math.sin(time * 28)) : hw * 0.24;
      for (const ey of [hh * 0.22, hh * 0.45]) {
        ctx.fillStyle = turboOn ? '#38bdf8' : '#fb923c';
        ctx.beginPath();
        ctx.moveTo(-hw * 0.96, ey - hh * 0.09);
        ctx.lineTo(-hw * 0.96 - fLen, ey);
        ctx.lineTo(-hw * 0.96, ey + hh * 0.09);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.moveTo(-hw * 0.96, ey - hh * 0.04);
        ctx.lineTo(-hw * 0.96 - fLen * 0.55, ey);
        ctx.lineTo(-hw * 0.96, ey + hh * 0.04);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Rear spoiler wing
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(1.2, scale * 1.5);
    ctx.beginPath();
    ctx.moveTo(-hw * 0.88, -hh * 0.02);
    ctx.lineTo(-hw * 1.02, -hh * 0.46);
    ctx.lineTo(-hw * 0.78, -hh * 0.46);
    ctx.lineTo(-hw * 0.72, -hh * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Germany Ball driver sitting inside open cockpit
    const driverR = hh * 0.62;
    const dx = -hw * 0.06;
    const dy = -hh * 0.44;
    ctx.save();
    ctx.beginPath();
    ctx.arc(dx, dy, driverR, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#111827';
    ctx.fillRect(dx - driverR, dy - driverR, driverR * 2, driverR * 0.68);
    ctx.fillStyle = '#dd0000';
    ctx.fillRect(dx - driverR, dy - driverR * 0.32, driverR * 2, driverR * 0.66);
    ctx.fillStyle = '#ffce00';
    ctx.fillRect(dx - driverR, dy + driverR * 0.34, driverR * 2, driverR * 0.68);

    // Autobahn sunglasses on Germany Ball
    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.roundRect(dx - driverR * 0.25, dy - driverR * 0.28, driverR * 0.48, driverR * 0.32, 3);
    ctx.roundRect(dx + driverR * 0.28, dy - driverR * 0.28, driverR * 0.42, driverR * 0.32, 3);
    ctx.fillRect(dx + driverR * 0.16, dy - driverR * 0.18, driverR * 0.16, driverR * 0.08);
    ctx.fill();
    ctx.restore();

    // Driver crisp border & gloss
    ctx.beginPath();
    ctx.arc(dx, dy, driverR, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.5, scale * 2.2);
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();

    // Sleek Autobahn sports car body
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-hw * 0.94, hh * 0.56);
    ctx.lineTo(-hw * 0.96, -hh * 0.04);
    ctx.quadraticCurveTo(-hw * 0.55, -hh * 0.18, -hw * 0.24, -hh * 0.18);
    ctx.lineTo(hw * 0.24, -hh * 0.18);
    ctx.quadraticCurveTo(hw * 0.65, -hh * 0.14, hw * 0.96, hh * 0.12);
    ctx.quadraticCurveTo(hw * 1.02, hh * 0.44, hw * 0.88, hh * 0.58);
    ctx.closePath();

    const carGrad = ctx.createLinearGradient(0, -hh * 0.2, 0, hh * 0.6);
    carGrad.addColorStop(0, '#cbd5e1');
    carGrad.addColorStop(0.45, '#475569');
    carGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = carGrad;
    ctx.fill();

    ctx.clip();
    // German tricolor racing stripe along chassis side
    ctx.fillStyle = '#111827';
    ctx.fillRect(-hw, hh * 0.06, hw * 2, hh * 0.1);
    ctx.fillStyle = '#dd0000';
    ctx.fillRect(-hw, hh * 0.16, hw * 2, hh * 0.1);
    ctx.fillStyle = '#ffce00';
    ctx.fillRect(-hw, hh * 0.26, hw * 2, hh * 0.1);
    ctx.restore();

    // Chassis outline
    ctx.beginPath();
    ctx.moveTo(-hw * 0.94, hh * 0.56);
    ctx.lineTo(-hw * 0.96, -hh * 0.04);
    ctx.quadraticCurveTo(-hw * 0.55, -hh * 0.18, -hw * 0.24, -hh * 0.18);
    ctx.lineTo(hw * 0.24, -hh * 0.18);
    ctx.quadraticCurveTo(hw * 0.65, -hh * 0.14, hw * 0.96, hh * 0.12);
    ctx.quadraticCurveTo(hw * 1.02, hh * 0.44, hw * 0.88, hh * 0.58);
    ctx.closePath();
    ctx.lineWidth = Math.max(1.8, scale * 2.4);
    ctx.strokeStyle = opts.slowTimer > 0 ? '#7dd3fc' : opts.poisonTimer > 0 ? '#84cc16' : '#0f172a';
    ctx.stroke();

    // Windshield & Headlight beam
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.moveTo(hw * 0.24, -hh * 0.18);
    ctx.lineTo(hw * 0.52, -hh * 0.04);
    ctx.lineTo(hw * 0.22, -hh * 0.02);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.ellipse(hw * 0.91, hh * 0.24, hw * 0.08, hh * 0.11, 0.2, 0, Math.PI * 2);
    ctx.fill();

    // Twin spinning alloy wheels
    const wheelR = hh * 0.42;
    for (const wx of [-hw * 0.54, hw * 0.54]) {
      const wy = hh * 0.56;
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      ctx.arc(wx, wy, wheelR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1.2, scale * 1.8);
      ctx.beginPath();
      ctx.arc(wx, wy, wheelR * 0.62, 0, Math.PI * 2);
      ctx.stroke();

      for (let s = 0; s < 4; s++) {
        const sa = wheelSpin + (s * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + Math.cos(sa) * wheelR * 0.6, wy + Math.sin(sa) * wheelR * 0.6);
        ctx.stroke();
      }
    }
  } else {
    // Mongolia Horse Archer
    const stride = isPreview ? 0.65 : Math.sin(time * 14);
    const stride2 = isPreview ? -0.65 : Math.sin(time * 14 + Math.PI);

    // Flowing horse tail
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = Math.max(2.5, hh * 0.18);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-hw * 0.72, -hh * 0.04);
    ctx.quadraticCurveTo(-hw * 1.06, -hh * 0.18 + stride * hh * 0.12, -hw * 1.04, hh * 0.28);
    ctx.stroke();

    // 4 galloping horse legs
    const legs = [
      { bx: -hw * 0.52, s: stride, back: true },
      { bx: -hw * 0.34, s: stride2, back: false },
      { bx: hw * 0.36, s: stride2, back: true },
      { bx: hw * 0.54, s: stride, back: false },
    ];
    for (const leg of legs) {
      const kx = leg.bx + leg.s * hw * 0.2;
      const ky = hh * 0.84 - Math.abs(leg.s) * hh * 0.12;
      ctx.strokeStyle = leg.back ? '#5c2808' : '#78350f';
      ctx.lineWidth = Math.max(2.4, hh * 0.17);
      ctx.beginPath();
      ctx.moveTo(leg.bx, hh * 0.25);
      ctx.lineTo(kx, ky);
      ctx.stroke();
      // Hoof
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(kx, ky, Math.max(1.8, hh * 0.09), 0, Math.PI * 2);
      ctx.fill();
    }

    // Horse torso + arched neck + head
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1.6, scale * 2.1);
    ctx.beginPath();
    ctx.ellipse(-hw * 0.04, hh * 0.16, hw * 0.72, hh * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Crimson & gold steppe saddle blanket
    ctx.fillStyle = '#b91c1c';
    ctx.strokeStyle = '#ffd900';
    ctx.lineWidth = Math.max(1.2, scale * 1.6);
    ctx.beginPath();
    ctx.roundRect(-hw * 0.32, -hh * 0.16, hw * 0.56, hh * 0.42, 4);
    ctx.fill();
    ctx.stroke();

    // Horse neck & head facing +x
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1.5, scale * 2);
    ctx.beginPath();
    ctx.moveTo(hw * 0.4, hh * 0.04);
    ctx.lineTo(hw * 0.66, -hh * 0.54);
    ctx.lineTo(hw * 0.98, -hh * 0.36);
    ctx.lineTo(hw * 0.92, -hh * 0.2);
    ctx.lineTo(hw * 0.68, -hh * 0.18);
    ctx.lineTo(hw * 0.56, hh * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Dark mane + eye
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = Math.max(2, hh * 0.14);
    ctx.beginPath();
    ctx.moveTo(hw * 0.4, -hh * 0.04);
    ctx.lineTo(hw * 0.64, -hh * 0.54);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(hw * 0.78, -hh * 0.38, Math.max(1.4, hh * 0.07), 0, Math.PI * 2);
    ctx.fill();

    // Mongolia Ball rider mounted on saddle
    const rx = -hw * 0.05;
    const ry = -hh * 0.54;
    const rr = hh * 0.58;
    ctx.save();
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#da2032';
    ctx.fillRect(rx - rr, ry - rr, rr * 0.68, rr * 2);
    ctx.fillStyle = '#0066b3';
    ctx.fillRect(rx - rr * 0.32, ry - rr, rr * 0.64, rr * 2);
    ctx.fillStyle = '#da2032';
    ctx.fillRect(rx + rr * 0.32, ry - rr, rr * 0.68, rr * 2);
    // Golden Soyombo on left crimson bar
    ctx.fillStyle = '#ffd900';
    ctx.beginPath();
    ctx.arc(rx - rr * 0.62, ry + rr * 0.05, rr * 0.14, 0, Math.PI * 2);
    ctx.fill();
    drawCountryEyes(ctx, rx + rr * 0.1, ry - rr * 0.02, rr, {
      spread: 0.3,
      eyeY: -0.05,
      eyeR: 0.16,
      angry: true,
    });
    ctx.restore();

    // Rider outline
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.5, scale * 2.1);
    ctx.strokeStyle = opts.slowTimer > 0 ? '#7dd3fc' : opts.poisonTimer > 0 ? '#84cc16' : '#0f172a';
    ctx.stroke();

    // Fur steppe hat on Mongolia Ball
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1.2, scale * 1.5);
    ctx.beginPath();
    ctx.ellipse(rx, ry - rr * 0.85, rr * 0.95, rr * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#da2032';
    ctx.beginPath();
    ctx.moveTo(rx - rr * 0.55, ry - rr * 0.9);
    ctx.lineTo(rx, ry - rr * 1.38);
    ctx.lineTo(rx + rr * 0.55, ry - rr * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Recurve composite bow + nocked golden arrow
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = Math.max(1.8, scale * 2.2);
    ctx.beginPath();
    ctx.arc(rx + rr * 0.72, ry + rr * 0.05, rr * 0.62, -1.15, 1.15);
    ctx.stroke();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = Math.max(1, scale * 1.2);
    ctx.beginPath();
    ctx.moveTo(rx + rr * 0.96, ry - rr * 0.5);
    ctx.lineTo(rx + rr * 0.56, ry + rr * 0.05);
    ctx.lineTo(rx + rr * 0.96, ry + rr * 0.6);
    ctx.stroke();
    ctx.strokeStyle = '#ffd900';
    ctx.lineWidth = Math.max(1.4, scale * 1.7);
    ctx.beginPath();
    ctx.moveTo(rx + rr * 0.56, ry + rr * 0.05);
    ctx.lineTo(rx + rr * 1.56, ry + rr * 0.05);
    ctx.stroke();
  }
}

function drawVehicleBall(ctx, def, ballOrDef, x, y, radius, scale, angle, facing, dims, opts) {
  const id = def.id;
  const hw = (dims.halfW ?? 54) * scale;
  const hh = (dims.halfH ?? 30) * scale;
  const owner = opts.owner || 0;
  const time = opts.time || 0;
  const state = opts.state || ballOrDef.state || {};
  const isPreview = Boolean(opts.isPreview);
  const mLv = opts.masteryLevel || 0;
  const speed = Math.hypot(opts.vx || 0, opts.vy || 0);

  ctx.save();
  ctx.translate(x, y);

  // Team ring & upright vehicle orientation
  ctx.save();
  ctx.rotate(angle);
  const cosA = Math.cos(angle);
  if (cosA < 0 || (Math.abs(cosA) <= 0.12 && facing < 0)) {
    ctx.scale(1, -1);
  } else if (facing < 0) {
    ctx.scale(-1, 1);
  }

  if (owner === 1 || owner === 2) {
    const ringPad = isPreview ? Math.max(1.8, radius * 0.08) : Math.max(3.5, radius * 0.08);
    ctx.strokeStyle = owner === 1 ? '#38bdf8' : '#f43f5e';
    ctx.lineWidth = isPreview ? Math.max(1.8, radius * 0.08) : Math.max(3, Math.round(radius * 0.08));
    traceShapePath(ctx, 'vehicle', dims, scale, ringPad);
    ctx.stroke();
  }

  // Mastery ring around vehicle
  if (mLv >= 1) {
    const ringColors = ['', '#d97706', '#e2e8f0', '#facc15', '#e879f9', '#2dd4bf'];
    ctx.save();
    ctx.strokeStyle = ringColors[Math.min(5, mLv)];
    ctx.lineWidth = mLv >= 4 ? (isPreview ? 2.2 : 2.8) : (isPreview ? 1.8 : 2);
    if (mLv >= 4) {
      ctx.shadowColor = ringColors[Math.min(5, mLv)];
      ctx.shadowBlur = mLv === 5 ? (isPreview ? 6 : 10) : (isPreview ? 4 : 6);
    }
    const mPad = isPreview ? Math.max(1.4, radius * 0.05) : Math.max(1.6, radius * 0.05);
    traceShapePath(ctx, 'vehicle', dims, scale, mPad);
    ctx.stroke();
    ctx.restore();
  }

  // Ground shadow under tires / hooves
  ctx.fillStyle = 'rgba(2, 6, 23, 0.38)';
  ctx.beginPath();
  ctx.ellipse(0, hh * 0.92, hw * 0.92, hh * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();

  // Draw vehicle + driver/rider; on hit-flash, composite source-atop strictly on drawn shapes
  if (opts.flashTimer > 0 && typeof document !== 'undefined') {
    const pad = Math.ceil(Math.max(hw * 1.75, hh * 1.75) + 12);
    const xf = ctx.getTransform ? ctx.getTransform() : null;
    const dpr = xf ? Math.max(1, Math.min(3, Math.hypot(xf.a, xf.b))) : 1;
    const pxW = Math.max(4, Math.ceil(pad * 2 * dpr));
    const pxH = Math.max(4, Math.ceil(pad * 2 * dpr));
    if (!_vehicleFlashCanvas) {
      _vehicleFlashCanvas = document.createElement('canvas');
      _vehicleFlashCtx = _vehicleFlashCanvas.getContext('2d');
    }
    if (_vehicleFlashCanvas.width < pxW || _vehicleFlashCanvas.height < pxH) {
      _vehicleFlashCanvas.width = Math.max(_vehicleFlashCanvas.width, pxW);
      _vehicleFlashCanvas.height = Math.max(_vehicleFlashCanvas.height, pxH);
    }
    const sctx = _vehicleFlashCtx;
    sctx.save();
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, _vehicleFlashCanvas.width, _vehicleFlashCanvas.height);
    sctx.setTransform(dpr, 0, 0, dpr, pad * dpr, pad * dpr);
    drawVehicleArtwork(sctx, id, hw, hh, scale, time, speed, state, opts, isPreview);
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = 'source-atop';
    sctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    sctx.fillRect(0, 0, pxW, pxH);
    sctx.restore();
    ctx.drawImage(_vehicleFlashCanvas, 0, 0, pxW, pxH, -pad, -pad, pad * 2, pad * 2);
  } else {
    drawVehicleArtwork(ctx, id, hw, hh, scale, time, speed, state, opts, isPreview);
  }

  // Stun chain around vehicle
  if (opts.stunTimer > 0) {
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = isPreview ? Math.max(1.6, radius * 0.075) : 3;
    ctx.setLineDash([5, 4]);
    traceShapePath(ctx, 'vehicle', dims, scale, isPreview ? Math.max(2.6, radius * 0.13) : 5);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore(); // undo rotate/facing flip

  // Mastery Lv 5 motes & Lv 3+ crown in upright world space
  if (mLv >= 5) {
    const extR = getMaxExtentRadius('vehicle', dims, scale) + (isPreview ? Math.max(3.5, radius * 0.16) : 8);
    const moteR = isPreview ? Math.max(1.6, radius * 0.065) : Math.max(2, radius * 0.07);
    for (let i = 0; i < 4; i++) {
      const a = time * 2.2 + (i * Math.PI) / 2;
      ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#2dd4bf';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * extR, Math.sin(a) * extR, moteR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (mLv >= 3) {
    const topExt = getWorldTopExtent('vehicle', dims, scale, angle);
    const cw = isPreview ? Math.max(8, radius * 0.40) : Math.max(12, radius * 0.44);
    const ch = isPreview ? Math.max(5, radius * 0.21) : Math.max(7, radius * 0.24);
    const cy = -topExt - (isPreview ? Math.max(2.5, radius * 0.10) : Math.max(5, radius * 0.14));
    ctx.fillStyle = mLv === 5 ? '#2dd4bf' : mLv === 4 ? '#f0abfc' : '#facc15';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = isPreview ? 1.4 : 1.6;
    ctx.beginPath();
    ctx.moveTo(-cw * 0.5, cy);
    ctx.lineTo(-cw * 0.5, cy - ch * 0.85);
    ctx.lineTo(-cw * 0.18, cy - ch * 0.35);
    ctx.lineTo(0, cy - ch);
    ctx.lineTo(cw * 0.18, cy - ch * 0.35);
    ctx.lineTo(cw * 0.5, cy - ch * 0.85);
    ctx.lineTo(cw * 0.5, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawCustomShapeBall(ctx, def, ballOrDef, x, y, radius, opts = {}) {
  const shape = opts.shape || ballOrDef.shape || def.shape || 'circle';
  const dims = opts.shapeDims || ballOrDef.shapeDims || def.shapeDims || {};
  const isPreview = Boolean(opts.isPreview ?? !('vx' in ballOrDef));
  const defR = ballOrDef._defRadius || def.radius || 50;
  const fitScale = getPreviewFitScale(def.id, shape === 'poly' ? dims : null);
  const scale = isPreview
    ? (radius / defR) * fitScale
    : Math.max(0.5, Math.min(1.25, radius / defR));
  const angle = isPreview ? getPreviewAngle(def.id) : (opts.angle ?? ballOrDef.angle ?? 0);
  const facing = isPreview
    ? 1
    : (opts.facing ?? ballOrDef.facing ?? (Math.cos(angle) >= 0 ? 1 : -1));
  const state = opts.state || ballOrDef.state || {};

  if (shape === 'vehicle') {
    drawVehicleBall(ctx, def, ballOrDef, x, y, radius, scale, angle, facing, dims, {
      ...opts,
      isPreview,
      state,
    });
    return;
  }

  const owner = opts.owner || 0;
  const time = opts.time || 0;
  const mLv = opts.masteryLevel || 0;
  const chomp = state?.chomp > 0 ? 1 : 0;

  ctx.save();

  // 1. Team ring (matched to custom silhouette)
  if (owner === 1 || owner === 2) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.lineJoin = 'round';
    const ringPad = isPreview ? Math.max(1.8, radius * 0.08) : Math.max(3.5, radius * 0.08);
    ctx.strokeStyle = owner === 1 ? '#38bdf8' : '#f43f5e';
    ctx.lineWidth = isPreview ? Math.max(1.8, radius * 0.08) : Math.max(3, Math.round(radius * 0.08));
    if (shape === 'poly') ctx.lineWidth = ctx.lineWidth * 2 + 5;
    traceShapePath(ctx, shape, dims, scale, ringPad, chomp);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Drop shadow
  ctx.save();
  ctx.translate(x, y + (isPreview ? Math.max(1.5, radius * 0.06) : 3));
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
  traceShapePath(ctx, shape, dims, scale, 0, chomp);
  ctx.fill();
  ctx.restore();

  // 3. Base gradient + Clipped Flag Pattern
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const grad = ctx.createRadialGradient(-radius * 0.25, -radius * 0.25, radius * 0.1, 0, 0, radius * 1.2);
  grad.addColorStop(0, def.primaryColor);
  grad.addColorStop(1, def.secondaryColor);
  traceShapePath(ctx, shape, dims, scale, 0, chomp);
  if (shape === 'poly') {
    ctx.lineJoin = 'round';
    ctx.lineWidth = (isPreview ? Math.max(1.8, radius * 0.08) : 2.5) * 2;
    ctx.strokeStyle = opts.slowTimer > 0 ? '#7dd3fc' : opts.poisonTimer > 0 ? '#84cc16' : '#0f172a';
    ctx.stroke();
  }
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.save();
  traceShapePath(ctx, shape, dims, scale, -1, chomp);
  ctx.clip();
  if (shape === 'poly') {
    if (typeof opts.patternFn === 'function') {
      ctx.rotate(-angle);
      opts.patternFn(ctx, 0, 0, 44 * scale);
    }
  } else {
    drawCustomBodyPattern(ctx, def, dims, scale, state, opts);
  }
  ctx.restore();

  // 4. Glossy highlight inside silhouette
  ctx.save();
  traceShapePath(ctx, shape, dims, scale, -1.5, chomp);
  ctx.clip();
  ctx.beginPath();
  ctx.ellipse(-radius * 0.22, -radius * 0.3, radius * 0.42, radius * 0.18, -0.45, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.fill();
  ctx.restore();

  // Unclipped Nepalrawr jaw teeth (inside open V-notch, before border/flash)
  if (def.id === 'nepal') {
    drawNepalTeeth(ctx, dims, scale, chomp);
  }

  // 5. Hit flash
  if (opts.flashTimer > 0) {
    traceShapePath(ctx, shape, dims, scale, 0, chomp);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fill();
  }

  // 6. Crisp silhouette border
  ctx.lineJoin = 'round';
  ctx.lineWidth = isPreview ? Math.max(1.8, radius * 0.08) : 2.5;
  ctx.strokeStyle = opts.slowTimer > 0
    ? '#7dd3fc'
    : opts.poisonTimer > 0
    ? '#84cc16'
    : '#0f172a';
  if (shape !== 'poly') {
    traceShapePath(ctx, shape, dims, scale, 0, chomp);
    ctx.stroke();
  }

  // 7. Stun chain overlay
  if (opts.stunTimer > 0) {
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = isPreview ? Math.max(1.6, radius * 0.075) : 3;
    ctx.setLineDash([5, 4]);
    traceShapePath(ctx, shape, dims, scale, isPreview ? Math.max(2.6, radius * 0.13) : 6, chomp);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 8a. Mastery silhouette ring
  if (mLv >= 1) {
    const ringColors = ['', '#d97706', '#e2e8f0', '#facc15', '#e879f9', '#2dd4bf'];
    ctx.save();
    ctx.strokeStyle = ringColors[Math.min(5, mLv)];
    ctx.lineWidth = mLv >= 4 ? (isPreview ? 2.2 : 3) : (isPreview ? 1.8 : 2);
    if (mLv >= 4) {
      ctx.shadowColor = ringColors[Math.min(5, mLv)];
      ctx.shadowBlur = mLv === 5 ? (isPreview ? 6 : 12) : (isPreview ? 4 : 8);
    }
    traceShapePath(ctx, shape, dims, scale, isPreview ? Math.max(1.4, radius * 0.05) : Math.max(2, radius * 0.05), chomp);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore(); // undo translate/rotate

  // 8b. Mastery Lv 5 motes & Lv 3+ crown in upright world space
  if (mLv >= 5) {
    const extR = getMaxExtentRadius(shape, dims, scale) + (isPreview ? Math.max(3.5, radius * 0.16) : 8);
    const moteR = isPreview ? Math.max(1.6, radius * 0.065) : Math.max(2, radius * 0.07);
    for (let i = 0; i < 4; i++) {
      const a = time * 2.2 + (i * Math.PI) / 2;
      ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#2dd4bf';
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * extR, y + Math.sin(a) * extR, moteR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (mLv >= 3) {
    const topExt = getWorldTopExtent(shape, dims, scale, angle);
    const cw = isPreview ? Math.max(8, radius * 0.40) : Math.max(12, radius * 0.44);
    const ch = isPreview ? Math.max(5, radius * 0.21) : Math.max(7, radius * 0.24);
    const cy = y - topExt - (isPreview ? Math.max(2.5, radius * 0.10) : Math.max(5, radius * 0.14));
    ctx.fillStyle = mLv === 5 ? '#2dd4bf' : mLv === 4 ? '#f0abfc' : '#facc15';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = isPreview ? 1.4 : 1.6;
    ctx.beginPath();
    ctx.moveTo(x - cw * 0.5, cy);
    ctx.lineTo(x - cw * 0.5, cy - ch * 0.85);
    ctx.lineTo(x - cw * 0.18, cy - ch * 0.35);
    ctx.lineTo(x, cy - ch);
    ctx.lineTo(x + cw * 0.18, cy - ch * 0.35);
    ctx.lineTo(x + cw * 0.5, cy - ch * 0.85);
    ctx.lineTo(x + cw * 0.5, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawCountryBallPattern(ctx, def, x, y, r, opts = {}) {
  switch (def.id) {
    case 'poland': {
      // Classic Polandball: upside-down red on top, white on bottom!
      ctx.fillStyle = '#dc143c';
      ctx.fillRect(x - r, y - r, r * 2, r);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - r, y, r * 2, r);
      drawCountryEyes(ctx, x, y, r, {
        spread: 0.28,
        eyeY: -0.06,
        eyeR: 0.15,
        wide: true,
      });
      break;
    }

    case 'uk': {
      // Union Jack
      ctx.fillStyle = '#012169';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);

      // White diagonal saltire
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = r * 0.32;
      ctx.beginPath();
      ctx.moveTo(x - r * 1.1, y - r * 1.1);
      ctx.lineTo(x + r * 1.1, y + r * 1.1);
      ctx.moveTo(x + r * 1.1, y - r * 1.1);
      ctx.lineTo(x - r * 1.1, y + r * 1.1);
      ctx.stroke();

      // Red diagonal St Patrick's saltire
      ctx.strokeStyle = '#c8102e';
      ctx.lineWidth = r * 0.14;
      ctx.beginPath();
      ctx.moveTo(x - r * 1.1, y - r * 1.1);
      ctx.lineTo(x + r * 1.1, y + r * 1.1);
      ctx.moveTo(x + r * 1.1, y - r * 1.1);
      ctx.lineTo(x - r * 1.1, y + r * 1.1);
      ctx.stroke();

      // White fimbriation + Red St George cross
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - r * 0.24, y - r, r * 0.48, r * 2);
      ctx.fillRect(x - r, y - r * 0.24, r * 2, r * 0.48);
      ctx.fillStyle = '#c8102e';
      ctx.fillRect(x - r * 0.14, y - r, r * 0.28, r * 2);
      ctx.fillRect(x - r, y - r * 0.14, r * 2, r * 0.28);

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.28,
        eyeY: -0.06,
        eyeR: 0.135,
        browTilt: 0.1,
      });
      break;
    }

    case 'france': {
      // Blue / White / Red vertical tricolor
      ctx.fillStyle = '#0055a4';
      ctx.fillRect(x - r, y - r, r * 0.68, r * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x - r * 0.32, y - r, r * 0.64, r * 2);
      ctx.fillStyle = '#ef4135';
      ctx.fillRect(x + r * 0.32, y - r, r * 0.68, r * 2);

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.27,
        eyeY: -0.1,
        eyeR: 0.135,
        browTilt: 0.14,
      });
      drawDapperMustache(ctx, x, y + r * 0.2, r, '#0f172a');
      break;
    }

    case 'japan': {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      // Crimson Hinomaru sun disc
      ctx.fillStyle = '#bc002d';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.46, 0, Math.PI * 2);
      ctx.fill();
      // Subtle headband ribbon tie
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(x - r, y - r * 0.46, r * 2, r * 0.11);
      // Determined Iaijutsu warrior eyes
      drawCountryEyes(ctx, x, y, r, {
        spread: 0.27,
        eyeY: -0.08,
        eyeR: 0.13,
        angry: true,
      });
      break;
    }

    case 'brazil': {
      ctx.fillStyle = '#009c3b';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      // Yellow diamond
      ctx.fillStyle = '#ffdf00';
      ctx.beginPath();
      ctx.moveTo(x, y - r * 0.72);
      ctx.lineTo(x + r * 0.78, y);
      ctx.lineTo(x, y + r * 0.72);
      ctx.lineTo(x - r * 0.78, y);
      ctx.closePath();
      ctx.fill();
      // Blue celestial sphere
      ctx.fillStyle = '#002776';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      // White curved ORDEM band
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.arc(x, y + r * 0.25, r * 0.42, Math.PI * 1.22, Math.PI * 1.78);
      ctx.stroke();

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.28,
        eyeY: -0.1,
        eyeR: 0.135,
      });
      break;
    }

    case 'canada': {
      ctx.fillStyle = '#d80621';
      ctx.fillRect(x - r, y - r, r * 0.56, r * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - r * 0.44, y - r, r * 0.88, r * 2);
      ctx.fillStyle = '#d80621';
      ctx.fillRect(x + r * 0.44, y - r, r * 0.56, r * 2);

      // 11-point Maple Leaf in center
      ctx.fillStyle = '#d80621';
      drawMapleLeaf(ctx, x, y + r * 0.04, r * 0.38);
      ctx.fill();

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.28,
        eyeY: -0.12,
        eyeR: 0.135,
      });
      break;
    }

    case 'italy': {
      ctx.fillStyle = '#009246';
      ctx.fillRect(x - r, y - r, r * 0.68, r * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x - r * 0.32, y - r, r * 0.64, r * 2);
      ctx.fillStyle = '#ce2b37';
      ctx.fillRect(x + r * 0.32, y - r, r * 0.68, r * 2);

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.27,
        eyeY: -0.1,
        eyeR: 0.135,
      });
      drawDapperMustache(ctx, x, y + r * 0.2, r, '#451a03');
      break;
    }

    case 'southkorea': {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);

      const beat = opts.state?.beatPhase || 0;
      const pulse = 0.5 + 0.5 * Math.sin(beat * 2);
      if (opts.state?.beatPhase != null) {
        ctx.strokeStyle = `rgba(236, 72, 153, ${(0.28 + 0.35 * pulse).toFixed(2)})`;
        ctx.lineWidth = Math.max(2, r * 0.08);
        ctx.beginPath();
        ctx.arc(x, y, r * (0.48 + 0.08 * pulse), 0, Math.PI * 2);
        ctx.stroke();
      }

      // Taegeuk red/blue yin-yang
      const tr = r * 0.34;
      ctx.fillStyle = '#cd2e3a';
      ctx.beginPath();
      ctx.arc(x, y, tr, Math.PI, 0);
      ctx.arc(x + tr * 0.5, y, tr * 0.5, 0, Math.PI);
      ctx.arc(x - tr * 0.5, y, tr * 0.5, 0, Math.PI, true);
      ctx.fill();

      ctx.fillStyle = '#0047a0';
      ctx.beginPath();
      ctx.arc(x, y, tr, 0, Math.PI);
      ctx.arc(x - tr * 0.5, y, tr * 0.5, Math.PI, 0);
      ctx.arc(x + tr * 0.5, y, tr * 0.5, Math.PI, 0, true);
      ctx.fill();

      // 4 black trigrams
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.5, r * 0.055);
      const corners = [
        [-0.56, -0.5, -0.78],
        [0.56, -0.5, 0.78],
        [-0.56, 0.5, 0.78],
        [0.56, 0.5, -0.78],
      ];
      for (const [cx, cy, ang] of corners) {
        ctx.save();
        ctx.translate(x + cx * r, y + cy * r);
        ctx.rotate(ang);
        for (let b = -1; b <= 1; b++) {
          ctx.beginPath();
          ctx.moveTo(-r * 0.14, b * r * 0.075);
          ctx.lineTo(r * 0.14, b * r * 0.075);
          ctx.stroke();
        }
        ctx.restore();
      }

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.28,
        eyeY: -0.1,
        eyeR: 0.13,
      });
      break;
    }

    case 'india': {
      ctx.fillStyle = '#ff9933';
      ctx.fillRect(x - r, y - r, r * 2, r * 0.68);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - r, y - r * 0.32, r * 2, r * 0.64);
      ctx.fillStyle = '#138808';
      ctx.fillRect(x - r, y + r * 0.32, r * 2, r * 0.68);

      // 24-spoke Ashoka Chakra
      const cr = r * 0.28;
      ctx.strokeStyle = '#000080';
      ctx.lineWidth = Math.max(1.4, r * 0.055);
      ctx.beginPath();
      ctx.arc(x, y, cr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = Math.max(0.8, r * 0.024);
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI * 2) / 24;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * cr, y + Math.sin(a) * cr);
        ctx.stroke();
      }

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.28,
        eyeY: -0.12,
        eyeR: 0.13,
      });
      break;
    }

    case 'mexico': {
      ctx.fillStyle = '#006847';
      ctx.fillRect(x - r, y - r, r * 0.68, r * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x - r * 0.32, y - r, r * 0.64, r * 2);
      ctx.fillStyle = '#ce1126';
      ctx.fillRect(x + r * 0.32, y - r, r * 0.68, r * 2);

      // Coat of arms emblem (cactus + golden eagle crest)
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(x, y + r * 0.16, r * 0.14, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.arc(x, y + r * 0.04, r * 0.12, 0, Math.PI * 2);
      ctx.fill();

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.28,
        eyeY: -0.12,
        eyeR: 0.135,
      });
      break;
    }

    case 'greece': {
      // 9 alternating blue/white stripes
      const stripeH = (r * 2) / 9;
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#0d5eaf' : '#ffffff';
        ctx.fillRect(x - r, y - r + i * stripeH, r * 2, stripeH + 0.6);
      }
      // Upper-left blue canton with white cross
      const cw = r * 1.02;
      const ch = stripeH * 5;
      ctx.fillStyle = '#0d5eaf';
      ctx.fillRect(x - r, y - r, cw, ch);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - r + cw * 0.4, y - r, cw * 0.2, ch);
      ctx.fillRect(x - r, y - r + ch * 0.4, cw, ch * 0.2);

      drawCountryEyes(ctx, x, y, r, {
        spread: 0.28,
        eyeY: -0.04,
        eyeR: 0.135,
        angry: true,
      });
      break;
    }

    default:
      break;
  }
}

export function drawCountryBallAccessory(ctx, def, x, y, r, opts = {}) {
  const id = def.id;
  if (id === 'uk') {
    // Classic black Top Hat (<= y - 1.28r) + Golden Monocle
    ctx.save();
    ctx.translate(x, y - r * 0.84);
    ctx.rotate(-0.1);
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = Math.max(1.4, r * 0.05);
    // Brim
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.72, r * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Crown
    ctx.beginPath();
    ctx.roundRect(-r * 0.42, -r * 0.44, r * 0.84, r * 0.44, 3);
    ctx.fill();
    ctx.stroke();
    // Red ribbon
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(-r * 0.41, -r * 0.14, r * 0.82, r * 0.1);
    ctx.restore();

    // Monocle on right eye
    ctx.save();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(1.5, r * 0.055);
    ctx.beginPath();
    ctx.arc(x + r * 0.28, y - r * 0.06, r * 0.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = Math.max(1, r * 0.03);
    ctx.beginPath();
    ctx.moveTo(x + r * 0.46, y - r * 0.04);
    ctx.quadraticCurveTo(x + r * 0.56, y + r * 0.25, x + r * 0.36, y + r * 0.46);
    ctx.stroke();
    ctx.restore();
    return 0.34 * r;
  }

  if (id === 'france') {
    // Dark navy tilted French Beret (<= y - 1.18r)
    ctx.save();
    ctx.translate(x - r * 0.08, y - r * 0.88);
    ctx.rotate(-0.18);
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = Math.max(1.4, r * 0.05);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.68, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Beret stem
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.2);
    ctx.lineTo(r * 0.04, -r * 0.3);
    ctx.stroke();
    ctx.restore();
    return 0.26 * r;
  }

  if (id === 'italy') {
    // Puffy white Chef Toque (<= y - 1.28r)
    ctx.save();
    ctx.translate(x, y - r * 0.82);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1.3, r * 0.048);
    ctx.beginPath();
    ctx.arc(-r * 0.24, -r * 0.24, r * 0.22, 0, Math.PI * 2);
    ctx.arc(0, -r * 0.28, r * 0.24, 0, Math.PI * 2);
    ctx.arc(r * 0.24, -r * 0.24, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(-r * 0.42, -r * 0.2, r * 0.84, r * 0.24, 3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return 0.36 * r;
  }

  if (id === 'mexico') {
    // Wide festive golden straw Sombrero (<= x ± 1.20r, y - 1.24r)
    ctx.save();
    ctx.translate(x, y - r * 0.78);
    ctx.fillStyle = '#eab308';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = Math.max(1.4, r * 0.05);
    // Wide brim
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.16, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Red/green festive trim on brim
    ctx.strokeStyle = '#ce1126';
    ctx.lineWidth = Math.max(1.2, r * 0.04);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.92, r * 0.14, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Tall crown
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = Math.max(1.4, r * 0.05);
    ctx.beginPath();
    ctx.moveTo(-r * 0.38, -r * 0.04);
    ctx.quadraticCurveTo(-r * 0.26, -r * 0.48, 0, -r * 0.46);
    ctx.quadraticCurveTo(r * 0.26, -r * 0.48, r * 0.38, -r * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#006847';
    ctx.fillRect(-r * 0.35, -r * 0.14, r * 0.7, r * 0.08);
    ctx.restore();
    return 0.34 * r;
  }

  if (id === 'greece') {
    // Bronze Spartan Corinthian helmet + crimson horsehair crest (<= y - 1.32r)
    ctx.save();
    ctx.translate(x, y - r * 0.06);
    // Crimson plume crest
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = Math.max(1.2, r * 0.045);
    ctx.beginPath();
    ctx.arc(0, -r * 0.90, r * 0.35, Math.PI, 0);
    ctx.lineTo(r * 0.25, -r * 0.74);
    ctx.lineTo(-r * 0.25, -r * 0.74);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bronze helmet dome & nose guard
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = Math.max(1.4, r * 0.05);
    ctx.beginPath();
    ctx.arc(0, -r * 0.34, r * 0.74, Math.PI * 1.08, Math.PI * -0.08);
    ctx.lineTo(r * 0.56, -r * 0.16);
    ctx.lineTo(r * 0.11, -r * 0.22);
    ctx.lineTo(0, -r * 0.02);
    ctx.lineTo(-r * 0.11, -r * 0.22);
    ctx.lineTo(-r * 0.56, -r * 0.16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold brow trim
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(1.1, r * 0.035);
    ctx.beginPath();
    ctx.moveTo(-r * 0.54, -r * 0.20);
    ctx.lineTo(-r * 0.11, -r * 0.25);
    ctx.lineTo(0, -r * 0.08);
    ctx.lineTo(r * 0.11, -r * 0.25);
    ctx.lineTo(r * 0.54, -r * 0.20);
    ctx.stroke();
    ctx.restore();
    return 0.36 * r;
  }

  return 0;
}
