import { askDecision } from './decisionSheet.js';

const scopes={
  coach:['Coach','your message, recent chat, training profile, restrictions, workout history and relevant Coach preferences to answer you'],
  plan:['Plan suggestions','your goals, age range, equipment, training restrictions, preferences and relevant workout history to suggest a plan or exercises'],
  restrictions:['Training restrictions','your restriction notes and exercise information to interpret your training limits'],
  import:['Plan import','your pasted training notes and relevant profile settings to interpret a plan'],
  photos:['Photo review','your selected photos, training goal and experience to suggest training priorities']
};
const kinds={'combine-intent':'coach','follow-ups':'plan',replacements:'plan','import-plan':'import','interpret-import':'import','training-safety':'restrictions','physique-review':'photos'};
export function isAdultProfile(profile){
  return ['18–29','30–39','40–49','50–59','60+'].includes(profile?.ageRange);
}
const prefix='rook.ai.permissions.v1:';
export function revokeAIConsent(storage=localStorage){
  for(let i=storage.length-1;i>=0;i--){
    const key=storage.key(i);
    if(key?.startsWith(prefix))storage.removeItem(key);
  }
  revision++;
}
let revision=0;
const denied=()=>Object.assign(new Error('Nothing was sent to OpenAI. You can keep training locally.'),{code:'ai-declined'});
export async function permissionForAI(operation,uid,signal,ask=askDecision){
  const kind=kinds[operation]||operation, scope=scopes[kind], version=revision;
  if(!Array.isArray(scope)||!uid||signal?.aborted)throw denied();
  const key=prefix+encodeURIComponent(uid)+':'+kind;
  const once=kind==='photos';
  const consent=()=>{try{return localStorage.getItem(key)==='yes';}catch{return false;}};
  let saved=!once&&consent();
  if(!saved){
    if(!await ask({title:scope[0]+' with OpenAI?',body:'ROOK will send '+scope[1]+'. '+
      (once?'This permission is for these photos only.':'Allow this category on this device until you reset permissions in Profile → Help.')+
      ' Local logging stays available either way.',confirm:once?'Send these photos':'Allow '+scope[0].toLowerCase(),cancel:'Keep local',signal})
      ||signal?.aborted||version!==revision)throw denied();
    if(!once)try{localStorage.setItem(key,'yes');saved=true;}catch{/* private mode grants one request */}
  }
  return ()=>{if(signal?.aborted||version!==revision||saved&&!consent())throw denied();};
}

// Preserve workout and exercise names. Strip identity fields from profile objects,
// including embedded snapshots and profiles used by follow-up operations.
export function privateAIRequest(operation,payload){
  return JSON.stringify({operation,payload},(key,value)=>{
    if(!value||typeof value!=='object'||Array.isArray(value))return value;
    if(/profile|personalDetails/i.test(key)||('name' in value&&('ageRange' in value||'availableDays' in value))){
      const {name,firstName,lastName,displayName,email,...training}=value;
      return training;
    }
    return value;
  });
}
