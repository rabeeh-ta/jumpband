// "What's new": release notes shown once to people who already use Jump, the first time they open a new
// version. Every deploy that changes something people can see adds a release at the TOP of RELEASES, with
// a unique id, and the newest art it has (illustrations, animations) to lead the card.
// New installs see nothing: they start at the newest release.
// An art item that plays an animation (`src`) gives its `still` too: that shows instead with reduced motion on.

export const RELEASES = [
  {
    id: '2026-12-22-whole-day',
    date: '22 Dec 2026',
    title: 'Your whole day, together',
    art: [
      { src: '/assets/moves/mixed.webp', still: '/assets/skills/mixed.webp', label: 'Singles + doubles' },
      { src: '/assets/moves/bounce.webp', still: '/assets/skills/bounce.webp', label: 'Basic bounce' },
    ],
    items: [
      { icon: 'calendar', title: 'A day like a session', text: 'Every day in History now has its own ring, numbers, speed and sets, with all its sessions added up.' },
      { icon: 'share', title: 'Share the whole day', text: 'Paused, or lost the band halfway? Share all of the day’s sessions as one set of images.' },
      { icon: 'play', title: 'Today so far', text: 'The Today screen adds up the sessions you’ve already done.' },
    ],
  },
  {
    id: '2026-12-22-skills-in-motion',
    date: '22 Dec 2026',
    title: 'Moves, days and a carousel',
    art: [
      { src: '/assets/moves/bounce.webp', still: '/assets/skills/bounce.webp', label: 'Basic bounce' },
      { src: '/assets/moves/double.webp', still: '/assets/skills/double.webp', label: 'Double unders' },
      { src: '/assets/moves/mixed.webp', still: '/assets/skills/mixed.webp', label: 'Singles + doubles' },
      { src: '/assets/moves/mummy.webp', still: '/assets/skills/mummy.webp', label: 'Mummy kicks' },
    ],
    items: [
      { icon: 'play', title: 'See how each skill is done', text: 'The Skills tab now plays basic bounce, double unders, singles + double unders and mummy kicks. Tap one to watch it big.' },
      { icon: 'calendar', title: 'History by day', text: 'Your last 14 days at a glance. Tap a day for its totals and its sessions; short empty ones fold away.' },
      { icon: 'share', title: 'Share a carousel', text: 'Up to four portrait images: your summary, speed over the session, every set, and skills with your bests.' },
    ],
    note: 'Also: the ring and jump time now follow your own session instead of a fixed goal, and pictures are smaller and saved with the app.',
    link: { href: '/whw/', label: 'What, how, why' },
  },
  {
    id: '2026-12-21-docs',
    date: '21 Dec 2026',
    title: 'Meet the moves',
    // a row of the new move animations leads the card
    art: [
      { src: '/assets/moves/bounce.webp', still: '/assets/skills/bounce.webp', label: 'Basic bounce' },
      { src: '/assets/moves/double.webp', still: '/assets/skills/double.webp', label: 'Double under' },
      { src: '/assets/moves/mixed.webp', still: '/assets/skills/mixed.webp', label: 'Single, single, double' },
    ],
    items: [
      { icon: 'book', title: 'How Jump is built', text: 'A new page with real photos and charts: the band, how we film, and how each skill is measured.' },
      { icon: 'play', title: 'Moves, animated', text: 'Basic bounce, double under and single-single-double, with their proper names. More moves are on the way.' },
    ],
    link: { href: '/docs/', label: 'Read how it’s built' },
  },
];

const KEY = 'whatsNewSeen';

// The releases this person hasn't seen yet, newest first (at most 3), or [] if there's nothing to show.
// `known`: they used Jump before this launch (sessions, a profile, badges, or an account).
export function unseenReleases(known) {
  if (!RELEASES.length) return [];
  const seen = localStorage.getItem(KEY);
  if (seen === RELEASES[0].id) return [];
  if (!seen && !known) {
    markSeen(); // a new install starts here: nothing to catch up on
    return [];
  }
  const i = seen ? RELEASES.findIndex((r) => r.id === seen) : -1;
  return RELEASES.slice(0, i < 0 ? 1 : Math.min(i, 3));
}

export function markSeen() {
  if (RELEASES.length) localStorage.setItem(KEY, RELEASES[0].id);
}

// The sheet's own icons. It must not depend on icons.js: the first open after an update can run this
// new file next to an older cached icons.js (the old service worker answers from its cache on a slow network).
const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  book: svg('<path d="M12 6.5C10.3 5.2 7.8 4.8 4.5 5v13c3.3-.2 5.8.2 7.5 1.5 1.7-1.3 4.2-1.7 7.5-1.5V5c-3.3-.2-5.8.2-7.5 1.5zM12 6.5v13"/>'),
  play: svg('<path d="M8.5 6.6v10.8a1 1 0 0 0 1.52.85l8.8-5.4a1 1 0 0 0 0-1.7l-8.8-5.4A1 1 0 0 0 8.5 6.6z" fill="currentColor" stroke="none"/>'),
  calendar: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>'),
  share: svg('<circle cx="18" cy="5.5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="18.5" r="2.6"/><path d="M8.3 10.8l7.4-4.1M8.3 13.2l7.4 4.1"/>'),
  zap: svg('<path d="M13 3 5.5 13.2h5.8L10.5 21 18 10.8h-5.8z"/>'),
  sparkle: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// The picture to show: the still sprite with reduced motion on, else the animation.
const artSrc = (a) => (a.still && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? a.still : a.src);

// The sheet's inner HTML. Every item gets an icon (a sparkle if its own is unknown), so the layout holds.
export function whatsNewHTML(releases) {
  const [r, ...older] = releases;
  const art = r.art?.length
    ? `<div class="news-art">${r.art.map((a) => `<figure><img src="${esc(artSrc(a))}" alt="" loading="eager" onerror="this.closest('figure').remove()"><figcaption>${esc(a.label)}</figcaption></figure>`).join('')}</div>`
    : '';
  const items = r.items
    .map((it) => `<li><span class="news-ic">${ICONS[it.icon] || ICONS.sparkle}</span><div class="news-txt"><b>${esc(it.title)}</b><span>${esc(it.text)}</span></div></li>`)
    .join('');
  const note = r.note ? `<p class="news-older">${esc(r.note)}</p>` : '';
  const prev = older.length
    ? `<p class="news-older">Also new since you last opened Jump: ${older.map((o) => esc(o.title)).join(', ')}.</p>`
    : '';
  return `<div class="sheet-body">
    <div class="sheet-head"><p class="news-kicker">What’s new · ${esc(r.date)}</p><button class="round" data-close aria-label="Close">${ICONS.close}</button></div>
    ${art}
    <h3 id="newsTitle">${esc(r.title)}</h3>
    <ul class="news-list">${items}</ul>
    ${note}${prev}
    <div class="btn-grid">${r.link ? `<a class="pill soft" href="${esc(r.link.href)}" target="_blank" rel="noopener" data-close>${esc(r.link.label)}</a>` : ''}<button class="pill dark" data-close>Got it</button></div>
  </div>`;
}

// Loads the release's art first (at most `ms`), so the sheet opens with its pictures in place and without
// any that failed. Resolves to the art that loaded.
export function preloadArt(release, ms = 2500) {
  const art = release.art || [];
  const one = (a) =>
    new Promise((res) => {
      const im = new Image();
      im.onload = () => res(a);
      im.onerror = () => res(null);
      im.src = artSrc(a);
    });
  return Promise.race([Promise.all(art.map(one)), new Promise((res) => setTimeout(() => res(null), ms))]).then((got) =>
    got ? got.filter(Boolean) : art,
  );
}
