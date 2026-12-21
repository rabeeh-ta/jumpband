// UI icons (stroke style) and placeholder skill figures. Real sprite art goes in assets/skills/<key>.webp
// and replaces these once its key is in HAS_SPRITE below.

import { COLORS } from './charts.js';

const svg = (body, vb = 24) =>
  `<svg viewBox="0 0 ${vb} ${vb}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  bluetooth: svg('<path d="M7 7l10 10-5 4V3l5 4L7 17"/>'),
  flag: svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  download: svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  share: svg('<circle cx="18" cy="5.5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="18.5" r="2.6"/><path d="M8.3 10.8l7.4-4.1M8.3 13.2l7.4 4.1"/>'),
  send: svg('<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  play: svg('<path d="M8.5 6.6v10.8a1 1 0 0 0 1.52.85l8.8-5.4a1 1 0 0 0 0-1.7l-8.8-5.4A1 1 0 0 0 8.5 6.6z" fill="currentColor" stroke="none"/>'),
  stop: svg('<rect x="7" y="7" width="10" height="10" rx="2.5" fill="currentColor" stroke="none"/>'),
  home: svg('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
  calendar: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>'),
  sparkle: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>'),
  band: svg('<rect x="7" y="6" width="10" height="12" rx="3"/><path d="M9 6V3h6v3M9 18v3h6v-3M10 12h4"/>'),
  chevron: svg('<path d="M9 6l6 6-6 6"/>'),
  back: svg('<path d="M15 6l-6 6 6 6"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
  book: svg('<path d="M12 6.5C10.3 5.2 7.8 4.8 4.5 5v13c3.3-.2 5.8.2 7.5 1.5 1.7-1.3 4.2-1.7 7.5-1.5V5c-3.3-.2-5.8.2-7.5 1.5zM12 6.5v13"/>'),
  bolt: svg('<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>'),
  timer: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>'),
  up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  fire: svg('<path d="M12 21c4 0 7-2.7 7-6.5 0-4-3-6-4-9.5-2 2-2 4-3 5-1-1-1.5-2-1.5-3.5C7 9 5 11.5 5 14.5 5 18.3 8 21 12 21z"/>'),
  rope: svg('<path d="M5.7 14V9a3.15 3.15 0 0 1 6.3 0v6a3.15 3.15 0 0 0 6.3 0v-5"/><rect x="3.6" y="14" width="4.2" height="7.5" rx="2.1"/><rect x="16.2" y="2.5" width="4.2" height="7.5" rx="2.1"/>'),
  wave: svg('<path d="M3 12c2-5 4-5 6 0s4 5 6 0 4-5 6 0"/>'),
  // Session numbers: each icon says what its number measures.
  gauge: svg('<path d="M4.6 17.5a8.5 8.5 0 1 1 14.8 0"/><path d="M12 13.5l4.2-4.2"/><circle cx="12" cy="13.5" r="1.3" fill="currentColor" stroke="none"/>'), // speed: a speedometer
  streak: svg('<path d="M3 15.5Q6 5.5 9 15.5Q12 5.5 15 15.5Q18 5.5 21 15.5"/><path d="M2.5 19.5h19"/>'), // longest streak: jumps one after another
  double: svg('<path d="M4.6 9.2a3.1 3.1 0 0 1 6.2 0c0 2.7-6.2 4.9-6.2 7.8h6.2"/><path d="M14.2 11.2l5.4 5.4M19.6 11.2l-5.4 5.4"/>'), // double unders: 2×, as on the welcome screen
  impact: svg('<path d="M12 2.5L14 7.2l4.7-1.9-1.9 4.7 4.7 2-4.7 2 1.9 4.7-4.7-1.9-2 4.7-2-4.7-4.7 1.9 1.9-4.7-4.7-2 4.7-2-1.9-4.7 4.7 1.9z"/>'), // landing force: an impact burst (an arrow onto a line looked like Download)
  gear: svg('<path d="M9.87 5.12L10.15 2.89H13.85L14.13 5.12L15.36 5.63L17.14 4.25L19.75 6.86L18.37 8.64L18.88 9.87L21.11 10.15V13.85L18.88 14.13L18.37 15.36L19.75 17.14L17.14 19.75L15.36 18.37L14.13 18.88L13.85 21.11H10.15L9.87 18.88L8.64 18.37L6.86 19.75L4.25 17.14L5.63 15.36L5.12 14.13L2.89 13.85V10.15L5.12 9.87L5.63 8.64L4.25 6.86L6.86 4.25L8.64 5.63Z"/><circle cx="12" cy="12" r="3"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M21.5 12h-2M4.5 12h-2M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4M18.7 18.7l-1.4-1.4M6.7 6.7L5.3 5.3"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  person: svg('<circle cx="12" cy="8" r="3.8"/><path d="M4.8 20.2c1.1-3.7 3.9-5.8 7.2-5.8s6.1 2.1 7.2 5.8"/>'),
};

// Placeholder skill figures: a pictogram jumper (filled head, round limbs) on a pastel disc.
// Airborne poses show the rope passing under the feet; grounded poses show it over the head.
const ARMS_OUT = 'M32 26.5L22 35.5M32 26.5L42 35.5';
const UNDER = 'M22 35.5C15 66 49 66 42 35.5';
const OVER = 'M22 35.5C11 -3 53 -3 42 35.5';
const FIG = {
  bounce: { legs: 'M32 39.5L29.5 50.5M32 39.5L34.5 50.5', rope: UNDER, air: true },
  double: { legs: 'M32 39.5L27 45l3 5.5M32 39.5L37 45l-3 5.5', rope: UNDER, rope2: 'M22 35.5C10 74 54 74 42 35.5', air: true },
  mixed: { legs: 'M32 39.5L29.5 50.5M32 39.5L34.5 50.5', rope: UNDER, rope2: 'M22 35.5C10 74 54 74 42 35.5', dash: true, air: true },
  alternate: { legs: 'M32 39.5L30 51.5M32 39.5L37.5 45.5l4.5 3', rope: OVER },
  highknees: { legs: 'M32 39.5L30 51.5M32 39.5H41.5v9', rope: OVER },
  walk: { arms: 'M32 26.5L26.5 36M32 26.5L38.5 34', legs: 'M32 39.5L26.5 51M32 39.5L37.5 51' },
  rest: { arms: 'M32 26.5L28 37.5M32 26.5L36 37.5', legs: 'M32 39.5L30 51.5M32 39.5L34 51.5', zz: true },
  skier: { legs: 'M32 39.5L26 49.5M32 39.5L29 50.5', rope: UNDER, air: true },
  jacks: { legs: 'M32 39.5L24.5 50M32 39.5L39.5 50', rope: UNDER, air: true },
  crisscross: { arms: 'M32 26.5L41 35.5M32 26.5L23 35.5', legs: 'M32 39.5L29.5 50.5M32 39.5L34.5 50.5', rope: 'M41 35.5C52 66 12 66 23 35.5', air: true, cross: true },
  shuffle: { legs: 'M32 39.5L28.5 51M32 39.5L38.5 47.5l2.5 3', rope: OVER },
  boxer: { legs: 'M32 39.5L30 51M32 39.5L37 48.5', rope: UNDER, air: true },
  // coming soon (placeholders until their sprites land); bell has no front-view pose of its own: it uses bounce
  doublebounce: { legs: 'M32 39.5L29 45l1 6M32 39.5L35 45l-1 6', rope: OVER },
  scissors: { legs: 'M32 39.5L28.5 51M32 39.5L37 45.5l1.5 5.5', rope: UNDER, air: true },
  heeltoe: { legs: 'M32 39.5L30 51.5M32 39.5L40 49.5l3-2.5', rope: OVER },
  singleleg: { legs: 'M32 39.5L30.5 51.5M32 39.5L35.5 47.5l3.5-4', rope: UNDER, air: true },
  mummy: { legs: 'M32 39.5L30 51.5M32 39.5L42.5 46', rope: OVER },
  twist: { legs: 'M32 39.5L28.5 50l4 1M32 39.5L35 49.5l4 1', rope: UNDER, air: true },
  crossfeet: { legs: 'M30.5 40L34.5 50.5M33.5 40L29.5 50.5', rope: UNDER, air: true },
  sideswing: { arms: 'M32 26.5L26 35M32 26.5L27.5 36.5', legs: 'M32 39.5L29.5 51.5M32 39.5L34.5 51.5', rope: 'M26.5 35.5C8 27 7 55 27 36.5' },
  triple: { legs: 'M32 39.5L26.5 44l3.5 5M32 39.5L37.5 44l-3.5 5', rope: UNDER, rope2: 'M22 35.5C10 74 54 74 42 35.5', air: true },
};

export const SKILL_COLOR = {
  bounce: COLORS.jump, double: COLORS.rest, mixed: COLORS.rest, alternate: COLORS.move, highknees: COLORS.progress,
  walk: COLORS.move, rest: COLORS.rest, skier: COLORS.jump, jacks: COLORS.progress, crisscross: COLORS.move, shuffle: COLORS.jump,
  boxer: COLORS.rest, hero: COLORS.accent,
  bell: COLORS.move, crossfeet: COLORS.rest, scissors: COLORS.progress, twist: COLORS.move, doublebounce: COLORS.jump,
  mummy: COLORS.move, heeltoe: COLORS.progress, singleleg: COLORS.jump, triple: COLORS.rest, sideswing: COLORS.rest,
};

// Skills that share a sprite (none at the moment: mixed.webp ships as its own file).
const SPRITE = {};
// Sprites that exist in assets/skills/ (add a key here when its .webp lands). The rest draw their
// placeholder figure straight away instead of requesting a file that 404s on every launch.
const HAS_SPRITE = new Set([
  'alternate', 'bounce', 'boxer', 'crisscross', 'double', 'hero', 'highknees', 'jacks', 'mixed', 'mummy',
  'rest', 'shuffle', 'skier', 'walk',
]);

// Colours come from CSS variables, so the figure follows the theme. Containers can restyle it with
// --fig-disc (the disc behind the figure) and --fig-ink (line colour).
export function figureSVG(key) {
  const p = FIG[key] || FIG.bounce;
  const c = SKILL_COLOR[key] || COLORS.jump;
  const lift = p.air ? -3 : 0;
  const ink = 'var(--fig-ink, var(--on-c))';
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" style="fill:var(--fig-disc, ${c})"/>
  <g transform="translate(0 ${lift})" fill="none" style="stroke:${ink}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">
    ${p.rope2 ? `<path d="${p.rope2}" stroke-width="1.8" opacity=".38"${p.dash ? ' stroke-dasharray="2 4.5"' : ''}/>` : ''}
    ${p.rope ? `<path d="${p.rope}" stroke-width="2" opacity=".62"/>` : ''}
    <circle cx="32" cy="17.5" r="5.6" style="fill:${ink};stroke:none"/>
    <path d="M32 26v13.5"/>
    <path d="${p.arms || ARMS_OUT}"/>
    <path d="${p.legs}"/>
  </g>
  ${p.zz ? `<path d="M43 13h5l-5 6h5M50.5 8.5h3l-3 3.6h3" fill="none" style="stroke:${ink}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>` : ''}
  </svg>`;
}

// <img> of the generated sprite if it exists, else the placeholder figure.
// A sprite that failed once renders the figure directly, so the live 1 s re-render doesn't flicker.
// --art-bg is the skill's pastel, used as the backdrop behind sprite crops.
// With `move`, a skill that has an animation (assets/moves/<key>.webp) plays how it's done instead; with
// reduced motion on, or if the animation fails, the still sprite shows.
const missing = new Set();
const MOVES = new Set(['bounce', 'double', 'mixed', 'mummy']);
export function skillArt(key, cls = 'art', move = false) {
  const file = SPRITE[key] || key;
  const open = `<span class="${cls}" data-skill="${key}" style="--art-bg:${SKILL_COLOR[key] || COLORS.jump}">`;
  const still = `<img src="assets/skills/${file}.webp" alt="" decoding="async" onerror="window.__figMiss(this, '${key}', '${file}')">`;
  if (move && MOVES.has(key) && !missing.has(`move:${key}`)) {
    return `${open}<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/skills/${file}.webp"><img src="assets/moves/${key}.webp" alt="" decoding="async" onerror="window.__moveMiss(this, '${key}', '${file}')"></picture></span>`;
  }
  if (missing.has(file) || !HAS_SPRITE.has(file)) return `${open}${figureSVG(key)}</span>`;
  return `${open}${still}</span>`;
}
if (typeof window !== 'undefined') {
  window.__fig = figureSVG;
  window.__figMiss = (img, key, file = key) => {
    missing.add(file);
    img.replaceWith(document.createRange().createContextualFragment(figureSVG(key)));
  };
  window.__moveMiss = (img, key, file = key) => {
    missing.add(`move:${key}`);
    const pic = img.closest('picture') || img;
    pic.replaceWith(document.createRange().createContextualFragment(`<img src="assets/skills/${file}.webp" alt="" decoding="async" onerror="window.__figMiss(this, '${key}', '${file}')">`));
  };
}
