import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Detail } from './App.jsx';
import { currentWeekSchedule } from './domain.js';
import { benchWorkoutFixture } from './workoutExerciseSlots.fixture.js';

let host, root, state, update, close;
const scrollTo = vi.fn();
const render = (detail) => act(async () => {
  root.render(<Detail detail={detail} state={state} update={update} close={close} />);
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  if (!HTMLElement.prototype.scrollTo) HTMLElement.prototype.scrollTo = scrollTo;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  state = benchWorkoutFixture();
  update = vi.fn();
  close = vi.fn();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  if (HTMLElement.prototype.scrollTo === scrollTo) delete HTMLElement.prototype.scrollTo;
  vi.unstubAllGlobals();
});

it('opens the scheduled workout from its whole row and leaves rest days out of the tab order', async () => {
  const schedule = currentWeekSchedule(state, new Date(), {includeDuration:false});
  await render('week');
  const rows = host.querySelectorAll('button.week-row');
  expect(rows).toHaveLength(2);
  expect(host.querySelectorAll('div.week-row.is-rest')).toHaveLength(5);
  expect(rows[0].getAttribute('aria-label')).toBe('View Mon workout, Upper A');
  expect(rows[0].querySelector('button')).toBeNull();
  await act(async () => rows[0].querySelector('strong').click());
  expect(update).toHaveBeenCalledWith(null, {navigationDate:{day:'Mon',date:schedule[0].scheduledDate}});
  expect(close).toHaveBeenCalledOnce();
});

it.each(['profile-details', 'logging'])('keeps the native %s selector and a decorative chevron', async detail => {
  await render(detail);
  const select = host.querySelector('.settings-select > select');
  expect(select.options.length).toBeGreaterThan(1);
  expect(select.nextElementSibling.matches('.disclosure-chevron[aria-hidden="true"]')).toBe(true);
  expect(select.disabled).toBe(detail === 'logging');
});
