import {copyWeek} from './coachWeekCopy.js';
import { planClauses } from './coachConstraints.js';
import { buildProgram, buildReplacementProgram, exerciseName, isoDay, PROGRAM_TEMPLATES, validateProgram, WEEKDAYS } from './domain.js';
import { readCoachMemory } from './coachMemory.js';
import { comparePlans, personalizePlan, saveCoachEdit } from './coachPlanTools.js';
import { TRAINING_STRUCTURES as structures, PREFERRED_TEMPLATE_BY_SPLIT as templates, resolveOtherWeeklyStructure, onboardingSplitOptions } from './splitPreferences.js';
import { defaultGymProfile, equipmentProfile } from './gymProfiles.js';
import { combinedStateToken } from './combinedWorkoutLifecycle.js';
import { persistProgramReplacement } from './planReplacement.js';
import { nextStartDate, reviewTrainingBlock } from './blockReview.js';
import { createTrainingBlock } from './trainingBlocks.js';
import { coachEntries, touchCoachConversation } from './coachConversations.js';
import { dayIndex, isDayScope, parsePlanIntent, remotePlanIntent, planOutOfScope, weekCopyIntent } from './coachPlanIntent.js';
import { planFingerprint } from './planHistory.js';

const ordered = days => WEEKDAYS.filter(day=>days.includes(day));
const currentDays = state => ordered(state.program.days.map(d=>d.weekday));
const times = [30,45,60,75,90,120];
const splitOf = program => Object.keys(structures).find(id=>structures[id].structureFamily===program.trainingStructure?.structureFamily)
  || Object.keys(templates).find(id=>templates[id][program.days.length] && templates[id][program.days.length]===program.templateId);
const reply = (text,planChange) => ({source:'plan-builder',action:null,text,...(planChange && {planChange})});
const token = state => combinedStateToken([isoDay(),state.profile,planFingerprint(state.program),state.program?.version,state.program?.trainingBlock,state.gymProfiles,state.defaultGymProfileId,
  state.todayAdaptation,state.flexibleWeek,state.weekScheduleOverrides,state.workoutOccurrenceOverrides,state.workouts,readCoachMemory(state.coachMemory)]);
export function currentPlanChange(state) {
  const entry=coachEntries(state).at(-1);
  return entry?.coachWorkflowStatus!=='cancelled' && !entry?.actionResult && entry?.reply?.planChange?.step!=='cancelled' ? entry?.reply?.planChange : null;
}
export function planChangeContext(state) {
  const pending=currentPlanChange(state);
  if(!pending)return null;
  const {step,split,custom,count,days,excluded,minutes,priorities}=pending;
  return {step,split,custom,count,days,excluded,minutes,priorities};
}
function repeatWeekReply(state,intent) {
  const {sl,logged,offset,conflict}=intent;
  if(!state.program?.days?.length)return reply(sl?'Najprej ustvari plan v profilu.':'Create a weekly plan in Profile first.');
  if(state.activeWorkout||state.activeOptionalSession)return reply(sl?'Najprej zaključi aktivni trening, nato lahko spremeniva plan.':'Finish your active workout first, then we can change your plan.');
  const settings={base:token(state),sl,offset,logged,scope:'repeat-week',priorities:[],excluded:[]};
  const source=offset===0?(sl?'ta teden':'this week'):(sl?'prejšnji teden':'last week');
  const help=(text,both=false)=>reply(text,{...settings,step:'week-source',manual:true,both});
  if(conflict)return help(sl?'Želiš kopijo celotnega tedna ali želiš kak dan spremeniti? Posamezne spremembe lahko pregledaš v urejevalniku.':
    'Should I copy the full week? You can also adjust individual days in Edit plan.',true);
  try{
    const {program}=copyWeek(state,settings);
    const days=program.days.map(day=>day.weekday);
    return reply(sl?(logged?'Uporabil sem samo treninge, ki si jih opravil '+source+'. Dnevi brez opravljenega treninga so prosti.':
      'Tukaj je celoten razpored za '+source+', vključno s prestavljenimi treningi. Preveri dneve in vaje pred potrditvijo.'):
      (logged?'This uses only workouts you completed '+source+'. Dates without a logged workout become rest days.':
      'Here’s your full schedule for '+source+', including moved workouts. Check the days and exercises before applying it.'),
      {...settings,step:'review',days,count:days.length,minutes:state.profile.sessionMinutes,preview:describe(program,state.program)});
  }catch(error){
    if(error.message==='empty')return help(sl?(logged?'Za izbrani teden nimam opravljenih treningov. Želiš uporabiti razpored iz koledarja?':'V tem tednu ni načrtovanih treningov. Želiš uporabiti opravljene treninge?'):
      (logged?'No completed workouts for that week. Use the calendar schedule instead?':'No scheduled workouts for that week. Use completed workouts instead?'));
    if(error.message==='overlap')return help(sl?'Več treningov je na isti dan. V urejevalniku jih razporedi na različne dni, da bo vsak ostal v planu.':
      'More than one workout falls on the same day. Use Edit plan to place them on separate days so none are dropped.');
    if(error.message==='memory')return help(sl?'Ta teden je v nasprotju s shranjenimi omejitvami. Preveri jih v Coach memory ali uredi plan.':
      'This week conflicts with your saved preferences. Check Coach memory or edit the plan.');
    return help(sl?'Tega tedna ne morem v celoti prenesti. Preveri vaje in cilje v urejevalniku ali izberi drug vir.':'I can’t copy this week in full. Review the exercises and targets in Edit plan or choose another source.');
  }
}

export function coachPlanReply(state,message,{language,localOnly=false,action,lockedIds}={}) {
  const copy=weekCopyIntent(message,language);
  if(copy)return repeatWeekReply(state,copy);
  if(isDayScope(message)||action && planOutOfScope(message))return null;
  const pending=currentPlanChange(state);
  // A copied calendar is not a set of generator preferences.
  const previous=pending?.scope==='repeat-week'?null:pending;
  const adjusting=Array.isArray(lockedIds)&&['review','locks'].includes(previous?.step);
  const clauses=planClauses(message);
  const followUp=!!previous && (clauses.lockedIds.length||clauses.avoidIds.length) && !clauses.cleaned;
  const timed=clauses.cleaned.match(/\b(?:i (?:can )?only train|lahko treniram samo|treniram lahko samo)(?: on| v)? (\w+) (?:for |za )?(\d{2,3}) *(?:min\w*|m)\b/);
  const day=timed && WEEKDAYS[dayIndex(timed[1])];
  const directSwap=parsePlanIntent(message,previous,{language,localOnly});
  const intent=followUp?{sl:previous.sl,scope:previous.scope}:adjusting?{sl:previous.sl}:action?remotePlanIntent(action,language):directSwap?.scope==='exercises'?directSwap:parsePlanIntent(clauses.cleaned||message,previous,{language,localOnly});
  if(day && intent?.split && Number(timed[2])>=15 && Number(timed[2])<=180){
    Object.assign(intent,{dayQuestion:day,weekdays:[],minutes:undefined,limits:{[day]:Number(timed[2])}});
  }
  if(!intent && localOnly && previous && previous.base===token(state)){
    const retry=previous.step==='review'?{...previous,step:'split',preview:undefined}:previous;
    return reply(previous.sl?'Nisem prepričan, kaj želiš spremeniti. Izberi možnost ali napiši razpored, število dni ali trajanje treninga.':
      'I’m not sure which change you mean. Pick an option or tell me the split, number of days or session length.',retry);
  }
  if(!intent)return null;
  const {sl}=intent;
  if(intent.cancel)return reply(sl?'V redu, tvoj plan ostaja enak.':'Your current plan stays as it is.',{step:'cancelled'});
  if(!state.program?.days?.length)return reply(sl?'Najprej ustvari plan v profilu. Potem ga lahko skupaj prilagodiva.':'Create a weekly plan in Profile first. Then we can adjust it here.');
  if(state.activeWorkout||state.activeOptionalSession)return reply(sl?'Najprej zaključi aktivni trening, nato lahko spremeniva plan.':'Finish your active workout first, then we can change your plan.');
  if(clauses.unresolved)return reply(sl?'Katero vajo misliš z »'+clauses.unresolved+'«? Ponovi zahtevo s polnim imenom vaje iz knjižnice.':'Which exercise do you mean by “'+clauses.unresolved+'”? Repeat the request with its full library name.');
  if(intent.unsupported)return reply(sl?'Te zahteve lokalno ne morem zanesljivo upoštevati. Preveri opremo in omejitve v profilu ali prilagodi vaje v Edit plan.':'I can’t check that extra constraint locally. Review equipment and restrictions in Profile or use Edit plan to choose the exercises.');
  const base=token(state);
  const prior=previous?.base===base?previous:null;
  if(previous && !prior && !intent.split && !intent.suggest)return reply(sl?'Podatki so se spremenili. Kateri razpored želiš zdaj?':'Your plan or training data changed. Which split would you like now?',{base,sl,step:'split',count:state.program.days.length});
  const current=currentDays(state);
  let split=intent.split||prior?.split;
  let custom=intent.custom||(intent.split?null:prior?.custom);
  const excluded=ordered(intent.excluded?.length||intent.reviseAvailability?intent.excluded:prior?.excluded||[]);
  const explicit=intent.weekdays||[];
  const add=prior?.step==='days' && explicit.length===1 && prior.days.length+1===prior.count;
  const days=intent.sameDays?current:add?ordered([...prior.days,...explicit]):explicit.length?ordered(explicit):prior?.days||current;
  const pendingDays=prior?.step==='days';
  const count=intent.sameDays?current.length:intent.count??(explicit.length && !pendingDays?days.length:prior?.count??current.length);
  const minutes=intent.minutes??prior?.minutes??(state.profile.sessionMinutes||45);
  const memory=readCoachMemory(state.coachMemory);
  const priorities=intent.priorities?.length?intent.priorities:prior?.priorities||memory.priorities;
  const adapt=!!intent.adapt||!!(prior?.adapt && prior.split===split && prior.count===count);
  let suggest=intent.suggest || !!(prior?.suggest && !intent.split);
  if(intent.suggest && !intent.split){split=null;custom=null;}
  const scope=adjusting?prior?.scope:intent.scope;
  const avoidIds=[...new Set([...(prior?.avoidIds||[]),...clauses.avoidIds])];
  const required=adjusting?lockedIds:[...new Set([...(prior?.lockedIds||[]),...clauses.lockedIds])];
  const limits={...prior?.limits,...intent.limits};
  const prefs={avoidIds,limits,base,sl,count,days,excluded,minutes,priorities,split,custom,adapt,suggest,scope,lockedIds:required};
  const ask=(step,en,si,extra={})=>reply(sl?si:en,{...prefs,step,...extra});
  if(intent.dayQuestion)return ask('availability', 'Is '+intent.dayQuestion+' your only training day, or just the one with a '+limits[intent.dayQuestion]+'-minute cap?',
    'Je '+['ponedeljek','torek','sreda','četrtek','petek','sobota','nedelja'][WEEKDAYS.indexOf(intent.dayQuestion)]+' edini dan za trening ali imaš samo takrat omejitev '+limits[intent.dayQuestion]+' min?',{dayQuestion:intent.dayQuestion});
  if(scope==='ask')return ask('scope','What would make training feel fresh again? We can swap exercises, try a different split or rebuild your plan from scratch.',
    'Kaj bi ti spet dalo voljo do treninga? Lahko zamenjava samo vaje, izbereva drug razpored ali sestaviva povsem nov plan.',{suggest:false,split:null});
  if(scope==='full')return ask('frequency','Let’s start with a fresh week. How many days can you train?',
    'Začniva na novo. Koliko dni na teden lahko treniraš?',{split:null,custom:null,days:[],suggest:false,scope:'rebuild'});
  const problem=reason=>{
    if(reason==='limit')return ask(prefs.lockedIds.length?'locks':'split','This plan exceeds a saved time limit. Try different days or edit Coach memory.',
      'Trening presega shranjeno časovno omejitev. Spremeni dneve ali omejitev v Coach memory.');
    if(reason==='avoid')return ask(prefs.lockedIds.length?'locks':'split','No suitable substitute fits your saved preferences. Try a different split or edit Coach memory.',
      'Ne najdem ustrezne zamenjave. Poskusi drug razpored ali uredi Coach memory.');
    if(reason==='no-swap'||reason==='locked'||prefs.lockedIds.length)return ask('locks','I couldn’t fit a suitable swap with these choices. Unlock an exercise or try a different split.',
      'S temi izbirami ne najdem primerne zamenjave. Odkleni kakšno vajo ali poskusi drug razpored.');
  };
  if(scope==='exercises'){
    if(state.program.trainingBlock?.completed)return reply(sl?'Blok je končan. Izberi Edit plan v pregledu bloka.':'This block is complete. Open Block review and choose Edit plan.');
    try {
      const {program}=generate(state,prefs);
      return ask('review','Keep the split and your current block. Check the exercise swaps before applying.',
        'Razpored in trenutni blok ostaneta enaka. Pred potrditvijo preveri zamenjave vaj.',{preview:describe(program,state.program)});
    }catch(error){return problem(error.message)||problem('no-swap');}
  }
  if(prior?.scope==='rebuild'&&!intent.split&&!intent.suggest){
    prefs.scope='rebuild';
    if(count>=2&&count<=6&&days.length!==count)return ask('days','Which days are available?','Kateri dnevi ti ustrezajo?');
    if(days.length===count&&!intent.minutes&&prior.step!=='minutes')return ask('minutes','How long should each workout be?','Koliko časa imaš za vsak trening?');
    if(times.includes(minutes)&&days.length===count)return ask('split','Which split should we build?','Kateri razpored želiš?',{scope:undefined});
  }
  if(count===1||count===7)return ask('frequency','Automatic plans cover 2–6 days. For '+count+' use Edit plan, or choose another frequency.','Samodejni plani zajemajo 2–6 dni. Za '+count+' uporabi Edit plan ali izberi drugo pogostost.',{manual:true});
  if(!Number.isInteger(count)||count<2||count>6)
    return ask('frequency','I can build 2 to 6 training days per week. How many work for you?','Sestavim lahko plan za 2 do 6 dni na teden. Koliko dni ti ustreza?');
  if(!times.includes(minutes))
    return ask('minutes','How many minutes can you set aside for each workout? Choose a supported session length.','Koliko časa imaš za vsak trening? Izberi trajanje.');
  if(priorities.length>2)return ask('priorities','Which one or two muscle groups should I prioritize?','Kateri eno ali dve mišični skupini naj poudarim?',{priorities:[]});
  if(!split && !suggest){
    if(intent.count!=null||explicit.length||intent.minutes||intent.priorities?.length||excluded.length){
      prefs.split=split=splitOf(state.program);
      if(!split)prefs.suggest=suggest=true;
    }else return ask('split',`You train ${current.length} days a week. Which split would you like? I can also suggest one or use a custom sequence like Upper / Lower / Full Body.`,
      `Zdaj treniraš ${current.length} dni na teden. Kateri razpored želiš? Lahko ga predlagam tudi jaz ali pa napiši svoj vrstni red, recimo Upper / Lower / Full Body.`);
  }
  if(split==='custom'){
    const allowed=[2,3,4,5,6].filter(n=>resolveOtherWeeklyStructure(custom,n)?.kind==='custom');
    if(!allowed.length)return ask('split','Which workout focus goes on each day? Separate them with /, for example Upper / Lower / Full Body.','Kako naj si sledijo treningi? Loči jih z /, recimo Upper / Lower / Full Body.',{split:null,custom:null});
    if(!allowed.includes(count))return ask('frequency',`That sequence needs ${allowed.join(' or ')} days. Change the number of days or give me a different sequence?`,
      `Za ta vrstni red potrebuješ ${allowed.join(' ali ')} dni. Spremeniva število dni ali vrstni red treningov?`,{allowed});
  }else if(split){
    const definition=structures[split], match=definition.compatibility[count];
    const allowed=Object.keys(definition.compatibility).filter(n=>definition.compatibility[n]==='exact').map(Number);
    const exact=allowed.join(sl?' ali ':' or ');
    if(!templates[split]?.[count]||match==='incompatible'||match==='inspired')
      return ask('frequency',`${definition.label} doesn’t fit a ${count}-day week as requested. Switch to ${exact} days or pick a different split?`,
        `Razpored ${definition.label} se ne izide v ${count} dneh. Ti ustreza ${exact} dni ali raje izbereva drug razpored?`,{allowed});
    if(match==='adapted' && !adapt && !suggest){
      const sequence=PROGRAM_TEMPLATES[templates[split][count]].sessions.map(d=>d.name).join(' → ');
      return ask('adapt',`For ${count} days I’d adapt this to ${sequence}. Keep those ${count} days or use ${exact} for the standard split?`,
        `Za ${count} dni predlagam prilagoditev ${sequence}. Obdrživa ${count} dni ali želiš običajni razpored za ${exact} dni?`,{allowed});
    }
  }
  if(7-excluded.length<count)return ask('frequency',`Only ${7-excluded.length} days are available. How many training days can you do?`,
    `Na voljo je le ${7-excluded.length} dni. Kolikokrat na teden lahko treniraš?`,{allowed:[2,3,4,5,6].filter(n=>n<=7-excluded.length)});
  if(days.length!==count||days.some(d=>excluded.includes(d))){
    const available=days.filter(d=>!excluded.includes(d));
    return ask('days',`Which ${count} weekdays work for you? Select the days or type them here.`,
      `Katerih ${count} dni ti ustreza? Izberi dneve ali jih napiši v pogovor.`,{days:available});
  }
  const last=prior?.preview?.templateId;
  const options=onboardingSplitOptions(count).filter(o=>structures[o.id]).map(o=>o.id);
  const candidates=split?[split]:[...new Set([...options,...Object.keys(structures)])].filter(id=>
    structures[id].compatibility[count]==='exact' && templates[id][count]!==state.program.templateId && templates[id][count]!==last);
  let reason;
  for(const id of candidates){
    try{
      const request={...prefs,split:id};
      const {program}=generate(state,request);
      if(!split && [state.program.name,prior?.preview?.name].includes(program.name))continue;
      const preview=describe(program,state.program);
      const note=sl?`Predlagam ${program.name}. `:`I suggest ${program.name}. `;
      const why=suggestionReason(id,sl);
      const keep=sl?'Pred potrditvijo preveri dneve, vaje in serije.':'Check the days, exercises and sets before applying.';
      return reply(suggest?note+why:keep,{...request,step:'review',preview});
    }catch(error){
      if(error.conflict && split){
        const [from,to]=error.conflict;
        return ask('days',`The workouts on ${from} and ${to} overlap too much on consecutive days. Can you move one or would you prefer a different split?`,
          `Treninga ${from} in ${to} sta zaporedna in preveč podobna. Lahko prestaviš enega ali raje poskusiva drug razpored?`,{recovery:true});
      }
      reason=error.clarification?.reason||error.message;
    }
  }
  const issue=problem(reason);
  if(issue)return issue;
  if(reason==='duration')return ask('minutes','This week needs more time. Can you choose a longer session?','Za te treninge potrebuješ več časa. Lahko izbereš daljše trajanje?');
  return ask('split','I couldn’t fit that week to your equipment, restrictions and session length. Try another split or change the session length.',
    'Ta razpored se z izbrano opremo, omejitvami in časom ne izide. Poskusiva drug razpored ali daljše treninge?',{split:null,custom:null,suggest:false});
}

function suggestionReason(split,sl){
  const reasons={
    'full-body':['You’ll train both upper and lower body each session, with different exercises across the week.','Na vsakem treningu vključiš zgornji in spodnji del telesa, vaje pa se med dnevi razlikujejo.'],
    'push-pull':['Group presses and pulls on separate days, with leg work spread across the week.','Potiske in vleke ločiš po dnevih, vaje za noge pa razporediš čez teden.'],
    'push-pull-legs':['Give presses, pulls and legs their own sessions on the days you picked.','Potiski, vleki in noge dobijo vsak svoj trening na izbrane dneve.'],
    'upper-lower':['Alternating upper and lower days changes which exercises you pair together.','Z izmenjavo zgornjega in spodnjega dela telesa vaje združiš drugače.'],
    'arnold':['Pair chest with back, then give shoulders and arms a separate session.','Prsi in hrbet združiš na enem treningu, ramena in roke pa na drugem.'],
    'torso-limbs':['This pairs arm work with legs and keeps your torso work together.','Roke treniraš z nogami, vaje za trup pa združiš na drugem treningu.'],
    'body-part':['Each day has a narrower focus so you can change the exercise pairings.','Vsak dan ima ožji poudarek, zato lahko vaje razporediš drugače.'],
    pplul:['Pair three focused sessions with two broader upper and lower days.','Trem usmerjenim treningom dodaš še trening zgornjega in spodnjega dela telesa.'],
  };
  return reasons[split]?.[sl?1:0]||'';
}
function generate(state,request){
  if(request.scope==='repeat-week')return copyWeek(state,request);
  const {split,custom,count,days,minutes,priorities}=request;
  if(request.scope==='exercises'){
    const gym=defaultGymProfile(state);
    const profile=gym?equipmentProfile(state.profile,gym.equipment,gym.environment):state.profile;
    const program=personalizePlan(state,structuredClone(state.program),profile,request);
    program.userEdited=true;
    if(!validateProgram(program,profile).valid)throw Error('no-swap');
    return {program,profile};
  }
  if(!times.includes(minutes)||!Number.isInteger(count)||count<2||count>6||ordered(days).length!==count||days.length!==count||
    days.some(d=>request.excluded.includes(d)))throw Error('Check training days.');
  const gym=defaultGymProfile(state);
  const base=gym?equipmentProfile(state.profile,gym.equipment,gym.environment):state.profile;
  const profile={...base,daysPerWeek:count,availableDays:days,sessionMinutes:minutes,trainingSplitChoice:'other',
    trainingPreferences:split==='custom'?custom:structures[split].presetValue};
  if(priorities.length){
    profile.priorities=priorities;
    profile.prioritySources={...base.prioritySources,manual:priorities};
  }
  const same=split===splitOf(state.program) && count===state.program.days.length;
  const program=same && split!=='custom'?buildReplacementProgram(profile,state.program,state.workouts):buildProgram(profile);
  if(program.splitPreference?.id!==split || !program.splitPreference.honored || !program.days.every(d=>days.includes(d.weekday)))
    throw Error('Review split.');
  program.includeRecommendedWarmups=state.program.includeRecommendedWarmups??program.includeRecommendedWarmups;
  personalizePlan(state,program,profile,request);
  const valid=validateProgram(program,profile);
  if(valid.recoveryConflict)throw Object.assign(Error('Review training days.'),{conflict:valid.recoveryConflict});
  if(!valid.valid)throw Error(valid.errors.some(e=>/duration/.test(e))?'duration':'Review training constraints.');
  const block=state.program.trainingBlock;
  const startDate=nextStartDate({...state,program},Date.now());
  program.trainingBlock=createTrainingBlock(program,{startDate,totalWeeks:block?.totalWeeks,
    includeDeload:!block||block.plannedDeloadWeek!=null,plannedDeloadWeek:block?.plannedDeloadWeek});
  program.rotationStartDate=startDate;
  program.weekdaysPinned=true;
  return {profile,program};
}
function describe(program,before){
  const block=program.trainingBlock;
  return {templateId:program.templateId,name:program.name,startDate:block?.startDate,weeks:block?.totalWeeks,comparison:comparePlans(before,program),
    days:program.days.map(day=>({weekday:day.weekday,name:day.name,minutes:day.estimatedMinutes,
      exercises:day.exercises.map(e=>({id:e.exerciseId,name:exerciseName(e),sets:e.sets.length,min:e.repMin,max:e.repMax,rir:e.targetRir,rest:e.restSeconds}))}))};
}

// A reply contains a compact, read-only preview. Rebuild and compare it at
// confirmation so even a restored conversation cannot inject a saved plan.
export function applyCoachPlan(state,entryId,persist,defer=false){
  const entry=coachEntries(state).at(-1), request=currentPlanChange(state);
  if(state.activeWorkout||state.activeOptionalSession)throw Error('Finish your active workout first.');
  if(!state.program||entry?.id!==entryId||request?.step!=='review'||request.base!==token(state))
    throw Error('Your plan or training data changed. Ask Coach for a fresh plan.');
  const {program,profile}=generate(state,request);
  if(request.scope==='repeat-week' && program.days.map(d=>d.weekday).join()!==request.days?.join())throw Error('Your training days changed. Ask Coach for a fresh plan.');
  if(JSON.stringify(describe(program,state.program))!==JSON.stringify(request.preview))throw Error('Your preview changed. Ask Coach for a fresh plan.');
  const next=structuredClone(state);
  const block=state.program.trainingBlock;
  if(defer){
    if(!block?.id||block.completed||['repeat-week','exercises'].includes(request.scope))throw Error('Choose a new split during an active block.');
    const {preview,base,...settings}=request;
    next.nextCoachBlock={blockId:block.id,planId:state.program.id,settings};
    coachEntries(next).at(-1).actionResult={status:'scheduled',blockId:block.id};
    if(!persist(next))throw Error('Could not save your next block. Try again.');
    return next;
  }
  coachEntries(next).at(-1).actionResult={status:'applied',programId:program.id,appliedAt:Date.now()};
  touchCoachConversation(next,next.activeCoachConversationId,Date.now(),{user:true});
  if(request.scope==='exercises')return saveCoachEdit(next,program,'Updated exercises with Coach',persist);
  return startGeneratedPlan(next,state,program,profile,request,persist);
}

// A saved intention is regenerated with the latest history and equipment.
// No stale program is silently installed from an old backup or conversation.
export function previewNextCoachBlock(state){
  const pending=state.nextCoachBlock,block=state.program?.trainingBlock;
  if(!pending||!block?.completed||pending.blockId!==block.id||pending.planId!==state.program.id)return null;
  try{
    const request=pending.settings;
    if(request.scope==='exercises'||request.step!=='review')throw Error();
    const {program}=generate(state,request);
    return {...request,base:token(state),preview:describe(program,state.program)};
  }catch{return {unavailable:true};}
}
export function startNextCoachBlock(state,review,persist){
  const current=previewNextCoachBlock(state);
  if(!current?.preview||JSON.stringify(current)!==JSON.stringify(review)||state.activeWorkout||state.activeOptionalSession)
    throw Error('Your data changed. Review the next block again.');
  const {program,profile}=generate(state,current);
  return startGeneratedPlan(structuredClone(state),state,program,profile,current,persist);
}
function startGeneratedPlan(next,state,program,profile,request,persist){
  delete next.nextCoachBlock;
  const block=state.program.trainingBlock;
  if(block?.completed){
    const archived=next.completedTrainingBlocks.find(b=>b.id===block.id);
    const summary=reviewTrainingBlock(state);
    if(archived)archived.reviewSummary=summary;
    else next.completedTrainingBlocks.push({...structuredClone(block),program:next.program,reviewSummary:summary});
  }
  next.flexibleWeek=null;
  // Keep broader availability when the same training days are retained.
  if(currentDays(state).join()===request.days.join() && request.days.every(d=>state.profile.availableDays?.includes(d)))
    profile.availableDays=state.profile.availableDays;
  return persistProgramReplacement(next,program,{profile,source:'coach'},persist);
}
