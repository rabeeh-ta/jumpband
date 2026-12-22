// Social share slides: a carousel of 1080×1350 (4:5, Instagram portrait) PNGs of a session, drawn in the
// app's current palette and light / dark theme.
//   1 Summary: the dashboard ring, the jump count, time split and three tiles (the original card)
//   2 Over the session: speed over time, the jumping / moving / resting timeline, jumps per minute
//   3 Sets: every set with its skill, jumps, length, pace and height; the longest set jump by jump
//   4 Skills and bests: jumps per skill, personal bests against earlier sessions, badges won
// A slide with nothing to show is left out (no jumps: only the summary). Every number comes from the
// session's analysis or from the earlier sessions' saved summaries that app.js passes in.
// A whole day shares the same way (`day`, with its sessions' analyses joined by mergeAnalyses): slide 2 then
// marks where each session starts and lists the sessions, and the bests compare with earlier days.

import { ringSVG } from './charts.js';
import { ACT, SKILLS } from './analysis.js';

const W = 1080, H = 1350, PAD = 72, CW = W - 2 * PAD;
const TOP = 340, BOTTOM = 1230; // content area of slides 2–4: under the title, above the footer
const FONT = "Manrope, system-ui, sans-serif";

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const num = (x) => Math.round(x).toLocaleString();
const one = (x) => (Math.round(x * 10) / 10).toFixed(1);
const heightCm = (air) => ((9.81 * air * air) / 8) * 100; // same as analysis.js and the dashboard
const clock = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;

// Colours as CSS variable names (resolved per theme by colorResolver).
const SKILL_FILL = { bounce: 'c-jump', alternate: 'c-move', highknees: 'c-progress', double: 'c-rest', mixed: 'c-rest' };
const ACT_FILL = { [ACT.JUMP]: 'c-jump', [ACT.MOVE]: 'c-move', [ACT.REST]: 'c-rest', [ACT.NODATA]: 'fill-strong' };
const skillName = (k) => SKILLS[k]?.name || 'Jumping';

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

const setFont = (ctx, weight, size) => { ctx.font = `${weight} ${size}px ${FONT}`; };

// Largest font size (from max down to min) at which `text` fits in maxW. Leaves that font set.
function fit(ctx, text, weight, max, maxW, min = 16) {
  let size = max;
  for (; size > min; size -= 2) {
    setFont(ctx, weight, size);
    if (ctx.measureText(text).width <= maxW) break;
  }
  setFont(ctx, weight, size);
  return size;
}

// Text in one call; with maxW the size shrinks to fit. Returns the drawn width.
function text(ctx, s, x, y, { size = 30, weight = 700, color, align = 'left', maxW, min } = {}) {
  ctx.textAlign = align;
  if (maxW) fit(ctx, s, weight, size, maxW, min);
  else setFont(ctx, weight, size);
  if (color) ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}

// Words broken into at most maxLines lines of maxW (the last one ends in … if it still overflows).
function wrap(ctx, s, maxW, maxLines) {
  const words = s.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (!line || ctx.measureText(next).width <= maxW) line = next;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    let last = `${keep[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`;
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1).trimEnd();
    keep[maxLines - 1] = `${last}…`;
    return keep;
  }
  return lines;
}

function box(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

// A skill sprite in a circle: head and torso, cropped like the app's set rows (.set-art).
function portrait(ctx, art, cx, cy, d, fill) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, d / 2, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.clip();
  if (art?.fig) ctx.drawImage(art.img, cx - d / 2, cy - d / 2, d, d);
  else if (art) ctx.drawImage(art.img, cx - 1.05 * d, cy - 0.45 * d, 2.1 * d, 2.1 * d);
  ctx.restore();
}

// Runs of equal activity; runs shorter than minS join the previous run (as activityRuns in charts.js).
function activityRuns(bins, binS, minS) {
  const runs = [];
  for (let b = 0; b < bins.length; b++) {
    const last = runs[runs.length - 1];
    if (last && last.act === bins[b]) last.end = (b + 1) * binS;
    else runs.push({ act: bins[b], start: b * binS, end: (b + 1) * binS });
  }
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && (r.end - r.start < minS || last.act === r.act)) last.end = r.end;
    else merged.push({ ...r });
  }
  return merged;
}

// ---------- shared slide parts ----------

function background(S) {
  const { ctx, col } = S;
  ctx.fillStyle = col('bg');
  ctx.fillRect(0, 0, W, H);
  // Settings › Background glow off (the default) means a flat background.
  if (window.jumpTheme?.glow?.() !== true) return;
  const glow = (x, y, r, c, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, withAlpha(c, a));
    g.addColorStop(1, withAlpha(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  glow(W * 0.8, 520, 560, col('accent'), 0.32);
  glow(80, H - 120, 520, col('c-rest'), 0.18);
}

// Logo + name on the left, the session's date on the right: the same on every slide.
function header(S) {
  const { ctx, col, assets, session, day } = S;
  if (assets.logo) ctx.drawImage(assets.logo, PAD - 6, 58, 88, 88);
  text(ctx, 'Jump', PAD + 92, 122, { size: 56, weight: 800, color: col('ink') });
  const d = new Date(session.meta.startedAt);
  const n = day?.sessions.length;
  const date = `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${n > 1 ? `${n} sessions` : clock(d)}`;
  setFont(ctx, 700, 30);
  const dw = ctx.measureText(date).width + 56;
  box(ctx, W - PAD - dw, 72, dw, 62, 31, col('surface'));
  text(ctx, date, W - PAD - dw + 28, 114, { size: 30, weight: 700, color: col('ink') });
}

function title(S, t, sub) {
  const { ctx, col } = S;
  text(ctx, t, PAD, 246, { size: 68, weight: 800, color: col('ink'), maxW: CW });
  if (sub) text(ctx, sub, PAD, 298, { size: 30, weight: 600, color: col('muted'), maxW: CW });
}

// Footer: the tag line, and dots for where this slide sits in the carousel.
function footer(S, index, count) {
  const { ctx, col } = S;
  text(ctx, 'Tracked with JumpBand', PAD, H - 66, { size: 28, weight: 600, color: col('muted') });
  text(ctx, '#jumprope', W - PAD, H - 66, { size: 28, weight: 600, color: col('muted'), align: 'right' });
  if (count < 2) return;
  const dot = 14, wide = 36, gap = 12;
  let x = W / 2 - (wide + (count - 1) * dot + (count - 1) * gap) / 2;
  for (let k = 0; k < count; k++) {
    const w = k === index ? wide : dot;
    box(ctx, x, H - 83, w, dot, dot / 2, k === index ? col('ink') : col('dial'));
    x += w + gap;
  }
}

// A card's heading row: label on the left, a quiet caption on the right.
function cardHead(S, x, y, w, label, caption) {
  const { ctx, col } = S;
  const lw = text(ctx, label, x + 36, y + 58, { size: 32, weight: 800, color: col('ink'), maxW: w - 72 });
  if (caption) text(ctx, caption, x + w - 36, y + 58, { size: 24, weight: 600, color: col('muted'), align: 'right', maxW: w - 72 - lw - 24, min: 18 });
}

// Legend dots with a label and a bold value, spread evenly over [x, x + w].
function legend(S, items, x, w, y, size = 28) {
  const { ctx, col } = S;
  const colW = w / items.length;
  items.forEach(([c, label, value], k) => {
    const mid = x + colW * (k + 0.5);
    setFont(ctx, 600, size);
    const lw = ctx.measureText(value ? `${label} ` : label).width;
    setFont(ctx, 800, size);
    const vw = value ? ctx.measureText(value).width : 0;
    const r = size * 0.3, x0 = mid - (r * 2 + 10 + lw + vw) / 2;
    ctx.beginPath();
    ctx.arc(x0 + r, y - size * 0.35, r, 0, 2 * Math.PI);
    ctx.fillStyle = col(c);
    ctx.fill();
    text(ctx, value ? `${label} ` : label, x0 + r * 2 + 10, y, { size, weight: 600, color: col('muted') });
    if (value) text(ctx, value, x0 + r * 2 + 10 + lw, y, { size, weight: 800, color: col('ink') });
  });
}

// ---------- slide 1: summary ----------

function summarySlide(S) {
  const { ctx, col, t, assets } = S;
  const jumps = t.jumps || 0;

  // Ring (the session as a clock), the jump count inside it, and the hero beside it.
  const cx = 400, cy = 560;
  if (assets.ring) ctx.drawImage(assets.ring, cx - 320, cy - 320, 640, 640);
  if (assets.hero) ctx.drawImage(assets.hero, 500, 272, 600, 600);
  const big = num(jumps);
  ctx.textAlign = 'center';
  ctx.fillStyle = col('ink');
  const size = fit(ctx, big, 800, 190, 360);
  ctx.fillText(big, cx, cy + size * 0.3);
  text(ctx, jumps === 1 ? 'jump' : 'jumps', cx, cy + size * 0.3 + 56, { size: 36, weight: 700, color: col('muted'), align: 'center' });
  if (t.doubleUnders) text(ctx, `${num(t.doubleUnders)} ${plural(t.doubleUnders, 'double under')}`, cx, cy + size * 0.3 + 100, { size: 28, weight: 700, color: col('ink'), align: 'center' });

  // Legend: time jumping / moving / resting.
  legend(S, [['c-jump', 'Jumping', mmss(t.jumpTimeS || 0)], ['c-move', 'Moving', mmss(t.moveTimeS || 0)], ['c-rest', 'Resting', mmss(t.restTimeS || 0)]], PAD, CW, 946, 30);

  // Three stat tiles, coloured like the dashboard rows.
  const tiles = [
    ['c-jump', 'Jump time', mmss(t.jumpTimeS || 0), S.day ? `of ${mmss(t.durationS || 0)} recorded` : `of ${mmss(t.durationS || 0)} session`],
    ['c-rest', 'Speed', `${Math.round(t.avgJpm || 0)}`, `/min · best ${Math.round(t.bestJpm10s || 0)}`],
    ['c-progress', 'Longest streak', num(t.longestStreak || 0), 'jumps in a row'],
  ];
  const gap = 24, tw = (CW - 2 * gap) / 3, ty = 1000, th = 214;
  tiles.forEach(([c, label, value, unit], k) => {
    const x = PAD + k * (tw + gap);
    box(ctx, x, ty, tw, th, 36, col(c));
    text(ctx, label, x + 30, ty + 54, { size: 28, weight: 700, color: col('on-c'), maxW: tw - 60 });
    text(ctx, value, x + 30, ty + 142, { size: 84, weight: 800, maxW: tw - 60 });
    ctx.globalAlpha = 0.75;
    text(ctx, unit, x + 30, ty + 184, { size: 24, weight: 600, maxW: tw - 60 });
    ctx.globalAlpha = 1;
  });
}
summarySlide.label = 'Summary';

// ---------- slide 2: over the session ----------

function overTimeSlide(S) {
  const { a, t, day } = S;
  const sets = a.bouts.length;
  const jumps = `${num(t.jumps)} ${plural(t.jumps, 'jump')} in ${sets} ${plural(sets, 'set')}`;
  if (day) title(S, 'Over the day', `${clock(day.from)} to ${clock(day.to)} · ${jumps}`);
  else title(S, 'Over the session', `${mmss(t.durationS || 0)} session · ${jumps}`);
  const g = 24, h1 = 392, h2 = 206, h3 = BOTTOM - TOP - h1 - h2 - 2 * g;
  speedCard(S, TOP, h1);
  timelineCard(S, TOP + h1 + g, h2);
  if (day?.sessions.length > 1) sessionsCard(S, TOP + h1 + h2 + 2 * g, h3);
  else perMinuteCard(S, TOP + h1 + h2 + 2 * g, h3);
}
overTimeSlide.label = 'Over the session';

// Speed (jumps / min, 5 s bins) over session time: the dashboard's speed chart, drawn large.
function speedCard(S, y, h) {
  const { ctx, col, a, t } = S;
  const x = PAD, w = CW;
  box(ctx, x, y, w, h, 36, col('surface'));
  cardHead(S, x, y, w, 'Speed', `average ${Math.round(t.avgJpm || 0)}/min · best 10 s ${Math.round(t.bestJpm10s || 0)}/min`);
  const series = a.speedSeries || [];
  const ok = (p) => Number.isFinite(p.jpm);
  const pts = series.filter(ok);
  const total = Math.max(t.durationS || 0, 60);
  const L = x + 36 + 58, R = x + w - 40, T = y + 104, B = y + h - 70;
  const ymax = Math.max(160, ...pts.map((p) => p.jpm)) * 1.08;
  const ymin = Math.min(60, ...pts.map((p) => p.jpm));
  const X = (s) => L + (Math.min(Math.max(s, 0), total) / total) * (R - L);
  const Y = (v) => T + (1 - (v - ymin) / (ymax - ymin)) * (B - T);
  // Dashed guides every 40 /min (every 80 on a tall scale), labelled on the left.
  const gs = ymax - ymin > 200 ? 80 : 40;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 10]);
  ctx.strokeStyle = col('dial');
  for (let v = Math.floor(ymin / gs) * gs + gs; v <= ymax; v += gs) {
    ctx.beginPath();
    ctx.moveTo(L, Y(v));
    ctx.lineTo(R, Y(v));
    ctx.stroke();
    text(ctx, String(v), L - 14, Y(v) + 8, { size: 22, weight: 600, color: col('muted'), align: 'right' });
  }
  ctx.setLineDash([]);
  // A day: an upright line where each later session starts.
  ctx.strokeStyle = col('muted');
  ctx.lineWidth = 3;
  ctx.setLineDash([4, 8]);
  for (const s of a.breaks || []) {
    ctx.beginPath();
    ctx.moveTo(X(s), T);
    ctx.lineTo(X(s), B);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // Line segments, broken where there is no jumping; the area under each in the jump colour.
  const segs = [];
  let seg = [];
  for (const p of series) {
    if (!ok(p)) { if (seg.length) segs.push(seg); seg = []; } else seg.push(p);
  }
  if (seg.length) segs.push(seg);
  const area = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--area-opacity')) || 0.45;
  for (const s of segs) {
    const px = s.map((p) => [X(p.t + 2.5), Y(p.jpm)]);
    if (px.length > 1) {
      ctx.beginPath();
      px.forEach(([u, v], k) => (k ? ctx.lineTo(u, v) : ctx.moveTo(u, v)));
      ctx.lineTo(px[px.length - 1][0], B);
      ctx.lineTo(px[0][0], B);
      ctx.closePath();
      ctx.globalAlpha = area;
      ctx.fillStyle = col('c-jump');
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      px.forEach(([u, v], k) => (k ? ctx.lineTo(u, v) : ctx.moveTo(u, v)));
      ctx.lineWidth = 5;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.strokeStyle = col('ink');
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(px[0][0], px[0][1], 6, 0, 2 * Math.PI);
      ctx.fillStyle = col('ink');
      ctx.fill();
    }
  }
  // Time axis.
  const step = total > 2400 ? 600 : total > 1200 ? 300 : total > 480 ? 120 : total > 180 ? 60 : 30;
  for (let s = 0; s <= total; s += step) {
    const u = X(s);
    text(ctx, mmss(s), u, y + h - 30, { size: 22, weight: 600, color: col('muted'), align: s === 0 ? 'left' : 'center' });
  }
}

// The whole session as one bar: jumping, moving, resting (and no data), with the time in each.
function timelineCard(S, y, h) {
  const { ctx, col, a, t } = S;
  const x = PAD, w = CW;
  box(ctx, x, y, w, h, 36, col('surface'));
  const dur = t.durationS || 0;
  cardHead(S, x, y, w, 'Timeline', `0:00 to ${mmss(dur)}`);
  const L = x + 36, R = x + w - 36, T = y + 86, sh = 44;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(L, T, R - L, sh, sh / 2);
  ctx.fillStyle = col('fill-strong');
  ctx.fill();
  ctx.clip();
  const total = Math.max(dur, (a.bins?.length || 0) * (a.binS || 1), 1);
  for (const r of activityRuns(a.bins || [], a.binS || 1, Math.max(2, total / 400))) {
    const x0 = L + (r.start / total) * (R - L), x1 = L + (r.end / total) * (R - L);
    ctx.fillStyle = col(ACT_FILL[r.act]);
    ctx.fillRect(x0, T, Math.max(2, x1 - x0) + 0.5, sh);
  }
  ctx.restore();
  const items = [['c-jump', 'Jumping', mmss(t.jumpTimeS || 0)], ['c-move', 'Moving', mmss(t.moveTimeS || 0)], ['c-rest', 'Resting', mmss(t.restTimeS || 0)]];
  if ((t.nodataS || 0) >= 5) items.push(['fill-strong', 'No data', mmss(t.nodataS)]);
  legend(S, items, x + 12, w - 24, y + h - 36, items.length > 3 ? 24 : 28);
}

// Jumps in each minute of the session, as bars (the dashboard's chart, drawn large).
function perMinuteCard(S, y, h) {
  const { ctx, col, a } = S;
  const x = PAD, w = CW;
  box(ctx, x, y, w, h, 36, col('surface'));
  cardHead(S, x, y, w, 'Jumps per minute', 'each bar is one minute');
  const pm = a.perMinute || [];
  const n = Math.max(pm.length, 10);
  const max = Math.max(50, ...pm);
  const L = x + 36, R = x + w - 36, T = y + 106, B = y + h - 52;
  const bw = (R - L) / n;
  const peak = pm.indexOf(Math.max(...pm));
  pm.forEach((v, k) => {
    const bh = (v / max) * (B - T);
    const bx = L + k * bw + bw * 0.15, bwid = bw * 0.7;
    if (v) box(ctx, bx, B - Math.max(bh, 6), bwid, Math.max(bh, 6), Math.min(10, bwid / 2, Math.max(bh, 6) / 2), col('c-progress'));
    else box(ctx, bx, B - 6, bwid, 6, 3, col('fill-strong'));
    if (v && (bw >= 52 || k === peak)) text(ctx, num(v), bx + bwid / 2, B - Math.max(bh, 6) - 12, { size: 22, weight: 800, color: col('ink'), align: 'center' });
  });
  const step = [1, 2, 5, 10, 15, 30, 60].find((s) => s * bw >= 60) || 60;
  for (let k = 0; k < n; k += step) text(ctx, `${k}m`, L + k * bw + bw / 2, y + h - 18, { size: 22, weight: 600, color: col('muted'), align: 'center' });
}

// A day's sessions side by side, earliest first. More than 4: the 3 biggest, then one tile for the rest.
function sessionsCard(S, y, h) {
  const { ctx, col, day } = S;
  box(ctx, PAD, y, CW, h, 36, col('surface'));
  cardHead(S, PAD, y, CW, 'Sessions', 'earliest first');
  let shown = day.sessions, rest = [];
  if (shown.length > 4) {
    const keep = new Set([...shown].sort((p, q) => q.jumps - p.jumps).slice(0, 3));
    rest = shown.filter((s) => !keep.has(s));
    shown = shown.filter((s) => keep.has(s));
  }
  const tiles = shown.map((s) => [clock(s.startedAt), s.jumps, `${mmss(s.jumpTimeS)} jumping`, 'c-jump', 'on-c']);
  if (rest.length) tiles.push([`+ ${rest.length} more`, rest.reduce((n, s) => n + s.jumps, 0), `${mmss(rest.reduce((n, s) => n + s.jumpTimeS, 0))} jumping`, 'fill', 'ink']);
  const gap = 14, L = PAD + 28, tw = (CW - 56 - gap * (tiles.length - 1)) / tiles.length, ty = y + 84, th = h - 84 - 26;
  tiles.forEach(([when, jumps, sub, fill, ink], k) => {
    const x = L + k * (tw + gap), w = tw - 40;
    box(ctx, x, ty, tw, th, 26, col(fill));
    text(ctx, when, x + 20, ty + 36, { size: 24, weight: 700, color: col(ink), maxW: w });
    const vw = text(ctx, num(jumps), x + 20, ty + 84, { size: 48, weight: 800, maxW: w * 0.68 });
    text(ctx, ` ${plural(jumps, 'jump')}`, x + 20 + vw, ty + 84, { size: 24, weight: 700, maxW: w - vw });
    ctx.globalAlpha = 0.75;
    text(ctx, sub, x + 20, ty + 116, { size: 22, weight: 600, maxW: w });
    ctx.globalAlpha = 1;
  });
}

// ---------- slide 3: sets ----------

function setsSlide(S) {
  const { ctx, col, a, t, assets } = S;
  const bouts = a.bouts, n = bouts.length;
  title(S, 'Sets', `${n} ${plural(n, 'set')} · ${num(t.jumps)} jumps · longest ${num(t.longestStreak || 0)} in a row`);
  // Up to 8 rows. More sets than that: the 7 biggest in order, then one line for the rest.
  const MAX = 8;
  let shown = bouts.map((b, i) => ({ b, i }));
  let rest = [];
  if (n > MAX) {
    const keep = new Set([...shown].sort((p, q) => q.b.jumps - p.b.jumps).slice(0, MAX - 1).map((r) => r.i));
    rest = shown.filter((r) => !keep.has(r.i));
    shown = shown.filter((r) => keep.has(r.i));
  }
  const rhythm = n <= 4;
  const gap = 16, restH = rest.length ? 84 : 0;
  const room = BOTTOM - TOP;
  const rh = rhythm ? { 1: 190, 2: 170, 3: 150, 4: 132 }[n] : Math.min(150, Math.floor((room - restH - gap * (shown.length - (rest.length ? 0 : 1))) / shown.length));
  const rowsH = shown.length * rh + gap * (shown.length - 1) + (rest.length ? gap + restH : 0);
  const rhythmH = rhythm ? Math.min(500, room - rowsH - 24) : 0;
  const block = rowsH + (rhythm ? 24 + rhythmH : 0);
  let y = TOP + Math.max(0, Math.floor((room - block) / 2));
  const maxJumps = Math.max(...bouts.map((b) => b.jumps));

  for (const { b, i } of shown) {
    const x = PAD, w = CW, fill = col(SKILL_FILL[b.skill] || 'c-jump');
    box(ctx, x, y, w, rh, 32, col('surface'));
    const d = Math.min(124, rh - 32);
    portrait(ctx, assets.sprites[b.skill], x + 22 + d / 2, y + rh / 2, d, fill);
    // Right: the jump count.
    setFont(ctx, 800, 56);
    const jw = Math.max(ctx.measureText(num(b.jumps)).width, 90);
    const rx = x + w - 34;
    const big = rh >= 120 ? 56 : 46;
    text(ctx, num(b.jumps), rx, y + rh / 2 + (rh >= 120 ? 8 : 6), { size: big, weight: 800, color: col('ink'), align: 'right' });
    text(ctx, 'jumps', rx, y + rh / 2 + (rh >= 120 ? 42 : 34), { size: 22, weight: 600, color: col('muted'), align: 'right' });
    // Middle: set and skill, then length · pace · height (· double unders).
    const tx = x + 22 + d + 26, tw = rx - jw - 28 - tx;
    const stats = `${mmss(b.durationS)} · ${Math.round(b.jpm)}/min · ${one(heightCm(b.airtime))} cm${b.doubles ? ` · ${num(b.doubles)} DU` : ''}`;
    const bar = rh >= 120;
    const top = y + rh / 2 + (bar ? -18 : -6);
    text(ctx, `Set ${i + 1} · ${skillName(b.skill)}`, tx, top, { size: rh >= 120 ? 32 : 28, weight: 800, color: col('ink'), maxW: tw, min: 20 });
    text(ctx, stats, tx, top + (rh >= 120 ? 40 : 34), { size: rh >= 120 ? 26 : 24, weight: 600, color: col('muted'), maxW: tw, min: 18 });
    if (bar) {
      const by = top + 62;
      box(ctx, tx, by, tw, 10, 5, col('fill'));
      box(ctx, tx, by, Math.max(10, (b.jumps / maxJumps) * tw), 10, 5, fill);
    }
    y += rh + gap;
  }
  if (rest.length) {
    const jumps = rest.reduce((s, r) => s + r.b.jumps, 0);
    box(ctx, PAD, y, CW, restH, 32, col('fill'));
    text(ctx, `+ ${rest.length} more ${plural(rest.length, 'set')}`, PAD + 36, y + restH / 2 + 10, { size: 28, weight: 800, color: col('ink') });
    text(ctx, `${num(jumps)} jumps`, PAD + CW - 34, y + restH / 2 + 10, { size: 28, weight: 700, color: col('muted'), align: 'right' });
    y += restH + gap;
  }
  if (rhythm) rhythmCard(S, y - gap + 24, rhythmH);
}
setsSlide.label = 'Sets';

// The longest set, one bar per landing: bar height = jump height; double unders stand out.
function rhythmCard(S, y, h) {
  const { ctx, col, a } = S;
  const bouts = a.bouts;
  const k = bouts.reduce((m, b, i) => (b.jumps > bouts[m].jumps ? i : m), 0);
  const Ls = bouts[k].landings;
  const x = PAD, w = CW;
  box(ctx, x, y, w, h, 36, col('surface'));
  cardHead(S, x, y, w, bouts.length === 1 ? 'Jump by jump' : `Set ${k + 1}, jump by jump`, 'bar height = jump height');
  const L = x + 36, R = x + w - 36, T = y + 112, B = y + h - 66;
  const hs = Ls.map((l) => heightCm(l.airtime));
  // Scaled to this set's highest jump (the dashboard's 15 cm floor would leave a share card mostly empty).
  const top = Math.max(...hs, 0.1);
  const maxH = Math.max(top * 1.12, 3);
  text(ctx, `highest ${one(top)} cm`, L, T - 14, { size: 22, weight: 600, color: col('muted') });
  const bw = (R - L) / Math.max(Ls.length, 24);
  Ls.forEach((l, j) => {
    const bh = Math.max(6, (hs[j] / maxH) * (B - T));
    const bx = L + j * bw + bw * 0.18, bwid = Math.max(1.5, bw * 0.64);
    const c = l.kind === 'double' ? 'c-rest' : l.kind === 'alt' ? 'c-move' : 'c-jump';
    box(ctx, bx, B - bh, bwid, bh, Math.min(bwid / 2, 8), col(c));
    if (l.kind === 'double' && bwid >= 4) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = col('ink');
      ctx.beginPath();
      ctx.roundRect(bx, B - bh, bwid, bh, Math.min(bwid / 2, 8));
      ctx.stroke();
    }
  });
  ctx.fillStyle = col('fill-strong');
  ctx.fillRect(L, B + 2, R - L, 3);
  const items = [['c-jump', 'single']];
  if (Ls.some((l) => l.kind === 'double')) items.push(['c-rest', 'double under']);
  if (Ls.some((l) => l.kind === 'alt')) items.push(['c-move', 'alternate step']);
  legend(S, items, x + 12, w - 24, y + h - 24, 24);
}

// ---------- slide 4: skills and bests ----------

// Bests in order of interest. Display rounding is what is compared, so "new best" is never a tie.
const BESTS = [
  { key: 'jumps', label: 'Jumps', show: (v) => [num(v), ''], r: Math.round },
  { key: 'jumpTimeS', label: 'Jump time', show: (v) => [mmss(v), ''], r: Math.floor },
  { key: 'longestStreak', label: 'Longest streak', show: (v) => [num(v), ''], r: Math.round },
  { key: 'bestJpm10s', label: 'Best pace', show: (v) => [String(Math.round(v)), '/min'], r: Math.round },
  { key: 'doubleUnders', label: 'Double unders', show: (v) => [num(v), ''], r: Math.round },
  { key: 'maxHeightCm', label: 'Highest jump', show: (v) => [one(v), 'cm'], r: (v) => Math.round(v * 10) },
  { key: 'avgJpm', label: 'Average pace', show: (v) => [String(Math.round(v)), '/min'], r: Math.round },
  { key: 'sets', label: 'Sets', show: (v) => [num(v), ''], r: Math.round },
];

function skillsSlide(S) {
  const { ctx, col, a, t, assets, history } = S;
  const earlier = history?.earlier || [];
  const won = (history?.badges || []).filter((b) => b?.name).slice(0, 3);
  const noun = S.day ? 'day' : 'session';
  title(S, 'Skills & bests', earlier.length ? `Compared with your ${num(earlier.length)} earlier ${plural(earlier.length, noun)}` : `Your first tracked ${noun}: the numbers to beat`);

  // Per skill: jumps, sets, time and double unders, biggest first.
  const du = {};
  for (const b of a.bouts) du[b.skill] = (du[b.skill] || 0) + b.doubles;
  const skills = Object.entries(a.skills || {}).sort((p, q) => q[1].jumps - p[1].jumps);

  // Bests: this session's value, and the best of the sessions before it.
  // Six of them: the ones this session has (in BESTS order), then zeros that an earlier session beat.
  const rows = BESTS.map((d) => {
    const v = t[d.key] || 0;
    const prev = Math.max(0, ...earlier.map((s) => s?.[d.key] || 0));
    return { ...d, v, prev, isNew: earlier.length > 0 && d.r(v) > d.r(prev), same: earlier.length > 0 && d.r(v) === d.r(prev) };
  });
  const pick = new Set([...rows.filter((b) => b.v > 0), ...rows.filter((b) => b.v <= 0 && b.prev > 0)].slice(0, 6));
  const bests = rows.filter((b) => pick.has(b));

  // Heights: section label, skill tiles (what is left, up to 380), bests grid, badges strip.
  const labelH = 50, secGap = 28, tileGap = 16;
  const bRows = Math.ceil(bests.length / 3), bTile = 144;
  const bestsH = bests.length ? labelH + bRows * bTile + (bRows - 1) * tileGap : 0;
  const badgeH = won.length ? 112 : 0;
  const cols = skills.length <= 3 ? skills.length : 2;
  const sRows = Math.ceil(skills.length / cols);
  const free = BOTTOM - TOP - labelH - (bestsH ? secGap + bestsH : 0) - (badgeH ? secGap + badgeH : 0);
  const sTile = Math.min(sRows === 1 ? 380 : 220, Math.floor((free - (sRows - 1) * tileGap) / sRows));
  const block = labelH + sRows * sTile + (sRows - 1) * tileGap + (bestsH ? secGap + bestsH : 0) + (badgeH ? secGap + badgeH : 0);
  let y = TOP + Math.max(0, Math.floor((BOTTOM - TOP - block) / 2));

  // Skills.
  const dus = t.doubleUnders || 0;
  text(ctx, skills.length === 1 ? 'Skill' : 'Skills', PAD, y + 32, { size: 30, weight: 800, color: col('ink') });
  text(ctx, `${num(t.jumps)} jumps${dus ? ` · ${num(dus)} ${plural(dus, 'double under')}` : ''}`, PAD + CW, y + 32, { size: 24, weight: 600, color: col('muted'), align: 'right', maxW: CW - 160 });
  y += labelH;
  const tw = (CW - (cols - 1) * tileGap) / cols;
  setFont(ctx, 800, 30); // the column tiles' name size: every tile keeps room for the longest name
  const nameRows = Math.max(...skills.map(([key]) => wrap(ctx, skillName(key), tw - 56, 2).length));
  skills.forEach(([key, s], k) => {
    const x = PAD + (k % cols) * (tw + tileGap), ty = y + Math.floor(k / cols) * (sTile + tileGap);
    skillTile(S, x, ty, tw, sTile, key, s, du[key] || 0, nameRows);
  });
  y += sRows * sTile + (sRows - 1) * tileGap;

  // Personal bests.
  if (bests.length) {
    y += secGap;
    text(ctx, 'Personal bests', PAD, y + 32, { size: 30, weight: 800, color: col('ink') });
    const nNew = bests.filter((b) => b.isNew).length;
    if (earlier.length) text(ctx, nNew ? `${nNew} new ${plural(nNew, 'best')}` : 'no new bests this time', PAD + CW, y + 32, { size: 24, weight: 600, color: col('muted'), align: 'right' });
    y += labelH;
    const bw = (CW - 2 * tileGap) / 3;
    bests.forEach((b, k) => {
      const x = PAD + (k % 3) * (bw + tileGap), ty = y + Math.floor(k / 3) * (bTile + tileGap);
      bestTile(S, x, ty, bw, bTile, b, earlier.length > 0);
    });
    y += bestsH - labelH;
  }

  // Badges this session unlocked.
  if (won.length) {
    y += secGap;
    box(ctx, PAD, y, CW, badgeH, 32, col('surface'));
    const cw = CW / won.length;
    won.forEach((b, k) => {
      const x = PAD + k * cw + 24, m = 84;
      const img = assets.badges[b.art];
      if (img) ctx.drawImage(img, x, y + (badgeH - m) / 2, m, m);
      else box(ctx, x, y + (badgeH - m) / 2, m, m, m / 2, col('c-progress'));
      const tx = x + m + 18, tmax = cw - m - 18 - 40;
      text(ctx, 'Badge unlocked', tx, y + 46, { size: 22, weight: 700, color: col('muted'), maxW: tmax, min: 16 });
      text(ctx, b.name, tx, y + 84, { size: 32, weight: 800, color: col('ink'), maxW: tmax, min: 20 });
    });
  }
}
skillsSlide.label = 'Skills and bests';

// Lines of text placed top-down from y: [string, size, weight, alpha]. Returns the block's height.
const ASC = 0.74; // Manrope cap height, as a share of the font size
function stackHeight(lines, gap) {
  return lines.reduce((h, l, k) => h + l[1] * ASC + (k ? gap : 0), 0);
}

// One skill: its pastel tile with the full-body sprite, the name, jumps, sets and time.
function skillTile(S, x, y, w, h, key, s, du, nameRows = 1) {
  const { ctx, col, assets } = S;
  box(ctx, x, y, w, h, 36, col(SKILL_FILL[key] || 'c-jump'));
  ctx.fillStyle = col('on-c');
  const art = assets.sprites[key];
  const unit = `${s.sets} ${plural(s.sets, 'set')} · ${mmss(s.timeS)}${du ? ` · ${num(du)} DU` : ''}`;
  const name = skillName(key);
  const words = (tx, top, tw, nameSize, vSize, uSize, nameLines, rows = nameLines.length) => {
    let yy = top;
    setFont(ctx, 800, nameSize);
    for (const l of nameLines) {
      yy += nameSize * ASC;
      text(ctx, l, tx, yy, { size: nameSize, weight: 800, maxW: tw, min: 18 });
      yy += nameSize * 0.42;
    }
    yy += (rows - nameLines.length) * nameSize * (ASC + 0.42) + vSize * ASC + vSize * 0.1;
    const vw = text(ctx, num(s.jumps), tx, yy, { size: vSize, weight: 800, maxW: tw * 0.7 });
    text(ctx, ' jumps', tx + vw, yy, { size: Math.round(uSize * 1.15), weight: 700, maxW: Math.max(40, tw - vw) });
    yy += uSize * 0.5 + uSize * ASC + 6;
    ctx.globalAlpha = 0.75;
    text(ctx, unit, tx, yy, { size: uSize, weight: 600, maxW: tw, min: 16 });
    ctx.globalAlpha = 1;
  };
  if (w >= 600 || h < 200) {
    // Wide or short: words on the left, the figure on the right.
    const sz = Math.min(h - 16, w * 0.4);
    if (art) ctx.drawImage(art.img, x + w - sz - 24, y + (h - sz) / 2, sz, sz);
    const tx = x + 32, tw = w - sz - 80;
    const big = h >= 240;
    const [nameSize, vSize, uSize] = big ? [42, 92, 28] : [28, 50, 21];
    setFont(ctx, 800, nameSize);
    const nameLines = big ? wrap(ctx, name, tw, 2) : [name];
    const block = nameLines.length * nameSize * (ASC + 0.42) + vSize * (ASC + 0.1) + uSize * (0.5 + ASC) + 6;
    words(tx, y + (h - block) / 2, tw, nameSize, vSize, uSize, nameLines);
  } else {
    // A column: the figure on top, the words under it.
    const tw = w - 56, nameSize = 30, vSize = 56, uSize = 22;
    setFont(ctx, 800, nameSize);
    const nameLines = wrap(ctx, name, tw, 2);
    const rows = Math.max(nameRows, nameLines.length);
    const block = rows * nameSize * (ASC + 0.42) + vSize * (ASC + 0.1) + uSize * (0.5 + ASC) + 6;
    const top = y + h - 26 - block;
    const sz = Math.min(w - 40, top - y - 18);
    if (art && sz > 40) ctx.drawImage(art.img, x + (w - sz) / 2, y + 12, sz, sz);
    words(x + 28, top, tw, nameSize, vSize, uSize, nameLines, rows);
  }
}

// One best: label, this session's value, and how it compares with the sessions before it.
function bestTile(S, x, y, w, h, b, compared) {
  const { ctx, col } = S;
  box(ctx, x, y, w, h, 32, b.isNew ? col('accent') : col('surface'));
  const ink = b.isNew ? col('accent-ink') : col('ink');
  const quiet = b.isNew ? col('accent-ink') : col('muted');
  const [value, unit] = b.show(b.v);
  const top = compared ? 0 : 14; // without a comparison line, the value sits lower
  text(ctx, b.label, x + 26, y + 40 + top, { size: 24, weight: 700, color: quiet, maxW: w - 52 });
  setFont(ctx, 700, 24);
  const uw = unit ? ctx.measureText(` ${unit}`).width : 0;
  const vw = text(ctx, value, x + 26, y + 94 + top, { size: 52, weight: 800, color: ink, maxW: w - 52 - uw, min: 28 });
  if (unit) text(ctx, ` ${unit}`, x + 26 + vw, y + 94 + top, { size: 24, weight: 700, color: quiet });
  if (!compared) return;
  const [pv, pu] = b.show(b.prev);
  const was = `${pv}${pu ? ` ${pu}` : ''}`;
  const note = b.isNew ? (b.prev > 0 ? `New best · was ${was}` : 'New best') : b.same ? 'Equals your best' : `Your best ${was}`;
  text(ctx, note, x + 26, y + 128, { size: 22, weight: b.isNew ? 800 : 600, color: quiet, maxW: w - 52, min: 16 });
}

// ---------- rendering ----------

async function loadAssets(col, a, goalS, history, slides) {
  const dur = a?.totals?.durationS || 0;
  const logoEl = document.querySelector('.logo-mark');
  const keys = [...new Set((a?.bouts || []).map((b) => b.skill))];
  const sprite = async (k) => {
    const img = await loadImage(`assets/skills/${k}.webp`);
    if (img) return { img };
    // The sprite failed to load: the app's line figure (icons.js puts it on window) stands in.
    const svg = window.__fig?.(k);
    const fig = svg ? await svgImage(svg, col, 512) : null;
    return fig ? { img: fig, fig: true } : null;
  };
  const wantSkills = slides.includes(setsSlide) || slides.includes(skillsSlide);
  const badgeArt = slides.includes(skillsSlide) ? (history?.badges || []).map((b) => b.art).filter(Boolean) : [];
  const [logo, ring, hero, sprites, badges] = await Promise.all([
    logoEl ? svgImage(logoEl.outerHTML, col, 96) : null,
    svgImage(ringSVG({ bins: a?.bins, binS: a?.binS || 1, durationS: dur, goalS }).split('</svg>')[0] + '</svg>', col, 640),
    loadImage('assets/skills/hero.webp'),
    wantSkills ? Promise.all(keys.map(async (k) => [k, await sprite(k)])).then(Object.fromEntries) : {},
    Promise.all(badgeArt.map(async (src) => [src, await loadImage(src)])).then(Object.fromEntries),
  ]);
  return { logo, ring, hero, sprites, badges };
}

// Renders the slides and resolves to a list of PNG blobs, in carousel order. Each blob carries a
// `label` (Summary, Over the session, …). `analysis` is the app's analyze() result (or null);
// `history` = { earlier: [summary of each earlier session], badges: [{ name, desc, art }] won in this one }.
// A day also passes `day` = { from, to, sessions: [{ startedAt, jumps, jumpTimeS }] }, its analyses joined in
// `analysis`, and earlier days in history.earlier.
export async function renderShareSlides({ session, analysis, goalS = 1800, history = null, day = null, max = Infinity }) {
  const col = colorResolver();
  try {
    await Promise.all([`800 200px ${FONT}`, `700 40px ${FONT}`, `600 30px ${FONT}`].map((f) => document.fonts.load(f).catch(() => {})));
    const a = analysis;
    const t = a?.totals || {};
    const hasSets = !!a?.bouts?.length;
    const slides = [summarySlide];
    if (hasSets && t.jumps > 0) slides.push(overTimeSlide, setsSlide, skillsSlide);
    slides.length = Math.min(slides.length, max);
    const assets = await loadAssets(col, a, goalS, history, slides);
    const out = [];
    for (let k = 0; k < slides.length; k++) {
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      ctx.textBaseline = 'alphabetic';
      const S = { ctx, col, a, t, session, goalS, assets, history, day };
      background(S);
      header(S);
      slides[k](S);
      footer(S, k, slides.length);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) continue;
      blob.label = day && slides[k] === overTimeSlide ? 'Over the day' : slides[k].label;
      out.push(blob);
    }
    return out;
  } finally {
    col.done();
  }
}

// The first slide alone, as one PNG blob: the original single-card API, kept for an app.js that
// predates the carousel (a phone can briefly run an older cached app.js beside this file).
export async function renderShareCard(opts) {
  const [first] = await renderShareSlides({ ...opts, max: 1 });
  return first || null;
}
