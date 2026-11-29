import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {SeasonArrival} from './SeasonArrival.jsx';

let host, root, motionPreference;
const christmasKey = 'rook.season-arrival-day.v1.christmas';
const winterKey = 'rook.winter-arrival-day.v1';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  localStorage.clear();
  motionPreference = '';
  vi.stubGlobal('matchMedia', query => ({
    matches: query === motionPreference,
    addEventListener() {},
    removeEventListener() {},
  }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const setDay = day => vi.setSystemTime(new Date(2026, 11, day, 9));
const visit = season => act(() => root.render(<SeasonArrival key={season} season={season}/>));
const leave = () => act(() => root.render(null));
const pieces = () => host.querySelectorAll('.season-arrival > span').length;

it('plays Christmas lights once per local day', () => {
  setDay(1);
  visit('christmas');
  expect(host.querySelector('.season-arrival').dataset.arrival).toBe('lights');
  expect(pieces()).toBe(4);
  expect(localStorage.getItem(christmasKey)).toBe('2026-12-01');
  act(() => vi.advanceTimersByTime(3000));
  expect(pieces()).toBe(0);
  leave();
  visit('christmas');
  expect(pieces()).toBe(0);
  leave();
  setDay(2);
  visit('christmas');
  expect(pieces()).toBe(4);
});

it('keeps the existing Winter receipt and records Christmas separately', () => {
  setDay(3);
  localStorage.setItem(winterKey, '2026-12-03');
  visit('winter');
  expect(pieces()).toBe(0);
  visit('christmas');
  expect(pieces()).toBe(4);
  expect(localStorage.getItem(christmasKey)).toBe('2026-12-03');
  expect(localStorage.getItem(winterKey)).toBe('2026-12-03');
  visit('winter');
  expect(pieces()).toBe(0);
});

it.each(['(prefers-reduced-motion: reduce)', '(forced-colors: active)'])(
  'leaves the daily animation available when %s blocks it',
  preference => {
    setDay(4);
    motionPreference = preference;
    visit('christmas');
    expect(pieces()).toBe(0);
    expect(localStorage.getItem(christmasKey)).toBeNull();
  },
);

it('remembers the animation in memory when accessing storage throws', () => {
  setDay(5);
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    get() { throw new Error('Storage is blocked'); },
    configurable: true,
  });
  try {
    visit('christmas');
    expect(pieces()).toBe(4);
    leave();
    visit('christmas');
    expect(pieces()).toBe(0);
  } finally {
    // Restore the original global even if an assertion fails.
    Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
  }
});
