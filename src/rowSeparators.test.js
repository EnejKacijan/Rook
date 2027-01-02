import {beforeAll,afterAll,afterEach,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';

// Exercise the real CSS cascade. These are flat rows, not outlined controls.
let style;
beforeAll(()=>{
  style=document.createElement('style');
  // jsdom cannot resolve var() inside border shorthands.
  style.textContent=['styles','reviewPresentation','savedWorkouts','coachPlan','coachReviews','coach','uiReadability']
    .map(name=>readFileSync('src/'+name+'.css','utf8')).join('\n').replaceAll('var(--rook-border)','#333');
  document.head.append(style);
});
afterEach(()=>document.body.replaceChildren());
afterAll(()=>style.remove());
const rule=(el,side)=>{
  const css=getComputedStyle(el);
  return css['border'+side+'Style']==='none'?0:parseFloat(css['border'+side+'Width'])||0;
};
function check(container,count){
  const rows=[...document.querySelector(container).children];
  expect(rows).toHaveLength(count);
  for(let i=1;i<count;i++)expect(rule(rows[i-1],'Bottom')+rule(rows[i],'Top')).toBe(1);
  expect(rule(rows.at(-1),'Bottom')).toBe(0);
}
it.each([1,2,4,7,12])('keeps a single divider between %i selectable Coach workouts',count=>{
  document.body.innerHTML='<section class="coach-screen"><div class="coach-reuse-choices">'+
    '<button class="list-row">Workout</button>'.repeat(count)+'</div><form class="coach-input"></form></section>';
  check('.coach-reuse-choices',count);
  expect(rule(document.querySelector('.coach-input'),'Top')).toBe(1);
});
it.each([1,2,5,8,16])('ends %i exercises without another rule above a sticky action',count=>{
  document.body.innerHTML='<main class="detail-screen saved-workouts coach-reuse-sheet"><div class="saved-workout-preview"><ol class="saved-template-exercises">'+
    '<li>Exercise<details open><summary>Sets</summary><ul class="coach-reuse-set-targets"><li>Set 1</li></ul></details></li>'.repeat(count)+
    '</ol></div><footer class="sheet-action-footer">Start workout</footer></main>';
  check('.saved-template-exercises',count);
  expect(rule(document.querySelector('.coach-reuse-set-targets li'),'Bottom')).toBe(0);
});
it.each(['list-row','info-row','increment-row','toggle-row'])('keeps dividers between adjacent %s rows only',name=>{
  document.body.innerHTML='<section>' + ('<div class="'+name+'">Row</div>').repeat(3)+'</section>';
  check('section',3);
});
it.each(['list-row','info-row','increment-row','toggle-row'])('does not double the sticky footer above %s actions',name=>{
  document.body.innerHTML='<section><div class="'+name+'">Row</div><footer class="sheet-action-footer">Save</footer></section>';
  expect(rule(document.querySelector('section > div'),'Bottom')).toBe(0);
});
it('keeps the comparison card outline and drops the adjacent first-day rule',()=>{
  document.body.innerHTML='<section class="action-card coach-plan-card"><div class="coach-comparison">Comparison</div>'+
    '<div class="coach-plan-week"><details class="review-details"><summary>Day</summary></details></div></section>';
  expect(rule(document.querySelector('.coach-comparison'),'Bottom')).toBe(1);
  expect(rule(document.querySelector('.review-details'),'Top')).toBe(0);
});
it.each([1,2,3,4,5,6,7])('uses one separator between %i collapsible day summaries',count=>{
  document.body.innerHTML='<section class="action-card coach-plan-card"><div class="coach-plan-week">'+
    '<details class="review-details"><summary>Day</summary></details>'.repeat(count)+'</div><p>Changes</p></section>';
  check('.coach-plan-week',count);
  expect(rule(document.querySelector('.coach-plan-week'),'Bottom')).toBe(0);
});
