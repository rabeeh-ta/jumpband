import { analyze, ACT, SKILLS, DEFAULTS } from './analysis.js';
import { Session } from './session.js';
import { Band, LIVE, bluetoothSupported } from './ble.js';
import * as store from './store.js';
import * as cloud from './cloud.js';
import { ringSVG, speedSVG, rhythmSVG, perMinuteSVG, sparkSVG, miniRingSVG, COLORS } from './charts.js';
import { ICON, skillArt } from './icons.js';
import { renderShareCard } from './sharecard.js';
import { welcomeView, initInstall, canInstall, isInstalled, isIOS, promptInstall, shouldShowWelcome, skipWelcome, leaveWelcome, welcomeDone, onboardStep, finishAccountStep } from './welcome.js';

const $ = (s) => document.querySelector(s);
const GOAL_S = 30 * 60;
const JUMP_GOAL_S = 15 * 60;

const state = {
  band: null,
  bandState: 'idle',
  bandDetail: '',
  latestSeq: null,
  live: [],
  session: null, // shown on Today: recording, or the one just finished
  analysis: null,
  analyzedVersion: -1,
  view: null, // { session, analysis } when looking at a past session
  tab: 'today',
  params: loadParams(),
  sendAll: localStorage.getItem('sendAll') === '1',
  wakeLock: null,
  lastGapRequest: 0,
  history: [],
};

const recording = () => state.session?.meta.status === 'active';
// Today shows only the session of the band that is connected now (or briefly out of reach): with no band
// connected it shows zeros. The session itself stays saved (History lists it) and comes back on reconnect.
const bandLinked = () => state.bandState === 'connected' || state.bandState === 'reconnecting';
// The middle button: Stop while a session records, Play when the band is connected, otherwise Connect.
const fabMode = () => (recording() && bandLinked() ? 'stop' : state.bandState === 'connected' ? 'play' : 'connect');

// Detection thresholds are not set by hand: they live in analysis.js (DEFAULTS) and are tuned there
// against filmed sessions. Drop any values left over from the old Settings sliders.
function loadParams() {
  try {
    localStorage.removeItem('params');
  } catch {}
  return { ...DEFAULTS };
}

// ---------- formatting ----------
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const num = (x) => Math.round(x).toLocaleString();
const one = (x) => (Math.round(x * 10) / 10).toFixed(1);
const when = (ms) =>
  new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
// Text the user typed (their name) goes into HTML only through this.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Short haptic tick on Android (no-op where unsupported).
const buzz = (pattern) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
};

let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

// ---------- band ----------
function attachBand(band) {
  band.addEventListener('status', async (e) => {
    state.bandState = e.detail.state;
    state.bandDetail = e.detail.detail;
    if (e.detail.state === 'connected') skipWelcome(); // seen it: the app opens straight to its screens from now on
    if (e.detail.state === 'connected' && document.body.classList.contains('is-welcome')) {
      await leaveWelcome($('#view'));
      state.tab = 'today';
      window.scrollTo(0, 0);
    }
    if (e.detail.state === 'connected') {
      try {
        await onBandConnected();
      } catch (err) {
        toast(`Band error: ${err.message}`);
      }
    }
    renderChrome();
    if (state.tab !== 'band' || document.body.classList.contains('is-welcome')) render();
  });
  band.addEventListener('info', (e) => {
    const seq = e.detail.info.seq;
    if (state.latestSeq === null || seq > state.latestSeq) state.latestSeq = seq;
  });
  band.addEventListener('samples', onSamples);
  band.addEventListener('idle', onIdle);
}

async function connectBand() {
  if (state.band) state.band.disconnect();
  state.latestSeq = null;
  state.live = [];
  const band = new Band();
  attachBand(band);
  state.band = band;
  try {
    await band.connect();
    localStorage.setItem('bandAuto', '1'); // reconnect by itself after a reload
  } catch (err) {
    if (err.name !== 'NotFoundError') toast(err.message || 'Could not connect');
    state.band = null;
    state.bandState = 'idle';
    renderChrome();
    render();
  }
}

// Sessions: Play starts one, Stop saves it. A dropped link or an app reload picks the open session up again
// and catches up; switching the band off and on ends it. What the band recorded before the first Play of a
// power-on can be added with the coach's "Add it".
async function onBandConnected() {
  const band = state.band;
  const info = band.info;
  if (recording() && state.session.meta.boot !== info.boot) await finishSession('Your last session was saved to History.');
  if (recording()) {
    // the link dropped mid-session (or the app reloaded): carry on and catch up
    const s = state.session;
    await band.streamFrom(s.resumeSeq(), state.sendAll);
    if (info.seq - s.resumeSeq() > 400) toast('Catching up on what the band recorded');
    return;
  }
  state.session = null;
  state.analysis = null;
  state.analyzedVersion = -1;
  // Skipped before connecting? Offer what the band recorded since power-on, if no session used it yet.
  const used = (await store.listSessions()).some((m) => m.boot === info.boot);
  state.catchupS = used ? 0 : Math.min(info.seq, info.cap || info.seq) / info.hz;
  await band.streamFrom(LIVE, state.sendAll);
}

// Play: a session from now on. fromPowerOn: from the oldest data the band still holds (the "Add it" offer).
async function startSession(fromPowerOn = false) {
  const band = state.band;
  const info = band?.info;
  if (!band || state.bandState !== 'connected' || !info) return connectBand();
  if (recording()) return;
  const now = Math.max(state.latestSeq ?? 0, info.seq);
  const startSeq = fromPowerOn ? Math.max(0, now - (info.cap || 0) + 1000) : now;
  state.session = new Session({
    deviceName: band.name,
    boot: info.boot,
    startSeq,
    startedAt: Date.now() - ((now - startSeq) * 1000) / info.hz,
    hz: info.hz,
    accRange: info.acc,
    gyrRange: info.gyr,
  });
  state.catchupS = 0;
  state.analysis = null;
  state.analyzedVersion = -1;
  state.view = null;
  await store.saveSession(state.session);
  store.requestPersistence();
  acquireWakeLock();
  buzz(30);
  await band.streamFrom(startSeq, state.sendAll);
  if (fromPowerOn && now - startSeq > 400) toast('Adding what the band recorded');
  render();
}

// Stop: save it to History; Today keeps showing it (with Share) until the next Play.
async function stopSession() {
  if (!recording()) return;
  await finishSession();
  if (state.band && state.bandState === 'connected') await state.band.streamFrom(LIVE, state.sendAll);
}

function pushLive(v) {
  state.live.push(v);
  if (state.live.length > 240) state.live.splice(0, state.live.length - 240);
}

function onSamples(e) {
  const { seq, count, flags, view, offset, arrival } = e.detail;
  if (state.latestSeq === null || seq + count > state.latestSeq) state.latestSeq = seq + count;
  if (!(flags & 1)) {
    const sc = (state.band.info?.acc || 16) / 32768;
    for (let k = 0; k < count; k += 4) {
      const o = offset + k * 12;
      pushLive(Math.hypot(view.getInt16(o, true), view.getInt16(o + 2, true), view.getInt16(o + 4, true)) * sc);
    }
  }
  const s = state.session;
  if (recording() && state.band.info?.boot === s.meta.boot) {
    s.addSamples(seq, count, view, offset);
    if (!(flags & 1)) s.noteArrival(seq, count, arrival);
    checkGap(seq);
  }
}

function onIdle(e) {
  const { seq, end, flags } = e.detail;
  if (state.latestSeq === null || end > state.latestSeq) state.latestSeq = end;
  if (!(flags & 1)) for (let k = 0; k < 10; k++) pushLive(1);
  const s = state.session;
  if (recording() && state.band.info?.boot === s.meta.boot) {
    s.addIdle(seq, end);
    checkGap(seq);
  }
}

// The band streams in order, so data beyond our first hole means we missed something: ask again.
function checkGap(seq) {
  const s = state.session;
  const cap = state.band.info?.cap || 0;
  if (cap && state.latestSeq - cap > s.resumeSeq()) s.giveUpBefore(state.latestSeq - cap); // overwritten on the band
  if (seq > s.resumeSeq() && performance.now() - state.lastGapRequest > 3000) {
    state.lastGapRequest = performance.now();
    state.band.streamFrom(s.resumeSeq(), state.sendAll).catch(() => {});
  }
}

// ---------- session ----------
function summarize(a) {
  const t = a.totals;
  return {
    jumps: t.jumps, durationS: t.durationS, jumpTimeS: t.jumpTimeS, avgJpm: t.avgJpm, bestJpm10s: t.bestJpm10s,
    doubleUnders: t.doubleUnders, longestStreak: t.longestStreak, sets: t.sets, maxHeightCm: t.maxHeightCm,
  };
}

async function finishSession(msg) {
  const s = state.session;
  if (!s || !recording()) return;
  s.meta.status = 'done';
  s.meta.endedAt = Date.now();
  state.analysis = analyze(s.analysisInput(), state.params);
  state.analyzedVersion = s.version;
  s.meta.summary = summarize(state.analysis);
  await store.saveSession(s, true);
  await loadPastSessions();
  cloud.sync();
  releaseWakeLock();
  toast(msg || `Saved: ${num(s.meta.summary.jumps)} jumps`);
  buzz([25, 70, 25]);
  render();
}

async function markSync() {
  if (!state.band || state.bandState !== 'connected') return toast('Connect the band first');
  await state.band.mark();
  if (recording()) state.session.addMarker(state.latestSeq ?? 0, 'app');
  toast('Sync mark saved');
  buzz(15);
}

async function acquireWakeLock() {
  try {
    state.wakeLock = await navigator.wakeLock?.request('screen');
  } catch {}
}
function releaseWakeLock() {
  state.wakeLock?.release?.();
  state.wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && recording()) acquireWakeLock();
  if (document.visibilityState === 'hidden' && recording()) store.saveSession(state.session);
});

// ---------- export ----------
async function exportSession(s, share) {
  const stamp = new Date(s.meta.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const meta = { ...s.meta, exportedAt: Date.now(), format: 'jumpband-v1', columns: 'see CSV header', params: state.params };
  const csv = new File([s.toCSV()], `jump-${stamp}.csv`, { type: 'text/csv' });
  const json = new File([JSON.stringify(meta, null, 2)], `jump-${stamp}.json`, { type: 'application/json' });
  if (share && navigator.canShare?.({ files: [csv, json] })) {
    try {
      await navigator.share({ files: [csv, json], title: `Jump session ${stamp}` });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  for (const f of [csv, json]) downloadFile(f);
}

function downloadFile(f) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- share card ----------
// Draws the session as an image, shows it in a sheet, then hands it to the phone's share menu.
let sharing = false;
async function openShare(s, a) {
  if (!s) return toast('No session to share yet');
  if (sharing) return;
  sharing = true;
  try {
    a = a || analyze(s.analysisInput(), state.params);
    const blob = await renderShareCard({ session: s, analysis: a, goalS: GOAL_S });
    if (!blob) return toast('Could not draw the share image');
    const stamp = new Date(s.meta.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const file = new File([blob], `jump-${stamp}.png`, { type: 'image/png' });
    const t = a.totals;
    const text = `${num(t.jumps)} jumps · ${mmss(t.jumpTimeS)} of jumping${t.doubleUnders ? ` · ${num(t.doubleUnders)} double unders` : ''}. Tracked with JumpBand.`;
    const url = URL.createObjectURL(blob);
    const dlg = document.createElement('dialog');
    dlg.className = 'share-sheet';
    dlg.innerHTML = `<div class="sheet-body">
      <div class="sheet-head"><h3>Share your session</h3><button class="round" data-close aria-label="Close">${ICON.close}</button></div>
      <img class="share-preview" src="${url}" alt="Session card: ${num(t.jumps)} jumps">
      <div class="btn-grid"><button class="pill dark" data-share>${ICON.share}<span>Share image</span></button><button class="pill soft" data-save>${ICON.download}<span>Save image</span></button></div>
      <button class="sheet-link" data-data>Send the raw data instead (CSV + JSON)</button></div>`;
    document.body.append(dlg);
    dlg.addEventListener('close', () => { URL.revokeObjectURL(url); dlg.remove(); });
    dlg.addEventListener('click', async (e) => {
      if (e.target === dlg || e.target.closest('[data-close]')) return dlg.close();
      if (e.target.closest('[data-save]')) { downloadFile(file); return toast('Image saved'); }
      if (e.target.closest('[data-data]')) { dlg.close(); return exportSession(s, true); }
      if (e.target.closest('[data-share]')) {
        if (navigator.canShare?.({ files: [file] })) {
          try {
            await navigator.share({ files: [file], text });
            dlg.close();
          } catch (err) {
            if (err.name !== 'AbortError') toast('Sharing failed. Save the image instead.');
          }
        } else {
          downloadFile(file);
          toast('This browser can’t share images: saved it instead');
        }
      }
    });
    dlg.showModal();
  } finally {
    sharing = false;
  }
}

// ---------- coach ----------
// The card on Today: what to do next, live numbers while you jump, a tip while you rest. A situation
// ({ key, pose, cta, act, msgs }) has 1–4 messages ({ id, tag, text, sub, meter }) that take turns every
// 8 s; a live set's numbers change in place. Only numbers the app measured: no made-up stats.
const COACH_TURN_MS = 8000;
const POSES = ['strap', 'phone', 'ready', 'jump', 'rest', 'win'];
const FORM_TIPS = [
  { id: 'feet', text: 'Land on the <b>balls of your feet</b>.', sub: 'Knees soft, heels just off the floor.' },
  { id: 'hops', text: 'Keep the hops small: <b>1–2 cm</b>.', sub: 'Just enough for the rope to pass.' },
  { id: 'wrists', text: 'Turn the rope with your <b>wrists</b>.', sub: 'Small circles, hands near your hips.' },
  { id: 'elbows', text: 'Keep your <b>elbows close</b> to your sides.', sub: 'The rope stays even and your shoulders relax.' },
];
const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;

// Finished sessions, newest first, for comparisons. render() is sync and runs every second while live,
// so the list is read here once and again whenever sessions change.
let pastSessions = [];
async function loadPastSessions() {
  try {
    pastSessions = (await store.listSessions()).filter((m) => !m.demo && m.status !== 'active' && m.summary);
  } catch {}
}
const earlier = (s) => pastSessions.filter((m) => m.id !== s.meta.id && m.startedAt < s.meta.startedAt);

const weightTip = () =>
  profile.weightKg ? null : { id: 'weight', tag: 'Calories', text: 'Add your weight in <b>Profile</b>.', sub: 'Then I can estimate the calories you burn.' };

// The first badge still to win, with how close the best session so far came.
function nextBadgeTip() {
  const x = BADGES.find((b) => !badges.unlocked[b.id]);
  if (!x) return null;
  const v = Math.min(badges.best[x.key], x.goal);
  return {
    id: `next-${x.id}`, tag: 'Next badge', text: `<b>${x.name}</b>: ${x.desc.charAt(0).toLowerCase()}${x.desc.slice(1)}.`,
    sub: v && x.goal > 1 ? `Your best so far: <b>${num(v)}</b>.` : 'Press <b>play</b> and go for it.', meter: x.goal > 1 ? [v, x.goal] : null,
  };
}

// Live set: the count and pace, then a target to chase: Unbroken 50, else your best streak before this set.
function liveSetMsg(a, s) {
  const cur = a.current, bout = a.bouts[a.bouts.length - 1], n = cur.streak;
  const text = `<b>${num(n)}</b> in a row at <b>${Math.round(cur.jpm)}</b>/min`;
  const ub = BADGES.find((b) => b.id === 'unbroken50');
  const best = Math.max(0, ...earlier(s).map((m) => m.summary.longestStreak || 0), ...a.bouts.slice(0, -1).map((b) => b.jumps));
  let sub, meter = null;
  if (!badges.unlocked[ub.id] && n < ub.goal) [sub, meter] = [`<b>${ub.goal - n}</b> more for <b>${ub.name}</b>.`, [n, ub.goal]];
  else if (best >= 10 && n < best) [sub, meter] = [`<b>${num(best - n)}</b> to beat your best, <b>${num(best)}</b> in a row.`, [n, best]];
  else if (best >= 10) [sub, meter] = [`New best streak! Your old one was <b>${num(best)}</b>.`, [1, 1]];
  else sub = a.totals.bestJpm10s ? `Best 10 s pace today: <b>${Math.round(a.totals.bestJpm10s)}</b>/min.` : 'Keep going!';
  return { id: 'live', tag: `Set ${a.bouts.length}${bout.doubles ? ` · ${num(bout.doubles)} DU` : ''}`, text, sub, meter, live: true };
}

function coachSituation(a, s) {
  const band = state.bandState;
  if (!bluetoothSupported() && !state.band)
    return { key: 'nobt', pose: 'phone', msgs: [{ id: 'nobt', tag: 'Bluetooth', text: 'This browser can’t use Bluetooth.', sub: 'Open this page in <b>Chrome</b> on your Android phone.' }] };
  if (!state.band || band === 'idle' || band === 'disconnected')
    return {
      key: 'idle', pose: 'strap', cta: 'Connect band', act: 'connect', icon: 'bluetooth', msgs: [
        { id: 'strap', tag: 'Wearing tip', text: 'Strap the band on the <b>outside of your ankle</b>.', sub: 'Snug, so it can’t bounce. Then switch it on.' },
        { id: 'power', tag: 'Power', text: 'The band has no battery.', sub: 'A small <b>USB-C</b> power bank in a sock or pocket runs it.' },
        { id: 'memory', tag: 'Memory', text: 'The band remembers about <b>55 min</b>.', sub: 'Connect any time: every jump since power-on counts.' },
      ],
    };
  if (band === 'connecting')
    return { key: 'connecting', pose: 'phone', msgs: [{ id: 'connecting', tag: 'Connecting', text: 'Connecting to the band…', sub: 'Keep it switched on and close to your phone.' }] };
  if (band === 'reconnecting')
    return { key: 'away', pose: 'phone', cta: 'Band details', act: 'tab:band', msgs: [{ id: 'away', tag: 'Out of reach', text: 'Band out of reach.', sub: 'It keeps recording on its own. I’ll catch up when it’s back.' }] };
  if (!s && state.catchupS > 60)
    return { key: 'catchup', pose: 'phone', cta: 'Add it', act: 'catchup', msgs: [{ id: 'catchup', tag: 'Catch up', text: `<b>${mmss(state.catchupS)}</b> recorded before you connected.`, sub: 'Add it as a session, or press <b>play</b> to start fresh.' }] };
  if (!s)
    return {
      key: 'ready', pose: 'ready', msgs: [
        { id: 'play', tag: 'Ready', text: 'Connected. Press <b>play</b> when you’re ready.', sub: 'Warm up first: a minute of easy bounces.' },
        { id: 'wrists', tag: 'Form tip', text: FORM_TIPS[2].text, sub: 'Elbows close to your sides. Then press <b>play</b>.' },
        nextBadgeTip(),
        weightTip(),
      ].filter(Boolean),
    };
  if (!a || (recording() && !a.totals.jumps))
    return { key: 'wait', pose: 'jump', msgs: [{ id: 'wait', tag: 'Recording', text: 'Recording. Start jumping!', sub: 'I start counting at your first few jumps.' }] };
  const t = a.totals, cur = a.current, sets = a.bouts.length, last = a.bouts[sets - 1];
  if (recording() && cur.state === ACT.JUMP && cur.jpm) return { key: `set${sets}`, pose: cur.skill || 'jump', msgs: [liveSetMsg(a, s)] };
  if (!t.jumps)
    return { key: `empty:${s.meta.id}`, pose: 'rest', msgs: [{ id: 'empty', tag: 'Saved', text: 'No jumps in this session.', sub: 'Press <b>play</b> for another go.' }] };
  const bestPace = Math.round(t.bestJpm10s);
  if (recording()) {
    // Resting between sets: the clock since the last landing, that set, then one form tip (a new one each rest).
    const tag = `Resting ${mmss(Math.max(0, t.durationS - last.end))}`;
    const pct = sets > 1 && t.avgJpm ? Math.round((last.jpm / t.avgJpm - 1) * 100) : 0;
    const tip = FORM_TIPS[(sets - 1) % FORM_TIPS.length];
    const century = BADGES.find((b) => b.id === 'century');
    return {
      key: `rest${sets}`, pose: 'rest', msgs: [
        {
          id: 'last', tag, text: `Last set: <b>${num(last.jumps)}</b> jumps in <b>${mmss(last.durationS)}</b>.`,
          sub: pct ? `That’s <span class="${pct < 0 ? 'neg' : 'pos'}">${pct > 0 ? '+' : ''}${pct}%</span> vs your average speed.` : bestPace ? `Best 10 s pace today: <b>${bestPace}</b>/min.` : 'Catch your breath, then go again.',
        },
        { ...tip, tag, sub: tip.id === 'hops' && t.avgHeightCm ? `Yours average <b>${one(t.avgHeightCm)}</b> cm today.` : tip.sub },
        !badges.unlocked[century.id] && t.jumps < century.goal
          ? { id: 'century', tag, text: `<b>${century.goal - t.jumps}</b> more jumps for <b>${century.name}</b>.`, sub: `That’s ${century.desc.toLowerCase()}.`, meter: [t.jumps, century.goal] }
          : null,
      ].filter(Boolean),
    };
  }
  // Saved: the session, then how it compares with the one before, a badge, and the weight tip if missing.
  const prev = earlier(s)[0]?.summary;
  const diff = prev ? t.jumps - (prev.jumps || 0) : 0;
  const won = BADGES.find((x) => badges.unlocked[x.id] >= s.meta.startedAt);
  return {
    key: `saved:${s.meta.id}`, pose: 'win', cta: 'Share', act: 'share', icon: 'share', msgs: [
      {
        id: 'sum', tag: 'Saved', text: `<b>${num(t.jumps)}</b> jumps in <b>${sets}</b> ${plural(sets, 'set')}.`,
        sub: `Best pace <b>${bestPace}</b>/min${t.doubleUnders ? ` · <b>${num(t.doubleUnders)}</b> ${plural(t.doubleUnders, 'double under')}` : ''}.`,
      },
      prev && {
        id: 'prev', tag: 'Vs last time',
        text: diff > 0 ? `<b>${num(diff)}</b> more jumps than last time.` : diff < 0 ? `<b>${num(-diff)}</b> fewer jumps than last time.` : 'As many jumps as last time.',
        sub: `Jump time <b>${mmss(t.jumpTimeS)}</b>, last time <b>${mmss(prev.jumpTimeS || 0)}</b>.`,
      },
      won ? { id: `won-${won.id}`, tag: 'Badge', text: `You unlocked <b>${won.name}</b>!`, sub: `${won.desc}.` } : nextBadgeTip(),
      weightTip(),
    ].filter(Boolean),
  };
}

// The message showing now: the situation's messages take turns, counted from when the situation began.
const coachTurn = { key: null, since: 0 };
function coach(a, s) {
  const c = coachSituation(a, s);
  if (coachTurn.key !== c.key) Object.assign(coachTurn, { key: c.key, since: Date.now() });
  const m = c.msgs[Math.floor((Date.now() - coachTurn.since) / COACH_TURN_MS) % c.msgs.length];
  return { ...c, ...m, id: `${c.key}:${m.id}` };
}

// Pictures: assets/coach/<pose>.png; a live set shows the detected skill's sprite instead. A pose that
// failed once draws the hero sprite straight away, so the 1 s refresh never retries or flashes it.
const coachMissing = new Set();
window.__coachMiss = (img, pose) => {
  coachMissing.add(pose);
  img.setAttribute('onerror', "window.__figMiss(this, 'hero')");
  img.src = 'assets/skills/hero.png';
};
let posesWarm = false;
function warmPoses() {
  if (posesWarm) return;
  posesWarm = true;
  for (const p of POSES) {
    const img = new Image();
    img.onerror = () => coachMissing.add(p);
    img.src = `assets/coach/${p}.png`;
  }
}
function poseHTML(pose) {
  if (SKILLS[pose]) return skillArt(pose, 'coach-fig');
  if (coachMissing.has(pose)) return skillArt('hero', 'coach-fig');
  return `<span class="coach-fig" data-pose="${pose}"><img src="assets/coach/${pose}.png" alt="" decoding="async" onerror="window.__coachMiss(this, '${pose}')"></span>`;
}

const meterPct = ([v, goal]) => `${Math.min(100, (v / goal) * 100).toFixed(1)}%`;
const meterHTML = (meter) => `<div class="coach-meter" role="presentation"><i style="--p:${meterPct(meter)}"></i></div>`;
const layerInner = (m) => `<p class="coach-text${m.live ? ' is-live' : ''}">${m.text}</p>${m.sub ? `<p class="coach-sub">${m.sub}</p>` : ''}${m.meter ? meterHTML(m.meter) : ''}`;
const ctaHTML = (m) => (m.cta ? `<button class="pill dark"${m.act ? ` data-act="${m.act}"` : ''}>${m.icon ? ICON[m.icon] : ''}<span>${m.cta}</span></button>` : '');
function coachHTML(m) {
  return `<div class="coach${m.cta ? ' has-cta' : ''}">
    <div class="coach-art" aria-hidden="true">${poseHTML(m.pose)}</div>
    <div class="eyebrow">Jump coach<span class="coach-tag">${m.tag}</span></div>
    <div class="coach-copy"><div class="coach-layer">${layerInner(m)}</div></div>
    <div class="coach-cta">${ctaHTML(m)}</div></div>`;
}

// The card is kept between Today's 1 s re-renders (see setToday) and patched here. Words crossfade only when
// the message changes; a live set's numbers change in place; the picture crossfades when the pose changes.
const fadeIn = (el, delay = 0) => !reduceMotion.matches && el?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay, easing: 'ease-out', fill: 'backwards' });
function crossfade(stage, html) {
  const old = [...stage.children];
  stage.insertAdjacentHTML('beforeend', html);
  for (const o of old) {
    if (reduceMotion.matches) o.remove();
    else if (!o.classList.contains('is-leaving')) {
      o.classList.add('is-leaving');
      o.setAttribute('aria-hidden', 'true');
      const done = () => o.remove();
      o.animate([{ opacity: getComputedStyle(o).opacity }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished.then(done, done);
    }
  }
  fadeIn(stage.lastElementChild, 90);
}
function patchCoach(el, m) {
  const was = el._coach;
  el._coach = m;
  if (!was) return;
  if (was.pose !== m.pose) crossfade(el.querySelector('.coach-art'), poseHTML(m.pose));
  if (was.tag !== m.tag) {
    const tag = el.querySelector('.coach-tag');
    tag.innerHTML = m.tag;
    if (was.id !== m.id) fadeIn(tag);
  }
  const layer = el.querySelector('.coach-copy').lastElementChild;
  if (was.id !== m.id) crossfade(el.querySelector('.coach-copy'), `<div class="coach-layer">${layerInner(m)}</div>`);
  else if (!!was.sub !== !!m.sub || !!was.meter !== !!m.meter) layer.innerHTML = layerInner(m);
  else {
    if (was.text !== m.text) layer.querySelector('.coach-text').innerHTML = m.text;
    if (m.sub && was.sub !== m.sub) layer.querySelector('.coach-sub').innerHTML = m.sub;
    if (m.meter) layer.querySelector('.coach-meter i').style.setProperty('--p', meterPct(m.meter));
  }
  if (was.cta !== m.cta || was.act !== m.act) {
    const cta = el.querySelector('.coach-cta');
    cta.innerHTML = ctaHTML(m);
    el.classList.toggle('has-cta', !!m.cta);
    fadeIn(cta.firstElementChild);
  }
}
// After the 1 s tick or a render: bring Today's card up to date (messages take turns even when nothing else changes).
let coachShown = null; // the message dashboard() last built the card from
function tickCoach() {
  const el = [...$('#view').children].find((n) => n.classList.contains('coach'));
  if (!el || onStyleGuide() || state.tab !== 'today') return;
  if (!el._coach) {
    el._coach = coachShown;
    warmPoses();
  }
  patchCoach(el, bandLinked() ? coach(state.analysis, state.session) : coach(null, null));
}

// ---------- theme ----------
const themeMode = () => window.jumpTheme?.mode() || 'auto';
const paletteKey = () => window.jumpTheme?.palette() || 'sakura';
const THEME_NAME = { auto: 'Auto', light: 'Light', dark: 'Dark' };
const PALETTES = [
  { key: 'sakura', name: 'Sakura', sub: 'Classic pastel' },
  { key: 'twilight', name: 'Twilight', sub: 'Evening sky' },
  { key: 'matcha', name: 'Matcha', sub: 'Calm and earthy' },
  { key: 'neon', name: 'Neon', sub: 'City night' },
];
const refreshAppearance = () => (state.tab === 'band' || onStyleGuide()) && render(true);
function setTheme(mode) {
  window.jumpTheme?.set(mode);
  refreshAppearance();
}
function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  const next = order[(order.indexOf(themeMode()) + 1) % order.length];
  window.jumpTheme?.set(next);
  const shown = document.documentElement.dataset.theme;
  toast(next === 'auto' ? `Theme: Auto (following your phone: ${shown})` : `Theme: ${THEME_NAME[next]}`);
  refreshAppearance();
}
function setPalette(key) {
  window.jumpTheme?.setPalette(key);
  refreshAppearance();
}

function appearanceHTML() {
  const m = themeMode(), cur = paletteKey();
  return `<div class="field"><span class="field-label">Theme</span>
    <div class="seg" role="radiogroup" aria-label="Theme">${['auto', 'light', 'dark'].map((k) => `<button role="radio" aria-checked="${m === k}" class="${m === k ? 'on' : ''}" data-act="theme-${k}">${THEME_NAME[k]}</button>`).join('')}</div></div>
  <div class="field"><span class="field-label">Palette</span>
    <div class="palettes" role="radiogroup" aria-label="Colour palette">${PALETTES.map((x) => `<button class="pal${cur === x.key ? ' on' : ''}" data-palette="${x.key}" data-act="palette-${x.key}" role="radio" aria-checked="${cur === x.key}"><span class="pal-ring">${miniRingSVG()}</span><span class="pal-name">${x.name}</span><span class="pal-sub">${x.sub}</span></button>`).join('')}</div></div>
  <div class="field"><span class="field-label">Effects</span>
    <label class="toggle"><input type="checkbox" role="switch" data-act="glow" ${window.jumpTheme?.glow() !== false ? 'checked' : ''}><span>Background glow: the soft light behind the app in dark mode, and on share images</span></label></div>`;
}

const skeletonRows = (n) => Array.from({ length: n }, () => '<div class="sk-row"><span class="skeleton sk-circle"></span><div><div class="skeleton sk-line"></div><div class="skeleton sk-line short"></div></div></div>').join('');

// ---------- views ----------
// The live dot pulses on a 1.6 s cycle; the view re-renders every second, so pin the phase to the clock.
const phase = () => `style="--phase:-${Date.now() % 1600}ms"`;

function liveChip(a) {
  if (!state.session || !bandLinked()) return state.bandState === 'connected' ? '<span class="chip ready">ready</span>' : '';
  if (!recording()) return '<span class="chip">saved</span>';
  if (state.bandState === 'reconnecting') return `<span class="chip warn" ${phase()}>catching up later</span>`;
  const st = a?.current.state;
  if (st === ACT.JUMP && a.current.jpm) return `<span class="chip jump" ${phase()}>${Math.round(a.current.jpm)}/min</span>`;
  if (st === ACT.MOVE) return `<span class="chip move" ${phase()}>moving</span>`;
  return `<span class="chip rest" ${phase()}>resting</span>`;
}

// ---------- badges ----------
// Milestones across all sessions (a first few; more later). A badge unlocks once and keeps its date.
// `art` is an optional medal illustration (transparent PNG); while it is missing the icon circle shows.
const BADGES = [
  { id: 'century', name: 'Century', desc: '100 jumps in one session', icon: 'fire', color: COLORS.progress, goal: 100, key: 'jumps', art: 'assets/badges/century.png' },
  { id: 'unbroken50', name: 'Unbroken 50', desc: '50 jumps in a row', icon: 'streak', color: COLORS.jump, goal: 50, key: 'streak', art: 'assets/badges/unbroken50.png' },
  { id: 'double', name: 'Double trouble', desc: 'Your first double under', icon: 'double', color: COLORS.rest, goal: 1, key: 'du', art: 'assets/badges/double.png' },
];
// Art that failed to load once renders as the icon straight away on later renders (no empty flash).
const medalMissing = new Set();
window.__medalMiss = (img) => {
  medalMissing.add(img.dataset.badge);
  img.parentNode?.classList.remove('has-art');
  img.remove();
};
function medalHTML(x) {
  if (!x.art || medalMissing.has(x.id)) return `<span class="medal">${ICON[x.icon]}</span>`;
  return `<span class="medal has-art"><img class="medal-art" src="${x.art}" alt="" loading="lazy" decoding="async" data-badge="${x.id}" onerror="window.__medalMiss(this)">${ICON[x.icon]}</span>`;
}
const badges = { unlocked: JSON.parse(localStorage.getItem('badges') || '{}'), best: { jumps: 0, streak: 0, du: 0 } };

// Fold a session summary into the bests; unlock what it earns (with a toast + buzz when it happens live).
function noteBests(sum, atMs, live) {
  if (!sum) return;
  const b = badges.best;
  b.jumps = Math.max(b.jumps, sum.jumps || 0);
  b.streak = Math.max(b.streak, sum.longestStreak || 0);
  b.du = Math.max(b.du, sum.doubleUnders || 0);
  let changed = false;
  for (const x of BADGES) {
    if (badges.unlocked[x.id] || b[x.key] < x.goal) continue;
    badges.unlocked[x.id] = atMs || Date.now();
    changed = true;
    if (live) {
      toast(`Badge unlocked: ${x.name}!`);
      buzz([30, 60, 30, 60, 80]);
    }
  }
  if (changed) {
    localStorage.setItem('badges', JSON.stringify(badges.unlocked));
    cloud.badgesChanged();
  }
}

function badgesCard() {
  const got = BADGES.filter((x) => badges.unlocked[x.id]).length;
  return `<div class="card"><div class="card-head"><h3>Badges</h3><span>${got} of ${BADGES.length} unlocked</span></div><div class="badges">${BADGES.map((x) => {
    const at = badges.unlocked[x.id];
    const v = Math.min(badges.best[x.key], x.goal);
    const foot = at
      ? `<small class="when">${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</small>`
      : `<div class="bar"><span style="width:${Math.max(4, (v / x.goal) * 100)}%;background:${x.color}"></span></div><small class="when">${x.goal > 1 ? `${num(v)} / ${num(x.goal)}` : 'not yet'}</small>`;
    return `<div class="badge${at ? '' : ' locked'}" style="--c:${x.color}">${medalHTML(x)}<b>${x.name}</b><small class="desc">${x.desc}</small>${foot}</div>`;
  }).join('')}</div></div>`;
}

// ---------- profile ----------
// A few details about the jumper, kept in localStorage on this phone. Weight feeds the calorie estimate.
const PROFILE_NUM = {
  age: { label: 'Age', unit: 'yrs', long: 'years', min: 5, max: 100, dec: 0 },
  heightCm: { label: 'Height', unit: 'cm', long: 'cm', min: 80, max: 230, dec: 0 },
  weightKg: { label: 'Weight', unit: 'kg', long: 'kg', min: 20, max: 250, dec: 1 },
};
// A number in range (rounded to the field's precision), else null.
function profileNum(k, v) {
  const f = PROFILE_NUM[k];
  const x = typeof v === 'number' ? v : parseFloat(v);
  if (!Number.isFinite(x) || x < f.min || x > f.max) return null;
  const r = 10 ** f.dec;
  return Math.round(x * r) / r;
}
const cleanName = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, 30) : '') || null;
function loadProfile() {
  let p = {};
  try {
    p = JSON.parse(localStorage.getItem('profile') || '{}') || {};
  } catch {}
  return { name: cleanName(p.name), age: profileNum('age', p.age), heightCm: profileNum('heightCm', p.heightCm), weightKg: profileNum('weightKg', p.weightKg) };
}
const profile = loadProfile();

// Calories, an estimate: MET × kg × hours of jumping. METs for rope jumping by pace, from the Compendium of
// Physical Activities: slow (< 100 /min) 8.8, moderate (100–120) 11.8, fast 12.3. Null without a weight.
function kcalFor(t) {
  if (!profile.weightKg) return null;
  if (!t) return 0;
  const met = t.avgJpm < 100 ? 8.8 : t.avgJpm < 120 ? 11.8 : 12.3;
  return (met * profile.weightKg * t.jumpTimeS) / 3600;
}

// Header, then lifetime numbers and badges: everything on the profile that is not the form or the account.
async function profileLiveHTML() {
  const list = (await store.listSessions()).filter((m) => !m.demo);
  const liveId = recording() ? state.session.meta.id : null;
  let jumps = 0;
  for (const m of list) if (m.id !== liveId && m.status !== 'active') jumps += m.summary?.jumps || 0;
  if (liveId) jumps += state.analysis?.totals.jumps || 0;
  const n = list.length;
  const name = profile.name;
  const avatar = name ? esc([...name][0].toLocaleUpperCase()) : ICON.person;
  const stat = (v, label) => `<div><b>${num(v)}</b><small>${label}</small></div>`;
  return {
    head: `<div class="page-head prof-head"><span class="avatar" aria-hidden="true">${avatar}</span>
      <div class="prof-id"><h1>${name ? esc(name) : 'Your profile'}</h1><p class="muted">${n ? `${num(n)} session${n === 1 ? '' : 's'} · ${num(jumps)} jumps` : 'No sessions yet'}</p></div></div>`,
    body: `<div class="card lifetime">${stat(jumps, 'Total jumps')}${stat(badges.best.jumps, 'Best session')}${stat(badges.best.streak, 'Longest streak')}</div>
    ${badgesCard()}`,
  };
}

function aboutCardHTML() {
  const numField = (k) => {
    const f = PROFILE_NUM[k];
    return `<label><span class="field-label">${f.label}</span><span class="unit-in"><input class="input" type="number" inputmode="${f.dec ? 'decimal' : 'numeric'}" min="${f.min}" max="${f.max}" step="${f.dec ? '0.1' : '1'}" enterkeyhint="done" data-prof="${k}" value="${profile[k] ?? ''}" aria-label="${f.label} in ${f.long}"><i aria-hidden="true">${f.unit}</i></span></label>`;
  };
  return `<div class="card about"><div class="card-head"><h3>About you</h3><span>All optional</span></div>
    <label class="field"><span class="field-label">Name</span><input class="input" type="text" maxlength="30" autocomplete="given-name" autocapitalize="words" enterkeyhint="done" placeholder="Your name" data-prof="name" value="${esc(profile.name || '')}"></label>
    <div class="field prof-grid">${Object.keys(PROFILE_NUM).map(numField).join('')}</div>
    <p class="muted prof-note">Weight is used to estimate calories burned. ${cloud.acct.me ? 'Saved to your account too.' : 'Everything stays on this phone.'}</p></div>`;
}

// Saves on 'change' (after editing a field). Empty or out-of-range numbers are stored as null.
function saveProfileField(el) {
  const k = el.dataset.prof;
  let msg = 'Profile saved';
  if (k === 'name') {
    profile.name = cleanName(el.value);
    el.value = profile.name || '';
  } else if (k in PROFILE_NUM) {
    const raw = el.value.trim();
    profile[k] = raw === '' ? null : profileNum(k, raw);
    if (raw !== '' && profile[k] === null) {
      const f = PROFILE_NUM[k];
      msg = `${f.label} should be ${f.min}–${f.max} ${f.long}, so it was left empty`;
    }
    el.value = profile[k] ?? '';
  } else return;
  try {
    localStorage.setItem('profile', JSON.stringify(profile));
  } catch {}
  cloud.profileChanged();
  toast(msg);
  if (k === 'name' && state.tab === 'profile') render();
}

function row(icon, color, label, frac, big, small, note = '') {
  return `<div class="row"><span class="row-icon" style="background:${color}">${icon}</span>
    <div class="row-main"><div class="row-label">${label}${note ? `<small>${note}</small>` : ''}</div><div class="bar"><span style="width:${Math.max(2, Math.min(100, frac * 100))}%;background:${color}"></span></div></div>
    <div class="row-val"><b>${big}</b><small>${small}</small></div></div>`;
}

function dashboard(s, a, readOnly) {
  const t = a?.totals;
  const dur = s ? (a ? t.durationS : 0) : 0;
  const kcal = kcalFor(t);
  const ring = ringSVG({
    bins: a?.bins,
    binS: a?.binS || 1,
    durationS: dur,
    goalS: GOAL_S,
    animateFrom: entering ? 0 : ringRunsShown,
    badges: {
      [ACT.JUMP]: skillArt('bounce', 'badge-art'),
      [ACT.MOVE]: skillArt('walk', 'badge-art'),
      [ACT.REST]: skillArt('rest', 'badge-art'),
    },
  });
  const c = readOnly ? null : coach(a, s);
  if (c) coachShown = c;
  // Today has no button row: the middle button connects the band, or shares once it is connected.

  const bouts = a?.bouts || [];
  const landings = bouts.flatMap((b) => b.landings);
  const bigText = t ? num(t.jumps) : '0';
  const statusPill = readOnly
    ? `<span class="chip">${when(s.meta.startedAt)}</span>`
    : s && recording() && bandLinked()
      ? `<span class="chip live" ${phase()}>Live · ${mmss(dur)}</span>`
      : `<span class="chip">${!bandLinked() ? 'Not connected' : s ? 'Saved' : 'Ready'}</span>`;
  return `
  <section class="hero">
    <div class="ring-wrap">${ring}
      <div class="ring-center">
        <div class="big" data-len="${bigText.length}" data-value="${t ? t.jumps : 0}">${bigText}</div>
        <div class="sub">jumps${t?.doubleUnders ? ` · <b>${t.doubleUnders}</b> double unders` : ''}</div>
        ${readOnly ? `<span class="chip">${mmss(dur)}</span>` : liveChip(a)}
      </div>
    </div>
    <div class="ring-legend"><span><i style="background:${COLORS.jump}"></i>Jumping <b>${t ? mmss(t.jumpTimeS) : '0:00'}</b></span><span><i style="background:${COLORS.move}"></i>Moving <b>${t ? mmss(t.moveTimeS) : '0:00'}</b></span><span><i style="background:${COLORS.rest}"></i>Resting <b>${t ? mmss(t.restTimeS) : '0:00'}</b></span></div>
  </section>
  ${readOnly
    ? `<div class="actions"><button class="pill dark" data-act="share-view">${ICON.share}<span>Share</span></button><button class="round" data-act="export-view" title="Download data (CSV + JSON)" aria-label="Download data (CSV + JSON)">${ICON.download}</button><button class="round" data-act="delete-view" title="Delete" aria-label="Delete">${ICON.trash}</button></div>`
    : ''}
  ${c ? coachHTML(c) : ''}

  <div class="section-head"><h2>Session numbers</h2>${statusPill}</div>
  <div class="rows">
    ${row(ICON.timer, COLORS.jump, 'Jump time', (t?.jumpTimeS || 0) / JUMP_GOAL_S, t ? mmss(t.jumpTimeS) : '0:00', `of ${mmss(JUMP_GOAL_S)}`)}
    ${row(ICON.fire, COLORS.progress, 'Calories', (kcal || 0) / 150, kcal === null ? '–' : num(kcal), 'kcal', kcal === null ? 'add weight in Profile' : 'estimate')}
    ${row(ICON.gauge, COLORS.rest, 'Speed', (t?.avgJpm || 0) / 200, t ? Math.round(t.avgJpm) : 0, '/min', `best ${t ? Math.round(t.bestJpm10s) : 0}`)}
    ${row(ICON.streak, COLORS.progress, 'Longest streak', (t?.longestStreak || 0) / 300, t ? num(t.longestStreak) : 0, 'jumps')}
    ${row(ICON.up, COLORS.move, 'Jump height', (t?.avgHeightCm || 0) / 15, t ? one(t.avgHeightCm) : '0.0', 'cm', `max ${t ? one(t.maxHeightCm) : '0.0'} cm`)}
    ${row(ICON.double, COLORS.rest, 'Double unders', (t?.doubleUnders || 0) / 100, t ? t.doubleUnders : 0, 'jumps')}
    ${row(ICON.impact, COLORS.jump, 'Landing force', (t?.avgImpactG || 0) / 10, t ? one(t.avgImpactG) : '0.0', 'g', 'average')}
  </div>

  <div class="card"><div class="card-head"><h3>Speed</h3><span>jumps / min over the session</span></div>
    ${a ? speedSVG(a.speedSeries, a.bins, a.binS, t.durationS) : speedSVG([], null, 1, 60)}
    <div class="legend"><span><i style="background:${COLORS.jump}"></i>jumping</span><span><i style="background:${COLORS.move}"></i>moving</span><span><i style="background:${COLORS.rest}"></i>resting</span><span><i style="background:${COLORS.nodata}"></i>no data</span></div>
  </div>

  <div class="card"><div class="card-head"><h3>Rhythm</h3><span>last 48 jumps · bar height = jump height</span></div>
    ${rhythmSVG(landings)}
    <div class="legend"><span><i style="background:${COLORS.jump}"></i>single</span><span><i class="ringed" style="background:${COLORS.rest}"></i>double under</span><span><i style="background:${COLORS.move}"></i>alternating foot</span></div>
  </div>

  <div class="card"><div class="card-head"><h3>Jumps per minute</h3><span>each bar = one minute</span></div>${perMinuteSVG(a?.perMinute || [])}</div>

  <div class="card"><div class="card-head"><h3>Sets</h3><span>${bouts.length ? `${bouts.length} so far · newest first` : 'none yet'}</span></div>
    ${bouts.length ? `<div class="sets">${bouts.slice().reverse().map((b, k) => `<div class="set">${skillArt(b.skill, 'set-art')}<div class="set-main"><b>Set ${bouts.length - k} · ${SKILLS[b.skill].name}</b><small>${mmss(b.start)} · ${mmss(b.durationS)} · ${Math.round(b.jpm)}/min · ${one((9.81 * b.airtime * b.airtime) / 8 * 100)} cm</small></div><div class="set-val">${b.jumps}${b.doubles && b.skill === 'mixed' ? `<small>${b.doubles} DU</small>` : '<small>jumps</small>'}</div></div>`).join('')}</div>` : '<p class="muted empty">Sets appear after 3 jumps in a row.</p>'}
  </div>
  ${readOnly ? markersCard(s) : `<div class="card"><div class="card-head"><h3>Live sensor</h3><span>total acceleration · last 4 s</span></div><div id="spark">${sparkSVG(state.live)}</div><div class="mono" id="sparkInfo"></div></div>`}
  <p class="foot muted">Skill labels are a first guess (beta). They get trained on your filmed sessions.</p>`;
}

function markersCard(s) {
  const m = s.meta.markers || [];
  return `<div class="card"><div class="card-head"><h3>Sync marks</h3><span>for lining up video</span></div>${m.length ? m.map((x) => `<div class="mono">${mmss((x.index || 0) / s.meta.hz)} into session · ${new Date(x.wallMs).toLocaleTimeString()} (${x.source})</div>`).join('') : '<p class="muted empty">No marks. Tap the flag during a session to mark a moment.</p>'}</div>`;
}

const SKILL_CARDS = [
  { key: 'bounce', name: 'Basic bounce', status: 'tracked', how: 'Both feet together, small hops, one rope pass per jump.' },
  { key: 'double', name: 'Double unders', status: 'tracked', how: 'One higher jump while the rope passes twice. Spotted by longer airtime than your singles.' },
  { key: 'mixed', name: 'Singles + double unders', status: 'tracked', how: 'The “one, one, one, DOUBLE” rhythm. Each jump is checked against the beat.' },
  { key: 'alternate', name: 'Alternate step', status: 'beta', how: 'Jogging step / skip step: feet take turns. The band foot lands every 2nd rope pass, so each landing counts 2.' },
  { key: 'highknees', name: 'High knees', status: 'beta', how: 'Alternating with the knee driven up — a big leg swing before each landing.' },
  { key: 'boxer', name: 'Boxer skip', status: 'learning', how: 'Weight shifts side to side with a tiny double bounce. Needs your videos to learn.' },
  { key: 'shuffle', name: 'Shuffle', status: 'learning', how: 'Names vary — we’ll confirm which shuffle you do on the first video.' },
  { key: 'skier', name: 'Skier', status: 'learning', how: 'Feet together, hopping side to side.' },
  { key: 'jacks', name: 'Jumping jacks', status: 'learning', how: 'Feet apart, feet together (side straddle).' },
  { key: 'crisscross', name: 'Criss-cross', status: 'hard', how: 'Arms cross, feet do a basic bounce — one ankle sensor can’t see the arms.' },
];

function skillsView() {
  const a = state.analysis;
  return `<div class="page-head"><h1>Skills</h1><p class="muted">What the band can recognise now, and what it learns next from your filmed sessions.</p></div>
  <div class="skills">${SKILL_CARDS.map((c) => {
    const st = a?.skills[c.key];
    const badge = { tracked: ['tracked', COLORS.progress], beta: ['beta', COLORS.move], learning: ['learning', ''], hard: ['needs arm sensor', ''] }[c.status];
    return `<div class="skill-card" data-status="${c.status}">${skillArt(c.key, 'skill-art')}<div class="skill-body"><div class="skill-top"><div class="skill-name">${c.name}</div><span class="tag${badge[1] ? '' : ' soft'}"${badge[1] ? ` style="background:${badge[1]}"` : ''}>${badge[0]}</span></div>${st ? `<div class="skill-count"><b>${st.jumps}</b> jumps · ${st.sets} sets</div>` : ''}<p>${c.how}</p></div></div>`;
  }).join('')}</div>`;
}

async function historyView() {
  state.history = await store.listSessions();
  const est = await store.storageEstimate();
  const rows = state.history.map((m) => {
    const s = m.summary;
    const d = new Date(m.startedAt);
    const tint = m.status === 'active' ? COLORS.rest : m.demo ? COLORS.move : COLORS.jump;
    return `<button class="hist" data-act="open:${m.id}"><span class="hist-date" style="background:${tint}"><b>${d.getDate()}</b><small>${d.toLocaleString(undefined, { month: 'short' })}</small></span>
      <div class="hist-main"><div class="hist-top"><b>${d.toLocaleString(undefined, { weekday: 'long', hour: '2-digit', minute: '2-digit' })}</b>${m.demo ? '<span class="tag soft">demo</span>' : ''}${m.status === 'active' ? `<span class="tag" style="background:${COLORS.rest}">recording</span>` : ''}</div>
      <small>${s ? `${mmss(s.durationS)} · <b>${num(s.jumps)}</b> jumps · ${Math.round(s.avgJpm)}/min${s.doubleUnders ? ` · ${s.doubleUnders} DU` : ''}` : `${mmss(m.n / m.hz)} recorded`}</small></div><span class="hist-go">${ICON.chevron}</span></button>`;
  });
  return `<div class="page-head"><h1>History</h1><p class="muted">Sessions are saved on this phone.${est ? ` Using ${one((est.usage || 0) / 1e6)} MB.` : ''}</p></div>
  ${rows.length ? `<div class="hist-list">${rows.join('')}</div>` : `<div class="card empty-state">${skillArt('rest', 'art')}<div><p><b>No sessions yet</b><span class="muted">Connect the band and tap start. Every session is saved here.</span></p><button class="pill dark small" data-tab="today">Go to Today</button></div></div>`}`;
}

function bandStatsHTML() {
  const b = state.band, info = b?.info;
  const s = state.session;
  const lag = state.latestSeq !== null && s && recording() ? (state.latestSeq - s.resumeSeq()) / (info?.hz || 200) : null;
  const rows = [
    ['Status', b ? `${state.bandState}${state.bandDetail ? ` (${state.bandDetail})` : ''}` : 'not connected'],
    ['Name', b?.name || '—'],
    ['Firmware', info?.fw || '—'],
    ['Sample rate', info ? `${info.hz} Hz · ±${info.acc} g · ±${info.gyr} dps` : '—'],
    ['Band memory', info ? `${one(info.cap / info.hz / 60)} min rolling` : '—'],
    ['Band time', state.latestSeq !== null && info ? mmss(state.latestSeq / info.hz) : '—'],
    ['Received', b ? `${num(b.stats.packets)} packets · ${one(b.stats.bytes / 1024)} KB` : '—'],
    ['Behind live', lag !== null ? `${one(Math.max(0, lag))} s` : '—'],
    ['Missing in session', s ? `${num(s.missingCount())} samples` : '—'],
    ['Reconnects', b ? b.stats.reconnects : '—'],
  ];
  return rows.map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join('');
}

function bandButtonsHTML() {
  const st = state.bandState;
  const connected = state.band && st !== 'idle' && st !== 'disconnected';
  const main = st === 'connecting'
    ? '<button class="pill dark is-loading" disabled>Connecting…</button><button class="pill soft" data-act="disconnect">Cancel</button>'
    : connected
      ? '<button class="pill dark" data-act="disconnect">Disconnect</button>'
      : `<button class="pill dark" data-act="connect">${ICON.bluetooth}<span>Connect band</span></button>`;
  return main;
}

// ---------- account (optional cloud backup) ----------
// First on Settings, and on Profile. Hidden where there is no backup server (a plain static server).
const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A11.9 11.9 0 0 1 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>';
function backupStatus() {
  const a = cloud.acct;
  const s = (n) => (n === 1 ? '' : 's');
  if (a.syncing && a.pending) return `Uploading ${num(a.pending)} session${s(a.pending)}…`;
  if (a.offline && a.pending) return `Waiting for internet · ${num(a.pending)} to upload`;
  if (a.error) return a.error;
  if (a.pending) return `${num(a.pending)} session${s(a.pending)} to upload`;
  return `Backed up · ${num(a.backedUp)} session${s(a.backedUp)}`;
}
function accountCardHTML() {
  const a = cloud.acct;
  if (!a.me && a.available !== true) return '<div id="account" hidden></div>';
  if (!a.me) {
    return `<div class="card account" id="account"><div class="card-head"><h3>Account</h3><span>Optional</span></div>
      <p class="acct-lead"><b>Back up your sessions.</b> Sign in to save your sessions, profile and badges, and get them back on any phone.</p>
      <button class="pill dark gsi" data-act="signin"><span class="g-logo">${GOOGLE_G}</span><span>Sign in with Google</span></button>
      <p class="acct-note">Signing in also shares your recordings, without your name or email, to improve jump detection. You can turn sharing off here any time.</p></div>`;
  }
  return `<div class="card account" id="account"><div class="card-head"><h3>Account</h3><span>${esc(a.me.email || a.me.name || 'Signed in')}</span></div>
    <div class="kv"><span>Backup</span><b>${esc(backupStatus())}</b></div>
    <label class="toggle"><input type="checkbox" role="switch" data-act="share-rec" ${a.me.share ? 'checked' : ''}><span>Share my recordings to improve jump detection</span></label>
    <p class="acct-note">Your raw sensor data, without your name or email, helps make the jump counts more accurate.</p>
    <div class="acct-actions"><button class="pill outline small" data-act="signout">Sign out</button>${a.me.owner ? '<a class="pill soft small" href="/api/research/export" download>Download shared recordings</a>' : ''}</div>
    <button class="sheet-link acct-delete" data-act="cloud-delete">Delete my account copy</button></div>`;
}

// The "band" tab is Settings: band, appearance, data, wearing tips.
function bandView() {
  const connected = state.band && state.bandState !== 'idle' && state.bandState !== 'disconnected';
  return `<div class="page-head"><h1>Settings</h1><p class="muted">${bluetoothSupported() ? 'Connect over Bluetooth. Keep this page open while you train.' : 'This browser has no Bluetooth. Use Chrome on Android.'}</p></div>
  ${accountCardHTML()}
  <div class="card"><div class="card-head"><h3>Band</h3><span>${connected ? 'Live data from the band' : 'Connect over Bluetooth'}</span></div>
    <div class="btn-grid" id="bandbtns">${bandButtonsHTML()}</div><div id="bandstats">${bandStatsHTML()}</div></div>
  <div class="card"><div class="card-head"><h3>Appearance</h3><span>Auto follows your phone’s light / dark setting</span></div>${appearanceHTML()}</div>
  <div class="card"><h3>Data</h3>
    <label class="toggle"><input type="checkbox" role="switch" data-act="sendall" ${state.sendAll ? 'checked' : ''}><span>Send every sample, even when still (more data, slower catch-up)</span></label>
  </div>
  <div class="card guide"><h3>Wearing tips</h3><ul>
    <li>Outside of the ankle, the same way round every time, strapped snug so it can’t bounce.</li>
    <li>The band has no battery: a small USB-C power bank in a sock or pocket works.</li>
    <li>If Chrome sleeps or you walk away, the band keeps ~55 min in memory and catches up.</li>
  </ul></div>`;
}

// Hidden style guide: open the app with #components.
const onStyleGuide = () => location.hash === '#components';
function componentsView() {
  const seq = [[ACT.REST, 40], [ACT.MOVE, 60], [ACT.JUMP, 150], [ACT.REST, 60], [ACT.JUMP, 120], [ACT.MOVE, 40], [ACT.JUMP, 90], [ACT.REST, 30]];
  const bins = Uint8Array.from(seq.flatMap(([a, n]) => Array(n).fill(a)));
  const ring = ringSVG({ bins, binS: 1, durationS: bins.length, goalS: GOAL_S, badges: { [ACT.JUMP]: skillArt('bounce', 'badge-art'), [ACT.MOVE]: skillArt('walk', 'badge-art'), [ACT.REST]: skillArt('rest', 'badge-art') } });
  const landings = Array.from({ length: 40 }, (_, k) => ({ airtime: k % 5 === 4 ? 0.42 : 0.27 + (k % 3) * 0.012, kind: k % 5 === 4 ? 'double' : k > 32 ? 'alt' : 'single' }));
  const cap = (t) => `<div class="cg-cap">${t}</div>`;
  const sec = (title, body) => `<section class="cg-sec"><h2 class="h2">${title}</h2>${body}</section>`;
  const sw = (v, label, fg) => `<span style="background:var(${v})${fg ? `;color:var(${fg})` : ''}">${label}</span>`;
  const navClone = ($('.nav')?.innerHTML || '').replace(' id="fab"', '').replace(' data-act="fab"', '');
  return `<div class="page-head"><h1>Components</h1><p class="muted">The Jump design system in the current theme and palette.</p></div>
  ${sec('Appearance', `<div class="card">${appearanceHTML()}</div>`)}
  ${sec('Colour', `${cap('Meaning · palette')}<div class="cg-swatch">${sw('--c-jump', 'jump')}${sw('--c-move', 'move')}${sw('--c-rest', 'rest')}${sw('--c-progress', 'progress')}${sw('--accent', 'accent')}${sw('--accent-deep', 'accent-deep')}</div>
    ${cap('Neutrals · theme')}<div class="cg-swatch"><span class="neutral" style="background:var(--bg)">bg</span><span class="neutral" style="background:var(--surface)">surface</span><span class="neutral" style="background:var(--fill)">fill</span><span class="neutral" style="background:var(--fill-strong)">fill-strong</span>${sw('--ink', 'ink', '--on-ink')}${sw('--ink-2', 'ink-2', '--on-ink')}${sw('--muted', 'muted', '--on-ink')}${sw('--nav', 'nav', '--nav-fg')}</div>`)}
  ${sec('Type', `<div class="card cg-type"><div class="big" data-len="6">12,345</div><div class="cg-h1">Heading 1 · 32</div><div class="h2">Heading 2 · 20</div><div class="h3">Heading 3 · 16</div><p>Body 15 · every jump counts from the first landing.</p><p class="cg-label">Label 13</p><p class="muted cg-caption">Caption 12 · muted</p><div class="row-val cg-left"><b>8.3</b><small>of 10</small></div></div>`)}
  ${sec('Buttons', `${cap('Pills · primary · secondary · outline · accent')}<div class="cg-wrap"><button class="pill dark">${ICON.plus}<span>Primary</span></button><button class="pill soft">Secondary</button><button class="pill outline">Outline</button><button class="pill accent">Accent</button></div>
    ${cap('States · pressed · disabled · loading · selected')}<div class="cg-wrap"><button class="pill dark is-pressed">Pressed</button><button class="pill dark" disabled>Disabled</button><button class="pill dark is-loading">Loading</button><button class="pill soft is-selected">Selected</button></div>
    ${cap('Small')}<div class="cg-wrap"><button class="pill dark small">Small</button><button class="pill soft small">Small</button><button class="pill outline small">Reset</button><button class="pill dark small is-loading">Saving</button></div>
    ${cap('Icon round · default · pressed · disabled · loading · selected')}<div class="cg-wrap"><button class="round" aria-label="Flag">${ICON.flag}</button><button class="round is-pressed" aria-label="Download">${ICON.download}</button><button class="round" disabled aria-label="Share">${ICON.share}</button><button class="round is-loading" aria-label="Loading">${ICON.share}</button><button class="round is-selected" aria-label="Selected">${ICON.flag}</button></div>
    ${cap('Centre button · idle · recording')}<div class="cg-wrap cg-fabs"><button class="fab" aria-label="Start">${ICON.plus}</button><button class="fab rec" aria-label="Finish">${ICON.stop}</button></div>`)}
  ${sec('Chips & tags', `${cap('Status chips')}<div class="cg-wrap"><span class="chip">finished</span><span class="chip ready">ready</span><span class="chip jump" ${phase()}>152/min</span><span class="chip move" ${phase()}>moving</span><span class="chip rest" ${phase()}>resting</span><span class="chip warn" ${phase()}>catching up later</span><span class="chip live" ${phase()}>Live · 4:12</span></div>
    ${cap('Tags')}<div class="cg-wrap"><span class="tag" style="background:${COLORS.progress}">tracked</span><span class="tag" style="background:${COLORS.move}">beta</span><span class="tag soft">learning</span><span class="tag soft">demo</span><span class="tag" style="background:${COLORS.rest}">recording</span></div>`)}
  ${sec('Cards', `<div class="card"><div class="card-head"><h3>Soft card</h3><span>Caption under the title</span></div><p class="muted">Charts and lists sit on soft surface cards.</p></div>
    ${cap('Coach · accent card, one height for every message, a pose per situation')}${coachHTML({ pose: 'strap', tag: 'Wearing tip', text: 'Strap the band on the <b>outside of your ankle</b>.', sub: 'Snug, so it can’t bounce. Then switch it on.', cta: 'Connect band', icon: 'bluetooth' })}
    ${cap('Coach · live set: numbers change in place, the bar fills toward the next target')}${coachHTML({ pose: 'mixed', tag: 'Set 3 · 4 DU', text: '<b>124</b> in a row at <b>152</b>/min', sub: '<b>18</b> to beat your best, <b>142</b> in a row.', meter: [124, 142], live: true })}
    ${cap('Coach · resting')}${coachHTML({ pose: 'rest', tag: 'Resting 0:42', text: 'Last set: <b>86</b> jumps in <b>0:41</b>.', sub: 'That’s <span class="neg">-8%</span> vs your average speed.' })}
    <div class="card"><div class="card-head"><h3>List card</h3><span>Key-value rows</span></div>${[['Status', 'connected'], ['Sample rate', '200 Hz · ±16 g · ±2000 dps'], ['Band memory', '54.6 min rolling']].map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join('')}</div>`)}
  ${sec('Rows', `${cap('Metric rows')}<div class="rows">${row(ICON.timer, COLORS.jump, 'Jump time', 0.62, '9:18', 'of 15:00')}${row(ICON.gauge, COLORS.accent, 'Speed', 0.74, 148, '/min', 'best 171')}${row(ICON.up, COLORS.move, 'Jump height', 0.3, '4.6', 'cm', 'max 14.2 cm')}</div>
    ${cap('Set rows')}<div class="card"><div class="sets">${[['double', 'Set 4 · Double unders', '12:40 · 0:25 · 118/min · 14.2 cm', 48], ['bounce', 'Set 3 · Basic bounce', '8:02 · 1:15 · 152/min · 4.1 cm', 186]].map(([k, b, sm, v]) => `<div class="set">${skillArt(k, 'set-art')}<div class="set-main"><b>${b}</b><small>${sm}</small></div><div class="set-val">${v}<small>jumps</small></div></div>`).join('')}</div></div>
    ${cap('History row')}<div class="hist-list"><button class="hist"><span class="hist-date" style="background:${COLORS.jump}"><b>19</b><small>Dec</small></span><div class="hist-main"><div class="hist-top"><b>Saturday 17:05</b><span class="tag soft">demo</span></div><small>26:00 · <b>1,482</b> jumps · 141/min · 52 DU</small></div><span class="hist-go">${ICON.chevron}</span></button></div>`)}
  ${sec('Inputs', `<div class="card">${cap('Segmented control')}<div class="seg"><button class="on">Auto</button><button>Light</button><button>Dark</button></div>
    ${cap('Slider · value bubble · filled track')}<label class="slider"><span>Landing above</span><input type="range" min="1.2" max="5" step="0.1" value="2" style="--p:21%"><b>2 g</b></label>
    ${cap('Switch · off · on · disabled')}<label class="toggle"><input type="checkbox" role="switch"><span>Off</span></label><label class="toggle"><input type="checkbox" role="switch" checked><span>On</span></label><label class="toggle"><input type="checkbox" role="switch" disabled><span>Disabled</span></label></div>`)}
  ${sec('Feedback', `${cap('Toast')}<div class="cg-toast">Saved: 1,482 jumps</div>
    ${cap('Empty state')}<div class="card empty-state">${skillArt('rest', 'art')}<div><p><b>No sessions yet</b><span class="muted">Connect the band and tap start.</span></p><button class="pill dark small">Go to Today</button></div></div>
    ${cap('Loading skeleton')}${skeletonRows(2)}`)}
  ${sec('Navigation', `${cap('Connection pill · idle · connecting · connected · reconnecting')}<div class="cg-wrap">${[['idle', 'Connect'], ['connecting', 'Connecting…'], ['connected', 'JumpBand'], ['reconnecting', 'Reconnecting…']].map(([st, l]) => `<span class="conn ${st}"><i></i><span>${l}</span></span>`).join('')}</div>
    ${cap('Logo button · back')}<div class="cg-wrap"><span class="logo">${$('.top .logo')?.innerHTML || ICON.rope}</span><button class="back">${ICON.back}<span>History</span></button></div>
    ${cap('Bottom nav')}<div class="nav cg-nav">${navClone}</div>`)}
  ${sec('Charts', `<div class="card"><div class="ring-wrap cg-ring">${ring}<div class="ring-center"><div class="big" data-len="3">486</div><div class="sub">jumps</div></div></div></div>
    <div class="card"><div class="card-head"><h3>Rhythm</h3><span>Sample data</span></div>${rhythmSVG(landings)}</div>
    <div class="card"><div class="card-head"><h3>Jumps per minute</h3><span>Sample data</span></div>${perMinuteSVG([96, 140, 152, 0, 88, 160, 131])}</div>`)}
  ${sec('Skill art', `${cap('Tile · full body')}<div class="cg-wrap">${['bounce', 'double', 'jacks', 'rest'].map((k) => skillArt(k, 'skill-art')).join('')}</div>
    ${cap('Circle crop · ring badge and set row')}<div class="cg-wrap">${['bounce', 'walk', 'rest', 'double', 'hero'].map((k) => skillArt(k, 'set-art')).join('')}</div>`)}`;
}

function renderChrome() {
  const pill = $('#connPill');
  const st = state.bandState;
  const label = !state.band ? 'Connect' : st === 'connected' ? state.band.name : st === 'reconnecting' ? 'Reconnecting…' : st === 'connecting' ? 'Connecting…' : 'Connect';
  pill.className = `conn ${st}`;
  pill.innerHTML = `<i></i><span>${label}</span>`;
  const navTab = state.tab === 'session' ? 'history' : state.tab;
  document.querySelectorAll('.nav [data-tab], .top .icon-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === navTab));
  const fab = $('#fab');
  const mode = fabMode();
  if (fab.dataset.mode !== mode) {
    fab.dataset.mode = mode;
    fab.innerHTML = { stop: ICON.stop, play: ICON.play, connect: ICON.bluetooth }[mode];
    fab.setAttribute('aria-label', { stop: 'End session', play: 'Start session', connect: 'Connect the band' }[mode]);
  }
  fab.classList.toggle('rec', mode === 'stop');
}

// Today is rebuilt every second while live. The coach card is kept in place (never detached, so its fades and
// picture don't restart) and everything around it is swapped; tickCoach() then patches the card.
function setToday(v, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  const kids = [...t.content.childNodes];
  const fresh = kids.find((n) => n.classList?.contains('coach'));
  const keep = [...v.children].find((n) => n.classList.contains('coach') && n._coach);
  if (keep && fresh) {
    for (const n of [...v.childNodes]) if (n !== keep) n.remove();
    keep.before(...kids.slice(0, kids.indexOf(fresh)));
    keep.after(...kids.slice(kids.indexOf(fresh) + 1));
  } else v.replaceChildren(t.content);
  tickCoach();
}

let shownTab = null;
let entering = false; // true while rendering a screen for the first time (entrance motion)
let ringRunsShown = 0; // arcs already on screen, so only new ones ease in
async function render(force = false) {
  renderChrome();
  const v = $('#view');
  const welcome = !onStyleGuide() && shouldShowWelcome({ bandState: state.bandState });
  document.body.classList.toggle('is-welcome', welcome);
  if (welcome) {
    // Step 1 is the account where there is a backup server and nobody is signed in yet; then the band.
    const step = cloud.acct.available !== false && !cloud.acct.me && onboardStep() === 'account' ? 'account' : 'connect';
    const html = welcomeView({ bluetooth: bluetoothSupported(), connecting: state.bandState === 'connecting', installable: canInstall(), installed: isInstalled(), ios: isIOS(), step, signedIn: !!cloud.acct.me, email: cloud.acct.me?.email });
    if (shownTab !== 'welcome' || v.dataset.welcome !== html) { // same page: leave it (and its animations) alone
      v.innerHTML = html;
      v.dataset.welcome = html;
    }
    shownTab = 'welcome';
    return;
  }
  delete v.dataset.welcome;
  const key = onStyleGuide() ? 'components' : state.tab;
  entering = shownTab !== key;
  if (key === 'components') {
    if (entering || force) v.innerHTML = componentsView();
  } else if (state.tab === 'today') setToday(v, bandLinked() ? dashboard(state.session, state.analysis, false) : dashboard(null, null, false));
  else if (state.tab === 'session' && state.view) v.innerHTML = `<button class="back" data-act="tab:history">${ICON.back}<span>History</span></button>${dashboard(state.view.session, state.view.analysis, true)}`;
  else if (state.tab === 'history') {
    const slow = setTimeout(() => (v.innerHTML = `<div class="page-head"><h1>History</h1><p class="muted">Loading sessions…</p></div>${skeletonRows(3)}`), 150);
    const html = await historyView();
    clearTimeout(slow);
    v.innerHTML = html;
  } else if (state.tab === 'profile') {
    // Already on the profile: refresh the header, numbers and badges only, so the form keeps focus and what is typed.
    const head = $('#profileHead'), live = $('#profileLive');
    if (live && head && !entering && !force) {
      const parts = await profileLiveHTML();
      if (state.tab === 'profile' && live.isConnected) {
        head.innerHTML = parts.head;
        live.innerHTML = parts.body;
      }
      return;
    }
    const slow = setTimeout(() => state.tab === 'profile' && (v.innerHTML = `<div class="page-head"><h1>Profile</h1><p class="muted">Loading…</p></div>${skeletonRows(2)}`), 150);
    const parts = await profileLiveHTML();
    clearTimeout(slow);
    if (state.tab !== 'profile') return; // left while loading
    v.innerHTML = `<div id="profileHead">${parts.head}</div>${accountCardHTML()}<div id="profileLive">${parts.body}</div>${aboutCardHTML()}`;
  } else if (state.tab === 'skills') v.innerHTML = skillsView();
  else if (state.tab === 'band') v.innerHTML = bandView();
  ringRunsShown = +($('#view .ring')?.dataset.runs || 0);
  animateHero(entering);
  // Soft entrance only when the screen changes, not on the live 1 s refresh.
  if (entering) {
    shownTab = key;
    v.classList.remove('enter');
    void v.offsetWidth;
    v.classList.add('enter');
  }
}

// Hero number counts up when it changes (and from 0 when the screen opens). The view re-renders
// every second, so the running animation keeps writing into whichever .big is current.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let heroShown = null, heroTarget = null, heroRaf = 0;
function animateHero(fromZero) {
  const el = $('#view .big[data-value]');
  if (!el) {
    heroShown = heroTarget = null;
    return;
  }
  const target = +el.dataset.value;
  if (heroRaf && target === heroTarget) {
    el.textContent = num(heroShown);
    return;
  }
  const from = fromZero ? 0 : heroShown ?? target;
  heroTarget = target;
  cancelAnimationFrame(heroRaf);
  heroRaf = 0;
  if (from === target || reduceMotion.matches) {
    heroShown = target;
    return;
  }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 650);
    heroShown = Math.round(from + (target - from) * (1 - (1 - k) ** 3));
    const cur = $('#view .big[data-value]');
    if (cur) cur.textContent = num(heroShown);
    heroRaf = k < 1 ? requestAnimationFrame(step) : 0;
  };
  el.textContent = num(from);
  heroRaf = requestAnimationFrame(step);
}
window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  render();
});

// ---------- actions ----------
const actions = {
  connect: () => connectBand(),
  install: async () => { if ((await promptInstall()) === 'accepted') toast('Jump is on your home screen'); },
  'onboard-local': () => { finishAccountStep(); render(); },
  'welcome-skip': async () => { skipWelcome(); await leaveWelcome($('#view')); state.tab = 'today'; window.scrollTo(0, 0); render(); },
  disconnect: () => { localStorage.removeItem('bandAuto'); state.band?.disconnect(); state.band = null; state.bandState = 'idle'; render(); },
  mark: () => markSync(),
  export: () => state.session ? exportSession(state.session, false) : toast('No session to export yet'),
  share: () => openShare(state.session, state.analysis),
  'export-view': () => exportSession(state.view.session, false),
  'share-view': () => openShare(state.view.session, state.view.analysis),
  'delete-view': async () => {
    const s = state.view.session;
    if (!confirm(cloud.acct.me ? 'Delete this session from the phone and your account?' : 'Delete this session from the phone?')) return;
    await store.deleteSession(s.meta.id, s.n);
    await loadPastSessions();
    cloud.sessionDeleted(s.meta.id);
    if (state.session?.meta.id === s.meta.id) { state.session = null; state.analysis = null; }
    state.tab = 'history';
    render();
  },
  fab: () => ({ stop: stopSession, play: () => startSession(), connect: connectBand })[fabMode()](),
  catchup: () => startSession(true),
  'cycle-theme': () => cycleTheme(),
  'palette-sakura': () => setPalette('sakura'),
  'palette-twilight': () => setPalette('twilight'),
  'palette-matcha': () => setPalette('matcha'),
  'palette-neon': () => setPalette('neon'),
  'theme-auto': () => setTheme('auto'),
  'theme-light': () => setTheme('light'),
  'theme-dark': () => setTheme('dark'),
  signin: () => cloud.signIn(),
  signout: async () => {
    await cloud.signOut();
    toast('Signed out. Your sessions stay on this phone.');
  },
  'cloud-delete': async () => {
    if (!confirm('Delete everything saved in your account? Your sessions stay on this phone.')) return;
    await cloud.deleteCloud();
    toast('Your account copy is deleted. Your sessions stay on this phone.');
  },
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act],[data-tab]');
  if (!el) return;
  if (el.dataset.tab) {
    state.tab = el.dataset.tab;
    if (onStyleGuide()) history.replaceState(null, '', location.pathname + location.search);
    window.scrollTo(0, 0);
    return render();
  }
  const act = el.dataset.act;
  if (act === 'sendall' || act === 'glow' || act === 'share-rec') return;
  if (act.startsWith('tab:')) {
    state.tab = act.slice(4);
    window.scrollTo(0, 0);
    return render();
  }
  if (act.startsWith('open:')) {
    const id = act.slice(5);
    if (state.session?.meta.id !== id && (await cloud.isRemote(id))) {
      toast('Downloading from your account…');
      try {
        await cloud.download(id);
      } catch (err) {
        return toast(err.message);
      }
    }
    const s = state.session?.meta.id === id ? state.session : await store.loadSession(id);
    if (!s) return;
    state.view = { session: s, analysis: analyze(s.analysisInput(), state.params) };
    state.tab = 'session';
    window.scrollTo(0, 0);
    return render();
  }
  try {
    await actions[act]?.();
  } catch (err) {
    toast(err.message || String(err));
  }
});

document.addEventListener('input', (e) => {
  const r = e.target;
  if (r.type === 'range') r.style.setProperty('--p', `${Math.round(((r.value - r.min) / (r.max - r.min)) * 100)}%`);
});
document.addEventListener('change', (e) => {
  if (e.target.dataset?.prof) return saveProfileField(e.target);
  if (e.target.dataset?.act === 'glow') {
    window.jumpTheme?.setGlow(e.target.checked);
    toast(e.target.checked ? 'Background glow on' : 'Background glow off');
  }
  if (e.target.dataset?.act === 'share-rec') {
    const on = e.target.checked;
    cloud.setShare(on).then(
      () => toast(on ? 'Sharing your recordings: thank you!' : 'Your recordings are no longer shared'),
      (err) => toast(err.message),
    );
  }
  if (e.target.dataset?.act === 'sendall') {
    state.sendAll = e.target.checked;
    localStorage.setItem('sendAll', state.sendAll ? '1' : '0');
    if (state.band && state.bandState === 'connected') state.band.streamFrom(recording() ? state.session.resumeSeq() : LIVE, state.sendAll);
  }
});

// ---------- loops ----------
setInterval(() => {
  const s = state.session;
  if (s && s.version !== state.analyzedVersion) {
    state.analysis = analyze(s.analysisInput(), state.params);
    state.analyzedVersion = s.version;
    noteBests(summarize(state.analysis), Date.now(), bandLinked());
    if (state.tab === 'today') render();
  } else if (state.tab === 'today' && !s) {
    renderChrome();
  }
  if (state.tab === 'band' && !onStyleGuide()) {
    const el = $('#bandstats');
    if (el) el.innerHTML = bandStatsHTML();
    const btns = $('#bandbtns'), html = bandButtonsHTML();
    if (btns && btns.dataset.html !== html) {
      btns.innerHTML = html;
      btns.dataset.html = html;
    }
  }
  tickCoach();
}, 1000);

setInterval(() => {
  const el = $('#spark');
  if (el) el.innerHTML = sparkSVG(state.live);
  const info = $('#sparkInfo');
  if (info) {
    const last = state.live[state.live.length - 1];
    info.textContent = state.band && state.bandState === 'connected'
      ? `${last ? one(last) : '—'} g now · ${state.live.length && state.live.slice(-30).every((v) => v === 1) ? 'band still (idle)' : 'moving'}`
      : 'band not connected';
  }
}, 250);

setInterval(() => {
  if (recording()) store.saveSession(state.session).catch(() => {});
}, 5000);

// ---------- cloud backup ----------
cloud.events.addEventListener('change', () => {
  const el = $('#account'); // on Settings and Profile
  if (el && !onStyleGuide()) el.outerHTML = accountCardHTML();
  if (document.body.classList.contains('is-welcome')) render(); // the welcome's step depends on the account
});
// New data from the account (sessions, profile, badges): reload what the screens show.
cloud.events.addEventListener('data', async () => {
  Object.assign(profile, loadProfile());
  try {
    badges.unlocked = JSON.parse(localStorage.getItem('badges') || '{}') || {};
    for (const m of await store.listSessions()) noteBests(m.summary, m.endedAt || m.startedAt, false);
    await loadPastSessions();
  } catch {}
  if (state.tab === 'history') render(true);
  else if (state.tab === 'profile') render(!document.activeElement?.matches?.('input'));
});

// ---------- boot ----------
initInstall(() => render());
(async function boot() {
  const returning = !!cloud.acct.me; // signed in before this launch (not just now, from the welcome)
  const signin = new URLSearchParams(location.search).get('signin'); // back from Google
  const onboarding = !welcomeDone(); // signed in from the welcome's first step, not from Settings
  if (signin) {
    history.replaceState(null, '', location.pathname + location.hash);
    if (onboarding) {
      if (signin === 'ok') finishAccountStep(); // on to step 2: the band
    } else state.tab = 'band';
  }
  render();
  if (signin === 'ok') toast(onboarding ? 'Signed in. Now connect your band.' : 'Signed in. Sharing your recordings is on: turn it off here any time.');
  else if (signin) toast("Sign-in didn't finish. Try again.");
  cloud.init();
  try {
    const list = await store.listSessions();
    if (list.some((m) => !m.demo) || returning) {
      skipWelcome(); // already uses Jump: open straight to the app
      if (document.body.classList.contains('is-welcome')) render();
    }
    for (const m of list) noteBests(m.summary, m.endedAt || m.startedAt, false);
    await loadPastSessions();
    const active = list.find((m) => m.status === 'active');
    if (active) {
      const s = await store.loadSession(active.id);
      if (s.meta.demo) { // left open by the old demo band (removed): just close it
        s.meta.status = 'done';
        s.meta.endedAt = Date.now();
        const a = analyze(s.analysisInput(), state.params);
        s.meta.summary = summarize(a);
        await store.saveSession(s, true);
      } else {
        state.session = s;
        const lastMs = s.wallMsAt(s.meta.n);
        if (Date.now() - lastMs > 3600e3) await finishSession('Your last session was saved to History.');
      }
      render();
    }
  } catch (e) {
    console.warn('restore failed', e);
  }
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (localStorage.getItem('bandAuto') && bluetoothSupported()) autoReconnect();
})();

// After a reload (or Android dropping the page in the background), reconnect to the band the user last
// connected, if Chrome remembers it. Otherwise the Connect button works as before.
async function autoReconnect() {
  if (state.band) return;
  const band = new Band();
  attachBand(band);
  state.band = band;
  state.latestSeq = null;
  state.live = [];
  let ok = false;
  try {
    ok = await band.reconnectKnown();
  } catch {}
  if (!ok && state.band === band) {
    state.band = null;
    state.bandState = 'idle';
    renderChrome();
    render();
    if (recording()) toast('Tap Connect to catch up with the band');
  }
}

// Back from another app: retry a dropped link now instead of waiting out the back-off.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.band?.state === 'reconnecting') state.band.retryNow();
});
