import React,{act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {ActiveWorkout} from './App.jsx';
import {createReturningUserFixture} from './demoFixture.js';
import {startWorkout,saveState} from './domain.js';
import {workoutElapsedSeconds} from './workoutTiming.js';
vi.mock('./domain.js',async original=>({...await original(),saveState:vi.fn(()=>true)}));
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
let root,host,current,page;
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-24T12:00:00'));saveState.mockReset().mockReturnValue(true);vi.stubGlobal('matchMedia',()=>({matches:true,addEventListener(){},removeEventListener(){}}));vi.stubGlobal('requestAnimationFrame',fn=>setTimeout(fn,0));vi.stubGlobal('cancelAnimationFrame',clearTimeout);vi.stubGlobal('scrollTo',()=>{});HTMLElement.prototype.getAnimations=()=>[];HTMLElement.prototype.scrollTo=()=>{};host=document.createElement('div');document.body.append(host);root=createRoot(host);page=vi.fn();});
afterEach(()=>{act(()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});
function mount(legacy=false,configure=()=>{}){const s=createReturningUserFixture(0);s.activeWorkout=startWorkout(s,s.program.days[0]);s.activeWorkout.startedAt=Date.now()-4*3600000;s.activeWorkout.lastMeaningfulWorkoutActivityAt=legacy?null:Date.now()-200*60000;Object.assign(s.activeWorkout.exercises[0].sets[0],{completed:true,completedAt:legacy?null:Date.now()-200*60000,weight:30,reps:8});configure(s.activeWorkout,s.profile);function Harness(){const [value,setValue]=useState(s);current=value;return <ActiveWorkout state={value} update={fn=>setValue(previous=>fn(structuredClone(previous)))} setPage={page} setDetail={()=>{}}/>;}act(()=>root.render(<Harness/>));return structuredClone(current);}
const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text||b.getAttribute('aria-label')===text);
const click=text=>act(()=>button(text).click());
const type=(label,value)=>act(()=>{const input=document.querySelector(`[aria-label="${label}"]`);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
const reviewSets = () => act(()=>document.querySelector('.recovery-unlogged summary').click());
const selectSet = () => act(()=>document.querySelector('.recovery-set-toggle').click());
const setValue = (label,value) => act(()=>{
  const input=[...document.querySelectorAll('.recovery-set-fields label')].find(el=>el.textContent===label).querySelector('input');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
  input.dispatchEvent(new Event('input',{bubbles:true}));
});
function missingLast(workout,profile) {
  profile.units='kg';profile.rirEnabled=true;
  workout.exercises=workout.exercises.slice(0,1);
  workout.exercises[0].sets=workout.exercises[0].sets.slice(0,2);
  Object.assign(workout.exercises[0].sets[1],{weight:30,reps:8});
}
it('reviews only missing sets and finishes at the original time in one write',()=>{
  const before=mount(false,missingLast);
  expect(document.querySelector('.recovery-unlogged')).toBeNull();
  expect(document.querySelectorAll('.recovery-set-toggle')).toHaveLength(1);
  selectSet();setValue('KG','32,5');setValue('Reps','7');setValue('RIR','2');
  expect(saveState).not.toHaveBeenCalled();expect(current).toEqual(before);
  act(()=>vi.advanceTimersByTime(6000));click('Finish workout');
  const logged=current.workouts.at(-1),end=before.activeWorkout.lastMeaningfulWorkoutActivityAt;
  expect(logged).toMatchObject({endedAt:end,durationSeconds:2400,completedSetCount:2,endedEarly:false});
  expect(logged.exercises[0].sets[1]).toMatchObject({completed:true,completedAt:end,weight:32.5,weightProvenance:'explicit',reps:7,rir:2});
  expect(logged.exercises[0].sets[0]).toEqual(before.activeWorkout.exercises[0].sets[0]);
  expect(saveState).toHaveBeenCalledOnce();
});
it('recovers just the selected timed set while keeping the other missing set unlogged',()=>{
  const before=mount(false,(workout,profile)=>{
    missingLast(workout,profile);
    const exercise=workout.exercises[0];
    Object.assign(exercise,{exerciseId:'bosu-balance',measure:'seconds',loadRequirement:'none'});
    exercise.sets.push({...exercise.sets[1],id:'third',weight:null,reps:30});
  });
  reviewSets();
  act(()=>document.querySelectorAll('.recovery-set-toggle')[1].click());
  expect(document.querySelectorAll('.recovery-set-fields input')).toHaveLength(1);
  setValue('Seconds','45');click('Finish workout');
  const logged=current.workouts.at(-1);
  expect(logged).toMatchObject({durationSeconds:2400,completedSetCount:2,endedEarly:true});
  expect(logged.exercises[0].sets[1]).toEqual(before.activeWorkout.exercises[0].sets[1]);
  expect(logged.exercises[0].sets[2]).toMatchObject({completed:true,reps:45,completedAt:logged.endedAt});
});
it('does not log unchecked edits and lets invalid selections be undone',()=>{
  const before=mount(false,missingLast);selectSet();setValue('Reps','0');
  expect(button('Finish workout').disabled).toBe(true);
  selectSet();click('Finish workout');
  expect(current.workouts.at(-1).exercises).toEqual(before.activeWorkout.exercises);
  expect(current.workouts.at(-1).endedEarly).toBe(true);
});
it('keeps checked sets on save failure and respects a manual duration on retry',()=>{
  const before=mount(false,missingLast);selectSet();setValue('Reps','6');
  act(()=>document.querySelector('.workout-recovery-adjust summary').click());type('Workout duration in minutes','42');
  saveState.mockReturnValueOnce(false);click('Finish workout');
  expect(current).toEqual(before);
  expect(document.querySelector('.recovery-set-toggle').getAttribute('aria-pressed')).toBe('true');
  click('Finish workout');
  expect(current.workouts).toHaveLength(1);
  const logged=current.workouts[0];
  expect(logged.durationSeconds).toBe(2520);
  expect(logged.exercises[0].sets[1]).toMatchObject({reps:6,completedAt:logged.endedAt});
});
it('continues with the selected sets and excludes the idle gap exactly once',()=>{
  const before=mount(false,missingLast);selectSet();click('Continue workout');
  expect(current.activeWorkout.exercises[0].sets[1]).toMatchObject({completed:true,completedAt:before.activeWorkout.lastMeaningfulWorkoutActivityAt});
  expect(document.querySelector('.workout-recovery-sheet')).toBeNull();
  expect(workoutElapsedSeconds(current.activeWorkout)).toBe(2400);
  expect(current.activeWorkout.unreviewedIdleSince).toBeUndefined();
  expect(saveState).toHaveBeenCalledOnce();
});
it('allows a first forgotten set with a manual duration and handles separate sides',()=>{
  mount(true,(w,p)=>{
    missingLast(w,p);const exercise=w.exercises[0];exercise.sets.shift();
    exercise.loggingMode='per_side';exercise.sets[0].sides={left:{reps:null},right:{reps:null}};
  });
  selectSet();setValue('Left reps','9');setValue('Right reps','8');
  type('Workout duration in minutes','35');click('Finish workout');
  const logged=current.workouts[0];
  expect(logged.durationSeconds).toBe(2100);
  expect(logged.exercises[0].sets[0]).toMatchObject({completed:true,reps:8,sides:{left:{reps:9},right:{reps:8}}});
});
it('opens recovery without a write, leaves all sets intact, and does not allow an edit to erase the gap',()=>{
  const before=mount();expect(document.querySelector('.workout-recovery-sheet h1').textContent).toBe('Still training?');expect(host.querySelector('.workout-header').textContent).toContain('Finish or continue');expect(saveState).not.toHaveBeenCalled();
  const plus=host.querySelector('[aria-label="Increase Weight in kg for set 2"]');act(()=>plus.click());expect(current).toEqual(before);expect(saveState).not.toHaveBeenCalled();
  click('Continue workout');expect(current.activeWorkout.exercises).toEqual(before.activeWorkout.exercises);expect(current.activeWorkout.startedAt).toBe(before.activeWorkout.startedAt);expect(workoutElapsedSeconds(current.activeWorkout)).toBe(2400);expect(current.workouts).toEqual(before.workouts);expect(document.querySelector('.workout-recovery-sheet')).toBeNull();expect(saveState).toHaveBeenCalledOnce();
});
it('finishes with one click and uses saved activity timing without opening a form',()=>{
  const before=mount();expect(document.querySelector('.workout-recovery-sheet input')).toBeNull();click('Finish workout');
  expect(current.activeWorkout).toBeNull();expect(current.workouts.at(-1).durationSeconds).toBe(2400);expect(current.workouts.at(-1).endedAt).toBe(before.activeWorkout.lastMeaningfulWorkoutActivityAt);expect(page).toHaveBeenCalledWith('complete');expect(saveState).toHaveBeenCalledOnce();
});
it('keeps the optional duration and session intact after a failed finish, then retries without a second timestamp field',()=>{
  const before=mount();act(()=>document.querySelector('.workout-recovery-adjust summary').click());type('Workout duration in minutes','41');expect(document.querySelector('input[type="datetime-local"]')).toBeNull();saveState.mockReturnValue(false);click('Finish workout');
  expect(current.activeWorkout).toEqual(before.activeWorkout);expect(document.querySelector('[aria-label="Workout duration in minutes"]').value).toBe('41');expect(document.querySelector('.workout-recovery-sheet').textContent).toContain('Could not save');expect(page).not.toHaveBeenCalled();
  saveState.mockReturnValue(true);click('Finish workout');expect(current.activeWorkout).toBeNull();expect(current.workouts.at(-1).durationSeconds).toBe(2460);expect(current.workouts.at(-1).endedAt).toBe(before.activeWorkout.lastMeaningfulWorkoutActivityAt+60000);expect(page).toHaveBeenCalledWith('complete');
});
it('discards an invalid optional duration and its error when adjustment is closed',()=>{
  mount();act(()=>document.querySelector('.workout-recovery-adjust summary').click());type('Workout duration in minutes','9999');click('Finish workout');expect(document.querySelector('.workout-recovery-sheet [role=alert]').textContent).toContain('time available');
  act(()=>document.querySelector('.workout-recovery-adjust summary').click());expect(document.querySelector('.workout-recovery-sheet [role=alert]')).toBeNull();click('Finish workout');expect(current.workouts.at(-1).durationSeconds).toBe(2400);
});
it('requires an explicit trained duration for legacy sessions with no reliable activity evidence',()=>{
  mount(true);click('Continue workout');expect(document.querySelector('.workout-recovery-sheet [role=alert]').textContent).toContain('time you already trained');type('Workout duration in minutes','35');click('Continue workout');expect(workoutElapsedSeconds(current.activeWorkout)).toBe(2100);
});
it('asks only legacy sessions for a duration before finishing, without inventing an overnight duration',()=>{
  const before=mount(true);click('Finish workout');expect(current.activeWorkout).toEqual(before.activeWorkout);expect(document.querySelector('.workout-recovery-sheet [role=alert]').textContent).toContain('minutes you trained');type('Workout duration in minutes','35');click('Finish workout');expect(current.activeWorkout).toBeNull();expect(current.workouts.at(-1).durationSeconds).toBe(2100);expect(current.workouts.at(-1).workoutDateKey).toBe(before.activeWorkout.workoutDateKey);
});
