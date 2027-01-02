import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Detail } from './App.jsx';
import {
  blankState, buildProgram, currentWeekSchedule, deserializeState, serializeState,
  weeklyWorkoutSlots, validateProgram,
} from './domain.js';
import { addPlanVersion, diffPlanPrograms, restorePlanVersion } from './planHistory.js';
import { prepareWeeklyEdit, updatePlanAvailability } from './planDays.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root, state, update, close;
const button = (label, scope = document) => [...scope.querySelectorAll('button')]
  .find(item => item.getAttribute('aria-label') === label || item.textContent.trim() === label);
const click = async (label, scope) => {
  const target = button(label, scope);
  expect(target, label).toBeTruthy();
  expect(target.disabled, label).toBe(false);
  await act(async () => target.click());
  await act(async () => vi.advanceTimersByTime(40));
};
const render = async (detail = 'edit-plan') => {
  await act(async () => root.render(<Detail detail={detail} state={state} update={update} close={close} />));
};
const slots = (value, date) => currentWeekSchedule(value, date)
  .map(item => [item.scheduledDate, item.workoutId]);
const save = 'SAVE TO WEEKLY PLAN';
const sections = () => [...host.querySelectorAll('[data-reorder-workout-section]')];
const labels = () => sections().map(row => row.querySelector('.plan-workout-day-label').textContent);
const addPlank = async () => {
  await click('+ Add first exercise');
  const plank = [...host.querySelectorAll('[role=option]')].find(item => item.textContent.trim() === 'Plank');
  await act(async () => plank.click());
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-23T12:00:00'));
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('scrollTo', () => {});
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const initial = blankState();
  Object.assign(initial.profile, {
    goal: 'Build muscle', experience: 'Intermediate', environment: 'Commercial gym',
    equipment: ['full gym'], daysPerWeek: 5, availableDays: ['Mon','Tue','Wed','Thu','Fri'],
    sessionMinutes: 60, onboardingComplete: true, showExerciseImages: false, priorities: ['Chest','Back'],
  });
  initial.program = buildProgram(initial.profile);
  initial.program.rotationStartDate = '2026-10-14';
  state = deserializeState(initial, { strict: true });
  close = vi.fn();
  update = vi.fn((updater, options) => {
    const previousProgram = state.program;
    state = updater(structuredClone(state));
    addPlanVersion(state, { ...options.planVersion, previousProgram });
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('adds a sixth day to a midweek rotation without moving the others, then reloads and restores', async () => {
  const before = slots(state, '2026-10-23');
  const original = structuredClone(state);
  const priorVersion = state.planVersions.at(-1).id;
  await render();
  expect(sections().at(-1).nextElementSibling).toBe(button('+ Add day'));
  await click('+ Add day');
  expect(document.querySelector('.training-day-sheet')).toBeNull();
  expect(labels()).toEqual(['MON','TUE','WED','THU','FRI','SAT']);
  expect(button(save).disabled).toBe(true);
  expect(host.textContent).toContain('Sat still needs an exercise.');
  expect(state).toEqual(original);
  await addPlank();
  await click(save);
  expect(close).toHaveBeenCalledOnce();
  expect(update.mock.calls[0][1].reconcileTemporarySchedule).toBe(true);
  const loaded = deserializeState(serializeState(state), { strict: true });
  expect(loaded.profile.daysPerWeek).toBe(6);
  expect(loaded.profile.availableDays).toEqual(['Mon','Tue','Wed','Thu','Fri','Sat']);
  expect(loaded.program.id).toBe(original.program.id);
  expect(loaded.program.trainingBlock.id).toBe(original.program.trainingBlock.id);
  const saturday = loaded.program.days.at(-1);
  expect(saturday.exercises).toHaveLength(1);
  expect(diffPlanPrograms(original.program, loaded.program)).toEqual([
    expect.objectContaining({ kind: 'workout-added', detail: 'Sat · 1 exercise' }),
  ]);
  expect(slots(loaded, '2026-10-23')).toEqual([...before, ['2026-10-24', saturday.id]]);
  expect(slots(loaded, '2026-10-14')).toEqual(slots(original, '2026-10-14'));
  expect(slots(loaded, '2026-10-30')).toHaveLength(6);
  expect(loaded.workouts).toEqual(original.workouts);
  expect(restorePlanVersion(loaded, priorVersion).status).toBe('restored');
  expect(slots(loaded, '2026-10-23')).toEqual(before);
  expect(loaded.profile.daysPerWeek).toBe(5);
});

it('appends Sunday after Saturday, drags it to Friday, then saves all seven days', async () => {
  await render();
  await click('+ Add day');
  await addPlank();
  const before = sections().map(row => row.dataset.dayId);
  await click('+ Add day');
  expect(labels()).toEqual(['MON','TUE','WED','THU','FRI','SAT','SUN']);
  expect(button('+ Add day')).toBeUndefined();
  const last = sections().at(-1);
  const id = last.dataset.dayId;
  expect(last.querySelector('[aria-label="Sun workout name"]').value).toBe('Sun Workout');
  const handle = last.querySelector('.plan-workout-drag-surface');
  sections().forEach((row, i) => {
    row.getBoundingClientRect = () => ({ top: 100 + i * 70, bottom: 170 + i * 70, left: 0, right: 360 });
  });
  const touch = async (type, clientY) => {
    const point = { identifier: 5, clientX: 35, clientY };
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
      touches: type === 'touchend' ? [] : [point], changedTouches: [point],
    });
    await act(async () => handle.dispatchEvent(event));
  };
  await touch('touchstart', 550);
  await act(async () => vi.advanceTimersByTime(310));
  await touch('touchmove', 380);
  expect(host.querySelector('.is-week-reordering')).toBeTruthy();
  await touch('touchend', 380);
  // Consume the browser's release click before starting a new action.
  await act(async () => handle.click());
  expect(labels()).toEqual(['MON','TUE','WED','THU','FRI','SAT','SUN']);
  expect(sections().map(row => row.dataset.dayId)).toEqual([...before.slice(0,4), id, ...before.slice(4)]);
  expect(host.querySelector('[aria-label="Fri workout name"]').value).toBe('Fri Workout');
  expect(host.querySelector('[aria-label="Sun workout name"]').value).toBe('Sun Workout');
  expect(host.textContent).toContain('Fri still needs an exercise.');
  await addPlank();
  await click(save);
  expect(close).toHaveBeenCalledOnce();
  const loaded = deserializeState(serializeState(state), { strict: true });
  expect(loaded.profile.daysPerWeek).toBe(7);
  expect(loaded.program.days[4].id).toBe(id);
  expect(slots(loaded, '2026-10-30')).toHaveLength(7);
});

it('appends the next free day after Sunday and reorders the visible slots without filling rest days', async () => {
  state.program = { ...state.program, rotationStartDate: null, source: 'manual',
    days: state.program.days.slice(0,3).map((day, i) => ({...day, weekday:['Mon','Thu','Sun'][i]})) };
  await render();
  await click('+ Add day');
  expect(labels()).toEqual(['MON','THU','SUN','TUE']);
  const last = sections().at(-1);
  const id = last.dataset.dayId;
  await click('MOVE EARLIER', last);
  expect(sections()[2].dataset.dayId).toBe(id);
  expect(labels()).toEqual(['MON','THU','SUN','TUE']);
  await addPlank();
  await click(save);
  expect(state.program.days.map(item => item.weekday)).toEqual(['Mon','Tue','Thu','Sun']);
  expect(state.program.days.at(-1).id).toBe(id);
});

it('copies exercises with new identities, then moves the added workout without losing it', async () => {
  await render();
  await click('+ Add day');
  await act(async () => sections()[4].querySelector('.plan-workout-overflow').click());
  await click('Copy exercises to another day');
  const target = [...document.querySelectorAll('[role=radio]')].find(row => row.textContent.includes('Sat'));
  await act(async () => target.click());
  await click('COPY');
  await click('Edit Sat training day');
  expect(button('Mon').disabled).toBe(true);
  await click('Sun');
  await click('MOVE WORKOUT');
  await click(save);
  expect(close).toHaveBeenCalledOnce();
  const loaded = deserializeState(serializeState(state), { strict: true });
  const [fri, sun] = loaded.program.days.slice(-2);
  expect(sun.weekday).toBe('Sun');
  expect(sun.exercises.map(e => e.exerciseId)).toEqual(fri.exercises.map(e => e.exerciseId));
  expect(sun.exercises[0].id).not.toBe(fri.exercises[0].id);
  expect(sun.exercises[0].sets[0].id).not.toBe(fri.exercises[0].sets[0].id);
});

it('confirms removal, supports cancelling and protects the last workout', async () => {
  state.program = { ...state.program, source: 'manual', days: state.program.days.slice(0, 2), rotationStartDate: null };
  await render();
  await click('Edit Mon training day');
  await click('REMOVE DAY');
  await click('KEEP DAY');
  expect(button('Edit Mon training day')).toBeTruthy();
  await click('Edit Mon training day');
  await click('REMOVE DAY');
  await click('REMOVE DAY', document.querySelector('[role=alertdialog]'));
  expect(button('Edit Mon training day')).toBeUndefined();
  expect(update).not.toHaveBeenCalled();
  await click('Edit Tue training day');
  expect(button('REMOVE DAY')).toBeUndefined();
  await click('Close Edit training day');
  await click(save);
  expect(state.profile.daysPerWeek).toBe(1);
  expect(state.program.days.map(item => item.weekday)).toEqual(['Tue']);
});

it('keeps independent availability and leaves the original rotation intact on exercise-only edits', () => {
  const original = state.program;
  const draft = { ...original, days: weeklyWorkoutSlots(original), name: 'Updated' };
  expect(prepareWeeklyEdit(original, draft)).toEqual({ ...original, name: 'Updated' });
  state.profile.availableDays.push('Sun');
  const next = prepareWeeklyEdit(original, { ...draft, days: draft.days.slice(1) });
  updatePlanAvailability(state.profile, original, next);
  expect(state.profile.availableDays).toContain('Sun');
  expect(state.profile.daysPerWeek).toBe(4);
});

it('keeps edits blocked while an optional session is active', async () => {
  state.activeOptionalSession = { id: 'ongoing' };
  await render();
  expect(button('+ Add day')).toBeUndefined();
  expect(host.textContent).toContain('Finish your workout first.');
});

it('allows a manually built replacement without generator-only conditioning', () => {
  const profile = { ...state.profile, goal: 'Lose fat', sessionMinutes: null };
  const manual = { ...state.program, source: 'manual', userEdited: true };
  expect(validateProgram(manual, profile, { preserveSchedule: true }).errors).toEqual([]);
  expect(validateProgram(state.program, profile).errors).toContain(
    'Fat-loss program is missing a valid conditioning prescription.');
});
