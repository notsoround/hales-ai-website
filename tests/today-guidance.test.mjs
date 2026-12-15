import {test} from 'node:test';
import assert from 'node:assert/strict';
import './cupcake-source-fixture.mjs';
const {todayGuidance}=await import('../src/components/cupcake/noir/todayGuidance.ts');
const now=Date.parse('2026-12-05T09:00:00-06:00');
const shake={id:'fictional-shake',description:'Protein shake',source:'account-photo-estimate',logDestination:'account-local',
  consumedAt:'2026-12-05T08:15:00-06:00',accountLoggedAt:'2026-12-05T14:16:00Z',countedInTotals:true,logState:'logged',total:{calories:210,protein_g:32}};
const history=(meals,over={})=>({meals,complete:true,pendingCount:0,undatedLoggedCount:0,...over});
const build=(h,over={})=>todayGuidance({name:'Fictional owner',now,history:h,...over});

test('empty breakfast invitation becomes acknowledgement of the saved shake and opens that exact meal',()=>{
  assert.equal(build(history([])).action,'camera');
  const saved=build(history([shake]));
  assert.match(saved.title,/Breakfast logged/);assert.match(saved.detail,/Protein shake/);assert.match(saved.detail,/32 g protein/);
  assert.equal(saved.mealId,shake.id);assert.equal(saved.action,'meal');assert.equal(saved.actionLabel,'Review breakfast');
  assert.doesNotMatch(saved.title+saved.detail,/target|commitment|Show me breakfast|counting, but/);
});
test('refresh failures, incomplete reads and pending photos never claim an empty day',()=>{
  assert.equal(build(null,{error:'offline'}).action,'retry');assert.equal(build(null).state,'loading');
  assert.equal(build(history([],{complete:false})).state,'partial');
  assert.equal(build(history([]),{processing:true}).state,'pending');
  const uncounted = build(history([], {pendingCount: 1, pendingByDay: {'2026-12-05': 1}}));
  assert.equal(uncounted.state, 'pending');
  assert.equal(uncounted.action, 'food');
  for (const notice of [build(history([shake]), {processing:true}),
    build(history([shake], {pendingCount:1, pendingByDay:{'2026-12-05':1}}))]) {
    assert.equal(notice.state, 'pending');
    assert.equal(notice.action, 'food');
    assert.equal(notice.mealId, undefined, 'an earlier meal cannot be the review target while waiting');
  }
  assert.match(uncounted.detail, /1 saved photo hasn’t been counted/);
  assert.equal(build(history([], {pendingCount: 1, pendingByDay: {'2026-12-04': 1}})).action, 'camera');
  const cached=build(history([shake]),{error:'offline'});assert.equal(cached.action,'meal');assert.match(cached.detail,/saved data/);
});
test('yesterday, future and unconfirmed records cannot trigger the saved breakfast acknowledgement',()=>{
  for(const changed of [{consumedAt:'2026-12-04T08:00:00-06:00'},{consumedAt:'2026-12-05T09:10:00-06:00'},{countedInTotals:false}])
    assert.equal(build(history([{...shake,...changed}])).state,'empty');
});
test('new meal updates the actionable headline; manual pending nutrition remains honestly pending',()=>{
  const lunch={...shake,id:'fictional-lunch',description:'Lunch bowl',consumedAt:'2026-12-05T12:05:00-06:00'};
  assert.equal(build(history([shake,lunch]),{now:Date.parse('2026-12-05T12:30:00-06:00')}).actionLabel,'Review lunch');
  const pending=build(history([{...shake,nutritionEstimateStatus:'pending',total:{calories:null}}]));
  assert.match(pending.title,/Estimating nutrition/);assert.doesNotMatch(pending.detail,/0 g protein/);
});
test('recorded zero and unknown protein remain distinct; Chicago date is independent of runtime timezone',()=>{
  assert.match(build(history([{...shake,total:{protein_g:0}}])).detail,/0 g protein/);
  assert.doesNotMatch(build(history([{...shake,total:{protein_g:null}}])).detail,/g protein/);
  const late={...shake,consumedAt:'2026-12-05T23:30:00-06:00'};
  assert.equal(build(history([late]),{now:Date.parse('2026-12-06T05:45:00Z')}).mealId,late.id);
});
