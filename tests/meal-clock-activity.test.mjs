import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';
const { clockBody, clockWalking } = await importCupcakeSource('mealClockActivityData.ts');
const now = Date.parse('2026-11-28T14:00:00-06:00');

test('recent scale BMR wins; stale, future and flagged measurements are excluded', () => {
  const own = { source:'ihome_scale', date:'2026-11-27', weight_lb:154, extra:{bmr_kcal:1550} };
  const weight = { measuredAt:'2026-11-28T09:00:00-06:00', weightLb:160 };
  const sources = [own, {...own,date:'2026-11-29'}, {...own,date:'2026-11-28',flags:{bmr_kcal:'unreliable'}}];
  const result = clockBody(now, sources, [weight]);
  assert.equal(result.restingSource, 'scale');
  assert.equal(result.restingKcalPerDay, 1550);
  assert.equal(result.weightKg, weight.weightLb * 0.45359237);
  assert.equal(clockBody(now,[],[weight]).restingKcalPerDay, result.weightKg * 24);
  assert.deepEqual(clockBody(now,[{...own,date:'2026-09-10'}],[{...weight,measuredAt:'2026-11-29T09:00:00Z'}]),
    {restingSource:null,restingKcalPerDay:null,weightKg:null});
});

test('only observed timely increments estimate walking, retaining confirmed zero coverage', () => {
  const start = '2026-11-28T13:30:00-06:00', end = '2026-11-28T13:45:00-06:00';
  const sample = {start,end,steps:1200};
  const intervals = clockWalking([sample,{...sample,steps:0},
    {...sample,start:'2026-11-28T11:00:00-06:00'}, {...sample,end:'2026-11-29T00:00:00Z'},
    {...sample,steps:-1},{}], 80, now);
  assert.deepEqual(intervals.map(row => row.kcal), [40,0]);
  assert.deepEqual(clockWalking([sample],null,now),[]);
  assert.deepEqual(clockWalking(null,80,now),[]);
});
