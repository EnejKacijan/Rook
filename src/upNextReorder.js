import {refreshWorkoutWarmup} from './domain.js';
import {canRemoveUpNext,hasLoggedExerciseProgress,hasLoggedWorkingSets} from './upNextRemoval.js';

export function canMoveCurrentToUpNext(workout,id) {
  const index=workout?.exerciseIndex ?? -1;
  const current=workout?.exercises?.[index],next=workout?.exercises?.[index+1];
  return Boolean(current?.id===id && next && !current.supersetId && !next.supersetId &&
    !hasLoggedWorkingSets(current) && !hasLoggedExerciseProgress(workout,next.id));
}

// Ramp prescriptions can change when a lift moves later. Keep the actual
// checked ramp sets with that lift instead of checking off newly suggested loads.
function preserveMovedRamp(workout, previousStage, exerciseIndex) {
  const warmup = workout.warmup;
  if (!warmup || !previousStage?.rampUpSets?.some(entry => entry.sets.some(set => set.completed))) return;
  const {exerciseInstanceId, general, movementPreparation, instructions, estimatedMinutes, ...stage} = previousStage;
  const rampUpSets = stage.rampUpSets.map(entry => ({...structuredClone(entry), exerciseIndex}));
  const minutesBeforeRamps = [...(general || []), ...(movementPreparation || [])].reduce((sum,item) => sum + (item.minutes || 0), 0);
  const rampMinutes = estimatedMinutes == null
    ? Math.ceil(rampUpSets.reduce((sum,entry) => sum + entry.sets.length, 0) * 0.5)
    : estimatedMinutes - minutesBeforeRamps;
  const moved = {...stage, exerciseInstanceId, exerciseIndex, general:[], movementPreparation:[],
    estimatedMinutes:Math.max(1,rampMinutes), rampUpSets};
  warmup.stages = [...warmup.stages.filter(item => item.exerciseInstanceId !== exerciseInstanceId), moved]
    .sort((a,b) => a.exerciseIndex - b.exerciseIndex);
  warmup.rampUpSets = [...warmup.rampUpSets.filter(entry => entry.exerciseInstanceId !== exerciseInstanceId), ...rampUpSets]
    .sort((a,b) => a.exerciseIndex - b.exerciseIndex);
}

export function moveCurrentToUpNext(state,{sessionId,currentId,nextId}) {
  const active=state.activeWorkout;
  if(active?.id!==sessionId || !canMoveCurrentToUpNext(active,currentId) ||
    active.exercises[active.exerciseIndex+1]?.id!==nextId)return state;
  const exercises=[...active.exercises],index=active.exerciseIndex;
  [exercises[index],exercises[index+1]]=[exercises[index+1],exercises[index]];
  const workout={...active,exercises,updatedAt:Date.now()};
  refreshWorkoutWarmup(workout,state.profile,state.program);
  const previousStage = active.warmup?.stages?.find(stage => stage.exerciseInstanceId === currentId);
  preserveMovedRamp(workout, previousStage, index + 1);
  return {...state,activeWorkout:workout};
}

// Started work and supersets are barriers, not merely disabled drag sources.
export function upNextReorderGroups(workout) {
  const groups=[];let group=null;
  for(const entry of workout?.exercises?.slice(workout.exerciseIndex+1)||[]) {
    if(!canRemoveUpNext(workout,entry.id)){group=null;continue;}
    if(!group){group={id:entry.id,ids:[]};groups.push(group);}
    group.ids.push(entry.id);
  }
  return groups.filter(group=>group.ids.length>1);
}
export function reorderUpNext(state,{sessionId,currentId,exerciseId,expectedIds,beforeId=null}) {
  const active=state.activeWorkout;
  if(!active||active.id!==sessionId||active.exercises[active.exerciseIndex]?.id!==currentId)return state;
  const group=upNextReorderGroups(active).find(item=>item.ids.includes(exerciseId));
  if(!group||!Array.isArray(expectedIds)||group.ids.length!==expectedIds.length||group.ids.some((id,i)=>id!==expectedIds[i]))return state;
  const ids=group.ids.filter(id=>id!==exerciseId);
  const target=beforeId===null?ids.length:ids.indexOf(beforeId);
  if(target<0)return state;
  ids.splice(target,0,exerciseId);
  if(ids.every((id,i)=>id===group.ids[i]))return state;
  const byId=new Map(active.exercises.map(entry=>[entry.id,entry]));
  let index=0;const eligible=new Set(group.ids);
  const workout={...active,exercises:active.exercises.map(entry=>eligible.has(entry.id)?byId.get(ids[index++]):entry),updatedAt:Date.now()};
  refreshWorkoutWarmup(workout,state.profile,state.program);
  return {...state,activeWorkout:workout};
}
export function upNextMoveRequest(workout,exerciseId,direction) {
  const group=upNextReorderGroups(workout).find(item=>item.ids.includes(exerciseId));
  if(!group)return null;
  const index=group.ids.indexOf(exerciseId),target=index+direction;
  if(target<0||target>=group.ids.length)return null;
  const remaining=group.ids.filter(id=>id!==exerciseId);
  return {sessionId:workout.id,currentId:workout.exercises[workout.exerciseIndex].id,exerciseId,expectedIds:group.ids,beforeId:remaining[target]??null};
}
