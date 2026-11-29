import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALL_THEME_PRESETS, personalThemeModel } from '../personalThemes.js';
import { availableSeasonalThemes } from '../seasonalThemes.js';
import { availableThemeReleases } from '../themeDiscovery.js';

it('registers Christmas after the year-round palettes with its December window', () => {
  const season = ALL_THEME_PRESETS.find(item => item.id === 'christmas');
  expect(season).toMatchObject({ name: 'Christmas', seasonal: true, window: { start: '12-01', end: '12-27' } });
  expect(ALL_THEME_PRESETS.indexOf(season)).toBeGreaterThanOrEqual(6);
  expect(personalThemeModel({ basePalette: 'christmas' }).accentName).toBe('Evergreen');
});

it('offers Christmas only inside its window even when previously chosen', () => {
  const before = new Date(2026, 10, 30, 23, 59);
  const inside = new Date(2026, 11, 1);
  const lastDay = new Date(2026, 11, 27, 23, 59);
  const expired = new Date(2026, 11, 28);
  expect(availableSeasonalThemes('forest', inside, undefined, false).map(item => item.id)).toEqual(expect.arrayContaining(['winter', 'christmas']));
  expect(availableSeasonalThemes('christmas', lastDay, undefined, false).map(item => item.id)).toContain('christmas');
  const after = availableSeasonalThemes('christmas', expired, undefined, false).map(item => item.id);
  expect(after).not.toContain('christmas');
  expect(after).toContain('winter');
  expect(availableSeasonalThemes('forest', before, undefined, false).map(item => item.id)).not.toContain('christmas');
  expect(availableSeasonalThemes('christmas', before, undefined, false).map(item => item.id)).not.toContain('christmas');
});

it('stages its decoration band through the root season attribute only', () => {
  const css = readFileSync('src/seasons/christmas.css', 'utf8');
  expect(css.match(/--rook-season-decor:/g)).toHaveLength(2);
  expect(personalThemeModel({ basePalette: 'christmas' }).season).toBe('christmas');
});

it('announces Christmas as New in 2026 and Back in later seasons', () => {
  const season = ALL_THEME_PRESETS.find(item => item.id === 'christmas');
  const release = date => availableThemeReleases(date, [], [season]);
  expect(release(new Date(2026, 10, 30))).toEqual([]);
  expect(release(new Date(2026, 11, 1))).toEqual([{id:'season:christmas:v1:2026', paletteIds:['christmas'], returning:false}]);
  expect(release(new Date(2027, 11, 1))).toEqual([{id:'season:christmas:v1:2027', paletteIds:['christmas'], returning:true}]);
});
