import React, {useMemo, useRef, useState} from 'react';
import {uid, workoutSetSummary} from './domain.js';
import {continueIdleWorkout, finishIdleWorkout} from './workoutTiming.js';
import {useDurableAction} from './useDurableAction.js';
import {SheetActionFooter} from './SheetActionFooter.jsx';
import {AnimatedDetails} from './AnimatedDetails.jsx';
import {RecoverySetReview, recoveryRows, withRecoveredSets} from './RecoverySetReview.jsx';
import './workoutRecovery.css';

export function WorkoutRecoverySheet({state, update, review, Header, close, onContinued, onFinish, finishError, onClearError, busy}) {
  const {commit} = useDurableAction(state, update);
  const request = useRef(uid('timing-recovery'));
  const [adjusting, setAdjusting] = useState(false);
  const [error, setError] = useState('');
  const [duration, setDuration] = useState(() => review.suggestedDurationSeconds === null ? '' :
    String(Number((Math.max(1, review.suggestedDurationSeconds) / 60).toFixed(2))));
  const missingTime = review.lastActivityAt === null;
  const summary = workoutSetSummary(state.activeWorkout);
  const [drafts,setDrafts] = useState({});
  const rows = useMemo(()=>recoveryRows(state.activeWorkout,drafts,state.profile.units),[state.activeWorkout,drafts,state.profile.units]);
  const invalid = rows.some(row=>row.draft.checked && !row.candidate);
  const completed = summary.completed + rows.filter(row=>row.candidate).length;
  const last = missingTime ? null : new Date(review.lastActivityAt).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  const clearError = () => { setError(''); onClearError?.(); };
  const resume = () => {
    clearError();
    try {
      const result = commit(current => {
        const next = continueIdleWorkout(current, review, {
          requestId: request.current, excludeGap: true, elapsedMinutes: duration,
        });
        if (next === current) return current;
        const end = review.lastActivityAt ?? current.activeWorkout.startedAt + Number(duration)*60000;
        return {...next,activeWorkout:withRecoveredSets(next.activeWorkout,rows,end)};
      });
      if (result.changed) onContinued();
    } catch (failure) { setError(failure.message); }
  };
  const finish = () => {
    clearError();
    try {
      const timing = finishIdleWorkout(state, review, missingTime || adjusting ? {durationMinutes: duration} : {});
      onFinish(timing,withRecoveredSets(state.activeWorkout,rows,timing.endedAt));
    } catch (failure) { setError(failure.message); }
  };
  const setReview = <RecoverySetReview rows={rows} profile={state.profile} onChange={(key,draft)=>{
    clearError();
    setDrafts(previous=>({...previous,[key]:draft}));
  }}/>;
  const durationField = <label className="workout-recovery-field">Duration (min)
    <input aria-label="Workout duration in minutes" type="number" inputMode="decimal" min="0" step="any"
      aria-invalid={error ? true : undefined} aria-describedby={error ? 'workout-duration-error' : undefined}
      value={duration} placeholder="Minutes trained" onChange={event => { clearError(); setDuration(event.target.value); }}/>
    {error && <span id="workout-duration-error" role="alert">{error}</span>}
  </label>;

  return <section className="screen detail-screen workout-recovery-sheet" role="dialog" aria-modal="true" aria-labelledby="workout-recovery-title">
    <Header title="Open workout" onClose={close}/>
    <div className="workout-recovery-body">
      <h1 id="workout-recovery-title">Still training?</h1>
      <p>{last ? `Last activity: ${last}.` : 'How long did you train? We couldn’t recover your workout duration.'}</p>
      <p aria-live="polite">{completed} of {summary.total} sets logged.</p>
      {rows.length===1 ? setReview : rows.length>1 && <AnimatedDetails className="recovery-unlogged" keepMounted={false}>
        <summary>Review unlogged sets · {rows.length}</summary>
        {setReview}
      </AnimatedDetails>}
      {missingTime ? durationField : <AnimatedDetails className="workout-recovery-adjust" open={adjusting} keepMounted={false}
        onOpenChange={open => {
          clearError();
          if (!open) setDuration(String(Number((Math.max(1, review.suggestedDurationSeconds) / 60).toFixed(2))));
          setAdjusting(open);
        }}>
        <summary>Adjust duration{!adjusting && <span>{Number((review.suggestedDurationSeconds / 60).toFixed(1))} min</span>}</summary>
        {durationField}
      </AnimatedDetails>}
      {(finishError || (error && !missingTime && !adjusting)) && <p role="alert">{finishError || error}</p>}
    </div>
    <SheetActionFooter keyboardBehavior="pin-if-room">
      <button className="button primary" type="button" disabled={busy || invalid || !completed} onClick={finish}>Finish workout</button>
      <button className="button secondary" type="button" disabled={busy || invalid} onClick={resume}>Continue workout</button>
      <small data-keyboard-secondary className={invalid ? 'recovery-set-error' : undefined}>{invalid ? 'Review the checked sets or uncheck them to continue.' : completed ? 'The break won’t count toward your workout.' : 'No sets logged yet. Continue, or close to use Workout options.'}</small>
    </SheetActionFooter>
  </section>;
}
