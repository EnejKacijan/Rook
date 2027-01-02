import {calendarDate,currentWeekSchedule,estimateWorkoutMinutes,uid,validateProgram,weekday,weekKey} from './domain.js';
import {addCalendarDays} from './flexibleWeek.js';
import {workoutPerformedDate,withoutSupersededOutsideCompletions} from './workoutDates.js';
import {reusableWorkoutStructure} from './workoutTemplateSchema.js';
import {createTrainingBlock} from './trainingBlocks.js';
import {nextStartDate} from './blockReview.js';
import {readCoachMemory} from './coachMemory.js';

function weekSessions(state,offset,logged) {
  const start=addCalendarDays(weekKey(),offset),end=addCalendarDays(start,6);
  if(!logged)return currentWeekSchedule(state,calendarDate(start),{includeDuration:false})
    .filter(item=>item.scheduledDate>=start && item.scheduledDate<=end)
    .map(item=>({date:item.scheduledDate,day:item.workout}));
  return withoutSupersededOutsideCompletions(state.workouts||[])
    .filter(w=>w.completedAt)
    .map(workout=>({date:workoutPerformedDate(workout),workout}))
    .filter(({date})=>date>=start && date<=end)
    .sort((a,b)=>a.date.localeCompare(b.date))
    .map(({date,workout})=>({date,day:reusableWorkoutStructure(workout)}));
}

// Use the calendar's actual placements, including temporary moves. A logged
// week uses saved prescriptions, never personal records as new weight targets.
export function copyWeek(state,{offset,logged}) {
  if(![0,-7].includes(offset)||typeof logged!=='boolean')throw Error('source');
  const sessions=weekSessions(state,offset,logged);
  if(!sessions.length)throw Error('empty');
  if(new Set(sessions.map(s=>s.date)).size!==sessions.length)throw Error('overlap');
  const memory=readCoachMemory(state.coachMemory);
  const program=structuredClone(state.program);
  const block=program.trainingBlock;
  delete program.trainingBlock;
  program.id=uid('program');
  program.version=1;
  program.createdAt=new Date().toISOString();
  program.userEdited=true;
  program.weekdaysPinned=true;
  if(logged || sessions.length!==state.program.days.length){
    program.name='Weekly plan';
    program.source=program.source==='ai-import'?'ai-import':'manual';
    program.templateId='manual';
    delete program.trainingStructure;
    delete program.splitPreference;
  }
  program.days=sessions.map(({date,day})=>{
    if(!day?.exercises?.length)throw Error('unavailable');
    const copy=structuredClone(day);
    copy.id=uid('day');
    copy.weekday=weekday(calendarDate(date));
    copy.name=copy.workoutName||copy.name;
    copy.workoutName=copy.name;
    delete copy.scheduledFrom;
    delete copy.trainingBlock;
    const groups=new Map();
    for(const entry of copy.exercises){
      if(memory.avoidIds.includes(entry.exerciseId))throw Error('memory');
      entry.id=uid('exercise');
      delete entry.blockPrescription;
      delete entry.blockTargetReasons;
      if(entry.supersetId){
        if(!groups.has(entry.supersetId))groups.set(entry.supersetId,uid('superset'));
        entry.supersetId=groups.get(entry.supersetId);
      }
      entry.sets=entry.sets.map(set=>({...set,id:uid('set'),completed:false}));
    }
    return copy;
  });
  const days=program.days.map(day=>day.weekday);
  const profile={...state.profile,daysPerWeek:days.length,availableDays:days};
  program.profileSnapshot={...program.profileSnapshot,daysPerWeek:days.length,availableDays:days};
  for(const day of program.days){
    day.estimatedMinutes=estimateWorkoutMinutes(day,profile,program);
    if(day.estimatedMinutes>memory.limits[day.weekday])throw Error('memory');
  }
  if(!validateProgram(program,{...profile,sessionMinutes:null},{preserveSchedule:true}).valid)throw Error('incompatible');
  const startDate=nextStartDate({...state,program},Date.now());
  program.trainingBlock=createTrainingBlock(program,{startDate,totalWeeks:block?.totalWeeks,
    includeDeload:!block||block.plannedDeloadWeek!=null,plannedDeloadWeek:block?.plannedDeloadWeek});
  program.rotationStartDate=startDate;
  return {program,profile};
}
