import {describe,it,expect} from 'vitest';
import {createReturningUserFixture} from './demoFixture.js';
import {AIService} from './aiService.js';
import {applyCoachPlan,previewNextCoachBlock,startNextCoachBlock} from './coachPlanChange.js';
import {exerciseCatalog,serializeState,deserializeState} from './domain.js';
import {normalizeGymProfilesState} from './gymProfiles.js';
import {normalizePlanHistoryState} from './planHistory.js';
import {planClauses} from './coachConstraints.js';

function setup(){
  const state=createReturningUserFixture(2);
  normalizePlanHistoryState(state);normalizeGymProfilesState(state);
  state.conversations=[];state.activeCoachConversationId='thread';
  return state;
}
async function ask(state,user){
  const reply=await AIService.coach(state,user,{planOnly:true});
  state.conversations.push({id:'m'+state.conversations.length,user,reply,conversationId:'thread'});
  return reply;
}
const ids=p=>p.preview.days.flatMap(d=>d.exercises.map(e=>e.id));
const all=[...new Set(setup().program.days.flatMap(d=>d.exercises.map(e=>e.exerciseId)))];
describe('Exercise constraints in both languages',()=>{
  it.each(all)('keeps or explicitly declines %s, never silently skips it',async id=>{
    const state=setup(),name=exerciseCatalog[id].name;
    const {planChange:p}=await ask(state,'Switch to PPL on Mon Wed Fri and keep '+name);
    if(p?.preview)expect(ids(p)).toContain(id);
    else expect(()=>applyCoachPlan(state,'m0',()=>true)).toThrow();
  });
  it.each(all)('never includes excluded %s',async id=>{
    const state=setup(),name=exerciseCatalog[id].name;
    const {planChange:p}=await ask(state,'Spremeni plan na PPL pon sre pet brez '+name);
    if(p?.preview)expect(ids(p)).not.toContain(id);
    else expect(()=>applyCoachPlan(state,'m0',()=>true)).toThrow();
  });
  it.each([['without Cable Fly','cable-fly',false],['keep EZ-Bar Curl','ez-bar-curl',true],['keep Pec Deck','pec-deck',true],
    ['keep Belt Squat','belt-squat',true],['brez Cable Fly','cable-fly',false]])('resolves %s',async(text,id,keep)=>{
    const state=setup();
    const {planChange:p}=await ask(state,'Switch to PPL on Mon Wed Fri '+text);
    expect(p?.step).toBe('review');
    expect(ids(p).includes(id)).toBe(keep);
    const next=applyCoachPlan(state,'m0',()=>true);
    expect(next.program.days.some(d=>d.exercises.some(e=>e.exerciseId===id))).toBe(keep);
    expect(state.workouts).toEqual(next.workouts);
    expect(state.coachMemory).toEqual(next.coachMemory);
  });
  it.each([
    ["don't keep Cable Fly",[],['cable-fly']],
    ["don't remove EZ-Bar Curl",['ez-bar-curl'],[]],
    ['ne odstrani Pec Deck', ['pec-deck'],[]],
    ['ne dodaj Cable Fly',[],['cable-fly']],
    ['keep Pec Deck, EZ-Bar Curl, and Belt Squat without Cable Fly',['pec-deck','ez-bar-curl','belt-squat'],['cable-fly']],
    ['brez Cable Fly, Pec Deck, EZ-Bar Curl',[],['cable-fly','pec-deck','ez-bar-curl']],
    ['keep EZ-Bar Curl, avoid Cable Fly',['ez-bar-curl'],['cable-fly']]
  ])('does not reverse or drop preferences in %s',(text,lockedIds,avoidIds)=>{
    expect(planClauses('PPL on Mon, Wed, Fri '+text)).toMatchObject({lockedIds,avoidIds,unresolved:''});
  });
  it('handles multiple clauses and conflicts',async()=>{
    expect(planClauses('PPL keep Pec Deck and EZ-Bar Curl without Cable Fly')).toMatchObject({lockedIds:['pec-deck','ez-bar-curl'],avoidIds:['cable-fly']});
    for(const text of ['keep Cable Fly without Cable Fly','keep Purple Fly','without Cable Fly and unidentified row','with dumbbells only']){
      expect((await ask(setup(),'Switch to PPL on Mon Wed Fri '+text)).planChange?.preview).toBeUndefined();
    }
  });
  it('clarifies ambiguous availability and retains the split',async()=>{
    const s=setup();
    expect((await ask(s,'Switch to Upper Lower, I can only train Friday for 30 minutes')).planChange).toMatchObject({step:'availability',split:'upper-lower',limits:{Fri:30}});
    const p=(await ask(s,'Just the time limit')).planChange;
    expect(p.split).toBe('upper-lower');expect(p.limits.Fri).toBe(30);
    expect(p.preview?.days.find(d=>d.weekday==='Fri')?.minutes??0).toBeLessThanOrEqual(30);
  });
  it.each(['Zamenjaj mi vaje, razpored naj ostane isti','Ne želim menjat plana, samo vaje','Change my exercises, keep the same split'])('only swaps exercises for %s',async message=>{
    const s=setup(),p=(await ask(s,message)).planChange;
    expect(p).toMatchObject({step:'review',scope:'exercises'});
    const next=applyCoachPlan(s,'m0',()=>true);
    expect(next.program.days.map(d=>d.weekday)).toEqual(s.program.days.map(d=>d.weekday));
    expect(next.program.trainingBlock).toEqual(s.program.trainingBlock);
  });
  it('offers squat variants without changing memory',async()=>{
    const state=setup(),before=structuredClone(state.coachMemory);
    expect((await ask(state,'Zapomni si da ne maram počepov')).memorySuggestion.avoidIds).toContain('back-squat');
    expect(state.coachMemory).toEqual(before);
  });
  it.each([1,7])('hands %i days to manual planning',async n=>{
    expect((await ask(setup(),'Change my plan to '+n+' days')).planChange).toMatchObject({step:'frequency',manual:true,count:n});
  });
});
it('keeps a next-block draft across reload and requires a fresh review after changes',async()=>{
  const state=setup();
  await ask(state,'Change to PPL on Mon Wed Fri without Cable Fly');
  const saved=applyCoachPlan(state,'m0',()=>true,true);
  expect(saved.program).toEqual(state.program);expect(saved.workouts).toEqual(state.workouts);
  expect(previewNextCoachBlock(saved)).toBeNull();
  const restored=deserializeState(serializeState(saved));
  expect(restored.nextCoachBlock).toEqual(saved.nextCoachBlock);
  const block=restored.program.trainingBlock;block.completed=true;block.completedAt=new Date().toISOString();
  const proposal=previewNextCoachBlock(restored);
  expect(proposal?.preview?.days).toHaveLength(3);
  const changed=structuredClone(restored);changed.profile.sessionMinutes=90;
  expect(()=>startNextCoachBlock(changed,proposal,()=>true)).toThrow();
  expect(()=>startNextCoachBlock(restored,proposal,()=>false)).toThrow();
  const next=startNextCoachBlock(restored,proposal,()=>true);
  expect(next.nextCoachBlock).toBeUndefined();expect(next.workouts).toEqual(restored.workouts);
  expect(next.completedTrainingBlocks.at(-1).id).toBe(block.id);
});
