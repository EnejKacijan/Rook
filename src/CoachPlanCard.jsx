import { readCoachMemory } from './coachMemory.js';
import { useState } from 'react';
import { WEEKDAYS, exerciseCatalog, exerciseName } from './domain.js';
import { planEntries } from './coachPlanTools.js';
import { TRAINING_STRUCTURES } from './splitPreferences.js';
import { ReviewDetails } from './ReviewDetails.jsx';
import './coachPlan.css';

function PlanDays({plan, send, disabled}) {
  const {count,sl,excluded,days}=plan;
  const [picked,setPicked]=useState(days);
  const toggle=day=>setPicked(old=>old.includes(day)?old.filter(d=>d!==day):[...old,day]);
  return <>
    <p className="eyebrow">{sl?'DNEVI TRENINGA':'TRAINING DAYS'} · {picked.length} / {count}</p>
    <div className="coach-plan-days">
      {WEEKDAYS.map(day=><button type="button" aria-pressed={picked.includes(day)} key={day}
        disabled={disabled||excluded.includes(day)} onClick={()=>toggle(day)}>{day}</button>)}
    </div>
    <button className="button primary" disabled={disabled||picked.length!==count}
      onClick={()=>send(WEEKDAYS.filter(d=>picked.includes(d)).join(', '))}>{sl?'PRIPRAVI PLAN':'PREVIEW PLAN'}</button>
  </>;
}

export function PlanComparison({changes,sl=false}){
  if(!changes)return null;
  const row=([name,before,after])=><div key={name} className="coach-delta">
    <span>{name}</span><span>{before}</span><span aria-hidden="true">→</span><strong>{after}</strong>
  </div>;
  return <div className="coach-comparison">
    <p className="eyebrow">{sl?'PREJ IN POTEM · NA TEDEN':'BEFORE & AFTER · PER WEEK'}</p>
    {row([sl?'Treningi':'Workouts',...changes.days])}
    {row([sl?'Minute':'Minutes',...changes.minutes])}
    {row([sl?'Serije':'Sets',...changes.sets])}
    <ReviewDetails title={sl?'Serije po mišičnih skupinah':'Direct sets by muscle'}>
      {changes.volume.map(row)}
    </ReviewDetails>
    {changes.swaps?.length>0?<ReviewDetails title={sl?'Zamenjave vaj':'Exercise swaps'}>
      {changes.swaps.map(([day,from,to],i)=><p key={i}><strong>{day}</strong> · {from} → {to}</p>)}
    </ReviewDetails>:(changes.added.length>0||changes.removed.length>0)&&<ReviewDetails title={sl?'Spremembe vaj':'Exercise changes'}>
      {changes.added.length>0&&<><p className="eyebrow">{sl?'DODANO':'ADDED'}</p>{changes.added.map((name,i)=><p key={i}>{name}</p>)}</>}
      {changes.removed.length>0&&<><p className="eyebrow">{sl?'ODSTRANJENO':'REMOVED'}</p>{changes.removed.map((name,i)=><p key={i}>{name}</p>)}</>}
    </ReviewDetails>}
  </div>;
}

export function PlanWeek({plan,state}) {
  const {preview,sl,priorities}=plan;
  const refresh=plan.scope==='exercises', repeat=plan.scope==='repeat-week';
  const memory=readCoachMemory(state.coachMemory);
  const names=ids=>ids.map(id=>exerciseCatalog[id]?.name||id).join(', ');
  const avoided=[...new Set([...memory.avoidIds,...(plan.avoidIds||[])])];
  const changes=state.todayAdaptation||Object.keys(state.flexibleWeek?.sessions||{}).length||
    Object.keys(state.weekScheduleOverrides||{}).length||Object.keys(state.workoutOccurrenceOverrides||{}).length;
  return <>
    <p className="review-scope">{refresh?(sl?'ZAMENJAVA VAJ':'EXERCISE SWAPS'):sl?'NOV TEDENSKI PLAN':'NEW WEEKLY PLAN'}</p>
    <h3>{preview.name}</h3>
    <p>{sl?'Trenutno':'Current'} · {state.program.name} · {state.program.days.length} {sl?'dni na teden':'days/week'}</p>
    {!refresh&&<p>{plan.count} {sl?plan.count===1?'dan na teden':'dni na teden':plan.count===1?'day/week':'days/week'}{!repeat && <> · {plan.minutes} min</>} · {new Intl.DateTimeFormat(sl?'sl':'en',{month:'short',day:'numeric'}).format(new Date(preview.startDate+'T12:00:00'))}</p>}
    {!refresh&&priorities.length>0&&<p>{priorities.join(' · ')}</p>}
    {plan.lockedIds?.length>0&&<p>{sl?'Obdrži':'Keep'} · {names(plan.lockedIds)}</p>}
    {avoided.length>0&&<p>{sl?'Brez':'Avoid'} · {names(avoided)}</p>}
    {Object.entries({...memory.limits,...plan.limits}).filter(([day])=>preview.days.some(d=>d.weekday===day)).map(([day,cap])=><p key={day}>{day} · {sl?'največ':'up to'} {cap} min</p>)}
    <PlanComparison changes={preview.comparison} sl={sl}/>
    <div className="coach-plan-week">
      {preview.days.map(day=><ReviewDetails key={day.weekday} title={<>
        <span className="eyebrow">{day.weekday}</span><strong>{day.name}</strong><small>~{day.minutes} min</small>
      </>}>
        {day.exercises.map((e,i)=><div key={i} className="coach-plan-exercise">
          <strong>{e.name||exerciseCatalog[e.id]?.name}</strong>
          <small>{e.sets} × {e.min}{e.min!==e.max?'–'+e.max:''}{exerciseCatalog[e.id]?.measure==='seconds'?' s':''}{e.rir!=null?' · '+e.rir+' RIR':''} · {e.rest} s {sl?'odmora':'rest'}</small>
        </div>)}
      </ReviewDetails>)}
    </div>
    {!refresh&&<p>{sl?`Nov blok traja ${preview.weeks} tednov. Plan bo zamenjal trenutnega, opravljeni treningi ostanejo v zgodovini.`:
      `Starts a new ${preview.weeks}-week block and replaces your current plan. Logged workouts stay in history.`}</p>}
    {!refresh&&Boolean(changes)&&<p>{sl?'Začasne spremembe urnika bodo odstranjene.':'Pending workout and schedule adjustments will be cleared.'}</p>}
  </>;
}

export function CoachPlanCard({state,entry,busy,send,apply,cancel,edit}) {
  const [error,setError]=useState('');
  const plan=entry.reply.planChange;
  const [locked,setLocked]=useState(plan.lockedIds||[]);
  const dirty=locked.length!==(plan.lockedIds||[]).length||locked.some(id=>!plan.lockedIds?.includes(id));
  const {step,sl,allowed,count}=plan;
  if(entry.actionResult?.status==='scheduled')return <div className="action-card action-card-applied"><h3>{plan.sl?'Shranjeno za naslednji blok':'Saved for next block'}</h3>
    <p>{plan.preview.name} · {plan.sl?'Pred začetkom ga potrdi v pregledu bloka.':'Confirm the updated plan in Block review when this block ends.'}</p></div>;
  if(entry.actionResult?.status==='applied')return <div className="action-card action-card-applied">
    <h3><span className="review-applied-mark" aria-hidden="true">✓</span>{sl?'Plan posodobljen':'Plan updated'}</h3>
    <p>{plan.preview.name}</p>
  </div>;
  if(step==='cancelled')return null;
  if(!state.program)return <p role="status">This plan is no longer active.</p>;
  const choice=(label,value=label)=><button type="button" key={value} disabled={busy} onClick={()=>send(value)}>{label}</button>;
  return <section className="action-card coach-plan-card" aria-label="Weekly plan">
    {step==='review'&&<PlanWeek plan={plan} state={state}/>}
    {plan.scope!=='repeat-week'&&(step==='review'||step==='locks')&&<div className="coach-locks">
      <ReviewDetails title={(sl?'Obdrži vaje':'Keep exercises')+(locked.length?' · '+locked.length:'')}>
        <p>{sl?'Označene vaje ostanejo v planu. Dan in število serij se lahko spremenita.':'Keep these exercises in your plan. Days and set counts can change.'}</p>
        {[...new Map(planEntries(state.program).map(e=>[e.exerciseId,exerciseName(e)]))].map(([id,name])=>
          <label key={id}><input type="checkbox" checked={locked.includes(id)} disabled={busy}
            onChange={()=>setLocked(old=>old.includes(id)?old.filter(key=>key!==id):[...old,id])}/>{name}</label>)}
      </ReviewDetails>
      {(dirty||step==='locks')&&<button type="button" className="button secondary" disabled={busy}
        onClick={()=>send(sl?'Posodobi predogled':'Update preview',{lockedIds:locked})}>{sl?'POSODOBI PREDOGLED':'UPDATE PREVIEW'}</button>}
    </div>}
    {step==='days' && <PlanDays plan={plan} send={send} disabled={busy}/>}
    {step==='review' && <>
      {error && <p role="alert">{error}</p>}
      <button className="button primary" type="button" disabled={busy||dirty} onClick={()=>{
        try{apply();}catch(e){setError(e.message);}
      }}>{sl?'UPORABI PLAN':'APPLY PLAN'}</button>
      {state.program.trainingBlock?.id&&!state.program.trainingBlock.completed&&!['exercises','repeat-week'].includes(plan.scope)&&<>
        <button type="button" className="button secondary" disabled={busy||dirty} onClick={()=>{
          try{apply(true);}catch(e){setError(e.message);}
        }}>{state.nextCoachBlock?.blockId===state.program.trainingBlock.id?(sl?'Zamenjaj predlog za naslednji blok':'Replace next block draft'):(sl?'Shrani za naslednji blok':'Save for next block')}</button>
        <p className="sheet-footnote">{sl?'Do konca bloka ostane tvoj plan enak. Nato potrdi posodobljen predlog na tej napravi.':'Keep training as planned. Review the updated draft on this device when the block ends.'}</p>
      </>}
    </>}
    <div className="coach-plan-options">
      {plan.scope==='repeat-week'&&<>
        {(plan.logged||plan.both)&&choice(sl?'Po koledarju':'Use calendar',sl?'Kopiraj plan za '+(plan.offset?'prejšnji':'ta')+' teden':'Copy the plan for '+(plan.offset?'last':'this')+' week')}
        {(!plan.logged||plan.both)&&choice(sl?'Samo opravljeni treningi':'Only completed workouts',sl?'Ponovi treninge, ki sem jih opravil '+(plan.offset?'prejšnji':'ta')+' teden':'Repeat the workouts I completed '+(plan.offset?'last':'this')+' week')}
      </>}
      {plan.manual&&edit&&<button type="button" disabled={busy} onClick={edit}>{sl?'Odpri urejevalnik':'Edit plan'}</button>}
      {step==='availability'&&(sl?['Samo ta dan','Samo časovna omejitev']:['Only that day','Just the time limit']).map(label=>choice(label))}
      {step==='scope'&&(sl?['Samo vaje','Drug split','Celoten plan']:['Just exercises','Different split','Brand new plan']).map(label=>choice(label))}
      {step==='locks'&&choice(sl?'Predlagaj drug plan':'Suggest another')}
      {step==='split' && Object.values(TRAINING_STRUCTURES).map(def=>choice(def.label))}
      {step==='minutes' && [30,45,60,75,90,120].map(time=>choice(time+' min'))}
      {step==='adapt' && choice(sl?`Prilagodi za ${count} dni`:`Adapt for ${count} days`)}
      {(step==='frequency'||step==='adapt') && (allowed||[2,3,4,5,6]).map(n=>choice(sl?n+' dni':n+' days'))}
      {plan.scope!=='repeat-week'&&(step==='review'||step==='split'||step==='adapt'||step==='frequency'&&allowed?.length||plan.recovery) ? choice(sl?step==='review'?'Predlagaj drug plan':'Izberi ti':step==='review'?'Suggest another':'Choose for me') : null}
    </div>
    <button type="button" className="text-button" disabled={busy} onClick={cancel}>{sl?'Obdrži trenutni plan':'Keep current plan'}</button>
  </section>;
}
