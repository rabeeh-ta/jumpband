// Jump detection and session analytics from ankle IMU data. Pure functions: no DOM, no BLE.
//
// v1 detector, tuned on a filmed session (2026-12-20, basic bounce at ~105/min: 22 of 22 landings found,
// none extra; recordings/session3 + its video). A landing = |accel| peak above impactG, preceded by enough
// "light" time: since the previous landing (at most flightSearchS back), |accel| spends at least
// minLightS under lightG and dips below lowG at least once. While airborne the ankle is in free fall and
// reads light, but the leg also tucks and swings, so the light phase is broken up rather than one clean
// ~0 g window (v0 demanded that and found only 8 of the 22). Walking and handling never get this light:
// their lowest reading before a step stayed above 0.5 g.
// v2 sets (2026-12-20, filmed session 5: bounces, a one-two alternate step and double unders mixed in
// one set; the video's soundtrack gave every rope turn). The rope keeps a steady beat (~0.47 s there)
// whatever the feet do, and the band only feels its own foot, so a set is read against that beat:
//   • a landing one beat after the last: 1 jump (bounce, both feet together)
//   • about two beats after, the foot up meanwhile: the other foot took the beat in between (alternate
//     step), 2 jumps
//   • 1.2–1.75 beats after and landing much harder than the set's usual: a double under (1 jump, 2 turns)
// Walking never forms a set: its band-foot landings are 1.0–1.4 s apart with the foot up only ~0.1–0.2 s,
// and a set has to start with real beats or with alternate steps where the foot is up longer. 3 stomps
// about 1 s apart look like alternate steps, so a set of only alternate steps needs minAltLandings.
// Double-under landings barely read light (45–75 ms: the knees tuck), so minLightS is short and the
// rhythm, not the light time, does the filtering.
// Checked against video + soundtrack: session 5 counts 86 of 87 jumps; session 6 (60 fps) 106 of 107, with
// all 5 double unders found at the right jumps; the slow basic bounce 22 of 22, plus 1 false double
// under on the hard final landing; walking and stomps 2 s apart: 0.

export const DEFAULTS = {
  impactG: 2.5, // landing peak must exceed this (g); real landings were 3.2–15 g, steps up to 3.5 g
  lightG: 0.8, // airborne: |a| below this counts as light (g)
  minLightS: 0.04, // …for at least this long before the landing (bounce 80–200 ms, double under 45–60 ms)
  lowG: 0.5, // …and |a| must dip below this at least once (real: 0.04–0.41 g, walking: 0.52 g and up)
  flightSearchS: 0.6, // look at most this far back (and never past the previous landing)
  refractoryS: 0.18, // two landings closer than this are one landing
  beatMaxS: 0.75, // landings at most this far apart are one beat apart (80/min and faster)
  maxGapS: 1.15, // longer gaps end the set; gaps over beatMaxS need the alternate-step evidence below
  altMinLightS: 0.2, // alternate step: band foot up at least this long (filmed 225–330 ms, walking ≤200 ms)
  minBoutLandings: 3,
  minAltLandings: 4, // a set with no single-beat gaps needs this many landings (3 stomps are not a set)
  beatQuantile: 0.35, // the set's beat = this quantile of its single-beat gaps
  altBeats: 1.6, // a gap of at least this many beats = the other foot landed in between (filmed 1.8–2.1)
  duBeats: 1.2, // a double under lands 1.2–1.6 beats after the last landing (filmed: 1.24–1.46)…
  duPeakRatio: 1.6, // …and at least this many times harder than the set's median landing (filmed 11–22 g vs 5.5 g)
  binS: 1, // activity timeline resolution
};

export const STATUS = { MISSING: 0, SAMPLE: 1, IDLE: 2 };
export const ACT = { NODATA: 0, REST: 1, MOVE: 2, JUMP: 3 };

// Skill of a set, from the kinds of its landings. Jumps are counted per landing (landing.jumps): 1 for a
// bounce or a double under (2 rope turns, 1 jump), 2 for an alternate step (the other foot's landing in
// between). High knees is kept for old sessions; nothing is filmed for it yet, so it is not guessed.
export const SKILLS = {
  bounce: { name: 'Basic bounce' },
  alternate: { name: 'Alternate step' },
  highknees: { name: 'High knees' },
  double: { name: 'Double unders' },
  mixed: { name: 'Singles + double unders' },
};

// Per-sample features: |accel| in g and |gyro| in dps. Idle samples read as 1 g / 0 dps.
export function computeFeatures(raw, status, n, accRange = 16, gyrRange = 2000) {
  const aS = accRange / 32768, gS = gyrRange / 32768;
  const amag = new Float32Array(n);
  const gmag = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (status[i] === STATUS.SAMPLE) {
      const o = i * 6;
      amag[i] = Math.hypot(raw[o], raw[o + 1], raw[o + 2]) * aS;
      gmag[i] = Math.hypot(raw[o + 3], raw[o + 4], raw[o + 5]) * gS;
    } else if (status[i] === STATUS.IDLE) {
      amag[i] = 1;
      gmag[i] = 0;
    } else {
      amag[i] = NaN;
      gmag[i] = NaN;
    }
  }
  return { amag, gmag };
}

export function detectLandings(amag, gmag, n, hz, p = DEFAULTS) {
  const W = Math.round(0.04 * hz); // peak must be the max within ±40 ms
  const refr = Math.round(p.refractoryS * hz);
  const search = Math.round(p.flightSearchS * hz);
  const minLight = Math.round(p.minLightS * hz);
  const out = [];

  for (let i = 1; i < n - 1; i++) {
    const a = amag[i];
    if (!(a >= p.impactG) || !(a >= amag[i - 1]) || !(a > amag[i + 1])) continue;
    let isMax = true;
    for (let k = Math.max(0, i - W); k <= Math.min(n - 1, i + W); k++) {
      if (amag[k] > a) { isMax = false; break; }
    }
    if (!isMax) continue;

    // Airborne test: light time between the previous landing (or flightSearchS back) and this one.
    const prev = out[out.length - 1];
    const from = Math.max(0, i - search, prev ? prev.i + W : 0);
    const to = i - Math.round(0.02 * hz);
    let light = 0, minA = Infinity;
    for (let k = from; k < to; k++) {
      const v = amag[k];
      if (v < p.lightG) light++;
      if (v < minA) minA = v;
    }
    if (light < minLight || !(minA < p.lowG)) continue;

    // Leg rotation over the stride before landing (high knees swing the leg a lot).
    let strideGyro = 0;
    for (let q = Math.max(0, i - Math.round(0.8 * hz)); q < i; q++) if (gmag[q] > strideGyro) strideGyro = gmag[q];

    // airtime ≈ the light time (it undercounts a little: the leg is not light for the whole flight)
    const landing = { i, t: i / hz, peakG: a, airtime: light / hz, strideGyro };
    if (prev && i - prev.i < refr) {
      if (a > prev.peakG) out[out.length - 1] = landing;
      continue;
    }
    out.push(landing);
  }
  return out;
}

function quantile(xs, q) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

function median(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function makeBout(cur, p) {
  const gaps = [];
  for (let k = 1; k < cur.length; k++) gaps.push(cur[k].t - cur[k - 1].t);
  const beats = gaps.filter((g) => g <= p.beatMaxS);
  if (beats.length < 2 && cur.length < p.minAltLandings) return null;
  // The beat: single-beat gaps plus half of each two-beat (alternate step) gap, taken at the fast end,
  // since double unders and hesitations only ever lengthen a gap (a plain median drifted to 0.52 s in
  // session 6, where the rope's beat was 0.475 s).
  const pool = beats.concat(gaps.filter((g) => g > p.beatMaxS).map((g) => g / 2));
  const beat = beats.length >= 2 ? quantile(pool, p.beatQuantile) : median(gaps) / 2;
  const peak = median(cur.map((l) => l.peakG));
  let doubles = 0, alts = 0, jumps = 0;
  cur.forEach((l, k) => {
    const r = k ? gaps[k - 1] / beat : 1;
    if (r >= p.altBeats) { l.kind = 'alt'; l.jumps = 2; alts++; }
    else if (r >= p.duBeats && l.peakG >= peak * p.duPeakRatio) { l.kind = 'double'; l.jumps = 1; doubles++; }
    else { l.kind = 'single'; l.jumps = 1; }
    jumps += l.jumps;
  });
  // Airtime. A double under's ankle barely reads light (knees tucked), so time it from the rhythm instead:
  // the gap before it minus the usual ground contact (beat minus a single's airtime). Filmed: 0.36–0.40 s
  // in the air; this gives 0.32–0.37 s. An alternate step's light time is the band foot's lift, not the
  // body's flight, so it stays out of the set's height.
  const singles = cur.filter((l) => l.kind === 'single');
  const contact = singles.length >= 3 ? Math.max(0.1, beat - median(singles.map((l) => l.airtime))) : 0.25;
  cur.forEach((l, k) => { if (l.kind === 'double' && k) l.airtime = Math.max(l.airtime, gaps[k - 1] - contact); });
  const flights = cur.filter((l) => l.kind !== 'alt');
  const skill = doubles >= cur.length * 0.6 ? 'double'
    : doubles ? 'mixed'
    : alts >= (cur.length - 1) * 0.5 ? 'alternate'
    : 'bounce';
  const start = cur[0].t, end = cur[cur.length - 1].t;
  const dur = Math.max(end - start, 1e-6);
  return {
    landings: cur,
    skill,
    doubles,
    start,
    end,
    durationS: dur,
    jumps,
    beatS: beat,
    // jumps per minute (the first landing starts the clock)
    jpm: ((jumps - cur[0].jumps) * 60) / dur,
    airtime: median((flights.length ? flights : cur).map((l) => l.airtime)),
    peakG: peak,
  };
}

export function groupBouts(landings, hz, p = DEFAULTS) {
  const bouts = [];
  let cur = [], altJoined = false;
  const flush = () => {
    const b = cur.length >= p.minBoutLandings ? makeBout(cur, p) : null;
    if (b) bouts.push(b);
    cur = []; altJoined = false;
  };
  for (const l of landings) {
    if (cur.length) {
      const gap = l.t - cur[cur.length - 1].t;
      // Past one beat, only an alternate step keeps the set going: the band foot up long enough for the
      // other foot to take the beat (once a set has shown that, it keeps going without the check).
      const alt = gap > p.beatMaxS && gap <= p.maxGapS && (altJoined || l.airtime >= p.altMinLightS);
      if (gap > p.beatMaxS && !alt) flush();
      else if (alt) altJoined = true;
    }
    cur.push(l);
  }
  flush();
  return bouts;
}

export const heightCm = (airtime) => ((9.81 * airtime * airtime) / 8) * 100;

// Full analysis of a session. `data` = { raw, status, n, hz, accRange, gyrRange }.
export function analyze(data, params = {}) {
  const p = { ...DEFAULTS, ...params };
  const { raw, status, n, hz } = data;
  const { amag, gmag } = data.features || computeFeatures(raw, status, n, data.accRange, data.gyrRange);
  const landings = detectLandings(amag, gmag, n, hz, p);
  const bouts = groupBouts(landings, hz, p);

  // Activity timeline in bins.
  const binN = Math.round(p.binS * hz);
  const nBins = Math.ceil(n / binN);
  const bins = new Uint8Array(nBins);
  for (let b = 0; b < nBins; b++) {
    let present = 0, idle = 0, sum = 0, sum2 = 0, gsum = 0, cnt = 0;
    for (let i = b * binN; i < Math.min(n, (b + 1) * binN); i++) {
      if (status[i] === STATUS.MISSING) continue;
      present++;
      if (status[i] === STATUS.IDLE) idle++;
      sum += amag[i]; sum2 += amag[i] * amag[i]; gsum += gmag[i]; cnt++;
    }
    if (present < binN * 0.3) { bins[b] = ACT.NODATA; continue; }
    const mean = sum / cnt, sd = Math.sqrt(Math.max(0, sum2 / cnt - mean * mean));
    const still = idle / present > 0.5 || (sd < 0.06 && gsum / cnt < 15);
    bins[b] = still ? ACT.REST : ACT.MOVE;
  }
  for (const bt of bouts) {
    const b0 = Math.max(0, Math.floor((bt.start - 0.25) / p.binS));
    const b1 = Math.min(nBins - 1, Math.floor((bt.end + 0.25) / p.binS));
    for (let b = b0; b <= b1; b++) bins[b] = ACT.JUMP;
  }

  // Totals. Each bin counts its real length: the last one is usually partial, so jumping + moving +
  // resting + no data add up to the session's duration (counting it whole overshot by up to a second).
  const secs = { [ACT.NODATA]: 0, [ACT.REST]: 0, [ACT.MOVE]: 0, [ACT.JUMP]: 0 };
  for (let b = 0; b < nBins; b++) secs[bins[b]] += (Math.min(n, (b + 1) * binN) - b * binN) / hz;
  const totalJumps = bouts.reduce((s, b) => s + b.jumps, 0);
  const jumpLandings = bouts.flatMap((b) => b.landings);
  const boutTime = bouts.reduce((s, b) => s + b.durationS, 0);
  const avgJpm = boutTime > 0 ? (bouts.reduce((s, b) => s + b.jumps - b.landings[0].jumps, 0) * 60) / boutTime : 0;

  // Best 10 s window of rope turns, inside sets. A set shorter than 10 s has no full window: it is one
  // window at its own pace (its real length, not ×6, which read a 5 s set at half speed). Those count only
  // when no set lasts 10 s, so a short burst doesn't stand for 10 s of jumping. Never below the average.
  let best10 = 0, bestShort = 0;
  for (const b of bouts) {
    const L = b.landings;
    if (L[L.length - 1].t - L[0].t < 10) { bestShort = Math.max(bestShort, b.jpm); continue; }
    for (let s = 0, e = 0, sum = 0; s < L.length; s++) {
      while (e < L.length && L[e].t - L[s].t < 10) sum += L[e++].jumps;
      if (e < L.length) best10 = Math.max(best10, sum * 6);
      sum -= L[s].jumps;
    }
  }

  // Speed over time: rope turns per minute in 5 s bins (null outside sets).
  const speedBinS = 5;
  const nSpeed = Math.ceil(n / hz / speedBinS);
  const speed = new Array(nSpeed).fill(null);
  for (const b of bouts) {
    for (let k = 1; k < b.landings.length; k++) {
      const dt = b.landings[k].t - b.landings[k - 1].t;
      const sb = Math.floor(b.landings[k].t / speedBinS);
      if (speed[sb] === null) speed[sb] = [];
      speed[sb].push((60 * b.landings[k].jumps) / dt);
    }
  }
  const speedSeries = speed.map((v, k) => ({ t: k * speedBinS, jpm: v ? median(v) : null }));

  // Jumps per minute of session.
  const nMin = Math.ceil(n / hz / 60);
  const perMinute = new Array(nMin).fill(0);
  for (const b of bouts) {
    for (const l of b.landings) perMinute[Math.floor(l.t / 60)] += l.jumps;
  }

  // Skills summary.
  const skills = {};
  for (const b of bouts) {
    const s = (skills[b.skill] ||= { jumps: 0, timeS: 0, sets: 0 });
    s.jumps += b.jumps; s.timeS += b.durationS; s.sets++;
  }

  // Current state (last 2 s) and live speed.
  const last = nBins - 1;
  const lastBout = bouts[bouts.length - 1];
  const nowT = n / hz;
  const inBout = lastBout && nowT - lastBout.end < 1.5;
  let liveJpm = null;
  if (inBout) {
    const L = lastBout.landings.slice(-7);
    let j = 0;
    for (let k = 1; k < L.length; k++) j += L[k].jumps;
    liveJpm = L.length > 1 ? (60 * j) / (L[L.length - 1].t - L[0].t) : null;
  }
  const state = inBout ? ACT.JUMP : last >= 0 ? bins[Math.max(0, last - 1)] : ACT.NODATA;

  const airtimes = jumpLandings.filter((l) => l.kind !== 'alt').map((l) => l.airtime);
  return {
    params: p,
    landings,
    bouts,
    bins,
    binS: p.binS,
    speedSeries,
    perMinute,
    skills,
    totals: {
      durationS: n / hz,
      jumps: totalJumps,
      landings: jumpLandings.length,
      jumpTimeS: secs[ACT.JUMP],
      moveTimeS: secs[ACT.MOVE],
      restTimeS: secs[ACT.REST],
      nodataS: secs[ACT.NODATA],
      sets: bouts.length,
      avgJpm,
      bestJpm10s: Math.max(best10 || bestShort, avgJpm),
      longestStreak: bouts.reduce((m, b) => Math.max(m, b.jumps), 0),
      doubleUnders: bouts.reduce((s, b) => s + b.doubles, 0),
      avgAirtimeS: median(airtimes),
      avgHeightCm: heightCm(median(airtimes)),
      maxHeightCm: heightCm(airtimes.length ? Math.max(...airtimes) : 0),
      avgImpactG: median(jumpLandings.map((l) => l.peakG)),
    },
    current: { state, jpm: liveJpm, streak: inBout ? lastBout.jumps : 0, skill: inBout ? lastBout.skill : null },
  };
}

// One day from its sessions' analyses, in the same shape analyze() returns, so the dashboard and the share
// images draw a day like a session. parts: [{ analysis, startedAt }], earliest first. The sessions are laid
// end to end (the time between them isn't part of the day); `breaks` holds where each later one starts, in
// seconds. Nothing is detected again: a set never spans two sessions, and the day's numbers are its sessions'.
export function mergeAnalyses(parts) {
  const bins = [], bouts = [], speedSeries = [], breaks = [], skills = {};
  const sum = { durationS: 0, jumpTimeS: 0, moveTimeS: 0, restTimeS: 0, nodataS: 0 };
  let off = 0, best = 0, maxH = 0;
  parts.forEach(({ analysis: a, startedAt }, session) => {
    if (session) {
      breaks.push(off);
      speedSeries.push({ t: off, jpm: null }); // the speed line stops at a break
    }
    for (const b of a.bins) bins.push(b);
    for (const p of a.speedSeries) speedSeries.push({ t: p.t + off, jpm: p.jpm });
    for (const b of a.bouts) {
      bouts.push({
        ...b, session, at: startedAt + b.start * 1000, start: b.start + off, end: b.end + off,
        landings: b.landings.map((l) => ({ ...l, t: l.t + off })),
      });
    }
    for (const [k, s] of Object.entries(a.skills)) {
      const d = (skills[k] ||= { jumps: 0, timeS: 0, sets: 0 });
      d.jumps += s.jumps; d.timeS += s.timeS; d.sets += s.sets;
    }
    for (const k in sum) sum[k] += a.totals[k];
    best = Math.max(best, a.totals.bestJpm10s);
    maxH = Math.max(maxH, a.totals.maxHeightCm);
    off += a.bins.length * a.binS;
  });
  const landings = bouts.flatMap((b) => b.landings);
  const perMinute = new Array(Math.ceil(off / 60)).fill(0);
  for (const l of landings) perMinute[Math.floor(l.t / 60)] += l.jumps;
  const boutTime = bouts.reduce((s, b) => s + b.durationS, 0);
  const airtime = median(landings.filter((l) => l.kind !== 'alt').map((l) => l.airtime));
  return {
    landings, bouts, bins, binS: parts[0]?.analysis.binS || 1, speedSeries, perMinute, skills, breaks,
    totals: {
      ...sum,
      jumps: bouts.reduce((s, b) => s + b.jumps, 0),
      landings: landings.length,
      sets: bouts.length,
      avgJpm: boutTime > 0 ? (bouts.reduce((s, b) => s + b.jumps - b.landings[0].jumps, 0) * 60) / boutTime : 0,
      bestJpm10s: best,
      longestStreak: bouts.reduce((m, b) => Math.max(m, b.jumps), 0),
      doubleUnders: bouts.reduce((s, b) => s + b.doubles, 0),
      avgAirtimeS: airtime,
      avgHeightCm: heightCm(airtime),
      maxHeightCm: maxH,
      avgImpactG: median(landings.map((l) => l.peakG)),
    },
    current: { state: ACT.NODATA, jpm: null, streak: 0, skill: null },
  };
}
