import { WEEKDAYS } from './domain.js';
import { namedTrainingStructure, resolveOtherWeeklyStructure, TRAINING_STRUCTURES } from './splitPreferences.js';
import { TRAINING_PRIORITY_OPTIONS } from './prioritySelection.js';

// Both the provider and the offline shortcuts supply preferences only.
// The catalog, exercises, prescriptions and calendar always come from ROOK.
const plain = text => String(text).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[’']/g,'');
const dayWords = [
  /^(?:mon(?:day)?s?|pon(?:edelj\w*)?)$/, /^(?:tue(?:s(?:day)?)?s?|tor(?:ek|ke|kih)?)$/,
  /^(?:wed(?:nesday)?s?|sre(?:d\w*)?)$/, /^(?:thu(?:rs?(?:day)?)?s?|cet(?:rt\w*)?)$/,
  /^(?:fri(?:day)?s?|pet(?:ek|ke|kih)?)$/, /^(?:sat(?:urday)?s?|sob(?:ot\w*)?)$/,
  /^(?:sun(?:day)?s?|ned(?:elj\w*)?)$/,
];
const numbers = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,en:1,dva:2,tri:3,stiri:4,pet:5,sest:6,sedem:7};
export const dayIndex=token=>dayWords.findIndex(pattern=>pattern.test(token));
function expandDayRanges(text){
  return text.replace(/\b([a-z]+)\s*(?:[-–]|\s(?:to|through|do)\s)\s*([a-z]+)\b/g,(range,from,to)=>{
    const first=dayIndex(from),last=dayIndex(to);
    if(first<0||last<0)return range;
    return Array.from({length:(last-first+7)%7+1},(_,i)=>WEEKDAYS[(first+i)%7].toLowerCase()).join(' ');
  });
}
const numberText = text => text.replace(/\b[a-z]+\b/g,(word,offset)=> {
  // "pet" also abbreviates Friday in lists of weekdays.
  if(word==='pet' && !/^\s*(?:dni|dnev|krat|trening)/.test(text.slice(offset+3)) && text!=='pet')return word;
  return numbers[word] ?? word;
});
const splitPatterns = [
  ['pplul',/\b(?:pplul|ppl (?:ul|upper lower)|push pull legs upper lower)\b/],
  ['push-pull-legs',/\b(?:ppl|push pull (?:legs?|noge))\b/],
  ['upper-lower',/\b(?:ul|upper (?:body )?lower|zgornji (?:del )?spodnji)\b/],
  ['push-pull',/\bpush pull\b/],['torso-limbs',/\btorso limbs?\b/],
  ['full-body',/\b(?:full ?body|whole body|total body|celo telo|celotno telo)\b/],
  ['arnold',/\barnold(?! press)\b/], ['body-part',/\b(?:bro split|body ?part|one muscle per day)\b/],
];
export const focusWords = [
  ['Chest',/chest|prs[ai]/], ['Back',/back|hrb/], ['Shoulders',/shoulders?|rame/],
  ['Arms',/arms?|\brok(?:e|ah|am)\b/], ['Quads',/quads?|kvadricep/], ['Hamstrings / glutes',/glutes?|hamstrings?|zadnjic/],
  ['Calves',/calves|meca/], ['Abs / core',/abs|core|trebuh/],
];
export const isDayScope = text => /\b(today|tonight|tomorrow|this week|just for|one off|only this|next workout|danes|jutri|ta teden|samo za|tokrat|enkratno|naslednji trening)\b|\d{4}-\d\d-\d\d/.test(plain(text));
export const isPlanContext = text => /\b(plan\w*|split\w*|rutino|program\w*|razpored\w*|routine|training week|weekly workouts|treninge)\b/.test(text);
const variety = /\b(bored|boring|stale|mix (?:things|it) up|something (?:new|different|fresh)|shake (?:things|it) up|sick of|tired of|fed up|switch it up|navelic\w*|dolgcas\w*|dolgocas\w*|presed\w*|nekaj (?:novega|drugacnega)|tega mam dost|predlagaj drug plan)\b/;
const change = /\b(change|switch|convert|turn|swap|replace|redo|rebuild|rework|restructure|redesign|new|different|try|want|prefer|make|go (?:to|from)|recommend|suggest|build|give|set up|move to|do|lets|start|spremen\w*|zamenj\w*|presalt\w*|prestav\w*|preklop\w*|preid\w*|predlag\w*|nared\w*|daj|hocem|zelim|rad bi|sel bi|nov\w*|preured\w*|menj\w*)\b/;
const temporaryOrInformation = /\b(what is|what does|compare|vs|versus|difference|explain|how does|should i|better than|pros and cons|kaj je|razlozi|primerjaj|kako deluje|a je boljs\w*|razlika)\b/;
const noChange = /\b(?:(?:dont|do not|never|no need to)(?: want to)?|ne(?: mi| zelim| bi)?)\s*(?:change|replace|switch|edit|alter|spremen\w*|menj\w*|zamenj\w*)\b/;
export const planOutOfScope = text => temporaryOrInformation.test(plain(text))||noChange.test(plain(text))||
  /\b(?:do i have|how many|how often|how do|what are|what about my|tell me about|does my|will my|can you explain|koliko|kaj pomeni|ali imam|zakaj|nisem navelic\w*|not bored)\b/.test(plain(text));
export function parsePlanIntent(message, previous, {localOnly=false, language}={}) {
  const raw=plain(message).trim();
  const sl=/\b(daj|spremen\w*|zamenj\w*|preklop\w*|navelic\w*|trening\w*|dolgcas\w*|dolgocas\w*|nekaj|lahko|zelim|tedn\w*|dni|dne\w*|predlag\w*|hocu|hocem|ponedel\w*|samo|razpored\w*|namesto|nazaj|obdrzi|iz|prosim|rutino|tezko|ritem|stiri|sest)\b/.test(raw)
    || language==='Slovenian' || (!!previous?.sl && !/\b(switch|change|please|suggest|days|instead|i want|my plan)\b/.test(raw));
  if(!isDayScope(raw) && /^(?:please |prosim |daj )?(?:(?:zamenjaj|menjaj|spremeni|osvezi)(?: mi)? (?:samo )?(?:vse )?vaje(?:[, ]+.*(?:isti|enak|isti razpored|brez spremembe razporeda))?|ne (?:zelim |bi )?(?:menjat\w*|spremeniti) (?:plana|razporeda)[, ]+samo vaje|(?:swap|change|replace|refresh) (?:just |only |all )?(?:my |the )?exercises(?:[, ]+keep (?:my |the )?(?:same )?(?:days|schedule|split))?)[.! ]*$/.test(raw) && !/\b(brez|without|pain|boli)\b/.test(raw))return {sl,scope:'exercises'};
  if(previous && (/^(?:cancel|stop|no thanks|never ?mind|forget it|keep (?:my |the )?(?:current |old )?(?:plan|split)|preklici|pusti|ne hvala|obdrzi (?:moj |trenutni )?plan)[. !]*$/.test(raw) || noChange.test(raw)))return {cancel:true,sl};
  if(isDayScope(raw)||planOutOfScope(raw))return null;
  if(previous?.step==='availability'){
    if(/^(?:only that day|samo ta dan)$/.test(raw))return {sl,count:1,weekdays:[previous.dayQuestion]};
    if(/^(?:just the time limit|samo casovna omejitev)$/.test(raw))return {sl};
  }
  if(previous?.step==='scope'){
    if(/^(?:just |only |samo |zgolj )?(?:new |druge |nove )?(?:exercises?|vaje)(?: only)?[.! ]*$/.test(raw))return {sl,scope:'exercises'};
    if(/^(?:(?:a |an )?(?:new |different |another |drug |nov )?split|drug razpored)[.! ]*$/.test(raw))return {sl,scope:'split',suggest:true};
    if(/^(?:a |an )?(?:brand new|entirely new|completely new|fresh|new|cisto nov|povsem nov|celoten|nov|cel) (?:plan|program)[.! ]*$/.test(raw))return {sl,scope:'full'};
  }
  const text=expandDayRanges(numberText(raw)).replace(/\btwice (?:a week|per week|weekly)\b/g,'2 days').replace(/\bthrice (?:a week|per week|weekly)\b/g,'3 days')
    .replace(/\bmwf\b/g,'mon wed fri');
  const target=text.split(/\b(?:to|into|na|v|for a|instead of|namesto)\s+|\s*(?:→|->)\s*/).filter(Boolean);
  const destination=/\b(instead of|namesto)\b/.test(text) ? target[0] : target.at(-1);
  const words=v=>v.toLowerCase().replace(/[^a-z0-9]+/g,' ').replace(/\b(and|in|pa)\b/g,'').replace(/\s+/g,' ').trim();
  const find=v=>splitPatterns.find(([,pattern])=>pattern.test(words(v)))?.[0];
  const exact=namedTrainingStructure(raw);
  let split=exact?.id || find(destination) || [...target].reverse().map(find).find(Boolean) || find(text);
  let custom;
  if(text.includes('/')||text.includes('+')){
    const candidate=text.replace(/^.*?\b(?:to|into|na|split with|split|plan|week)\s*[: ]\s*/,'').replace(/^(?:change|switch|try|daj|i want)\s+/,'').replace(/[.!?]+$/,'').trim();
    if(!namedTrainingStructure(candidate) && candidate.length<=180){
      for(let n=2;n<=6;n++){
        const match=resolveOtherWeeklyStructure(candidate,n);
        if(match?.kind==='custom'){custom=candidate;split='custom';break;}
      }
    }
  }
  const wantsVariety=variety.test(raw) || /\b(?:surprise me|choose for me|you (?:choose|pick)|pick for me|suggest (?:a |another )?(?:new |different )?(?:split|plan)|izberi (?:sam|ti)|preseneti me|ti predlagaj|predlagaj (?:mi )?(?:nov )?(?:split|plan|nekaj))\b/.test(raw);
  if(wantsVariety && !/\b(?:to|try|na|v|want|zelim|daj)\s+(?:a |an )?/.test(raw) && !custom)split=undefined;
  const weekdays=[], excluded=[];
  let negative=false;
  for(const token of text.split(/[^a-z0-9]+/)){
    if(/^(?:except|avoid|without|no|not|cant|cannot|excluding|brez|razen|ne|nemorem)$/.test(token)){negative=true;continue;}
    if(/^(?:but|instead|only|samo|lahko|ampak)$/.test(token))negative=false;
    const index=dayIndex(token);
    const days=index!==-1 ? [WEEKDAYS[index]] : /^(weekends?|vikend\w*)$/.test(token) ? WEEKDAYS.slice(5) : /^(weekdays|delavniki)$/.test(token) ? WEEKDAYS.slice(0,5) : [];
    for(const day of days)if(!(negative?excluded:weekdays).includes(day))(negative?excluded:weekdays).push(day);
  }
  const countMatch=[...text.matchAll(/\b(\d{1,2})\s*[- ]?\s*(?:training days?|days?|sessions?|workouts?|times|x(?: a week)?|krat|dni|dan|dne[vh]\w*|trening\w*)\b/g)].at(-1);
  const repeat=text.match(/\b(?:ppl|push[\s/-]+pull[\s/-]+legs|upper[\s/-]+lower|ul|arnold)\s*(?:x|×)\s*(\d)\b/);
  const minutes=Number(text.match(/\b(\d{1,3})[ -]*(?:min\w*|m)\b/)?.[1]||0);
  let count=repeat && split?TRAINING_STRUCTURES[split]?.canonicalSessionSequence.length*Number(repeat[1]):Number(countMatch?.[1]??exact?.frequency??(previous && /^\d{1,2}[.!]?$/.test(text)?parseInt(text):NaN));
  const focus=text.match(/\b(?:focus(?:ed|ing)? (?:on |more on )?|emphasi[sz]e |prioriti[sz]e |more (?:focus on )?|poudar\w* (?:na )?|vec (?:za )?)(.+)/)?.[1] || (previous?.step==='priorities'?text:null);
  const priorities=focus?focusWords.filter(([,pattern])=>pattern.test(focus)).map(([key])=>key):[];
  const direct=!!exact||!!custom||!!split && (change.test(raw)||Number.isFinite(count)||weekdays.length||target.length>1||words(raw).startsWith(words(TRAINING_STRUCTURES[split].label))||/^(?:use |please |ppl|ul)\b/.test(text));
  const schedule=/\b(?:only (?:train|work out)|can train|days? (?:a|per) week|treniram lahko|lahko treniram|na teden|tedensko)\b/.test(text);
  const answer=!!previous && (split||weekdays.length||excluded.length||Number.isFinite(count)||minutes||priorities.length||/^(?:yes|sure|ok|ja|da|lahko|prilagodi|adapt|same days|keep my days|isti dnevi|suggest another|another one|se enega)\b/.test(raw));
  const planRequest=change.test(raw)&&isPlanContext(raw)&&!/\b(?:exercises?|bench|sets?|reps?|vajo|vaje|serij\w*|weight|tezo|move my)\b/.test(raw);
  const resize=Number.isFinite(count)&&/\b(?:change|make|reduce|increase|cut|switch|spremeni|znizaj|povecaj|preidi|zmanjsaj|predelaj)\b/.test(raw);
  const timeChange=minutes && /\b(?:workouts|each workout|sessions|treningi|na trening|vsak trening)\b/.test(raw);
  if(!direct && !answer && !planRequest && !wantsVariety && !resize && !timeChange && !(schedule && (Number.isFinite(count)||weekdays.length)))return null;
  if(!direct && !previous && /\b(?:why|explain|how|what|kako|zakaj)\b/.test(raw) && !wantsVariety)return null;
  // Do not discard exercise-specific, equipment or injury constraints in an otherwise valid split request.
  if(/\b(?:pain|hurts?|injur\w*|boli\w*|poskodb\w*|dumbbells?|barbells?|machines?|bodyweight|brez utezi|ruck\w*|rock\w*|bench press|squats?|deadlifts?|pocep\w*|no legs|brez nog|keep (?:all |my |the )?exercises|ohrani vaje|no equipment|strength only|no cardio)\b/.test(raw))
    return localOnly?{sl,unsupported:true}:null;
  // Leave multi-part or ambiguous directions to the structured AI interpreter.
  if(!localOnly && (raw.length>160 || /\b(?:provided|unless|but keep|instead of doing|except for|samo ce|obdrzi vaje|keep my|keep the|every other|alternat\w*|every second|vsak drugi|only use|at least|at most|najmanj|najvec|or|ali)\b/.test(raw)))return null;
  if(!split && planRequest && !answer && !wantsVariety && !Number.isFinite(count) && !weekdays.length && !minutes && !priorities.length &&
    !/^(?:change my (?:training )?plan|change my split|spremeni (?:mi )?(?:trening )?plan)[.!?]?$/.test(raw) && !localOnly)return null;
  return {sl,split,custom,count:Number.isFinite(count)?count:undefined,weekdays,excluded,minutes:minutes||undefined,priorities,
    scope:!split && variety.test(raw) && !/\b(?:predlagaj drug plan|choose for me|izberi ti|suggest (?:a |another )?split)\b/.test(raw)?'ask':undefined,
    suggest:wantsVariety||/^(?:suggest another|another one|se enega)\b/.test(raw),
    adapt:/\b(?:hybrid|adapt\w*|prilagod\w*|hibrid\w*)\b/.test(raw)||previous?.step==='adapt'&&/^(?:yes|ja|da|sure|ok|lahko)\b/.test(raw),
    sameDays:/\b(?:same days|keep my days|isti dnevi|iste dneve)\b/.test(raw),
    reviseAvailability:/\b(?:actually|now available|now i can|i can now|any day|zdaj lahko|vseeno lahko|katerikoli dan)\b/.test(raw)};
}

export function remotePlanIntent(action,language) {
  const {split,custom,count,weekdays,excluded,minutes,priorities,adapt}=action;
  if(![...Object.keys(TRAINING_STRUCTURES),'suggest','keep','custom'].includes(split) ||
    ![weekdays,excluded].every(days=>Array.isArray(days)&&days.length<=7&&new Set(days).size===days.length&&days.every(d=>WEEKDAYS.includes(d))) ||
    ![count,minutes].every(n=>n===null||Number.isInteger(n)&&n>=0) ||
    !Array.isArray(priorities)||priorities.length>2||priorities.some(p=>!TRAINING_PRIORITY_OPTIONS.includes(p)) ||
    typeof adapt!=='boolean'||(split==='custom'&&(!custom?.trim?.()||custom.length>180)))return null;
  return {sl:language==='Slovenian',split:split==='suggest'||split==='keep'?undefined:split,
    suggest:split==='suggest',custom:split==='custom'?custom:undefined,count:count??undefined,weekdays,excluded,minutes:minutes??undefined,priorities,adapt};
}

// Distinguish the week being copied from a one-off edit *for* this week.
export function weekCopyIntent(message,language) {
  const text=plain(message).replace(/\bweeks\b/g,'week').replace(/\b(?:would|id|i d) like\b/g,'want')
    .replace(/[^a-z0-9]+/g,' ').trim();
  const thisWeek=/\b(this (?:training )?week|current week|ta (?:cel )?teden|tem tednu|tega tedna|zdajsnji teden|ta tedn|ta tedenjs\w*|teden ki je pravkar minil)\b/.test(text);
  const lastWeek=/\b(last week|previous week|(?:prejsnj\w*|pretek\w*|minul\w*|zadnj\w*) (?:teden|tedn\w*))\b/.test(text);
  if(!thisWeek&&!lastWeek)return null;
  const plan=/\b(plan\w*|program\w*|razpored\w*|urnik\w*|rutino|routine|schedule|split|weekly workouts|treninge|treningi)\b/.test(text);
  if(/\b(?:workout|session|trening)\b/.test(text) && !/\b(?:weekly|training|workout) plan\b/.test(text))return null;
  const whole=/\b(repeat|copy|duplicate|reuse|recreate|ponov\w*|kopir\w*|prekopir\w*|ponavl\w*)\b/.test(text);
  const compare=/\b(same|like|identical|match\w*|exact\w*|identic\w*|enak\w*|ist[ioaem]\w*|tak\w* (?:kot|ko|kak\w*|k je)|(?:kot|kak|kakor) (?:sem|je|ta|prejsnj\w*)|po vzoru)\b/.test(text);
  const make=/\b(make|set|turn|use|build|base|from|naj bo|nared\w*|daj|spremen\w*|uporabi|nastavi|zelim|bi rad|hocu|hocem|iz)\b/.test(text);
  const asTrained=plan && make && /\b(what i did|i (?:actually )?trained|opravil\w*|naredil\w*|naredo|treniral\w*|odtren\w*)\b/.test(text);
  if(!whole&&!compare&&!make)return null;
  if(/\b(?:i like|do you like|it looks like|what was|did we|does my|kaksen je|kaksni so|a je|ali je)\b/.test(text))return null;
  if(!plan && (!whole&&!compare || /\b(workout|session|trening|vajo|exercise|today|danes|tomorrow|jutri|legs|upper|lower|push|pull)\b/.test(text)))return null;
  if(!whole&&!compare&&!asTrained && !/\b(?:as|from|based on|into|iz|za (?:moj |nov )?(?:tedenski |weekly )?plan|v (?:moj |nov )?(?:tedenski |weekly )?plan)\b/.test(text))return null;
  if(/\b(only (?:for )?this week|just (?:for )?this week|samo (?:za )?ta teden|za danes|how many|how was|kako je|koliko|kaj sem|what did|did i|did you|is (?:my|this|the)|je (?:moj |ta )?plan|ali je|show|summarize|povej|pokazi|compare|primerjaj|dont|do not|never|ne (?:bi|mi|zelim|kopir\w*|ponov\w*|spremen\w*|nared\w*))\b/.test(text)||planOutOfScope(text))return null;
  const sl=language==='Slovenian'||/\b(teden|tedn\w*|daj|ponov\w*|enak\w*|trening\w*)\b/.test(text);
  const logged=/\b(logged|completed|finished|i did|actually did|i trained|opravil\w*|naredil\w*|naredo|treniral\w*|odtren\w*|zabelezen\w*|dejansko|zakljucen\w*)\b/.test(text);
  const conflict=/\b(except|but|without|instead|ampak|razen|brez|le da|vendar|samo da|only on|samo v|hurt\w*|injur\w*|pain|boli\w*|poskodb\w*|zamenjaj|swap|replace|dodaj|izpusti|remove|exclude)\b/.test(text);
  return {sl,offset:lastWeek?-7:0,logged,conflict};
}
