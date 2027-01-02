import {exerciseLoadRequirement,exerciseMeasure} from './domain.js';
import {loggingModeOf,setTypeOf} from './advancedLogging.js';
import {previousWorkingSetValues} from './freestyleWorkout.js';
import {importedSetComparable} from './historicalSetSemantics.js';
import {progressionHistory} from './progressionHistory.js';
import {workoutPerformedDate} from './workoutDates.js';
import {exerciseInPlannedSlot} from './workoutExerciseSlots.js';

const ordinary=set=>setTypeOf(set)==='standard'&&!set.segments?.length;
const workingSet=set=>ordinary(set)&&!/^warm[\s_-]?up$/i.test(set.importSetType||set.rawImport?.setType||set.setType);
export const supportsPlannedLoads=exercise=>exerciseMeasure(exercise)==='reps'&&
  exerciseLoadRequirement(exercise)!=='none'&&loggingModeOf(exercise)!=='per_side'&&
  exercise.sets.length>0&&exercise.sets.every(ordinary)&&exercise.trackingSupport!=='history-only';

function reusableWeights(exercise,latest){
  if(!latest||!supportsPlannedLoads(exercise))return null;
  const logged=latest.sets.map(set=>{
    const weight=set.completed&&importedSetComparable(set)?previousWorkingSetValues(exercise,set).weight:null;
    return Number.isFinite(weight)&&weight>0?weight:null;
  });
  // Match by working-set number. Only extend a complete series. A skipped
  // or unknown set never shifts the following loads or clears a plan value.
  const extra=logged.every(weight=>weight!==null)&&latest.entry.sets.every(ordinary)?logged.at(-1):null;
  const weights=exercise.sets.map((_,index)=>index<logged.length?logged[index]:extra);
  return weights.some(weight=>weight!==null)?weights:null;
}

export function planWeightHistory(workouts,exercise,slot=null){
  const direct=[],fallback=[];
  const compatible=entry=>entry.exerciseId===exercise.exerciseId&&
    (entry.importRole||null)===(exercise.importRole||null)&&
    exerciseMeasure(entry)===exerciseMeasure(exercise)&&
    exerciseLoadRequirement(entry)===exerciseLoadRequirement(exercise)&&loggingModeOf(entry)===loggingModeOf(exercise);
  for(const workout of progressionHistory(workouts||[])){
    const planned=slot&&exerciseInPlannedSlot(workout,slot);
    const exact=planned&&compatible(planned);
    const matches=exact?[planned]:(workout.exercises||[]).filter(compatible);
    const entry=matches.find(entry=>entry.id===exercise.id)||(matches.length===1?matches[0]:null);
    if(!entry)continue;
    const sets=entry.sets.filter(workingSet);
    if(!sets.some(set=>set.completed))continue;
    const bucket=exact?direct:fallback;
    bucket.push({id:workout.id,date:workoutPerformedDate(workout),completedAt:workout.completedAt,entry,sets});
  }
  // Prefer this workout's own history. Rebuilding a plan creates new entry
  // IDs, so a unique match for the same lift can supply its first weights.
  const rows=direct.length?direct:fallback;
  rows.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||new Date(b.completedAt)-new Date(a.completedAt));
  return {rows:rows.slice(0,5),reusable:reusableWeights(exercise,rows[0])};
}
