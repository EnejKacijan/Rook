import React,{act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {ActiveWorkout,Detail} from './App.jsx';
import {createReturningUserFixture} from './demoFixture.js';
import {startWorkout,serializeState,deserializeState} from './domain.js';
import {createTrainingBlock,prescribeTrainingBlockWorkout} from './trainingBlocks.js';
import {nextWorkoutAdvice} from './nextWorkoutAdvice.js';
import {prepareProgressionApply} from './progressionApply.js';
import {forgetStorageSession} from './localStateStorage.js';

let root,host,current;
beforeEach(()=>{
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-25T12:00:00'));sessionStorage.clear();localStorage.clear();forgetStorageSession();
  vi.stubGlobal('matchMedia',()=>({matches:true,addEventListener(){},removeEventListener(){}}));
  vi.stubGlobal('requestAnimationFrame',fn=>setTimeout(fn,0));vi.stubGlobal('cancelAnimationFrame',clearTimeout);
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  HTMLElement.prototype.scrollTo=()=>{};HTMLElement.prototype.scrollIntoView=()=>{};vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(()=>{act(()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});
function fixture(week,{legacy=false,afterDeload=false}={}){
  const state=createReturningUserFixture(0);Object.assign(state.profile,{showExerciseImages:false,restTimerEnabled:false,recommendedWarmupsEnabled:false,rampUpSetsEnabled:false,rirEnabled:true,showProgressionTips:true});
  state.profile.increments=Object.fromEntries(Object.keys(state.profile.increments).map(key=>[key,2.5]));
  const day=state.program.days[0],entry=day.exercises[0],first=entry.sets[0];
  Object.assign(entry,{repMin:6,repMax:10,targetRir:2,defaultIncrement:2.5,programmingRole:'main'});entry.sets=[1,2,3].map(i=>({...first,id:'target-'+i,reps:6,weight:null,completed:false,rir:null}));
  state.program.trainingBlock=createTrainingBlock(state.program,{totalWeeks:4,startDate:'2026-11-02'});
  for(const prior of afterDeload?[1,4]:Array.from({length:week-1},(_,i)=>i+1)){
    state.program.trainingBlock.currentWeek=prior;const workout=prescribeTrainingBlockWorkout(state,day);
    workout.id='history-'+prior;workout.programDayId=day.id;workout.completedAt=new Date(Date.UTC(2026,10,2+7*(prior-1),12)).toISOString();
    for(const exercise of workout.exercises){if(legacy)delete exercise.blockPrescription;for(const set of exercise.sets)Object.assign(set,{completed:true,weight:prior===4?20:50,reps:exercise.repMax,rir:exercise.targetRir});}
    state.workouts.push(workout);
  }
  state.program.trainingBlock.currentWeek=week;state.activeWorkout=startWorkout(state,prescribeTrainingBlockWorkout(state,day));return state;
}
function mount(state){function Harness(){const[value,setValue]=useState(state);current=value;return <ActiveWorkout state={value} update={operation=>setValue(old=>operation(old))} setPage={()=>{}} setDetail={()=>{}}/>;}act(()=>root.render(<Harness/>));}

it('shows a usable next step across legacy weekly target changes in the real logger',()=>{
  const state=fixture(2,{legacy:true}),history=structuredClone(state.workouts);mount(state);
  expect(host.querySelector('.exercise-meta').textContent).toContain('7–11');expect(host.querySelector('.recommendation').textContent).toContain('Build reps first');
  expect(current.workouts).toEqual(history);
});
it('shows confirmation guidance instead of hiding advice after a planned RIR transition',()=>{
  mount(fixture(3,{legacy:true}));expect(host.querySelector('.recommendation').textContent).toContain('Repeat to confirm');
  expect(host.querySelector('.progression-apply-action')).toBeNull();
});
it('offers a lighter deload load and applies it explicitly to the reduced set target, with Undo',()=>{
  const state=fixture(4),history=structuredClone(state.workouts);
  mount(state);expect(host.textContent).toContain('Deload · recovery session');
  expect(host.querySelector('.exercise-meta').textContent).toContain('2 × 6–10');
  const tip=()=>host.querySelector('.recommendation');
  expect(tip().textContent).toContain('Planned deload');
  expect(tip().textContent).toContain('Recommended · 45 kg · 6 reps · 4 RIR');
  expect(current.activeWorkout.exercises[0].sets.map(set=>set.weight)).toEqual([50,50]);
  act(()=>tip().querySelector('.progression-apply-action button').click());
  const sets=current.activeWorkout.exercises[0].sets;
  expect(sets.map(({weight,reps,rir,completed})=>[weight,reps,rir,completed])).toEqual([[45,6,null,false],[45,6,null,false]]);
  expect(tip().textContent).toContain('Applied to this workout');
  expect(current.workouts).toEqual(history);
  expect(deserializeState(serializeState(current),{strict:true}).activeWorkout.exercises[0].sets[0].weight).toBe(45);
  act(()=>[...host.querySelectorAll('button')].find(button=>button.textContent.trim()==='Undo').click());
  expect(current.activeWorkout.exercises[0].sets.map(set=>set.weight)).toEqual([50,50]);
});

it('uses normal slot evidence even when a prior deload or another workout has a different load',()=>{
  const state=fixture(4),active=state.activeWorkout,exercise=active.exercises[0];
  const normal=state.workouts.at(-1),other=structuredClone(normal),deload=structuredClone(normal);
  other.id='other-slot';other.programDayId=state.program.days[1].id;other.completedAt='2026-11-20T12:00:00Z';other.exercises[0].sets.forEach(set=>set.weight=80);
  deload.id='earlier-recovery';deload.trainingBlock.plannedDeload=true;deload.completedAt='2026-11-22T12:00:00Z';deload.exercises[0].sets.forEach(set=>set.weight=35);
  state.workouts.push(other,deload);
  const advice=nextWorkoutAdvice(exercise,state.workouts,state.profile,state);
  expect(advice.deloadSuggestion).toMatchObject({field:'weight',value:45,reference:50});
  exercise.sets[0].completed=true;
  Object.assign(exercise.sets[1],{weight:40,weightEntryMode:'manual',weightProvenance:'explicit'});
  expect(prepareProgressionApply(state,{sessionId:active.id,exerciseId:exercise.id,advice,units:state.profile.units}).state).toBe(state);
  state.workouts=[];
  expect(nextWorkoutAdvice(exercise,[],state.profile,state).deloadSuggestion).toBeUndefined();
});

it('offers an easier timed hold for an unloaded exercise and can apply it without assigning weight',()=>{
  const state=fixture(4),active=state.activeWorkout,exercise=active.exercises[0];
  const setup={exerciseId:'plank',loadRequirement:'none',measure:'seconds',repMin:40,repMax:40,targetRir:null};
  Object.assign(state.program.days[0].exercises[0],setup);
  Object.assign(exercise,setup);
  exercise.sets.forEach(set=>Object.assign(set,{weight:null,reps:40}));
  for(const session of state.workouts){
    Object.assign(session.exercises[0],setup);
    session.exercises[0].sets.forEach(set=>Object.assign(set,{weight:null,reps:40}));
  }
  const advice=nextWorkoutAdvice(exercise,state.workouts,state.profile,state);
  expect(advice.deloadSuggestion).toMatchObject({field:'reps',value:32});
  const result=prepareProgressionApply(state,{sessionId:active.id,exerciseId:exercise.id,advice,units:state.profile.units});
  expect(result.state.activeWorkout.exercises[0].sets.map(set=>[set.weight,set.reps])).toEqual([[null,32],[null,32]]);
});
it('shows the last normal load for the same planned workout after deload',()=>{
  mount(fixture(1,{afterDeload:true}));
  expect(host.querySelector('.exercise-history-meta').textContent).toBe('Last in Upper A · 50 kg');
  expect(current.activeWorkout.exercises[0].sets[0].weight).toBe(50);expect(host.textContent).not.toContain('Review the load');
});
it('keeps deload in exercise history while the normal strength trend skips it',()=>{
  const state=fixture(1,{afterDeload:true}),exercise=state.activeWorkout.exercises[0];
  act(()=>root.render(<Detail detail={{exercise}} state={state} update={()=>{}} close={()=>{}} setDetail={()=>{}}/>));
  expect(host.querySelector('.exercise-performance-history').textContent).toContain('Deload');
  expect(host.querySelectorAll('.exercise-performance-history .list-row')).toHaveLength(2);
  expect(host.querySelector('.exercise-e1rm-trend svg[aria-label]').getAttribute('aria-label')).toContain('Baseline · One session recorded');
});
it('revalidates a formerly valid increase if the active workout switches to deload',()=>{
  const state=fixture(3),exercise=state.activeWorkout.exercises[0];
  const last=structuredClone(state.workouts.at(-1));last.id='same-target-again';last.completedAt='2026-11-18T12:00:00';state.workouts.push(last);
  const advice=nextWorkoutAdvice(exercise,state.workouts,state.profile,state);expect(advice.weight).toBe(52.5);
  state.activeWorkout.trainingBlock.plannedDeload=true;const before=structuredClone(state);
  expect(()=>prepareProgressionApply(state,{sessionId:state.activeWorkout.id,exerciseId:exercise.id,advice,units:state.profile.units})).toThrow('suggestion changed');
  expect(state).toEqual(before);
});
