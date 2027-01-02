import { workoutPerformedDate } from './workoutDates.js';
import { validateProgram } from './domain.js';
import { updatePlanAvailability } from './planDays.js';
import { gymHistory, gymSpecificExercise, exerciseCatalog, exerciseName, exerciseMeasure, exerciseLoadRequirement, compatibleReplacementCandidates, isExerciseAllowed, isoDay,collectProgressionEvidence,progressionTargetsComparable } from './domain.js';
import {isDeloadWorkout} from './progressionHistory.js';
import {trainingRestForDate,effectiveTrainingBlockWeek} from './trainingBlocks.js';
import {nextWorkoutAdvice} from './nextWorkoutAdvice.js';
import { effectiveSetReps, progressionComparableSet } from './advancedLogging.js';
import { summarizeSessionFeedback } from './sessionFeedback.js';
import { exercisePerformance, prEventsForWorkouts } from './performanceInsights.js';
import { defaultGymProfile, equipmentProfile } from './gymProfiles.js';
import { availableCustomExerciseItems, customExerciseSnapshot } from './customExercises.js';
import { createTrainingBlock } from './trainingBlocks.js';
import { addPlanVersion, planFingerprint } from './planHistory.js';
import { calculatePlateLoad, normalizePlateSetup, selectedPlateBar, plateLoadingRelation, kgToPlateUnit } from './plateCalculator.js';

const clone = value => structuredClone(value);
const dateOf = workoutPerformedDate;
const working = exercise => (exercise.sets || []).filter(set => set.planned !== false && !set.added);
const completeSets = exercise => working(exercise).filter(set => set.completed);
const loggedSets = workout => (workout.exercises || []).reduce((sum, exercise) => sum + completeSets(exercise).length, 0);
const completedTraining = workout => workout.source === 'outside-app' || loggedSets(workout) > 0;
const eligible = exercise => exerciseMeasure(exercise) === 'reps' && exerciseLoadRequirement(exercise) !== 'none';
const chronological = workouts => [...workouts].sort((a,b) => String(dateOf(a)).localeCompare(String(dateOf(b))) || String(a.completedAt).localeCompare(String(b.completedAt)));
export function authoritativeBlockWorkouts(state, blockId) {
  const superseded = new Set((state.workouts || []).map(workout => workout.supersedesCompletionId).filter(Boolean));
  const bySlot = new Map();
  for (const workout of chronological(state.workouts || [])) {
    if (!workout.completedAt || workout.trainingBlock?.blockId !== blockId || superseded.has(workout.id)) continue;
    const key = workout.optionalSessionId ? `optional:${workout.optionalSessionId}` : workout.trainingBlock.blockWorkoutId;
    if (!key) continue;
    const prior = bySlot.get(key);
    if (workout.source === 'outside-app' && prior && loggedSets(prior) > 0) continue;
    bySlot.set(key, workout);
  }
  return [...bySlot.values()];
}
export function nextBlockFingerprint(state) {
  // Review is ephemeral; all inputs affecting evidence, permission or proposals
  // participate. No AI reasoning or derived analytics are stored here.
  return JSON.stringify([planFingerprint(state.program), state.program?.trainingBlock, state.workouts, state.workoutCorrections, state.activeWorkout, state.activeOptionalSession, state.flexibleWeek, state.workoutOccurrenceOverrides, state.weekScheduleOverrides, state.todayAdaptation, state.profile, state.gymProfiles, state.defaultGymProfileId, state.customExercises, state.substitutionPreferences, state.coachMemory, state.planVersions?.map(v=>[v.id,v.timestamp])]);
}
function baseGym(state) {
  const gym=defaultGymProfile(state);
  return { gym, profile:gym?equipmentProfile(state.profile,gym.equipment,gym.environment):state.profile };
}
export function nextBlockReplacementChoices(state, exercise) {
  const {gym,profile}=baseGym(state);
  const options={preferences:state.substitutionPreferences,gymProfileId:gym?.id};
  // The shared built-in shortlist prefers catalog progression metadata. Custom
  // records do not claim that metadata; validate them through the same strict
  // intent/equipment gate separately so sufficient user metadata stays usable.
  return [...compatibleReplacementCandidates(exercise,profile,[],{...options,candidates:Object.values(exerciseCatalog)}),
    ...compatibleReplacementCandidates(exercise,profile,[],{...options,candidates:availableCustomExerciseItems(state)})];
}
function exerciseOutcome(state, block, day, exercise, workouts) {
  const appearances=workouts.filter(w=>!w.optionalSessionId && w.programDayId===day.id);
  // Next-block prescriptions target the default gym. A location change alone
  // leaves the planned sets comparable, particularly for free weights.
  const comparableSessions=gymHistory(state,appearances,exercise,state.defaultGymProfileId)
    .filter(w=>!isDeloadWorkout(w) && (!w.adjustment ||
      (w.adjustment.gymProfileId && w.adjustment.mode==='different-equipment' && w.adjustment.changes?.length===0)));
  const comparable=comparableSessions.flatMap(w=>{
    const item=w.exercises?.find(e=>e.id===exercise.id && e.exerciseId===exercise.exerciseId);
    const sets=item?working(item):[];
    if(!sets.length || !sets.every(s=>s.completed && progressionComparableSet(s) && effectiveSetReps(item,s)!=null))return [];
    return [{...w,exercises:[item]}];
  });
  const latest=comparable.at(-1)?.exercises[0];
  const evidence=latest&&collectProgressionEvidence(latest,comparable,state);
  const latestObservation=evidence?.observations.at(-1);
  const cohort=latestObservation?evidence.observations.filter(item=>item.complete&&item.planned.length===latestObservation.planned.length&&
    item.positions===latestObservation.positions&&item.loadKinds===latestObservation.loadKinds&&
    progressionTargetsComparable(item.item,latest,item.blockContext,latestObservation.blockContext)).map(item=>item.workout):[];
  const decision=cohort.length>=2?nextWorkoutAdvice(latest,comparableSessions,baseGym(state).profile,state,state.defaultGymProfileId):null;
  let status=cohort.length<2?'insufficient':'held',reason=cohort.length<2?'Not enough comparable sessions to recommend a change.':'Keep the exercise and continue the current progression.';
  if(decision?.type==='progress'){status='progressed';reason=decision.detail;}
  else if(decision?.type==='stalled' || decision?.title==='Review the load' || decision?.title==='Review the variation' || decision?.title==='Reduce the hold target slightly'){status='review';reason=decision.detail;}
  const first=cohort[0]?.exercises[0],firstSets=first?working(first):[],lastSets=latest?working(latest):[];
  const allLoads=sets=>sets.length && sets.every(s=>s.weight!=null && Number.isFinite(Number(s.weight)));
  const fromWeight=allLoads(firstSets)?Math.min(...firstSets.map(s=>Number(s.weight))):null;
  const currentWeight=allLoads(lastSets)?Math.min(...lastSets.map(s=>Number(s.weight))):null;
  const effortOK=latest && lastSets.every(s=>s.rir==null || latest.targetRir==null || Number(s.rir)>=Number(latest.targetRir));
  const repsOK=latest && lastSets.every(s=>effectiveSetReps(latest,s)>=latest.repMin);
  const sameLoads=fromWeight!=null && currentWeight===fromWeight;
  // Lowest working set of the first and latest comparable sessions. Together
  // they read as "every working set reached at least weight × reps".
  const fromReps=first&&firstSets.length?Math.min(...firstSets.map(s=>effectiveSetReps(first,s))):null;
  const currentReps=latest&&lastSets.length?Math.min(...lastSets.map(s=>effectiveSetReps(latest,s))):null;
  const repGain=first && latest ? currentReps-fromReps : 0;
  if(cohort.length>=2 && effortOK && repsOK && (currentWeight>fromWeight && fromWeight!=null || sameLoads && repGain>0)){status='progressed';reason=currentWeight>fromWeight?'Higher working load with the prescribed repetitions and effort.':'More repetitions at the same working load.';}
  const substitutions=appearances.filter(w=>!w.adjustment && !isDeloadWorkout(w)).map(w=>w.exercises?.find(e=>e.id===exercise.id)).filter(Boolean);
  const frequency=new Map();for(const item of substitutions)if(item.exerciseId!==exercise.exerciseId)frequency.set(item.exerciseId,(frequency.get(item.exerciseId)||0)+1);
  // An old permanent plan edit is not evidence of a temporary replacement.
  const permanentChange=(state.planVersions||[]).some(v=>v.timestamp?.slice(0,10)>=block.startDate && v.program?.trainingBlock?.id===block.id && v.program.days?.some(d=>d.id===day.id && d.exercises?.some(e=>e.id===exercise.id && e.exerciseId!==exercise.exerciseId)));
  const candidates=!permanentChange && substitutions.length>=4 && [...frequency.values()].some(count=>count>=3) ? nextBlockReplacementChoices(state,exercise) : [];
  const replacement=!permanentChange && substitutions.length>=4 ? candidates.find(c=>(frequency.get(c.id)||0)>=3 && frequency.get(c.id)/substitutions.length>=.6) : null;
  const {gym}=baseGym(state);
  const preference=replacement && state.substitutionPreferences?.find?.(p=>p.sourceExerciseId===exercise.exerciseId && p.replacementExerciseId===replacement.id && p.gymProfileId===gym?.id);
  // Frequency alone permits a review suggestion, never an automatic replacement.
  const replacementReason=replacement?`${exerciseName(exercise)} was replaced with ${replacement.name} in ${frequency.get(replacement.id)} of ${substitutions.length} recorded non-deload sessions. Suitable for ${gym?.name||'your base equipment'}.`:null;
  if(replacement){status='review';reason=replacementReason;}
  const performance=exercisePerformance(comparable,exercise.exerciseId,{e1rmEligible:eligible(exercise)});
  return {id:exercise.id,dayId:day.id,name:exerciseName(exercise),exerciseId:exercise.exerciseId,status,reason,comparableSessions:cohort.length,fromWeight,currentWeight,fromReps,currentReps,repGain,decision,estimatedOneRepMax:performance.estimatedOneRepMax,replacement:replacement?{id:replacement.id,name:replacement.name,reason:replacementReason,preferred:Boolean(preference)}:null};
}
export function reviewTrainingBlock(state, block=state.program?.trainingBlock) {
  if(!block)return null;
  const archived=(state.completedTrainingBlocks||[]).find(item=>item.id===block.id);
  const sessionFeedback=summarizeSessionFeedback(authoritativeBlockWorkouts(state,block.id));
  if(archived?.reviewSummary && block.id!==state.program?.trainingBlock?.id)return {...clone(archived.reviewSummary),sessionFeedback};
  const program=block.id===state.program?.trainingBlock?.id ? state.program : archived?.program;
  const workouts=authoritativeBlockWorkouts(state,block.id),planned=workouts.filter(w=>!w.optionalSessionId);
  const rows=(program?.days||[]).flatMap(day=>(day.exercises||[]).map(e=>exerciseOutcome(state,block,day,e,planned)));
  const blockIds=new Set(workouts.map(w=>w.id));
  const superseded=new Set((state.workouts||[]).map(w=>w.supersedesCompletionId).filter(Boolean));
  const prEvents=prEventsForWorkouts((state.workouts||[]).filter(w=>!superseded.has(w.id)),{e1rmEligible:eligible}).filter(event=>blockIds.has(event.workoutId));
  // One record per exercise: the heaviest record-setting set of this block.
  const prBests={};
  for(const event of prEvents){
    const best=prBests[event.exerciseId];
    const types=[...new Set([...(best?.types||[]),event.type])];
    if(!best||event.weight>best.weight||event.weight===best.weight&&event.reps>best.reps)prBests[event.exerciseId]={exerciseId:event.exerciseId,weight:event.weight,reps:event.reps,date:event.date,types};
    else best.types=types;
  }
  const completedSlot=id=>planned.some(w=>w.trainingBlock.blockWorkoutId===id);
  const restSkip=item=>item.reason==='planned-rest';
  const restChoice=Object.values(block.deloadChoices||{}).find(choice=>choice?.mode==='rest');
  const weeks=(block.weeks||[]).map(raw=>{
    const week=effectiveTrainingBlockWeek(block,raw),refs=(week.workouts||[]).filter(ref=>!program?.days.find(d=>d.id===ref.programDayId)?.optional);
    const skips=(block.resolvedSkips||[]).filter(item=>refs.some(ref=>ref.id===item.blockWorkoutId)&&!completedSlot(item.blockWorkoutId));
    return {weekNumber:week.weekNumber,phase:week.phase,choice:block.deloadChoices?.[week.weekNumber]?.mode||null,planned:refs.length,
      completed:refs.filter(ref=>planned.some(w=>w.trainingBlock.blockWorkoutId===ref.id&&completedTraining(w))).length,
      skipped:skips.filter(item=>!restSkip(item)).length,plannedRest:skips.filter(restSkip).length};
  });
  return {blockId:block.id,name:block.name,totalWeeks:block.totalWeeks,startDate:block.startDate,completedAt:block.completedAt,completed:Boolean(block.completed),sessionFeedback,
    plannedSessions:block.weeks.reduce((sum,week)=>sum+week.workouts.filter(ref=>!program?.days.find(d=>d.id===ref.programDayId)?.optional).length,0),
    completedSessions:planned.filter(completedTraining).length,endedEarly:planned.filter(w=>w.endedEarly).length,
    // Planned recovery is a choice, not a missed session.
    skipped:new Set((block.resolvedSkips||[]).filter(item=>!restSkip(item)).map(item=>item.blockWorkoutId).filter(id=>!completedSlot(id))).size,
    plannedRestSessions:new Set((block.resolvedSkips||[]).filter(restSkip).map(item=>item.blockWorkoutId).filter(id=>!completedSlot(id))).size,
    plannedRest:restChoice?{weekNumber:restChoice.weekNumber,restFrom:restChoice.restFrom,restThrough:restChoice.restThrough}:null,weeks,
    optionalCompleted:workouts.filter(w=>w.optionalSessionId && loggedSets(w)>0).length,
    moved:planned.filter(w=>w.flexibleWeekMoved).length,adjusted:planned.filter(w=>w.adjustment).length,
    loggedSets:planned.reduce((sum,w)=>sum+loggedSets(w),0),prescribedSets:planned.reduce((sum,w)=>sum+(w.exercises||[]).reduce((n,e)=>n+working(e).length,0),0),
    progressed:rows.filter(r=>r.status==='progressed').length,held:rows.filter(r=>r.status==='held').length,review:rows.filter(r=>r.status==='review').length,
    prs:new Set(prEvents.map(event=>`${event.workoutId}:${event.exerciseId}`)).size,prExercises:Object.keys(prBests).length,prBests:Object.values(prBests),
    deloadCompleted:planned.some(w=>w.trainingBlock?.plannedDeload && completedTraining(w)),rows};
}
export function nextStartDate(state, now) {
  const date=new Date(now);date.setHours(12,0,0,0);
  const today=isoDay(date),alreadyTrained=(state.workouts||[]).some(w=>w.completedAt && dateOf(w)===today);
  if(alreadyTrained)date.setDate(date.getDate()+1);
  for(let i=0;i<24;i++){
    const rest=trainingRestForDate(state,isoDay(date));
    if(!rest)break;
    date.setTime(new Date(`${rest.restThrough}T12:00:00`).getTime());date.setDate(date.getDate()+1);
  }
  for(let i=0;i<7;i++){
    const weekday=new Intl.DateTimeFormat('en',{weekday:'short'}).format(date);
    if(state.program.days.some(day=>day.weekday===weekday))return isoDay(date);
    date.setDate(date.getDate()+1);
  }
  return today;
}
export function proposeNextBlock(state,{repeat=false,now=Date.now()}={}) {
  const block=state.program?.trainingBlock;
  if(!block?.completed)return {status:'unavailable',error:'Finish the remaining block sessions before reviewing the next block.'};
  const review=reviewTrainingBlock(state),changes=[];
  if(!repeat)for(const row of review.rows){
    if(row.replacement)changes.push({id:row.id,dayId:row.dayId,kind:'replacement',name:row.name,from:row.exerciseId,to:row.replacement.id,toName:row.replacement.name,reason:row.replacement.reason});
    else if(row.decision?.type==='progress' && Number.isFinite(row.decision.weight) && row.currentWeight!=null && row.decision.weight>row.currentWeight){
      let plateOptions=null;const gym=defaultGymProfile(state);
      if(gym && plateLoadingRelation(row.exerciseId)) {const setup=normalizePlateSetup(gym.plateSetup,state.profile.units),bar=selectedPlateBar(setup);const result=calculatePlateLoad({target:kgToPlateUnit(row.decision.weight,setup.unit),barWeight:bar.weight,plates:setup.plates});if(!result.exact)plateOptions={unit:setup.unit,lower:result.lower?.total??null,upper:result.upper?.total??null};}
      changes.push({id:row.id,dayId:row.dayId,kind:'load',name:row.name,from:row.currentWeight,to:row.decision.weight,reason:row.decision.detail,plateOptions});
    }
  }
  return {status:'ready',fingerprint:nextBlockFingerprint(state),sourceBlockId:block.id,repeat,startDate:nextStartDate(state,now),totalWeeks:block.totalWeeks,plannedDeloadWeek:block.plannedDeloadWeek,changes,review};
}
export function applyNextBlock(state, proposal, choices={}, {now=Date.now(),persist=null,editedProgram=null}={}) {
  if(!proposal || proposal.status!=='ready' || proposal.fingerprint!==nextBlockFingerprint(state) || proposal.sourceBlockId!==state.program?.trainingBlock?.id)return {status:'stale',state,error:'Your plan or training history changed. Review the next block again.'};
  if(state.activeWorkout || state.activeOptionalSession)return {status:'active',state,error:'Finish the active workout before starting the next block.'};
  const checked=proposeNextBlock(state,{repeat:proposal.repeat,now});
  if(checked.status!=='ready' || JSON.stringify(checked.changes)!==JSON.stringify(proposal.changes) || checked.startDate!==proposal.startDate)return {status:'stale',state,error:'The next block changed. Review it again.'};
  const next=clone(state),previousProgram=clone(state.program),block=state.program.trainingBlock;
  const nextId=`${block.id}:next`;
  for(const change of checked.changes){
    const choice=choices[change.id]??'keep';
    if(choice==='keep')continue;
    const exercise=next.program.days.find(d=>d.id===change.dayId)?.exercises.find(e=>e.id===change.id);
    if(!exercise)return {status:'stale',state,error:'An exercise changed. Review the next block again.'};
    if(change.kind==='load'){
      if(choice!=='recommendation')return {status:'invalid',state,error:'Review the working-load choice.'};
      exercise.nextBlockStartingLoad={blockId:nextId,weight:change.to,...(gymSpecificExercise(exercise) && state.defaultGymProfileId ? {gymProfileId:state.defaultGymProfileId} : {})};
      exercise.sets=exercise.sets.map(set=>({...set,weight:change.to,completed:false,rir:null}));
    }else{
      const id=choice==='recommendation'?change.to:choice;
      const candidate=nextBlockReplacementChoices(state,exercise).find(c=>c.id===id);
      if(!candidate || !isExerciseAllowed(candidate,baseGym(state).profile))return {status:'invalid',state,error:'This replacement no longer fits your base equipment or restrictions.'};
      delete exercise.importedExercise;delete exercise.importedName;delete exercise.originalImportedName;delete exercise.nextBlockStartingLoad;delete exercise.matchStatus;
      Object.assign(exercise,{exerciseId:id,exerciseSource:candidate.custom?'custom':'catalog',restSeconds:candidate.restSeconds,defaultIncrement:candidate.increment,measure:candidate.measure,loadRequirement:candidate.loadRequirement});
      if(candidate.custom){const record=state.customExercises.find(item=>item.id===id);exercise.importedExercise=customExerciseSnapshot(record);exercise.importedName=record.name;exercise.matchStatus='confirmed-custom';}
      exercise.sets=exercise.sets.map(set=>({...set,weight:null,completed:false,rir:null,sides:undefined,segments:undefined}));
    }
  }
  if(editedProgram){
    // The editor is seeded with the reviewed load and replacement choices.
    // Re-check the original proposal above before using any of its edits.
    if(editedProgram.id!==state.program.id || !editedProgram.days?.length)
      return {status:'invalid',state,error:'Review the weekly plan before starting the next block.'};
    const validation=validateProgram(editedProgram,null,{preserveSchedule:true});
    if(!validation.valid)return {status:'invalid',state,error:validation.errors[0]};
    next.program=clone(editedProgram);
    for(const day of next.program.days)for(const exercise of day.exercises){
      const start=exercise.nextBlockStartingLoad;
      if(!start)continue;
      const reviewed=previousProgram.days.find(d=>d.id===day.id)?.exercises.find(e=>e.id===exercise.id);
      if(start.blockId!==nextId || reviewed?.exerciseId!==exercise.exerciseId ||
        exercise.sets.some(set=>set.weight!==start.weight))delete exercise.nextBlockStartingLoad;
    }
    updatePlanAvailability(next.profile,previousProgram,next.program);
    checked.startDate=nextStartDate(next,now);
  }
  let archived=next.completedTrainingBlocks.find(item=>item.id===block.id);
  if(!archived){archived={...clone(block),program:previousProgram};next.completedTrainingBlocks.push(archived);}
  archived.reviewSummary=clone(checked.review);
  // Preserve the established week progression/deload definitions, but give all
  // logical workout obligations new identities. No completed sessions copied.
  const weeks=block.weeks.map(week=>({...clone(week),id:`${nextId}:week:${week.weekNumber}`,workouts:week.workouts.map(ref=>({...ref,id:`${nextId}:week:${week.weekNumber}:workout:${ref.programDayId}`}))}));
  next.program.trainingBlock=createTrainingBlock(next.program,{id:nextId,name:editedProgram && editedProgram.name!==previousProgram.name?editedProgram.name:block.name,startDate:checked.startDate,totalWeeks:block.totalWeeks,includeDeload:block.plannedDeloadWeek!=null,plannedDeloadWeek:block.plannedDeloadWeek,weeks});
  next.program.version=Number(previousProgram.version||1)+1;next.program.updatedAt=new Date(now).toISOString();
  next.todayAdaptation=null;next.flexibleWeek=null;next.weekScheduleOverrides={};next.workoutOccurrenceOverrides={};
  next.selectedDate=checked.startDate;next.selectedDay=new Intl.DateTimeFormat('en',{weekday:'short'}).format(new Date(`${checked.startDate}T12:00:00`));
  const repeat=checked.repeat && !editedProgram;
  addPlanVersion(next,{source:'Next block',reason:editedProgram?'Edited plan for next block':repeat?'Repeated completed block after review':'Started next block after evidence review',summary:repeat?`Repeated ${block.name}`:`Started next ${next.program.trainingBlock.name}`,previousProgram,timestamp:now});
  if(persist){
    let saved=false;
    try { saved=Boolean(persist(next)); } catch { /* Storage adapters may throw on quota or access failure. */ }
    if(!saved)return {status:'persistence-failed',state,error:'ROOK couldn’t save the next block. Your completed block and plan are unchanged. Try again.'};
  }
  return {status:'applied',state:next};
}
