import {expect,it} from 'vitest';
import {planWeightHistory} from './planWeightHistory.js';

const set=(weight,extra={})=>({weight,reps:8,completed:true,...extra});
const exercise=(sets,extra={})=>({id:'entry',exerciseId:'barbell-bench-press',sets,...extra});
const workout=(day,entry,id=day)=>({id,completedAt:`${day}T12:00:00Z`,exercises:[entry]});

it('orders performed history, ignores other variants and copies mixed loads with exact precision',()=>{
  const plan=exercise([set(40),set(40)]);
  const history=[workout('2026-10-12',exercise([set(62.37),set(60)])),workout('2026-10-01',exercise([set(51),set(49)])),
    workout('2026-10-13',exercise([set(75)],{exerciseId:'dumbbell-bench-press'}))];
  const result=planWeightHistory(history,plan);
  expect(result.rows.map(row=>row.date)).toEqual(['2026-10-12','2026-10-01']);
  expect(result.reusable).toEqual([62.37,60]);
  expect(plan.sets.map(set=>set.weight)).toEqual([40,40]);
});

it.each([
  [[45],2,[45,45]],
  [[62.37,60],4,[62.37,60,60,60]],
  [[75,72.5,65],2,[75,72.5]],
  [[45,null,40],4,[45,null,40,null]],
])('maps %j to %i planned sets in order', (logged,count,expected)=>{
  const plan=exercise(Array.from({length:count},()=>set(42)));
  const result=planWeightHistory([workout('2026-10-13',exercise(logged.map(value=>set(value))))],plan);
  expect(result.reusable).toEqual(expected);
  expect(plan.sets.every(item=>item.weight===42)).toBe(true);
});

it.each([
  [set(45),set(null)],
  [set(45),set(42,{completed:false})],
  [set(45),set(42,{rawImport:{version:2,loadKind:'assisted'}})],
  [set(45),set(42,{importSetType:'normal',rawImport:{version:2,loadKind:'unknown'}})],
  [set(45),set(42,{setType:'drop'})],
])('uses only known weights and leaves other planned loads untouched (%j)',(...sets)=>{
  const result=planWeightHistory([workout('2026-10-13',exercise(sets))],exercise([set(40),set(40)]));
  expect(result.rows).toHaveLength(1);
  expect(result.reusable).toEqual([45,null]);
});

it('skips imported warm-ups and does not copy assistance or bodyweight as an external load',()=>{
  const logged=(weight,loadKind,importSetType='normal')=>set(weight,{importSetType,rawImport:{version:2,loadKind}});
  const plan=exercise([set(40),set(40)]);
  const previous=exercise([logged(15,'external','warmup'),logged(45,'external'),logged(50,'external')]);
  expect(planWeightHistory([workout('2026-10-13',previous)],plan).reusable).toEqual([45,50]);
  for(const entry of [logged(45,'assisted'),logged(45,'bodyweight'),set(null),set(0),set(30,{completed:false})]){
    expect(planWeightHistory([workout('2026-10-13',exercise([entry]))],plan).reusable).toBeNull();
  }
});

it('uses a unique compatible log from an earlier plan until the current workout has its own record',()=>{
  const plan=exercise([set(null),set(null)]),slot={day:{id:'today'},exercise:plan};
  const past={...workout('2026-10-21',exercise([set(55)],{id:'old'})),programDayId:'former'};
  const other=workout('2026-10-22',exercise([set(80)],{importRole:'Top set'}));
  const duplicate=workout('2026-10-23',exercise([set(30)],{id:'one'}));
  duplicate.exercises.push(exercise([set(25)],{id:'two'}));
  expect(planWeightHistory([past,other,duplicate],plan,slot).reusable).toEqual([55,55]);
  const specific={...workout('2026-10-20',exercise([set(62),set(61)])),programDayId:'today'};
  expect(planWeightHistory([past,specific],plan,slot).reusable).toEqual([62,61]);
  const correction={...specific,id:'correction',supersedesCompletionId:specific.id,exercises:[exercise([set(65)])]};
  const result=planWeightHistory([correction,specific],plan,slot);
  expect(result.rows.map(row=>row.id)).toEqual(['correction']);
  expect(result.reusable).toEqual([65,65]);
});

it('does not suggest unilateral loads across sides or auto-match ambiguous entries in one workout',()=>{
  const sides={left:{weight:20,reps:8,completed:true},right:{weight:25,reps:8,completed:true}};
  const previous=exercise([set(null,{sides})],{loggingMode:'per_side'});
  const plan=exercise([set(null)],{loggingMode:'per_side'});
  expect(planWeightHistory([workout('2026-10-13',previous)],plan)).toMatchObject({rows:[{entry:previous}],reusable:null});
  const ambiguous=workout('2026-10-13',{...previous,id:'first'});
  ambiguous.exercises.push({...previous,id:'second'});
  expect(planWeightHistory([ambiguous],plan).rows).toEqual([]);
});
