// Social share card: a 1080×1350 (4:5, Instagram portrait) PNG of a session, drawn in the app's
// current palette and light / dark theme. It reuses the dashboard ring so the card matches the app.

import { ringSVG } from './charts.js';

const W = 1080, H = 1350, PAD = 72;
const FONT = "Manrope, system-ui, sans-serif";

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const num = (x) => Math.round(x).toLocaleString();

// Theme colours are CSS variables, some built with color-mix(). Let the browser resolve each one,
// then read it back through a 1-pixel canvas so every colour ends up as plain rgb() / rgba().
function colorResolver() {
  const probe = document.createElement('i');
  probe.style.display = 'none';
  document.body.append(probe);
  const px = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  px.canvas.width = px.canvas.height = 1;
  const cache = {};
  const get = (name) => {
    if (cache[name]) return cache[name];
    probe.style.color = `var(--${name})`;
    px.clearRect(0, 0, 1, 1);
    px.fillStyle = '#000';
    px.fillStyle = getComputedStyle(probe).color;
    px.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = px.getImageData(0, 0, 1, 1).data;
    return (cache[name] = a === 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`);
  };
  get.done = () => probe.remove();
  return get;
}

const withAlpha = (rgb, a) => {
  const [r, g, b] = rgb.match(/[\d.]+/g);
  return `rgba(${r},${g},${b},${a})`;
};

function loadImage(src, revoke = false) {
  return new Promise((resolve) => {
    const img = new Image();
    const end = (v) => { if (revoke) URL.revokeObjectURL(src); resolve(v); };
    img.onload = () => end(img);
    img.onerror = () => end(null);
    img.src = src;
  });
}

// An SVG string that uses var(--x) colours, as an image with those colours filled in.
function svgImage(svg, col, size) {
  const s = svg
    .replace(/var\(--([\w-]+)\)/g, (_, n) => col(n))
    .replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" `);
  return loadImage(URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' })), true);
}

// Largest font size (from max down) at which `text` fits in maxW.
function fit(ctx, text, weight, max, maxW) {
  let size = max;
  for (; size > 16; size -= 2) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (ctx.measureText(text).width <= maxW) break;
  }
  return size;
}

function pill(ctx, x, y, w, h, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

// Renders the card and resolves to a PNG blob. `analysis` is the app's analyze() result (or null).
export async function renderShareCard({ session, analysis, goalS = 1800 }) {
  const col = colorResolver();
  try {
    await Promise.all([`800 200px ${FONT}`, `700 40px ${FONT}`, `600 30px ${FONT}`].map((f) => document.fonts.load(f).catch(() => {})));
    const t = analysis?.totals || {};
    const dur = t.durationS || 0;
    const jumps = t.jumps || 0;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.textBaseline = 'alphabetic';

    // Background with two soft glows in the palette colours (unless glow is switched off).
    ctx.fillStyle = col('bg');
    ctx.fillRect(0, 0, W, H);
    const glow = (x, y, r, c, a) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, withAlpha(c, a));
      g.addColorStop(1, withAlpha(c, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    };
    // Settings › Background glow off means a flat background here too.
    if (window.jumpTheme?.glow() !== false) {
      glow(W * 0.8, 520, 560, col('accent'), 0.32);
      glow(80, H - 120, 520, col('c-rest'), 0.18);
    }

    const [logo, ring, hero] = await Promise.all([
      document.querySelector('.logo-mark') ? svgImage(document.querySelector('.logo-mark').outerHTML, col, 96) : null,
      svgImage(ringSVG({ bins: analysis?.bins, binS: analysis?.binS || 1, durationS: dur, goalS }).split('</svg>')[0] + '</svg>', col, 640),
      loadImage('assets/skills/hero.png'),
    ]);

    // Header: logo + name, date chip on the right.
    if (logo) ctx.drawImage(logo, PAD - 6, 58, 88, 88);
    ctx.fillStyle = col('ink');
    ctx.font = `800 56px ${FONT}`;
    ctx.fillText('Jump', PAD + 92, 122);
    const d = new Date(session.meta.startedAt);
    const date = `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
    ctx.font = `700 30px ${FONT}`;
    const dw = ctx.measureText(date).width + 56;
    pill(ctx, W - PAD - dw, 72, dw, 62, col('surface'));
    ctx.fillStyle = col('ink');
    ctx.fillText(date, W - PAD - dw + 28, 114);

    // Ring (the session as a clock), the jump count inside it, and the hero beside it.
    const cx = 400, cy = 560;
    if (ring) ctx.drawImage(ring, cx - 320, cy - 320, 640, 640);
    if (hero) ctx.drawImage(hero, 500, 272, 600, 600);
    const big = num(jumps);
    ctx.textAlign = 'center';
    ctx.fillStyle = col('ink');
    const size = fit(ctx, big, 800, 190, 360);
    ctx.fillText(big, cx, cy + size * 0.3);
    ctx.font = `700 36px ${FONT}`;
    ctx.fillStyle = col('muted');
    ctx.fillText(jumps === 1 ? 'jump' : 'jumps', cx, cy + size * 0.3 + 56);
    if (t.doubleUnders) {
      ctx.font = `700 28px ${FONT}`;
      ctx.fillStyle = col('ink');
      ctx.fillText(`${num(t.doubleUnders)} double unders`, cx, cy + size * 0.3 + 100);
    }

    // Legend: time jumping / moving / resting.
    const legend = [['c-jump', 'Jumping', t.jumpTimeS], ['c-move', 'Moving', t.moveTimeS], ['c-rest', 'Resting', t.restTimeS]];
    const colW = (W - 2 * PAD) / 3;
    legend.forEach(([c, label, s], k) => {
      const mid = PAD + colW * (k + 0.5);
      ctx.font = `600 30px ${FONT}`;
      const lw = ctx.measureText(`${label} `).width;
      ctx.font = `800 30px ${FONT}`;
      const vw = ctx.measureText(mmss(s || 0)).width;
      const x0 = mid - (24 + lw + vw) / 2;
      ctx.beginPath();
      ctx.arc(x0 + 9, 935, 9, 0, 2 * Math.PI);
      ctx.fillStyle = col(c);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.font = `600 30px ${FONT}`;
      ctx.fillStyle = col('muted');
      ctx.fillText(`${label} `, x0 + 24, 946);
      ctx.font = `800 30px ${FONT}`;
      ctx.fillStyle = col('ink');
      ctx.fillText(mmss(s || 0), x0 + 24 + lw, 946);
    });

    // Three stat tiles, coloured like the dashboard rows.
    const tiles = [
      ['c-jump', 'Jump time', mmss(t.jumpTimeS || 0), `of ${mmss(dur)} session`],
      ['c-rest', 'Speed', `${Math.round(t.avgJpm || 0)}`, `/min · best ${Math.round(t.bestJpm10s || 0)}`],
      ['c-progress', 'Longest streak', num(t.longestStreak || 0), 'jumps in a row'],
    ];
    const gap = 24, tw = (W - 2 * PAD - 2 * gap) / 3, ty = 1000, th = 214;
    tiles.forEach(([c, label, value, unit], k) => {
      const x = PAD + k * (tw + gap);
      ctx.beginPath();
      ctx.roundRect(x, ty, tw, th, 36);
      ctx.fillStyle = col(c);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = col('on-c');
      ctx.font = `700 28px ${FONT}`;
      ctx.fillText(label, x + 30, ty + 54);
      fit(ctx, value, 800, 84, tw - 60);
      ctx.fillText(value, x + 30, ty + 142);
      ctx.globalAlpha = 0.75;
      fit(ctx, unit, 600, 24, tw - 60);
      ctx.fillText(unit, x + 30, ty + 184);
      ctx.globalAlpha = 1;
    });

    // Footer.
    ctx.font = `600 28px ${FONT}`;
    ctx.fillStyle = col('muted');
    ctx.textAlign = 'left';
    ctx.fillText('Tracked with JumpBand', PAD, H - 66);
    ctx.textAlign = 'right';
    ctx.fillText('#jumprope', W - PAD, H - 66);

    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    col.done();
  }
}
