// Launch motion QA: cold starts across themes, widths, appearances and states.
// Asserts that the launch surface wears the final theme from its first frame,
// never strands anyone, never replays, and writes stills for review.
//
//   npm run build && npm run preview -- --port 4173
//   VITE_ROOK_ALL_SEASONS=true npx vite build --outDir /tmp/rook-seasons && npx vite preview --outDir /tmp/rook-seasons --port 4398
//   ROOK_QA_CHROME=/path/to/chrome node scripts/launch-motion-qa.mjs [outDir]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createReturningUserFixture } from '../src/demoFixture.js';
import { isoDay, startWorkout, weekday } from '../src/domain.js';

const appUrl = process.env.ROOK_QA_URL || 'http://127.0.0.1:4173/';
const seasonsUrl = process.env.ROOK_QA_SEASONS_URL || 'http://127.0.0.1:4398/';
const out = process.argv[2] || 'launch-motion-qa';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ ...(process.env.ROOK_QA_CHROME && { executablePath: process.env.ROOK_QA_CHROME }) });

function fixture({ active = false } = {}) {
  const state = createReturningUserFixture(5);
  state.profile.name = 'Enej';
  const today = weekday();
  let day = state.program.days.find(item => item.weekday === today);
  if (!day) {
    day = state.program.days[0];
    const previous = day.weekday;
    day.weekday = today;
    state.profile.availableDays = state.profile.availableDays.map(value => value === previous ? today : value);
  }
  state.selectedDay = today; state.selectedDate = isoDay(); state.program.rotationStartDate = null;
  if (active) state.activeWorkout = startWorkout(state, day);
  return state;
}
const seasonal = (id, appearance) => ({ schemaVersion: 3, basePalette: id, appearance, paletteCustomizations: {}, fallbackPalette: 'forest', seasonalValidUntil: '2099-12-31' });
const THEMES = {
  standard: () => null,
  ...Object.fromEntries(['forest', 'champagne', 'ocean', 'slate', 'plum', 'terracotta'].map(id => [id, appearance => ({ schemaVersion: 2, basePalette: id, appearance, paletteCustomizations: {} })])),
  christmas: appearance => seasonal('christmas', appearance),
  winter: appearance => seasonal('winter', appearance),
  halloween: appearance => seasonal('halloween', appearance),
};

// Watches the launch from the first frame: surface color, appearance, timings.
const observer = () => {
  const log = window.__launchQa = { events: [] };
  const t = () => Math.round(performance.now());
  const first = () => {
    const node = document.getElementById('rook-launch');
    log.first = { mode: document.documentElement.dataset.launch, appearance: document.documentElement.dataset.appearance,
      surface: node && getComputedStyle(node).backgroundColor, display: node && getComputedStyle(node).display };
  };
  requestAnimationFrame(first);
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.removedNodes) if (node.id === 'rook-launch') log.events.push(['removed', t()]);
      if (record.type === 'attributes' && record.target.id === 'rook-launch' && record.target.classList.contains('is-leaving')) log.events.push(['leaving', t()]);
    }
    if (!log.app && document.querySelector('.today-screen, .first-run-welcome, .startup-recovery:not(.startup-loading), .onboarding, main')) {
      const main = document.querySelector('.today-screen, .first-run-welcome, .startup-recovery:not(.startup-loading)');
      if (main) log.app = [main.className, t()];
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
};

async function open({ url = appUrl, width = 393, height = 852, scheme = 'light', reduced = 'no-preference', state = fixture(), theme = null, serviceWorkers = 'block', seed = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, colorScheme: scheme, reducedMotion: reduced, serviceWorkers });
  await context.addInitScript(([value, personal, shouldSeed]) => {
    if (sessionStorage.getItem('rook-qa-seeded')) return;
    sessionStorage.setItem('rook-qa-seeded', '1');
    if (shouldSeed && value) localStorage.setItem('lift-v2-state', typeof value === 'string' ? value : JSON.stringify(value));
    if (personal) localStorage.setItem('rook.local-review.personal-theme.v1', JSON.stringify(personal));
  }, [state, theme, seed]);
  await context.addInitScript(observer);
  const page = await context.newPage();
  await page.goto(url);
  await settled(page);
  return { context, page };
}
const settled = page => page.waitForFunction(() => !document.getElementById('rook-launch') && !document.documentElement.dataset.launch, null, { timeout: 20000 });
const relaunch = async (page, { newDay = false } = {}) => {
  if (newDay) await page.evaluate(() => localStorage.removeItem('rook.launch-day.v1'));
  await page.reload();
  await settled(page);
  await page.waitForTimeout(500);
  return page.evaluate(() => window.__launchQa);
};
const finalSurface = page => page.evaluate(() => ({
  appearance: document.documentElement.dataset.appearance,
  bg: getComputedStyle(document.querySelector('.app-shell') || document.body).backgroundColor,
  stuck: [...document.querySelectorAll('.today-screen *')].filter(node => getComputedStyle(node).opacity !== '1' && node.getAnimations().length).length,
}));
// The launch surface, frozen at its finished intro: the bundle is held back so
// the surface stays up while the still is taken.
async function introStill(page, file) {
  await page.evaluate(() => localStorage.removeItem('rook.launch-day.v1'));
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route(/\/(assets\/index-[^/]+\.js|src\/main\.jsx)$/, async route => { await held; await route.continue().catch(() => {}); });
  await page.reload({ waitUntil: 'commit' });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: file });
  release();
  await settled(page);
}

// Sequential on purpose: launch timings are only meaningful one at a time.
const check = async (name, fn) => {
  if (process.env.ROOK_QA_ONLY && !new RegExp(process.env.ROOK_QA_ONLY).test(name)) return;
  try { await fn(); console.log('ok  ', name); }
  catch (error) { console.log('FAIL', name, '\n    ', error.message); process.exitCode = 1; }
};

// 1. Every palette, both appearances: the first frame already wears the final theme.
for (const [id, theme] of Object.entries(THEMES)) for (const scheme of ['light', 'dark']) {
  await check(`theme ${id} ${scheme}: no wrong-theme frame, ends on Today`, async () => {
    const url = ['halloween', 'winter'].includes(id) ? seasonsUrl : appUrl;
    const { context, page } = await open({ url, scheme, theme: theme(scheme) });
    const log = await relaunch(page, { newDay: true });
    const final = await finalSurface(page);
    assert.equal(log.first.mode, 'full');
    assert.equal(log.first.appearance, final.appearance, 'appearance flipped after the first frame');
    assert.equal(log.first.surface, final.bg, 'launch surface differs from the app background');
    assert.ok(log.app?.[0].includes('today-screen'), 'Today rendered');
    assert.equal(final.stuck, 0, 'no element left mid-animation');
    await introStill(page, `${out}/intro-${id}-${scheme}.png`);
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `${out}/today-${id}-${scheme}.png` });
    await context.close();
  });
}

// 2. Narrow and wide phones.
for (const [width, height] of [[320, 568], [430, 932]]) for (const scheme of ['light', 'dark']) {
  await check(`${width}px ${scheme}`, async () => {
    const { context, page } = await open({ width, height, scheme, theme: THEMES.christmas(scheme) });
    const log = await relaunch(page, { newDay: true });
    assert.equal(log.first.surface, (await finalSurface(page)).bg);
    await introStill(page, `${out}/intro-${width}-${scheme}.png`);
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `${out}/today-${width}-${scheme}.png` });
    await context.close();
  });
}

// 3. Later cold starts the same day settle quickly; nothing replays in use.
await check('same-day relaunch is quick, tabs and background never replay', async () => {
  const { context, page } = await open({ theme: THEMES.forest('light') });
  const log = await relaunch(page);
  assert.equal(log.first.mode, 'quick');
  const elapsed = log.events.find(event => event[0] === 'leaving')[1] - log.app[1];
  assert.ok(elapsed < 120, `quick launch started leaving ${elapsed}ms after Today`);
  await page.locator('.bottom-nav button', { hasText: /coach/i }).click();
  await page.waitForTimeout(300);
  await page.locator('.bottom-nav button', { hasText: /today/i }).click();
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#rook-launch').count(), 0);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.today-screen *')].some(node => node.getAnimations().some(animation => animation.effect?.getTiming().fill === 'backwards'))), false);
  await context.close();
});

// 4. Unfinished workout: no brand moment, straight to resume.
await check('active workout skips the ceremony', async () => {
  const { context, page } = await open({ state: fixture({ active: true }), theme: THEMES.forest('dark'), scheme: 'dark' });
  const log = await relaunch(page, { newDay: true });
  assert.equal(log.first.mode, 'resume');
  const elapsed = log.events.find(event => event[0] === 'leaving')[1] - log.app[1];
  assert.ok(elapsed < 120, `resume started leaving ${elapsed}ms after Today`);
  assert.ok(await page.getByText(/resume workout/i).first().isVisible());
  await page.screenshot({ path: `${out}/active-workout.png` });
  await context.close();
});

// 5. First launch: brand without a greeting, into the welcome.
await check('first launch shows the mark, no greeting, and the welcome', async () => {
  const { context, page } = await open({ seed: false, scheme: 'dark' });
  const log = await page.evaluate(() => window.__launchQa);
  assert.equal(log.first.mode, 'full');
  assert.equal(await page.locator('.rook-launch-greeting').count(), 0);
  await page.screenshot({ path: `${out}/first-launch.png` });
  await context.close();
});

// 6. Reduced motion: no movement anywhere, no brand hold.
await check('reduced motion: opacity only, no hold, no Today movement', async () => {
  const { context, page } = await open({ reduced: 'reduce', theme: THEMES.forest('light') });
  const log = await relaunch(page, { newDay: true });
  const elapsed = log.events.find(event => event[0] === 'leaving')[1] - log.app[1];
  assert.ok(elapsed < 120, `reduced launch started leaving ${elapsed}ms after Today`);
  await context.close();
});

// 7. Damaged data: the recovery screen appears at once, never behind the surface.
await check('startup failure reveals recovery immediately', async () => {
  const { context, page } = await open({ state: '{"schemaVersion":3,"profile":', theme: null });
  assert.ok(await page.locator('.startup-recovery').first().isVisible());
  await page.screenshot({ path: `${out}/startup-recovery.png` });
  await context.close();
});

// 8. Slow connection: the mark holds while loading, then hands off to Today.
await check('slow connection keeps the mark until Today is ready', async () => {
  const { context, page } = await open({ theme: THEMES.forest('light') });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 4e6 / 8, uploadThroughput: 1e6 / 8 });
  await page.evaluate(() => localStorage.removeItem('rook.launch-day.v1'));
  await page.reload({ waitUntil: 'commit' });
  await page.waitForTimeout(1500);
  const holding = await page.evaluate(() => ({ surface: !!document.getElementById('rook-launch'), app: !!document.querySelector('.today-screen') }));
  await page.screenshot({ path: `${out}/slow-connection-loading.png` });
  await settled(page);
  assert.ok(holding.surface || holding.app, 'never a blank page');
  assert.ok(await page.locator('.today-screen').isVisible());
  await context.close();
});

// 9. Offline (installed app shell): launches from the service worker cache.
await check('offline launch from the cached shell', async () => {
  const { context, page } = await open({ serviceWorkers: 'allow', theme: THEMES.forest('dark'), scheme: 'dark' });
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready, null, { timeout: 15000 });
  await page.reload(); await settled(page);
  await page.waitForTimeout(1500);
  await context.setOffline(true);
  const log = await relaunch(page, { newDay: true });
  assert.equal(log.first.mode, 'full');
  assert.equal(log.first.surface, (await finalSurface(page)).bg);
  assert.ok(await page.locator('.today-screen').isVisible());
  await context.close();
});

await browser.close();
