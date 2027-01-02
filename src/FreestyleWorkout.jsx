import {NavigationChevron} from './NavigationChevron.jsx';
import React, { useMemo, useState } from 'react';
import {workoutGymId} from './gymProfiles.js';
import { gymSpecificExercise, exerciseMeasure, displayWeight, isoDay, isSessionAddedExercise } from './domain.js';
import { startFreestyleWorkout, freestylePreviousSets, freestyleEffortLimit, previousValuesSetEligible, previousWorkingSetValues, previousWorkingSetSource } from './freestyleWorkout.js';
import {PreviousValuesHelper} from './PreviousValuesHelper.jsx';
import './freestyleWorkout.css';
import { completedWorkoutsForDate } from './completedWorkoutsForDate.js';
import { importedSessionTimeLabel } from './historicalSetSemantics.js';
import { ExerciseNavigationButton } from './ExerciseNavigationButton.jsx';
import { setTypeOf } from './advancedLogging.js';
import {isDeloadWorkout} from './progressionHistory.js';
import { LoggedWorkoutFacts } from './CompletedSessionOverview.jsx';
import { workoutVisibleStatus } from './workoutStatusPresentation.js';

function completedWorkoutLabel(workout) {
  if (workout.source === 'outside-app') return workoutVisibleStatus({workout});
  if (workout.historicalImport?.version === 2) return `Imported · ${importedSessionTimeLabel(workout)}`;
  const finished = new Date(workout.completedAt).toLocaleTimeString('en', {hour:'numeric',minute:'2-digit'});
  if (workout.planWorkoutOrigin) return `From plan · ${finished}`;
  const source = workout.savedWorkoutTemplateId ? 'Saved workout'
    : workout.source === 'freestyle' ? 'Freestyle' : workout.source === 'repeat' ? 'Repeat' : 'Planned';
  return `${source} · Finished ${finished}`;
}

export function FreestyleEntry({ state, update, setPage, setDetail, date, historyOnly = false, beforePlan = false, hideHistory = false, representedWorkoutId = null, tertiary = false, primary = false, noPlan = false }) {
  const [error, setError] = useState('');
  const today = date === isoDay();
  const records = hideHistory ? [] : completedWorkoutsForDate(state.workouts, date).filter(workout => workout.id !== representedWorkoutId);
  const available = !historyOnly && today && !state.activeWorkout && !state.activeOptionalSession;
  if (!available && !records.length) return null;
  return <div className="freestyle-entry">
    {available && <>
      <button className={tertiary ? 'text-button rest-freestyle-action' : primary ? 'button primary' : 'button secondary'} onClick={() => {
        try { startFreestyleWorkout(state); update(current => {
          if (current.activeWorkout || current.activeOptionalSession) return current;
          try { return startFreestyleWorkout(current); } catch { return current; }
        }); setPage('workout'); }
        catch (e) { setError(e.message); }
      }}>{tertiary && <span aria-hidden="true">+ </span>}Start freestyle workout</button>
      {!tertiary && !noPlan && <small>Choose exercises as you go. Your plan won’t change.</small>}
      {error && <p role="alert">{error}</p>}
    </>}
    {records.length > 0 && <section className={`today-completed-workouts${beforePlan ? ' before-plan' : ''}`} aria-label="Completed workouts">
      {records.length > 1 ? <div className="eyebrow">Completed workouts · {records.length}</div>
        : beforePlan && <div className="eyebrow">Workout logged</div>}
      {records.map(w => <ExerciseNavigationButton className="list-row" key={w.id} data-workout-id={w.id} onClick={() => setDetail({ completedWorkout: w.id })}>
        <span className="logged-workout-copy">
          <strong>{w.name || 'Workout'}</strong>
          <small>{completedWorkoutLabel(w)}</small>
          <LoggedWorkoutFacts workout={w} showImages={state.profile?.showExerciseImages !== false} />
        </span>
        <NavigationChevron />
      </ExerciseNavigationButton>)}
    </section>}
    {beforePlan && records.length > 0 && <div className="eyebrow planned-workout-label">Planned workout</div>}
  </div>;
}

export {FreestyleExercisePicker} from './FreestyleQueuePicker.jsx';

export function FreestyleActions({ setDetail, hideAdd = false }) {
  if (hideAdd) return null;
  return <div className="freestyle-actions"><button className="button secondary" onClick={() => setDetail({ freestylePicker: true })}>+ ADD EXERCISE</button></div>;
}
export function FreestylePrevious({ state, exercise, update, screenRef, controllerRef, Modal, Header, workoutName }) {
  const limit = useMemo(() => freestyleEffortLimit(state, exercise.exerciseId), [state.profile, exercise.exerciseId]);
  const gymId = workoutGymId(state, state.activeWorkout);
  const local = freestylePreviousSets(state, exercise);
  const deload=isDeloadWorkout(state.activeWorkout)||exercise.blockPrescription?.phase==='deload';
  const hasDeloadHistory=state.workouts.some(workout=>isDeloadWorkout(workout)&&workout.exercises?.some(item=>item.exerciseId===exercise.exerciseId));
  const historyLabel=workoutName ? `Last in ${workoutName}` : deload?'Previous deload workout':hasDeloadHistory?'Previous normal workout':'Previous workout';
  const index = exercise.sets.findIndex(s => !s.completed);
  const ordinal = exercise.sets.slice(0,index).filter(set=>setTypeOf(set)==='standard'&&!set.segments?.length).length;
  const set = exercise.sets[index];
  const gyms = gymSpecificExercise(exercise) && state.gymProfiles?.length > 1 && previousValuesSetEligible(set)
    ? state.gymProfiles.filter(gym => {
      const sets = gym.id === gymId ? local : freestylePreviousSets(state,exercise,gym.id);
      return previousWorkingSetSource(exercise,sets,ordinal)?.set;
    }) : [];
  const fallback = gyms.length && !gyms.some(gym=>gym.id===gymId) ? gyms[0] : null;
  const previous = fallback ? freestylePreviousSets(state, exercise, fallback.id) : local;
  const source=previousWorkingSetSource(exercise,previous,ordinal);
  const prior = source?.set;
  const values = previousWorkingSetValues(exercise,prior);
  const canCopy = previousValuesSetEligible(set) && Object.keys(values).length > 0;
  const label = s => [s.weight != null ? `${displayWeight(s.weight, state.profile.units)} ${state.profile.units}` : null,
    s.sides ? `${s.sides.left?.reps ?? '—'} / ${s.sides.right?.reps ?? '—'} per side` : s.reps != null ? `${s.reps} ${exerciseMeasure(exercise) === 'seconds' ? 'sec' : 'reps'}` : null].filter(Boolean).join(' × ');
  return <div className="freestyle-previous">
    {limit != null && <p className="training-limit-note">Your training limit: keep at least {limit} RIR.</p>}
    {canCopy && <PreviousValuesHelper key={`${state.profile.id}:${state.activeWorkout.id}:${exercise.id}:${exercise.exerciseId}:${set.id}`} state={state} update={update} exercise={exercise} set={set} prior={prior} gyms={gyms} currentGymId={gymId} fallbackGymId={fallback?.id} index={index} ordinal={ordinal} formatValues={label} historyLabel={historyLabel} screenRef={screenRef} controllerRef={controllerRef} Modal={Modal} Header={Header}
      autoOffer={Boolean(fallback) || state.activeWorkout.source === 'freestyle' || isSessionAddedExercise(exercise) || Boolean(exercise.replacementOfExerciseId)}/>}
  </div>;
}
