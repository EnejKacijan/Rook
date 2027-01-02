import { compatibleReplacementCandidates, exerciseCatalog, exerciseName, exerciseLoadRequirement, exerciseMeasure,
  estimateWorkoutMinutes, isExerciseAutoGeneratable, validateProgram, weeklyDirectVolume } from './domain.js';
import { addPlanVersion } from './planHistory.js';
import { readCoachMemory } from './coachMemory.js';

export const planEntries=program=>program.days.flatMap(d=>d.exercises);
const ids=day=>day.exercises.map(e=>e.exerciseId);
export function comparePlans(before,after){
  const summary=program=>{
    const entries=planEntries(program);
    const names=new Map(entries.map(e=>[e.exerciseId,exerciseName(e)]));
    return {names,volume:weeklyDirectVolume(program),sets:entries.reduce((n,e)=>n+e.sets.length,0),
      minutes:program.days.reduce((n,d)=>n+(Number(d.estimatedMinutes)||0),0),days:program.days.length};
  };
  const a=summary(before),b=summary(after);
  const swaps=[];
  if(before.id===after.id){
    for(const day of after.days){
      const oldDay=before.days.find(row=>row.id===day.id);
      for(const entry of day.exercises){
        const old=oldDay?.exercises.find(row=>row.id===entry.id);
        if(old&&old.exerciseId!==entry.exerciseId)swaps.push([day.weekday,exerciseName(old),exerciseName(entry)]);
      }
    }
  }
  const difference=(left,right)=>Array.from(left.names).filter(([id])=>!right.names.has(id)).map(([,name])=>name);
  return {minutes:[a.minutes,b.minutes],sets:[a.sets,b.sets],days:[a.days,b.days],
    added:difference(b,a),removed:difference(a,b),swaps,
    volume:Object.keys(a.volume).filter(key=>a.volume[key]||b.volume[key]).map(key=>[key,a.volume[key],b.volume[key]])};
}

function replace(day,entry,item){
  // Keep the slot, its superset, sets and targets. Never transfer loads across movements.
  const replacement={...entry,exerciseId:item.id,defaultIncrement:item.increment,loadRequirement:exerciseLoadRequirement(item),
    sets:entry.sets.map(set=>({...set,weight:null,completed:false,rir:null}))};
  for(const field of ['importedExercise','importedName','originalImportedName','measure','exerciseSource','matchStatus','templatePrescription','weightSource','workingWeight'])
    delete replacement[field];
  day.exercises[day.exercises.indexOf(entry)]=replacement;
}
function alternatives(day,entry,profile,avoidIds,candidates){
  if(!exerciseCatalog[entry.exerciseId] || entry.partialPrescription || entry.exerciseSource==='custom')return [];
  return compatibleReplacementCandidates(entry,profile,ids(day),{candidates,excludedExerciseIds:avoidIds})
    .filter(item=>!ids(day).includes(item.id)&&!avoidIds.includes(item.id)&&isExerciseAutoGeneratable(item,profile)&&exerciseMeasure(item)===exerciseMeasure(entry));
}

function keepExercises(program,profile,locks,avoidIds){
  const present=()=>new Set(planEntries(program).map(e=>e.exerciseId));
  for(const id of locks){
    if(avoidIds.includes(id))throw Error('locked');
    if(present().has(id))continue;
    const item=exerciseCatalog[id];
    if(!item||!isExerciseAutoGeneratable(item,profile))throw Error('locked');
    const slots=program.days.flatMap(day=>day.exercises.filter(e=>!locks.includes(e.exerciseId) &&
      alternatives(day,e,profile,avoidIds,[item]).length).map(e=>({day,e})));
    const slot=slots.find(({e})=>avoidIds.includes(e.exerciseId))||slots.find(({e})=>e.slotPatterns?.includes(item.pattern))||slots[0];
    if(!slot)throw Error('locked');
    replace(slot.day,slot.e,item);
  }
}

// Move compatible accessory work first. When a hard time limit still requires
// less volume, trim sets and keep the main lifts and paired exercises intact.
export function shortenDay(program,profile,day,target,limits={},locks=[],allowRemoval=false){
  const duration=d=>estimateWorkoutMinutes(d,profile,program);
  const movable=e=>!e.supersetId&&!e.protectedPrioritySets&&!locks.includes(e.exerciseId)&&e.programmingRole==='accessory';
  for(const e of day.exercises.slice().reverse().filter(movable)){
    if(duration(day)<=target||day.exercises.length<=2)break;
    const pattern=exerciseCatalog[e.exerciseId]?.pattern;
    if(!pattern)continue;
    const to=program.days.filter(d=>d!==day&&!d.optional&&d.location===day.location&&d.exercises.length<8&&
      !ids(d).includes(e.exerciseId)&&d.exercises.some(row=>exerciseCatalog[row.exerciseId]?.pattern===pattern))
      .sort((a,b)=>duration(a)-duration(b)).find(d=>duration({...d,exercises:[...d.exercises,e]})<=Math.min(limits[d.weekday]??Infinity,profile.sessionMinutes||60));
    if(to){
      to.exercises.push(e);
      day.exercises.splice(day.exercises.indexOf(e),1);
      to.estimatedMinutes=duration(to);
    }
  }
  while(duration(day)>target){
    const choices=day.exercises.slice().reverse().filter(e=>!e.supersetId&&!locks.includes(e.exerciseId)&&
      e.sets.length>(movable(e)?1:2)).sort((a,b)=>Number(movable(b))-Number(movable(a))||b.sets.length-a.sets.length);
    if(choices.length)choices[0].sets.pop();
    else {
      const drop=allowRemoval&&day.exercises.length>2&&day.exercises.slice().reverse().find(movable);
      if(!drop)break;
      day.exercises.splice(day.exercises.indexOf(drop),1);
    }
  }
  day.estimatedMinutes=duration(day);
  return day.estimatedMinutes<=target;
}

export function personalizePlan(state,program,profile,request){
  const saved=readCoachMemory(state.coachMemory);
  const avoidIds=[...new Set([...saved.avoidIds,...(request.avoidIds||[])])];
  const limits={...saved.limits,...request.limits};
  if(avoidIds.some(id=>!Object.hasOwn(exerciseCatalog,id)))throw Error('avoid');
  const locks=request.lockedIds||[];
  const refresh=request.scope==='exercises';
  if(!Array.isArray(locks)||locks.some(id=>!planEntries(state.program).some(e=>e.exerciseId===id)))throw Error('locked');
  keepExercises(program,profile,locks,avoidIds);
  const original=new Set(planEntries(state.program).map(e=>e.exerciseId));
  let swaps=0;
  for(const day of program.days){
    let changed=false;
    for(const entry of day.exercises.slice()){
      const avoid=avoidIds.includes(entry.exerciseId);
      if(!avoid && (!refresh||changed||locks.includes(entry.exerciseId)))continue;
      const options=alternatives(day,entry,profile,avoidIds);
      const item=options.find(c=>!original.has(c.id))||options[0];
      if(!item){if(avoid)throw Error('avoid');continue;}
      replace(day,entry,item);
      swaps++;
      changed=true;
    }
  }
  if(refresh&&!swaps)throw Error('no-swap');
  if(refresh||locks.length||avoidIds.length||Object.keys(limits).length){
    for(const day of program.days)day.estimatedMinutes=estimateWorkoutMinutes(day,profile,program);
    for(const day of program.days){
      const limit=limits[day.weekday];
      if(!limit||day.estimatedMinutes<=limit)continue;
      if(refresh||!shortenDay(program,profile,day,limit,limits,locks,true))throw Error('limit');
      program.userEdited=true;
    }
  }
  const finalIds=new Set(planEntries(program).map(e=>e.exerciseId));
  if(locks.some(id=>!finalIds.has(id)))throw Error('locked');
  if(avoidIds.some(id=>finalIds.has(id)))throw Error('avoid');
  if(program.days.some(day=>day.estimatedMinutes>limits[day.weekday]))throw Error('limit');
  return program;
}

export function saveCoachEdit(state,program,reason,persist){
  if(state.activeWorkout||state.activeOptionalSession||state.program?.trainingBlock?.completed||
    state.program?.id!==program.id||!validateProgram(program,state.profile).valid)throw Error('Review your current plan again before saving.');
  const next=structuredClone(state);
  next.program=structuredClone(program);
  next.program.version=Number(state.program.version||1)+1;
  next.program.updatedAt=new Date().toISOString();
  next.program.userEdited=true;
  addPlanVersion(next,{previousProgram:state.program,source:'Coach',reason});
  if(!persist(next))throw Error('ROOK couldn’t save this change. Your current plan is unchanged.');
  return next;
}
