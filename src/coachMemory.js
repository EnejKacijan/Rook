import { exerciseMatches } from './coachConstraints.js';
import { WEEKDAYS, exerciseCatalog, isExerciseGloballyBlocked } from './domain.js';
import { TRAINING_EMPHASIS_PRIORITIES } from './prioritySelection.js';
import { dayIndex, focusWords, isDayScope } from './coachPlanIntent.js';

const unique = (values,valid) => [...new Set(Array.isArray(values)?values:[])].filter(valid);
export function readCoachMemory(memory) {
  const avoidIds=unique(memory?.avoidIds,id=>typeof id==='string' && Object.hasOwn(exerciseCatalog,id) && !isExerciseGloballyBlocked(id));
  const priorities=unique(memory?.priorities,p=>TRAINING_EMPHASIS_PRIORITIES.includes(p)).slice(0,2);
  const limits={};
  for(const day of WEEKDAYS){
    const value=memory?.limits?.[day];
    if(Number.isInteger(value) && value>=15 && value<=180)limits[day]=value;
  }
  return {avoidIds,priorities,limits};
}

const plain=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
// Extract only explicit, lasting preferences. A chat message never writes memory.
export function memoryRequest(message,language){
  if(isDayScope(message) || /\?/.test(message))return null;
  const text=plain(message);
  const sl=language==='Slovenian'||/\b(zapomni|maram|sovrazim|rad|rada|ob|imam|mam|poudar\w*)\b/.test(text);
  const remember=/^(?:please )?(?:remember|save (?:this )?preference|zapomni si)(?: |$)/.test(text);
  const proposal={};
  const avoid=text.match(/\b(?:i (?:dont like|do not like|dislike|hate|always avoid)|ne maram|sovrazim|nimam rad[a]?) (.+)$/)?.[1];
  if(avoid){
    const name=avoid.replace(/^(?:doing |the |vaje )/,'').split(/\s+(?:and |in |pa )?(?=on (?:mon|tue|wed|thu|fri|sat|sun)|ob |v petek|i (?:only )?have |(?:i?mam) |my priority )/)[0];
    proposal.avoidIds=exerciseMatches(name);
  }
  const time=[...text.matchAll(/\b(\d{1,3}) *(?:m|min\w*)\b/g)];
  const days=unique(text.split(' ').map(word=>WEEKDAYS[dayIndex(word)]),Boolean);
  if(time.length===1 && days.length===1 && (remember||/\b(i (?:only )?have|i (?:can )?only train|i get|max|limit|i?mam|lahko treniram)\b/.test(text))){
    proposal.limits={[days[0]]:Number(time[0][1])};
  }
  const focus=text.match(/\b(?:my priority is|my priorities are|i prefer (?:more )?focus on|moja prioriteta (?:je|so)|zelim vec poudarka na|vec poudarka na|prioritize|focus on) (.+)/)?.[1];
  if(focus && (remember||/^(?:my priorit|i prefer|moja priorit|zelim vec|vec poudarka)/.test(text))){
    const items=focusWords.filter(([,test])=>test.test(focus)).map(([key])=>key);
    if(items.length<=2)proposal.priorities=items;
  }
  const memory=readCoachMemory(proposal);
  const found=memory.avoidIds.length||memory.priorities.length||Object.keys(memory.limits).length;
  if(!found && !avoid && !remember)return null;
  return {source:'plan-builder',action:null,memorySuggestion:memory,sl,
    text:memory.avoidIds.length>1?(sl?'Misliš vse te različice ali samo eno? V predogledu odstrani tiste, ki jih želiš obdržati.':'All these variations or just one? Remove any you want to keep before saving.'):found?(sl?'Želiš, da to upoštevam pri prihodnjih predlogih? Pred shranjevanjem preveri nastavitve.':'Should I use this in future plans? Review the preference before saving it.'):
      (sl?'V spomin lahko dodaš vaje, ki ti niso všeč, časovne omejitve ali mišične skupine. Izberi jih tukaj.':'Choose an exercise to avoid, a time limit or a muscle priority in Coach memory.')};
}
export function mergeCoachMemory(current,suggestion){
  const saved=readCoachMemory(current), extra=readCoachMemory(suggestion);
  return readCoachMemory({avoidIds:[...saved.avoidIds,...extra.avoidIds],limits:{...saved.limits,...extra.limits},
    priorities:extra.priorities.length?extra.priorities:saved.priorities});
}
