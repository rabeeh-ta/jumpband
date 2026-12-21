// Welcome screen (the landing page): what a first-time visitor sees. Two steps on the first screen:
// 1. account: Sign in with Google, or continue without an account (skipped where there is no server,
//    or when already signed in); 2. connect: Connect band, Install app, or look around first.
// First screen: big art, the name, one line, the step's buttons. Below it the page scrolls
// into short sections (how it works, what it tracks, badges and sharing, tested numbers, the band,
// a last call to action). app.js decides when it shows (shouldShowWelcome), renders welcomeView()
// into #view with body.is-welcome, and calls leaveWelcome() when the band connects so the page
// "turns into" the app. Styles: css/welcome.css (scoped under .welcome). Flat colours only.

const SKIP_KEY = 'welcomeSkipped'; // localStorage: the welcome has been seen (looked around, or a band connected)
const STEP_KEY = 'onboardStep'; // localStorage: 'connect' once the account step is done (signed in or skipped)
const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A11.9 11.9 0 0 1 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>';
const HERO = 'assets/site/welcome-hero.png'; // 452×760, transparent: mid-jump, rope overhead, band on the ankle
const REPO = 'https://github.com/rabeeh-ta/jumpband';
const LAZY = 'loading="lazy" decoding="async" alt="" draggable="false"';

const svg = (body) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const I = {
  bluetooth: svg('<path d="M7 7l10 10-5 4V3l5 4L7 17"/>'),
  install: svg('<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M12 7.5v7M9 11.5l3 3 3-3"/>'),
  iosShare: svg('<path d="M12 14V3.5M8.5 7L12 3.5 15.5 7"/><path d="M8.5 10H7a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 17 10h-1.5"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
  bolt: svg('<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>'),
  down: svg('<path d="M6 9l6 6 6-6"/>'),
  out: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>'),
};
// The app's jump-rope mark (same as the header logo).
const LOGO = `<svg class="w-mark" viewBox="0 0 48 48" aria-hidden="true"><path d="M11 30.5C11 9.5 24.5 7.5 24 24S37 38.5 37 17.5" stroke="var(--ink)" stroke-width="3.3" stroke-linecap="round" fill="none"/><rect x="7.30" y="30.50" width="7.4" height="15" rx="3.7" fill="var(--accent)"/><rect x="6.70" y="30.80" width="8.6" height="2" rx="1" fill="var(--c-jump)"/><rect x="33.30" y="2.50" width="7.4" height="15" rx="3.7" fill="var(--accent)"/><rect x="32.70" y="15.20" width="8.6" height="2" rx="1" fill="var(--c-jump)"/></svg>`;

// ---------- art: a Today ring mid-session, the character jumping in the middle ----------
const S = 320, C = 160, R = 118, W = 30; // same proportions as the app's ring
const f = (x) => Math.round(x * 100) / 100;
const P = (deg, r = R) => {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
};
const arc = (a0, a1) => {
  const [x0, y0] = P(a0), [x1, y1] = P(a1);
  return `M${f(x0)} ${f(y0)}A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${f(x1)} ${f(y1)}`;
};
// [start°, end°, colour]: jumping, a double-under rest, jumping again, a walk. Caps add ~7° each side.
const RUNS = [
  [8, 92, 'var(--c-jump)'],
  [114, 134, 'var(--c-rest)'],
  [156, 214, 'var(--c-jump)'],
  [236, 248, 'var(--c-move)'],
];
const NOW = 262;

function ringArt() {
  let dots = '';
  for (let k = 0; k < 60; k++) {
    const deg = k * 6;
    if (deg < NOW + 10) continue; // the dial only shows time still to come
    const [x, y] = P(deg);
    dots += `<circle cx="${f(x)}" cy="${f(y)}" r="${k % 10 ? 2.4 : 3.6}" style="fill:var(${k % 10 ? '--fill-strong' : '--dial'})"/>`;
  }
  const arcs = RUNS.map(([a0, a1, c], i) => `<path class="w-arc" d="${arc(a0, a1)}" pathLength="1" style="stroke:${c};animation-delay:${200 + i * 140}ms"/>`).join('');
  const ro = R + W / 2 + 9;
  const [nx, ny] = P(NOW, ro);
  const [tx, ty] = P(NOW - 4, ro);
  const [sx, sy] = P(0, ro);
  const trace = `<path class="w-trace" d="M${f(sx)} ${f(sy)}A${ro} ${ro} 0 1 1 ${f(tx)} ${f(ty)}" pathLength="1"/><circle class="w-now" cx="${f(nx)}" cy="${f(ny)}" r="4.5"/>`;
  return `<svg class="w-ring" viewBox="0 0 ${S} ${S}">${dots}${arcs}${trace}</svg>`;
}

function artHTML() {
  return `<div class="w-stage">
    <span class="w-disc"></span>
    ${ringArt()}
    <span class="w-hero"><img src="${HERO}" width="452" height="760" alt="" decoding="async" draggable="false"></span>
    <span class="w-orb w-orb-du"><b>2×</b></span>
    <span class="w-orb w-orb-speed">${I.bolt}</span>
  </div>`;
}

// ---------- buttons shared by the first screen and the last call to action ----------
function connectHTML({ bluetooth, connecting }) {
  if (!bluetooth) return `<p class="w-note">${I.info}<span>Bluetooth needs Chrome on Android or a computer.</span></p>`;
  return connecting
    ? `<button class="pill dark w-connect" data-act="connect" disabled aria-busy="true"><span class="w-spin" aria-hidden="true"></span><span>Connecting…</span></button>`
    : `<button class="pill dark w-connect" data-act="connect">${I.bluetooth}<span>Connect band</span></button>`;
}
// The first screen's buttons for the current step (and the same at the foot of the page).
function stepHTML(o, top) {
  if (o.step === 'account') {
    return `<button class="pill dark w-connect" data-act="signin"><span class="g-logo">${GOOGLE_G}</span><span>Sign in with Google</span></button>
      <button class="pill soft w-install" data-act="onboard-local">Continue without an account</button>
      <p class="w-fine">Signing in backs up your sessions and shares your recordings, without your name or email, to improve jump detection. Turn sharing off any time in Settings.</p>`;
  }
  const who = o.signedIn ? `<p class="w-fine">Signed in${o.email ? ` as ${o.email.replace(/[&<>"']/g, '')}` : ''}. Your sessions back up by themselves.</p>` : '';
  return `${connectHTML(o)}${installHTML(o)}${top ? '<button class="w-skip" data-act="welcome-skip">Look around first</button>' : ''}${top ? who : ''}`;
}
function installHTML({ installable, installed, ios }) {
  if (installed) return '';
  if (installable) return `<button class="pill soft w-install" data-act="install">${I.install}<span>Install app</span></button>`;
  return ios ? `<p class="w-ios">${I.iosShare}<span>Share → Add to Home Screen</span></p>` : '';
}

// ---------- sections below the first screen ----------
const sec = (id, title, line, body, cls = '') =>
  `<section class="w-sec${cls ? ` ${cls}` : ''}" id="${id}" aria-labelledby="${id}-h">
    <div class="w-head w-reveal"><h2 id="${id}-h">${title}</h2>${line ? `<p>${line}</p>` : ''}</div>
    ${body}
  </section>`;

function howHTML() {
  const steps = [
    ['Strap it on', 'Outside of the ankle, snug.', 'jump'],
    ['Switch on and skip', 'The band records about 55 minutes by itself. No phone needed.', 'rest'],
    ['Connect and press play', 'Skipped before connecting? The app can add that too.', 'move'],
  ];
  return sec('w-how', 'How it works', '', `<ol class="w-steps">${steps
    .map(([t, d, c], i) => `<li class="w-step w-reveal"><span class="w-num" style="--tone:var(--c-${c})">${i + 1}</span><div><h3>${t}</h3><p>${d}</p></div></li>`)
    .join('')}</ol>`);
}

function tracksHTML() {
  const sprite = (k) => `<img class="w-sprite" src="assets/skills/${k}.png" width="512" height="512" ${LAZY}>`;
  const stat = (v, u) => `<span class="w-val"><b>${v}</b><small>${u}</small></span>`;
  const bars = `<svg class="w-bars" viewBox="0 0 120 64" aria-hidden="true">${[30, 44, 38, 52, 14, 46, 58, 12, 40, 50]
    .map((h, i) => `<rect x="${i * 12 + 1}" y="${62 - h}" width="8" height="${h}" rx="4" style="fill:var(${h < 20 ? '--c-rest' : '--c-jump'})"/>`)
    .join('')}</svg>`;
  const tiles = [
    ['Every jump', 'Counted at your ankle.', 'jump', sprite('bounce')],
    ['Speed', 'Jumps per minute, live.', 'move', stat('152', '/min')],
    ['Double unders', 'Spotted and counted.', 'rest', sprite('double')],
    ['Jump height', 'From your airtime.', 'jump', stat('4.1', 'cm')],
    ['Sets and rhythm', 'Every set, split by rests.', 'none', bars],
    ['Calories', 'Estimated from your weight.', 'progress', stat('210', 'kcal')],
  ];
  return sec('w-tracks', 'What it tracks', '', `<div class="w-tiles">${tiles
    .map(([t, d, c, art]) => `<div class="w-tile w-reveal"><div class="w-panel" data-tone="${c}">${art}</div><h3>${t}</h3><p>${d}</p></div>`)
    .join('')}</div>`);
}

function badgesHTML() {
  const medals = [
    ['century', 'Century', '100 jumps in one session'],
    ['unbroken50', 'Unbroken 50', '50 jumps in a row'],
    ['double', 'Double trouble', 'Your first double under'],
  ];
  return sec('w-badges', 'Badges and sharing', '', `<div class="w-badges">
    <ul class="w-medals w-reveal">${medals
      .map(([k, n, d]) => `<li><img src="assets/badges/${k}.png" width="256" height="256" ${LAZY}><b>${n}</b><span>${d}</span></li>`)
      .join('')}</ul>
    <figure class="w-share w-reveal"><img src="assets/site/share-card.jpg" width="720" height="900" ${LAZY}><figcaption>Share every session</figcaption></figure>
  </div>`);
}

function numbersHTML() {
  const stats = [
    ['22', '/22', 'Basic bounce'],
    ['86', '/87', 'Bounce, one-two steps and double unders'],
    ['106', '/107', 'The same mix, a second video'],
    ['0', '', 'Jumps counted while walking'],
  ];
  return sec('w-numbers', 'Honest numbers', 'Checked jump by jump against filmed video.', `<div class="w-stats">${stats
    .map(([v, of, d]) => `<div class="w-stat w-reveal"><b>${v}${of ? `<small>${of}</small>` : ''}</b><span>${d}</span></div>`)
    .join('')}</div>
    <p class="w-found w-reveal">Every double under found</p>`);
}

function bandHTML() {
  const specs = [
    ['Board', 'M5Stack AtomS3R'],
    ['Inside', 'ESP32-S3 and a BMI270 motion sensor'],
    ['Power', 'A small USB-C power bank'],
    ['Code', 'Open source'],
  ];
  return sec('w-band', 'The band', 'A tiny motion sensor on an ankle strap.', `<div class="w-bandcard w-reveal">
    <div class="w-ankle"><img src="${HERO}" width="452" height="760" ${LAZY}></div>
    <div class="w-bandbody">
      <dl class="w-specs">${specs.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <a class="pill dark small w-build" href="${REPO}" target="_blank" rel="noopener"><span>Build your own</span>${I.out}</a>
    </div>
  </div>`);
}

function finalHTML(o) {
  return `<section class="w-sec w-final" aria-labelledby="w-final-h">
    <div class="w-cta w-reveal">
      <h2 id="w-final-h">Ready to skip?</h2>
      <div class="w-cta-actions">${stepHTML(o, false)}</div>
      ${o.bluetooth && o.step !== 'account' ? '<p class="w-cta-note">Needs Chrome on Android (or a computer) for Bluetooth</p>' : ''}
      <div class="w-cta-art" aria-hidden="true"><img src="assets/skills/hero.png" width="512" height="512" ${LAZY}></div>
    </div>
    <footer class="w-footer"><span>Jump</span><span aria-hidden="true">·</span><a href="${REPO}" target="_blank" rel="noopener">open source on GitHub</a></footer>
  </section>`;
}

/**
 * The whole landing page. All flags are booleans:
 *   bluetooth   Web Bluetooth is available (bluetoothSupported())
 *   connecting  a connect is in progress: the buttons show "Connecting…" and are disabled
 *   installable the browser offered an install prompt (canInstall())
 *   installed   running as the installed app (isInstalled()): no install buttons
 *   ios         iPhone / iPad (isIOS()): no prompt there, so a tiny "Add to Home Screen" hint instead
 * and step: 'account' (sign in, or continue without) or 'connect'; signedIn, email: shown on 'connect'.
 */
export function welcomeView({ bluetooth = true, connecting = false, installable = false, installed = false, ios = false, step = 'connect', signedIn = false, email = '' } = {}) {
  const o = { bluetooth, connecting, installable, installed, ios, step, signedIn, email };
  return `<div class="welcome">
<section class="w-top" aria-labelledby="wTitle">
  <div class="w-art" aria-hidden="true">${artHTML()}</div>
  <div class="w-body">
    <h1 class="w-title" id="wTitle">${LOGO}<span>Jump</span></h1>
    <p class="w-line">Strap the band on your ankle, switch it on, and skip.</p>
    <ul class="w-chips" aria-label="Features"><li class="w-jump">Every jump</li><li class="w-du">Double unders</li><li class="w-off">Works offline</li></ul>
    <div class="w-actions">${stepHTML(o, true)}</div>
  </div>
  <button class="w-more" type="button" aria-label="See how it works" onclick="document.getElementById('w-how').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })">${I.down}</button>
</section>
${howHTML()}
${tracksHTML()}
${badgesHTML()}
${numbersHTML()}
${bandHTML()}
${finalHTML(o)}
</div>`;
}

// ---------- install (PWA) ----------
let deferredPrompt = null;
let notify = () => {};

/** Call once at startup. onChange() runs whenever canInstall() / isInstalled() may have changed. */
export function initInstall(onChange = () => {}) {
  notify = onChange;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // no mini-infobar: the welcome screen shows its own Install button
    deferredPrompt = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify();
  });
  matchMedia('(display-mode: standalone)').addEventListener?.('change', () => notify());
}

export const canInstall = () => !!deferredPrompt;

/** Running as the installed app (home-screen icon), not in a browser tab. */
export const isInstalled = () =>
  matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;

export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Shows the browser's install dialog. Resolves to 'accepted', 'dismissed' or 'unavailable'. */
export async function promptInstall() {
  const e = deferredPrompt;
  if (!e) return 'unavailable';
  deferredPrompt = null; // a prompt can be shown only once
  let outcome = 'dismissed';
  try {
    const r = await e.prompt();
    outcome = r?.outcome || (await e.userChoice)?.outcome || outcome; // older Chrome: prompt() resolves empty
  } catch {}
  notify();
  return outcome;
}

// ---------- when to show it ----------
const skipped = () => {
  try {
    return localStorage.getItem(SKIP_KEY) === '1' || sessionStorage.getItem(SKIP_KEY) === '1'; // sessionStorage: older versions
  } catch {
    return false;
  }
};

/** True once the welcome is done (looked around, or a band connected): the app opens straight to its screens. */
export const welcomeDone = skipped;

/** The welcome's current step: 'account' until signed in or "Continue without an account", then 'connect'. */
export function onboardStep() {
  try {
    return localStorage.getItem(STEP_KEY) === 'connect' ? 'connect' : 'account';
  } catch {
    return 'account';
  }
}
export function finishAccountStep() {
  try {
    localStorage.setItem(STEP_KEY, 'connect');
  } catch {}
}

/** "Look around first", a band connected, or there is already something to look at: no welcome again. */
export function skipWelcome() {
  try {
    localStorage.setItem(SKIP_KEY, '1');
  } catch {}
}

/**
 * The welcome is the first screen only: it shows until "Look around first" is tapped or a band
 * connects (remembered in localStorage), and never comes back after that, band or no band. The app
 * can be browsed without the band. It stays up while 'connecting' (its button shows "Connecting…").
 */
export function shouldShowWelcome({ bandState = 'idle' } = {}) {
  if (bandState === 'connected' || bandState === 'reconnecting') return false;
  return !skipped();
}

/**
 * Plays the exit (~250 ms fade and zoom toward the art) on the welcome root, or on the .welcome
 * inside `el`, then resolves. Resolves at once under prefers-reduced-motion. (The caller marks the
 * welcome as seen with skipWelcome().) Briefly sets body.welcome-arrive so the header and nav
 * ease in once body.is-welcome is removed.
 */
export function leaveWelcome(el) {
  const root = el?.classList?.contains('welcome') ? el : el?.querySelector?.('.welcome');
  const arrive = () => {
    document.body.classList.add('welcome-arrive');
    setTimeout(() => document.body.classList.remove('welcome-arrive'), 900);
  };
  if (!root || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.scrollTo(0, 0);
    return Promise.resolve();
  }
  if (root.classList.contains('is-leaving')) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.scrollTo(0, 0); // the app starts at the top, wherever the page was scrolled
      arrive();
      resolve();
    };
    root.addEventListener('animationend', (e) => e.target === root && finish());
    setTimeout(finish, 400); // in case animationend never fires (hidden tab)
    root.style.transformOrigin = `50% ${Math.round(scrollY + innerHeight * 0.4)}px`; // zoom around what is on screen
    root.classList.add('is-leaving');
  });
}
