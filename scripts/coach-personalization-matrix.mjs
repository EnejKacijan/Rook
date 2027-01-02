import assert from 'node:assert/strict';
import { blankState, buildProgram, validateProgram } from '../src/domain.js';
import { normalizeGymProfilesState } from '../src/gymProfiles.js';
import { normalizePlanHistoryState } from '../src/planHistory.js';
import { applyCoachPlan, coachPlanReply } from '../src/coachPlanChange.js';
import { planEntries } from '../src/coachPlanTools.js';

const results={scenarios:0,applied:0,clarification:0,locks:0,limits:0,avoid:0};
for(const environment of ['Commercial gym','Home gym']){
  for(const sessionMinutes of [45,60,75]){
    const state=blankState();
    const equipment=environment==='Home gym'?['dumbbells','bench','pull-up bar','resistance bands']:['full gym'];
    Object.assign(state.profile,{goal:'Build muscle',experience:'Intermediate',environment,equipment,sessionMinutes,
      daysPerWeek:4,availableDays:['Mon','Tue','Thu','Fri'],trainingPreferences:'Upper / Lower',trainingSplitChoice:'other',onboardingComplete:true});
    state.program=buildProgram(state.profile);
    normalizeGymProfilesState(state);
    normalizePlanHistoryState(state);
    const original=structuredClone(state.program);
    const conversationId=state.activeCoachConversationId='qa';
    const lock=state.program.days[0].exercises[0].exerciseId;
    for(const text of ['PPL on Mon Wed Fri','Upper Lower on Mon Tue Thu Fri','Full Body on Mon Wed Fri','Push Pull Legs on Mon Tue Wed Thu Fri Sat']){
      const send=(user,options)=>{
        const reply=coachPlanReply(state,user,{localOnly:true,...options});
        state.conversations.push({id:'step'+state.conversations.length,conversationId,user,reply});
        return reply?.planChange;
      };
      state.conversations=[];
      delete state.coachMemory;
      const control=send(text);
      if(control?.step!=='review')continue;
      const avoid=control.preview.days[0].exercises.find(e=>e.id!==lock).id;
      for(const mode of ['limit','avoid','lock','combined']){
        state.conversations=[];
        const limited=['limit','combined'].includes(mode);
        const locked=['lock','combined'].includes(mode);
        const avoided=['avoid','combined'].includes(mode);
        state.coachMemory={limits:limited?{Fri:30}:{},avoidIds:avoided?[avoid]:[],priorities:mode==='combined'?['Arms']:[]};
        let answer=send(text);
        if(locked&&answer?.step==='review')answer=send('Update preview',{lockedIds:[lock]});
        results.scenarios++;
        const apply=()=>applyCoachPlan(state,state.conversations.at(-1).id,()=>true);
        if(answer?.step==='review'){
          const next=apply();
          const exerciseIds=planEntries(next.program).map(e=>e.exerciseId);
          if(avoided){assert.ok(!exerciseIds.includes(avoid));results.avoid++;}
          if(locked){assert.ok(exerciseIds.includes(lock));results.locks++;}
          if(limited){assert.ok(next.program.days.find(d=>d.weekday==='Fri').estimatedMinutes<=30);results.limits++;}
          if(mode==='combined')assert.deepEqual(next.profile.priorities,['Arms']);
          assert.ok(validateProgram(next.program,next.profile).valid);
          assert.deepEqual(next.workouts,state.workouts);
          results.applied++;
        }else{
          assert.ok(['days','split','locks','minutes'].includes(answer?.step),JSON.stringify(answer));
          assert.ok(!answer.preview);
          assert.throws(apply);
          results.clarification++;
        }
        assert.deepEqual(state.program,original);
      }
    }
  }
}
assert.ok(results.scenarios>=60&&results.avoid&&results.locks&&results.limits);
console.log(results);
