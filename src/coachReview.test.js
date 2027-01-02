import {describe,it,expect,vi} from 'vitest';
import {createReturningUserFixture} from './demoFixture.js';
import {deserializeState,serializeState,validateProgram} from './domain.js';
import {memoryRequest,readCoachMemory,mergeCoachMemory} from './coachMemory.js';
import {weeklyReview,coachNudge,applyWeeklyReview,blockAdvice,blockChoices} from './coachReview.js';
import {AIService} from './aiService.js';

const base=createReturningUserFixture(3);
const shortState=()=>{
  const s=structuredClone(base);
  for(const w of s.workouts){
    w.sessionFeedback='about_right';
    if(w.programDayId===s.program.days[2].id){
      w.endedEarly=true;
      w.sessionFeedback='harder';
      w.exercises.slice(3).forEach(e=>e.sets.forEach(t=>t.completed=false));
    }
  }
  return s;
};

describe('Coach memory',()=>{
  it.each([
    ['I don’t like leg press',{avoidIds:['leg-press']}],
    ['Ne maram leg press',{avoidIds:['leg-press']}],
    ['Zapomni si da ne maram vaje nožni potisk',{avoidIds:['leg-press']}],
    ['On Fridays I only have 30 minutes',{limits:{Fri:30}}],
    ['Ob petkih imam samo 35 minut',{limits:{Fri:35}}],
    ['Ob petkih mam sam 30 min',{limits:{Fri:30}}],
    ['I don’t like leg press and on Fridays I only have 30 minutes',{avoidIds:['leg-press'],limits:{Fri:30}}],
    ['Ne maram leg press pa ob petkih mam samo 25 minut',{avoidIds:['leg-press'],limits:{Fri:25}}],
    ['Zapomni si da imam v soboto 50 min',{limits:{Sat:50}}],
    ['remember I have 45 mins on Mondays',{limits:{Mon:45}}],
    ['Remember to prioritize arms and chest',{priorities:['Chest','Arms']}],
    ['Želim več poudarka na rokah',{priorities:['Arms']}],
  ])('offers structured memory approval for %s',async (text,expected)=>{
    const original=structuredClone(base);
    const reply=await AIService.coach(original,text,{planOnly:true});
    expect(reply.memorySuggestion).toMatchObject(expected);
    expect(original).toEqual(base);
  });
  it.each(['I only have 30 minutes today','On Friday I have 40 min this week','I have 25 minutes on Monday and Friday',
    'I have 400 min on Friday','Should I focus on arms?','I am bored','spremeni plan na PPL','Jutri ne maram leg press'])('does not save transient or ambiguous input %s',text=>{
    expect(memoryRequest(text)).toBeNull();
  });
  it('only accepts real catalog ids, weekdays and up to two supported priorities',()=>{
    expect(readCoachMemory({avoidIds:['invalid','leg-press','leg-press','constructor'],limits:{Sun:30,Fri:-1,invalid:10,Thu:'60'},
      priorities:['invalid','Arms','Arms','Chest','Back'],message:'test'}))
      .toEqual({avoidIds:['leg-press'],limits:{Sun:30},priorities:['Arms','Chest']});
  });
  it('round-trips approved preferences and dismissal in persisted state',()=>{
    const s=shortState();
    s.coachMemory=mergeCoachMemory({limits:{Sun:20},priorities:['Arms']},{avoidIds:['leg-press'],limits:{Fri:30}});
    s.coachDismissed=coachNudge(s).key;
    const loaded=deserializeState(serializeState(s),{strict:true});
    expect(loaded.coachMemory).toEqual({avoidIds:['leg-press'],limits:{Sun:20,Fri:30},priorities:['Arms']});
    expect(coachNudge(loaded)).toBeNull();
  });
});
describe('Weekly coach',()=>{
  it('hides unsolicited suggestions across reloads while retaining weekly review, memory and dismissals',()=>{
    const s=shortState();
    const card=coachNudge(s);
    expect(card.streak).toBe(3);
    s.coachMemory={limits:{Fri:35}};
    s.profile.showCoachSuggestions=false;
    const loaded=deserializeState(serializeState(s),{strict:true});
    expect(coachNudge(loaded)).toBeNull();
    expect(weeklyReview(loaded).adjustment.changes.length).toBeGreaterThan(0);
    expect(loaded.coachMemory).toEqual(s.coachMemory);
    loaded.profile.showCoachSuggestions=true;
    expect(coachNudge(loaded).key).toBe(card.key);
    loaded.coachDismissed=card.key;
    loaded.profile.showCoachSuggestions=false;
    loaded.profile.showCoachSuggestions=true;
    expect(coachNudge(loaded)).toBeNull();
  });
  it('uses the last complete Mon–Sun including the last two weeks of December',()=>{
    const s=shortState();
    const w=s.workouts[0];
    s.workouts=['2026-12-20','2026-12-21','2026-12-27','2026-12-28'].map((day,i)=>({...w,id:'wk'+i,sourceDate:{day},startedAt:day,completedAt:day}));
    const review=weeklyReview(s,new Date('2027-01-01T12:00:00'));
    expect(review).toMatchObject({sessions:2,start:'2026-12-21',through:'2026-12-27'});
    expect(review.sets).toBe(2*review.previousSets);
  });
  it('displays ratings and records without counting duplicate, skipped or corrected workouts',()=>{
    const s=shortState(),original=weeklyReview(s);
    expect(original.sessions).toBe(4);
    expect(original.ratings).toEqual({about_right:3,harder:1,easier:0});
    expect(original.recordNames.length).toBeGreaterThan(0);
    const w=s.workouts.at(-1);
    s.workouts.push({...w,id:'duplicate'}, {...w,id:'skip',status:'skipped'}, {...w,id:'correction',supersedesCompletionId:w.id});
    expect(weeklyReview(s).sets).toBe(original.sets);
  });
  it('does not infer progress or a time problem without logs',()=>{
    const s={...base,workouts:[]};
    expect(weeklyReview(s)).toMatchObject({sessions:0,sets:0,previousSets:null,adjustment:null,recordNames:[]});
    expect(coachNudge(s)).toBeNull();
  });
  it('shows a recurring short day only and persists after explicit review',()=>{
    const s=shortState(),copy=structuredClone(s);
    expect(coachNudge(base)).toBeNull();
    expect(coachNudge(s).streak).toBe(3);
    const r=weeklyReview(s);
    expect(r.adjustment.changes.length).toBeGreaterThan(0);
    expect(r.adjustment.comparison.minutes[1]).toBeLessThan(r.adjustment.comparison.minutes[0]);
    expect(()=>applyWeeklyReview(s,r.proof,()=>false)).toThrow(/save/);
    const persist=vi.fn(()=>true);
    r.adjustment.program.name='forged';
    const result=applyWeeklyReview(s,r.proof,persist);
    expect(s).toEqual(copy);
    expect(persist).toHaveBeenCalledOnce();
    expect(validateProgram(result.program,result.profile).valid).toBe(true);
    expect(result.program.name).toBe(s.program.name);
    expect(result.program.trainingBlock).toEqual(s.program.trainingBlock);
    expect(result.workouts).toEqual(s.workouts);
    expect(coachNudge(result)).toBeNull();
    expect(weeklyReview(result).adjustment).toBeNull();
    expect(()=>applyWeeklyReview(result,r.proof,persist)).toThrow();
  });
  it('moves accessory work to a compatible day with spare time and respects a saved cap',()=>{
    const s=shortState();
    s.profile.sessionMinutes=75;
    const result=weeklyReview(s);
    expect(result.adjustment.changes.some(line=>line.includes('Thu → Mon'))).toBe(true);
    const before=s.program.days.flatMap(d=>d.exercises.map(e=>e.id)).sort();
    expect(result.adjustment.program.days.flatMap(d=>d.exercises.map(e=>e.id)).sort()).toEqual(before);
    s.coachMemory={limits:{Mon:55}};
    expect(weeklyReview(s).adjustment.changes.some(line=>line.includes('Thu → Mon'))).toBe(false);
    expect(()=>applyWeeklyReview(s,result.proof,()=>true)).toThrow();
  });
  it.each(['activeWorkout','activeOptionalSession','dismissed','complete','different plan','data changed'])('rejects a stale review after %s',key=>{
    const s=shortState(),r=weeklyReview(s);
    if(key==='complete')s.program.trainingBlock.completed=true;
    else if(key==='dismissed')s.coachDismissed=r.key;
    else if(key==='data changed')s.workouts.pop();
    else if(key==='different plan')s.program.id='new';
    else s[key]={id:'busy'};
    if(key!=='data changed'&&key!=='different plan')expect(coachNudge(s)).toBeNull();
    const persist=vi.fn(()=>true);
    expect(()=>applyWeeklyReview(s,r.proof,persist)).toThrow();
    expect(persist).not.toHaveBeenCalled();
  });
  it.each(['optional','adjusted','different program day','alternate workout','deload','moved','finished normally','one session','different block'])('suppresses unreliable patterns for %s',key=>{
    const s=shortState();
    const matches=s.workouts.filter(w=>w.endedEarly);
    for(const w of matches){
      if(key==='optional')w.optionalSessionId='extra';
      if(key==='adjusted')w.adjustment={};
      if(key==='different program day')w.programDayId=s.program.days[0].id;
      if(key==='alternate workout')w.exercises.slice(1).forEach(e=>e.exerciseId='alternate');
      if(key==='deload')w.trainingBlock={phase:'deload'};
      if(key==='moved')w.flexibleWeekMoved=true;
      if(key==='finished normally'||key==='one session'&&w!==matches.at(-1))w.endedEarly=false;
      if(key==='different block')w.trainingBlock={blockId:'old'};
    }
    expect(coachNudge(s)).toBeNull();
  });
});
describe('Next-block coaching',()=>{
  const review={completedSessions:12,endedEarly:0,rows:[{status:'progressed',name:'Bench Press'}]};
  it('uses progression, early endings, feedback and insufficient evidence',()=>{
    expect(blockAdvice(review).text).toContain('Bench Press');
    expect(blockAdvice(review).text).toContain('Keep your current working weights');
    expect(blockAdvice({...review,rows:[{...review.rows[0],decision:{type:'progress',weight:60},currentWeight:55}]}).text).toContain('1 suggested load increase');
    expect(blockAdvice({...review,endedEarly:5}).mode).toBe('hold');
    expect(blockAdvice({...review,sessionFeedback:{value:'harder',text:'Four felt difficult.'}}).mode).toBe('hold');
    expect(blockAdvice({...review,rows:[{status:'insufficient'}]}).mode).toBe('repeat');
    expect(blockAdvice({...review,completedSessions:1}).mode).toBe('repeat');
  });
  it('separates coached choices from the default and respects disliked replacements',()=>{
    const proposal={changes:[{id:'a',kind:'load',from:25,to:30},{id:'b',kind:'replacement',to:'leg-press'}]};
    expect(blockChoices(base,proposal,null)).toEqual({a:'recommendation',b:'keep'});
    expect(blockChoices(base,proposal,'hold')).toEqual({a:'keep',b:'recommendation'});
    expect(blockChoices({...base,coachMemory:{avoidIds:['leg-press']}},proposal,'progress')).toEqual({a:'recommendation',b:'keep'});
  });
});
