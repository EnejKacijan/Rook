import React, {useState} from 'react';
import {saveOutsideWorkoutExercises} from './missedWorkoutActions.js';
import {SheetActionFooter} from './SheetActionFooter.jsx';
import {useDurableAction} from './useDurableAction.js';
import './outsideWorkoutExercises.css';

export function OutsideWorkoutExerciseList({checklist, editRef, onEdit}) {
  return <section className="outside-workout-exercises" aria-label="Exercises">
    <div className="outside-workout-exercises-heading">
      <span className="eyebrow">Exercises</span>
      <button ref={editRef} className="text-button" type="button" onClick={onEdit}>Edit exercises</button>
    </div>
    {checklist.completed && <ul className="outside-workout-exercise-list">
      {checklist.names.map((name,index) => <li className="list-row" key={index}>
        <strong>{name}</strong><span>{checklist.completed[index] ? 'Done' : 'Skipped'}</span>
      </li>)}
    </ul>}
  </section>;
}

export function OutsideWorkoutExerciseEditor({workout, checklist, state, update, onBack, close, Header}) {
  const [original] = useState(checklist);
  const [completed, setCompleted] = useState(() => checklist.completed ?? checklist.names.map(() => true));
  const [error,setError] = useState('');
  const action = useDurableAction(state,update);

  const save = () => {
    try {
      action.commit(current => saveOutsideWorkoutExercises(current,workout.id,original,completed));
      onBack();
    } catch (reason) {
      setError(reason.message);
    }
  };

  return <main className="screen detail-screen outside-workout-exercise-editor" data-sheet-viewport="stable-top">
    <Header title="Edit exercises" onBack={onBack} backLabel="Back to workout details" onClose={close}/>
    <h1>Edit exercises</h1>
    <p>Uncheck any exercises you skipped.</p>
    <ul className="outside-workout-exercise-list">
      {original.names.map((name,index) => <li key={index}>
        <label className="list-row">
          <strong>{name}</strong>
          <input type="checkbox" checked={completed[index]} onChange={event => {
            const checked = event.target.checked;
            setCompleted(previous => previous.map((value,i) => i === index ? checked : value));
            setError('');
          }}/>
          <span className="outside-workout-checkbox" aria-hidden="true">
            <svg viewBox="0 0 14 14" focusable="false"><path d="M3.2 7.3l2.5 2.5L10.8 4.6" /></svg>
          </span>
        </label>
      </li>)}
    </ul>
    <SheetActionFooter>
      {error && <p role="alert">{error}</p>}
      <button className="button primary" type="button" onClick={save}>SAVE CHANGES</button>
      <button className="button quiet" type="button" onClick={onBack}>Cancel</button>
    </SheetActionFooter>
  </main>;
}
