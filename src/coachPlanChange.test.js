import {describe,it,expect,vi,afterEach} from 'vitest';
import {blankState,buildProgram,deserializeState,serializeState,validateProgram,WEEKDAYS} from './domain.js';
import {normalizeGymProfilesState} from './gymProfiles.js';
import {normalizePlanHistoryState} from './planHistory.js';
import {TRAINING_STRUCTURES as structures} from './splitPreferences.js';
import {applyCoachPlan,coachPlanReply,currentPlanChange} from './coachPlanChange.js';
import {pendingCoachWorkflows,enterCoachConversation} from './coachConversations.js';
import {applyCoachRequestResult} from './coachRequestResult.js';
import {AIService} from './aiService.js';
vi.mock('./aiAuthorization.js',()=>({aiAuthorizationHeaders:async()=>({})}));
afterEach(()=>vi.unstubAllGlobals());

const base=blankState();
Object.assign(base.profile,{goal:'Build muscle',experience:'Intermediate',equipment:['full gym'],environment:'Commercial gym',
  daysPerWeek:4,availableDays:['Mon','Tue','Thu','Fri'],sessionMinutes:45,trainingPreferences:'Upper / Lower',trainingSplitChoice:'other',onboardingComplete:true});
base.program=buildProgram(base.profile);
base.activeCoachConversationId='here';
normalizeGymProfilesState(base);normalizePlanHistoryState(base);
function thread(original=base){
  let state=structuredClone(original);
  return {
    get state(){return state;},
    send(user,options){
      const reply=coachPlanReply(state,user,{localOnly:true,...options});
      const conversationId=state.activeCoachConversationId,id='msg'+state.conversations.length;
      state.conversations.push({id,user,conversationId,coachRequestId:id});
      state=applyCoachRequestResult(state,{entryId:id,requestId:id,profileId:state.profile.id,conversationId},{reply});
      return reply?.planChange;
    },
    apply(persist=()=>true){return applyCoachPlan(state,state.conversations.at(-1).id,persist);},
  };
}
const calendars={2:'Mon Thu',3:'Mon Wed Fri',4:'Mon Tue Thu Fri',5:'Mon Tue Thu Fri Sat',6:'Mon Tue Wed Thu Fri Sat'};
describe('whole-week split matrix',()=>{
  for(const [id,d] of Object.entries(structures))for(let n=2;n<=6;n++){
    it(d.label+' on '+n+' days',()=>{
      const t=thread(), match=d.compatibility[n];
      let p=t.send('Change my program to '+d.label+' on '+calendars[n]);
      expect(p).toMatchObject({split:id,count:n});
      if(['incompatible','inspired'].includes(match)){
        expect(p.step).toBe('frequency');expect(p.allowed).not.toContain(n);expect(p.preview).toBeUndefined();return;
      }
      if(match==='adapted'){
        expect(p.step).toBe('adapt');p=t.send('Adapt for '+n+' days');
      }
      expect(p.step).toBe('review');
      expect(p.preview.days.map(d=>d.weekday)).toEqual(calendars[n].split(' '));
      expect(p.preview.days.every(d=>d.exercises.length>=2)).toBe(true);
      expect(t.state.program).toEqual(base.program);
      const next=t.apply();
      expect(validateProgram(next.program,next.profile).errors).toEqual([]);
      expect(next.program.splitPreference.id).toBe(id);
      expect(next.program.days.map(d=>d.name)).toEqual(p.preview.days.map(d=>d.name));
      expect(next.program.trainingBlock.weeks.every(w=>w.workouts.length===n)).toBe(true);
      expect(next.profile.daysPerWeek).toBe(n);
      expect(next.workouts).toEqual(base.workouts);
      expect(next.planVersions.at(-1).source).toBe('Coach');
      expect(pendingCoachWorkflows(next)).toEqual([]);
    });
  }
});
it.each(['spremeni mi iz upper lower na push pull legs','Zamenjaj iz Upper/Lower na PPL','Upper Lower to PPL','UL → PPL','Push Pull Legs 4 days','Switch from Upper Lower to PPL','I want PPL','prešaltaj na push pull legs','PPL instead of upper / lower'])('resolves destination %s',text=>{
  expect(thread().send(text)).toMatchObject({step:'adapt',split:'push-pull-legs',count:4});
});
it.each(['I am bored with my plan','Something new please','naveličal sem se tega','Dolgčas mi je','daš nekaj drugačnega','choose for me','surprise me','predlagaj mi nov plan','I am tired of upper lower'])('offers an alternative for %s',text=>{
  const t=thread(),answer=t.send(text);
  const first=/choose for me|surprise me|predlagaj mi/.test(text)?answer:t.send('Different split');
  if(first!==answer)expect(answer.step).toBe('scope');
  expect(first.step).toBe('review');
  expect(first.preview.templateId).not.toBe(base.program.templateId);
  expect(first.days).toEqual(base.profile.availableDays);
  const second=t.send('Suggest another');expect(second.preview.templateId).not.toBe(first.preview.templateId);
  expect(pendingCoachWorkflows(t.state)).toHaveLength(1);
});
it.each(['Switch to PPL today','Shorten today to 25 minutes','move my workout this week','why use PPL?', 'How many days do I train?',
  'Kaj je upper lower?','Is PPL better than upper lower?','UL vs PPL','Do not change my plan','ne spremeni mi plana',
  'I do not want to change my plan','I am not bored with my plan','Do I have a plan?', 'Explain my program','add a set to bench press',
  'Replace squats in my plan','move my workout to Monday','Combine my workouts today','I need a workout for 2027-01-03'])('leaves other scopes to Coach: %s',text=>{
  expect(coachPlanReply(base,text)).toBeNull();
});
it('resolves a conflict over several messages, then applies the exact selected weekdays after reload',()=>{
  const t=thread();expect(t.send('PPL on 2 days')).toMatchObject({step:'frequency',allowed:[3,6]});
  expect(t.send('6 days').step).toBe('days');
  expect(t.send('ponedeljek, torek, sreda, četrtek, petek, sobota')).toMatchObject({step:'review',split:'push-pull-legs',count:6});
  const loaded=deserializeState(serializeState(t.state),{strict:true});
  const next=applyCoachPlan(loaded,'msg2',()=>true);
  expect(next.program.days.map(d=>d.weekday)).toEqual(WEEKDAYS.slice(0,6));
  expect(next.program.days.map(d=>d.name)).toEqual(['Push A','Pull A','Legs A','Push B','Pull B','Legs B']);
  expect(deserializeState(serializeState(next),{strict:true}).program.id).toBe(next.program.id);
  expect(()=>applyCoachPlan(next,'msg2',()=>true)).toThrow();
});
it('offers a 4-day hybrid only after agreement',()=>{
  const t=thread();t.send('Spremeni mi plan na PPL');
  expect(t.send('ja').preview.days.map(d=>d.name)).toEqual(['Push','Pull','Legs','Full Body']);
  expect(t.send('prekliči').step).toBe('cancelled');expect(currentPlanChange(t.state)).toBeFalsy();
  expect(pendingCoachWorkflows(t.state)).toEqual([]);
});
it.each(['Switch to PPL Monday through Saturday','PPL ponedeljek do sobota','PPL Mon–Sat'])('understands a range of days in %s',text=>{
  expect(thread().send(text)).toMatchObject({step:'review',days:WEEKDAYS.slice(0,6)});
});
it('retains the calendar question on unclear local replies and accepts a corrected availability',()=>{
  const t=thread();t.send('PPL 3 days no weekends');
  expect(t.send('hmm')).toMatchObject({step:'days',count:3,excluded:['Sat','Sun']});
  expect(t.send('Actually Mon Wed Sat')).toMatchObject({step:'review',days:['Mon','Wed','Sat']});
});
it('resolves too many priorities with a short follow-up',()=>{
  const t=thread();expect(t.send('PPL Mon Wed Fri, focus on arms chest and back').step).toBe('priorities');
  expect(t.send('chest and arms')).toMatchObject({step:'review',priorities:['Chest','Arms']});
});
it.each(['1 day','7 days','0 days','10 days'])('does not silently clamp %s',value=>{
  const t=thread();expect(t.send('PPL '+value).step).toBe('frequency');
});
it('uses a custom sequence with exact focus count',()=>{
  const t=thread();expect(t.send('Upper / Lower / Full Body')).toMatchObject({step:'frequency',allowed:[3]});
  t.send('3 days');expect(t.send('Mon Wed Fri').preview.templateId).toBe('CUSTOM');
});
it('respects exclusions and time constraints when adjusting the preview',()=>{
  const t=thread();expect(t.send('PPL 3 days no weekends 20 min').step).toBe('minutes');
  expect(t.send('45 min').step).toBe('days');
  expect(t.send('Tue Thu Sat').step).toBe('days');
  expect(t.send('Friday')).toMatchObject({step:'review',days:['Tue','Thu','Fri']});
  expect(t.send('30 minutes')).toMatchObject({step:'review',minutes:30});
});
it('does not silently substitute a bodyweight fallback for a dedicated pull day',()=>{
  const t=thread();t.state.gymProfiles=[];Object.assign(t.state.profile,{environment:'Home gym',equipment:['bodyweight only']});
  expect(t.send('Switch to PPL on Mon Wed Fri').step).toBe('split');
});
it('explains consecutive overlapping sessions and accepts a better spaced week',()=>{
  const t=thread();
  expect(t.send('Push Pull adapted for Mon Wed Sun')).toMatchObject({step:'days',recovery:true});
  expect(t.send('Mon Wed Fri')).toMatchObject({step:'review',split:'push-pull'});
});
it('keeps recommendations in the language and preferences of the user',()=>{
  const t=thread();expect(t.send('Naveličal sem se tega plana').step).toBe('scope');
  const first=t.send('Drug split');
  const other=t.send('Predlagaj drug plan');
  expect(other.sl).toBe(true);expect(other.preview.name).not.toBe(first.preview.name);
});
it('never offers an actionable replacement without a plan or during an active workout',()=>{
  for(const other of [{program:null},{activeWorkout:{}},{activeOptionalSession:{}}]){
    expect(coachPlanReply({...base,...other},'Switch to PPL').planChange).toBeUndefined();
  }
});
it('keeps completed training blocks and every logged workout when a new plan is accepted',()=>{
  const t=thread();
  const block=t.state.program.trainingBlock;block.completed=true;block.completedAt=new Date().toISOString();
  t.state.workouts.push({id:'record',name:'test',completedAt:block.completedAt,exercises:[]});
  t.send('Switch to PPL on Mon Wed Fri');
  const after=t.apply();
  expect(after.workouts).toEqual(t.state.workouts);
  expect(after.completedTrainingBlocks.at(-1).id).toBe(block.id);
  expect(after.completedTrainingBlocks.at(-1).reviewSummary).toBeTruthy();
  expect(after.program.trainingBlock.completed).toBe(false);
  expect(after.program.trainingBlock.currentWeek).toBe(1);
});
it('applies the requested training focus and session time to the new plan only after confirmation',()=>{
  const t=thread();t.send('Change to PPL on Mon Wed Fri 45 min with focus on arms and chest');
  expect(t.state.profile.priorities).toEqual(['Balanced']);
  const next=t.apply();
  expect(next.profile.priorities).toEqual(['Chest','Arms']);
  expect(next.profile.sessionMinutes).toBe(45);
  expect(next.program.profileSnapshot.priorities).toEqual(['Chest','Arms']);
});
it('does not silently skip a new equipment constraint or injury',()=>{
  for(const text of ['PPL but no squats','PPL with dumbbells only','Change my plan to PPL, my arm hurts']){
    const t=thread();expect(t.send(text)?.preview).toBeUndefined();
  }
});
it('preserves the original state when saving fails',()=>{
  const t=thread();t.send('Switch to Full Body');const before=structuredClone(t.state);
  expect(()=>t.apply(()=>false)).toThrow(/save/);expect(t.state).toEqual(before);
  expect(()=>t.apply(()=>{throw Error('quota');})).toThrow();expect(t.state).toEqual(before);
  expect(t.apply().program.name).not.toEqual(before.program.name);
});
it.each(['program','exercise','gym','preferences','workout','optional','entry','preview','thread','history'])('rejects a stale or forged %s',field=>{
  const t=thread();t.send('Switch to Full Body');
  const state=t.state;
  if(field==='program')state.program.version++;
  if(field==='exercise')state.program.days[0].exercises[0].sets.pop();
  if(field==='gym')state.gymProfiles[0].equipment=[];
  if(field==='preferences')state.profile.avoid='No jumping';
  if(field==='workout')state.activeWorkout={};
  if(field==='optional')state.activeOptionalSession={};
  if(field==='entry')state.conversations[0].coachWorkflowStatus='cancelled';
  if(field==='preview')currentPlanChange(state).preview.days[0].name='Tampered';
  if(field==='thread')state.activeCoachConversationId='different';
  if(field==='history')state.workouts.push({id:'new'});
  const save=vi.fn();expect(()=>t.apply(save)).toThrow();expect(save).not.toHaveBeenCalled();
});
it('cancels the proposal on new chat and never inherits it into a different thread',()=>{
  const t=thread();t.send('Switch to PPL');
  const next=enterCoachConversation(t.state,{manual:true,cancelPending:true});
  expect(currentPlanChange(next)).toBeFalsy();expect(next.conversations[0].coachWorkflowStatus).toBe('cancelled');
  expect(coachPlanReply(next,'yes')).toBeNull();
});
it('uses validated intent from the provider, never accepting arbitrary program content',async()=>{
  const action={type:'redesign-week',split:'push-pull-legs',custom:null,count:3,weekdays:['Mon','Thu','Sat'],excluded:[],priorities:[],adapt:false,minutes:60};
  const fetch=vi.fn(async()=>({ok:true,json:async()=>({data:{text:'A different rhythm for the week.',action}})}));
  vi.stubGlobal('fetch',fetch);
  const answer=await AIService.coach(base,'Could we rethink the way my lifting is organized?',{requireRemoteSuccess:true});
  expect(answer.planChange.preview.days.map(d=>d.weekday)).toEqual(action.weekdays);
  expect(fetch).toHaveBeenCalled();
  for(const malformed of [{count:-1},{weekdays:['Tue','Tue']},{split:'random'},{priorities:['bad']},{minutes:'45'},{weekdays:['Friday']}]){
    expect(coachPlanReply(base,'Please revise it',{action:{...action,...malformed}})).toBeNull();
  }
  expect(coachPlanReply(base,'Just today',{action})).toBeNull();
});

describe('Coach scope, exercise locks and memory',()=>{
  it('passes only recognized memory preferences to the Coach request',async()=>{
    const fetch=vi.fn(async()=>({ok:true,json:async()=>({data:{text:'Try another split.',action:null}})}));
    vi.stubGlobal('fetch',fetch);
    const state={...base,coachMemory:{limits:{Fri:35,Sun:500},avoidIds:['leg-press','fake-id'],priorities:['Arms'],freeText:'not a preference'}};
    await AIService.coach(state,'How did my training go?',{requireRemoteSuccess:true});
    const body=JSON.parse(fetch.mock.calls.at(-1)[1].body);
    expect(body.payload.context.coachMemory).toEqual({limits:{Fri:35},avoidIds:['leg-press'],priorities:['Arms']});
  });
  it.each(['Just exercises','samo vaje','Vaje','Exercises only'])('keeps schedule, sets, history and block when asking for %s',text=>{
    const t=thread(),old=t.state.program;
    old.days.forEach(d=>d.exercises.forEach(e=>e.sets.forEach(s=>s.weight=85)));
    t.send('I am bored');
    const change=t.send(text);
    expect(change.step).toBe('review');
    expect(change.scope).toBe('exercises');
    expect(change.preview.comparison.added.length).toBeGreaterThan(0);
    expect(change.preview.comparison.sets[0]).toBe(change.preview.comparison.sets[1]);
    expect(()=>t.apply(()=>false)).toThrow(/save/);
    const next=t.apply();
    expect(next.program.id).toBe(old.id);
    expect(next.program.trainingBlock).toEqual(old.trainingBlock);
    expect(next.program.days.map(d=>d.weekday)).toEqual(old.days.map(d=>d.weekday));
    expect(next.planVersions.length).toBe(t.state.planVersions.length+1);
    expect(next.workouts).toEqual(t.state.workouts);
    next.program.days.forEach((day,i)=>day.exercises.forEach((e,j)=>{
      const previous=old.days[i].exercises[j];
      expect(e.sets.length).toBe(previous.sets.length);
      expect(e.sets[0].weight).toBe(previous.exerciseId===e.exerciseId?85:null);
    }));
  });
  it.each(['Celoten plan','Brand new plan','Čisto nov plan'])('asks for availability, minutes and split after %s',text=>{
    const t=thread();t.send('Naveličal sem se');
    expect(t.send(text).step).toBe('frequency');
    expect(t.send('3 dni').step).toBe('days');
    expect(t.send('Mon Wed Fri').step).toBe('minutes');
    expect(t.send('45 min').step).toBe('split');
    expect(t.send('PPL')).toMatchObject({step:'review',count:3,days:['Mon','Wed','Fri']});
    expect(t.apply().program.days.length).toBe(3);
  });
  it('updates a swap proposal with locks and refuses impossible swaps',()=>{
    const t=thread();t.send('I am bored');
    const first=t.send('just exercises');
    const ids=base.program.days.flatMap(d=>d.exercises.map(e=>e.exerciseId));
    const lock=ids.find(id=>!first.preview.days.some(d=>d.exercises.some(e=>e.id===id)));
    expect(lock).toBeTruthy();
    const update=t.send('Update preview',{lockedIds:[lock]});
    expect(update.step).toBe('review');
    expect(update.preview.days.some(d=>d.exercises.some(e=>e.id===lock))).toBe(true);
    expect(t.send('Update preview',{lockedIds:ids}).step).toBe('locks');
    expect(()=>t.apply()).toThrow();
    expect(t.send('Update preview',{lockedIds:[]}).step).toBe('review');
  });
  it('keeps exact IDs across a different split or declines incompatible locks',()=>{
    const t=thread();t.send('Switch to PPL on Mon Wed Fri');
    const ids=base.program.days.flatMap(d=>d.exercises.map(e=>e.exerciseId));
    let accepted=0;
    for(const id of new Set(ids)){
      const answer=t.send('Update preview',{lockedIds:[id]});
      expect(['locks','review']).toContain(answer.step);
      if(answer.step==='review'){
        expect(answer.preview.days.some(d=>d.exercises.some(e=>e.id===id))).toBe(true);
        accepted++;
      }
    }
    expect(accepted).toBeGreaterThan(1);
    expect(t.send('Update preview',{lockedIds:['unknown']}).step).toBe('locks');
    expect(t.send('Update preview',{lockedIds:[]}).step).toBe('review');
    expect(validateProgram(t.apply().program,t.apply().profile).valid).toBe(true);
  },30000);
  it('prefers explicit priorities and applies saved weekday limits',()=>{
    const t=thread();t.state.coachMemory={limits:{Fri:35},priorities:['Chest']};
    expect(t.send('Change my plan').step).toBe('split');
    const answer=t.send('Switch to PPL on Mon Wed Fri');
    expect(answer.step).toBe('review');
    expect(answer.preview.days.find(d=>d.weekday==='Fri').minutes).toBeLessThanOrEqual(35);
    expect(t.apply().profile.priorities).toEqual(['Chest']);
    const second=t.send('Switch to PPL on Mon Wed Fri with focus on Arms');
    expect(second.priorities).toEqual(['Arms']);
  });
  it('does not silently ignore conflicts between saved preferences and locks',()=>{
    const t=thread(),id=base.program.days[0].exercises[0].exerciseId;
    t.state.coachMemory={avoidIds:[id]};
    t.send('Naveličal sem se');
    const first=t.send('Samo vaje');
    expect(first.step).toBe('review');
    expect(first.preview.days.flatMap(d=>d.exercises.map(e=>e.id))).not.toContain(id);
    expect(t.send('Update preview',{lockedIds:[id]}).step).toBe('locks');
    expect(()=>t.apply()).toThrow();
  });
  it('rejects memory changes since preview and preserves the old week',()=>{
    const t=thread();t.send('Switch to PPL on Mon Wed Fri');
    t.state.coachMemory={limits:{Fri:20}};
    expect(()=>t.apply()).toThrow(/changed/);
    expect(t.state.program).toEqual(base.program);
  });
});
