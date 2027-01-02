import { exerciseCatalog, isExerciseGloballyBlocked } from './domain.js';

const norm = value => String(value).normalize('NFD').replace(/\p{M}/gu,'')
  .toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
let dictionary;
function names(){
  if(dictionary)return dictionary;
  const labels=new Map();
  for(const item of Object.values(exerciseCatalog)){
    if(isExerciseGloballyBlocked(item.id))continue;
    for(const label of [item.name,item.id,...(item.aliases||[])]){
      const key=norm(label);
      if(!key)continue;
      if(!labels.has(key))labels.set(key,new Set());
      labels.get(key).add(item.id);
    }
  }
  dictionary=labels;
  return labels;
}
export function exerciseMatches(value){
  const key=norm(value);
  if(/^(?:squats?|pocep\w*)$/.test(key)){
    return Object.keys(exerciseCatalog).filter(id=>/(?:^|-)squat$/.test(id)&&!isExerciseGloballyBlocked(id));
  }
  return [...(names().get(key)||[])];
}

// Consume a complete clause or ask. Never approximate compound names with a partial match.
const clause=/\b(keep|retain|preserve|include|ohrani|obdrzi|pusti|vkljuci|without|avoid|exclude|remove|no|brez|izkljuci|odstrani|ne daj)\s+([^,;.!?]+?)(?=\s+(?:(?:and|pa|in|but|ampak)\s+)?(?:keep|retain|preserve|include|ohrani|obdrzi|pusti|vkljuci|without|avoid|exclude|remove|no|brez|izkljuci|odstrani|ne daj|on|for|ob|za)\b|[,;.!?]|$)/g;
const schedule=/^(?:(?:the|my|same|current|isti|moj|trenutni) )*(?:days?|split|plan|schedule|weekends?|weekdays?|razpored\w*|dneve|vikend\w*|mon(?:day)?s?|tue(?:sday)?s?|wed(?:nesday)?s?|thu(?:rsday)?s?|fri(?:day)?s?|sat(?:urday)?s?|sun(?:day)?s?|ponedel\w*|tor\w*|sred\w*|cetrt\w*|pet\w*|sobot\w*|nedelj\w*)\b/;
export function planClauses(message){
  const lockedIds=[],avoidIds=[];
  let unresolved='';
  const raw=String(message).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  // Resolve negation before interpreting the verb. Do not silently drop the
  // second exercise when an instruction lists several names separated by commas.
  const positive=raw
    .replace(/\b(?:do not|don['’]?t|never)\s+(?:remove|exclude|avoid)\b/g,'keep')
    .replace(/\b(?:do not|don['’]?t|never)\s+(?:keep|include|add)\b/g,'avoid')
    .replace(/\bne (?:odstrani|izkljuci)\b/g,'ohrani')
    .replace(/\bne (?:obdrzi|vkljuci|ohrani|dodaj)\b/g,'brez');
  let list=false;
  const joined=positive.split(',').reduce((result,part,i)=>{
    const label=norm(part).replace(/^(?:and|in|pa) /,'');
    const first=label.split(/\s+(?:and|in|pa|without|avoid|keep|brez|obdrzi|ohrani|on|for|ob|za)\s+/)[0];
    const append=list && (exerciseMatches(label).length || exerciseMatches(first).length);
    list=append || [...part.matchAll(clause)].some(([,verb,value])=>!schedule.test(norm(value)));
    return result+(i?(append?' and ':','):'')+(append?part.trim().replace(/^(?:and|in|pa) /,''):part);
  },'');
  const cleaned=joined.replace(clause,(whole,verb,label)=>{
    const value=norm(label).replace(/^(?:the |my |vajo |vaje )/,'').replace(/ (?:and|in|pa|but|ampak|please|prosim)$/,'');
    if(schedule.test(value)||/^(?:thanks|hvala|need to|change|equipment|legs|cardio)\b/.test(value))return whole;
    const keep=/^(keep|retain|preserve|include|ohrani|obdrzi|pusti|vkljuci)$/.test(verb);
    const parts=exerciseMatches(value).length?[value]:value.split(/\s+(?:and|in|pa)\s+/);
    for(const part of parts){
      const candidates=exerciseMatches(part);
      if(candidates.length!==1){unresolved=part||label;return whole;}
      (keep?lockedIds:avoidIds).push(candidates[0]);
    }
    return ' ';
  }).replace(/(?:\s+(?:and|in|pa|but|ampak))?[\s,]+$/,'').trim();
  return {cleaned,lockedIds,avoidIds,unresolved};
}
