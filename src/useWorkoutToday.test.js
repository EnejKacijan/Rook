import {it,expect,beforeEach,afterEach,vi} from 'vitest';
import {createReturningUserFixture} from './demoFixture.js';
import {isoDay,deserializeState,serializeState,adaptedTemplateForToday,startWorkout,completeWorkout,plannedWorkoutForDate} from './domain.js';
import {applyFlexibleWeek,createFlexibleWeekPlanner,flexibleSessions,proposeFlexibleWeek} from './flexibleWeek.js';
import {proposeWorkoutToday,applyWorkoutToday,cancelRepeatedWorkout,canUseWorkoutToday,additionalRepeatForDate,removeAdditionalRepeat} from './useWorkoutToday.js';
import {buildBackupArchive,parseBackupArchive} from './backup.js';
import {cancelActiveWorkout} from './workoutCancellation.js';
import {calendarDayPresentation} from './workoutCalendar.js';
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-09-17T12:00:00'));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
function fixture(){const s=deserializeState(createReturningUserFixture(2));s.program.trainingBlock.startDate='2026-09-01';s.workouts=[];s.todayAdaptation=null;return s;}
const monday=s=>flexibleSessions(s).find(i=>i.originalDate==='2026-09-14');
function completed(s){
 const now=new Date(),item=monday(s);s.selectedDate=item.scheduledDate;
 try{
  vi.setSystemTime(new Date('2026-09-14T10:00:00'));
  s.activeWorkout=startWorkout(s,{...item.workout,logicalSessionId:item.logicalSessionId});
  for(const e of s.activeWorkout.exercises)for(const set of e.sets){set.completed=true;set.reps=8;set.weight=20;}
  vi.setSystemTime(new Date('2026-09-14T10:45:00'));
  return completeWorkout(s);
 }finally{vi.setSystemTime(now);}
}
const apply=(s,p)=>applyWorkoutToday(s,p,{persist:()=>true});
it('Train Today uses the canonical swap, preserves occurrence provenance, and logs only on the performed day',()=>{
 const s=fixture(),source=flexibleSessions(s).find(item=>item.scheduledDate==='2026-09-21'),request={sessionId:source.logicalSessionId,swap:true};
 const p=proposeWorkoutToday(s,request);expect(p.kind).toBe('swap');
 const canonical=proposeFlexibleWeek(s,{mode:'swap',sessionId:source.logicalSessionId,otherSessionId:p.displaced.logicalSessionId});
 expect(p.swapProposal).toEqual(canonical);
 const next=deserializeState(serializeState(apply(s,p)));expect(next.selectedDate).toBe(isoDay());expect(next.program).toEqual(s.program);expect(next.workouts).toEqual(s.workouts);
 expect(plannedWorkoutForDate(next,isoDay()).logicalSessionId).toBe(source.logicalSessionId);
 expect(plannedWorkoutForDate(next,source.scheduledDate).logicalSessionId).toBe(p.displaced.logicalSessionId);
 for(const id of [source.logicalSessionId,p.displaced.logicalSessionId])expect(flexibleSessions(next).filter(item=>item.logicalSessionId===id)).toHaveLength(1);
 next.activeWorkout=startWorkout(next,adaptedTemplateForToday(next));expect(next.activeWorkout.originalScheduledDate).toBe(source.originalDate);expect(next.activeWorkout.workoutDateKey).toBe(isoDay());
 next.activeWorkout.exercises[0].sets[0].completed=true;next.activeWorkout.exercises[0].sets[0].reps=8;
 const resumed=deserializeState(serializeState(next));expect(resumed.activeWorkout).toEqual(next.activeWorkout);
 const done=completeWorkout(resumed);expect(done.workouts).toHaveLength(1);expect(done.workouts[0].logicalSessionId).toBe(source.logicalSessionId);expect(done.workouts[0].originalScheduledDate).toBe(source.originalDate);expect(done.workouts[0].workoutDateKey).toBe('2026-09-17');
});
it('swap targets the current source slot even when its original date differs, without duplicating occurrences',()=>{
 const s=fixture(),source=flexibleSessions(s).find(item=>item.scheduledDate==='2026-09-21');
 const moved=applyFlexibleWeek(s,proposeFlexibleWeek(s,{mode:'move',sessionId:source.logicalSessionId,toDate:'2026-09-18'})).state;
 const p=proposeWorkoutToday(moved,{sessionId:source.logicalSessionId,swap:true}),next=apply(moved,p);
 expect(p.swapProposal.changes.find(c=>c.logicalSessionId===p.displaced.logicalSessionId).toDate).toBe('2026-09-18');
 expect(next.flexibleWeek.sessions[source.logicalSessionId].originalDate).toBe('2026-09-21');expect(next.flexibleWeek.sessions[p.displaced.logicalSessionId].scheduledDate).toBe('2026-09-18');
});
it('keeps a valid swap available even when every candidate relocation date is occupied',()=>{
 const s=fixture(),base=s.program.days[0];s.program.days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((weekday,index)=>({...structuredClone(base),id:`daily-${index}`,weekday,optional:false}));
 const source=flexibleSessions(s).find(item=>item.scheduledDate==='2026-09-18'),request={sessionId:source.logicalSessionId};
 const p=proposeWorkoutToday(s,request);expect(p.dates).toEqual([]);expect(p.swapProposal.status).toBe('ready');expect(canUseWorkoutToday(s,request)).toBe(true);expect(proposeWorkoutToday(s,{...request,swap:true}).kind).toBe('swap');
});
it('swap revalidates persistence, active guards, stale state and double application',()=>{
 const s=fixture(),source=flexibleSessions(s).find(item=>item.scheduledDate==='2026-09-21'),request={sessionId:source.logicalSessionId,swap:true},p=proposeWorkoutToday(s,request),before=serializeState(s);
 expect(()=>applyWorkoutToday(s,p,{persist:()=>false})).toThrow(/previous schedule/);expect(serializeState(s)).toBe(before);
 expect(()=>apply({...s,activeWorkout:{id:'active'}},p)).toThrow(/changed/);expect(()=>apply(apply(s,p),p)).toThrow(/changed/);
});
it('stops menu eligibility at the first valid destination while the real proposal retains all dates',()=>{
 const s=completed(fixture()),request={workoutId:s.workouts[0].id};
 // With a separate strength workout already scheduled, relocation remains the only option.
 s.optionalSessions.push({id:'extra',date:isoDay(),kind:'Strength',status:'planned',workout:{exercises:[]}});
 const before=serializeState(s);
 const planner=createFlexibleWeekPlanner(s),validate=vi.spyOn(planner,'check');
 const proposal=proposeWorkoutToday(s,request,isoDay(),{planner});expect(proposal.status).toBe('choose-date');expect(proposal.dates.length).toBeGreaterThan(1);
 const fullChecks=validate.mock.calls.length;expect(fullChecks).toBe(13);validate.mockClear();
 expect(canUseWorkoutToday(s,request,isoDay(),planner)).toBe(true);expect(validate.mock.calls.length).toBeLessThan(fullChecks);
 expect(validate.mock.calls.at(-1)[0].toDate).toBe(proposal.dates[0]);
 expect(serializeState(s)).toBe(before);expect(proposeWorkoutToday(s,request)).toEqual(proposal);
});
it.each(['unchanged','activeWorkout','activeOptionalSession','todayAdaptation','completed-block','missing-record','no-exercises'])('menu eligibility agrees with canonical proposal for %s',guard=>{
 const s=completed(fixture()),requests=[{workoutId:s.workouts[0].id},{sessionId:flexibleSessions(s).find(item=>item.status==='missed').logicalSessionId}];
 if(['activeWorkout','activeOptionalSession','todayAdaptation'].includes(guard))s[guard]={id:'busy'};
 if(guard==='completed-block')s.program.trainingBlock.completed=true;
 if(guard==='missing-record')requests[0].workoutId='missing';
 if(guard==='no-exercises')s.workouts[0].exercises=[];
 const before=serializeState(s);
 for(const request of requests)expect(canUseWorkoutToday(s,request)).toBe(['ready','choose-date'].includes(proposeWorkoutToday(s,request).status));
 expect(serializeState(s)).toBe(before);
});
it('requires explicit displacement date then moves the exact Monday occurrence to Thursday without changing plan',()=>{
 const s=fixture(),before=structuredClone(s),request={sessionId:monday(s).logicalSessionId};
 const choose=proposeWorkoutToday(s,request);expect(choose.status).toBe('choose-date');expect(s).toEqual(before);
 const p=proposeWorkoutToday(s,{...request,displacedToDate:'2026-09-18'});expect(p.status).toBe('ready');
 const next=deserializeState(serializeState(apply(s,p)));expect(next.program).toEqual(s.program);expect(next.workouts).toEqual([]);
 expect(plannedWorkoutForDate(next,'2026-09-17').logicalSessionId).toBe(request.sessionId);
 expect(plannedWorkoutForDate(next,'2026-09-18').id).toBe(choose.displaced.workoutId);
 expect(plannedWorkoutForDate(next,'2026-09-14')).toBeNull();
 next.activeWorkout=startWorkout(next,adaptedTemplateForToday(next));for(const e of next.activeWorkout.exercises)for(const set of e.sets)set.completed=true;
 const done=completeWorkout(next);expect(done.workouts).toHaveLength(1);expect(done.workouts[0].logicalSessionId).toBe(request.sessionId);
 expect(flexibleSessions(done).find(i=>i.logicalSessionId===choose.displaced.logicalSessionId).status).toBe('planned');
});
it('repeats completed Monday with new identity, blank actuals and unchanged original history and plan',()=>{
 const s=completed(fixture()),record=s.workouts[0],plan=structuredClone(s.program),history=structuredClone(s.workouts);
 const p=proposeWorkoutToday(s,{workoutId:record.id,displacedToDate:'2026-09-18'});expect(p.kind).toBe('repeat');
 expect(p.sourceDate).toBe('2026-09-14');expect(record.durationSeconds).toBe(45*60);
 const next=deserializeState(serializeState(apply(s,p)));const template=adaptedTemplateForToday(next);expect(template.id).not.toBe(record.programDayId);
 next.activeWorkout=startWorkout(next,template);expect(next.activeWorkout.repeatedFromWorkoutId).toBe(record.id);
 expect(next.activeWorkout.exercises.flatMap(e=>e.sets).every(s=>!s.completed && s.rir==null)).toBe(true);
 for(const e of next.activeWorkout.exercises)for(const set of e.sets)set.completed=true;
 const done=completeWorkout(next);expect(done.workouts).toHaveLength(2);expect(done.workouts[0]).toEqual(history[0]);expect(done.program).toEqual(plan);expect(done.todayAdaptation).toBeNull();
 expect(deserializeState(serializeState(done)).workouts).toHaveLength(2);
});
it('allows completed today while preserving that history',()=>{
 const s=fixture(),today=flexibleSessions(s).find(i=>i.scheduledDate===isoDay());
 s.selectedDate=isoDay();s.activeWorkout=startWorkout(s,{...today.workout,logicalSessionId:today.logicalSessionId});for(const e of s.activeWorkout.exercises)for(const set of e.sets)set.completed=true;
 const done=completeWorkout(s),p=proposeWorkoutToday(done,{sessionId:monday(done).logicalSessionId});expect(p.status).toBe('ready');const next=apply(done,p);expect(next.workouts).toEqual(done.workouts);expect(adaptedTemplateForToday(next).logicalSessionId).toBe(p.request.sessionId);
});
it('supports rest day and uses IDs even with identical names',()=>{
 const s=fixture();for(const day of s.program.days)day.name='Upper';vi.setSystemTime(new Date('2026-09-18T12:00:00'));
 const request={sessionId:monday(s).logicalSessionId},p=proposeWorkoutToday(s,request);expect(p.status).toBe('ready');expect(p.displaced).toBeUndefined();expect(adaptedTemplateForToday(apply(s,p)).logicalSessionId).toBe(request.sessionId);
});
it('rejects past displacement, active/pending guards, stale and double apply; failed write leaves source intact',()=>{
 const s=fixture(),request={sessionId:monday(s).logicalSessionId,displacedToDate:'2026-09-18'},original=structuredClone(s),p=proposeWorkoutToday(s,request);
 expect(proposeWorkoutToday(s,{...request,displacedToDate:'2026-09-14'}).status).toBe('conflict');
 for(const key of ['activeWorkout','activeOptionalSession','todayAdaptation'])expect(proposeWorkoutToday({...s,[key]:{id:'pending'}},request).status).toBe('conflict');
 expect(()=>applyWorkoutToday(s,p,{persist:()=>false})).toThrow(/previous schedule/);expect(s).toEqual(original);
 expect(()=>apply(apply(s,p),p)).toThrow(/changed/);expect(()=>apply({...s,workouts:[{id:'changed'}]},p)).toThrow(/changed/);
});
it('cancels a repeated workout before and after Start without changing history or the displaced session',()=>{
 const s=completed(fixture()),p=proposeWorkoutToday(s,{workoutId:s.workouts[0].id,displacedToDate:'2026-09-18'}),pending=apply(s,p);
 for(const started of [false,true]){
  const next=deserializeState(serializeState(pending));if(started)next.activeWorkout=startWorkout(next,adaptedTemplateForToday(next));
  expect(()=>cancelRepeatedWorkout(next,{persist:()=>false})).toThrow(/unchanged/);
  const cancelled=cancelRepeatedWorkout(next,{persist:()=>true});expect(cancelled.todayAdaptation).toBeNull();expect(cancelled.activeWorkout).toBeNull();expect(cancelled.workouts).toEqual(s.workouts);expect(cancelled.program).toEqual(s.program);expect(plannedWorkoutForDate(cancelled,'2026-09-18')).not.toBeNull();
 }
 pending.activeWorkout=startWorkout(pending,adaptedTemplateForToday(pending));pending.activeWorkout.exercises[0].sets[0].completed=true;
 expect(()=>cancelRepeatedWorkout(pending,{persist:()=>true})).toThrow(/logged sets/);
});
it('starts the moved plan workout after an unstarted repeat has expired',()=>{
 const s=completed(fixture()),request={workoutId:s.workouts[0].id,displacedToDate:'2026-09-18'};
 const pending=apply(s,proposeWorkoutToday(s,request)),repeat=adaptedTemplateForToday(pending);
 const activeRepeat=startWorkout(pending,repeat);
 vi.setSystemTime(new Date('2026-09-18T12:00:00'));
 const restored=deserializeState(serializeState({...pending,selectedDate:isoDay()}));
 const scheduled=adaptedTemplateForToday(restored),before=serializeState(restored);
 expect(scheduled.logicalSessionId).toBeTruthy();
 expect(startWorkout(restored,scheduled)).toMatchObject({
  canonicalPlanDate:'2026-09-18',originalScheduledDate:'2026-09-17',
  logicalSessionId:scheduled.logicalSessionId,workoutDateKey:'2026-09-18',
 });
 expect(serializeState(restored)).toBe(before);
 expect(()=>startWorkout(restored,repeat)).toThrow('scheduled for another day');
 expect(()=>startWorkout({...restored,activeWorkout:activeRepeat},scheduled)).toThrow('Finish or cancel');
});
it('applies both moves with an advancing clock rather than relying on identical timestamps',()=>{
 const s=fixture(),request={sessionId:monday(s).logicalSessionId,displacedToDate:'2026-09-18'},p=proposeWorkoutToday(s,request);
 vi.useRealTimers();const NativeDate=Date;let tick=0;const base=new NativeDate('2026-09-17T12:00:00').getTime();
 vi.stubGlobal('Date',class extends NativeDate{constructor(...args){super(...(args.length?args:[base+tick++]));}static now(){return base+tick++;}});
 const next=apply(s,p);expect(adaptedTemplateForToday(next).logicalSessionId).toBe(request.sessionId);expect(plannedWorkoutForDate(next,'2026-09-18')).not.toBeNull();
});
it('keeps two same-title occurrences from different weeks distinct after completion, move and backup',async()=>{
 let s=fixture();const earlier=flexibleSessions(s).find(i=>i.originalDate==='2026-09-07');const current=monday(s);
 s=apply(s,proposeWorkoutToday(s,{sessionId:earlier.logicalSessionId,displacedToDate:'2026-09-18'}));
 s.activeWorkout=startWorkout(s,adaptedTemplateForToday(s));for(const e of s.activeWorkout.exercises)for(const set of e.sets){set.completed=true;set.reps=8;}
 s=completeWorkout(s);const history=structuredClone(s.workouts);
 const p=proposeWorkoutToday(s,{sessionId:current.logicalSessionId});expect(p.status).toBe('ready');
 const next=apply(s,p);expect(adaptedTemplateForToday(next).logicalSessionId).toBe(current.logicalSessionId);expect(next.workouts).toEqual(history);
 const restored=(await parseBackupArchive((await buildBackupArchive(next,[])).bytes)).state;
 expect(adaptedTemplateForToday(restored).logicalSessionId).toBe(current.logicalSessionId);expect(restored.workouts).toEqual(history);
});

it.each([false, true])('keeps the repeat and planned workout independent in either order (repeat first=%s)', repeatFirst => {
 const state = completed(fixture());
 const today = isoDay();
 const record = state.workouts[0];
 const planned = flexibleSessions(state).find(item=>item.scheduledDate===today);
 const request = {workoutId:record.id};
 const choice = proposeWorkoutToday(state, request);
 expect(choice).toMatchObject({status:'choose-date', canKeepBoth:true});
 expect(choice.dates.length).toBeGreaterThan(0);
 const proposal = proposeWorkoutToday(state, {...request, keepBoth:true});
 expect(() => applyWorkoutToday(state, proposal, {persist:()=>false})).toThrow(/save the schedule/);
 let next = deserializeState(serializeState(apply(state, proposal)));
 const repeat = additionalRepeatForDate(next, today);
 expect(repeat.repeatedFromWorkoutId).toBe(record.id);
 expect(repeat.id).not.toBe(planned.workoutId);
 expect(adaptedTemplateForToday(next).id).toBe(planned.workoutId);
 expect(next.todayAdaptation).toBeNull();
 expect(next.flexibleWeek).toEqual(state.flexibleWeek);
 expect(calendarDayPresentation(next,[today])[today].counts.planned).toBe(2);
 expect(() => apply(next, proposal)).toThrow();
 for (const useRepeat of [repeatFirst, !repeatFirst]) {
  const template = useRepeat ? additionalRepeatForDate(next, today) : adaptedTemplateForToday(next);
  next.activeWorkout = startWorkout(next, template);
  if (useRepeat) expect(next.activeWorkout).toMatchObject({source:'repeat', repeatedFromWorkoutId:record.id});
  for (const exercise of next.activeWorkout.exercises)
   for (const set of exercise.sets) Object.assign(set,{completed:true,reps:8,weight:20});
  next = completeWorkout(next);
 }
 expect(next.workouts[0]).toEqual(record);
 expect(next.workouts.at(-1).id).not.toBe(next.workouts.at(-2).id);
 expect(next.workouts.filter(workout=>workout.workoutDateKey===today)).toHaveLength(2);
 expect(flexibleSessions(next).find(item=>item.logicalSessionId===planned.logicalSessionId).status).toBe('completed');
 expect(additionalRepeatForDate(next, today)).toBeNull();
 expect(calendarDayPresentation(next,[today])[today].counts).toMatchObject({completed:2,planned:0});
});

it('removes only the extra repeat, including when cancelling its active session', () => {
 const state = completed(fixture());
 const today = isoDay();
 const request = {workoutId:state.workouts[0].id, keepBoth:true};
 const proposal = proposeWorkoutToday(state, request);
 const pending = apply(state, proposal);
 const repeat = additionalRepeatForDate(pending, today);
 const removed = removeAdditionalRepeat(pending, repeat.id);
 expect(() => startWorkout(removed, repeat)).toThrow(/no longer scheduled/);
 const active = startWorkout(pending, repeat);
 for (const next of [removed, cancelActiveWorkout({...pending, activeWorkout:active}, active.id)]) {
  expect(next.activeWorkout).toBeNull();
  expect(additionalRepeatForDate(next, today)).toBeNull();
  expect(plannedWorkoutForDate(next, today)).toEqual(plannedWorkoutForDate(state, today));
  expect(next.workouts).toEqual(state.workouts);
 }
 const conflict = proposeWorkoutToday(state, {sessionId:flexibleSessions(state).find(item=>item.status==='missed').logicalSessionId, keepBoth:true});
 expect(conflict.status).toBe('conflict');
});
