import React, {useLayoutEffect, useRef} from 'react';
import {revealDisclosure} from './Disclosure.jsx';
import {displayWeight, storedWeight, exerciseLoadRequirement, exerciseMeasure, exerciseName, workingSetCanComplete} from './domain.js';
import {loggingModeOf, setTypeLabel, unilateralSetReps} from './advancedLogging.js';

const fieldValue = value => value == null ? '' : String(value);
const number = value => value === '' ? null :
  /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(value) ? Number(value.replace(',', '.')) : NaN;
const validCount = value => Number.isInteger(value) && value > 0;

function values(entry, units) {
  return {
    weight: entry.weight == null ? '' : String(displayWeight(entry.weight, units)),
    reps: fieldValue(entry.reps), rir: fieldValue(entry.rir),
    left: fieldValue(entry.sides?.left?.reps), right: fieldValue(entry.sides?.right?.reps),
  };
}

// Keep raw input in the sheet. In particular, never round-trip an untouched
// kilogram value through the rounded pound value shown on screen.
function readEntry(entry, fields, units, perSide, exercise) {
  const result = {...entry};
  const initial = values(entry, units);
  if (fields.weight !== initial.weight) {
    result.weight = storedWeight(number(fields.weight), units);
    if (result.weight === 0 && exerciseLoadRequirement(exercise)==='optional') result.weight = null;
    result.weightEntryMode = 'manual';
    result.weightProvenance = result.weight > 0 ? 'explicit' : null;
    delete result.weightSourceSetId;
  }
  if (fields.rir !== initial.rir) result.rir = number(fields.rir);
  if (perSide) {
    result.sides = {...entry.sides};
    for (const side of ['left','right']) {
      const reps = number(fields[side]);
      if (reps != null && !validCount(reps)) return null;
      result.sides[side] = {...entry.sides?.[side], reps};
    }
    result.reps = unilateralSetReps(result);
  } else {
    result.reps = number(fields.reps);
    if (!validCount(result.reps)) return null;
  }
  if (result.weight != null && (!Number.isFinite(result.weight) || result.weight < 0)) return null;
  if (fields.rir !== initial.rir && result.rir != null && (!Number.isInteger(result.rir) || result.rir < 0 || result.rir > 4)) return null;
  return result;
}

export function recoveryRows(workout, drafts, units) {
  return workout.exercises.flatMap(exercise => exercise.sets.flatMap((set,index) => {
    if (set.completed) return [];
    const key = JSON.stringify([exercise.id,set.id]);
    const draft = drafts[key] || {checked:false, fields:values(set,units), segments:(set.segments || []).map(s=>values(s,units))};
    const perSide = loggingModeOf(exercise)==='per_side';
    const candidate = draft.checked && readEntry(set,draft.fields,units,perSide,exercise);
    if (candidate && set.segments?.length) {
      candidate.segments = set.segments.map((segment,i)=>readEntry(segment,draft.segments[i],units,false,exercise));
      if (candidate.segments.every(Boolean)) candidate.segments.forEach(segment=>{segment.completed=true;});
    }
    const valid = candidate && !candidate.segments?.includes(null) && workingSetCanComplete(exercise,candidate);
    return [{key, exercise, index, set, draft, candidate:valid ? candidate : null}];
  }));
}

// Backfill at the reviewed end, never at the time the sheet was opened.
export function withRecoveredSets(workout, rows, completedAt) {
  const replacements = new Map();
  for (const {exercise,index,set,draft,candidate} of rows) {
    if (!draft.checked) continue;
    const target = workout.exercises.find(item=>item.id===exercise.id)?.sets[index];
    if (!candidate || !target || target.id!==set.id || target.completed) throw Error('Review the selected sets before saving.');
    replacements.set(target,{...candidate,completed:true,completedAt,touched:true});
  }
  if (!replacements.size) return workout;
  return {...workout,exercises:workout.exercises.map(exercise=>({
    ...exercise,sets:exercise.sets.map(set=>replacements.get(set) || set),
  }))};
}

function SetFields({exercise, profile, fields, change, segment=false}) {
  const timed = exerciseMeasure(exercise)==='seconds';
  const perSide = !segment && loggingModeOf(exercise)==='per_side';
  const load = exerciseLoadRequirement(exercise);
  const field = (key,label) => <label>{label}
    <input type="text" inputMode={key==='weight'?'decimal':'numeric'} autoComplete="off"
      value={fields[key]} placeholder="—" onChange={event=>change({...fields,[key]:event.target.value})}/>
  </label>;
  return <div className="recovery-set-fields">
    {load!=='none' && field('weight',(load==='optional'?'+ ':'')+(profile.units || 'kg').toUpperCase())}
    {perSide ? <>{field('left','Left reps')}{field('right','Right reps')}</> : field('reps',timed?'Seconds':'Reps')}
    {profile.rirEnabled && !timed && field('rir','RIR')}
  </div>;
}

export function RecoverySetReview({rows,profile,onChange}) {
  const reveal = useRef(null);
  useLayoutEffect(()=>{
    const row = reveal.current;
    reveal.current = null;
    if (!row) return;
    const frame = requestAnimationFrame(()=>{ if (row.isConnected) revealDisclosure(row); });
    return ()=>cancelAnimationFrame(frame);
  },[rows]);

  return rows.map(({key,exercise,index,set,draft,candidate})=>{
    const name=exerciseName(exercise);
    const title=[`Set ${index+1}`,setTypeLabel(set)].filter(Boolean).join(' · ');
    const change=patch=>onChange(key,{...draft,...patch});
    return <section className="recovery-set" key={key} aria-label={`${name}, ${title}`}>
      <button type="button" className="recovery-set-toggle" aria-pressed={draft.checked}
        onClick={event=>{
          if (!draft.checked) reveal.current = event.currentTarget.closest('.recovery-set');
          change({checked:!draft.checked});
        }}>
        <span><strong>{name}</strong><small>{title}{!draft.checked && ' · Not logged'}</small></span>
        <span aria-hidden="true">{draft.checked?'✓':''}</span>
      </button>
      {draft.checked && <>
        <SetFields exercise={exercise} profile={profile} fields={draft.fields} change={fields=>change({fields})}/>
        {draft.segments.map((fields,i)=><div key={i}>
          <small>Segment {i+1}</small>
          <SetFields exercise={exercise} profile={profile} segment fields={fields}
            change={next=>change({segments:draft.segments.map((v,j)=>i===j?next:v)})}/>
        </div>)}
        {!candidate && <small className="recovery-set-error" role="alert">{exerciseMeasure(exercise)==='seconds' ? 'Check the duration in seconds.' : 'Check reps and any required weight.'}{profile.rirEnabled && exerciseMeasure(exercise)!=='seconds' && ' RIR can be blank or 0–4.'}</small>}
      </>}
    </section>;
  });
}
