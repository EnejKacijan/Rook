import assert from 'node:assert/strict';
import { blankState, buildProgram, WEEKDAYS } from '../src/domain.js';
import { TRAINING_STRUCTURES } from '../src/splitPreferences.js';
import { coachPlanReply } from '../src/coachPlanChange.js';

// Exhaust every subset of 2–6 weekdays, including Sunday/Monday boundaries.
// Run separately from the fast conversation tests with node scripts/coach-plan-matrix.mjs.
const state=blankState();
Object.assign(state.profile,{
  goal:'Build muscle', experience:'Intermediate', equipment:['full gym'], environment:'Commercial gym',
  daysPerWeek:4, availableDays:['Mon','Tue','Thu','Fri'], sessionMinutes:45,
  trainingPreferences:'Upper / Lower', trainingSplitChoice:'other', onboardingComplete:true,
});
state.program=buildProgram(state.profile);
const conversationId=state.activeCoachConversationId='matrix';
const counts={checked:0,frequencyQuestions:0,hybridQuestions:0,recoveryQuestions:0,previews:0};

for(const [split,definition] of Object.entries(TRAINING_STRUCTURES)){
  for(let mask=0;mask<2**WEEKDAYS.length;mask++){
    const days=WEEKDAYS.filter((_,index)=>mask & (1<<index));
    const n=days.length;
    if(n<2||n>6)continue;
    counts.checked++;
    const user='Switch to '+definition.label+' on '+days.join(', ');
    state.conversations=[];
    const reply=coachPlanReply(state,user);
    let request=reply?.planChange;
    assert.equal(request?.split,split,user);
    const fit=definition.compatibility[n];
    if(['incompatible','inspired'].includes(fit)){
      assert.equal(request.step,'frequency',user);
      assert.equal(request.preview,undefined,user);
      counts.frequencyQuestions++;
      continue;
    }
    if(fit==='adapted'){
      assert.equal(request.step,'adapt',user);
      assert.equal(request.preview,undefined,user);
      counts.hybridQuestions++;
      state.conversations.push({id:'change',conversationId,user,reply});
      request=coachPlanReply(state,'Adapt for '+n+' days')?.planChange;
    }
    if(request?.step==='days' && request.recovery){
      assert.equal(request.preview,undefined,user);
      counts.recoveryQuestions++;
      continue;
    }
    assert.equal(request?.step,'review',user);
    assert.equal(request.split,split,user);
    assert.deepEqual(request.preview.days.map(day=>day.weekday),days,user);
    assert.ok(request.preview.days.every(day=>day.exercises.length>=2),user);
    counts.previews++;
  }
}
assert.equal(counts.previews+counts.recoveryQuestions+counts.frequencyQuestions,counts.checked);
console.log(counts);
