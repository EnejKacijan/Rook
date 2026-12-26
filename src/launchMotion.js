// Launch moment. index.html paints the launch surface with the first frame
// (theme, mark, greeting) and decides which launch plays; this module hands
// off into the app once it has actually rendered, and remembers what the next
// cold start should look like. No React state, no re-renders: the hand-off is
// a few Web Animations on already-mounted elements.
import { personalThemeIconColor, personalThemeModel, ROOK_ICON_LETTER } from './personalThemes.js';

export const LAUNCH_CACHE_KEY = 'rook.launch.v1';

// Plain appearance colors when no Personal Theme is saved (theme.css roots).
const STANDARD = {
  standard: {
    light: { bg: '#f6f5f2', ink: '#171715', soft: '#6f6b64' },
    dark: { bg: '#111413', ink: '#ebeeec', soft: '#a6afaa' },
  },
  premium: {
    light: { bg: '#f7f5f0', ink: '#1d1b18', soft: '#5f5a52' },
    dark: { bg: '#11110f', ink: '#f4f1e8', soft: '#b7b1a5' },
  },
};

const launchState = () => globalThis.window?.__rookLaunch || null;
// The module loading at all proves the app booted: from now on index.html's
// safety net may reveal the app's own loading or recovery screen.
if (launchState()) launchState().booted = true;

export function launchCacheEntry({ appearancePreference = 'system', stylePreference = 'standard', personalTheme = null, name = '', active = false } = {}) {
  const style = stylePreference === 'premium' ? 'premium' : 'standard';
  const tone = appearance => {
    if (!personalTheme) return { ...STANDARD[style][appearance], letter: ROOK_ICON_LETTER };
    const model = personalThemeModel({ ...personalTheme, appearance }, appearance === 'dark');
    const wash = model.tokens['--rook-atmosphere'];
    return {
      bg: model.background, ink: model.tokens['--rook-text'], soft: model.tokens['--rook-secondary'],
      letter: personalThemeIconColor(personalTheme), ...(wash && wash !== 'none' && { wash }),
    };
  };
  const appearance = personalTheme?.appearance || appearancePreference;
  return {
    v: 1,
    appearance: ['system', 'light', 'dark'].includes(appearance) ? appearance : 'system',
    style: personalTheme ? (personalThemeModel(personalTheme).canonicalStyle === 'premium' ? 'premium' : 'standard') : style,
    light: tone('light'),
    dark: tone('dark'),
    ...(personalTheme?.seasonalValidUntil && { validUntil: personalTheme.seasonalValidUntil }),
    name: typeof name === 'string' ? name.trim().slice(0, 40) : '',
    active: Boolean(active),
  };
}

// Presentation facts only (theme colors, first name, whether a workout is
// unfinished). Never workout contents. Failing to write is harmless.
export function rememberLaunch(details, storage = globalThis.localStorage) {
  try {
    const next = JSON.stringify(launchCacheEntry(details));
    if (storage.getItem(LAUNCH_CACHE_KEY) !== next) storage.setItem(LAUNCH_CACHE_KEY, next);
  } catch { /* Storage full or blocked: the next launch uses plain colors. */ }
}

// Tokens are read as written (the CSS minifier may turn 620ms into .62s).
export function cssNumber(raw, fallback) {
  const match = /^\s*(-?[\d.]+)(ms|s|px)?\s*$/.exec(raw || '');
  if (!match || !Number.isFinite(Number(match[1]))) return fallback;
  return Number(match[1]) * (match[2] === 's' ? 1000 : 1);
}
const token = (name, fallback) => cssNumber(getComputedStyle(document.documentElement).getPropertyValue(name), fallback);
const reducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// Today settles into place top to bottom: calendar, notices, the day header,
// workout title, details and the main action. Only blocks on screen move;
// blocks sharing a row move together.
export function revealScreen(kind, doc = document) {
  const screen = doc.querySelector('.app-content > .today-screen');
  if (!screen?.animate || reducedMotion()) return [];
  const full = kind === 'full';
  const distance = full ? token('--rook-motion-launch-distance', 14) : 8;
  const duration = full ? token('--rook-motion-launch-reveal', 340) : token('--rook-motion-launch-reveal-quick', 260);
  const step = full ? token('--rook-motion-launch-stagger', 40) : 30;
  const easing = getComputedStyle(doc.documentElement).getPropertyValue('--rook-ease-launch').trim() || 'cubic-bezier(.16, 1, .3, 1)';
  const blocks = [...screen.children].flatMap(child => child.matches('.today-hero') ? [...child.children] : [child]);
  const animations = [];
  let index = -1, rowTop = -Infinity;
  for (const block of blocks) {
    const box = block.getBoundingClientRect();
    if (!box.height || box.top >= innerHeight) continue;
    const style = getComputedStyle(block);
    if (style.position === 'fixed' || style.position === 'absolute' || style.display === 'contents') continue;
    if (Math.abs(box.top - rowTop) > 4) { index += 1; rowTop = box.top; }
    // Elements that already own a transform (pagers, swipe rows) only fade.
    const moves = style.transform === 'none';
    animations.push(block.animate([
      { opacity: 0, ...(moves && { transform: `translateY(${distance}px)` }) },
      { opacity: 1, ...(moves && { transform: 'none' }) },
    ], { duration, delay: (full ? 40 : 20) + Math.min(index, full ? 5 : 4) * step, easing, fill: 'backwards' }));
  }
  return animations;
}

let finishing = false;
// Called once the app has rendered something real (Today, first run, a lock
// or recovery screen, or the error boundary). Safe to call repeatedly.
// `urgent` (an unfinished workout) skips the brand hold entirely.
export function finishLaunch({ reveal = false, urgent = false } = {}) {
  const state = launchState();
  if (!state || state.done || finishing) return;
  finishing = true;
  const reduced = reducedMotion();
  // The daily brand moment keeps its mark on screen long enough to read;
  // loading time counts toward it, so a slow start never waits longer.
  const hold = state.mode === 'full' && !reduced && !urgent ? token('--rook-motion-launch-hold', 580) : 0;
  const wait = Math.max(0, hold - (performance.now() - state.startedAt));
  const leave = () => {
    if (state.done) return;
    const node = document.getElementById('rook-launch');
    if (reveal && !urgent && state.mode !== 'resume') revealScreen(state.mode);
    // index.html's leave() fades the surface, removes it, clears the launch
    // attribute and announces the end (SeasonArrival waits for it).
    if (state.leave) state.leave();
    else { state.done = true; node?.remove(); }
  };
  if (wait) setTimeout(() => requestAnimationFrame(leave), wait);
  else requestAnimationFrame(leave);
}

export const launchInProgress = () => Boolean(document.documentElement.dataset.launch);
