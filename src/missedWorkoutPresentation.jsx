import {useMemo} from 'react';
import {isoDay} from './domain.js';
import {NavigationChevron} from './NavigationChevron.jsx';
import {missedFlexibleSessions} from './flexibleWeek.js';
import {isMissedReminderHidden,missedReminderKey} from './missedWorkoutActions.js';
import {ExerciseNavigationButton} from './ExerciseNavigationButton.jsx';
import {Disclosure} from './Disclosure.jsx';
import {MissedWorkoutFeedbackProvider,useMissedWorkoutFeedback} from './MissedWorkoutFeedback.jsx';
const longDateLabel=date=>new Intl.DateTimeFormat('en',{weekday:'long',month:'long',day:'numeric'}).format(new Date(`${date}T12:00:00`));
export function MissedWorkoutSummary({state,onSelect,onHide,update,today=isoDay(),sessions,compact=false}) {
 const feedback=useMissedWorkoutFeedback();
 const ownsSummary=Boolean(feedback || !update);
 const missed=useMemo(()=>sessions ?? (ownsSummary ? missedFlexibleSessions(state,today) : []),[state,today,ownsSummary,sessions]);
 // Also support the standalone Today summary in previews and tests.
 if(!feedback && update)return <MissedWorkoutFeedbackProvider state={state} update={update}><MissedWorkoutSummary state={state} onSelect={onSelect} onHide={onHide} update={update} today={today} sessions={sessions} compact={compact}/></MissedWorkoutFeedbackProvider>;
 const first=missed[0],single=missed.length===1;
 const count=missed.length+' missed workout'+(single?'':'s');
 if(!first)return null;
 const missedDay=single&&!compact ? new Date(`${first.scheduledDate}T12:00:00`) : null;
 // Keep the disclosure mounted through Hide and Undo for its height animation.
 return <Disclosure key={missedReminderKey(state,missed)} className="today-missed-disclosure" open={!isMissedReminderHidden(state,missed)}>
 <aside className={'today-missed-row'+(single?' is-single':'')+(compact?' is-compact':'')} aria-label="Missed-workout reminder">
  <ExerciseNavigationButton type="button" className="today-missed-open"
   aria-label={single?`Recover ${first.workout.name}, missed ${longDateLabel(first.scheduledDate).replaceAll(',','')}`:`Review missed sessions, ${missed.length} missed workouts`}
   onClick={()=>{
    onSelect(single?{sessionId:first.logicalSessionId}:{missed:true});
    feedback?.review();
   }}>
   <span>
    <span className="today-missed-meta">
     <span className="today-missed-label">
      <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
       <circle cx="10" cy="10" r="8"/><path d="M10 5.5V10l3 2"/>
      </svg>
      {single&&!compact?'Missed workout':count}
     </span>
     {missedDay&&<time dateTime={first.scheduledDate}>
      <span>{missedDay.toLocaleDateString('en',{weekday:'short'})}, </span>{missedDay.toLocaleDateString('en',{month:'short',day:'numeric'})}
     </time>}
    </span>
    {!compact&&<strong className="today-missed-workout">{single?first.workout.name:'Review missed sessions'}</strong>}
   </span>
   <NavigationChevron className="today-missed-chevron"/>
  </ExerciseNavigationButton>
  {feedback&&<button type="button" className="text-button missed-reminder-hide" aria-label={single?'Hide missed workout reminder':'Hide missed workouts reminder'} onClick={()=>{if(feedback.hide())onHide?.();}}>Hide</button>}
 </aside></Disclosure>;
}
