// Jump service worker. Pages, scripts and styles: network-first with cache fallback, so the app opens offline
// at the gym and fresh code is used whenever the network answers. Pictures and fonts under assets/ ship
// with the app: they are saved at install and answered from the phone, never downloaded again until a new
// release (a new CACHE name) installs them fresh. So bump CACHE whenever an asset changes.

const CACHE = 'jump-shell-v38';
const SHELL = [
  './',
  'index.html',
  'css/style.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/analysis.js',
  'js/session.js',
  'js/store.js',
  'js/cloud.js',
  'js/ble.js',
  'js/charts.js',
  'js/icons.js',
  'js/sharecard.js',
  'js/welcome.js',
  'js/whatsnew.js',
  'css/welcome.css',
  'assets/site/welcome-hero.webp',
  'assets/site/share-card.webp',
  'assets/fonts/manrope-latin.woff2',
  'assets/icons/icon.svg',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/maskable-512.png',
  'assets/icons/apple-touch-icon.png',
  'assets/skills/bounce.webp',
  'assets/skills/double.webp',
  'assets/skills/alternate.webp',
  'assets/skills/highknees.webp',
  'assets/skills/boxer.webp',
  'assets/skills/shuffle.webp',
  'assets/skills/skier.webp',
  'assets/skills/jacks.webp',
  'assets/skills/crisscross.webp',
  'assets/skills/walk.webp',
  'assets/skills/rest.webp',
  'assets/skills/hero.webp',
  'assets/skills/mixed.webp',
  'assets/skills/mummy.webp',
  // how each skill is done, played on the Skills tab
  'assets/moves/bounce.webp',
  'assets/moves/double.webp',
  'assets/moves/mixed.webp',
  'assets/moves/mummy.webp',
  'assets/coach/strap.webp',
  'assets/coach/phone.webp',
  'assets/coach/ready.webp',
  'assets/coach/jump.webp',
  'assets/coach/rest.webp',
  'assets/coach/win.webp',
  // medal art: optional (the app falls back to icons); a missing file is skipped at install
  'assets/badges/century.webp',
  'assets/badges/unbroken50.webp',
  'assets/badges/double.webp',
];
const NETWORK_TIMEOUT_MS = 4000; // a slow gym network falls back to the cache instead of hanging

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Account and backup requests always go to the server: never cached, never answered offline.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
  // The docs and the what-how-why page are plain web pages: straight to the network, never answered with the app.
  if (/^\/(docs|whw)(\/|$)/.test(url.pathname)) return;
  event.respondWith(url.pathname.startsWith('/assets/') ? cacheFirst(req) : networkFirst(req));
});

// Pictures and fonts: from the phone when saved; otherwise fetched once and saved.
async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const network = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
    return res;
  });
  network.catch(() => {}); // handled below; avoid an unhandled rejection when the cache answers first
  try {
    return await Promise.race([
      network,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT_MS)),
    ]);
  } catch {
    const hit = (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && (await cache.match('index.html')));
    if (hit) return hit;
    try {
      return await network; // nothing cached: keep waiting for the network
    } catch {
      return Response.error();
    }
  }
}
