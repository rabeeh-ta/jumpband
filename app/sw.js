// Jump service worker: network-first with cache fallback, so the app opens offline at the gym.
// Fresh files are used whenever the network answers; the cached shell is the fallback.

const CACHE = 'jump-shell-v35';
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
  'css/welcome.css',
  'assets/site/welcome-hero.png',
  'assets/site/share-card.jpg',
  'assets/fonts/manrope-latin.woff2',
  'assets/icons/icon.svg',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/maskable-512.png',
  'assets/icons/apple-touch-icon.png',
  'assets/skills/bounce.png',
  'assets/skills/double.png',
  'assets/skills/alternate.png',
  'assets/skills/highknees.png',
  'assets/skills/boxer.png',
  'assets/skills/shuffle.png',
  'assets/skills/skier.png',
  'assets/skills/jacks.png',
  'assets/skills/crisscross.png',
  'assets/skills/walk.png',
  'assets/skills/rest.png',
  'assets/skills/hero.png',
  'assets/skills/mixed.png',
  'assets/coach/strap.png',
  'assets/coach/phone.png',
  'assets/coach/ready.png',
  'assets/coach/jump.png',
  'assets/coach/rest.png',
  'assets/coach/win.png',
  // medal art: optional (the app falls back to icons); a missing file is skipped at install
  'assets/badges/century.png',
  'assets/badges/unbroken50.png',
  'assets/badges/double.png',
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
  event.respondWith(networkFirst(req));
});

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
