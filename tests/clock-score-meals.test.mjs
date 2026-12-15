import assert from 'node:assert/strict';
import test from 'node:test';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { clockScore } = await importCupcakeSource('clockPeriod.ts');
const { clockScoreMeals } = await importCupcakeSource('clockScoreMeals.ts');
const meal = (id, consumedAt) => ({
  id, description:id, source:'manual-entry', logState:'logged', countedInTotals:true, consumedAt,
  total:{calories:250},
});
const food = (meals, extra = {}) => ({meals, complete:true, undatedLoggedCount:0, pendingCount:0, ...extra});
const day = '2026-12-15';
const dinner = meal('dinner', '2026-12-14T19:00:00-06:00');
const breakfast = meal('breakfast', '2026-12-15T07:00:00-06:00');
const date = hour => Date.parse(day+'T'+hour+':00:00-06:00');
const score = (archive, now, target = undefined, days = [day], eligible = 0, matched = 0) => clockScore({
  history:{coverage:{goals:true}, days:days.map(date => ({date}))},
  spending:{coverage:{status:'complete'},reconciliation:{eligible,matched,open:eligible-matched}},
}, clockScoreMeals(archive,days[0],days[days.length-1],now), target);

test('Yesterday’s dinner starts a provisional score. A future breakfast cannot complete it',()=>{
  const history = food([dinner,breakfast]);
  const live = score(history,date('03'));
  assert.equal(live.points,50);
  assert.equal(live.provisional,true);
  assert.equal(live.fasting.only,true);
  assert.equal(live.fasting.live,true);
  assert.equal(live.fasting.intervals[0].minutes,480);
  assert.equal(live.parts.length,0);
  const after = score(history,date('13'));
  assert.equal(after.fasting.live,false);
  assert.equal(after.fasting.only,false);
  assert.equal(after.fasting.intervals[0].minutes,720);
  assert.equal(after.provisional,false);
  assert.equal(after.foodLogOnly,'1/1 day');
  assert.equal(after.fasting.points,0);
  assert.equal(after.parts[0].earned,1);
  assert.equal(after.points,100);
});

test('Food logging counts a day once, regardless of snack quantity or sugar',()=>{
  const snack={...meal('snack',day+'T09:00:00-06:00'),total:{calories:130,sugar_g:18}};
  for (const foods of [[snack],[breakfast,snack],[breakfast,snack,{...snack,id:'another'}]]) {
    const result=score(food(foods),date('13'));
    assert.equal(result.points,100);
    assert.equal(result.foodLogOnly,'1/1 day');
    assert.equal(score(food(foods),date('13'),undefined,[day],1,1).foodLogOnly,null);
  }
  const dates=['2026-12-14',day,'2026-12-16'];
  const later=Date.parse('2026-12-17T10:00:00-06:00');
  const oneDay=score(food([breakfast,snack]),later,undefined,dates);
  assert.equal(oneDay.foodLogOnly,'1/3 days');
  assert.equal(oneDay.points,33);
  const bonus=score(food([dinner,breakfast,snack]),later,undefined,dates);
  assert.ok(bonus.fasting.points>0);
  assert.equal(bonus.foodLogOnly,null);
});

test('A saved shorter reference applies. Timing alone never scores a perfect day or rewards longer gaps',()=>{
  const only = food([dinner]);
  assert.equal(score(only,date('03'),600).points,80);
  for (const hour of ['11','15','18']) {
    const s = score(only,date(hour),22*60);
    assert.equal(s.points,99);
    assert.equal(s.fasting.progress,1);
    assert.equal(s.timingLimit,16*60);
  }
  assert.equal(score(only,date('19')).points,null);
  assert.equal(score(only,date('20')).points,null);
  assert.equal(score(food([]),date('03')).points,null);
});

test('Historical timing adds only a capped bonus, leaves open purchases costly and projects the confirmed value',()=>{
  const history=food([dinner,breakfast,meal('late','2026-12-15T18:00:00-06:00')]);
  const later=Date.parse('2026-12-22T10:00:00-06:00');
  const base = score(food([breakfast]),later,720,[day],2,1);
  const earned = score(history,later,720,[day],2,1);
  assert.equal(base.points,67);
  assert.equal(earned.points,70);
  assert.equal(earned.fasting.intervals.length,1);
  assert.equal(earned.fasting.intervals[0].date,day);
  assert.equal(earned.available,100);
  assert.equal(score(history,later,720,[day],2,2).points,earned.available);
  assert.equal(score(history,later,720,[day],500,499).points,99);
  const range = score(history,later,720,['2026-12-14',day,'2026-12-16'],2,1);
  assert.equal(range.fasting.progress,1/3);
  assert.equal(range.fasting.intervals.length,1);
  assert.equal(score(history,later,720,['2026-12-16']).points,null);
  assert.equal(score(food([dinner,meal('late','2026-12-15T19:05:00-06:00')]),later).fasting,null);
});

test('Missing times, unassigned reviews and courses spanning midnight cannot invent a gap',()=>{
  const unknown = {id:'legacy',description:'Soup',sheetLoggedAt:'ledger',date:'2026-12-14'};
  for(const extra of [
    {pendingCount:1},{pendingCount:1,pendingByDay:{[day]:1}},
    {pendingCount:1,pendingByDay:{'2026-12-14':1}},{complete:false},{undatedLoggedCount:1},{unknownTimeCount:1},
  ]) {
    assert.equal(score(food([dinner],extra),date('03')).points,null);
    assert.equal(score(food([dinner,breakfast],extra),date('13')).fasting,null);
  }
  assert.equal(score(food([dinner,unknown],{unknownTimeCount:1}),date('03')).points,null);
  assert.equal(score(food([dinner,{...breakfast,mealGroupId:dinner.id}]),date('13')).fasting,null);
  assert.equal(score(food([dinner],{pendingCount:1,pendingByDay:{'2026-12-12':1}}),date('03')).points,50);
});

test('Chicago DST changes produce the same actual elapsed time in live and archived scores',()=>{
  for (const [date,start,end,hours] of [
    ['2026-03-08','2026-03-07T20:00:00-06:00','2026-03-08T08:00:00-05:00',11],
    ['2026-11-01','2026-10-31T20:00:00-05:00','2026-11-01T08:00:00-06:00',13],
  ]) {
    const prior = meal('dinner',start);
    const live = score(food([prior]),Date.parse(end),960,[date]);
    const archived = score(food([prior,meal('first',end)]),Date.parse(end)+172800000,960,[date]);
    assert.equal(live.fasting.progress, hours/16);
    assert.equal(archived.fasting.progress, live.fasting.progress);
    assert.equal(live.fasting.live,true);
    assert.equal(archived.fasting.live,false);
  }
});
