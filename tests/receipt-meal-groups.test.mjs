import assert from 'node:assert/strict';
import test from 'node:test';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { receiptMealGroups, receiptMealFor } = await importCupcakeSource('receiptMealGroups.ts');
const entry = (id, hour, calories, previous) => ({
  id, description: 'Cafe dinner', consumedAt: new Date(Date.UTC(2026,11,26, hour)).toISOString(),
  sheetLoggedAt:'confirmed', total:{ calories },
  ...(previous && { sameMealAs: previous, mealGroupId: 'first' }),
});
const first = entry('first', 5, 200);
const second = entry('second', 6, 250, 'first');
const third = entry('third', 7, 170, 'second');

test('A three-course meal across midnight appears once and any saved course resolves to its root', () => {
  const nearby = entry('unrelated', 6, 250);
  const groups = receiptMealGroups([third, second, nearby, first, second, {...second,id:'draft',countedInTotals:false}], false);
  assert.deepEqual(groups.map(group => group.id), ['first','unrelated']);
  for (const id of ['first','second','third']) assert.equal(receiptMealFor(groups,id),groups[0]);
  assert.deepEqual(groups[0].courses.rows.map(row=>row.id),['first','second','third']);
  assert.equal(groups[0].courses.amount,'≈620 kcal');
  assert.equal(groups[0].label,'3 courses · Cafe dinner');
  assert.equal(groups[0].missing,false);
  assert.equal(receiptMealFor(groups, 'draft'), undefined);
  assert.equal(receiptMealFor(groups, 'unrelated').count,1);
});

test('Missing courses, pending estimates, older servers and incomplete lists retain their meaning', () => {
  assert.equal(receiptMealGroups([second],false)[0].missing,true);
  assert.equal(receiptMealGroups([first,third],false)[0].missing,true);
  assert.equal(receiptMealGroups([first,second],true)[0].courses.partial,true);
  const queued = receiptMealGroups([{...second,nutritionEstimateStatus:'pending'},first],false)[0];
  assert.equal(queued.count,2);
  assert.equal(queued.courses.amount,'≈200 kcal · partial');
  const older = receiptMealGroups([{id:'single',description:'Soup'}],false);
  assert.equal(receiptMealFor(older,'single').label,'Soup');
  assert.equal(receiptMealFor(older,'elsewhere'),undefined);
});
