import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { foodDayEnergy } = await importCupcakeSource('foodDayEnergyModel.ts');
const { nutritionDays, nutritionDay } = await importCupcakeSource('nutritionModel.ts');
const now = new Date('2026-11-29T12:00:00-06:00');
const settings = { effectiveFrom: '2026-01-01', calorieTarget: 2000, expenditureEstimate: 2400 };
const loaded = { complete: true, pendingCount: 0, undatedLoggedCount: 0 };
const morning = '2026-11-29T08:00:00-06:00';
const meal = (calories, extra = {}) => ({
  id: 'demo-breakfast', description: 'Fictional breakfast', sheetLoggedAt: morning,
  consumedAt: morning, total: { calories }, ...extra,
});
function reading(meals, { clock = now, day = nutritionDay(clock), basis = settings, coverage = loaded } = {}) {
  const [summary] = nutritionDays(meals, [day], basis, clock);
  return foodDayEnergy(summary, coverage, clock);
}

test('current balance, intake target and full-day planned deficit are independent numbers', () => {
  const result = reading([meal(941)]);
  assert.equal(result.balance, -259);
  assert.equal(result.targetLeft, 1059);
  assert.equal(result.plannedDeficit, 400);
  assert.equal(result.direction, 'deficit');
  assert.equal(result.targetFraction, 941 / 2000);
  const aboveBurn = reading([meal(1500)]);
  assert.equal(aboveBurn.balance, 300);
  assert.equal(aboveBurn.direction, 'surplus');
  assert.equal(aboveBurn.targetLeft, 500);
  assert.equal(reading([meal(2300)]).targetFraction, 1);
  assert.equal(reading([meal(1200)]).direction, 'neutral');
});
test('zero logged calories differs from absent logs and incomplete totals', () => {
  const zero = reading([meal(0)]);
  assert.equal(zero.recorded, 0);
  assert.equal(zero.balance, -1200);
  for (const entries of [[], [meal(null)], [meal(941, { totalIsPartial: true })]]) {
    const result = reading(entries);
    assert.equal(result.balance, null);
    assert.equal(result.targetFraction, null);
    assert.ok(result.issue);
  }
  assert.equal(reading([]).recorded, null);
});
test('unresolved food history withholds comparisons and still displays known intake', () => {
  for (const patch of [{ complete: false }, { pendingCount: 1 }, { undatedLoggedCount: 1 }]) {
    const result = reading([meal(400)], { coverage: { ...loaded, ...patch } });
    assert.equal(result.recorded, 400);
    assert.equal(result.balance, null);
    assert.equal(result.targetLeft, null);
    assert.ok(result.issue);
  }
});
test('verified pending photo dates affect only their own Chicago day', () => {
  const previousDay = { ...loaded, pendingCount: 2, pendingByDay: { '2026-11-28': 2 } };
  const good = reading([meal(400)], { coverage: previousDay });
  assert.equal(good.balance, -800);
  assert.equal(good.partialIntake, false);
  const review = reading([meal(400, { consumedAt: '2026-11-28T16:00:00Z' })], { coverage: previousDay, day: '2026-11-28' });
  assert.equal(review.balance, null);
  assert.equal(review.partialIntake, true);
  for (const invalid of [
    { pendingByDay: { '2026-11-28': 1 } }, { pendingByDay: { '2026-02-31': 2 } },
    { pendingByDay: { '2026-11-28': -1 } }, { pendingByDay: { '2026-11-28': 1, '2026-11-29': 1 } },
    { pendingByDay: null }, { pendingByDay: undefined }, { pendingCount: undefined }, { complete: false }, { undatedLoggedCount: 1 },
  ]) {
    assert.equal(reading([meal(400)], { coverage: { ...previousDay, ...invalid } }).balance, null);
  }
});
test('a missing applicable target or maintenance only removes the comparison needing it', () => {
  const noBurn = reading([meal(941)], { basis: { ...settings, expenditureEstimate: null } });
  assert.equal(noBurn.targetLeft, 1059);
  assert.equal(noBurn.balance, null);
  assert.equal(noBurn.plannedDeficit, null);
  const noTarget = reading([meal(941)], { basis: { ...settings, calorieTarget: null } });
  assert.equal(noTarget.balance, -259);
  assert.equal(noTarget.targetLeft, null);
  assert.equal(noTarget.targetFraction, null);
});
test('future and date-only food cannot imply a balance up to now', () => {
  for (const extra of [{ consumedAt: '2026-11-29T18:00:00-06:00' }, { date: '2026-11-29', consumedAt: null }, { date: '2026-11-29', consumedAt: '2026-11-29T02:00:00' }]) {
    assert.match(reading([meal(941, extra)]).issue, /eaten time/);
  }
  const past = reading([meal(941, { date: '2026-11-28', consumedAt: null })], { day: '2026-11-28' });
  assert.equal(past.balance, -1459);
  assert.equal(past.today, false);
  assert.equal(reading([], { day: '2026-11-30' }).balance, null);
});
test('uses the saved target for that day and the actual length of a Chicago DST day', () => {
  const spring = new Date('2026-03-08T12:00:00-05:00');
  const basis = { ...settings, versions: [
    { effectiveFrom: '2026-03-08', expenditureEstimate: 2300, calorieTarget: 1800 },
    { effectiveFrom: '2026-03-09', expenditureEstimate: 3500, calorieTarget: 2500 },
  ] };
  const result = reading([meal(500, { consumedAt: '2026-03-08T09:00:00-05:00' })], { basis, clock: spring });
  assert.equal(result.balance, -600);
  assert.equal(result.plannedDeficit, 500);
});
