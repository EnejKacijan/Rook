import React, {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {Coach} from './App.jsx';
import {createReturningUserFixture} from './demoFixture.js';
import {saveState,serializeState,deserializeState,startWorkout} from './domain.js';
import {AIService} from './aiService.js';
import {useSemanticSwipeBack} from './useSemanticSwipeBack.js';
import {pendingCoachWorkflows} from './coachConversations.js';
vi.mock('./domain.js',async original=>({...await original(),saveState:vi.fn(()=>true)}));
vi.mock('./aiService.js',async original=>({...await original(),AIService:{...(await original()).AIService,coach:vi.fn()}}));
let root,host,current,page;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
beforeEach(()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-09-18T12:00:00'));saveState.mockReset().mockReturnValue(true);AIService.coach.mockReset().mockResolvedValue({text:'Complete answer.'});
  vi.stubGlobal('matchMedia',q=>({matches:q.includes('standalone'),addEventListener(){},removeEventListener(){}}));
  vi.stubGlobal('requestAnimationFrame',cb=>setTimeout(cb,0));vi.stubGlobal('cancelAnimationFrame',clearTimeout);vi.stubGlobal('scrollTo',()=>{});
  vi.spyOn(HTMLElement.prototype,'getClientRects').mockImplementation(function(){return this.closest('[hidden],[aria-hidden="true"]')?[]:[{}];});
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({left:0,top:0,width:390,height:844,right:390,bottom:844});
  HTMLElement.prototype.getAnimations=()=>[];host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(()=>{act(()=>root.unmount());document.body.innerHTML='';vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
function fixture(pending=false){const state=createReturningUserFixture(0);state.activeCoachConversationId='current';state.coachDraft='Draft answer';state.conversations=[{id:'older',conversationId:'older',createdAt:new Date('2026-09-17T12:00:00').getTime(),user:'Yesterday question',reply:{text:'Yesterday answer'}},{id:'message',conversationId:'current',createdAt:Date.now(),user:'Current question',reply:pending?{text:'Which workouts?',combineRequest:{step:'sources',choices:[{id:'upper',label:'Upper A'},{id:'lower',label:'Lower B'}]}}:{text:'Current answer'}}];return state;}
function mount(initial){function Harness(){useSemanticSwipeBack();const [state,setState]=useState(initial),[active,setActive]=useState(true);current=state;page=setActive;const update=fn=>setState(prev=>fn(structuredClone(prev)));return active?<Coach state={state} update={update} setPage={()=>setActive(false)} setDetail={()=>{}}/>:<button onClick={()=>setActive(true)}>Coach</button>;}act(()=>root.render(<Harness/>));act(()=>vi.advanceTimersByTime(1));}
const button=name=>[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===name||b.textContent===name);
const click=name=>act(()=>button(name).click());
const type=value=>act(()=>{const input=document.querySelector('textarea');input.focus();Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
function history(){click('Chat history');act(()=>vi.advanceTimersByTime(1));}
function swipe(target,from=4,to=260){
  for(const [type,x] of [['touchstart',from],['touchmove',to],['touchend',to]]){
    const event=new Event(type,{bubbles:true,cancelable:true}),point={identifier:1,clientX:x,clientY:300};
    Object.assign(event,{touches:type==='touchend'?[]:[point],changedTouches:[point]});
    act(()=>target.dispatchEvent(event));
  }
  act(()=>vi.advanceTimersByTime(250));
}
it('M History is read-only and Back/swipe restores the same current chat/draft',()=>{
  mount(fixture());const id=current.activeCoachConversationId;history();act(()=>document.querySelector('[title="Yesterday question"]').closest('button').click());
  expect(document.querySelector('textarea')).toBeNull();expect(document.querySelector('.conversation').textContent).toContain('Yesterday answer');expect(current.activeCoachConversationId).toBe(id);
  swipe(document.querySelector('.coach-content-surface'));expect(document.querySelector('.coach-history-surface').getAttribute('aria-hidden')).toBeNull();
  swipe(document.querySelector('.coach-history-surface'));expect(document.querySelector('.coach-history-surface')).toBeNull();expect(current.activeCoachConversationId).toBe(id);expect(document.querySelector('textarea').value).toBe('Draft answer');
});
it('manual New chat is blank and same-day tab remount/reload retains it',()=>{
  mount(fixture());history();click('New chat');click('Start new chat');const id=current.activeCoachConversationId;expect(id).not.toBe('current');expect(document.querySelector('textarea').value).toBe('');
  type('Fresh draft');act(()=>page(false));click('Coach');expect(current.activeCoachConversationId).toBe(id);expect(document.querySelector('textarea').value).toBe('Fresh draft');
  expect(deserializeState(serializeState(current)).coachDraft).toBe('Fresh draft');expect(current.conversations).toHaveLength(2);
});
it('offers New chat directly in the header and protects a draft until explicit confirmation, including offline',()=>{
  vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
  mount(fixture());const before=structuredClone(current);
  const direct=document.querySelector('.coach-header [aria-label="New chat"]');expect(direct).not.toBeNull();
  act(()=>direct.click());expect(document.querySelector('.coach-new-confirm').textContent).toContain('unsent draft will be discarded');
  click('Keep current chat');act(()=>vi.advanceTimersByTime(400));expect(current).toEqual(before);
  expect(document.querySelector('textarea').value).toBe('Draft answer');
  act(()=>direct.click());click('Start new chat');expect(current.activeCoachConversationId).not.toBe(before.activeCoachConversationId);
  expect(current.coachDraft).toBe('');expect(current.conversations).toEqual(before.conversations);expect(AIService.coach).not.toHaveBeenCalled();
});
it('does not roll over an open conversation on foreground or BFCache restore after midnight',()=>{
  const state=fixture();state.coachDraft='';mount(state);const id=current.activeCoachConversationId;
  vi.setSystemTime(new Date('2026-09-19T12:00:00'));
  const shown=new Event('pageshow');Object.defineProperty(shown,'persisted',{value:true});
  act(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(shown);});
  expect(current.activeCoachConversationId).toBe(id);
  act(()=>page(false));click('Coach');expect(current.activeCoachConversationId).not.toBe(id);
});
it('restores an older conversation during an active workout and keeps the workout untouched',()=>{
  const state=fixture();state.coachDraft='';state.conversations[1].createdAt=new Date('2026-09-17T12:00:00').getTime();
  state.activeWorkout=startWorkout(state,state.program.days[0]);const restored=deserializeState(serializeState(state)),active=structuredClone(restored.activeWorkout);
  mount(restored);expect(current.activeCoachConversationId).toBe('current');expect(current.activeWorkout).toEqual(active);
  act(()=>page(false));click('Coach');expect(current.activeCoachConversationId).toBe('current');
});
it('pending New chat asks first; Continue preserves choices and Start cancels only that workflow',()=>{
  mount(fixture(true));act(()=>document.querySelector('input[type="checkbox"]').click());const original=structuredClone(current);history();click('New chat');expect(document.body.textContent).toContain('Your pending review will close without being applied.');
  click('Keep current chat');act(()=>vi.advanceTimersByTime(400));expect(current).toEqual(original);click('New chat');click('Start new chat');
  expect(current.activeCoachConversationId).not.toBe('current');expect(current.conversations[1]).toMatchObject({coachWorkflowStatus:'cancelled',combineSelection:['upper']});expect(current.program).toEqual(original.program);expect(current.activeWorkout).toEqual(original.activeWorkout);
});
it('failed manual save retains pending confirmation, old transcript/draft and allows retry',()=>{
  mount(fixture(true));const before=structuredClone(current);history();click('New chat');saveState.mockReturnValue(false);click('Start new chat');expect(current).toEqual(before);expect(document.querySelector('.coach-new-confirm [role="alert"]').textContent).toContain('unchanged');
  saveState.mockReturnValue(true);click('Start new chat');expect(current.activeCoachConversationId).not.toBe(before.activeCoachConversationId);expect(document.querySelector('textarea').value).toBe('');
});
it('next-day entry failure keeps old state and retries without deleting history',()=>{
  vi.setSystemTime(new Date('2026-09-19T12:00:00'));const state=fixture();state.coachDraft='';state.conversations[1].createdAt=new Date('2026-09-18T12:00:00').getTime();saveState.mockReturnValue(false);mount(state);
  expect(current).toEqual(state);expect(document.querySelector('[role="alert"]').textContent).toContain('unchanged');saveState.mockReturnValue(true);click('Try again');expect(current.activeCoachConversationId).not.toBe('current');expect(current.conversations).toEqual(state.conversations);
});
it('continuing an older chat today keeps it on tab return and rolls over on a later clean day',async()=>{
  const state=fixture(true);state.conversations[1].createdAt=new Date('2026-09-17T12:00:00').getTime();mount(state);expect(current.activeCoachConversationId).toBe('current');history();click('New chat');click('Start new chat');
  const newId=current.activeCoachConversationId;vi.setSystemTime(new Date('2026-09-19T12:00:00'));type('Plain question');await act(async()=>button('Send message').click());expect(current.activeCoachConversationId).toBe(newId);expect(AIService.coach).toHaveBeenCalledOnce();
  act(()=>page(false));click('Coach');expect(current.activeCoachConversationId).toBe(newId);
  vi.setSystemTime(new Date('2026-09-20T12:00:00'));act(()=>page(false));click('Coach');expect(current.activeCoachConversationId).not.toBe(newId);
});
it('late reply after explicit cancellation cannot resurrect an archived workflow',async()=>{
  let resolve;AIService.coach.mockImplementation(()=>new Promise(r=>resolve=r));mount(fixture());type('Combine workouts');click('Send message');history();click('New chat');click('Start new chat');const fresh=current.activeCoachConversationId;
  await act(async()=>resolve({text:'How much time?',combineRequest:{step:'time',sourceIds:['upper','lower']}}));
  expect(current.activeCoachConversationId).toBe(fresh);expect(current.conversations.at(-1).coachWorkflowStatus).toBe('cancelled');expect(document.querySelector('.combine-choices')).toBeNull();
});
it('keeps user text selectable while only Coach responses expose an explicit Copy action',async()=>{
  const writeText=vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
  const state=fixture();state.conversations[1].user='Živjo\\nše ena vrstica';state.conversations[1].reply.text='Čist odgovor\\n\\nDruga vrstica';mount(state);
  const user=document.querySelector('.user-message');
  expect(user.textContent).toBe('Živjo\\nše ena vrstica');
  expect(user.className).toContain('user-message');
  expect(document.querySelector('[aria-label="Copy your message"]')).toBeNull();
  await act(async()=>document.querySelector('[aria-label="Copy Coach response"]').click());
  expect(writeText).toHaveBeenLastCalledWith('Čist odgovor\\n\\nDruga vrstica');
  expect(document.querySelector('[aria-label="Copied Coach response"]')).not.toBeNull();
  act(()=>vi.advanceTimersByTime(1800));
  expect(document.querySelector('[aria-label="Copied Coach response"]')).toBeNull();
});
it('reports Coach clipboard rejection without mutating the transcript',async()=>{
  const writeText=vi.fn().mockRejectedValue(new Error('denied'));
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
  const state=fixture();const original=state.conversations.map(entry=>({...entry}));mount(state);
  await act(async()=>document.querySelector('[aria-label="Copy Coach response"]').click());
  expect(document.querySelector('.coach-copy .visually-hidden').textContent).toContain("Couldn't copy");
  expect(current.conversations).toEqual(original);
});
it('does not apply pending copy feedback after switching to another conversation',async()=>{
  let resolve;
  const writeText=vi.fn().mockReturnValue(new Promise(r=>{resolve=r;}));
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
  mount(fixture());
  act(()=>document.querySelector('[aria-label="Copy Coach response"]').click());
  history();act(()=>document.querySelector('[title="Yesterday question"]').closest('button').click());
  await act(async()=>resolve());
  expect(document.querySelector('[aria-label="Copied your message"]')).toBeNull();
  expect(document.querySelector('[aria-label="Copied Coach response"]')).toBeNull();
});
it('keeps the same role-based copy behavior in historical conversations',async()=>{
  const writeText=vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
  mount(fixture());history();act(()=>document.querySelector('[title="Yesterday question"]').closest('button').click());
  expect(document.querySelector('.user-message').textContent).toBe('Yesterday question');
  expect(document.querySelector('[aria-label="Copy your message"]')).toBeNull();
  await act(async()=>document.querySelector('[aria-label="Copy Coach response"]').click());
  expect(writeText).toHaveBeenCalledWith('Yesterday answer');
});
it('partial source selection survives tab remount and interrupted reply retries the same entry',async()=>{
  mount(fixture(true));act(()=>document.querySelector('input[type="checkbox"]').click());act(()=>page(false));click('Coach');expect(document.querySelector('input[type="checkbox"]').checked).toBe(true);
  AIService.coach.mockRejectedValueOnce(new Error('offline'));type('Question');await act(async()=>button('Send message').click());const count=current.conversations.length,id=current.conversations.at(-1).id;
  await act(async()=>button('Retry reply').click());expect(current.conversations).toHaveLength(count);expect(current.conversations.at(-1).id).toBe(id);expect(current.conversations.at(-1).reply.text).toBe('Complete answer.');
});
it('Adjust Today review selections survive remount, and resolving a review keeps today’s conversation',()=>{
  const state=fixture(),day=state.program.days[0];state.coachDraft='';state.conversations[1].createdAt=new Date('2026-09-17T12:00:00').getTime();state.conversations[1].reply={text:'Review a shorter workout',action:{type:'adapt-today',programDayId:day.id,targetDate:'2026-09-18',exerciseIds:day.exercises.map(e=>e.exerciseId),minutes:30,label:'USE WORKOUT'}};
  mount(state);click('EDIT WORKOUT');
  const card=[...document.querySelectorAll('.adjust-exercise-card')].at(-1), id=card.dataset.adjustEntryId;
  swipe(card.querySelector('.adjust-exercise-toggle'),340,60);
  const chosen=current.conversations[1].actionReview.exerciseIds;
  expect(chosen).toHaveLength(day.exercises.length-1);
  act(()=>page(false));click('Coach');click('EDIT WORKOUT');
  expect(document.querySelectorAll('.adjust-exercise-card:not([data-adjust-omitted])')).toHaveLength(chosen.length);
  const omitted=document.querySelector(`[data-adjust-entry-id="${id}"][data-adjust-omitted]`);
  act(()=>omitted.querySelector('.adjust-exercise-restore').click());
  expect(current.conversations[1].actionReview.exerciseIds).toHaveLength(day.exercises.length);
  click('CANCEL');expect(pendingCoachWorkflows(current)).toEqual([]);expect(current.conversations[1].coachReviewCancelled).toBe(true);
  expect(current.activeCoachConversationId).toBe('current');
  click('EDIT WORKOUT');expect(pendingCoachWorkflows(current)).toHaveLength(1);
  click('CANCEL');act(()=>page(false));click('Coach');expect(current.activeCoachConversationId).toBe('current');
  vi.setSystemTime(new Date('2026-09-19T12:00:00'));act(()=>page(false));click('Coach');expect(current.activeCoachConversationId).not.toBe('current');
});
it('edits targets in the Coach draft, retains them across remount, and applies only to today',()=>{
  const state=fixture(),day=state.program.days[0];day.weekday='Fri';const original=structuredClone(state.program),exercise=day.exercises[0];
  state.conversations[1].reply={text:'Review a shorter workout',action:{type:'adapt-today',programDayId:day.id,targetDate:'2026-09-18',exerciseIds:day.exercises.map(e=>e.exerciseId),minutes:40,label:'USE WORKOUT'}};
  mount(state);click('EDIT WORKOUT');act(()=>document.querySelector('.adjust-exercise-toggle').click());
  const input=document.querySelector('.adjustment-target-editor input');
  act(()=>{input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'4');input.dispatchEvent(new Event('input',{bubbles:true}));});
  act(()=>input.blur());
  expect(current.program).toEqual(original);expect(current.todayAdaptation).toBeNull();
  expect(current.conversations[1].actionReview.prescriptionTargets[0].sets).toBe(4);
  click('DONE');
  expect(document.activeElement.getAttribute('aria-expanded')).toBe('false');
  act(()=>page(false));click('Coach');click('EDIT WORKOUT');act(()=>document.querySelector('.adjust-exercise-toggle').click());
  const pending=document.querySelector('.adjustment-target-editor input');
  act(()=>{pending.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(pending,'5');pending.dispatchEvent(new Event('input',{bubbles:true}));});
  click('APPLY CHANGES');
  expect(current.todayAdaptation.prescriptionTargets.find(target=>target.exerciseId===exercise.exerciseId).sets).toBe(5);
  expect(current.program).toEqual(original);
});
it('direct Apply uses the same restored draft shown in the Coach summary',()=>{
  const state=fixture(),day=state.program.days[0];day.weekday='Fri';const row=day.exercises[0];
  state.conversations[1].reply={text:'Review a shorter workout',action:{type:'adapt-today',programDayId:day.id,targetDate:'2026-09-18',exerciseIds:day.exercises.map(e=>e.exerciseId),minutes:40,label:'USE WORKOUT'}};
  state.conversations[1].actionReview={exerciseIds:[row.exerciseId],prescriptionTargets:[{exerciseId:row.exerciseId,sets:4,repMin:7,repMax:9,restSeconds:60,targetRir:2}]};
  mount(state);expect(document.querySelector('.action-card > p:not(.review-scope)').textContent).toBe('1 exercise · 4 sets');click('USE SHORTER WORKOUT');
  expect(current.todayAdaptation.exerciseIds).toEqual([row.exerciseId]);
  expect(current.todayAdaptation.prescriptionTargets[0].sets).toBe(4);
});

it('isolates a burst of keystrokes from a large saved profile until typing pauses',()=>{
  const state=createReturningUserFixture(24);
  state.activeCoachConversationId='current';
  state.coachDraft='';
  state.conversations=Array.from({length:24},(_,i)=>({id:'msg-'+i,conversationId:'current',createdAt:Date.now(),user:'Schedule '+i,reply:{text:'Some training context.'}}));
  mount(state);
  const original=current, text='Želim isti weekly plan. 🏋️';
  let changes=0,previous=current;
  for(let i=1;i<=text.length;i++){
    type(text.slice(0,i));
    if(previous!==current)changes++;
    previous=current;
  }
  expect(host.querySelector('textarea').value).toBe(text);
  expect(changes).toBe(0);
  expect(current).toBe(original);
  act(()=>vi.advanceTimersByTime(900));
  expect(current.coachDraft).toBe(text);
  expect(current.workouts).toEqual(original.workouts);
});

it('flushes a draft on backgrounding and cancels its pending timer',()=>{
  mount(fixture());
  type('Sredi stavka');
  act(()=>window.dispatchEvent(new Event('pagehide')));
  const saved=current;
  expect(current.coachDraft).toBe('Sredi stavka');
  act(()=>vi.advanceTimersByTime(900));
  expect(current).toBe(saved);
});
it('does not bring an old draft back after starting another chat',()=>{
  mount(fixture());type('To discard');
  click('New chat');click('Start new chat');
  act(()=>vi.advanceTimersByTime(900));
  expect(current.coachDraft).toBe('');
  expect(host.querySelector('textarea').value).toBe('');
});
it('sends the latest keystroke immediately and keeps typing during the reply independent',async()=>{
  const state=fixture();state.coachDraft='';mount(state);
  let resolve;AIService.coach.mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  type('Napiši mi plan');click('Send message');
  expect(AIService.coach.mock.calls[0][1]).toBe('Napiši mi plan');
  expect(host.querySelector('textarea').value).toBe('');
  type('Moje naslednje vprašanje');
  await act(async()=>resolve({text:'OK'}));
  expect(host.querySelector('textarea').value).toBe('Moje naslednje vprašanje');
  act(()=>vi.advanceTimersByTime(900));
  expect(current.coachDraft).toBe('Moje naslednje vprašanje');
  expect(current.conversations.at(-1).user).toBe('Napiši mi plan');
});
it('keeps unsent text when saving fails and avoids accidental sends while composing',()=>{
  mount(fixture());type('Še pišem');
  for(const options of [{isComposing:true},{shiftKey:true}]){
    act(()=>host.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,...options})));
  }
  expect(AIService.coach).not.toHaveBeenCalled();
  saveState.mockReturnValue(false);click('Send message');
  expect(host.querySelector('textarea').value).toBe('Še pišem');
  act(()=>vi.advanceTimersByTime(900));
  expect(current.coachDraft).toBe('Še pišem');
  expect(AIService.coach).not.toHaveBeenCalled();
});
