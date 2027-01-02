import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Complete, CompletedWorkoutDetail, Today} from './App.jsx';
import {createReturningUserFixture} from './demoFixture.js';
import {completeWorkout, deserializeState, plannedWorkoutForDate, serializeState, startWorkout} from './domain.js';
import {exerciseArt} from './exerciseArt.js';
import {planWorkoutChoices, startPlanWorkoutExtra} from './planWorkoutTemplates.js';
import {saveWorkoutTemplate, templateDraft, useSavedWorkout} from './savedWorkouts.js';

let host, root, setDetail, update;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-08T12:00:00'));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({matches:false, addEventListener(){}, removeEventListener(){}}));
  vi.stubGlobal('ResizeObserver', class {observe(){} disconnect(){}});
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  setDetail = vi.fn();
  update = vi.fn();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function finishOther(partial = false) {
  const state = createReturningUserFixture(0);
  state.selectedDate = '2026-10-08';
  state.selectedDay = 'Thu';
  state.profile.showExerciseImages = true;
  const {reference} = planWorkoutChoices(state).find(item => item.name === 'Lower A');
  const next = startPlanWorkoutExtra(state, {reference, requestId:'choose-lower'});
  const workout = next.activeWorkout;
  workout.startedAt = Date.now() - 1800000;
  workout.exercises = workout.exercises.slice(0, 3);
  workout.exercises.forEach((exercise, i) => exercise.sets.forEach((set, j) => {
    if (!partial || i === 0 || (i === 1 && j === 0)) Object.assign(set, {completed:true, weight:40, reps:8});
  }));
  return deserializeState(serializeState(completeWorkout(next)), {strict:true});
}
const render = (Screen, state, workoutId) => act(() => root.render(
  <Screen state={state} workoutId={workoutId} setDetail={setDetail} update={update} setPage={vi.fn()} close={vi.fn()} />
));
const images = scope => [...scope.querySelectorAll('.logged-exercise-art img')].map(img => img.getAttribute('src'));

it.each([[false,3,9],[true,2,4]])('uses the selected workout log instead of the scheduled template after reload (partial=%s)', (partial, count, sets) => {
  const state = finishOther(partial);
  const workout = state.workouts.at(-1);
  const before = serializeState(state);
  const expectedArt = workout.exercises.slice(0,count).map(exerciseArt);
  expect(expectedArt.every(Boolean)).toBe(true);
  render(Today, state);
  const row = host.querySelector(`[data-workout-id="${workout.id}"]`);
  expect(row.querySelector('strong').textContent).toBe('Lower A');
  expect(row.querySelector('.logged-workout-counts').textContent).toBe(`${count} exercises · ${sets} sets`);
  expect(images(row)).toEqual(expectedArt);
  const planned = host.querySelector('.workout-title');
  expect(planned.textContent).toContain('Upper B');
  expect(row.compareDocumentPosition(planned) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(host.querySelector('.today-start-button')).not.toBeNull();
  act(() => row.click());
  expect(setDetail).toHaveBeenCalledWith({completedWorkout:workout.id});
  render(CompletedWorkoutDetail, state, workout.id);
  const summary = host.querySelectorAll('.completed-workout-summary strong');
  expect(summary[0].textContent).toBe(String(count));
  expect(summary[2].textContent).toMatch(new RegExp(`^${sets} /`));
  expect(images(host)).toEqual(expectedArt);
  render(Complete, state);
  expect(images(host.querySelector('.complete-session-log'))).toEqual(expectedArt);
  expect(serializeState(state)).toBe(before);
  expect(update).not.toHaveBeenCalled();
});

it('distinguishes a saved workout from another workout of the same name and date', () => {
  const first = finishOther();
  const previous = first.workouts.at(-1);
  const draft = templateDraft(previous, first);
  draft.exercises = draft.exercises.slice(1,2);
  const saved = saveWorkoutTemplate(first, draft, {id:'copy'});
  const next = useSavedWorkout(saved, {templateId:'copy', revision:1, requestId:'second'});
  Object.assign(next.activeWorkout.exercises[0].sets[0], {completed:true, weight:25, reps:10});
  const state = completeWorkout(next);
  const recent = state.workouts.at(-1);
  expect(recent.name).toBe(previous.name);
  render(Today, state);
  const row = host.querySelector(`[data-workout-id="${recent.id}"]`);
  expect(row.textContent).toContain('1 exercise · 1 set');
  expect(images(row)).toEqual([exerciseArt(previous.exercises[1])]);
  expect(host.querySelector(`[data-workout-id="${previous.id}"]`).textContent).toContain('3 exercises · 9 sets');
  act(() => row.click());
  expect(setDetail).toHaveBeenCalledWith({completedWorkout:recent.id});
});

it('keeps scheduled and extra results separate, and respects hidden illustrations', () => {
  const s = finishOther(true);
  const extra = s.workouts.at(-1);
  const activeWorkout = startWorkout(s, plannedWorkoutForDate(s, s.selectedDate));
  activeWorkout.exercises.forEach(ex => ex.sets.forEach(set => Object.assign(set,{completed:true, weight:20, reps:8})));
  const state = completeWorkout({...s, activeWorkout});
  render(Today, state);
  expect(host.querySelector('.completion-hero h1').textContent).toBe('Upper B');
  const row = host.querySelector(`[data-workout-id="${extra.id}"]`);
  expect(row.textContent).toContain('2 exercises · 4 sets');
  expect(images(row)).toEqual(extra.exercises.map(exerciseArt));
  const hidden = {...state, profile:{...state.profile,showExerciseImages:false}};
  render(Today, hidden);
  expect(images(host)).toEqual([]);
  render(CompletedWorkoutDetail, hidden, extra.id);
  expect(images(host)).toEqual([]);
});
