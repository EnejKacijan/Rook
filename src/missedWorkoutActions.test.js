import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {blankState,buildProgram,serializeState,deserializeState,completedWorkoutCanResume,workoutPerformedDate,consistencyForCurrentWeek,exerciseName,workoutSetSummary} from './domain.js';
import {missedFlexibleSessions,flexibleSessions,proposeFlexibleWeek,applyFlexibleWeek} from './flexibleWeek.js';
import {skipMissedOccurrence,undoMissedSkip,markMissedWorkoutPerformed,outsideWorkoutExerciseChecklist,saveOutsideWorkoutExercises} from './missedWorkoutActions.js';
import {prepareCompletedWorkoutDeletion} from './deleteCompletedWorkout.js';
import {calendarDayPresentation} from './workoutCalendar.js';
import {workoutVisibleStatus} from './workoutStatusPresentation.js';
import {weeklyTrainingStreak} from './trainingStreak.js';
function fixture(){const s=blankState();Object.assign(s.profile,{goal:'Build muscle',experience:'Intermediate',daysPerWeek:3,availableDays:['Mon','Wed','Fri'],sessionMinutes:60,equipment:['full gym'],environment:'Commercial gym',priorities:['Balanced'],onboardingComplete:true});s.program=buildProgram(s.profile);s.program.trainingBlock.startDate='2026-09-14';s.program.createdAt='2026-09-14T12:00:00';return deserializeState(s);}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-09-18T12:00:00'));});afterEach(()=>vi.useRealTimers());
it('skip and Undo preserve exact same-named occurrence, history and future plan; skipped fact survives reload',()=>{const s=fixture();s.program.days.forEach(d=>d.name='Same');const [a,b]=missedFlexibleSessions(s),before=structuredClone(s),persist=vi.fn(()=>true),r=skipMissedOccurrence(s,a.logicalSessionId,{persist});expect(persist).toHaveBeenCalledTimes(1);expect(s).toEqual(before);expect(r.state.workouts).toEqual(before.workouts);expect(r.state.program).toEqual(before.program);const reload=deserializeState(serializeState(r.state));expect(missedFlexibleSessions(reload).map(x=>x.logicalSessionId)).toEqual([b.logicalSessionId]);expect(flexibleSessions(reload).find(x=>x.logicalSessionId===a.logicalSessionId).status).toBe('skipped');const restored=undoMissedSkip(r.state,r.undo,{persist});expect(missedFlexibleSessions(restored).map(x=>x.logicalSessionId)).toEqual([a.logicalSessionId,b.logicalSessionId]);expect(restored.workouts).toEqual(before.workouts);});
it('uses the exact existing Flexible Week skip result',()=>{const s=fixture(),id=missedFlexibleSessions(s)[0].logicalSessionId;const actual=skipMissedOccurrence(s,id,{persist:()=>true}).state,expected=applyFlexibleWeek(s,proposeFlexibleWeek(s,{mode:'skip',sessionId:id}),{adaptationChoice:'restore'}).state;expect(actual.flexibleWeek.generation).not.toBe(expected.flexibleWeek.generation);expect(actual).toEqual({...expected,flexibleWeek:{...expected.flexibleWeek,generation:actual.flexibleWeek.generation}});});
it('failed writes never publish skip or undo and stale undo cannot replace new history',()=>{const s=fixture(),id=missedFlexibleSessions(s)[0].logicalSessionId,before=structuredClone(s);expect(()=>skipMissedOccurrence(s,id,{persist:()=>false})).toThrow(/still missed/);expect(s).toEqual(before);const r=skipMissedOccurrence(s,id,{persist:()=>true}),after=structuredClone(r.state);expect(()=>undoMissedSkip(r.state,r.undo,{persist:()=>false})).toThrow(/remains skipped/);expect(r.state).toEqual(after);r.state.workouts.push({id:'new',completedAt:'2026-09-18T12:00:00'});const write=vi.fn();expect(()=>undoMissedSkip(r.state,r.undo,{persist:write})).toThrow(/changed/);expect(write).not.toHaveBeenCalled();});
it.each(['active','completed','reserved','moved'])('rejects a no-longer actionable %s source',kind=>{let s=fixture();const a=missedFlexibleSessions(s)[0];if(kind==='active')s.activeWorkout={logicalSessionId:a.logicalSessionId};if(kind==='completed')s.workouts=[{id:'done',logicalSessionId:a.logicalSessionId,completedAt:'2026-09-14T12:00:00'}];if(kind==='reserved')s.todayAdaptation={programDayId:a.workoutId,date:a.scheduledDate,mode:'shorten'};if(kind==='moved')s=applyFlexibleWeek(s,proposeFlexibleWeek(s,{mode:'move',sessionId:a.logicalSessionId,toDate:'2026-09-19'})).state;expect(()=>skipMissedOccurrence(s,a.logicalSessionId,{persist:()=>true})).toThrow(/no longer/);});

it('marks only the selected planned workout as done, with no measured sets or duration', () => {
  const state = fixture();
  const [first, second] = missedFlexibleSessions(state);
  const before = structuredClone(state);
  const changed = markMissedWorkoutPerformed(state, first.logicalSessionId);
  const restored = deserializeState(serializeState(changed), {strict:true});
  const [workout] = restored.workouts;
  expect(workout).toMatchObject({source:'outside-app', status:'completed', exercises:[], logicalSessionId:first.logicalSessionId});
  expect(workoutPerformedDate(workout)).toBe(first.scheduledDate);
  expect(workout.durationSeconds).toBeUndefined();
  expect(workout.startedAt).toBeUndefined();
  expect(completedWorkoutCanResume(restored, workout.id)).toBe(false);
  expect(flexibleSessions(restored).find(item=>item.logicalSessionId===first.logicalSessionId)?.status).toBe('completed');
  expect(missedFlexibleSessions(restored).map(item=>item.logicalSessionId)).toEqual([second.logicalSessionId]);
  expect(() => markMissedWorkoutPerformed(restored, first.logicalSessionId)).toThrow(/no longer/);
  expect(state).toEqual(before);
});

it('keeps moved workout provenance and uses the confirmed destination date', () => {
  vi.setSystemTime(new Date('2026-09-16T12:00:00'));
  const state = fixture();
  const occurrence = flexibleSessions(state).find(item=>item.scheduledDate==='2026-09-16');
  const proposal = proposeFlexibleWeek(state, {mode:'move', sessionId:occurrence.logicalSessionId, toDate:'2026-09-17'});
  expect(proposal.status).toBe('ready');
  const moved = applyFlexibleWeek(state, proposal).state;
  vi.setSystemTime(new Date('2026-09-18T12:00:00'));
  const result = markMissedWorkoutPerformed(moved, occurrence.logicalSessionId);
  expect(result.workouts[0]).toMatchObject({canonicalPlanDate:'2026-09-17', originalScheduledDate:'2026-09-16', flexibleWeekMoved:true});
});

it('can resolve a training-block week using confirmed workouts without modifying plan exercises', () => {
  vi.setSystemTime(new Date('2026-09-20T12:00:00'));
  const state = fixture();
  const missed = missedFlexibleSessions(state);
  expect(missed).toHaveLength(3);
  const done = missed.reduce((current,item)=>markMissedWorkoutPerformed(current,item.logicalSessionId),state);
  expect(done.program.trainingBlock.currentWeek).toBe(2);
  expect(done.program.days).toEqual(state.program.days);
  expect(state.program.trainingBlock.currentWeek).toBe(1);
  expect(done.workouts.every(workout=>workout.exercises.length===0)).toBe(true);
  const last = done.workouts.at(-1);
  const corrected = deserializeState(serializeState(prepareCompletedWorkoutDeletion(done,last.id)),{strict:true});
  expect(corrected.workouts).not.toContainEqual(last);
  const remarked = markMissedWorkoutPerformed(corrected,last.logicalSessionId);
  expect(remarked.workouts.at(-1).trainingBlock).toEqual(last.trainingBlock);
  expect(remarked.program.trainingBlock.currentWeek).toBe(2);
});

it('counts one completion if sync also brings in a workout log for that occurrence', () => {
  const state = fixture();
  const [first] = missedFlexibleSessions(state);
  const confirmed = markMissedWorkoutPerformed(state,first.logicalSessionId);
  const manual = confirmed.workouts[0];
  const logged = {...manual,id:'synced-workout',source:undefined,exercises:[{sets:[{completed:true,reps:8}]}]};
  const synced = {...confirmed,workouts:[manual,logged]};
  expect(consistencyForCurrentWeek(synced)).toEqual({completed:1,planned:3});
  expect(calendarDayPresentation(synced,[first.scheduledDate])[first.scheduledDate].counts.completed).toBe(1);
});

it('stores checked exercises separately from logs, including after the plan is edited and reloaded', () => {
  const state = fixture();
  const [first] = missedFlexibleSessions(state);
  const marked = markMissedWorkoutPerformed(state,first.logicalSessionId);
  const workout = marked.workouts[0];
  const checklist = outsideWorkoutExerciseChecklist(marked,workout);
  expect(checklist).toEqual({names:first.workout.exercises.map(exerciseName)});
  expect(workoutVisibleStatus({workout})).toBe('Completed outside ROOK');
  const unrelatedPlan = {...marked,program:structuredClone(marked.program)};
  unrelatedPlan.program.days.find(day=>day.id===first.workoutId).exercises[0].importedName = 'Renamed in the plan';
  const completed = checklist.names.map((_,index)=>index!==1);
  const result = saveOutsideWorkoutExercises(unrelatedPlan,workout.id,checklist,completed);
  const reloaded = deserializeState(serializeState(result),{strict:true});
  const saved = reloaded.workouts[0];
  expect(outsideWorkoutExerciseChecklist(reloaded,saved)).toEqual({names:checklist.names,completed});
  expect(workoutVisibleStatus({workout:saved})).toBe(`Completed outside ROOK · ${completed.length-1} of ${completed.length} exercises`);
  expect(workoutSetSummary(saved).completed).toBe(0);
  expect(weeklyTrainingStreak(reloaded).workoutsThisWeek).toBe(1);
  expect(result.program).toBe(unrelatedPlan.program);
  expect(()=>saveOutsideWorkoutExercises(result,workout.id,checklist,completed)).toThrow(/changed/);
});

it('can review an existing outside completion with no checklist from its exact occurrence', () => {
  const state = fixture();
  const [first] = missedFlexibleSessions(state);
  const marked = markMissedWorkoutPerformed(state,first.logicalSessionId);
  const workout = marked.workouts[0];
  delete workout.outsideExerciseChecklist;
  const checklist = outsideWorkoutExerciseChecklist(marked,workout);
  expect(checklist.names).toEqual(first.workout.exercises.map(exerciseName));
  const result = saveOutsideWorkoutExercises(marked,workout.id,checklist,checklist.names.map(()=>true));
  expect(result.workouts[0].outsideExerciseChecklist.completed.every(Boolean)).toBe(true);
  expect(outsideWorkoutExerciseChecklist(marked,{...workout,workoutDateKey:'2026-09-11'})).toBeNull();
});
