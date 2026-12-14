import {nextWorkoutAdvice} from './nextWorkoutAdvice.js';
import {progressionComparableSet} from './advancedLogging.js';
import {userEditedWeight} from './workoutWeightChanges.js';

const loadFields=['weight','touched','weightEntryMode','weightProvenance','weightSourceSetId'];
const repFields=['reps','touched','repsEntryMode','repsSourceSetId'];
const eligible = set => set && !set.completed && set.planned !== false && !set.added &&
  progressionComparableSet(set) && !set.segments?.length && !Object.values(set.sides || {}).some(side => side.completed);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function progressionApplyTargets(exercise,advice){
  if(advice?.afterDeload)return [];
  const deload=advice?.deloadSuggestion;
  if(deload) return (exercise?.sets || []).filter(set => {
    if (!eligible(set) || set.completedAt || set.touched && !set.weightEntryMode && !set.repsEntryMode && !set.rirEntryMode) return false;
    if (deload.field === 'reps') return !set.sides && !set.repsEntryMode &&
      (set.reps == null || set.reps > deload.value);
    return !userEditedWeight(set) && !['manual','history'].includes(set.weightEntryMode) && set.weightProvenance !== 'explicit' &&
      (Number(set.weight) > deload.value || set.weight == null && set.weightProvenance !== 'history');
  });
  const increase=advice?.repIncrease;
  if(increase){
    const set=exercise?.sets?.[increase.setIndex];
    if(!eligible(set)||set.sides||set.repsEntryMode||
      set.touched&&!set.weightEntryMode&&!set.rirEntryMode) return [];
    const load=Number(set.weight)>0?Number(set.weight):null;
    return set.reps===increase.from&&load===increase.load ? [set] : [];
  }
  if(!(advice?.weight>0)||!(advice.fromWeight>0))return [];
  return (exercise?.sets||[]).filter(set=>eligible(set)&&
    !userEditedWeight(set)&&!(set.touched&&!set.weightEntryMode&&!set.weightProvenance)&&
    (set.weight==null||set.weight===''||Number(set.weight)===advice.fromWeight));
}
export function prepareProgressionApply(state,{sessionId,exerciseId,advice,units}){
  const workout=state.activeWorkout,exercise=workout?.exercises[workout.exerciseIndex];
  if(workout?.id!==sessionId||exercise?.id!==exerciseId||state.profile.units!==units)throw Error('This workout changed. Review the suggestion again.');
  const current=nextWorkoutAdvice(exercise,state.workouts,state.profile,state);
  if(!same(current,advice))throw Error('The suggestion changed. Review it again before applying.');
  const targets=progressionApplyTargets(exercise,current),ids=new Set(targets.map(set=>set.id));
  if(!targets.length)return {state,record:null,count:0};
  const patches=[];let previous=null;
  const sets=exercise.sets.map(set=>{
    if(!ids.has(set.id)){previous=null;return set;}
    const after={...set,touched:true};
    const deload=current.deloadSuggestion;
    const changesReps=current.repIncrease || deload?.field==='reps';
    const fields=changesReps?repFields:loadFields;
    if(changesReps){
      Object.assign(after,{reps:deload?.value ?? current.repIncrease.to,repsEntryMode:deload?'deload':'progression'});
      delete after.repsSourceSetId;
    }else{
      Object.assign(after,{weight:deload?.value ?? current.weight,weightEntryMode:previous?'auto':'manual',weightProvenance:deload?'deload':'progression'});
      if(previous)after.weightSourceSetId=previous.id;else delete after.weightSourceSetId;
    }
    patches.push({setId:set.id,after:structuredClone(after),patch:fields.map(key=>({key,existed:Object.hasOwn(set,key),value:structuredClone(set[key])}))});
    previous=after;return after;
  });
  return {state:{...state,activeWorkout:{...workout,updatedAt:Date.now(),exercises:workout.exercises.map(item=>item===exercise?{...exercise,sets}:item)}},
    count:patches.length,record:{sessionId,exerciseId,units,patches}};
}
