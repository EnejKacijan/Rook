import {exerciseName,isoDay,saveState,weekKey} from './domain.js';
import {actionableMissedSession,flexibleSessionById,missedFlexibleSessions,proposeFlexibleWeek,applyFlexibleWeek,flexibleReviewFingerprint} from './flexibleWeek.js';
import {advanceTrainingBlockAfterWorkout,resolveTrainingBlockSkips} from './trainingBlocks.js';
import {temporaryPlanBlockSkipRecords} from './temporaryPlan.js';

// The stored format also includes dates for existing backups and cloud clients.
export function missedReminderKey(state, missed = missedFlexibleSessions(state)) {
 return JSON.stringify(missed.map(s=>JSON.stringify([s.logicalSessionId,s.scheduledDate,s.originalDate])).sort());
}

function readMissedReminder(key) {
 try {
  const receipt=JSON.parse(key);
  if(!Array.isArray(receipt))return [];
  return receipt.map(entry=>JSON.parse(entry)).filter(entry=>Array.isArray(entry)&&entry.length===3&&entry.every(value=>typeof value==='string'));
 } catch { return []; }
}

export function isMissedReminderHidden(state, missed = missedFlexibleSessions(state)) {
 if(!missed.length || !state.dismissedMissedReminderKey)return false;
 const hiddenDates=new Map(readMissedReminder(state.dismissedMissedReminderKey).map(([id,date])=>[id,date]));
 return missed.every(session=>hiddenDates.get(session.logicalSessionId)===session.scheduledDate);
}

export function dismissMissedReminder(state,{persist=saveState,missed=missedFlexibleSessions(state)}={}) {
 const start=weekKey(isoDay());
 const byId=new Map(readMissedReminder(state.dismissedMissedReminderKey)
  .filter(([id,date])=>date>=start || state.flexibleWeek?.sessions?.[id]?.scheduledDate>=start)
  .map(entry=>[entry[0],entry]));
 for(const session of missed)byId.set(session.logicalSessionId,[session.logicalSessionId,session.scheduledDate,session.originalDate]);
 const next={...state,dismissedMissedReminderKey:JSON.stringify([...byId.values()].map(entry=>JSON.stringify(entry)).sort())};
 if(!persist(next))throw Error('Couldn’t save this preference. The reminder is still visible. Try again.');
 return next;
}
export function canUndoMissedReminderHide(state,key) {
 return state.dismissedMissedReminderKey===key && isMissedReminderHidden(state);
}
export function undoMissedReminderHide(state,key,{persist=saveState,previousKey=null}={}) {
 if(!canUndoMissedReminderHide(state,key))throw Error('The missed-workout reminder changed.');
 const next={...state,dismissedMissedReminderKey:previousKey};
 if(!persist(next))throw Error('Couldn’t save Undo. The reminder is still hidden. Try again.');
 return next;
}
// Same guarded schedule snapshot for Move and Skip. Visibility is deliberately
// excluded: undoing a schedule action must never undo a reminder preference.
export function missedRecoveryUndo(before,after,sessionId) {
 const keys=['program','flexibleWeek','weekScheduleOverrides','workoutOccurrenceOverrides','todayAdaptation']
  .filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]));
 return {sessionId,today:isoDay(),fingerprint:flexibleReviewFingerprint(after),
  changedFingerprint:JSON.stringify(keys.map(key=>after[key])),
  before:structuredClone(Object.fromEntries(keys.map(key=>[key,before[key]])))};
}
export function canUndoMissedRecovery(state,undo) {
 return Boolean(undo && undo.today===isoDay() && undo.fingerprint===flexibleReviewFingerprint(state) &&
  (!undo.changedFingerprint || undo.changedFingerprint===JSON.stringify(Object.keys(undo.before).map(key=>state[key]))));
}
export function undoMissedRecovery(state,undo,{persist=saveState}={}) {
 if(!canUndoMissedRecovery(state,undo))throw Error('The schedule or workouts changed. This action can no longer be undone here.');
 const next={...state,...structuredClone(undo.before)};
 if(!missedFlexibleSessions(next).some(item=>item.logicalSessionId===undo.sessionId))throw Error('This occurrence is no longer missed.');
 if(!persist(next))throw Error('Couldn’t save Undo. The schedule is unchanged. Try again.');
 return next;
}

export function skipMissedOccurrence(state,sessionId,{persist=saveState}={}) {
 if(!missedFlexibleSessions(state).some(item=>item.logicalSessionId===sessionId))throw Error('This occurrence is no longer an actionable missed workout.');
 const proposal=proposeFlexibleWeek(state,{mode:'skip',sessionId});
 const result=applyFlexibleWeek(state,proposal,{adaptationChoice:'restore'});
 if(result.status!=='applied')throw Error(result.error||'This session changed. Review it again.');
 if(!persist(result.state))throw Error('Couldn’t save the skip. This session is still missed. Try Skip this session again.');
 return {state:result.state,undo:missedRecoveryUndo(state,result.state,sessionId)};
}
export function undoMissedSkip(state,undo,{persist=saveState}={}) {
 if(!canUndoMissedRecovery(state,undo))throw Error('The schedule or workouts changed. This skip can no longer be undone here.');
 const next={...state,...structuredClone(undo.before)};
 if(!missedFlexibleSessions(next).some(item=>item.logicalSessionId===undo.sessionId))throw Error('This occurrence is no longer missed.');
 if(!persist(next))throw Error('Couldn’t save Undo. The workout remains skipped. Try again.');
 return next;
}

export function outsideWorkoutExerciseChecklist(state, workout) {
  if (workout?.source !== 'outside-app') return null;
  if (workout.outsideExerciseChecklist) return workout.outsideExerciseChecklist;
  // Older outside completions have no snapshot. Only the exact occurrence
  // can supply the checklist, and the first save freezes those names.
  if (!workout.logicalSessionId) return null;
  const occurrence = flexibleSessionById(state, workout.logicalSessionId, isoDay(), {includeDuration:false});
  const names = occurrence?.scheduledDate === workout.workoutDateKey
    ? occurrence?.workout?.exercises?.map(exerciseName)
    : null;
  return names?.length ? {names} : null;
}

export function saveOutsideWorkoutExercises(state, workoutId, original, completed) {
  const workout = state.workouts.find(item => item.id === workoutId);
  const checklist = outsideWorkoutExerciseChecklist(state, workout);
  if (!checklist || !original ||
    JSON.stringify([checklist.names,checklist.completed]) !== JSON.stringify([original.names,original.completed]))
    throw new Error('The saved exercises changed. Reopen this workout and try again.');
  if (!Array.isArray(completed) || completed.length !== checklist.names.length || completed.some(value => typeof value !== 'boolean'))
    throw new Error('Review the exercise list and try again.');
  if (checklist.completed?.every((value, index) => value === completed[index])) return state;
  return {...state, workouts: state.workouts.map(item => item === workout
    ? {...item, outsideExerciseChecklist:{...checklist, completed:[...completed]}}
    : item)};
}

export function markMissedWorkoutPerformed(state, sessionId, now = new Date()) {
  if (state.activeWorkout || state.activeOptionalSession)
    throw new Error('Finish your active workout before marking another as done.');
  const today = isoDay(now);
  const missed = flexibleSessionById(state, sessionId, today, { includeDuration: false });
  if (missed?.status !== 'missed' || missed.scheduledDate >= today || missed.workout?.optional)
    throw new Error('This workout is no longer marked as missed. Review the current schedule.');

  // Schedule identity and a confirmed calendar date are enough to credit
  // attendance. Keep all measurements absent when they were never logged.
  const id = 'outside-app:' + sessionId;
  const previous = (state.workoutCorrections || []).find(correction =>
    correction.type === 'delete-outside-app-completion' && correction.targetCompletedWorkoutId === id);
  const trainingBlock = previous ? previous.trainingBlock :
    actionableMissedSession(state, missed, today) ? missed.workout.trainingBlock : null;
  const workout = {
    id,
    source: 'outside-app',
    status: 'completed',
    name: missed.workout.name,
    programDayId: missed.workoutId,
    logicalSessionId: missed.logicalSessionId,
    sourcePlanSlotId: missed.logicalSessionId,
    originalScheduledDate: missed.originalDate,
    canonicalPlanDate: missed.scheduledDate,
    workoutDateKey: missed.scheduledDate,
    completedAt: missed.scheduledDate,
    flexibleWeekMoved: missed.originalDate !== missed.scheduledDate,
    exercises: [],
    outsideExerciseChecklist: {names:missed.workout.exercises.map(exerciseName)},
    ...(trainingBlock && {trainingBlock: structuredClone(trainingBlock)}),
  };
  const next = { ...state, workouts: [...state.workouts, workout] };
  const block = state.program?.trainingBlock;
  if (!block || block.completed || trainingBlock?.blockId !== block.id || trainingBlock.blockWeekNumber !== block.currentWeek) return next;
  next.program = structuredClone(state.program);
  next.completedTrainingBlocks = [...(state.completedTrainingBlocks || [])];
  const confirmedAt = now.toISOString();
  const skipRecords = temporaryPlanBlockSkipRecords(next, { ...workout, temporaryPlanAdjustment:missed.workout.temporaryPlanAdjustment })
    .filter(record => record.blockId === block.id);
  return resolveTrainingBlockSkips(advanceTrainingBlockAfterWorkout(next, { ...workout, completedAt:confirmedAt }), skipRecords, confirmedAt);
}
