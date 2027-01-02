// Year in review: opening and story motion QA on the dev demo page.
// Run `npm run dev`, then `npm run qa:year-review-motion`.
// Checks the opening's lifecycle (plays once, tap skips, Play again replays,
// reduced motion), fast navigation, settled counters on return, and layout at
// 320/393/430 px in every registered theme, light and dark.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { ALL_THEME_PRESETS } from '../src/personalThemes.js';

const base = process.env.ROOK_DEMO_URL || 'http://localhost:5173/year-review-demo.html';
const out = 'artifacts/year-review-motion';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
const open = async ({ width = 393, height = 852, theme = 'light', kase = 'rich', palette = '', today = '', reduced = false } = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${base}?open=2026&case=${kase}&theme=${theme}${palette ? `&palette=${palette}` : ''}${today ? `&today=${today}` : ''}`);
  await page.waitForSelector('.year-review');
  return { page, errors, close: () => context.close() };
};
const opening = page => page.locator('.year-opening').count();
const settle = page => page.waitForFunction(() => !document.querySelector('.year-opening') && !document.querySelector('.year-review.is-opening, .year-review.is-resolving'), null, { timeout: 4000 });

try {
  // Plays on open, ends on its own within about three seconds.
  {
    const { page, errors, close } = await open();
    assert.equal(await opening(page), 1, 'opening plays on open');
    const started = Date.now();
    await settle(page);
    assert.ok(Date.now() - started < 3400, 'opening ends within about three seconds');
    // Back from another page never replays it, and counters stay settled.
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.waitForTimeout(2600);
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.waitForTimeout(120);
    assert.equal(await opening(page), 0, 'navigation never replays the opening');
    assert.equal(await page.locator('.year-page.is-active .year-count.is-counting').count(), 0, 'a seen count does not count again');
    // Fast taps forward and back keep one committed page and no stuck counter.
    for (let i = 0; i < 9; i++) await page.getByRole('button', { name: 'Next page' }).click();
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Previous page' }).click();
    await page.waitForTimeout(3200);
    assert.equal(await page.locator('.year-page.is-active').count(), 1);
    assert.equal(await page.locator('.year-page.is-active .year-count.is-counting').count(), 0, 'counters settle after fast navigation');
    // Play again from the finale replays the opening from the first page.
    for (let i = 0; i < 12; i++) { const next = page.getByRole('button', { name: 'Next page' }); if (await next.count()) await next.click(); }
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Play again' }).click();
    assert.equal(await opening(page), 1, 'Play again replays the opening');
    assert.equal(await page.locator('.year-page.is-active').getAttribute('aria-label'), 'Introduction');
    await settle(page);
    assert.deepEqual(errors, []);
    await close();
  }
  // A tap skips at any moment.
  {
    const { page, close } = await open();
    await page.waitForTimeout(700);
    await page.mouse.click(196, 420);
    const tapped = Date.now();
    await settle(page);
    assert.ok(Date.now() - tapped < 700, 'a tap ends the opening at once');
    await close();
  }
  // Reduced motion: words and dots fade, nothing travels, and it is shorter.
  {
    const { page, close } = await open({ reduced: true });
    assert.equal(await page.locator('.year-opening.is-reduced').count(), 1);
    const started = Date.now();
    await settle(page);
    assert.ok(Date.now() - started < 2800);
    await close();
  }
  // Edge cases: one workout without a name, 300+ workouts, a published December recap.
  for (const [kase, today, greeting] of [['single', '', null], ['heavy', '', 'Hey, Maja.'], ['rich', '2026-12-26', 'Hey, Enej.']]) {
    const { page, errors, close } = await open({ kase, today });
    const hello = await page.locator('.year-opening-hello').textContent();
    if (greeting) assert.equal(hello, greeting); else assert.match(hello, /^Let’s look/);
    if (today) assert.equal(await page.locator('.year-opening-line, .year-opening-hello').last().textContent(), 'Let’s look back at your year.');
    await page.screenshot({ path: `${out}/edge-${kase}${today ? '-december' : ''}-opening.png` });
    await settle(page);
    await page.screenshot({ path: `${out}/edge-${kase}${today ? '-december' : ''}-intro.png` });
    assert.deepEqual(errors, []);
    await close();
  }
  // Every page fits at 320, 393 and 430 px in every theme, light and dark.
  for (const width of [320, 393, 430]) for (const preset of ALL_THEME_PRESETS) for (const theme of ['light', 'dark']) {
    const { page, errors, close } = await open({ width, height: width === 320 ? 640 : 900, theme, palette: preset.id });
    await page.mouse.click(width / 2, 300);
    await settle(page);
    let index = 0;
    while (true) {
      await page.waitForTimeout(width === 393 && preset.id === 'forest' ? 3000 : 450);
      const fit = await page.evaluate(() => [...document.querySelectorAll('.year-page.is-active, .year-page.is-active *')].every(node => node.getBoundingClientRect().right <= innerWidth + 1));
      assert.ok(fit, `${width} ${preset.id} ${theme} page ${index + 1} fits horizontally`);
      if (width === 393 || index === 0) await page.screenshot({ path: `${out}/${width}-${preset.id}-${theme}-${String(index + 1).padStart(2, '0')}.png` });
      const next = page.getByRole('button', { name: 'Next page' });
      if (!(await next.count())) break;
      await next.click(); index++;
    }
    assert.deepEqual(errors, [], `${width} ${preset.id} ${theme}`);
    await close();
  }
  console.log('Year in review motion QA passed.');
} finally {
  await browser.close();
}
