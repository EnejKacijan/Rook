import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {PlanEditor} from './App.jsx';
import {benchWorkoutFixture, logBenchWorkout} from './workoutExerciseSlots.fixture.js';

globalThis.IS_REACT_ACT_ENVIRONMENT=true;
let host,root,state,save;
const button=label=>[...host.querySelectorAll('button')].find(item=>
  item.getAttribute('aria-label')===label||item.textContent.trim()===label);
const click=label=>act(async()=>button(label).click());
const useLast='Use last logged weights';
const undo='Undo weight change';
const open=async()=>{
  await act(async()=>root.render(<PlanEditor source={state.program} profile={state.profile} exerciseState={state}
    mode="edit" onSave={save} onCancel={()=>{}}/>));
  await click('Edit Bench Press');
};
const saveDraft=async()=>{
  await click('SAVE TO WEEKLY PLAN');
  return save.mock.calls[0][0].days[0].exercises[0].sets;
};
beforeEach(()=>{
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia',()=>({matches:true,addEventListener(){},removeEventListener(){}}));
  vi.stubGlobal('scrollTo',()=>{});
  host=document.createElement('main');
  host.className='screen detail-screen edit-plan-screen';
  document.body.append(host);
  root=createRoot(host);
  save=vi.fn();
  state=logBenchWorkout(benchWorkoutFixture(),0,'2026-11-09',60,[6,6,6]);
  state.profile.units='kg';
});
afterEach(async()=>{
  await act(async()=>root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('copies a shorter log to the weekly draft, supports undo, and saves without changing logged sets',async()=>{
  const past=state.workouts.at(-1).exercises[0];
  past.id='from-previous-plan';
  past.sets.pop();
  past.sets[1].weight=55;
  const original=structuredClone(state.workouts);
  await open();
  expect(host.textContent).toContain('Extra sets will use 55 kg.');
  await click(useLast);
  expect(host.textContent).toContain('Planned weight · 55–60 kg');
  await click(undo);
  expect(host.textContent).toContain('Planned weight · 80 kg');
  await click(useLast);
  const sets=await saveDraft();
  expect(sets.map(s=>s.weight)).toEqual([60,55,55]);
  expect(sets.every(s=>s.weightProvenance==='explicit-plan'&&!s.completed&&s.reps===5)).toBe(true);
  expect(save.mock.calls[0][0].days[1].exercises[0].sets.map(s=>s.weight)).toEqual([65,65]);
  expect(state.workouts).toEqual(original);
});

it('keeps an existing planned weight where the corresponding log is missing',async()=>{
  state.workouts.at(-1).exercises[0].sets[1].weight=null;
  await open();
  expect(host.textContent).toContain('Sets without a logged weight will stay unchanged.');
  await click(useLast);
  expect((await saveDraft()).map(s=>s.weight)).toEqual([60,80,60]);
});

it('recalculates the action after editing the set count and hides a stale undo',async()=>{
  await open();
  await click(useLast);
  const count=host.querySelector('[aria-label="Sets for Bench Press"]');
  await act(async()=>{
    count.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(count,'4');
    count.dispatchEvent(new Event('input',{bubbles:true}));
    count.blur();
  });
  expect(button(undo)).toBeUndefined();
  await click(useLast);
  expect((await saveDraft()).map(s=>s.weight)).toEqual([60,60,60,60]);
});

it('explains why there is no action when all the weights already match',async()=>{
  state.workouts.at(-1).exercises[0].sets.forEach(set=>{set.weight=80;});
  await open();
  expect(button(useLast)).toBeUndefined();
  expect(host.textContent).toContain('Last logged weights in use');
});
