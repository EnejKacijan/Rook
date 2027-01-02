import { describe, it, expect } from 'vitest';
import { assignDays, glyphCells, livedDays, planOpening, yearCalendar, calendarSpacing } from './yearOpening.js';
import { yearInReview, yearReviewPages } from './yearInReview.js';
import { daysAndHours, CAR_KG } from './YearInReview.jsx';
import { yearReviewDemoState } from './yearReviewDemoData.js';

describe('year opening geometry', () => {
  it('lays every day of the year on Monday-first weeks', () => {
    const calendar = yearCalendar(2026);
    expect(calendar.days).toHaveLength(365);
    // Jan 1, 2026 is a Thursday.
    expect(calendar.days[0]).toMatchObject({ key: '2026-01-01', column: 0, row: 3 });
    expect(calendar.days.at(-1)).toMatchObject({ key: '2026-12-31', row: 3 });
    expect(yearCalendar(2024).days).toHaveLength(366);
    expect(calendarSpacing(calendar.columns, 272)).toBeGreaterThanOrEqual(3);
  });

  it('leaves the final 14 days out of the numerals in regular and leap years', () => {
    const calendar = yearCalendar(2026);
    expect(livedDays(calendar, 2026, '2026-12-17')).toBe(351);
    expect(livedDays(yearCalendar(2024), 2024, '2024-12-17')).toBe(352);
    expect(livedDays(calendar, 2026, '2027-01-02')).toBe(365);
    expect(livedDays(calendar, 2026, null)).toBe(365);
  });

  it('never needs more numeral dots than there are lived days', () => {
    const box = { x: 0, y: 0, width: 300, height: 110 };
    const { cells } = glyphCells(() => true, box, 120);
    expect(cells.length).toBeLessThanOrEqual(120);
    expect(cells.length).toBeGreaterThan(40);
    // Left to right: January writes the first numeral.
    expect(cells.every((cell, i) => i === 0 || cells[i - 1].x <= cell.x)).toBe(true);
  });

  it('lights a numeral dot only for real training days', () => {
    const calendar = yearCalendar(2026);
    const one = assignDays(calendar, 365, new Set(['2026-10-14']), 200);
    expect(one.lit.filter(Boolean)).toHaveLength(1);
    const none = assignDays(calendar, 365, new Set(), 200);
    expect(none.lit.some(Boolean)).toBe(false);
    const every = assignDays(calendar, 365, new Set(calendar.days.map(day => day.key)), 200);
    expect(every.lit.every(Boolean)).toBe(true);
    // Every cell keeps exactly one visible dot.
    expect(every.representative.every(index => index >= 0)).toBe(true);
  });

  it('keeps the same paths on every replay', () => {
    const calendar = yearCalendar(2026), trained = new Set(['2026-03-03', '2026-07-07']);
    const make = () => planOpening({ calendar, lived: 365, trained, cells: [{ x: 10, y: 10 }, { x: 20, y: 10 }], spacing: 6, grid: { x: 0, y: 0, spacing: 6 }, reduced: false });
    expect(make().dots.map(dot => [dot.cx, dot.cy])).toEqual(make().dots.map(dot => [dot.cx, dot.cy]));
    expect(make().sparse).toBe(true);
  });
});

describe('new year stories', () => {
  it('finds when and on which day the rich demo trains, from recorded starts only', () => {
    const stats = yearInReview(yearReviewDemoState('rich'), 2026);
    expect(stats.clock.counted).toBe(stats.workouts);
    expect(stats.clock.peak.start).toBeGreaterThanOrEqual(16);
    expect(stats.clock.hours.reduce((a, b) => a + b, 0)).toBe(stats.workouts);
    expect(stats.longestWeekRun).toBe(31);
    expect(stats.trainingDayList).toHaveLength(stats.trainingDays);
  });

  it('leaves imports without a start time out of the clock', () => {
    const stats = yearInReview(yearReviewDemoState('mixed'), 2026);
    expect(stats.clock.counted).toBe(stats.workouts - stats.importedWorkouts);
  });

  it('keeps one workout and 300+ workouts honest', () => {
    const single = yearInReview(yearReviewDemoState('single'), 2026);
    expect(single).toMatchObject({ workouts: 1, records: { sessions: 0 } });
    expect(yearReviewPages(single).map(page => page.kind)).toEqual(['intro', 'workouts', 'time', 'finale']);
    const heavy = yearInReview(yearReviewDemoState('heavy'), 2026);
    expect(heavy.workouts).toBeGreaterThan(300);
    expect(heavy.records.sessions).toBeGreaterThan(50);
    expect(yearReviewPages(heavy).map(page => page.kind)).toContain('clock');
  });

  it('states time and weight comparisons without rounding up', () => {
    expect(daysAndHours(23 * 3600)).toBeNull();
    expect(daysAndHours(197.6 * 3600)).toBe('8 full days and 5 hours');
    expect(daysAndHours(48 * 3600)).toBe('2 full days');
    expect(Math.floor(1_082_418 / CAR_KG)).toBe(721);
  });
});
