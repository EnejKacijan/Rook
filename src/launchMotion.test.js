import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { cssNumber, finishLaunch, launchCacheEntry, LAUNCH_CACHE_KEY, rememberLaunch } from './launchMotion.js';

// index.html decides the launch and paints its surface before React loads.
const html = readFileSync('index.html', 'utf8');
const prepaint = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const root = document.documentElement;
const pad = value => String(value).padStart(2, '0');
const today = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const run = ({ cache, launchDay, systemDark = false } = {}) => {
  if (cache !== undefined) localStorage.setItem(LAUNCH_CACHE_KEY, typeof cache === 'string' ? cache : JSON.stringify(cache));
  if (launchDay) localStorage.setItem('rook.launch-day.v1', launchDay);
  window.matchMedia = query => ({ matches: query.includes('dark') && systemDark, media: query });
  document.head.innerHTML = '<meta name="theme-color" content="#f6f5f2">';
  new Function(prepaint)();
  return window.__rookLaunch;
};
const ocean = launchCacheEntry({ personalTheme: { schemaVersion: 2, basePalette: 'ocean', appearance: 'dark', paletteCustomizations: {} }, name: 'Enej' });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  delete window.__rookLaunch;
  root.removeAttribute('style');
  for (const key of ['appearance', 'style', 'theme', 'premiumScheme', 'launch']) delete root.dataset[key];
  document.body.innerHTML = '';
});

it('plays the brand moment on the first cold start of a day, then only settles Today', () => {
  expect(run({ cache: ocean }).mode).toBe('full');
  expect(localStorage.getItem('rook.launch-day.v1')).toBe(today());
  expect(run().mode).toBe('quick');
  expect(run({ launchDay: '2001-01-01' }).mode).toBe('full');
});

it('gives an unfinished workout no ceremony', () => {
  expect(run({ cache: { ...ocean, active: true } }).mode).toBe('resume');
  expect(localStorage.getItem('rook.launch-day.v1')).toBe(null);
});

it('greets returning people by name and time of day, and nobody on a first launch', () => {
  vi.setSystemTime(new Date(2026, 11, 26, 8, 30));
  expect(run({ cache: ocean }).greeting).toEqual(['Good morning', 'Enej']);
  localStorage.clear(); vi.setSystemTime(new Date(2026, 11, 26, 20, 0));
  expect(run({ cache: { ...ocean, name: '' } }).greeting).toEqual(['Good evening', '']);
  localStorage.clear();
  expect(run().greeting).toBe(null);
});

it('paints the saved theme from the first frame, even when the main state is unreadable', () => {
  localStorage.setItem('lift-v2-state', 'compressed:…');
  run({ cache: ocean });
  expect(root.dataset.appearance).toBe('dark');
  expect(root.style.getPropertyValue('--rook-launch-bg')).toBe(ocean.dark.bg);
  expect(root.style.getPropertyValue('--rook-launch-letter')).toBe(ocean.dark.letter);
  expect(root.style.getPropertyValue('--rook-launch-wash')).toBe(ocean.dark.wash);
  expect(document.querySelector('meta[name="theme-color"]').content).toBe(ocean.dark.bg);
});

it('ignores tampered colors and seasons past their last day', () => {
  run({ cache: { ...ocean, dark: { bg: 'red;x', wash: 'url(https://example.com/x.png)' } } });
  expect(root.style.getPropertyValue('--rook-launch-bg')).toBe('#111413');
  expect(root.style.getPropertyValue('--rook-launch-wash')).toBe('');
  localStorage.clear();
  run({ cache: { ...ocean, validUntil: '2001-12-27' } });
  expect(root.style.getPropertyValue('--rook-launch-bg')).toBe('#111413');
  localStorage.clear();
  run({ cache: '{broken' });
  expect(root.dataset.launch).toBe('full');
});

it('never strands anyone on the launch surface once the app has booted', () => {
  document.body.innerHTML = '<div id="rook-launch"></div>';
  const state = run();
  state.booted = true;
  vi.advanceTimersByTime(3200);
  expect(document.getElementById('rook-launch').classList.contains('is-leaving')).toBe(true);
  vi.advanceTimersByTime(420);
  expect(document.getElementById('rook-launch')).toBe(null);
  expect(root.dataset.launch).toBeUndefined();
});

it('caches presentation facts only: colors for both appearances, name and an active flag', () => {
  rememberLaunch({ appearancePreference: 'dark', stylePreference: 'premium', name: '  Enej  ', active: true });
  const saved = JSON.parse(localStorage.getItem(LAUNCH_CACHE_KEY));
  expect(saved).toMatchObject({ v: 1, appearance: 'dark', style: 'premium', name: 'Enej', active: true,
    light: { bg: '#f7f5f0' }, dark: { bg: '#11110f' } });
  expect(Object.keys(saved).sort()).toEqual(['active', 'appearance', 'dark', 'light', 'name', 'style', 'v']);
  const seasonal = launchCacheEntry({ personalTheme: { schemaVersion: 3, basePalette: 'christmas', appearance: 'system', paletteCustomizations: {}, fallbackPalette: 'forest', seasonalValidUntil: '2026-12-27' } });
  expect(seasonal.appearance).toBe('system');
  expect(seasonal.light.bg).toMatch(/^#[0-9a-f]{6}$/);
});

it('reads motion tokens however the minifier wrote them', () => {
  expect(cssNumber('.58s', 0)).toBe(580);
  expect(cssNumber(' 340ms', 0)).toBe(340);
  expect(cssNumber('14px', 0)).toBe(14);
  expect(cssNumber('', 7)).toBe(7);
});

it('hands off after the brand hold, once, without depending on React', () => {
  document.body.innerHTML = '<div id="rook-launch"></div>';
  vi.spyOn(performance, 'now').mockReturnValue(0);
  const state = run({ cache: ocean });
  state.booted = true;
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => setTimeout(callback, 0));
  finishLaunch({ reveal: true });
  finishLaunch({ reveal: true });
  vi.advanceTimersByTime(500);
  expect(document.getElementById('rook-launch').classList.contains('is-leaving')).toBe(false);
  vi.advanceTimersByTime(100);
  expect(document.getElementById('rook-launch').classList.contains('is-leaving')).toBe(true);
  vi.advanceTimersByTime(420);
  expect(document.getElementById('rook-launch')).toBe(null);
});
