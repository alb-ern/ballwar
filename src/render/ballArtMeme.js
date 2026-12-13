/**
 * Procedural & PNG emblem art for the 20 Meme & Pop-Culture Balls (#101 - #120).
 */
import { drawCountryBallPattern } from './ballArtCountry.js';

const hypergamyPng = typeof Image !== 'undefined' ? new Image() : null;
if (hypergamyPng) {
  hypergamyPng.src = './assets/hypergamy.png';
}

/**
 * Draws the 10-Women (left) -> Top-3-Men (right) Hypergamy Chart using ./assets/hypergamy.png
 * with an instant vector fallback of the same bipartite graph before the image finishes loading.
 */
export function drawHypergamyChart(ctx, x, y, size) {
  const half = size * 0.5;
  if (hypergamyPng && hypergamyPng.complete && hypergamyPng.naturalWidth > 0) {
    ctx.drawImage(hypergamyPng, x - half, y - half, size, size);
    return;
  }

  // Vector fallback: 10 pink women on left column -> all 10 connected to top 3 men on right column
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = Math.max(1.5, size * 0.045);
  ctx.beginPath();
  ctx.roundRect(x - half * 0.86, y - half * 0.86, size * 0.86, size * 0.86, size * 0.14);
  ctx.fill();
  ctx.stroke();

  const lx = x - half * 0.52;
  const rx = x + half * 0.52;
  const topY = y - half * 0.64;
  const stepY = (size * 0.64) / 9;
  const targets = [0, 0, 0, 0, 1, 1, 1, 2, 2, 2];

  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = Math.max(1, size * 0.025);
  for (let i = 0; i < 10; i++) {
    const wy = topY + i * stepY;
    const my = topY + targets[i] * stepY;
    ctx.beginPath();
    ctx.moveTo(lx, wy);
    ctx.lineTo(rx, my);
    ctx.stroke();
  }

  for (let i = 0; i < 10; i++) {
    const wy = topY + i * stepY;
    ctx.fillStyle = '#ec4899';
    ctx.beginPath();
    ctx.arc(lx, wy, Math.max(1.6, size * 0.036), 0, Math.PI * 2);
    ctx.fill();

    const my = topY + i * stepY;
    ctx.fillStyle = i < 3 ? '#38bdf8' : '#475569';
    ctx.beginPath();
    ctx.arc(rx, my, Math.max(1.6, size * (i < 3 ? 0.044 : 0.032)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawFourPointStar(ctx, cx, cy, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 - Math.PI / 2;
    const nextA = a + Math.PI / 2;
    const midA = a + Math.PI / 4;
    const px = cx + Math.cos(a) * outerR;
    const py = cy + Math.sin(a) * outerR;
    const mx = cx + Math.cos(midA) * innerR;
    const my = cy + Math.sin(midA) * innerR;
    const nx = cx + Math.cos(nextA) * outerR;
    const ny = cy + Math.sin(nextA) * outerR;
    if (i === 0) ctx.moveTo(px, py);
    ctx.quadraticCurveTo(mx, my, nx, ny);
  }
  ctx.closePath();
}

export function drawMemeBallPattern(ctx, def, x, y, r, opts = {}) {
  switch (def.id) {
    case 'hydrogenbomb': {
      ctx.fillStyle = '#0f172a';
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r * 0.62, a - 0.42, a + 0.42);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'coughingbaby': {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(x - r * 0.24, y - r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.arc(x + r * 0.24, y - r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(x - r * 0.28, y + r * 0.04, r * 0.07, 0, Math.PI * 2);
      ctx.arc(x + r * 0.28, y + r * 0.04, r * 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#991b1b';
      ctx.beginPath();
      ctx.arc(x, y + r * 0.22, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#bef264';
      ctx.beginPath();
      ctx.arc(x + r * 0.32, y + r * 0.26, r * 0.14, 0, Math.PI * 2);
      ctx.arc(x + r * 0.48, y + r * 0.16, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'pinata': {
      const cols = ['#ec4899', '#facc15', '#38bdf8', '#4ade80'];
      ctx.lineWidth = Math.max(3, r * 0.14);
      for (let i = 0; i < 4; i++) {
        const yy = y - r * 0.45 + i * r * 0.3;
        ctx.strokeStyle = cols[i];
        ctx.beginPath();
        ctx.moveTo(x - r * 0.65, yy);
        ctx.lineTo(x - r * 0.25, yy - r * 0.1);
        ctx.lineTo(x + r * 0.25, yy + r * 0.1);
        ctx.lineTo(x + r * 0.65, yy);
        ctx.stroke();
      }
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'claude': {
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = Math.max(2.5, r * 0.11);
      ctx.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const len = i % 2 === 0 ? r * 0.56 : r * 0.38;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r * 0.12, y + Math.sin(a) * r * 0.12);
        ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'hypergamy': {
      // 10 Women (left) -> Top 3 Men (right) Hypergamy Chart PNG
      drawHypergamyChart(ctx, x, y, r * 1.24);
      break;
    }

    case 'israel': {
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = Math.max(2.2, r * 0.08);
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
        const px = x + Math.cos(a) * r * 0.46;
        const py = y + Math.sin(a) * r * 0.46;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
        const px = x + Math.cos(a) * r * 0.46;
        const py = y + Math.sin(a) * r * 0.46;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(x - r * 0.62, y - r * 0.62, r * 1.24, r * 0.11);
      ctx.fillRect(x - r * 0.62, y + r * 0.51, r * 1.24, r * 0.11);
      break;
    }

    case 'nokia': {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(x - r * 0.34, y - r * 0.54, r * 0.68, r * 1.08);
      ctx.fillStyle = '#84cc16';
      ctx.fillRect(x - r * 0.25, y - r * 0.42, r * 0.5, r * 0.36);
      ctx.fillStyle = '#0f172a';
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          ctx.fillRect(
            x - r * 0.22 + col * r * 0.17,
            y + r * 0.06 + row * r * 0.14,
            r * 0.11,
            r * 0.08
          );
        }
      }
      break;
    }

    case 'lagswitch': {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = Math.max(2.2, r * 0.08);
      for (const rr of [0.24, 0.44, 0.62]) {
        ctx.beginPath();
        ctx.arc(x, y + r * 0.12, r * rr, -Math.PI * 0.78, -Math.PI * 0.22);
        ctx.stroke();
      }
      ctx.fillStyle = '#4ade80';
      ctx.font = `900 ${Math.max(9, Math.round(r * 0.32))}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('999ms', x, y + r * 0.34);
      break;
    }

    case 'impostor': {
      ctx.fillStyle = '#7dd3fc';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath();
      ctx.roundRect(x - r * 0.22, y - r * 0.28, r * 0.66, r * 0.4, r * 0.18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(x + r * 0.16, y - r * 0.16, r * 0.14, r * 0.07, -0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'banana': {
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = Math.max(4, r * 0.2);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x + r * 0.08, y - r * 0.06, r * 0.46, Math.PI * 0.22, Math.PI * 0.92);
      ctx.stroke();
      ctx.fillStyle = '#713f12';
      ctx.beginPath();
      ctx.arc(x - r * 0.34, y + r * 0.08, r * 0.08, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'chatgpt': {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2.2, r * 0.085);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.arc(
          x + Math.cos(a) * r * 0.22,
          y + Math.sin(a) * r * 0.22,
          r * 0.26,
          a - 0.5,
          a + Math.PI * 0.85
        );
        ctx.stroke();
      }
      break;
    }

    case 'dondurma': {
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.moveTo(x, y + r * 0.52);
      ctx.lineTo(x - r * 0.26, y + r * 0.02);
      ctx.lineTo(x + r * 0.26, y + r * 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fbcfe8';
      ctx.beginPath();
      ctx.arc(x, y - r * 0.12, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(x, y - r * 0.34, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'kebab': {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(2.5, r * 0.1);
      ctx.beginPath();
      ctx.moveTo(x, y - r * 0.65);
      ctx.lineTo(x, y + r * 0.65);
      ctx.stroke();
      const widths = [0.46, 0.54, 0.42, 0.3];
      for (let i = 0; i < 4; i++) {
        const yy = y - r * 0.34 + i * r * 0.22;
        ctx.fillStyle = i % 2 === 0 ? '#f97316' : '#fde047';
        ctx.beginPath();
        ctx.roundRect(x - r * widths[i], yy - r * 0.08, r * widths[i] * 2, r * 0.15, 6);
        ctx.fill();
      }
      break;
    }

    case 'discordmod': {
      ctx.strokeStyle = '#e0e7ff';
      ctx.lineWidth = Math.max(2.5, r * 0.1);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.62, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(11, Math.round(r * 0.56))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('@', x, y + 2);
      break;
    }

    case 'sigma': {
      ctx.fillStyle = '#f8fafc';
      ctx.font = `900 ${Math.max(11, Math.round(r * 0.64))}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Σ', x, y + 2);
      break;
    }

    case 'skibidi': {
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      ctx.beginPath();
      for (let i = 0; i <= 26; i++) {
        const t = i / 26;
        const a = t * Math.PI * 4.5;
        const rr = t * r * 0.58;
        const px = x + Math.cos(a) * rr;
        const py = y + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      break;
    }

    case 'rizz': {
      ctx.fillStyle = '#fdf2f8';
      ctx.beginPath();
      ctx.moveTo(x, y + r * 0.42);
      ctx.bezierCurveTo(x - r * 0.58, y + r * 0.05, x - r * 0.52, y - r * 0.46, x, y - r * 0.14);
      ctx.bezierCurveTo(x + r * 0.52, y - r * 0.46, x + r * 0.58, y + r * 0.05, x, y + r * 0.42);
      ctx.fill();
      break;
    }

    case 'aura': {
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = Math.max(2.2, r * 0.08);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const rad = i % 2 === 0 ? r * 0.62 : r * 0.34;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(9, Math.round(r * 0.34))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('AURA', x, y + 1);
      break;
    }

    case 'gemini': {
      // Iconic Google Gemini 4-point curved sparkle star + companion twin star
      ctx.fillStyle = '#ffffff';
      drawFourPointStar(ctx, x - r * 0.06, y + r * 0.04, r * 0.58, r * 0.13);
      ctx.fill();
      ctx.fillStyle = '#fbcfe8';
      drawFourPointStar(ctx, x + r * 0.34, y - r * 0.34, r * 0.24, r * 0.06);
      ctx.fill();
      break;
    }

    case 'brainrot': {
      ctx.fillStyle = '#22d3ee';
      ctx.font = `900 ${Math.max(11, Math.round(r * 0.52))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('67', x + 2, y + 2);
      ctx.fillStyle = '#fef08a';
      ctx.fillText('67', x, y);
      break;
    }

    case 'palestine': {
      // Flag stripes: Black (top), White (mid), Green (bottom) + Red hoist triangle
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x - r, y - r, r * 2, r * 0.67);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x - r, y - r * 0.33, r * 2, r * 0.66);
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(x - r, y + r * 0.33, r * 2, r * 0.67);
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r * 0.05, y);
      ctx.lineTo(x - r, y + r);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'pord': {
      // Viral "3rd Temperature" chart: Red HOT top, Blue COLD bottom, Neon Green PORD middle line
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(x - r, y - r * 0.72, r * 2, r * 0.24);
      ctx.fillStyle = '#3b82f6';
      ctx.fillRect(x - r, y + r * 0.48, r * 2, r * 0.24);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(x - r, y - r * 0.16, r * 2, r * 0.32);
      ctx.fillStyle = '#052e16';
      ctx.font = `900 ${Math.max(8, Math.round(r * 0.34))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PORD', x, y + 1);
      break;
    }

    case 'pleccative': {
      // Viral 3-way Y-branching number line (-, +, |) + "|3"
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(2.2, r * 0.09);
      ctx.lineCap = 'round';
      // Left (-) and Right (+) arms
      ctx.strokeStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(x, y + r * 0.12);
      ctx.lineTo(x - r * 0.62, y + r * 0.46);
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(x, y + r * 0.12);
      ctx.lineTo(x + r * 0.62, y + r * 0.46);
      ctx.stroke();
      // Vertical Pleccative (|) axis shooting up
      ctx.strokeStyle = '#e879f9';
      ctx.beginPath();
      ctx.moveTo(x, y + r * 0.12);
      ctx.lineTo(x, y - r * 0.68);
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = `900 ${Math.max(10, Math.round(r * 0.46))}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('|3', x + r * 0.3, y - r * 0.26);
      break;
    }

    case 'jupiter2011': {
      // Jupiter gas bands + Great Red Spot + floating golden alien Key ("Keis")
      const bands = [
        [-1.0, 0.34, '#b45309'],
        [-0.66, 0.28, '#fde68a'],
        [-0.38, 0.30, '#d97706'],
        [-0.08, 0.28, '#fef3c7'],
        [0.20, 0.34, '#c2410c'],
        [0.54, 0.46, '#7c2d12'],
      ];
      for (const [top, ht, col] of bands) {
        ctx.fillStyle = col;
        ctx.fillRect(x - r, y + r * top, r * 2, r * ht);
      }
      // Great Red Spot
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.ellipse(x + r * 0.26, y + r * 0.34, r * 0.28, r * 0.15, -0.15, 0, Math.PI * 2);
      ctx.fill();
      // Golden floating Key ("Keis") silhouette
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = Math.max(2.2, r * 0.08);
      ctx.beginPath();
      ctx.arc(x - r * 0.34, y - r * 0.18, r * 0.16, 0, Math.PI * 2);
      ctx.moveTo(x - r * 0.18, y - r * 0.18);
      ctx.lineTo(x + r * 0.24, y - r * 0.18);
      ctx.moveTo(x + r * 0.1, y - r * 0.18);
      ctx.lineTo(x + r * 0.1, y - r * 0.04);
      ctx.moveTo(x + r * 0.22, y - r * 0.18);
      ctx.lineTo(x + r * 0.22, y - r * 0.04);
      ctx.stroke();
      break;
    }

    case 'turkey': {
      // Crimson flag + crisp White Crescent & 5-pointed Star
      ctx.fillStyle = '#e30a17';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x - r * 0.12, y, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e30a17';
      ctx.beginPath();
      ctx.arc(x + r * 0.0, y, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
      // 5-pointed star
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      const sx = x + r * 0.34;
      const sy = y;
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? r * 0.2 : r * 0.085;
        const px = sx + Math.cos(a) * rad;
        const py = sy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'usa': {
      // Red & white stripes + blue star canton + iconic Countryball sunglasses
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f8fafc';
        ctx.fillRect(x - r, y - r + i * ((r * 2) / 7), r * 2, (r * 2) / 7 + 0.5);
      }
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(x - r, y - r, r * 1.05, r * 1.02);
      ctx.fillStyle = '#ffffff';
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          ctx.beginPath();
          ctx.arc(x - r * 0.72 + col * r * 0.28, y - r * 0.68 + row * r * 0.24, Math.max(1.5, r * 0.055), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Cool black Countryball sunglasses
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      ctx.roundRect(x - r * 0.52, y - r * 0.14, r * 0.44, r * 0.3, 5);
      ctx.roundRect(x + r * 0.08, y - r * 0.14, r * 0.44, r * 0.3, 5);
      ctx.fillRect(x - r * 0.1, y - r * 0.06, r * 0.2, r * 0.08);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = Math.max(1.5, r * 0.05);
      ctx.beginPath();
      ctx.moveTo(x - r * 0.42, y - r * 0.08);
      ctx.lineTo(x - r * 0.24, y + r * 0.08);
      ctx.moveTo(x + r * 0.18, y - r * 0.08);
      ctx.lineTo(x + r * 0.36, y + r * 0.08);
      ctx.stroke();
      break;
    }

    case 'china': {
      // Crimson flag + 1 large golden star + 4 arcing small golden stars
      ctx.fillStyle = '#de2910';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      const drawFiveStar = (cx, cy, outerR) => {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const rad = i % 2 === 0 ? outerR : outerR * 0.42;
          const px = cx + Math.cos(a) * rad;
          const py = cy + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      };
      drawFiveStar(x - r * 0.32, y - r * 0.18, r * 0.3);
      drawFiveStar(x + r * 0.12, y - r * 0.46, r * 0.11);
      drawFiveStar(x + r * 0.32, y - r * 0.24, r * 0.11);
      drawFiveStar(x + r * 0.30, y + r * 0.06, r * 0.11);
      drawFiveStar(x + r * 0.10, y + r * 0.26, r * 0.11);
      break;
    }

    case 'russia': {
      // White / Blue / Red horizontal tricolor + dark-fur Ushanka hat cap
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x - r, y - r, r * 2, r * 0.68);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(x - r, y - r * 0.32, r * 2, r * 0.66);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(x - r, y + r * 0.34, r * 2, r * 0.66);
      // Ushanka fur band across top forehead + gold star emblem
      ctx.fillStyle = '#334155';
      ctx.fillRect(x - r * 0.78, y - r * 0.96, r * 1.56, r * 0.42);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(x, y - r * 0.72, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'hydrogenbaby': {
      // Glowing atomic trefoil aura + adorable crying fusion baby face!
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.78, 0, Math.PI * 2);
      ctx.stroke();
      // Subtle radiation wedges behind cute face
      ctx.fillStyle = 'rgba(249, 115, 22, 0.35)';
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r * 0.72, a - 0.36, a + 0.36);
        ctx.closePath();
        ctx.fill();
      }
      // Cute baby face: bright eyes, cyan fusion tears, rosy cheeks, open crying mouth
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(x - r * 0.24, y - r * 0.12, r * 0.11, 0, Math.PI * 2);
      ctx.arc(x + r * 0.24, y - r * 0.12, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(x - r * 0.28, y + r * 0.08, r * 0.08, 0, Math.PI * 2);
      ctx.arc(x + r * 0.28, y + r * 0.08, r * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(x, y + r * 0.24, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'coughingbomb': {
      // Heavy warhead hazard stripe + sick dizzy eyes + green cough puff clouds!
      ctx.fillStyle = '#facc15';
      ctx.fillRect(x - r, y - r * 0.62, r * 2, r * 0.16);
      ctx.fillStyle = '#0f172a';
      for (let i = -2; i <= 2; i++) {
        ctx.fillRect(x + i * r * 0.34, y - r * 0.62, r * 0.14, r * 0.16);
      }
      // Dizzy sick eyes
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(2, r * 0.075);
      for (const sx of [-0.26, 0.26]) {
        ctx.beginPath();
        ctx.moveTo(x + r * (sx - 0.1), y - r * 0.16);
        ctx.lineTo(x + r * (sx + 0.1), y + r * 0.04);
        ctx.moveTo(x + r * (sx + 0.1), y - r * 0.16);
        ctx.lineTo(x + r * (sx - 0.1), y + r * 0.04);
        ctx.stroke();
      }
      // Open coughing mouth + toxic green cough clouds
      ctx.fillStyle = '#991b1b';
      ctx.beginPath();
      ctx.arc(x - r * 0.06, y + r * 0.26, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a3e635';
      ctx.beginPath();
      ctx.arc(x + r * 0.32, y + r * 0.26, r * 0.16, 0, Math.PI * 2);
      ctx.arc(x + r * 0.5, y + r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'humanintelligence': {
      // Deep neural indigo backdrop + glowing pink cerebral hemispheres + golden synapses + Eureka bulb!
      const pulse = 0.95;
      ctx.fillStyle = '#1e1b4b';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);

      // Soft golden Eureka aura behind the brain
      const aura = ctx.createRadialGradient(x, y - r * 0.15, r * 0.08, x, y, r * 0.92);
      aura.addColorStop(0, `rgba(253, 224, 71, ${(0.42 * pulse).toFixed(2)})`);
      aura.addColorStop(0.55, 'rgba(244, 114, 182, 0.22)');
      aura.addColorStop(1, 'rgba(30, 27, 75, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
      ctx.fill();

      // Left & right cerebral brain hemispheres
      ctx.fillStyle = '#f472b6';
      ctx.strokeStyle = '#9d174d';
      ctx.lineWidth = Math.max(1.8, r * 0.06);
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + dir * r * 0.24, y + r * 0.04, r * 0.3, r * 0.44, dir * 0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Brain lobe bumps & cortical folds (gyri)
        ctx.beginPath();
        ctx.arc(x + dir * r * 0.26, y - r * 0.22, r * 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + dir * r * 0.3, y + r * 0.24, r * 0.15, 0, Math.PI * 2);
        ctx.fill();

        // Curved sulci wrinkle lines
        ctx.strokeStyle = '#9d174d';
        ctx.lineWidth = Math.max(1.4, r * 0.05);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(x + dir * r * 0.22, y - r * 0.12, r * 0.14, dir > 0 ? -0.4 : Math.PI - 0.8, dir > 0 ? 1.4 : Math.PI + 1.0);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + dir * r * 0.26, y + r * 0.16, r * 0.13, dir > 0 ? -0.8 : Math.PI - 0.5, dir > 0 ? 1.1 : Math.PI + 1.3);
        ctx.stroke();
      }

      // Center fissure line
      ctx.strokeStyle = '#831843';
      ctx.lineWidth = Math.max(1.8, r * 0.055);
      ctx.beginPath();
      ctx.moveTo(x, y - r * 0.36);
      ctx.lineTo(x, y + r * 0.44);
      ctx.stroke();

      // Golden neural synapse network lines + glowing nodes
      const nodes = [
        [-0.28, -0.18],
        [0.26, -0.2],
        [-0.32, 0.16],
        [0.3, 0.18],
        [0, -0.02],
      ];
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.85 * pulse).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.3, r * 0.042);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        ctx.moveTo(x + nodes[4][0] * r, y + nodes[4][1] * r);
        ctx.lineTo(x + nodes[i][0] * r, y + nodes[i][1] * r);
      }
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      for (const [nx, ny] of nodes) {
        ctx.beginPath();
        ctx.arc(x + nx * r, y + ny * r, r * 0.062, 0, Math.PI * 2);
        ctx.fill();
      }

      // Glowing Eureka lightbulb spark above brain crest
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(x, y - r * 0.54, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y - r * 0.54, r * 0.065, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = Math.max(1.4, r * 0.045);
      for (let i = -2; i <= 2; i++) {
        const a = -Math.PI / 2 + i * 0.42;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r * 0.19, y - r * 0.54 + Math.sin(a) * r * 0.19);
        ctx.lineTo(x + Math.cos(a) * r * 0.3, y - r * 0.54 + Math.sin(a) * r * 0.3);
        ctx.stroke();
      }
      break;
    }

    default:
      drawCountryBallPattern(ctx, def, x, y, r, opts);
      break;
  }
}
