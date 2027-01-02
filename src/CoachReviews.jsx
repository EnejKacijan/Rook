import { useMemo, useState } from 'react';
import { WEEKDAYS, exerciseCatalog, isExerciseGloballyBlocked, saveState, searchExercises } from './domain.js';
import { TRAINING_EMPHASIS_PRIORITIES } from './prioritySelection.js';
import { mergeCoachMemory, readCoachMemory } from './coachMemory.js';
import { SettingSwitch } from './SettingSwitch.jsx';
import { useDurableAction } from './useDurableAction.js';
import { applyWeeklyReview, coachNudge, coachSuggestionsEnabled, weeklyReview } from './coachReview.js';
import { SESSION_FEEDBACK } from './sessionFeedback.js';
import { PlanComparison } from './CoachPlanCard.jsx';
import { SearchInput } from './SearchInput.jsx';
import { SheetActionFooter } from './SheetActionFooter.jsx';
import { ReviewDetails } from './ReviewDetails.jsx';
import './coachReviews.css';

function persistReview(next,update,close){
  update(()=>next,{planVersion:false,persistedState:next});
  close();
}

export function CoachMemorySheet({state,update,close,Header,suggestion,entryId}){
  const [draft,setDraft]=useState(()=>mergeCoachMemory(state.coachMemory,suggestion));
  const [query,setQuery]=useState('');
  const [day,setDay]=useState('Fri');
  const [minutes,setMinutes]=useState(String(draft.limits.Fri||30));
  const [error,setError]=useState('');
  const matches=query.trim()?searchExercises(Object.values(exerciseCatalog).filter(e=>!isExerciseGloballyBlocked(e)&&!draft.avoidIds.includes(e.id)),query).slice(0,6):[];
  const validTime=Number.isInteger(Number(minutes))&&Number(minutes)>=15&&Number(minutes)<=180;
  const pendingTime=minutes!==String(draft.limits[day]??30);
  function save(){
    const next=structuredClone(state);
    next.coachMemory=readCoachMemory(draft);
    const entry=next.conversations?.find(e=>e.id===entryId);
    if(entry)entry.memoryReviewed=true;
    try{
      if(!saveState(next))throw Error();
    }catch{setError('ROOK couldn’t save your preferences. Try again.');return;}
    persistReview(next,update,close);
  }
  return <main className="screen detail-screen coach-review-sheet">
    <Header title="Coach memory" onClose={close}/>
    <p className="sheet-footnote">Coach uses these preferences when suggesting plans. Saving here leaves your current plan unchanged.</p>
    <section>
      <h2>Exercises to avoid</h2>
      {draft.avoidIds.map(id=><div key={id} className="memory-value"><strong>{exerciseCatalog[id].name}</strong>
        <button className="text-button" aria-label={'Remove '+exerciseCatalog[id].name}
          onClick={()=>setDraft({...draft,avoidIds:draft.avoidIds.filter(item=>item!==id)})}>Remove</button></div>)}
      <SearchInput className="text-answer" aria-label="Find an exercise to avoid" placeholder="Search exercises" value={query} onChange={event=>setQuery(event.target.value)} onClear={()=>setQuery('')}/>
      {matches.map(item=><button key={item.id} className="list-row" onClick={()=>{setDraft({...draft,avoidIds:[...draft.avoidIds,item.id]});setQuery('');}}>
        <strong>{item.name}</strong><span aria-hidden="true">+</span></button>)}
      {query.trim()&&!matches.length&&<p>No other matches.</p>}
    </section>
    <section>
      <h2>Time limits</h2>
      {WEEKDAYS.filter(d=>draft.limits[d]).map(d=><div className="memory-value" key={d}><strong>{d} · {draft.limits[d]} min</strong>
        <button className="text-button" aria-label={'Remove '+d+' limit'} onClick={()=>{
          const limits={...draft.limits};delete limits[d];setDraft({...draft,limits});if(day===d)setMinutes('30');
        }}>Remove</button></div>)}
      <div className="memory-limit">
        <select aria-label="Weekday" value={day} onChange={event=>{const d=event.target.value;setDay(d);setMinutes(String(draft.limits[d]||30));}}>
          {WEEKDAYS.map(d=><option key={d}>{d}</option>)}
        </select>
        <label><input aria-label="Minute limit" inputMode="numeric" type="number" min="15" max="180" value={minutes} onChange={e=>setMinutes(e.target.value)}/>min</label>
        <button className="text-button" disabled={!validTime||draft.limits[day]===Number(minutes)} onClick={()=>setDraft({...draft,limits:{...draft.limits,[day]:Number(minutes)}})}>{draft.limits[day]?'Update':'Add'}</button>
      </div>
      {!validTime&&<p role="alert">Choose 15 to 180 minutes.</p>}
      {validTime&&pendingTime&&<p className="sheet-footnote">Tap {draft.limits[day]?'Update':'Add'} to include this limit.</p>}
    </section>
    <section>
      <h2>Muscle priorities</h2>
      <p className="sheet-footnote">Choose up to two. Leave empty to use your profile.</p>
      <div className="coach-plan-card"><div className="coach-plan-days">
        {TRAINING_EMPHASIS_PRIORITIES.map(item=>{
          const chosen=draft.priorities.includes(item);
          return <button key={item} type="button" aria-pressed={chosen} disabled={!chosen&&draft.priorities.length>=2}
            onClick={()=>setDraft({...draft,priorities:chosen?draft.priorities.filter(p=>p!==item):[...draft.priorities,item]})}>{item}</button>;
        })}
      </div></div>
    </section>
    <button className="text-button" onClick={()=>{setDraft(readCoachMemory());setMinutes('30');setQuery('');}}>Clear all preferences</button>
    <SheetActionFooter className="flexible-week-footer">
      {error&&<p role="alert">{error}</p>}
      <button className="button primary" disabled={!validTime||pendingTime} onClick={save}>SAVE MEMORY</button>
    </SheetActionFooter>
  </main>;
}

export function CoachSuggestionsPreference({state,update}){
  const {commit}=useDurableAction(state,update);
  const [error,setError]=useState('');
  function change(enabled){
    setError('');
    try{
      commit(current=>coachSuggestionsEnabled(current.profile)===enabled?current:{
        ...current,profile:{...current.profile,showCoachSuggestions:enabled}
      });
    }catch{setError('Couldn’t save Coach suggestions. Try again.');}
  }
  return <>
    <SettingSwitch label="Coach suggestions"
      help="Show suggestions on Today and at the end of a block. You can always ask Coach or open a weekly check-in."
      checked={coachSuggestionsEnabled(state.profile)} onChange={change}/>
    {error&&<p role="alert" className="sheet-footnote">{error}</p>}
  </>;
}

export function CoachNudge({state,update,setDetail}){
  const nudge=useMemo(()=>coachNudge(state),[state]);
  if(!nudge)return null;
  return <section className="block-complete-card coach-nudge">
    <p className="eyebrow">COACH · WEEKLY CHECK-IN</p>
    <strong>{nudge.text}</strong>
    <div><button className="text-button" onClick={()=>setDetail('coach-weekly')}>REVIEW</button>
      <button className="text-button" onClick={()=>update(current=>{current.coachDismissed=nudge.key;return current;},{planVersion:false})}>DISMISS</button></div>
  </section>;
}

export function CoachWeekSheet({state,update,close,Header,setDetail}){
  const result=useMemo(()=>weeklyReview(state),[state]);
  const [reviewed,setReviewed]=useState(null);
  const [reason,setReason]=useState('');
  const [error,setError]=useState('');
  const {start,through,sets,previousSets,sessions,recordNames,ratings,advice,adjustment,proof}=result;
  const format=key=>new Intl.DateTimeFormat('en',{month:'short',day:'numeric'}).format(new Date(key+'T12:00:00'));
  const reviewing=proof&&reviewed===proof;
  const active=state.activeWorkout||state.activeOptionalSession;
  const apply=()=>{
    try{persistReview(applyWeeklyReview(state,reviewed,saveState),update,close);}
    catch(e){setError(e.message);}
  };
  return <main className="screen detail-screen coach-review-sheet">
    <Header title="Weekly check-in" onClose={close}/>
    <p className="eyebrow">LAST WEEK · {format(start)} – {format(through)}</p>
    <h1>{sessions} {sessions===1?'workout':'workouts'} · {sets} sets</h1>
    {!sessions&&result.thisWeek>0&&<p className="sheet-footnote">This week so far · {result.thisWeek} {result.thisWeek===1?'workout':'workouts'}</p>}
    {previousSets!=null&&<p className="sheet-footnote">{sets===previousSets?'Same number of sets as':Math.abs(sets-previousSets)+(sets<previousSets?' fewer sets than':' more sets than')} the week before ({previousSets}).</p>}
    <section>
      <h2>Progress</h2>
      {recordNames.length>3?<ReviewDetails title={'New records · '+recordNames.length+' exercises'}>
        {recordNames.map(name=><p key={name}>{name}</p>)}
      </ReviewDetails>:<p>{recordNames.length?'New records · '+recordNames.join(', '):'No new personal records logged.'}</p>}
      {result.early>0&&<p>Ended early · {result.early}</p>}
    </section>
    <section>
      <h2>How it felt</h2>
      {Object.values(ratings).some(Boolean)?Object.entries(ratings).filter(([,n])=>n).map(([key,n])=>
        <div className="memory-value" key={key}><span>{SESSION_FEEDBACK[key]}</span><strong>{n}</strong></div>):
        <p>No ratings from regular sessions. Rate your next workout after finishing.</p>}
    </section>
    <section>
      <p className="eyebrow">COACH SUGGESTS</p>
      <p>{advice}</p>
      {adjustment&&<><p className="sheet-footnote">{result.shortDates.map(format).join(' · ')}</p>
        <div className="coach-plan-options">{['Short on time','Tired','Equipment busy','Just this once'].map(option=>
          <button type="button" key={option} aria-pressed={reason===option} onClick={()=>{
            setReason(option);setReviewed(null);setError('');
            if(option==='Just this once')update(current=>{current.coachDismissed=result.key;return current;},{planVersion:false});
          }}>{option}</button>)}</div>
        {reason==='Equipment busy'&&<p>Use Replace during the workout to swap that exercise for today. Your weekly plan stays the same.</p>}
        {reason==='Tired'&&<p>Adjust today’s session first and see how the next one feels. Your usual weekly volume stays the same.</p>}
        {reason==='Just this once'&&<p>Plan unchanged. This check-in is dismissed for the week.</p>}
      </>}
      {reviewing&&<>
        <h2>{adjustment.title}</h2>
        {adjustment.changes.map((line,i)=><p key={i}>{line}</p>)}
        <PlanComparison changes={adjustment.comparison}/>
        <p className="sheet-footnote">Changes future workouts in your weekly plan. Your block and workout history stay in place.</p>
      </>}
      {error&&<p role="alert">{error}</p>}
      {adjustment&&active&&<p>Finish your active workout first.</p>}
      {adjustment&&reason==='Short on time'&&<button className="button primary" disabled={Boolean(active)} onClick={reviewing?apply:()=>setReviewed(proof)}>{reviewing?'APPLY TO PLAN':'REVIEW CHANGES'}</button>}
      {state.program&&!state.program.trainingBlock?.completed&&!active&&<button className="button secondary" onClick={()=>setDetail({editPlan:{}})}>EDIT PLAN</button>}
      {state.program?.trainingBlock?.completed&&<button className="button secondary" onClick={()=>setDetail('block-review')}>REVIEW BLOCK</button>}
      <button className="text-button" onClick={()=>setDetail({coachMemory:{}})}>Coach memory</button>
    </section>
  </main>;
}
