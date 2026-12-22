import { analyze, ACT, SKILLS, DEFAULTS } from './analysis.js';
import * as joining from './analysis.js'; // mergeAnalyses: an older cached analysis.js lacks it (see loadDay)
import { Session } from './session.js';
import { Band, LIVE, bluetoothSupported } from './ble.js';
import * as store from './store.js';
import * as cloud from './cloud.js';
import { ringSVG, speedSVG, rhythmSVG, perMinuteSVG, sparkSVG, miniRingSVG, COLORS } from './charts.js';
import { ICON, skillArt } from './icons.js';
// Namespace import, like whatsnew.js below: an older cached sharecard.js has only renderShareCard.
import * as sharecard from './sharecard.js';
// A namespace import: a first open after an update can pair this file with an older cached whatsnew.js,
// and a named import it lacks would stop the whole app from loading.
import * as news from './whatsnew.js';
import { welcomeView, initInstall, canInstall, isInstalled, isIOS, promptInstall, shouldShowWelcome, skipWelcome, leaveWelcome, welcomeDone, onboardStep, finishAccountStep } from './welcome.js';

const $ = (s) => document.querySelector(s);
// The ring's full circle follows the session: its length rounded up to the next 5 minutes (at least 5).
// People start and stop by hand, so there is no fixed goal to fill.
const ringGoal = (durationS) => Math.max(300, Math.ceil((durationS || 0) / 300) * 300);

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
  dayFrom: 'history', // the tab the day page was opened from: 'history' or 'today'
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
// For file names: the session's start in local time, 2026-12-22-18-29.
const pad2 = (n) => String(n).padStart(2, '0');
const fileStamp = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}-${pad2(d.getHours())}-${pad2(d.getMinutes())}`;
};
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
  noteBests(s.meta.summary, s.meta.endedAt, bandLinked()); // the last second before Stop counts toward bests too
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
  const stamp = fileStamp(s.meta.startedAt);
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
// Draws the session as a carousel of images (sharecard.js), shows them in a sheet, then hands them all to
// the phone's share menu in one go: Instagram on Android turns several images into one carousel post.
let sharing = false;
// What the bests slide compares with: earlier sessions that had jumps (a start-and-stop with none is no
// yardstick), and the badges this session unlocked (noteBests dates a badge inside the session that earned
// it, or at its end).
function shareHistory(s) {
  const end = (s.meta.endedAt || Date.now()) + 5000;
  return {
    earlier: earlier(s).filter((m) => m.summary.jumps > 0).map((m) => m.summary),
    badges: BADGES.filter((x) => badges.unlocked[x.id] >= s.meta.startedAt && badges.unlocked[x.id] <= end).map(({ name, desc, art }) => ({ name, desc, art })),
  };
}
// What the share sheet needs for one session. raw: sends its data files instead.
function sessionShare(s, a) {
  a = a || analyze(s.analysisInput(), state.params);
  return {
    heading: 'Share your session', first: 'Session card', stamp: fileStamp(s.meta.startedAt), t: a.totals, when: '',
    opts: { session: s, analysis: a, goalS: ringGoal(a.totals.durationS), history: shareHistory(s) },
    raw: () => exportSession(s, true),
  };
}
// …and for a whole day: its sessions as one, its bests against the days before it.
async function dayShare(key) {
  let day = await loadDay(key);
  if (day.missing.length) {
    toast('Downloading from your account…');
    for (const m of day.missing) await cloud.download(m.id);
    day = await loadDay(key);
  }
  if (!day.analysis) return null;
  const a = day.analysis;
  const { from, to } = daySpan(day.sessions);
  const earlierDays = groupDays(pastSessions).filter((d) => d.key < key).map((d) => dayTotals(d.sessions)).filter((t) => t.jumps > 0);
  const label = dayLabel(key);
  return {
    heading: `Share ${label === 'Today' || label === 'Yesterday' ? label.toLowerCase() : 'your day'}`, first: 'Day card', stamp: `${key}-day`, t: a.totals,
    when: day.sessions.length > 1 ? ` in ${day.sessions.length} sessions` : '',
    opts: {
      session: { meta: { startedAt: from } }, analysis: a, goalS: ringGoal(a.totals.durationS),
      day: { from, to, sessions: day.sessions.map((m) => ({ startedAt: m.startedAt, jumps: m.summary.jumps, jumpTimeS: m.summary.jumpTimeS })) },
      history: { earlier: earlierDays, badges: BADGES.filter((x) => badges.unlocked[x.id] && dayKey(badges.unlocked[x.id]) === key).map(({ name, desc, art }) => ({ name, desc, art })) },
    },
  };
}
function openShare(s, a) {
  if (!s) return toast('No session to share yet');
  // More than one session with jumps that day: the sheet can switch to the whole day.
  const key = dayKey(s.meta.startedAt);
  const sameDay = !s.meta.demo && pastSessions.filter((m) => dayKey(m.startedAt) === key && m.summary.jumps > 0);
  const both = sameDay.length > 1 && sameDay.some((m) => m.id === s.meta.id);
  return openShareSheet('session', { session: () => sessionShare(s, a), ...(both && { day: () => dayShare(key) }) });
}
const openDayShare = (key) => openShareSheet('day', { day: () => dayShare(key) });

// kinds: { session, day }, each making its images when picked; with both, the sheet has a switch.
// `old` is the sheet the switch was tapped in: it stays up until the new one is drawn.
async function openShareSheet(kind, kinds, old = null) {
  if (sharing) return;
  sharing = true;
  try {
    const job = await kinds[kind]();
    if (!job) return toast('Nothing to share on this day yet');
    const { opts, t, stamp } = job;
    // An older cached sharecard.js has only the single card.
    const blobs = sharecard.renderShareSlides ? await sharecard.renderShareSlides(opts) : [await sharecard.renderShareCard(opts)].filter(Boolean);
    if (!blobs.length) return toast('Could not draw the share image');
    if (old && !old.open) return; // closed while the images were drawn
    const n = blobs.length, many = n > 1;
    const files = blobs.map((b, k) => new File([b], `jump-${stamp}${many ? `-${k + 1}` : ''}.png`, { type: 'image/png' }));
    const text = `${num(t.jumps)} jumps${job.when} · ${mmss(t.jumpTimeS)} of jumping${t.doubleUnders ? ` · ${num(t.doubleUnders)} double unders` : ''}. Tracked with JumpBand.`;
    const urls = blobs.map((b) => URL.createObjectURL(b));
    const label = (k) => blobs[k].label || (k ? `Image ${k + 1}` : job.first);
    const alt = (k) => `${many ? `${k + 1} of ${n}: ` : ''}${label(k)}${k ? '' : `, ${num(t.jumps)} jumps`}`;
    const dlg = document.createElement('dialog');
    dlg.className = 'share-sheet';
    dlg.innerHTML = `<div class="sheet-body">
      <div class="sheet-head"><h3>${job.heading}</h3><button class="round" data-close aria-label="Close">${ICON.close}</button></div>
      ${kinds.session && kinds.day ? `<div class="seg" role="group" aria-label="What to share">${[['session', 'This session'], ['day', 'Whole day']].map(([k, l]) => `<button data-kind="${k}" aria-pressed="${k === kind}"${k === kind ? ' class="on"' : ''}>${l}</button>`).join('')}</div>` : ''}
      <div class="share-carousel" tabindex="0" role="group" aria-roledescription="carousel" aria-label="Share images${many ? `, ${n}: swipe to see them all` : ''}">${urls.map((u, k) => `<img class="share-preview" src="${u}" alt="${esc(alt(k))}" draggable="false">`).join('')}</div>
      ${many ? `<div class="share-dots">${blobs.map((_, k) => `<button data-slide="${k}" aria-label="Show ${esc(label(k))}"${k ? '' : ' aria-current="true"'}></button>`).join('')}</div>` : ''}
      <div class="btn-grid"><button class="pill dark" data-share>${ICON.share}<span>${many ? `Share ${n} images` : 'Share image'}</span></button><button class="pill soft" data-save>${ICON.download}<span>${many ? 'Save all' : 'Save image'}</span></button></div>
      ${job.raw ? '<button class="sheet-link" data-data>Send the raw data instead (CSV + JSON)</button>' : ''}</div>`;
    document.body.append(dlg);
    const strip = dlg.querySelector('.share-carousel');
    const imgs = [...strip.children];
    const step = () => (many ? imgs[1].offsetLeft - imgs[0].offsetLeft : 1) || 1;
    const current = () => Math.min(n - 1, Math.max(0, Math.round(strip.scrollLeft / step())));
    const dots = [...dlg.querySelectorAll('.share-dots button')];
    strip.addEventListener('scroll', () => {
      const k = current();
      dots.forEach((d, j) => (j === k ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
    }, { passive: true });
    const saveAll = () => files.forEach((f, k) => setTimeout(() => downloadFile(f), k * 350)); // spaced: Chrome drops a burst
    dlg.addEventListener('close', () => { urls.forEach((u) => URL.revokeObjectURL(u)); dlg.remove(); });
    dlg.addEventListener('click', async (e) => {
      if (e.target === dlg || e.target.closest('[data-close]')) return dlg.close();
      const dot = e.target.closest('[data-slide]');
      if (dot) return strip.scrollTo({ left: +dot.dataset.slide * step(), behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      const to = e.target.closest('[data-kind]')?.dataset.kind;
      if (to) {
        if (to === kind || sharing) return;
        for (const b of dlg.querySelectorAll('[data-kind]')) b.classList.toggle('on', b.dataset.kind === to);
        strip.classList.add('is-drawing');
        await openShareSheet(to, kinds, dlg);
        if (!dlg.open) return;
        strip.classList.remove('is-drawing'); // it couldn't be drawn: still on this one
        for (const b of dlg.querySelectorAll('[data-kind]')) b.classList.toggle('on', b.dataset.kind === kind);
        return;
      }
      if (e.target.closest('[data-save]')) { saveAll(); return toast(many ? `${n} images saved` : 'Image saved'); }
      if (e.target.closest('[data-data]')) { dlg.close(); return job.raw(); }
      if (e.target.closest('[data-share]')) {
        // All at once if the browser takes several files, else the one in view.
        const shown = [files[current()]];
        const send = navigator.canShare?.({ files }) ? files : navigator.canShare?.({ files: shown }) ? shown : null;
        if (send) {
          try {
            await navigator.share({ files: send, text });
            // One at a time: the sheet stays open so the next image can be swiped to and shared.
            if (send.length < n) toast('This browser shares one image at a time: swipe to the next and share again');
            else dlg.close();
          } catch (err) {
            if (err.name !== 'AbortError') toast(`Sharing failed. Save ${many ? 'the images' : 'the image'} instead.`);
          }
        } else {
          saveAll();
          toast(`This browser can’t share images: saved ${many ? 'them' : 'it'} instead`);
        }
      }
    });
    dlg.showModal();
    old?.close();
  } catch (err) {
    toast(err.message || 'Could not draw the share image');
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
        { id: 'same', tag: 'Wearing tip', text: 'Wear it the <b>same way round</b> every time.', sub: 'Same ankle, same side, so your counts stay consistent.' },
        { id: 'anytime', tag: 'Connect any time', text: 'The band <b>keeps counting</b> on its own.', sub: 'Connect whenever you like: it catches up on every jump.' },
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
  // Saved: the session, then how it compares with the last session that had jumps (a session spent
  // resting or with the band off is no yardstick), a badge, and the weight tip if missing.
  const prev = earlier(s).find((m) => m.summary.jumps > 0)?.summary;
  const diff = prev ? t.jumps - (prev.jumps || 0) : 0;
  const won = BADGES.find((x) => badges.unlocked[x.id] >= s.meta.startedAt);
  return {
    key: `saved:${s.meta.id}`, pose: 'win', cta: 'Share', act: 'share', icon: 'share', msgs: [
      {
        id: 'sum', tag: 'Saved', text: `<b>${num(t.jumps)}</b> jumps in <b>${sets}</b> ${plural(sets, 'set')}.`,
        sub: `Best pace <b>${bestPace}</b>/min${t.doubleUnders ? ` · <b>${num(t.doubleUnders)}</b> ${plural(t.doubleUnders, 'double under')}` : ''}.`,
      },
      prev && t.jumps > 0 && {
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

// Pictures: assets/coach/<pose>.webp; a live set shows the detected skill's sprite instead. A pose that
// failed once draws the hero sprite straight away, so the 1 s refresh never retries or flashes it.
const coachMissing = new Set();
window.__coachMiss = (img, pose) => {
  coachMissing.add(pose);
  img.setAttribute('onerror', "window.__figMiss(this, 'hero')");
  img.src = 'assets/skills/hero.webp';
};
let posesWarm = false;
function warmPoses() {
  if (posesWarm) return;
  posesWarm = true;
  for (const p of POSES) {
    const img = new Image();
    img.onerror = () => coachMissing.add(p);
    img.src = `assets/coach/${p}.webp`;
  }
}
function poseHTML(pose) {
  if (SKILLS[pose]) return skillArt(pose, 'coach-fig');
  if (coachMissing.has(pose)) return skillArt('hero', 'coach-fig');
  return `<span class="coach-fig" data-pose="${pose}"><img src="assets/coach/${pose}.webp" alt="" decoding="async" onerror="window.__coachMiss(this, '${pose}')"></span>`;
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
  { id: 'century', name: 'Century', desc: '100 jumps in one session', icon: 'fire', color: COLORS.progress, goal: 100, key: 'jumps', art: 'assets/badges/century.webp' },
  { id: 'unbroken50', name: 'Unbroken 50', desc: '50 jumps in a row', icon: 'streak', color: COLORS.jump, goal: 50, key: 'streak', art: 'assets/badges/unbroken50.webp' },
  { id: 'double', name: 'Double trouble', desc: 'Your first double under', icon: 'double', color: COLORS.rest, goal: 1, key: 'du', art: 'assets/badges/double.webp' },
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

// Every saved session, oldest first, so a badge missing from storage is dated by the session that first earned it.
function noteAllBests(list) {
  for (const m of [...list].sort((x, y) => x.startedAt - y.startedAt)) noteBests(m.summary, m.endedAt || m.startedAt, false);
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

// Signed in with no name of their own: the account's name and photo stand in. Only shown, never written
// into the profile, so profile sync is unchanged.
const accountName = () => (cloud.acct.me?.name || '').trim().replace(/\s+/g, ' ');
// A photo that failed once (offline, or Google refusing it) shows the initial straight away on later renders.
const photoMissing = new Set();
window.__photoMiss = (img) => {
  photoMissing.add(img.getAttribute('src'));
  img.remove();
};
function accountPhoto() {
  let u = cloud.acct.me?.avatar || '';
  if (!/^https:\/\//i.test(u)) return '';
  // Google photo URLs end in a size (=s96-c): ask for one sharp at 72 px on a 3× screen.
  if (/^https:\/\/[^/]*googleusercontent\.com\//i.test(u)) u = u.replace(/=s\d+(-c)?$/, '=s256-c');
  return photoMissing.has(u) ? '' : u;
}
const profNote = () => `Weight is used to estimate calories burned. ${cloud.acct.me ? 'Saved to your account too.' : 'Everything stays on this phone.'}`;

// Header, then lifetime numbers and badges: everything on the profile that is not the form or the account.
async function profileLiveHTML() {
  const list = (await store.listSessions()).filter((m) => !m.demo);
  const liveId = recording() ? state.session.meta.id : null;
  let jumps = 0;
  for (const m of list) if (m.id !== liveId && m.status !== 'active') jumps += m.summary?.jumps || 0;
  if (liveId) jumps += state.analysis?.totals.jumps || 0;
  const n = list.length;
  const name = profile.name || accountName();
  const photo = profile.name ? '' : accountPhoto();
  const initial = name ? esc([...name][0].toLocaleUpperCase()) : ICON.person;
  // The photo sits over the initial, so a slow photo shows the initial first and a failed one leaves it.
  const avatar = photo ? `${initial}<img class="avatar-img" src="${esc(photo)}" alt="" referrerpolicy="no-referrer" onerror="window.__photoMiss(this)">` : initial;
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
    <label class="field"><span class="field-label">Name</span><input class="input" type="text" maxlength="30" autocomplete="given-name" autocapitalize="words" enterkeyhint="done" placeholder="${esc(accountName() || 'Your name')}" data-prof="name" value="${esc(profile.name || '')}"></label>
    <div class="field prof-grid">${Object.keys(PROFILE_NUM).map(numField).join('')}</div>
    <p class="muted prof-note">${profNote()}</p></div>`;
}
// The parts of "About you" that follow the account, updated in place so the form keeps focus and what is typed.
function refreshAboutCard() {
  const input = $('#view [data-prof="name"]');
  if (input) input.placeholder = accountName() || 'Your name';
  const note = $('#view .prof-note');
  if (note && note.textContent !== profNote()) note.textContent = profNote();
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

// The parts a session's screen and a day's page have in common.
function heroHTML(a, dur, chip, animateFrom) {
  const t = a?.totals;
  const ring = ringSVG({
    bins: a?.bins,
    binS: a?.binS || 1,
    durationS: dur,
    goalS: ringGoal(dur),
    animateFrom,
    badges: {
      [ACT.JUMP]: skillArt('bounce', 'badge-art'),
      [ACT.MOVE]: skillArt('walk', 'badge-art'),
      [ACT.REST]: skillArt('rest', 'badge-art'),
    },
  });
  const bigText = t ? num(t.jumps) : '0';
  return `<section class="hero">
    <div class="ring-wrap">${ring}
      <div class="ring-center">
        <div class="big" data-len="${bigText.length}" data-value="${t ? t.jumps : 0}">${bigText}</div>
        <div class="sub">jumps${t?.doubleUnders ? ` · <b>${t.doubleUnders}</b> double unders` : ''}</div>
        ${chip}
      </div>
    </div>
    <div class="ring-legend"><span><i style="background:${COLORS.jump}"></i>Jumping <b>${t ? mmss(t.jumpTimeS) : '0:00'}</b></span><span><i style="background:${COLORS.move}"></i>Moving <b>${t ? mmss(t.moveTimeS) : '0:00'}</b></span><span><i style="background:${COLORS.rest}"></i>Resting <b>${t ? mmss(t.restTimeS) : '0:00'}</b></span></div>
  </section>`;
}

function numberRowsHTML(t, dur, kcal, has, note) {
  // Jump time can't be more than the session (a safety net: analysis.js keeps them in step).
  const jumpS = Math.min(t?.jumpTimeS || 0, dur);
  return `<div class="rows">
    ${row(ICON.timer, COLORS.jump, 'Jump time', dur ? jumpS / dur : 0, mmss(jumpS), has ? `of ${mmss(dur)}` : '', note)}
    ${row(ICON.fire, COLORS.progress, 'Calories', (kcal || 0) / 150, kcal === null ? '–' : num(kcal), 'kcal', kcal === null ? 'add weight in Profile' : 'estimate')}
    ${row(ICON.gauge, COLORS.rest, 'Speed', (t?.avgJpm || 0) / 200, t ? Math.round(t.avgJpm) : 0, '/min', `best ${t ? Math.round(t.bestJpm10s) : 0}`)}
    ${row(ICON.streak, COLORS.progress, 'Longest streak', (t?.longestStreak || 0) / 300, t ? num(t.longestStreak) : 0, 'jumps')}
    ${row(ICON.up, COLORS.move, 'Jump height', (t?.avgHeightCm || 0) / 15, t ? one(t.avgHeightCm) : '0.0', 'cm', `max ${t ? one(t.maxHeightCm) : '0.0'} cm`)}
    ${row(ICON.double, COLORS.rest, 'Double unders', (t?.doubleUnders || 0) / 100, t ? t.doubleUnders : 0, 'jumps')}
    ${row(ICON.impact, COLORS.jump, 'Landing force', (t?.avgImpactG || 0) / 10, t ? one(t.avgImpactG) : '0.0', 'g', 'average')}
  </div>`;
}

const speedLegend = () => `<div class="legend"><span><i style="background:${COLORS.jump}"></i>jumping</span><span><i style="background:${COLORS.move}"></i>moving</span><span><i style="background:${COLORS.rest}"></i>resting</span><span><i style="background:${COLORS.nodata}"></i>no data</span></div>`;

// Set rows, newest first. startOf(set): the text for when it began.
const setRowsHTML = (bouts, startOf) => bouts.map((b, k) => `<div class="set">${skillArt(b.skill, 'set-art')}<div class="set-main"><b>Set ${k + 1} · ${SKILLS[b.skill].name}</b><small>${startOf(b)} · ${mmss(b.durationS)} · ${Math.round(b.jpm)}/min · ${one((9.81 * b.airtime * b.airtime) / 8 * 100)} cm</small></div><div class="set-val">${b.jumps}${b.doubles && b.skill === 'mixed' ? `<small>${b.doubles} DU</small>` : '<small>jumps</small>'}</div></div>`).reverse();

function dashboard(s, a, readOnly) {
  const t = a?.totals;
  const dur = s ? (a ? t.durationS : 0) : 0;
  const c = readOnly ? null : coach(a, s);
  if (c) coachShown = c;
  // Today has no button row: the middle button connects the band, or shares once it is connected.

  const bouts = a?.bouts || [];
  const landings = bouts.flatMap((b) => b.landings);
  // A finished session says plainly that it has no jumps; while recording the charts wait for the first ones.
  const over = !!s && s.meta.status !== 'active';
  const noJumps = over && !t?.jumps;
  const none = (text) => `<p class="muted empty">${text}</p>`;
  const statusPill = readOnly
    ? `<span class="chip">${when(s.meta.startedAt)}</span>`
    : s && recording() && bandLinked()
      ? `<span class="chip live" ${phase()}>Live · ${mmss(dur)}</span>`
      : `<span class="chip">${!bandLinked() ? 'Not connected' : s ? 'Saved' : 'Ready'}</span>`;
  return `
  ${heroHTML(a, dur, readOnly ? `<span class="chip">${mmss(dur)}</span>` : liveChip(a), entering ? 0 : ringRunsShown)}
  ${readOnly
    ? `<div class="actions"><button class="pill dark" data-act="share-view">${ICON.share}<span>Share</span></button><button class="round" data-act="export-view" title="Download data (CSV + JSON)" aria-label="Download data (CSV + JSON)">${ICON.download}</button><button class="round" data-act="delete-view" title="Delete" aria-label="Delete">${ICON.trash}</button></div>`
    : ''}
  ${c ? coachHTML(c) : ''}
  ${readOnly ? '' : todaySoFarHTML(s)}

  <div class="section-head"><h2>Session numbers</h2>${statusPill}</div>
  ${numberRowsHTML(t, dur, kcalFor(t), !!s, s ? 'of the session' : 'no session yet')}

  <div class="card"><div class="card-head"><h3>Speed</h3><span>jumps / min over the session</span></div>
    ${noJumps ? none('No jumps in this session, so there’s no speed to chart. If you were skipping, wear the band snug on the outside of your ankle.') : `${a ? speedSVG(a.speedSeries, a.bins, a.binS, t.durationS) : speedSVG([], null, 1, 60)}
    ${speedLegend()}`}
  </div>

  <div class="card"><div class="card-head"><h3>Rhythm</h3><span>last 48 jumps · bar height = jump height</span></div>
    ${noJumps ? none('No jumps, so no rhythm to show.') : `${rhythmSVG(landings)}
    <div class="legend"><span><i style="background:${COLORS.jump}"></i>single</span><span><i class="ringed" style="background:${COLORS.rest}"></i>double under</span><span><i style="background:${COLORS.move}"></i>alternating foot</span></div>`}
  </div>

  <div class="card"><div class="card-head"><h3>Jumps per minute</h3><span>each bar = one minute</span></div>${noJumps ? none('No jumps in any minute.') : perMinuteSVG(a?.perMinute || [])}</div>

  <div class="card"><div class="card-head"><h3>Sets</h3><span>${bouts.length ? `${bouts.length} ${over ? plural(bouts.length, 'set') : 'so far'} · newest first` : over ? 'none' : 'none yet'}</span></div>
    ${bouts.length ? `<div class="sets">${setRowsHTML(bouts, (b) => mmss(b.start)).join('')}</div>` : none(over ? 'No sets in this session.' : 'Sets appear after 3 jumps in a row.')}
  </div>
  ${readOnly ? markersCard(s) : `<div class="card"><div class="card-head"><h3>Live sensor</h3><span>total acceleration · last 4 s</span></div><div id="spark">${sparkSVG(state.live)}</div><div class="mono" id="sparkInfo"></div></div>`}
  <p class="foot muted">Skill labels are a first guess (beta). They get trained on your filmed sessions.</p>`;
}

// Today: the day's total under the coach, since the ring above it is only the current session. Shown as soon
// as it says more than the ring does: other sessions today, or no session on screen (band not connected).
function todaySoFarHTML(s) {
  const key = dayKey(Date.now());
  const list = pastSessions.filter((m) => dayKey(m.startedAt) === key && !shortSession(m));
  if (!list.some((m) => m.id !== s?.meta.id && m.summary.jumps)) return '';
  return dayTotalCardHTML(key, list, recording() ? 'Earlier today' : 'Today so far');
}
// act = false for the style guide's copy (not pressable).
function dayTotalCardHTML(key, list, title, act = true) {
  const t = dayTotals(list);
  const jumped = list.filter((m) => m.summary?.jumps).reverse(); // earliest first
  const stat = (v, unit, label) => `<div><b>${v}${unit ? `<i>${unit}</i>` : ''}</b><small>${label}</small></div>`;
  return `<section class="card day-total"><div class="card-head"><h3>${title}</h3><span>${num(t.sessions)} ${plural(t.sessions, 'session')}</span></div>
    <div class="day-total-num"><b>${num(t.jumps)}</b><span>${plural(t.jumps, 'jump')}${t.doubleUnders ? ` · ${num(t.doubleUnders)} double ${plural(t.doubleUnders, 'under')}` : ''}</span></div>
    ${jumped.length > 1 ? `<div class="day-split" aria-hidden="true">${jumped.map((m) => `<i style="flex-grow:${m.summary.jumps}"></i>`).join('')}</div>` : ''}
    <div class="day-stats">${stat(mmss(t.jumpTimeS), '', 'jump time')}${stat(Math.round(t.avgJpm), '/min', 'average speed')}${stat(num(t.longestStreak), '', 'longest streak')}</div>
    <div class="btn-grid"><button class="pill dark"${act ? ` data-act="share-day:${key}"` : ''}>${ICON.share}<span>Share day</span></button><button class="pill soft"${act ? ` data-act="day:${key}"` : ''}><span>See the day</span></button></div></section>`;
}

function markersCard(s) {
  const m = s.meta.markers || [];
  return `<div class="card"><div class="card-head"><h3>Sync marks</h3><span>for lining up video</span></div>${m.length ? m.map((x) => `<div class="mono">${mmss((x.index || 0) / s.meta.hz)} into session · ${new Date(x.wallMs).toLocaleTimeString()} (${x.source})</div>`).join('') : '<p class="muted empty">No marks. To line up a video, stomp 3 times with the band foot, 2 s apart, while filming.</p>'}</div>`;
}

// ---------- skills ----------
// The Skills tab lists these by status, in this order: tracked (counted and named), beta (counted, the name
// is a first guess), soon (not told apart yet: filmed sets teach the band), hard (one ankle can't see it).
// `how` and `cues` say how to do the skill, `sees` what the ankle band picks up (docs/jump-rope-skills.md).
// Only the keys in SKILLS (analysis.js) are ever detected; the rest are labels until they are trained.
const SKILL_STATUS = {
  tracked: { tag: 'tracked', color: COLORS.progress, group: 'Tracked', sub: 'Counted and named in your sessions' },
  beta: { tag: 'beta', color: COLORS.move, group: 'Beta', sub: 'Counted, still learning to name them' },
  soon: { tag: 'coming soon', group: 'Coming soon', sub: 'Filmed sets will teach the band these' },
  hard: { tag: 'needs arm sensor', group: 'Needs an arm sensor', sub: 'One ankle band can’t see your arms' },
};
const skillTag = (status) => {
  const s = SKILL_STATUS[status];
  return `<span class="tag${s.color ? '' : ' soft'}"${s.color ? ` style="background:${s.color}"` : ''}>${s.tag}</span>`;
};

const SKILL_CARDS = [
  {
    key: 'bounce', name: 'Basic bounce', status: 'tracked',
    how: 'Both feet together, small hops, one rope pass per jump.',
    cues: ['Land softly on the balls of your feet: beginners land about twice as hard.', 'Stay low: about 2 cm off the floor is plenty.'],
    sees: 'A light moment in the air, then a landing spike, on every rope turn. Each landing is 1 jump, and the time in the air gives your jump height.',
  },
  {
    key: 'double', name: 'Double unders', status: 'tracked',
    how: 'One higher jump while the rope passes twice.',
    cues: ['Jump higher than a single: toes about 15–25 cm up.', 'Turn the rope faster for that jump, so it passes twice.', 'Land on both feet together.'],
    sees: 'The rope keeps a steady beat. A landing about 1.5 beats after the last one, and much harder than your usual, is a double under: 1 jump, 2 rope turns.',
  },
  {
    key: 'mixed', name: 'Singles + double unders', status: 'tracked',
    how: 'The “one, one, one, DOUBLE” rhythm: singles with double unders mixed in.',
    cues: ['Keep the rope’s beat steady: only the jump gets higher.', 'Land the double on both feet, then go straight back to singles.'],
    sees: 'Each landing is checked against the set’s beat: on time is a single, late and hard is a double under. A set with some doubles shows as mixed, mostly doubles as double unders.',
  },
  {
    key: 'alternate', name: 'Alternate step', status: 'beta',
    how: 'Jogging step: feet take turns, one foot per rope turn.',
    cues: ['Lift the free foot just 2–3 cm.', 'Each foot takes more load than in a bounce: build up slowly.'],
    sees: 'The band only feels its own foot, which lands every second rope turn, so each landing counts 2. The foot stays up longer than in walking, which keeps walks out.',
  },
  {
    key: 'highknees', name: 'High knees', status: 'beta',
    how: 'An alternate step with the knee driven up before each landing.',
    cues: ['Land on one foot and drive the other knee up, then switch.', 'It’s a harder alternate step: start slow.'],
    sees: 'Not told apart yet: high knees count like an alternate step, 2 jumps per landing of the band foot. The big knee swing should give it away once it’s filmed.',
  },
  // Coming soon: two-foot skills, then one foot at a time, then advanced (docs/jump-rope-skills.md, section 6).
  // `film` is what to record for the skill, when it differs from the usual 30–60 s sets.
  {
    key: 'skier', name: 'Skier', status: 'soon',
    how: 'Feet together, hopping side to side.',
    cues: ['Keep your feet together.', 'Hop over an imaginary line, one hop per rope turn.'],
    sees: 'The same flight and landing as a bounce, plus a sideways push that switches direction every turn. For now it counts as a basic bounce.',
  },
  {
    key: 'bell', name: 'Bell', status: 'soon',
    how: 'Feet together, hopping forward and back over an imaginary line, like a bell swinging.',
    cues: ['Keep your feet together.', 'Hop about 30 cm forward, then back, one hop per rope turn.'],
    sees: 'Forward and back pushes at the ankle that flip every turn, with no change in foot angle. One ankle should see that once it’s filmed. For now it counts as a basic bounce.',
    film: 'do 3 sets of 30 s, one at a comfortable pace and one fast.',
  },
  {
    key: 'jacks', name: 'Jumping jacks', status: 'soon',
    how: 'Feet apart, feet together (side straddle).',
    cues: ['Feet apart on one turn, together on the next.', 'Keep the hops small and on the beat.'],
    sees: 'Like a bounce, but the band leg tilts out and back every turn. Skier moves the ankle sideways too, so it needs filmed sets to tell them apart. For now it counts as a basic bounce.',
  },
  {
    key: 'crossfeet', name: 'Cross feet', status: 'soon',
    how: 'Like jumping jacks, but the feet cross instead of closing. Switch which foot is in front.',
    cues: ['Feet apart, then crossed at the shins, feet close together.', 'Switch which foot crosses in front.'],
    sees: 'Side to side like jumping jacks, with the band foot in front on one cross and behind on the next. It needs filmed sets to tell it from jacks.',
    film: 'do 3 sets of 30 s, and say which foot crosses in front first.',
  },
  {
    key: 'scissors', name: 'Scissors', status: 'soon',
    how: 'Land with one foot forward and one back, then switch them on the next jump.',
    cues: ['Front foot lands flat, back foot on its toes.', 'Switch feet on every jump.'],
    sees: 'A landing every turn, with the shin tilting one way, then the other, as the front and back foot swap. One ankle should see that once it’s filmed.',
    film: 'do 3 sets of 30 s, one comfortable and one fast, switching feet every jump.',
  },
  {
    key: 'twist', name: 'Twist', status: 'soon',
    how: 'Feet together, hips turn so your toes point left, then right, on each jump.',
    cues: ['Turn your hips and feet; your chest keeps facing forward.', 'Toes swing between 10 and 2 o’clock.'],
    sees: 'The shin twists around its long axis on every jump, about 120° side to side in a full twist. No other skill does that, so one ankle should see it clearly once it’s filmed.',
    film: 'do 3 sets of 30 s: one left, right (full twist), one left, front, right, front (half twist).',
  },
  {
    key: 'doublebounce', name: 'Double bounce', status: 'soon',
    how: 'Two small hops for each slow rope pass: one over the rope, one while it’s overhead.',
    cues: ['Turn the rope slowly: one pass for every two hops.', 'Make the second hop a small, soft rebound.'],
    sees: 'Two landings for every slow rope turn: a jump, then a smaller rebound. Until it learns that big, small pattern, it may read as a fast bounce and count each turn twice.',
    film: 'do 3 sets of 30 s with a slow rope. Saying the name keeps it from being labelled a basic bounce.',
  },
  {
    key: 'boxer', name: 'Boxer skip', status: 'soon',
    how: 'Weight shifts side to side with a tiny double bounce.',
    cues: ['Put your weight on one foot: the other just taps.', 'Switch every turn, or every few turns.', 'Stay low and relaxed: it’s a step for long sets.'],
    sees: 'Landings come every turn, hard on the loaded foot and soft on the tap. One ankle can see that heavy, light pattern, but it needs filmed sets to learn it.',
  },
  {
    key: 'shuffle', name: 'Shuffle', status: 'soon',
    how: 'Alternating hops with the free foot pushed forward. Names vary: your first video shows which shuffle you do.',
    cues: ['Hop on one foot and push the other foot forward.', 'Keep your weight back and let your hips twist.'],
    sees: 'Like an alternate step, plus a forward kick at the ankle every second turn. It needs filmed sets to tell it from alternate steps and high knees.',
  },
  {
    key: 'mummy', name: 'Mummy kicks', status: 'soon',
    how: 'Feet take turns kicking straight out in front, legs stiff and low, like a movie mummy.',
    cues: ['Kick with a straight leg, foot at shin height, toes up.', 'Switch legs every rope turn.'],
    sees: 'The band foot lands every second turn and swings forward, leg straight, on the turns between. That’s close to the shuffle and heel-toe taps, so it needs filmed sets to learn.',
    film: 'do 3 sets of 30 s, one comfortable and one fast, starting once on each foot.',
  },
  {
    key: 'heeltoe', name: 'Heel-toe taps', status: 'soon',
    how: 'Hop on one foot while the other taps its heel in front, then its toe behind. Then switch feet.',
    cues: ['The tapping foot carries no weight: touch and go.', 'Heel in front, toe behind, then switch feet.'],
    sees: 'Strong hops and light taps take turns while the foot reaches forward or back. That’s close to scissors and mummy kicks, so it needs filmed sets to learn.',
    film: 'do 3 sets of 30 s, starting once on each foot. Say so if you only tap heels.',
  },
  {
    key: 'singleleg', name: 'Single-leg hops', status: 'soon',
    how: 'Hop on one foot with the other lifted behind you. Switch legs halfway.',
    cues: ['Bend the free knee so the foot stays behind you.', 'Hard on the calves: keep the sets short.'],
    sees: 'On the band leg: a landing every turn, with longer ground contact than a two-foot bounce. On the other leg the band just hangs, which looks like rest.',
    film: 'do 2 sets of 30 s on the band leg and 2 on the other leg, and say which leg each time.',
  },
  {
    key: 'triple', name: 'Triple unders', status: 'soon', level: 'advanced',
    how: 'Three rope passes in one big jump. Advanced: get double unders steady first.',
    cues: ['Jump about three times as high as a single.', 'Hands close to your hips, wrists turning fast, knees tucked a little.'],
    sees: 'The longest time in the air of any skill, but a big double under comes close, and the band can’t count rope passes. For now a triple under may count as a double under.',
    film: 'do 3 sets of as many as you can; singles between them are fine. Say “miss” when the rope catches.',
  },
  {
    key: 'crisscross', name: 'Criss-cross', status: 'hard',
    how: 'Arms cross in front as the rope comes over; the feet do a basic bounce.',
    cues: ['Cross your forearms as the rope comes down, uncross on the next turn.', 'Keep your feet in a basic bounce.'],
    sees: 'Your feet do a basic bounce, and the band only feels your feet. Crosses count as basic bounces: telling them apart would need a sensor on your wrist.',
  },
  {
    key: 'sideswing', name: 'Side swing', status: 'hard',
    how: 'Swing the rope beside you instead of jumping it, for active rest. The band can’t see your arms.',
    cues: ['Hold both handles together and swing the rope beside you.', 'Keep your feet down, or bounce lightly to the beat.'],
    sees: 'The rope never passes under your feet, and the band only feels your feet. With no time in the air, a side swing stays out of your jump count, but the band can’t tell it was a side swing.',
    film: 'do 3 sets of 30 s with your feet still, plus 1 set of side swing, then jump, so the band learns it isn’t a jump.',
  },
];

function skillsView() {
  const a = state.analysis;
  const card = (c) => {
    const st = a?.skills[c.key];
    return `<button class="skill-card" data-status="${c.status}" data-act="skill:${c.key}" aria-haspopup="dialog" aria-label="${c.name}, ${SKILL_STATUS[c.status].tag}${c.level ? `, ${c.level}` : ''}" aria-describedby="how-${c.key}">${skillArt(c.key, 'skill-art', true)}<span class="skill-body"><span class="skill-top"><span class="skill-name">${c.name}</span>${skillTag(c.status)}${c.level ? `<span class="tag soft">${c.level}</span>` : ''}</span>${st ? `<span class="skill-count"><b>${num(st.jumps)}</b> jumps · ${st.sets} set${st.sets === 1 ? '' : 's'}</span>` : ''}<span class="skill-how" id="how-${c.key}">${c.how}</span></span><span class="skill-go">${ICON.chevron}</span></button>`;
  };
  const groups = Object.keys(SKILL_STATUS).map((k) => [k, SKILL_CARDS.filter((c) => c.status === k)]).filter(([, cs]) => cs.length);
  return `<div class="page-head"><h1>Skills</h1><p class="muted">What the band can recognise now, and what it learns next from your filmed sessions. Tap a skill for tips.</p></div>
  ${groups.map(([k, cs]) => `<section class="skill-group" aria-labelledby="group-${k}"><div class="skill-group-head"><h2 id="group-${k}">${SKILL_STATUS[k].group}</h2><span>${SKILL_STATUS[k].sub}</span></div>
  <div class="skills">${cs.map(card).join('')}</div></section>`).join('')}`;
}

// Your numbers for one skill: the session on Today (live, or the one just finished), plus all saved sessions
// where the summaries hold it (only double unders do: no per-skill storage is kept for the rest).
function skillNumbersHTML(key) {
  const a = state.analysis, s = state.session;
  // Filled in by openSkill from every saved session, with or without a session on Today.
  const allTime = key === 'double' || key === 'mixed' ? '<div class="kv" data-alltime><span>All saved sessions</span><b>…</b></div>' : '';
  if (!a || !s) return `<p class="muted">This skill’s numbers show here for the session on Today, live or just finished. History keeps every session’s totals.</p>${allTime}`;
  const st = a.skills[key];
  const label = `${recording() ? 'This session' : 'Last session'} · ${when(s.meta.startedAt)}`;
  const du = a.bouts.reduce((n, b) => n + (b.skill === key ? b.doubles : 0), 0);
  const tile = (v, unit) => `<div><b>${v}</b><small>${unit}</small></div>`;
  const body = st
    ? `<div class="skill-stats">${tile(num(st.jumps), 'jumps')}${tile(st.sets, st.sets === 1 ? 'set' : 'sets')}${tile(mmss(st.timeS), 'jumping')}${du ? tile(num(du), du === 1 ? 'double under' : 'double unders') : ''}</div>`
    : `<p class="muted">${key === 'double' ? 'No sets of mostly double unders yet.' : 'None in this session yet.'}</p>`;
  // Double unders also turn up inside mixed sets: say how many in all.
  const allDu = a.totals.doubleUnders;
  const inAll = key === 'double' && allDu && allDu !== du ? `<div class="kv"><span>In all sets this session</span><b>${duText(allDu)}</b></div>` : '';
  return `<p class="skill-when">${label}</p>${body}${inAll}${allTime}`;
}
const duText = (n) => `${num(n)} double under${n === 1 ? '' : 's'}`;

// How skills get trained here: a filmed set lined up with the band's data by 3 stomps (see README).
function skillTrainHTML(c) {
  const me = cloud.acct.me;
  const send = me?.share
    ? 'Sharing is on, so the recording reaches training.'
    : me
      ? 'Then turn on sharing in Settings, or download the session from History and send it with the video.'
      : 'Then sign in with sharing on, or download the session from History and send it with the video.';
  return `<section class="skill-train"><h4>Help train it</h4><p>The band learns new skills from filmed sessions, lined up with its own data.</p>
    <ol><li>Film from the side, whole body and rope in shot.</li>
    <li>Start a session, then stomp 3 times with the band foot, 2 s apart. That lines the video up with the band.</li>
    <li>Say “${c.name}” out loud, then ${c.film || 'skip it for 30–60 s. Rest, and repeat 2–3 times.'}</li></ol>
    <p class="muted">${send}</p></section>`;
}

// Tapping a skill card opens its details in a sheet like the share sheet. It lives on <body>, outside #view,
// so the live re-render never rebuilds or closes it.
function openSkill(key) {
  const c = SKILL_CARDS.find((x) => x.key === key);
  if (!c || document.querySelector('dialog.skill-sheet')) return;
  const counted = c.status === 'tracked' || c.status === 'beta';
  const dlg = document.createElement('dialog');
  dlg.className = 'share-sheet skill-sheet';
  dlg.setAttribute('aria-labelledby', 'skillSheetName');
  dlg.innerHTML = `<div class="sheet-body">
    <div class="skill-hero" data-status="${c.status}">${skillArt(c.key, 'skill-art', true)}<button class="round" data-close aria-label="Close">${ICON.close}</button></div>
    <div class="skill-title"><h3 id="skillSheetName">${c.name}</h3>${skillTag(c.status)}${c.level ? `<span class="tag soft">${c.level}</span>` : ''}</div>
    <section><h4>How to do it</h4><p>${c.how}</p>${c.cues?.length ? `<ul class="skill-cues">${c.cues.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}</section>
    <section><h4>What the band sees</h4><p>${c.sees}</p></section>
    ${counted ? `<section><h4>Your numbers</h4>${skillNumbersHTML(c.key)}</section>` : ''}
    ${c.status === 'beta' || c.status === 'soon' || c.film ? skillTrainHTML(c) : ''}
  </div>`;
  document.body.append(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.showModal();
  dlg.scrollTop = 0;
  const all = dlg.querySelector('[data-alltime] b');
  if (all) {
    store.listSessions().then(
      (list) => {
        const n = list.reduce((sum, m) => sum + (m.summary?.doubleUnders || 0), 0);
        all.textContent = duText(n);
      },
      () => all.closest('.kv').remove(),
    );
  }
}

// What's new: the release notes sheet (js/whatsnew.js), shown once per update. Seen as soon as it opens.
async function openWhatsNew(releases) {
  if (document.querySelector('dialog.news-sheet')) return;
  const art = news.preloadArt ? await news.preloadArt(releases[0]) : releases[0].art; // open with the pictures already there, minus any that failed
  if (document.querySelector('dialog')) return; // something else opened meanwhile: wait for the next launch
  const dlg = document.createElement('dialog');
  dlg.className = 'share-sheet news-sheet';
  dlg.setAttribute('aria-labelledby', 'newsTitle');
  dlg.innerHTML = news.whatsNewHTML([{ ...releases[0], art }, ...releases.slice(1)]);
  document.body.append(dlg);
  news.markSeen();
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.showModal();
  dlg.scrollTop = 0;
}

// ---------- history: one card per day, a page per day, then its sessions ----------
import * as dayCharts from './charts.js'; // the History charts (see recentDaysHTML)
// A day is the local calendar day a session started. The totals only add numbers each session saved in its
// summary; a session still recording (no summary yet) is listed but adds nothing. Demo sessions count only on
// a day that has nothing else.
const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const keyDate = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const clockTime = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
function dayLabel(key) {
  const d = keyDate(key);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const ago = Math.round((today - d) / 864e5);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() && { year: 'numeric' }) });
}
// Start tapped and stopped again with nothing in between: no jumps in under 20 s. Folded away on the day page.
const shortSession = (m) => m.status !== 'active' && !!m.summary && !m.summary.jumps && m.summary.durationS < 20;
// Newest day first, each day's sessions newest first (the list comes sorted newest first).
function groupDays(list) {
  const days = new Map();
  for (const m of list) {
    const k = dayKey(m.startedAt);
    if (!days.has(k)) days.set(k, []);
    days.get(k).push(m);
  }
  return [...days].map(([key, sessions]) => ({ key, sessions }));
}
function dayTotals(sessions) {
  const counted = sessions.some((m) => !m.demo) ? sessions.filter((m) => !m.demo) : sessions;
  const t = { sessions: 0, jumps: 0, jumpTimeS: 0, durationS: 0, doubleUnders: 0, sets: 0, bestJpm10s: 0, longestStreak: 0, maxHeightCm: 0, kcal: profile.weightKg ? 0 : null };
  let paced = 0; // Σ speed × jump time, for an average weighted by jump time
  for (const m of counted) {
    if (!shortSession(m)) t.sessions++;
    const s = m.summary;
    if (!s) continue;
    t.jumps += s.jumps || 0;
    t.jumpTimeS += s.jumpTimeS || 0;
    paced += (s.avgJpm || 0) * (s.jumpTimeS || 0);
    t.sets += s.sets || 0;
    t.durationS += s.durationS || 0;
    t.doubleUnders += s.doubleUnders || 0;
    t.bestJpm10s = Math.max(t.bestJpm10s, s.bestJpm10s || 0);
    t.longestStreak = Math.max(t.longestStreak, s.longestStreak || 0);
    t.maxHeightCm = Math.max(t.maxHeightCm, s.maxHeightCm || 0);
    if (t.kcal !== null) t.kcal += kcalFor(s) || 0; // each session at its own pace, as on its page
  }
  if (!t.sessions) t.sessions = counted.length; // a day of short ones only
  // Each session's own speed, weighted by its jump time, so a one-session day matches that session's row.
  t.avgJpm = t.jumpTimeS ? paced / t.jumpTimeS : 0;
  return t;
}
const sessionTags = (m) => `${m.demo ? '<span class="tag soft">demo</span>' : ''}${m.status === 'active' ? `<span class="tag" style="background:${COLORS.rest}">recording</span>` : ''}`;

// Between the items of a card's line: the dot stays at the end of a line, so no line starts with one.
const SEP = '&nbsp;· ';
// History: a day. act = false for the style guide's copy (not pressable).
function dayCardHTML({ key, sessions }, act = true) {
  const t = dayTotals(sessions);
  const d = keyDate(key);
  const live = sessions.some((m) => m.status === 'active');
  const demo = sessions.every((m) => m.demo);
  const tint = live ? COLORS.rest : demo ? COLORS.move : COLORS.jump;
  return `<button class="hist"${act ? ` data-act="day:${key}"` : ''}><span class="hist-date" style="background:${tint}"><b>${d.getDate()}</b><small>${d.toLocaleString(undefined, { month: 'short' })}</small></span>
    <div class="hist-main"><div class="hist-top"><b>${dayLabel(key)}</b>${demo ? '<span class="tag soft">demo</span>' : ''}${live ? `<span class="tag" style="background:${COLORS.rest}">recording</span>` : ''}</div>
    <small>${[`<b>${num(t.jumps)}</b>&nbsp;${plural(t.jumps, 'jump')}`, `${mmss(t.jumpTimeS)}&nbsp;jumping`, `${num(t.sessions)}&nbsp;${plural(t.sessions, 'session')}`, t.doubleUnders ? `${num(t.doubleUnders)}&nbsp;DU` : ''].filter(Boolean).join(SEP)}</small></div><span class="hist-go">${ICON.chevron}</span></button>`;
}

// A day's page: a session, its start time in the circle (an AM/PM under the time where the phone uses one).
function sessionRowHTML(m, act = true) {
  const s = m.summary;
  const tint = m.status === 'active' ? COLORS.rest : m.demo ? COLORS.move : COLORS.jump;
  const parts = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(m.startedAt));
  const clock = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  const ampm = parts.find((p) => p.type === 'dayPeriod')?.value || '';
  const title = !s ? `${mmss((m.n || 0) / (m.hz || 200))} recorded` : s.jumps ? `${num(s.jumps)} ${plural(s.jumps, 'jump')}` : 'No jumps';
  const sub = !s
    ? m.status === 'active' ? 'Still recording' : 'Open it to see the numbers'
    : s.jumps
      ? [`${mmss(s.jumpTimeS)}&nbsp;jumping in&nbsp;${mmss(s.durationS)}`, `${Math.round(s.avgJpm)}/min`, s.doubleUnders ? `${num(s.doubleUnders)}&nbsp;DU` : ''].filter(Boolean).join(SEP)
      : `${mmss(s.durationS)} session`;
  const quiet = shortSession(m); // grey circle: nothing happened in it
  return `<button class="hist"${act ? ` data-act="open:${m.id}"` : ''}><span class="hist-date time${quiet ? ' quiet' : ''}"${quiet ? '' : ` style="background:${tint}"`}><b>${clock}</b>${ampm ? `<small>${ampm}</small>` : ''}</span>
    <div class="hist-main"><div class="hist-top"><b>${title}</b>${sessionTags(m)}</div><small>${sub}</small></div><span class="hist-go">${ICON.chevron}</span></button>`;
}

// First start to last end.
const daySpan = (sessions) => ({
  from: Math.min(...sessions.map((m) => m.startedAt)),
  to: Math.max(...sessions.map((m) => m.endedAt || m.startedAt + ((m.n || 0) / (m.hz || 200)) * 1000)),
});

// The day as one: its finished sessions analysed one at a time (raw data is large) and joined. A session's
// analysis is kept, so coming back to the day is instant. The sessions come back with their numbers fresh from
// the analysis, so the rows add up to the total above them.
// missing: sessions only in the account so far; then there is no joined analysis yet.
const analysed = new Map(); // id → { n, analysis }
async function loadDay(key) {
  const all = (await store.listSessions()).filter((m) => dayKey(m.startedAt) === key && m.status !== 'active');
  let list = all.some((m) => !m.demo) ? all.filter((m) => !m.demo) : all;
  if (list.some((m) => !shortSession(m))) list = list.filter((m) => !shortSession(m));
  list.reverse(); // earliest first
  const missing = list.filter((m) => m.remote);
  if (missing.length || !list.length || !joining.mergeAnalyses) return { sessions: list, missing, analysis: null };
  const parts = [];
  for (const m of list) {
    let hit = analysed.get(m.id);
    if (hit?.n !== m.n) {
      const s = await store.loadSession(m.id);
      if (!s) continue; // deleted meanwhile
      hit = { n: m.n, analysis: analyze(s.analysisInput(), state.params) };
      if (analysed.size > 30) analysed.clear();
      analysed.set(m.id, hit);
    }
    parts.push({ meta: { ...m, summary: summarize(hit.analysis) }, analysis: hit.analysis, startedAt: m.startedAt });
  }
  return { sessions: parts.map((p) => p.meta), missing, analysis: parts.length ? joining.mergeAnalyses(parts) : null };
}

// Fetch a day's sessions that are only in the account, then show the full page. One go per visit: after a
// failure the page offers to try again.
async function fetchDay(key, missing) {
  const mine = (state.dayFetch = { key, failed: '' });
  try {
    for (const m of missing) {
      if (state.dayFetch !== mine) return; // left the day
      await cloud.download(m.id);
    }
  } catch (err) {
    mine.failed = err.message;
  }
  if (state.dayFetch === mine && state.tab === 'day' && state.day === key) render();
}

// The totals alone, from the saved summaries: until the day's recordings are on this phone.
function daySummaryHTML(t) {
  const tile = (v, unit, label) => `<div><b>${v}${unit && v !== '–' ? `<i>${unit}</i>` : ''}</b><small>${label}</small></div>`;
  const big = num(t.jumps);
  return `<div class="card day-sum"><div class="day-hero"><div class="big" data-len="${big.length}" data-value="${t.jumps}">${big}</div>
    <div class="day-sub">${plural(t.jumps, 'jump')}${t.doubleUnders ? ` · <b>${num(t.doubleUnders)}</b> double ${plural(t.doubleUnders, 'under')}` : ''}</div></div>
    <div class="day-stats">${[
      // Three to a row: time, then the jumps, then the speeds (two halves, or three with calories).
      tile(mmss(t.jumpTimeS), '', 'jump time'),
      tile(mmss(t.durationS), '', 'session time'),
      tile(num(t.sessions), '', plural(t.sessions, 'session')),
      tile(num(t.sets), '', plural(t.sets, 'set')),
      tile(num(t.longestStreak), '', 'longest streak'),
      tile(t.maxHeightCm ? one(t.maxHeightCm) : '–', 'cm', 'highest jump'),
      tile(t.jumps ? Math.round(t.avgJpm) : '–', '/min', 'average speed'),
      tile(t.bestJpm10s ? Math.round(t.bestJpm10s) : '–', '/min', 'best speed'),
      t.kcal !== null && t.jumps ? tile(num(t.kcal), 'kcal', 'calories, estimate') : '',
    ].join('')}</div></div>`;
}

// Two charts, from the saved summaries only. A namespace import, like whatsnew.js: a first open after an update
// can pair this file with an older cached charts.js, and then the charts are just left out.
// History: jumps on each of the last 14 days, today on the right, so the days without jumping show too.
// Left out until at least 2 of those days have jumps.
function recentDaysHTML(groups) {
  if (!dayCharts.daysSVG) return '';
  const byKey = new Map(groups.map((g) => [g.key, g.sessions]));
  const days = [];
  for (let k = 13; k >= 0; k--) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - k);
    const key = dayKey(d.getTime());
    const sessions = byKey.get(key);
    days.push({ label: String(d.getDate()), value: sessions ? dayTotals(sessions).jumps : 0, today: k === 0, act: sessions ? `day:${key}` : '' });
  }
  const active = days.filter((d) => d.value).length;
  if (active < 2) return '';
  return `<div class="card"><div class="card-head"><h3>Last 14 days</h3><span>jumps per day · jumped on ${active} of 14 days</span></div>${dayCharts.daysSVG(days)}</div>`;
}
// A day's page: jumps per session in the order they happened, which one carried the day. From 3 sessions with
// jumps (fewer read fine as rows). Tapping a bar opens that session.
function daySessionsChartHTML(sessions) {
  if (!dayCharts.sessionsSVG) return '';
  const counted = sessions.some((m) => !m.demo) ? sessions.filter((m) => !m.demo) : sessions;
  const list = counted.filter((m) => m.summary?.jumps).reverse();
  if (list.length < 3) return '';
  // 24-hour labels (18:29): short enough for a bar, and never an hour without its AM/PM.
  const fmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const clock = (ms) => fmt.format(new Date(ms));
  const items = list.map((m, k) => ({ label: list.length > 10 && k % 2 ? '' : clock(m.startedAt), value: m.summary.jumps, act: `open:${m.id}` }));
  return `<div class="card"><div class="card-head"><h3>Through the day</h3><span>jumps per session · earliest first</span></div>${dayCharts.sessionsSVG(items)}</div>`;
}

// null when the day has no sessions left (deleted meanwhile).
async function dayView(key) {
  state.history = await store.listSessions();
  const sessions = state.history.filter((m) => dayKey(m.startedAt) === key);
  if (!sessions.length) return null;
  const label = dayLabel(key);
  const d = keyDate(key);
  const date = d.toLocaleDateString(undefined, label === 'Today' || label === 'Yesterday' ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
  const { from, to } = daySpan(sessions);
  const span = clockTime(from) === clockTime(to) ? ` · ${clockTime(from)}` : ` · ${clockTime(from)} to ${clockTime(to)}`;
  const day = await loadDay(key);
  const fresh = new Map(day.sessions.map((m) => [m.id, m]));
  const main = sessions.filter((m) => !shortSession(m));
  const short = main.length ? sessions.filter(shortSession) : [];
  const shown = (main.length ? main : sessions).map((m) => fresh.get(m.id) || m);
  const a = day.analysis, t = a?.totals;
  const head = `<button class="back" data-act="back:${state.dayFrom}">${ICON.back}<span>${state.dayFrom === 'today' ? 'Back' : 'History'}</span></button>
  <div class="page-head"><h1>${label}</h1><p class="muted">${date}${span}</p></div>`;
  const list = `${daySessionsChartHTML(shown)}
  <div class="section-head day-list-head"><h2>Sessions</h2><span class="chip">newest first</span></div>
  <div class="hist-list">${shown.map((m) => sessionRowHTML(m)).join('')}</div>
  ${short.length ? `<details class="hist-short"${state.dayShortOpen ? ' open' : ''}><summary>${short.length} short ${plural(short.length, 'session')} with no jumps</summary><div class="hist-list">${short.map((m) => sessionRowHTML(m)).join('')}</div></details>` : ''}`;
  if (!a) {
    if (day.missing.length && state.dayFetch?.key !== key) fetchDay(key, day.missing);
    const failed = state.dayFetch?.key === key && state.dayFetch.failed;
    const note = !day.missing.length ? '' : failed
      ? `<p class="day-note muted">${esc(failed)} <button class="sheet-link" data-act="day-retry">Try again</button></p>`
      : '<p class="day-note muted">Downloading this day from your account for its ring and charts…</p>';
    return `${head}${daySummaryHTML(dayTotals(sessions))}${note}${list}`;
  }
  // Each session's calories at its own pace, as on its page.
  const kcal = profile.weightKg ? day.sessions.reduce((n, m) => n + (kcalFor(m.summary) || 0), 0) : null;
  const n = day.sessions.length;
  const dur = t.durationS;
  const sets = setRowsHTML(a.bouts, (b) => clockTime(b.at));
  const SETS = 6;
  return `${head}
  ${heroHTML(a, dur, `<span class="chip">${n > 1 ? `${n} sessions · ` : ''}${mmss(dur)}</span>`, entering ? 0 : Infinity)}
  <div class="actions"><button class="pill dark" data-act="share-day:${key}">${ICON.share}<span>Share day</span></button></div>
  <div class="section-head"><h2>Day numbers</h2><span class="chip">${n} ${plural(n, 'session')}</span></div>
  ${numberRowsHTML(t, dur, kcal, true, n > 1 ? 'of all sessions' : 'of the session')}
  ${list}
  ${t.jumps ? `<div class="card day-first-card"><div class="card-head"><h3>Speed</h3><span>${n > 1 ? 'jumps / min · dotted line = next session' : 'jumps / min over the session'}</span></div>${speedSVG(a.speedSeries, a.bins, a.binS, dur, a.breaks)}${speedLegend()}</div>
  <div class="card"><div class="card-head"><h3>Jumps per minute</h3><span>each bar = one recorded minute</span></div>${perMinuteSVG(a.perMinute)}</div>
  <div class="card"><div class="card-head"><h3>Sets</h3><span>${sets.length} ${plural(sets.length, 'set')} · newest first</span></div>
    <div class="sets">${sets.slice(0, SETS).join('')}</div>
    ${sets.length > SETS ? `<details class="hist-short"><summary>${sets.length - SETS} earlier ${plural(sets.length - SETS, 'set')}</summary><div class="sets">${sets.slice(SETS).join('')}</div></details>` : ''}</div>` : ''}`;
}

async function historyView() {
  state.history = await store.listSessions();
  const est = await store.storageEstimate();
  const days = groupDays(state.history);
  const rows = days.map((day) => dayCardHTML(day));
  const signedIn = !!cloud.acct.me;
  return `<div class="page-head"><h1>History</h1><p class="muted" id="histNote" data-signed="${signedIn}">Sessions are saved on this phone${signedIn ? ' and backed up to your account' : ''}.${est ? ` Using ${one((est.usage || 0) / 1e6)}&nbsp;MB.` : ''}</p></div>
  ${rows.length ? `${recentDaysHTML(days)}<div class="hist-list">${rows.join('')}</div>` : `<div class="card empty-state">${skillArt('rest', 'art')}<div><p><b>No sessions yet</b><span class="muted">Connect the band and tap start. Every session is saved here.</span></p><button class="pill dark small" data-tab="today">Go to Today</button></div></div>`}`;
}

function bandStatsHTML(tech = false) {
  const b = state.band, info = b?.info;
  const s = state.session;
  const lag = state.latestSeq !== null && s && recording() ? (state.latestSeq - s.resumeSeq()) / (info?.hz || 200) : null;
  const rows = [
    ['Status', b ? `${state.bandState}${state.bandDetail ? ` (${state.bandDetail})` : ''}` : 'not connected'],
    ['Name', b?.name || '—'],
  ];
  const techRows = [
    ['Firmware', info?.fw || '—'],
    ['Sample rate', info ? `${info.hz} Hz · ±${info.acc} g · ±${info.gyr} dps` : '—'],
    ['Band memory', info ? `${one(info.cap / info.hz / 60)} min rolling` : '—'],
    ['Band time', state.latestSeq !== null && info ? mmss(state.latestSeq / info.hz) : '—'],
    ['Received', b ? `${num(b.stats.packets)} packets · ${one(b.stats.bytes / 1024)} KB` : '—'],
    ['Behind live', lag !== null ? `${one(Math.max(0, lag))} s` : '—'],
    ['Missing in session', s ? `${num(s.missingCount())} samples` : '—'],
    ['Reconnects', b ? b.stats.reconnects : '—'],
  ];
  return (tech ? techRows : rows).map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join('');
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
// where: 'settings' (the full card) or 'profile' (signed in: one line that leads to Settings). The cloud
// 'change' handler re-renders #account from its data-variant, so each tab keeps its own version.
function accountCardHTML(where = 'settings') {
  const a = cloud.acct;
  const id = `id="account" data-variant="${where}"`;
  if (!a.me && a.available !== true) return `<div ${id} hidden></div>`;
  if (!a.me) {
    return `<div class="card account" ${id}><div class="card-head"><h3>Account</h3><span>Optional</span></div>
      <p class="acct-lead"><b>Back up your sessions.</b> Sign in to save your sessions, profile and badges, and get them back on any phone.</p>
      <button class="pill dark gsi" data-act="signin"><span class="g-logo">${GOOGLE_G}</span><span>Sign in with Google</span></button>
      <p class="acct-note">Signing in also shares your recordings, without your name or email, to improve jump detection. You can turn sharing off here any time.</p></div>`;
  }
  if (where === 'profile') {
    return `<div class="card acct-row" ${id}><span class="g-logo" aria-hidden="true">${GOOGLE_G}</span>
      <div class="acct-row-main"><b>${esc(a.me.email || a.me.name || 'Signed in')}</b><small>${esc(backupStatus())}</small></div>
      <button class="pill soft small" data-act="manage-account" aria-label="Manage account in Settings">Manage</button></div>`;
  }
  return `<div class="card account" ${id}><div class="card-head"><h3>Account</h3><span>${esc(a.me.email || a.me.name || 'Signed in')}</span></div>
    <div class="kv"><span>Backup</span><b>${esc(backupStatus())}</b></div>
    <label class="toggle"><input type="checkbox" role="switch" data-act="share-rec" ${a.me.share ? 'checked' : ''}><span>Share my recordings to improve jump detection</span></label>
    <p class="acct-note">Your raw sensor data, without your name or email, helps make the jump counts more accurate.</p>
    <div class="acct-actions"><button class="pill outline small" data-act="signout">Sign out</button>${a.me.owner ? '<a class="pill soft small" href="/api/research/export" download>Download shared recordings</a>' : ''}</div>
    <button class="sheet-link acct-delete" data-act="cloud-delete">Delete my account copy</button></div>`;
}

// The "band" tab is Settings: band, appearance, data, wearing tips.
function bandView() {
  const connected = state.band && state.bandState !== 'idle' && state.bandState !== 'disconnected';
  return `<div class="page-head"><h1>Settings</h1><p class="muted">${bluetoothSupported() ? 'Your account, band, look and data.' : 'This browser has no Bluetooth. Use Chrome on Android.'}</p></div>
  ${accountCardHTML('settings')}
  <div class="card"><div class="card-head"><h3>Band</h3><span>${connected ? 'Live data from the band' : 'Connect over Bluetooth'}</span></div>
    <div class="btn-grid" id="bandbtns">${bandButtonsHTML()}</div><div id="bandstats">${bandStatsHTML()}</div>
    <details class="tech"><summary>Technical details</summary><div id="bandtech">${bandStatsHTML(true)}</div></details></div>
  <div class="card"><div class="card-head"><h3>Appearance</h3><span>Auto follows your phone’s light / dark setting</span></div>${appearanceHTML()}</div>
  <div class="card"><h3>Data</h3>
    <label class="toggle"><input type="checkbox" role="switch" data-act="sendall" ${state.sendAll ? 'checked' : ''}><span>Send every sample, even when still (more data, slower catch-up)</span></label>
  </div>
  <div class="card guide"><h3>Wearing tips</h3><ul>
    <li>Outside of the ankle, the same way round every time, strapped snug so it can’t bounce.</li>
    <li>If Chrome sleeps or you walk away, the band keeps counting and catches up when you’re back.</li>
  </ul></div>`;
}

// Hidden style guide: open the app with #components.
const onStyleGuide = () => location.hash === '#components';
function componentsView() {
  const seq = [[ACT.REST, 40], [ACT.MOVE, 60], [ACT.JUMP, 150], [ACT.REST, 60], [ACT.JUMP, 120], [ACT.MOVE, 40], [ACT.JUMP, 90], [ACT.REST, 30]];
  const bins = Uint8Array.from(seq.flatMap(([a, n]) => Array(n).fill(a)));
  const ring = ringSVG({ bins, binS: 1, durationS: bins.length, goalS: ringGoal(bins.length), badges: { [ACT.JUMP]: skillArt('bounce', 'badge-art'), [ACT.MOVE]: skillArt('walk', 'badge-art'), [ACT.REST]: skillArt('rest', 'badge-art') } });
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
    ${cap('Tags')}<div class="cg-wrap">${['tracked', 'beta', 'soon', 'hard'].map(skillTag).join('')}<span class="tag soft">demo</span><span class="tag" style="background:${COLORS.rest}">recording</span></div>`)}
  ${sec('Cards', `<div class="card"><div class="card-head"><h3>Soft card</h3><span>Caption under the title</span></div><p class="muted">Charts and lists sit on soft surface cards.</p></div>
    ${cap('Coach · accent card, one height for every message, a pose per situation')}${coachHTML({ pose: 'strap', tag: 'Wearing tip', text: 'Strap the band on the <b>outside of your ankle</b>.', sub: 'Snug, so it can’t bounce. Then switch it on.', cta: 'Connect band', icon: 'bluetooth' })}
    ${cap('Coach · live set: numbers change in place, the bar fills toward the next target')}${coachHTML({ pose: 'mixed', tag: 'Set 3 · 4 DU', text: '<b>124</b> in a row at <b>152</b>/min', sub: '<b>18</b> to beat your best, <b>142</b> in a row.', meter: [124, 142], live: true })}
    ${cap('Coach · resting')}${coachHTML({ pose: 'rest', tag: 'Resting 0:42', text: 'Last set: <b>86</b> jumps in <b>0:41</b>.', sub: 'That’s <span class="neg">-8%</span> vs your average speed.' })}
    <div class="card"><div class="card-head"><h3>List card</h3><span>Key-value rows</span></div>${[['Status', 'connected'], ['Sample rate', '200 Hz · ±16 g · ±2000 dps'], ['Band memory', '54.6 min rolling']].map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join('')}</div>`)}
  ${sec('Rows', `${cap('Metric rows')}<div class="rows">${row(ICON.timer, COLORS.jump, 'Jump time', 0.62, '9:18', 'of 15:00')}${row(ICON.gauge, COLORS.accent, 'Speed', 0.74, 148, '/min', 'best 171')}${row(ICON.up, COLORS.move, 'Jump height', 0.3, '4.6', 'cm', 'max 14.2 cm')}</div>
    ${cap('Set rows')}<div class="card"><div class="sets">${[['double', 'Set 4 · Double unders', '12:40 · 0:25 · 118/min · 14.2 cm', 48], ['bounce', 'Set 3 · Basic bounce', '8:02 · 1:15 · 152/min · 4.1 cm', 186]].map(([k, b, sm, v]) => `<div class="set">${skillArt(k, 'set-art')}<div class="set-main"><b>${b}</b><small>${sm}</small></div><div class="set-val">${v}<small>jumps</small></div></div>`).join('')}</div></div>
    ${cap('History · a day · a session in that day')}${(() => {
      const at = (h, min) => new Date(2026, 11, 19, h, min).getTime();
      const sum = (jumps, durationS, jumpTimeS, doubleUnders) => ({ jumps, durationS, jumpTimeS, avgJpm: jumps ? (jumps / jumpTimeS) * 60 : 0, bestJpm10s: 164, doubleUnders, longestStreak: 212, sets: 6, maxHeightCm: 14.2 });
      const day = [{ id: 'a', startedAt: at(17, 5), summary: sum(1482, 1560, 630, 52) }, { id: 'b', startedAt: at(8, 40), summary: sum(326, 420, 140, 0) }];
      return `<div class="hist-list">${dayCardHTML({ key: dayKey(at(12, 0)), sessions: day }, false)}${sessionRowHTML({ ...day[0], demo: true }, false)}</div>
      ${cap('Today · the day’s total')}${dayTotalCardHTML(dayKey(at(12, 0)), day, 'Today so far', false)}`;
    })()}`)}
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
  const navTab = state.tab === 'session' || state.tab === 'day' ? state.dayFrom : state.tab;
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
  else if (state.tab === 'session' && state.view) {
    // Back to the day it was opened from (its label), else to History.
    const [to, label] = state.viewFrom === 'day' && state.day ? ['day', dayLabel(state.day)] : ['history', 'History'];
    v.innerHTML = `<button class="back" data-act="back:${to}">${ICON.back}<span>${label}</span></button>${dashboard(state.view.session, state.view.analysis, true)}`;
  } else if (state.tab === 'history') {
    const slow = setTimeout(() => (v.innerHTML = `<div class="page-head"><h1>History</h1><p class="muted">Loading sessions…</p></div>${skeletonRows(3)}`), 150);
    const html = await historyView();
    clearTimeout(slow);
    v.innerHTML = html;
  } else if (state.tab === 'day') {
    const slow = setTimeout(() => state.tab === 'day' && (v.innerHTML = `<div class="page-head"><h1>${dayLabel(state.day)}</h1><p class="muted">Loading sessions…</p></div>${skeletonRows(3)}`), 150);
    const html = await dayView(state.day);
    clearTimeout(slow);
    if (state.tab !== 'day') return; // left while loading
    if (!html) { // nothing left on that day: back to History, as the back gesture would go
      if (histDepth() > 0 && history.state.tab === 'day') return traverse(-1); // popstate shows the tab it came from
      return showBack(state.dayFrom);
    }
    v.innerHTML = html;
  } else if (state.tab === 'profile') {
    // Already on the profile: refresh the header, numbers and badges only, so the form keeps focus and what is typed.
    // A part is replaced only when it changed, so the photo and medal art don't reload on every refresh.
    const head = $('#profileHead'), live = $('#profileLive');
    if (live && head && !entering && !force) {
      const parts = await profileLiveHTML();
      if (state.tab === 'profile' && live.isConnected) {
        if (head.dataset.html !== parts.head) head.innerHTML = head.dataset.html = parts.head;
        if (live.dataset.html !== parts.body) live.innerHTML = live.dataset.html = parts.body;
        refreshAboutCard();
      }
      return;
    }
    const slow = setTimeout(() => state.tab === 'profile' && (v.innerHTML = `<div class="page-head"><h1>Profile</h1><p class="muted">Loading…</p></div>${skeletonRows(2)}`), 150);
    const parts = await profileLiveHTML();
    clearTimeout(slow);
    if (state.tab !== 'profile') return; // left while loading
    v.innerHTML = `<div id="profileHead">${parts.head}</div>${accountCardHTML('profile')}<div id="profileLive">${parts.body}</div>${aboutCardHTML()}`;
    $('#profileHead').dataset.html = parts.head;
    $('#profileLive').dataset.html = parts.body;
  } else if (state.tab === 'skills') {
    const html = skillsView();
    if (entering || force || v.dataset.skills !== html) v.innerHTML = html; // same page: the animations keep playing
    v.dataset.skills = html;
  }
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

// ---------- back gesture ----------
// Android's back gesture steps back through the pages opened inside History (or a day opened from Today): a
// session, then its day, then the tab it came from, then out of the app. Opening a day or a session pushes a history entry (depth 1 and 2 above the
// app's first entry). Switching tabs steps back to that first entry and replaces it, so Back from any tab
// leaves the app. An open dialog takes the gesture first: Chrome's close watcher closes it, with no history step.
history.scrollRestoration = 'manual'; // the scroll is put back below, once the page has its content
const histDepth = () => (history.state?.jump ? history.state.depth || 0 : 0);
const pushPage = (page) => history.pushState({ jump: 1, ...page, depth: histDepth() + 1 }, '');
const rootEntry = (url) => history.replaceState({ jump: 1, tab: state.tab, depth: 0 }, '', url);
let unwinding = false; // a tab switch is stepping back to the first entry: replace it there, show nothing new
let traversing = 0; // a history step of ours is on its way to popstate: one at a time, so taps can't overshoot
function traverse(n) {
  if (traversing) return;
  const me = (traversing = setTimeout(() => traversing === me && (traversing = 0), 1000)); // in case no popstate comes
  history.go(n);
}

// A tab of its own (the bottom nav, the top buttons, a coach's link).
function goTab(tab) {
  state.tab = tab;
  const d = histDepth();
  if (d > 0) {
    unwinding = true;
    traverse(-d);
  } else rootEntry(onStyleGuide() ? location.pathname + location.search : undefined);
  window.scrollTo(0, 0);
  return render();
}

// The page this one was opened from, scrolled where it was (with the day's short sessions still unfolded).
async function showBack(to) {
  state.tab = to === 'day' && state.day ? 'day' : to === 'today' ? 'today' : 'history';
  await render();
  if (state.tab === to) window.scrollTo(0, state.backScroll?.[to] || 0);
}
// The in-app back button: the same step as the back gesture (popstate does the rest), else straight there.
const back = (to) => (histDepth() > 0 ? traverse(-1) : showBack(to));

window.addEventListener('popstate', (e) => {
  traversing = 0;
  if (unwinding) {
    if (histDepth() > 0) return traverse(-histDepth()); // landed short: a back step was already on its way
    unwinding = false;
    return rootEntry();
  }
  for (const d of document.querySelectorAll('dialog[open]')) d.close(); // nothing stays over a page it doesn't belong to
  if (document.body.classList.contains('is-welcome')) return;
  const st = e.state?.jump ? e.state : null;
  if (st?.tab === 'day' && st.day) {
    state.day = st.day;
    state.dayFrom = st.from || 'history'; // also set when going forward again
    return showBack('day');
  }
  if (st?.tab === 'session' && st.id) return openSession(st.id, false); // forward again
  if (state.tab === 'day' || state.tab === 'session') return showBack(state.dayFrom);
});
// Reopened on a day or a session (a reload, or Android bringing the page back): the app starts on Today, so
// step back to the first entry; otherwise mark this one as it.
if (histDepth() > 0) {
  unwinding = true;
  traverse(-histDepth());
} else rootEntry();

// History lists days; a day's page lists its sessions.
let opening = false;
async function openSession(id, push = true) {
  // The session still recording lives on Today: a copy here would sit frozen, with a Delete button.
  if (recording() && state.session.meta.id === id) {
    if (!bandLinked()) toast('Still recording. Connect the band to see it live.');
    return goTab('today');
  }
  if (opening) return;
  opening = true;
  try {
    const from = state.tab === 'day' ? 'day' : 'history';
    const y = window.scrollY;
    const shortOpen = !!$('#view .hist-short[open]');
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
    state.viewFrom = from;
    state.backScroll = { ...state.backScroll, [from]: y };
    if (from === 'day') state.dayShortOpen = shortOpen;
    state.tab = 'session';
    if (push) pushPage({ tab: 'session', id, day: state.day });
    window.scrollTo(0, 0);
    return render();
  } finally {
    opening = false;
  }
}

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
    // Back to the day it was opened from, scrolled where it was (render() goes on to History if it's empty now).
    return back(state.viewFrom === 'day' && state.day ? 'day' : 'history');
  },
  'day-retry': () => { state.dayFetch = null; render(); },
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
  // Profile's account line: open Settings with the Account card in view.
  'manage-account': async () => {
    await goTab('band');
    $('#account')?.scrollIntoView({ block: 'nearest' });
  },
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
  if (el.dataset.tab) return goTab(el.dataset.tab);
  const act = el.dataset.act;
  if (act === 'sendall' || act === 'glow' || act === 'share-rec') return;
  if (act.startsWith('tab:')) return goTab(act.slice(4));
  if (act.startsWith('skill:')) return openSkill(act.slice(6));
  if (act.startsWith('share-day:')) return openDayShare(act.slice(10));
  // History lists days; a day's page lists its sessions (see openSession). Back returns to the page it came
  // from, scrolled where it was (and with the day's short sessions still unfolded).
  if (act.startsWith('day:')) {
    if (state.tab !== 'history' && state.tab !== 'today') return; // a second tap while the day opens
    state.day = act.slice(4);
    state.dayFrom = state.tab;
    state.dayFetch = null;
    state.backScroll = { [state.tab]: window.scrollY };
    state.dayShortOpen = false;
    state.tab = 'day';
    pushPage({ tab: 'day', day: state.day, from: state.dayFrom });
    window.scrollTo(0, 0);
    return render();
  }
  if (act.startsWith('back:')) return back(act.slice(5));
  if (act.startsWith('open:')) return openSession(act.slice(5));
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
    const tech = $('#bandtech');
    if (tech && tech.closest('details')?.open) tech.innerHTML = bandStatsHTML(true);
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
  const el = $('#account'); // on Settings (full card) and Profile (one line while signed in)
  if (el && !onStyleGuide()) el.outerHTML = accountCardHTML(el.dataset.variant);
  if (document.body.classList.contains('is-welcome')) render(); // the welcome's step depends on the account
  else if (state.tab === 'profile' && $('#profileHead')) render(); // the account's name and photo, until they set their own
  else if (state.tab === 'history') {
    const note = $('#histNote'); // says whether sessions are backed up
    if (note && note.dataset.signed !== String(!!cloud.acct.me)) render();
  }
});
// New data from the account (sessions, profile, badges): reload what the screens show.
cloud.events.addEventListener('data', async () => {
  Object.assign(profile, loadProfile());
  try {
    badges.unlocked = JSON.parse(localStorage.getItem('badges') || '{}') || {};
    noteAllBests(await store.listSessions());
    await loadPastSessions();
  } catch {}
  if (state.tab === 'history') render(true);
  else if (state.tab === 'today') render(); // the day's total
  else if (state.tab === 'profile') render(!document.activeElement?.matches?.('input'));
});

// ---------- boot ----------
initInstall(() => render());
(async function boot() {
  const returning = !!cloud.acct.me; // signed in before this launch (not just now, from the welcome)
  const signin = new URLSearchParams(location.search).get('signin'); // back from Google
  const onboarding = !welcomeDone(); // signed in from the welcome's first step, not from Settings
  if (signin) {
    if (onboarding) {
      if (signin === 'ok') finishAccountStep(); // on to step 2: the band
    } else state.tab = 'band';
    rootEntry(location.pathname + location.hash);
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
    noteAllBests(list);
    await loadPastSessions();
    if (state.tab === 'today') render(); // the day's total
    // Release notes, once per update, for people who used Jump before (not on the landing page).
    const known = list.some((m) => !m.demo) || returning || welcomeDone() || !!localStorage.getItem('profile') || !!localStorage.getItem('badges');
    const unseen = news.unseenReleases(known);
    if (unseen.length && !document.body.classList.contains('is-welcome')) openWhatsNew(unseen);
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
