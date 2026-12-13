import { renderArena } from '../render/arenaRenderer.js';
import { drawBallBody } from '../render/ballArt.js';
import { getBallDef } from '../sim/balls.js';
import { getRelicDef } from '../sim/gauntlet.js';

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function wrapTextLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${line} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

function easeOutBack(t) {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function teamHpInfo(sim, owner, teamIds) {
  const live = sim.balls.filter((b) => b.owner === owner && b.hp > 0);
  const all = sim.balls.filter((b) => b.owner === owner);
  const fallbackMax = teamIds.reduce((s, id) => s + getBallDef(id).hp, 0);
  const hp = live.reduce((s, b) => s + b.hp, 0);
  const maxHp = Math.max(1, all.reduce((s, b) => s + b.maxHp, 0) || fallbackMax);
  return { hp, maxHp };
}

function teamDisplayName(teamIds) {
  if (teamIds.length === 1) return getBallDef(teamIds[0]).name;
  return teamIds.map((id) => getBallDef(id).name.replace(/\s+Ball$/i, '')).join(' + ');
}

export function getLayoutDimensions(aspect = '9:16') {
  if (aspect === '16:9') return { width: 1920, height: 1080, aspect: '16:9' };
  if (aspect === '1:1') return { width: 1080, height: 1080, aspect: '1:1' };
  return { width: 1080, height: 1920, aspect: '9:16' };
}

export class BroadcastCompositor {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = opts.willReadFrequently
      ? canvas.getContext('2d', { willReadFrequently: true })
      : canvas.getContext('2d');
    const dims = getLayoutDimensions(opts.aspect || '9:16');
    this.width = dims.width;
    this.height = dims.height;
    this.aspect = dims.aspect;
    this.canvas.width = this.width;
    this.canvas.height = this.height;

    this.arenaPx = this.aspect === '9:16' ? 980 : this.aspect === '16:9' ? 880 : 720;
    this.arenaCanvas = document.createElement('canvas');
    this.arenaCanvas.width = this.arenaPx;
    this.arenaCanvas.height = this.arenaPx;
    this.arenaCtx = this.arenaCanvas.getContext('2d');

    // Pre-render static full-frame backdrop gradients once for fast headless frame streaming
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = this.width;
    this.bgCanvas.height = this.height;
    const bctx = this.bgCanvas.getContext('2d');
    const W = this.width;
    const H = this.height;
    const bg = bctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#050814');
    bg.addColorStop(0.5, '#0b1224');
    bg.addColorStop(1, '#060a16');
    bctx.fillStyle = bg;
    bctx.fillRect(0, 0, W, H);

    const g1 = bctx.createRadialGradient(W * 0.14, H * 0.15, 20, W * 0.14, H * 0.15, W * 0.65);
    g1.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
    g1.addColorStop(1, 'rgba(56, 189, 248, 0)');
    bctx.fillStyle = g1;
    bctx.fillRect(0, 0, W, H);

    const g2 = bctx.createRadialGradient(W * 0.86, H * 0.15, 20, W * 0.86, H * 0.15, W * 0.65);
    g2.addColorStop(0, 'rgba(244, 63, 94, 0.22)');
    g2.addColorStop(1, 'rgba(244, 63, 94, 0)');
    bctx.fillStyle = g2;
    bctx.fillRect(0, 0, W, H);

    this.smoothHp = { 1: 100, 2: 100 };
    this.trailHp = { 1: 100, 2: 100 };
  }

  resetHp(max1, max2) {
    this.smoothHp = { 1: max1, 2: max2 };
    this.trailHp = { 1: max1, 2: max2 };
  }

  stepHpTrackers(sim, team1, team2) {
    const hp1 = teamHpInfo(sim, 1, team1);
    const hp2 = teamHpInfo(sim, 2, team2);
    this.smoothHp[1] += (hp1.hp - this.smoothHp[1]) * 0.35;
    this.smoothHp[2] += (hp2.hp - this.smoothHp[2]) * 0.35;
    this.trailHp[1] = Math.max(hp1.hp, this.trailHp[1] - 0.55);
    this.trailHp[2] = Math.max(hp2.hp, this.trailHp[2] - 0.55);
    return { hp1, hp2 };
  }

  drawBackdrop(d1, d2, sim, videoT) {
    const ctx = this.ctx;
    const { width: W, height: H } = this;
    ctx.drawImage(this.bgCanvas, 0, 0);

    if (sim.suddenDeathActive) {
      const pulse = 0.08 + 0.06 * Math.sin(videoT * 7.5);
      ctx.fillStyle = `rgba(244, 63, 94, ${pulse})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  drawFighterCard(x, y, w, h, owner, teamIds, hpNow, trailHp, maxHp, sim, videoT) {
    const ctx = this.ctx;
    const isBlue = owner === 1;
    const accent = isBlue ? '#38bdf8' : '#fb7185';
    const def = getBallDef(teamIds[0]);
    const liveBall = sim.balls.find((b) => b.owner === owner && b.hp > 0);
    const stage = liveBall?.state?.stage || 1;

    ctx.save();
    roundRectPath(ctx, x, y, w, h, 24);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = isBlue ? 'rgba(56, 189, 248, 0.5)' : 'rgba(251, 113, 133, 0.5)';
    ctx.stroke();

    // Portrait (fit strictly above HP bar at barY = y + h - 42)
    const availH = Math.max(48, h - 50);
    const portraitR = Math.min(36, Math.floor(availH * 0.33));
    const px = isBlue ? x + 22 + portraitR : x + w - 22 - portraitR;
    const py = y + 6 + availH * 0.50;
    drawBallBody(ctx, def, px, py, portraitR, {
      owner,
      time: videoT,
      stage,
      isPreview: true,
    });

    // Name + rarity
    const textX = isBlue ? px + portraitR + 18 : px - portraitR - 18;
    const maxNameW = Math.max(120, w - (portraitR * 2 + 58));
    ctx.textAlign = isBlue ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '900 28px "Fredoka", "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(teamDisplayName(teamIds), textX, y + 40, maxNameW);

    ctx.font = '700 17px "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = accent;
    const tag =
      def.id === 'verity' && stage > 1
        ? `STAGE ${stage} • ${stage === 3 ? '40 DMG!' : '10 DMG'}`
        : `${def.rarity.toUpperCase()} • ${def.archetype.toUpperCase()}`;
    ctx.fillText(tag, textX, y + 72, maxNameW);

    // HP Bar + trailing damage drain bar
    const barX = x + 22;
    const barY = y + h - 42;
    const barW = w - 44;
    const barH = 22;
    roundRectPath(ctx, barX, barY, barW, barH, 11);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
    ctx.fill();

    const trailFrac = Math.max(0, Math.min(1, trailHp / maxHp));
    const curFrac = Math.max(0, Math.min(1, hpNow / maxHp));

    if (trailFrac > 0.005) {
      const tw = barW * trailFrac;
      roundRectPath(ctx, isBlue ? barX : barX + (barW - tw), barY, tw, barH, 11);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fill();
    }
    if (curFrac > 0.005) {
      const cw = barW * curFrac;
      const fillGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      if (isBlue) {
        fillGrad.addColorStop(0, '#0284c7');
        fillGrad.addColorStop(1, '#38bdf8');
      } else {
        fillGrad.addColorStop(0, '#fb7185');
        fillGrad.addColorStop(1, '#e11d48');
      }
      roundRectPath(ctx, isBlue ? barX : barX + (barW - cw), barY, cw, barH, 11);
      ctx.fillStyle = fillGrad;
      ctx.fill();
    }

    // Crisp HP numbers
    ctx.font = '900 16px "DejaVu Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#020617';
    const hpStr = `${Math.max(0, Math.ceil(hpNow))} / ${Math.ceil(maxHp)} HP`;
    ctx.strokeText(hpStr, barX + barW * 0.5, barY + barH * 0.5 + 0.5);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(hpStr, barX + barW * 0.5, barY + barH * 0.5 + 0.5);

    ctx.restore();
  }

  drawTopScoreboard(sim, meta, videoT) {
    const ctx = this.ctx;
    const { width: W } = this;
    const { team1, team2 } = meta;

    const hp1 = teamHpInfo(sim, 1, team1);
    const hp2 = teamHpInfo(sim, 2, team2);
    this.smoothHp[1] += (hp1.hp - this.smoothHp[1]) * 0.35;
    this.smoothHp[2] += (hp2.hp - this.smoothHp[2]) * 0.35;
    this.trailHp[1] = Math.max(hp1.hp, this.trailHp[1] - 0.55);
    this.trailHp[2] = Math.max(hp2.hp, this.trailHp[2] - 0.55);

    // Top brand ribbon (pure broadcast graphic, zero buttons)
    const topY = this.aspect === '9:16' ? 48 : 20;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 22px "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('BALLSWAR  •  ARENA HIGHLIGHT', W * 0.5, topY + 14);
    ctx.restore();

    const cardY = this.aspect === '9:16' ? 98 : 54;
    const cardH = this.aspect === '9:16' ? 156 : 126;
    const padX = this.aspect === '9:16' ? 40 : 36;
    const centerW = 128;
    const cardW = (W - padX * 2 - centerW) * 0.5;

    this.drawFighterCard(padX, cardY, cardW, cardH, 1, team1, hp1.hp, this.trailHp[1], hp1.maxHp, sim, videoT);
    this.drawFighterCard(
      W - padX - cardW,
      cardY,
      cardW,
      cardH,
      2,
      team2,
      hp2.hp,
      this.trailHp[2],
      hp2.maxHp,
      sim,
      videoT
    );

    // Center VS badge + Match Clock
    const cx = W * 0.5;
    const cy = cardY + cardH * 0.42;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 40, 0, Math.PI * 2);
    ctx.fillStyle = sim.suddenDeathActive ? '#9f1239' : '#1e293b';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = sim.suddenDeathActive ? '#fb7185' : '#fbbf24';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 30px "Fredoka", "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText('VS', cx, cy + 1);

    const sec = Math.floor(sim.roundTime || 0);
    const clockTxt = sim.suddenDeathActive
      ? 'SUDDEN DEATH'
      : `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    ctx.font = '900 18px "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = sim.suddenDeathActive ? '#fb7185' : '#cbd5e1';
    ctx.fillText(clockTxt, cx, cardY + cardH - 16);
    ctx.restore();

    // Active modifiers ribbon (if any relics configured)
    const r1 = sim.teamRelics?.[1] || [];
    const r2 = sim.teamRelics?.[2] || [];
    if ((r1.length || r2.length) && this.aspect === '9:16') {
      const modY = cardY + cardH + 26;
      ctx.save();
      ctx.font = '800 18px "DejaVu Sans", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      if (r1.length) {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#7dd3fc';
        const txt = r1.map((id) => {
          const d = getRelicDef(id);
          return d ? `${d.icon} ${d.name}` : id;
        }).join(' • ');
        ctx.fillText(`BLUE: ${txt}`, padX, modY);
      }
      if (r2.length) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#fda4af';
        const txt = r2.map((id) => {
          const d = getRelicDef(id);
          return d ? `${d.icon} ${d.name}` : id;
        }).join(' • ');
        ctx.fillText(`RED: ${txt}`, W - padX, modY);
      }
      ctx.restore();
    }
  }

  drawCaptionBox(caption, videoT, boxRect) {
    if (!caption || !caption.text) return;
    const ctx = this.ctx;
    const { x, y, w, h } = boxRect;
    const age = Math.max(0, videoT - caption.startT);
    const pop = age < 0.22 ? 0.84 + 0.16 * easeOutBack(age / 0.22) : 1;
    const fadeOut = caption.endT - videoT < 0.14 ? Math.max(0, (caption.endT - videoT) / 0.14) : 1;

    ctx.save();
    ctx.globalAlpha = fadeOut;
    ctx.translate(x + w * 0.5, y + h * 0.5);
    ctx.scale(pop, pop);
    ctx.translate(-(x + w * 0.5), -(y + h * 0.5));

    // Glass card
    roundRectPath(ctx, x, y, w, h, 28);
    ctx.fillStyle = 'rgba(9, 14, 28, 0.90)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = caption.accent || '#38bdf8';
    ctx.stroke();

    // Accent bar on left
    roundRectPath(ctx, x + 16, y + 22, 10, h - 44, 5);
    ctx.fillStyle = caption.accent || '#38bdf8';
    ctx.fill();

    // Main bold caption text (auto-wrapped)
    const innerW = w - 84;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px "Fredoka", "DejaVu Sans", system-ui, sans-serif';
    let mainLines = wrapTextLines(ctx, caption.text, innerW);
    if (mainLines.length > 2) {
      ctx.font = '900 36px "Fredoka", "DejaVu Sans", system-ui, sans-serif';
      mainLines = wrapTextLines(ctx, caption.text, innerW).slice(0, 2);
    }

    const hasSub = Boolean(caption.subtext);
    const lineH = mainLines.length > 1 ? 50 : 54;
    const blockH = mainLines.length * lineH + (hasSub ? 44 : 0);
    let curY = y + (h - blockH) * 0.5 + lineH * 0.5;

    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#020617';
    for (const line of mainLines) {
      ctx.strokeText(line, x + w * 0.5 + 6, curY);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line, x + w * 0.5 + 6, curY);
      curY += lineH;
    }

    if (hasSub) {
      ctx.font = '700 26px "DejaVu Sans", system-ui, sans-serif';
      const subLines = wrapTextLines(ctx, caption.subtext, innerW).slice(0, 2);
      ctx.fillStyle = '#cbd5e1';
      let sy = curY + 8;
      for (const sl of subLines) {
        ctx.fillText(sl, x + w * 0.5 + 6, sy);
        sy += 32;
      }
    }

    ctx.restore();
  }

  drawIntroOverlay(meta, progress, arenaRect) {
    const ctx = this.ctx;
    const alpha = progress < 0.72 ? 1 : Math.max(0, (1 - progress) / 0.28);
    const scale = 0.85 + 0.15 * easeOutBack(Math.min(1, progress / 0.45));
    const cx = arenaRect.x + arenaRect.size * 0.5;
    const cy = arenaRect.y + arenaRect.size * 0.5;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    roundRectPath(ctx, -360, -88, 720, 176, 30);
    ctx.fillStyle = 'rgba(6, 10, 22, 0.88)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 42px "Fredoka", "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText(
      `${teamDisplayName(meta.team1).replace(/\s+Ball$/i, '').toUpperCase()}  VS  ${teamDisplayName(meta.team2).replace(/\s+Ball$/i, '').toUpperCase()}`,
      0,
      -20,
      660
    );

    ctx.font = '900 32px "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('FIGHT!', 0, 38);
    ctx.restore();
  }

  drawVictoryOverlay(sim, meta, winner, winnerHp, progress, arenaRect, videoT) {
    const ctx = this.ctx;
    const scale = 0.82 + 0.18 * easeOutBack(Math.min(1, progress / 0.3));
    const cx = arenaRect.x + arenaRect.size * 0.5;
    const cy = arenaRect.y + arenaRect.size * 0.5;
    const winIds = winner === 1 ? meta.team1 : meta.team2;
    const winDef = getBallDef(winIds[0]);
    const liveWin = sim.balls.find((b) => b.owner === winner && b.hp > 0);
    const winStage = liveWin?.state?.stage || 1;
    const accent = winner === 1 ? '#38bdf8' : '#fb7185';

    ctx.save();
    // Subtle darken scrim over arena
    ctx.fillStyle = `rgba(2, 6, 23, ${Math.min(0.56, progress * 1.4)})`;
    roundRectPath(ctx, arenaRect.x, arenaRect.y, arenaRect.size, arenaRect.size, 26);
    ctx.fill();

    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    roundRectPath(ctx, -340, -155, 680, 310, 32);
    ctx.fillStyle = 'rgba(9, 14, 28, 0.94)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = accent;
    ctx.stroke();

    drawBallBody(ctx, winDef, 0, -68, 56, { owner: winner, time: videoT, stage: winStage, isPreview: true });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 24px "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText('🏆  KNOCKOUT VICTORY  🏆', 0, 14);

    ctx.font = '900 44px "Fredoka", "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${teamDisplayName(winIds).toUpperCase()} WINS!`, 0, 66, 620);

    ctx.font = '800 24px "DejaVu Sans", system-ui, sans-serif';
    ctx.fillStyle = accent;
    ctx.fillText(`${winnerHp} HP REMAINING`, 0, 114);
    ctx.restore();
  }

  renderFrame(sim, frameInfo, meta, activeCaption) {
    const ctx = this.ctx;
    const { width: W, height: H } = this;
    const d1 = getBallDef(meta.team1[0]);
    const d2 = getBallDef(meta.team2[0]);

    // 1. Backdrop
    this.drawBackdrop(d1, d2, sim, frameInfo.videoT);

    // 2. Render pure game arena onto square offscreen canvas (ZERO buttons)
    renderArena(this.arenaCtx, sim, {
      arenaTheme: meta.theme || 'classic',
      ballTrail: meta.trail || 'default',
      localOwner: 1,
    });

    // 3. Layout coordinates
    let arenaRect;
    let captionRect;
    if (this.aspect === '9:16') {
      this.drawTopScoreboard(sim, meta, frameInfo.videoT);
      const ax = (W - this.arenaPx) * 0.5;
      const ay = 336;
      arenaRect = { x: ax, y: ay, size: this.arenaPx };
      const capH = 290;
      const zoneTop = ay + this.arenaPx;
      const capY = zoneTop + Math.round((H - zoneTop - capH) * 0.42);
      captionRect = { x: 48, y: capY, w: W - 96, h: capH };
    } else if (this.aspect === '16:9') {
      this.drawTopScoreboard(sim, meta, frameInfo.videoT);
      const ax = 46;
      const ay = 192;
      arenaRect = { x: ax, y: ay, size: 840 };
      captionRect = { x: ax + 880, y: 310, w: W - (ax + 880) - 46, h: 360 };
    } else {
      this.drawTopScoreboard(sim, meta, frameInfo.videoT);
      const ax = (W - 680) * 0.5;
      const ay = 196;
      arenaRect = { x: ax, y: ay, size: 680 };
      captionRect = { x: 40, y: ay + 698, w: W - 80, h: H - (ay + 716) };
    }

    // 4. Outer arena glow + rounded clip blit (layered strokes avoid expensive full-arena shadowBlur)
    ctx.save();
    roundRectPath(ctx, arenaRect.x, arenaRect.y, arenaRect.size, arenaRect.size, 26);
    ctx.lineWidth = 24;
    ctx.strokeStyle = sim.suddenDeathActive ? 'rgba(244, 63, 94, 0.16)' : 'rgba(56, 189, 248, 0.12)';
    ctx.stroke();
    ctx.lineWidth = 11;
    ctx.strokeStyle = sim.suddenDeathActive ? 'rgba(244, 63, 94, 0.28)' : 'rgba(56, 189, 248, 0.22)';
    ctx.stroke();
    ctx.fillStyle = '#090d16';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, arenaRect.x, arenaRect.y, arenaRect.size, arenaRect.size, 26);
    ctx.clip();
    ctx.drawImage(this.arenaCanvas, arenaRect.x, arenaRect.y, arenaRect.size, arenaRect.size);
    ctx.restore();

    // Crisp outer frame
    ctx.save();
    roundRectPath(ctx, arenaRect.x, arenaRect.y, arenaRect.size, arenaRect.size, 26);
    ctx.lineWidth = 4;
    ctx.strokeStyle =
      frameInfo.phase === 'slowmo'
        ? '#facc15'
        : sim.suddenDeathActive
        ? '#f43f5e'
        : 'rgba(56, 189, 248, 0.72)';
    ctx.stroke();
    ctx.restore();

    // Subtle slow-mo badge in arena top-right corner during climax
    if (frameInfo.phase === 'slowmo') {
      ctx.save();
      roundRectPath(ctx, arenaRect.x + arenaRect.size - 196, arenaRect.y + 18, 178, 40, 12);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.92)';
      ctx.fill();
      ctx.font = '900 19px "DejaVu Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#090d16';
      ctx.fillText('⚡ SLOW-MO', arenaRect.x + arenaRect.size - 107, arenaRect.y + 39);
      ctx.restore();
    }

    // Impact flash on KO freeze
    if (frameInfo.phase === 'ko_freeze' && frameInfo.koFlash > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${frameInfo.koFlash * 0.55})`;
      roundRectPath(ctx, arenaRect.x, arenaRect.y, arenaRect.size, arenaRect.size, 26);
      ctx.fill();
      ctx.restore();
    }

    if (frameInfo.phase === 'intro') {
      this.drawIntroOverlay(meta, frameInfo.introProgress || 0, arenaRect);
    } else if (frameInfo.phase === 'outro') {
      this.drawVictoryOverlay(
        sim,
        meta,
        meta.winner,
        meta.winnerHp,
        frameInfo.outroProgress || 0,
        arenaRect,
        frameInfo.videoT
      );
    }

    // 5. Play-by-play caption box (always cleanly outside the arena, zero buttons!)
    this.drawCaptionBox(activeCaption, frameInfo.videoT, captionRect);

    // 6. Subtle highlight progress bar along very bottom edge
    if (meta.totalVideoSec > 0) {
      const frac = Math.max(0, Math.min(1, frameInfo.videoT / meta.totalVideoSec));
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.fillRect(0, H - 8, W, 8);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, H - 8, W * frac, 8);
    }
  }
}
