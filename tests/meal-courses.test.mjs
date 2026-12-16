import assert from 'node:assert/strict';
import test from 'node:test';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { mealCourses } = await importCupcakeSource('mealCourses.ts');
const food = (id, minute, calories, prior) => ({
  id, description: id, consumedAt: new Date(Date.UTC(2026,11,15,23,minute)).toISOString(),
  sheetLoggedAt:'confirmed', countedInTotals:true, total:{calories},
  ...(prior ? {mealGroupId:'starter',sameMealAs:prior}:{}),
});
const starter = food('starter',0,190);
const main = food('main',10,330,'starter');
const dessert = food('dessert',20,90,'main');

test('Only explicitly linked, counted courses contribute once, regardless of the selected photo', () => {
  const unrelated = food('other',10,600);
  const history = [main, starter, dessert, unrelated, {...food('snack',12,60), mealKind:'snack'},
    {...food('draft',14,500,'starter'),countedInTotals:false}, main];
  assert.equal(mealCourses(unrelated,history),null);
  for (const row of [main,starter,dessert]) {
    const group = mealCourses(row,history);
    assert.deepEqual(group.rows.map(r=>r.id),['starter','main','dessert']);
    assert.equal(group.amount,'≈610 kcal');
    assert.equal(group.count,'3 courses');
  }
  assert.equal(mealCourses({...main,countedInTotals:false},history),null);
});

test('Current portion replaces a stale copy of that course, leaves the others untouched, and rounds the sum once', () => {
  const revised = {...main, total:{calories:165}};
  assert.equal(mealCourses(revised,[main,starter]).calories,355);
  assert.equal(main.total.calories,330);
  assert.equal(mealCourses({...main,total:{calories:10.4}},[{...starter,total:{calories:100.4}}]).calories,111);
});

test('Unknown, stale, missing and pending rows stay distinguishable from a confirmed zero', () => {
  for (const calories of [null, undefined, NaN, -1, Infinity]) {
    assert.equal(mealCourses({...main,total:{calories}},[starter]).amount,'≈190 kcal · partial');
  }
  assert.equal(mealCourses({...main,total:{calories:0}},[starter]).amount,'≈190 kcal');
  assert.equal(mealCourses({...main,total:{}},[{...starter,total:{}}]).amount,'Calories unknown');
  assert.equal(mealCourses({...main,nutritionEstimateStatus:'pending'},[starter]).amount,'≈190 kcal · partial');
  assert.equal(mealCourses({...main,totalIsPartial:true},[starter]).partial,true);
  assert.equal(mealCourses(main,[starter],true).partial,true);
  assert.equal(mealCourses(main,[dessert]).partial,true);
  assert.equal(mealCourses(starter,[dessert]).partial,true);
  assert.equal(mealCourses(dessert,[dessert]),null);
});
