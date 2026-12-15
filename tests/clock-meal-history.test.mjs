import assert from 'node:assert/strict';
import test from 'node:test';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { clockMealDays, replayMealEnergy } = await importCupcakeSource('clockMealHistory.ts');
const { countMealGroups } = await importCupcakeSource('nutritionModel.ts');
const log = (id, consumedAt, calories, grams = 10) => ({
  id, description:id, source:'manual-entry', logState:'logged', countedInTotals:true, consumedAt,
  total:{calories, protein_g:grams},
});
const food = (meals, extra = {}) => ({meals, complete:true, undatedLoggedCount:0, pendingCount:0, ...extra});
const previous = log('dinner', '2026-12-02T03:05:00Z', 480);
const early = log('breakfast', '2026-12-02T14:35:00Z', 220, 23);
const day = '2026-12-02';

test('Chicago dates, inclusive ends, confirmed entries, course count and exact subtotal', () => {
  const entree = log('main', '2026-12-02T22:36:00Z', 345.5);
  const dessert = {...log('dessert', '2026-12-02T23:00:00Z', 72.25), sameMealAs:entree.id, mealGroupId:entree.id};
  const archive = food([previous, early, early, entree, dessert, {...early, id:'review', countedInTotals:false},
    log('last','2026-12-04T05:59:59Z',0,0), log('next','2026-12-04T06:00:00Z',100)]);
  const [first, last] = clockMealDays(archive, day, '2026-12-03');
  assert.deepEqual(first, {date:day, meals:[early,entree,dessert], count:2, calories:637.75, protein:43,
    complete:true, fastingMinutes:690});
  assert.deepEqual(last.meals.map(m => m.id), ['last']);
  assert.equal(last.calories,0);
  assert.equal(last.protein,0);
});

test('missing dates, partial nutrition and unestimated entries never become zero-intake days', () => {
  const sheet = {id:'legacy', description:'Soup', sheetLoggedAt:'canonical_food_sheet', date:day, total:{calories:450}};
  const archive = food([previous,sheet,{...early,total:{calories:null}},
    {...log('late','2026-12-03T18:30:00Z',170),totalIsPartial:true}]);
  const [first, partial, absent] = clockMealDays(archive, day, '2026-12-04');
  assert.equal(first.calories,450);
  assert.equal(first.meals.length,2);
  assert.equal(first.fastingMinutes,null);
  assert.equal(partial.calories,170);
  assert.equal(absent.calories,null);
  for (const d of [first,partial,absent]) {
    assert.equal(d.complete,false); assert.equal(d.protein,null); assert.equal(d.fastingMinutes,null);
  }
  assert.equal(replayMealEnergy(archive, first, Date.parse(early.consumedAt)), null);
});

test('an overnight gap uses absolute elapsed time across 23 h and 25 h Chicago days', () => {
  for (const [date,prev,first,hours] of [
    ['2026-03-08','2026-03-07T20:30:00-06:00','2026-03-08T08:30:00-05:00',11],
    ['2026-11-01','2026-10-31T20:30:00-05:00','2026-11-01T08:30:00-06:00',13],
  ]) {
    const archive = food([log('late',prev,180),log('early',first,210)]);
    assert.equal(clockMealDays(archive,date,date)[0].fastingMinutes, hours * 60);
  }
});

test('shared dates do not double-count a midnight course or invent an overnight fast', () => {
  const entree = log('evening', '2026-12-01T23:55:00-06:00', 100);
  const next = {...log('dessert','2026-12-02T00:20:00-06:00',212),sameMealAs:entree.id,mealGroupId:entree.id};
  const days = clockMealDays(food([entree,next]),'2026-12-01',day);
  assert.equal(countMealGroups(days.flatMap(d=>d.meals)),1);
  assert.equal(days[1].fastingMinutes,null);
  assert.deepEqual(days.map(d=>d.calories),[100,212]);
});

test('pending dates affect only their own coverage and adjacent overnight interval', () => {
  const loaded = [previous,early];
  const one = extra => clockMealDays(food(loaded,extra),day,day)[0];
  for (const extra of [{pendingCount:1},{undatedLoggedCount:1},{complete:false},
    {pendingCount:1,pendingByDay:{[day]:1}},{pendingCount:1,pendingByDay:{'2026-11-01':2}}]) {
    assert.equal(one(extra).complete,false);
    assert.equal(one(extra).fastingMinutes,null);
  }
  const prior = one({pendingCount:1,pendingByDay:{'2026-12-01':1}});
  assert.equal(prior.complete,true);
  assert.equal(prior.fastingMinutes,null);
  const unrelated = one({pendingCount:1,pendingByDay:{'2026-12-03':1}});
  assert.equal(unrelated.complete,true);
  assert.equal(unrelated.fastingMinutes,690);
});

test('historical replay uses only that day’s saved baseline, apart from the logged calorie total', () => {
  const history = food([log('a','2026-12-02T12:00:00-06:00',450),log('b','2026-12-02T13:00:00-06:00',150)]);
  const [record] = clockMealDays(history, day, day);
  const at = Date.parse('2026-12-02T14:00:00-06:00');
  const newer = {expenditureEstimate:5000,calorieTarget:null,effectiveFrom:'2026-12-03'};
  const versions = [{...newer,effectiveFrom:day,expenditureEstimate:2400},newer];
  assert.deepEqual(replayMealEnergy(history,record,at,newer),{calories:600,remaining:null});
  assert.deepEqual(replayMealEnergy(history,record,at,{...newer,versions}),{calories:600,remaining:400});
  assert.deepEqual(replayMealEnergy(history,record,at-5400000),{calories:450,remaining:null});
  assert.equal(replayMealEnergy(history,record,at+86400000),null);
});

test('earlier untimed and pending items block only the clocks they could affect', () => {
  const settings = {effectiveFrom:'2026-01-01',calorieTarget:2100,expenditureEstimate:2400};
  const at = Date.parse('2026-12-02T09:35:00-06:00');
  for (const [date,remaining] of [['2026-11-01',120],['2026-12-01',null]]) {
    const sheet = {id:'legacy', description:'Soup', sheetLoggedAt:'canonical_food_sheet', date, total:{calories:450}};
    for (const history of [food([early,sheet],{unknownTimeCount:1}),food([early],{pendingCount:1,pendingByDay:{[date]:1}})]) {
      const [record] = clockMealDays(history,day,day);
      assert.deepEqual(replayMealEnergy(history,record,at,settings),{calories:220,remaining});
    }
  }
});

test('a leap-year custom range contains each date, unsupported ranges return no data', () => {
  const days = clockMealDays(food([]), '2024-01-01', '2024-12-31');
  assert.equal(days.length,366);
  assert.equal(days[59].date,'2024-02-29');
  for (const [first,last] of [['2024-01-01','2025-01-01'],['2026-02-29','2026-03-01'],['2026-11-02','2026-11-01']]) {
    assert.deepEqual(clockMealDays(food([]),first,last),[]);
  }
});

test('timed partial estimates replay known intake without inventing remaining energy',()=>{
  const history=food([{...log('a','2026-12-02T19:50:00-06:00',730),totalIsPartial:true},
    log('b','2026-12-02T23:07:00-06:00',35)]);
  const [record]=clockMealDays(history,day,day);
  const settings={effectiveFrom:'2026-01-01',expenditureEstimate:2400,calorieTarget:1800};
  const at=Date.parse('2026-12-02T23:59:00-06:00');
  assert.equal(record.complete,false);
  assert.deepEqual(replayMealEnergy(history,record,at,settings),{calories:765,remaining:null});
  assert.deepEqual(replayMealEnergy(history,record,at-3600000,settings),{calories:730,remaining:null});
  history.meals[1].total.calories=null;
  assert.equal(replayMealEnergy(history,record,at,settings),null);
});
