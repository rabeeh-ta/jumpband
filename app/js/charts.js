// Hand-drawn SVG charts in the app's pastel style. Each function returns an SVG string.

import { ACT } from './analysis.js';

// Every colour is a CSS variable so charts follow the light / dark theme (see css/style.css).
// SVG presentation attributes can't hold var(), so the charts set colours through style="".
export const COLORS = {
  ink: 'var(--ink)',
  muted: 'var(--muted)',
  bg: 'var(--bg)',
  card: 'var(--surface)',
  track: 'var(--fill)',
  nodata: 'var(--fill-strong)',
  dial: 'var(--dial)',
  jump: 'var(--c-jump)',
  move: 'var(--c-move)',
  rest: 'var(--c-rest)',
  progress: 'var(--c-progress)',
  accent: 'var(--accent)',
  accentDeep: 'var(--accent-deep)',
  onC: 'var(--on-c)',
  neg: 'var(--neg)',
};
export const ACT_COLOR = {
  [ACT.JUMP]: COLORS.jump,
  [ACT.MOVE]: COLORS.move,
  [ACT.REST]: COLORS.rest,
  [ACT.NODATA]: COLORS.nodata,
};
export const ACT_NAME = { [ACT.JUMP]: 'Jumping', [ACT.MOVE]: 'Moving', [ACT.REST]: 'Resting', [ACT.NODATA]: 'No data' };

const f = (x) => (Math.round(x * 10) / 10).toString();

// Runs of equal activity; runs shorter than minS are absorbed by the previous run.
export function activityRuns(bins, binS, minS = 8) {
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

function arcPath(cx, cy, r, a0, a1) {
  const p = (a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${f(x0)} ${f(y0)} A${r} ${r} 0 ${large} 1 ${f(x1)} ${f(y1)}`;
}

// Session ring: a clock of the workout (goalS = full circle) filled with activity arcs.
// Arcs are thick "sausages" with round ends that stay inside their own time span; a run too short
// for a full sausage becomes a slim radial capsule. A thin ink arc outside the ring traces elapsed
// time up to the "now" dot, so the clock reads clearly from the first minute. Time still to come
// is a dotted dial. `badges` = {act: html} drawn on the middle of that activity's longest arc.
// `animateFrom`: arcs with this index or later ease in (pass 0 on screen entry, the previous run
// count while live, or Infinity for none). The svg reports its run count in data-runs.
export function ringSVG({ bins, binS, durationS, goalS = 1800, badges = {}, animateFrom = Infinity }) {
  const S = 320, cx = 160, cy = 160, r = 122, w = 38;
  const total = Math.max(goalS, durationS);
  const runs = bins ? activityRuns(bins, binS, Math.max(8, total / 100)) : [];
  const gap = 5 / r; // ~5 px between arcs
  const P = (a, rad) => [cx + rad * Math.sin(a), cy - rad * Math.cos(a)];
  const nowA = (Math.min(durationS, total) / total) * 2 * Math.PI;
  let out = `<svg viewBox="0 0 ${S} ${S}" class="ring" aria-hidden="true" data-runs="${runs.length}">`;
  // Dial for the time still to come: one dot per 30 s of the goal, a bigger one every 5 min.
  const ticks = 60;
  for (let k = 0; k < ticks; k++) {
    const a = (k / ticks) * 2 * Math.PI;
    if (durationS > 0 && a < nowA + 0.12) continue;
    const [x, y] = P(a, r);
    out += `<circle cx="${f(x)}" cy="${f(y)}" r="${k % 10 ? 2.4 : 3.6}" style="fill:${k % 10 ? COLORS.nodata : COLORS.dial}"/>`;
  }
  const longest = {};
  runs.forEach((run, i) => {
    const a0 = (run.start / total) * 2 * Math.PI + gap / 2;
    const a1 = (run.end / total) * 2 * Math.PI - gap / 2;
    const len = Math.max(0, (a1 - a0) * r);
    const c = ACT_COLOR[run.act];
    const anim = i >= animateFrom ? ` class="arc-in" style="stroke:${c};animation-delay:${Math.round((animateFrom === 0 ? a0 / (2 * Math.PI) : 0) * 500)}ms"` : ` style="stroke:${c}"`;
    if (len > w + 1) {
      const inset = w / 2 / r;
      out += `<path d="${arcPath(cx, cy, r, a0 + inset, a1 - inset)}" pathLength="1" fill="none"${anim} stroke-width="${w}" stroke-linecap="round"/>`;
    } else {
      const sw = Math.max(len, 7), m = (a0 + a1) / 2, half = (w - sw) / 2;
      const [x0, y0] = P(m, r - half), [x1, y1] = P(m, r + half);
      out += `<path d="M${f(x0)} ${f(y0)} L${f(x1)} ${f(y1)}" pathLength="1" fill="none"${anim} stroke-width="${f(sw)}" stroke-linecap="round"/>`;
    }
    if (!longest[run.act] || len > longest[run.act].len) longest[run.act] = { len, mid: (a0 + a1) / 2 };
  });
  // Elapsed trace + "now" dot just outside the ring.
  if (durationS > 0 && durationS < total) {
    const ro = r + w / 2 + 9;
    if (nowA > 0.03) out += `<path d="${arcPath(cx, cy, ro, 0, nowA)}" fill="none" style="stroke:${COLORS.ink}" stroke-width="2.5" stroke-linecap="round" opacity=".28"/>`;
    const [x, y] = P(nowA, ro);
    out += `<circle cx="${f(x)}" cy="${f(y)}" r="4.5" style="fill:${COLORS.ink}"/>`;
  }
  out += '</svg>';
  let badgeHtml = '';
  const size = f(((w - 2) / S) * 100);
  for (const [act, html] of Object.entries(badges)) {
    const L = longest[act];
    if (!L || L.len < w * 0.6) continue;
    const [bx, by] = P(L.mid, r);
    // On a sausage the badge melts into the arc; on a short run it sits on the ring as its own bead.
    badgeHtml += `<div class="ring-badge${L.len < w * 1.4 ? ' solo' : ''}" style="left:${f((bx / S) * 100)}%;top:${f((by / S) * 100)}%;width:${size}%;background:${ACT_COLOR[act]}">${html}</div>`;
  }
  return out + badgeHtml;
}

// Tiny preview ring for the palette picker: the four meanings plus the accent in the middle.
export function miniRingSVG() {
  const cx = 20, cy = 20, r = 14, w = 6;
  const segs = [[0.15, 1.75, COLORS.jump], [2.25, 3.25, COLORS.move], [3.75, 5.0, COLORS.rest], [5.5, 5.9, COLORS.progress]];
  let out = `<svg viewBox="0 0 40 40" aria-hidden="true">`;
  for (const [a0, a1, c] of segs) out += `<path d="${arcPath(cx, cy, r, a0, a1)}" fill="none" style="stroke:${c}" stroke-width="${w}" stroke-linecap="round"/>`;
  return out + `<circle cx="${cx}" cy="${cy}" r="5" style="fill:${COLORS.accent}"/></svg>`;
}

// Thin activity strip for under a time chart.
export function stripSVG(bins, binS, durationS, width = 340, height = 12) {
  const runs = activityRuns(bins, binS, 2);
  const total = Math.max(durationS, 1);
  let out = `<svg viewBox="0 0 ${width} ${height}" class="strip" preserveAspectRatio="none">`;
  for (const r of runs) {
    const x = (r.start / total) * width, w = Math.max(1, ((r.end - r.start) / total) * width);
    out += `<rect x="${f(x)}" y="0" width="${f(w)}" height="${height}" style="fill:${ACT_COLOR[r.act]}"/>`;
  }
  return out + '</svg>';
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Speed (jumps/min) over session time, with an activity strip below. breaks: seconds where a day's next
// session starts, each marked with an upright line.
export function speedSVG(series, bins, binS, durationS, breaks = []) {
  const W = 340, H = 150, padL = 30, padB = 22, padT = 10;
  const ok = (p) => Number.isFinite(p.jpm);
  const pts = series.filter(ok);
  const total = Math.max(durationS, 60);
  // The scale always holds every point: it stretches below 60 and above 160 when the session does.
  const ymax = Math.max(160, ...pts.map((p) => p.jpm)) * 1.08;
  const ymin = Math.min(60, ...pts.map((p) => p.jpm));
  const X = (t) => padL + (Math.min(Math.max(t, 0), total) / total) * (W - padL - 6);
  const Y = (v) => padT + (1 - (v - ymin) / (ymax - ymin)) * (H - padT - padB);
  let out = `<svg viewBox="0 0 ${W} ${H}" class="chart">`;
  // A dashed line every 40 /min inside the scale (80, 120, 160 for most sessions), every 80 on a tall one.
  const gs = ymax - ymin > 200 ? 80 : 40;
  for (let v = Math.floor(ymin / gs) * gs + gs; v <= ymax; v += gs) {
    out += `<line x1="${padL}" x2="${W - 6}" y1="${f(Y(v))}" y2="${f(Y(v))}" style="stroke:${COLORS.track}" stroke-dasharray="3 5"/>`;
    out += `<text x="${padL - 6}" y="${f(Y(v) + 4)}" text-anchor="end" class="axis">${v}</text>`;
  }
  for (const t of breaks) out += `<line x1="${f(X(t))}" x2="${f(X(t))}" y1="${padT}" y2="${H - padB + 10}" style="stroke:${COLORS.muted}" stroke-width="1.4" stroke-dasharray="2 3"/>`;
  // Line segments, broken where there is no jumping.
  let seg = [];
  const segs = [];
  for (const p of series) {
    if (!ok(p)) { if (seg.length) segs.push(seg); seg = []; } else seg.push(p);
  }
  if (seg.length) segs.push(seg);
  for (const s of segs) {
    const d = s.map((p, k) => `${k ? 'L' : 'M'}${f(X(p.t + 2.5))} ${f(Y(p.jpm))}`).join(' ');
    if (s.length > 1) {
      out += `<path d="${d} L${f(X(s[s.length - 1].t + 2.5))} ${H - padB} L${f(X(s[0].t + 2.5))} ${H - padB} Z" style="fill:${COLORS.jump};opacity:var(--area-opacity)"/>`;
      out += `<path d="${d}" fill="none" style="stroke:${COLORS.ink}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
    } else {
      out += `<circle cx="${f(X(s[0].t + 2.5))}" cy="${f(Y(s[0].jpm))}" r="2.5" style="fill:${COLORS.ink}"/>`;
    }
  }
  // Time axis + strip
  const step = total > 1500 ? 600 : total > 600 ? 300 : 60;
  for (let t = 0; t <= total; t += step) out += `<text x="${f(X(t))}" y="${H - 2}" text-anchor="middle" class="axis">${mmss(t)}</text>`;
  if (bins) {
    for (const r of activityRuns(bins, binS, 2)) {
      const x0 = X(r.start), x1 = X(r.end);
      out += `<rect x="${f(x0)}" y="${H - padB + 4}" width="${f(Math.max(1, x1 - x0))}" height="6" rx="3" style="fill:${ACT_COLOR[r.act]}"/>`;
    }
  }
  return out + '</svg>';
}

// Rhythm: one bar per jump (height = jump height), double unders stand out.
export function rhythmSVG(landings, maxBars = 48) {
  const L = landings.slice(-maxBars);
  const W = 340, H = 120, pad = 4, base = H - 16;
  if (!L.length) return `<svg viewBox="0 0 ${W} ${H}" class="chart"><text x="${W / 2}" y="${H / 2}" text-anchor="middle" class="axis">Jumps will appear here</text></svg>`;
  const hcm = (l) => ((9.81 * l.airtime * l.airtime) / 8) * 100;
  const maxH = Math.max(15, ...L.map(hcm));
  const bw = (W - pad * 2) / maxBars;
  let out = `<svg viewBox="0 0 ${W} ${H}" class="chart">`;
  out += `<line x1="0" x2="${W}" y1="${base}" y2="${base}" style="stroke:${COLORS.track}"/>`;
  L.forEach((l, k) => {
    const h = Math.max(3, (hcm(l) / maxH) * (base - 8));
    const x = pad + k * bw + bw * 0.18;
    const c = l.kind === 'double' ? COLORS.rest : l.kind === 'alt' ? COLORS.move : COLORS.jump;
    out += `<rect x="${f(x)}" y="${f(base - h)}" width="${f(bw * 0.64)}" height="${f(h)}" rx="${f(bw * 0.32)}" style="fill:${c};stroke:${COLORS.ink}" stroke-width="${l.kind === 'double' ? 1.4 : 0}"/>`;
  });
  out += `<text x="${pad}" y="${H - 2}" class="axis">older</text><text x="${W - pad}" y="${H - 2}" text-anchor="end" class="axis">latest</text>`;
  out += `<text x="${W - pad}" y="12" text-anchor="end" class="axis">${f(maxH)} cm</text>`;
  return out + '</svg>';
}

// Jumps per minute of the session, as bars.
export function perMinuteSVG(perMinute) {
  const W = 340, H = 110, padB = 18;
  const n = Math.max(perMinute.length, 10);
  const max = Math.max(50, ...perMinute);
  const bw = W / n;
  let out = `<svg viewBox="0 0 ${W} ${H}" class="chart">`;
  perMinute.forEach((v, k) => {
    const h = (v / max) * (H - padB - 14);
    out += `<rect x="${f(k * bw + bw * 0.15)}" y="${f(H - padB - h)}" width="${f(bw * 0.7)}" height="${f(Math.max(h, v ? 2 : 0))}" rx="${f(Math.min(6, bw * 0.35))}" style="fill:${v ? COLORS.progress : COLORS.track}"/>`;
    if (v === max && v > 0) out += `<text x="${f(k * bw + bw / 2)}" y="${f(H - padB - h - 4)}" text-anchor="middle" class="axis">${v}</text>`;
  });
  const step = n > 20 ? 10 : 5;
  for (let k = 0; k < n; k += step) out += `<text x="${f(k * bw + bw / 2)}" y="${H - 3}" text-anchor="middle" class="axis">${k}m</text>`;
  return out + '</svg>';
}

// Live |accel| over the last few seconds.
export function sparkSVG(values, maxG = 8) {
  const W = 340, H = 70;
  if (!values.length) return `<svg viewBox="0 0 ${W} ${H}" class="chart"></svg>`;
  const n = values.length;
  const d = values.map((v, k) => `${k ? 'L' : 'M'}${f((k / (n - 1 || 1)) * W)} ${f(H - 4 - (Math.min(v, maxG) / maxG) * (H - 8))}`).join(' ');
  const y1 = H - 4 - (1 / maxG) * (H - 8);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" preserveAspectRatio="none"><line x1="0" x2="${W}" y1="${f(y1)}" y2="${f(y1)}" style="stroke:${COLORS.track}" stroke-dasharray="3 5"/><path d="${d}" fill="none" style="stroke:${COLORS.ink}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}

// History: jumps per calendar day, oldest left and today right. A day without jumps keeps its slot as a
// short stub, so the gaps between training days show. days: [{ label, value, today, act }], where act
// (data-act) makes the column tappable.
export function daysSVG(days) {
  const W = 340, H = 118, padB = 18, padT = 16;
  const n = days.length, bw = W / n;
  const max = Math.max(50, ...days.map((d) => d.value));
  const top = days.reduce((a, d) => (d.value > a.value ? d : a), days[0]);
  let out = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Jumps per day, last ${n} days">`;
  days.forEach((d, k) => {
    const x = k * bw, base = H - padB;
    const h = (d.value / max) * (base - padT);
    if (d.value) out += `<rect x="${f(x + bw * 0.18)}" y="${f(base - Math.max(h, 3))}" width="${f(bw * 0.64)}" height="${f(Math.max(h, 3))}" rx="${f(Math.min(6, bw * 0.3))}" style="fill:${COLORS.progress}"/>`;
    else out += `<rect x="${f(x + bw * 0.3)}" y="${base - 4}" width="${f(bw * 0.4)}" height="4" rx="2" style="fill:${COLORS.track}"/>`;
    if (d === top && d.value) out += `<text x="${f(x + bw / 2)}" y="${f(base - h - 5)}" text-anchor="middle" class="axis">${Math.round(d.value).toLocaleString()}</text>`;
    out += `<text x="${f(x + bw / 2)}" y="${H - 3}" text-anchor="middle" class="axis"${d.today ? ` style="fill:${COLORS.ink}"` : ''}>${d.label}</text>`;
    if (d.act) out += `<rect data-act="${d.act}" x="${f(x)}" y="0" width="${f(bw)}" height="${H}" fill="transparent" style="cursor:pointer"/>`;
  });
  return out + '</svg>';
}

// Rough width of an .axis label (Manrope 10px, semibold) in viewBox units, a little generous.
const labelW = (s) => [...String(s)].reduce((w, ch) => w + (/[\p{L}\p{N}]/u.test(ch) ? 6.4 : 3.2), 0);
// Whether any two labels ({ x: centre, y: baseline, w }) would touch.
const labelsClash = (ls, lineH = 11, gap = 3) =>
  ls.some((a, i) => ls.some((b, j) => j > i && Math.abs(a.y - b.y) < lineH && Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap));

// A day's page: jumps per session in the order they happened, start time under each bar.
// items: [{ label, value, act }]. A few sessions sit centred at a steady width rather than stretching.
// Every bar shows its count while the counts fit; once they'd overlap (many sessions, 4-digit counts),
// only the biggest session keeps its count, as on the days chart. A start time that would touch the
// one before it is left out.
export function sessionsSVG(items) {
  const W = 340, H = 128, padB = 18, padT = 18, base = H - padB;
  const n = items.length, bw = W / Math.max(n, 7), x0 = (W - n * bw) / 2;
  const max = Math.max(50, ...items.map((d) => d.value));
  const bars = items.map((d, k) => {
    const h = Math.max(3, (d.value / max) * (base - padT)), s = Math.round(d.value).toLocaleString();
    return { d, x: x0 + k * bw, h, s, cx: x0 + k * bw + bw / 2, w: labelW(s) };
  });
  const top = bars.reduce((a, b) => (b.d.value > a.d.value ? b : a), bars[0]);
  const countAll = !labelsClash(bars.map((b) => ({ x: b.cx, y: base - b.h - 5, w: b.w })));
  let out = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Jumps per session, earliest first">`;
  out += `<line x1="0" x2="${W}" y1="${base}" y2="${base}" style="stroke:${COLORS.track}"/>`;
  let prevX = -Infinity, prevW = 0;
  for (const { d, x, h, s, cx } of bars) {
    out += `<rect x="${f(x + bw * 0.2)}" y="${f(base - h)}" width="${f(bw * 0.6)}" height="${f(h)}" rx="${f(Math.min(8, bw * 0.3))}" style="fill:${COLORS.jump}"/>`;
    if (countAll || d === top.d) out += `<text x="${f(cx)}" y="${f(base - h - 5)}" text-anchor="middle" class="axis" style="fill:${COLORS.ink}">${s}</text>`;
    const lw = d.label ? labelW(d.label) : 0;
    if (lw && cx - prevX >= (lw + prevW) / 2 + 3) {
      out += `<text x="${f(cx)}" y="${H - 3}" text-anchor="middle" class="axis">${d.label}</text>`;
      prevX = cx; prevW = lw;
    }
    if (d.act) out += `<rect data-act="${d.act}" x="${f(x)}" y="0" width="${f(bw)}" height="${H}" fill="transparent" style="cursor:pointer"/>`;
  }
  return out + '</svg>';
}
