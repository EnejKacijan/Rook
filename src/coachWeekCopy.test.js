import {describe,it,expect,vi,afterEach,beforeEach} from 'vitest';
import {AIService} from './aiService.js';
import {createReturningUserFixture} from './demoFixture.js';
import {currentWeekSchedule,deserializeState,serializeState,weekKey,validateProgram} from './domain.js';
import {applyCoachPlan,coachPlanReply} from './coachPlanChange.js';
import {weekCopyIntent} from './coachPlanIntent.js';
import {coachWorkoutReuseReply} from './coachWorkoutReuse.js';
import {copyWeek} from './coachWeekCopy.js';

beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2027-01-02T12:15:00'));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const sample=()=>({...createReturningUserFixture(3),activeCoachConversationId:'weekly',conversations:[]});
const phrase='če mi lahko spremeni weekly plan da bo točno taki ko je bil ta teden';
function propose(state,user=phrase){
  const reply=coachPlanReply(state,user);
  state.conversations.push({id:'msg',conversationId:'weekly',user,reply,createdAt:Date.now()});
  return reply.planChange;
}
const preview=state=>currentWeekSchedule(state).map(({workout:w})=>[w.name,w.exercises.map(e=>[e.exerciseId,e.sets.length])]);
describe('week vs individual workout',()=>{
  it.each([phrase,'Spremeni mi weekly plan, da bo točno takšen kot je bil ta teden.',
    'Daj mi isti tedenski plan kot ta teden','a mi lahko narediš enak plan kak ta teden?',
    'ponovi cel ta teden','Kopiraj plan za ta teden','Uporabi ta teden za moj weekly plan',
    'Make my weekly plan exactly like this week','Make my training plan match this week',
    'Can you repeat this week?','Repeat this week’s schedule','Copy the plan for this week',
    'Next week the same as this week please','Use this week as my weekly plan',
    'Set my weekly plan to the same as this week',
  ])('reviews a full week locally for %s',async user=>{
    const state=sample(),before=structuredClone(state);
    vi.stubGlobal('fetch',vi.fn());
    const reply=await AIService.coach(state,user,{requireRemoteSuccess:true});
    expect(reply.action).toBeNull();
    expect(reply.planChange).toMatchObject({scope:'repeat-week',step:'review',logged:false,days:['Mon','Tue','Thu','Sat']});
    expect(reply.planChange.preview.days.map(d=>[d.name,d.exercises.map(e=>[e.id,e.sets])])).toEqual(preview(state));
    expect(coachWorkoutReuseReply(state,user,{proposedAction:{type:'reuse-existing-workout'}})).toBeNull();
    expect(state).toEqual(before);expect(fetch).not.toHaveBeenCalled();
  });
  it.each(['Ponovi moj trening Upper A ta teden','Repeat my Upper A workout this week',
    'Repeat my workout from the plan this week','I would like to change my plan this week',
    'I want to change my weekly plan to PPL','Move my workout to Friday this week','Can I repeat my workout?',
    'Don’t copy this week','Ne ponovi tega tedna','Samo ta teden ponovi plan',
    'Is my plan the same as last week?','How many days did I train this week?',
    'I like my plan this week','Change today’s workout','What did I do this week?','How was this week?', 'Compare this week to last week',
    'Ponovi trening iz plana ta teden','I want my same Lower B workout','Ne spreminjaj plana ta teden',
  ])('does not replace the plan for %s',user=>expect(weekCopyIntent(user)).toBeNull());
  it('keeps individual and weekly requests separate even on a selected date',async()=>{
    const s=sample();
    expect(coachWorkoutReuseReply(s,'Ponovi moj Upper A trening ta teden').action.choices).toHaveLength(1);
    expect(coachWorkoutReuseReply(s,'spremeniš mi weekly plan?')).toBeNull();
    const a=await AIService.coach(s,phrase,{requestContext:{date:'2027-01-02'},planOnly:true});
    expect(a.planChange.preview.days).toHaveLength(4);
  });
  it('preserves moved dates, exercise order and the full history through explicit apply and reload',()=>{
    const s=sample(),day=s.program.days[0];
    s.weekScheduleOverrides={[weekKey()]:{[day.id]:'2026-12-30'}};
    s.workoutOccurrenceOverrides={'2026-12-30':{[day.id]:{orderedEntryIds:day.exercises.map(e=>e.id).reverse()}}};
    const original=structuredClone(s.program), history=structuredClone(s.workouts);
    const plan=propose(s);
    expect(plan.days).toEqual(['Tue','Wed','Thu','Sat']);
    expect(plan.preview.days[1].exercises.map(e=>e.id)).toEqual(day.exercises.map(e=>e.exerciseId).reverse());
    const persisted=vi.fn(()=>true);
    const applied=applyCoachPlan(s,'msg',persisted);
    expect(persisted).toHaveBeenCalledOnce();
    expect(s.program).toEqual(original);expect(s.conversations[0].actionResult).toBeUndefined();
    expect(applied.program.weekdaysPinned).toBe(true);
    expect(applied.program.days.map(d=>d.weekday)).toEqual(plan.days);
    expect(applied.profile.daysPerWeek).toBe(4);
    expect(applied.workouts).toEqual(history);
    expect(applied.program.id).not.toBe(s.program.id);
    expect(validateProgram(applied.program,{...applied.profile,sessionMinutes:null},{preserveSchedule:true}).valid).toBe(true);
    const reopened=deserializeState(serializeState(applied),{strict:true});
    expect(reopened.program.days.map(d=>d.weekday)).toEqual(plan.days);
    expect(reopened.workouts.map(w=>w.id)).toEqual(history.map(w=>w.id));
    expect(()=>applyCoachPlan(applied,'msg',persisted)).toThrow();
  });
  it.each(['Repeat the workouts I completed last week','Ponovi treninge, ki sem jih opravil prejšnji teden',
    'Copy the workouts I logged last week','Set my weekly plan to what I did last week','Naredi mi plan kot sem treniral prejšnji teden'])('uses actual workout days across New Year for %s',user=>{
    const s=sample(),plan=propose(s,user);
    expect(plan).toMatchObject({logged:true,offset:-7,step:'review',days:['Mon','Tue','Thu','Sat']});
    const result=applyCoachPlan(s,'msg',()=>true);
    const sets=result.program.days.flatMap(d=>d.exercises.flatMap(e=>e.sets));
    expect(sets.length).toBeGreaterThan(0);
    expect(sets.every(set=>!set.completed&&!set.weightProvenance)).toBe(true);
    expect(result.workouts).toEqual(s.workouts);
  });
  it('follows actual performed days instead of nominal dates for logged workouts',()=>{
    const s=sample(),last=s.workouts.at(-1);
    last.startedAt='2026-12-30T15:00:00';last.completedAt='2026-12-30T16:30:00';
    const plan=propose(s,'Make my weekly plan match what I did this week');
    expect(plan.days).toEqual(['Wed']);expect(plan.preview.days[0].name).toBe(last.reusableStructure.name);
    expect(applyCoachPlan(s,'msg',()=>true).program.days).toHaveLength(1);
  });
  it.each(['empty','collision','conflicting edit','missing program','active workout','active optional session'])('does not guess for %s',reason=>{
    const s=sample(),save=vi.fn();
    if(reason==='collision')s.weekScheduleOverrides={[weekKey()]:{[s.program.days[0].id]:'2026-12-29'}};
    if(reason==='missing program')s.program=null;
    if(reason==='active workout')s.activeWorkout={id:'w'};
    if(reason==='active optional session')s.activeOptionalSession={id:'x'};
    const plan=propose(s,reason==='empty'?'Repeat the workouts I completed this week':reason==='conflicting edit'?phrase+' ampak brez sobote':phrase);
    expect(plan?.step).not.toBe('review');
    expect(()=>applyCoachPlan(s,'msg',save)).toThrow();expect(save).not.toHaveBeenCalled();
  });
  it.each(['stale dates','new session','tampered preview','invalid source','day rollover','failed save','defer'])('keeps the existing plan on %s',reason=>{
    const s=sample(),plan=propose(s);
    if(reason==='stale dates')s.weekScheduleOverrides={[weekKey()]:{[s.program.days[0].id]:'2026-12-30'}};
    if(reason==='new session')s.workouts.push({...s.workouts[0],id:'new'});
    if(reason==='tampered preview')plan.preview.days[0].exercises[0].sets=99;
    if(reason==='invalid source')plan.offset=42;
    if(reason==='day rollover')vi.setSystemTime(new Date('2027-01-04T12:00:00'));
    const before=structuredClone(s),save=vi.fn(()=>false);
    expect(()=>applyCoachPlan(s,'msg',save,reason==='defer')).toThrow();
    expect(s).toEqual(before);expect(save).toHaveBeenCalledTimes(reason==='failed save'?1:0);
  });
  it('uses the single-workout picker for an explicit local repeat and ignores generic pronouns',async()=>{
    const s=sample();
    const response=await AIService.coach(s,'Ponovi moj trening',{planOnly:true});
    expect(response.action.type).toBe('reuse-existing-workout');
    expect(response.action.choices).toHaveLength(4);
    expect(coachWorkoutReuseReply(s,'Kaj mi svetuješ za trening?')).toBeNull();
    expect(coachWorkoutReuseReply(s,'How was my workout?')).toBeNull();
  });
  it('answers repeated requests with a fresh preview and never silently applies either one',async()=>{
    const s=sample(),pending=propose(s),before=structuredClone(s);
    const next=await AIService.coach(s,phrase,{planOnly:true});
    expect(next.planChange.preview).toEqual(pending.preview);
    expect(s).toEqual(before);
  });
  it('maps all seven starting weekdays without shifting dates',()=>{
    for(let i=0;i<7;i++){
      vi.setSystemTime(new Date(2027,0,4+i,12));
      const s=sample(),result=copyWeek(s,{offset:0,logged:false});
      expect(result.program.days.map(d=>d.weekday)).toEqual(['Mon','Tue','Thu','Sat']);
    }
  });
});
