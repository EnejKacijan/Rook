import { isoDay, weekday, weekKey, workoutSetSummary, estimateWorkoutMinutes, exerciseMeasure,
  exerciseLoadRequirement, validateProgram, exerciseName } from './domain.js';
import { authoritativeWorkouts } from './yearInReview.js';
import { workoutPerformedDate } from './workoutDates.js';
import { prEventsForWorkouts } from './performanceInsights.js';
import { isDeloadWorkout } from './progressionHistory.js';
import { sessionFeedbackLabel } from './sessionFeedback.js';
import { readCoachMemory } from './coachMemory.js';
import { comparePlans, shortenDay, saveCoachEdit } from './coachPlanTools.js';
import { planFingerprint } from './planHistory.js';
import { combinedStateToken } from './combinedWorkoutLifecycle.js';

const noon=key=>new Date(key+'T12:00:00');
const offset=(key,n)=>{
  const d=noon(key);
  d.setDate(d.getDate()+n);
  return isoDay(d);
};
const counts=workouts=>workouts.reduce((n,w)=>n+workoutSetSummary(w).completed,0);
const ordinary=w=>!w.optionalSessionId&&!w.adjustment&&!w.adapted&&!w.flexibleWeekMoved&&!isDeloadWorkout(w);
const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

function reviewPeriod(state,now){
  const end=weekKey(now),start=offset(end,-7),since=offset(start,-21);
  const history=authoritativeWorkouts(state.workouts).filter(w=>workoutPerformedDate(w)&&workoutPerformedDate(w)<end);
  const recent=history.filter(w=>workoutPerformedDate(w)>=since);
  const last=recent.filter(w=>workoutPerformedDate(w)>=start);
  const previous=recent.filter(w=>workoutPerformedDate(w)>=offset(start,-7)&&workoutPerformedDate(w)<start);
  const key=[state.program?.id,end].join('/');
  return {start,end,key,history,recent,last,previous};
}
function repeatedShortDay(state,{recent,start}){
  for(const day of state.program?.days||[]){
    if(day.optional||!day.id)continue;
    const matches=recent.filter(w=>ordinary(w)&&w.programDayId===day.id &&
      (!w.trainingBlock?.blockId||w.trainingBlock.blockId===state.program.trainingBlock?.id)&&
      weekday(noon(workoutPerformedDate(w)))===day.weekday &&
      day.exercises.filter(e=>w.exercises?.some(row=>row.exerciseId===e.exerciseId)).length>=Math.ceil(day.exercises.length/2));
    const dates=new Map(matches.map(w=>[workoutPerformedDate(w),w]));
    const last=Array.from(dates).sort(([a],[b])=>b.localeCompare(a)).slice(0,3);
    if(last.length<2||last[0][0]<start)continue;
    let streak=0;
    for(const [,workout] of last){
      const {completedPlanned,planned}=workoutSetSummary(workout);
      if(!workout.endedEarly||!completedPlanned||planned<3||completedPlanned/planned>.8)break;
      streak++;
    }
    if(streak>=2){
      const name=weekdays[noon(last[0][0]).getDay()];
      return {dayId:day.id,streak,dates:last.slice(0,streak).map(([date])=>date),text:'At least 20% of sets went unfinished on your last '+streak+' logged '+name+' sessions. What got in the way?'};
    }
  }
  return null;
}
// Profiles saved before this switch keep the previous behaviour. A manual
// weekly check-in is always available, independently of proactive cards.
export const coachSuggestionsEnabled=profile=>profile?.showCoachSuggestions!==false;

export function coachNudge(state,now=new Date()){
  if(!coachSuggestionsEnabled(state.profile)||!state.program||state.activeWorkout||state.activeOptionalSession||state.program.trainingBlock?.completed||
    state.coachDismissed===[state.program.id,weekKey(now)].join('/'))return null;
  const period=reviewPeriod(state,now);
  const short=repeatedShortDay(state,period);
  if(!short)return null;
  return {...short,key:period.key};
}

function shorterWeek(state,dayId){
  if(!state.program||state.program.trainingBlock?.completed)return null;
  const program=structuredClone(state.program);
  const day=program.days.find(d=>d.id===dayId);
  if(!day)return null;
  const {limits}=readCoachMemory(state.coachMemory);
  const before=estimateWorkoutMinutes(day,state.profile,program);
  const target=Math.min(limits[day.weekday]??Infinity,Math.max(15,before-8));
  if(!shortenDay(program,state.profile,day,target,limits)||day.estimatedMinutes>=before)return null;
  program.userEdited=true;
  if(!validateProgram(program,state.profile).valid)return null;
  const changes=[];
  for(const d of program.days){
    const original=state.program.days.find(row=>row.id===d.id);
    for(const e of original.exercises){
      const to=program.days.find(row=>row.exercises.some(candidate=>candidate.id===e.id));
      const size=to.exercises.find(candidate=>candidate.id===e.id).sets.length;
      if(d.id!==to.id)changes.push(exerciseName(e)+' · '+d.weekday+' → '+to.weekday);
      if(e.sets.length!==size)changes.push(exerciseName(e)+' · '+to.weekday+' · '+e.sets.length+' → '+size+' sets');
    }
  }
  return {program,changes,comparison:comparePlans(state.program,program),title:day.weekday+' · '+before+' → '+day.estimatedMinutes+' min'};
}

export function weeklyReview(state,now=new Date()){
  const period=reviewPeriod(state,now);
  const {start,end,last,previous,history,key}=period;
  const ratings=last.filter(w=>ordinary(w)&&sessionFeedbackLabel(w.sessionFeedback));
  const rated=value=>ratings.filter(w=>w.sessionFeedback===value).length;
  const ids=new Set(last.map(w=>w.id));
  const records=prEventsForWorkouts(history,{e1rmEligible:e=>exerciseMeasure(e)==='reps'&&exerciseLoadRequirement(e)!=='none'})
    .filter(event=>ids.has(event.workoutId));
  const recordNames=[...new Set(records.map(event=>exerciseName(event.exercise)))];
  const short=repeatedShortDay(state,period);
  const applied=state.coachWeekApplied===key;
  const adjustment=short&&!applied?shorterWeek(state,short.dayId):null;
  const advice=applied?'You’ve adjusted this week’s plan. Try the shorter session before changing it again.':
    short?short.text+(adjustment?'':' Open Edit plan to choose what to move.'):
    !last.length?'No workouts logged last week. Log your next workout to start a comparison.':
    rated('harder')>=2&&rated('harder')*2>ratings.length?'Most rated sessions felt harder than expected. Keep your current loads and reassess after the next session.':
    last.some(w=>w.endedEarly)?'A workout ended early. If time was tight, save a weekday limit in Coach memory for your next plan.':
    recordNames.length?'You set a record on '+recordNames[0]+'. Keep the exercise in your plan and check your next target before increasing the load.':
    'Keep your current routine. Log reps and effort on your next workout so we can compare like sessions.';
  const proof=adjustment&&combinedStateToken([key,state.profile,state.program.version,state.program.trainingBlock,state.workouts,state.gymProfiles,
    readCoachMemory(state.coachMemory),planFingerprint(state.program),planFingerprint(adjustment.program),state.coachDismissed]);
  const thisWeek=authoritativeWorkouts(state.workouts).filter(w=>workoutPerformedDate(w)>=end&&workoutPerformedDate(w)<=isoDay(now)).length;
  return {key,start,thisWeek,shortDates:short?.dates,through:offset(end,-1),sessions:last.length,sets:counts(last),previousSets:previous.length?counts(previous):null,
    early:last.filter(w=>w.endedEarly).length,recordNames,ratings:{easier:rated('easier'),about_right:rated('about_right'),harder:rated('harder')},
    advice,adjustment,proof};
}

export function applyWeeklyReview(state,proof,persist,now=new Date()){
  const current=weeklyReview(state,now);
  if(!current.adjustment||!proof||current.proof!==proof)throw Error('Your training data changed. Reopen this check-in.');
  return saveCoachEdit({...state,coachDismissed:current.key,coachWeekApplied:current.key},current.adjustment.program,'Weekly check-in',persist);
}

export function blockAdvice(review){
  const sparse=review.completedSessions<2||review.rows.every(row=>row.status==='insufficient');
  const difficult=review.sessionFeedback?.value==='harder'||review.endedEarly>=2&&review.endedEarly*3>=review.completedSessions;
  if(sparse)return {mode:'repeat',title:'Repeat the structure',text:'There are too few comparable sessions to adjust targets. Repeat this block and log how the working sets feel.'};
  if(difficult)return {mode:'hold',title:'Hold working weights',text:(review.sessionFeedback?.value==='harder'?review.sessionFeedback.text:
    review.endedEarly+' of '+review.completedSessions+' sessions ended early.')+' Keep loads steady and review repeated exercise swaps.'};
  const progress=review.rows.filter(row=>row.status==='progressed');
  const increases=review.rows.filter(r=>r.decision?.type==='progress'&&Number.isFinite(r.decision.weight)&&r.currentWeight!=null&&r.decision.weight>r.currentWeight&&!r.replacement);
  const swaps=review.rows.filter(r=>r.replacement);
  const evidence=progress.length===1?'You progressed on '+progress[0].name+'. ':progress.length?
    'You progressed on '+progress.length+' exercises, including '+progress[0].name+'. ':'You completed '+review.completedSessions+' sessions. ';
  return {mode:'progress',title:increases.length?'Build on your progress':'Keep the same split',
    text:evidence+(increases.length?'Review '+increases.length+' suggested load '+(increases.length===1?'increase.':'increases.'):'Keep your current working weights.')+
      (swaps.length?' Review the exercises you frequently replaced.':'')};
}
export function blockChoices(state,proposal,mode){
  const {avoidIds}=readCoachMemory(state.coachMemory);
  return Object.fromEntries(proposal.changes.map(item=>{
    const recommended=item.kind==='load'?mode!=='hold'||item.to<item.from:
      Boolean(mode)&&!avoidIds.includes(item.to);
    return [item.id,recommended?'recommendation':'keep'];
  }));
}
