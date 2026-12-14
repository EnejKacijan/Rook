// @vitest-environment jsdom
import React,{act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {ActiveWorkout,Detail} from './App.jsx';
import {createReturningUserFixture} from './demoFixture.js';
import {startWorkout,serializeState,deserializeState} from './domain.js';
import * as domain from './domain.js';
import {warmupSteps} from './warmupSession.js';

let host,root,current;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
beforeEach(()=>{
 vi.useFakeTimers();vi.stubGlobal('matchMedia',()=>({matches:true,addEventListener(){},removeEventListener(){}}));
 vi.stubGlobal('scrollTo',()=>{});HTMLElement.prototype.scrollTo=()=>{};HTMLElement.prototype.getAnimations=()=>[];
 host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(()=>{act(()=>root.unmount());host.remove();vi.restoreAllMocks();vi.useRealTimers();vi.unstubAllGlobals();});
const make=()=>{const state=createReturningUserFixture(0);state.profile.showExerciseImages=false;
 state.activeWorkout=startWorkout(state,state.program.days[0]);state.activeWorkout.exercises=state.activeWorkout.exercises.slice(0,3);return state;};
function mount(initial){function Harness(){const [state,setState]=useState(initial),[detail,setDetail]=useState(null);
 current=state;const update=operation=>setState(previous=>operation(structuredClone(previous)));
 return <><ActiveWorkout state={state} update={update} setPage={()=>{}} setDetail={setDetail}/>
  {detail&&<Detail detail={detail} state={state} update={update} close={()=>setDetail(null)} setDetail={setDetail} setPage={()=>{}}/>}</>;
 }act(()=>root.render(<Harness/>));}
const open=()=>act(()=>host.querySelector('button[aria-label="Exercise options"]').click());
const action=label=>[...host.querySelectorAll('.active-exercise-options-sheet button')].find(button=>button.textContent.trim()===label);
function finishWarmup(active) {
 const stage=active.warmup.stages.find(item=>item.exerciseIndex===0);
 for(const {item} of warmupSteps(stage))item.completed=true;
 stage.completed=true;
 return stage;
}

it('moves the first exercise after its warm-up, preserving the checked ramps and the plan',()=>{
 const initial=make(),first=initial.activeWorkout.exercises[0].id,second=initial.activeWorkout.exercises[1].id,plan=structuredClone(initial.program);
 const warmup=finishWarmup(initial.activeWorkout);
 const completedRamps=warmup.rampUpSets.flatMap(entry=>entry.sets);
 expect(completedRamps.length).toBeGreaterThan(0);
 mount(initial);open();expect(action('Move to Up Next').disabled).toBe(false);
 act(()=>action('Move to Up Next').click());
 expect(current.activeWorkout.exercises.map(entry=>entry.id).slice(0,2)).toEqual([second,first]);
 expect(current.activeWorkout.exercises[current.activeWorkout.exerciseIndex].id).toBe(second);
 expect(current.program).toEqual(plan);
 const restored=deserializeState(serializeState(current),{strict:true}).activeWorkout;
 expect(restored.exercises[1].id).toBe(first);
 expect(restored.warmup.stages.find(stage=>stage.exerciseIndex===0).general.every(item=>item.completed)).toBe(true);
 expect(restored.warmup.stages.find(stage=>stage.exerciseInstanceId===first).rampUpSets.flatMap(entry=>entry.sets)).toEqual(completedRamps);
});

it('removes the first exercise after its warm-up and Undo restores both the exercise and the warm-up',()=>{
 const initial=make(),first=initial.activeWorkout.exercises[0].id,second=initial.activeWorkout.exercises[1].id,plan=structuredClone(initial.program);
 const warmup=finishWarmup(initial.activeWorkout);
 mount(initial);open();expect(action('Remove from this workout').disabled).toBe(false);
 act(()=>action('Remove from this workout').click());
 expect(current.activeWorkout.exercises[0].id).toBe(second);
 expect(current.activeWorkout.removedUpNextExercises[0].id).toBe(first);
 expect(current.program).toEqual(plan);
 act(()=>[...host.querySelectorAll('button')].find(button=>button.textContent.trim()==='Undo').click());
 expect(current.activeWorkout.exercises[0].id).toBe(first);
 expect(current.activeWorkout.exerciseIndex).toBe(0);
 expect(current.activeWorkout.warmup.stages.find(stage=>stage.exerciseInstanceId===first)).toEqual(warmup);
});

it('explains disabled move and removal after a set has actually been logged',()=>{
 const initial=make();initial.activeWorkout.exercises[0].sets[0].completed=true;
 mount(initial);open();expect(action('Move to Up Next').disabled).toBe(true);
 expect(action('Remove from this workout').disabled).toBe(true);
 expect(host.querySelector('.active-exercise-options-sheet').textContent).toContain('locked after working sets have been logged');
});
it.each(['planned','extra'])('%s prepared values remain movable and removable, with exact Undo',kind=>{
 const initial=make();if(kind==='extra'){initial.activeWorkout.source='freestyle';initial.activeWorkout.planWorkoutOrigin={programId:initial.program.id,dayId:initial.program.days[0].id};}
 const exercise=initial.activeWorkout.exercises[0],id=exercise.id;
 Object.assign(exercise.sets[0],{weight:20,reps:8,touched:true,weightEntryMode:'history'});
 const before=structuredClone(exercise),plan=structuredClone(initial.program);
 mount(initial);open();expect(action('Move to Up Next').disabled).toBe(false);
 expect(action('Remove from this workout').disabled).toBe(false);
 act(()=>action('Remove from this workout').click());
 expect(current.activeWorkout.exercises.some(entry=>entry.id===id)).toBe(false);
 act(()=>[...host.querySelectorAll('button')].find(button=>button.textContent.trim()==='Undo').click());
 expect(current.activeWorkout.exercises[0]).toEqual(before);expect(current.program).toEqual(plan);
 open();act(()=>action('Move to Up Next').click());
 expect(current.activeWorkout.exercises[1]).toEqual(before);
 expect(deserializeState(serializeState(current),{strict:true}).activeWorkout.exercises[1]).toEqual(before);
});
it('a failed current-exercise write leaves the session and menu unchanged',()=>{
 const initial=make(),before=structuredClone(initial.activeWorkout);
 vi.spyOn(domain,'saveState').mockReturnValue(false);mount(initial);open();
 act(()=>action('Remove from this workout').click());
 expect(current.activeWorkout).toEqual(before);
 expect(host.querySelector('.active-exercise-options-sheet [role="alert"]')?.textContent).toContain('Could not save');
 expect(action('Remove from this workout')).toBeTruthy();
 expect(host.querySelector('.exercise-remove-undo')).toBeNull();
});
