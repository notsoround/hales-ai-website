import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';
const { buildMealEnergyClock, outsideMealClockView } = await importCupcakeSource('mealEnergyClock.ts');
const { estimateExerciseBurn } = await importCupcakeSource('exerciseEstimate.ts');
const HOUR = 3600000;
const noon = Date.parse('2026-11-28T12:00:00-06:00');
const settings = { calorieTarget: 1950, expenditureEstimate: null, effectiveFrom: null };
const meal = (id, at, calories) => ({ id, description: id, source: 'manual-entry', logState: 'logged', countedInTotals: true, consumedAt: new Date(at).toISOString(), total: { calories } });
const clock = (meals, now, extra = {}) => buildMealEnergyClock({ meals, settings, now, restingKcalPerDay: 2400, ...extra });
const near = (n, expected) => assert.ok(typeof n === 'number' && Math.abs(n - expected) < 1e-7, `${n} should equal ${expected}`);

test('counts a multi-course meal once and retains each course’s real time and energy', () => {
  const starter = meal('starter', noon - HOUR, 300);
  const course = meal('course', noon - HOUR / 2, 125);
  const grouped = { ...course, mealGroupId: starter.id, sameMealAs: starter.id };
  const result = clock([starter, grouped, grouped], noon);
  assert.equal(result.recentMealCount, 1);
  assert.deepEqual(result.rows.map(row => [row.meal.id, row.at, row.kcal]), [
    ['starter', noon - HOUR, 300], ['course', noon - HOUR / 2, 125],
  ]);
  near(result.remainingKcal, clock([starter, course], noon).remainingKcal);
});

test('the dial counts a meal once and links each ring to the correct course, with snacks separate', async () => {
  const { mealClockBand, clockMealGroups } = await importCupcakeSource('mealClockDial.ts');
  const starter = meal('starter', noon - HOUR, 300);
  const main = { ...meal('main', noon - HOUR / 2, 450), mealGroupId: starter.id, sameMealAs: starter.id };
  const dessert = { ...meal('dessert', noon - HOUR / 4, 220), mealGroupId: starter.id, sameMealAs: main.id };
  const snack = { ...meal('candy', noon, 50), mealKind: 'snack' };
  const grouped = mealClockBand(clock([starter, main, main, dessert], noon));
  assert.equal(grouped.label, '1 meal');
  assert.equal(grouped.count, 1);
  assert.equal(grouped.ringCount, 3);
  assert.deepEqual(grouped.segments.map(row => [row.id, row.mealGroupId]),
    [['starter', 'starter'], ['main', 'starter'], ['dessert', 'starter']]);
  assert.equal(new Set(grouped.segments.map(row => row.fraction)).size, 3, 'each course has its own clock');
  const withSnack = mealClockBand(clock([starter, main, dessert, snack], noon));
  assert.equal(withSnack.label, '1 meal · 1 snack');
  assert.equal(withSnack.count, 2);
  assert.equal(withSnack.ringCount, 4);
  near(withSnack.remaining, grouped.remaining + 50);
  assert.equal(withSnack.preview[0].name, 'Snack · candy');
  assert.equal(withSnack.preview[1].name, 'Another course · dessert');
  assert.deepEqual(clockMealGroups([snack, snack]), { count: 1, label: '1 snack' });
  const pending = { ...snack, total: { calories: null }, nutritionEstimateStatus: 'pending' };
  const partial = mealClockBand(clock([starter, main, pending], noon));
  assert.equal(partial.partial, true);
  assert.equal(partial.count, 1);
  assert.equal(partial.preview[0].estimating, true);
  assert.equal(partial.ringCount, 2);
  const cleared = mealClockBand(clock([{...starter, total:{calories:1}}, main], noon));
  assert.equal(cleared.ringCount, 1);
  assert.equal(cleared.segments[0].mealGroupId, starter.id);
});

test('course ring limits are independent of the meal count', async () => {
  const { mealClockBand } = await importCupcakeSource('mealClockDial.ts');
  const courses = Array.from({length:9}, (_, i) => ({
    ...meal('c' + i, noon - HOUR + i * 60000, 100),
    ...(i > 0 && { sameMealAs: 'c' + (i-1), mealGroupId: 'c0' }),
  }));
  const band = mealClockBand(clock(courses, noon));
  assert.equal(band.count, 1);
  assert.equal(band.ringCount, 9);
  assert.equal(band.segments.length, 8);
  assert.equal(band.preview.length, 9);
});

test('anchors sharing to eaten time, crosses midnight and never banks idle burn', () => {
  const late = Date.parse('2026-11-27T23:00:00-06:00');
  const meals = [meal('second', late + 2 * HOUR, 550), meal('first', late, 320), meal('older', late - 10 * HOUR, 100)];
  const result = clock(meals, late + 3 * HOUR);
  assert.deepEqual(result.rows.map(r => r.meal.id), ['first', 'second']);
  near(result.rows[0].remainingKcal, 70); near(result.rows[1].remainingKcal, 500); near(result.remainingKcal, 570);
  near(clock(meals, late + 4 * HOUR).rows[0].remainingKcal, 20);
  near(clock([meal('just eaten', noon, 80)], noon).remainingKcal, 80);
});

test('expiry is a display rule, never a retroactive debit to a newer meal', () => {
  const meals = [meal('large', noon, 2200), meal('late', noon + 15 * HOUR, 400)];
  const before = clock(meals, noon + 16 * HOUR - 60000), after = clock(meals, noon + 16 * HOUR);
  near(before.rows[1].remainingKcal, 350 + 50 / 60); near(after.rows[0].remainingKcal, 350);
  near(clock(meals, noon + 17 * HOUR).remainingKcal, 250);
  assert.deepEqual(clock(meals, noon + 31 * HOUR).rows, []);
});

test('marks retained history by elapsed time, independently of balance, and only for logged timestamps', () => {
  const cutoff = noon - 16 * HOUR;
  const old = meal('yesterday', cutoff - HOUR, 4000);
  const exact = meal('on the cutoff', cutoff, null);
  const used = meal('covered early', cutoff + 1, 1);
  const future = meal('tomorrow', noon + HOUR, 100);
  const untimed = { ...old, id: 'date only', sheetLoggedAt: '2026-11-27', consumedAt: '2026-11-27' };
  const naive = { ...untimed, id: 'ambiguous time', consumedAt: '2026-11-27T06:00:00' };
  const pending = { ...old, id: 'pending photo', countedInTotals: false };
  for (const entry of [old, exact]) assert.equal(outsideMealClockView(entry, noon), true);
  for (const entry of [used, future, untimed, naive, pending]) assert.equal(outsideMealClockView(entry, noon), false);
  const clockNow = clock([future, pending, old, exact, used, naive, untimed], noon);
  assert.equal(clockNow.lastOutsideView.id, exact.id);
  assert.equal(clockNow.recentMealCount, 1);
  assert.deepEqual(clockNow.rows, []);
  assert.equal(clock([used], noon).lastOutsideView, null);
});

test('shares only subsequent burn one way, two ways and three ways as additional meals arrive', () => {
  const meals = [meal('third', noon + 2 * HOUR, 210), meal('first', noon, 600), meal('second', noon + HOUR, 300)];
  const atHour = h => clock(meals, noon + h * HOUR, {restingKcalPerDay: 2880}).rows.map(r => r.remainingKcal);
  assert.deepEqual(atHour(1), [480, 300]);
  assert.deepEqual(atHour(2), [420, 240, 210]);
  assert.deepEqual(atHour(3), [380, 200, 170]);
});

test('five then six concurrent meals receive equal absolute shares regardless of meal size or input order', () => {
  const meals = [120, 140, 160, 180, 200].map((kcal, i) => meal(String(i), noon, kcal));
  meals.push(meal('5', noon + HOUR, 300));
  const estimate = rows => clock(rows, noon + 2 * HOUR, {restingKcalPerDay: 2880});
  const result = estimate(meals);
  assert.deepEqual(result.rows.map(r => r.remainingKcal), [76, 96, 116, 136, 156, 280]);
  near(result.remainingKcal, 1100 - 240);
  assert.deepEqual(estimate([...meals].reverse()), result);
});

test('small balances empty during an interval and their unused shares immediately go to larger meals', () => {
  const meals = [meal('small', noon, 10), meal('medium', noon, 15), meal('large', noon, 200)];
  const result = clock(meals, noon + HOUR);
  assert.deepEqual(result.rows.map(r => r.meal.id), ['large']);
  near(result.rows[0].remainingKcal, 125);
  const next = meal('new', noon + 3 * HOUR, 30);
  near(clock([...meals, next], noon + 3 * HOUR).remainingKcal, 30);
});

test('allocates paired step intervals and logged workouts only in elapsed overlap; ignores replay and future movement', () => {
  const m = meal('mid-walk', noon + HOUR / 2, 500);
  const walking = [ { startAt: noon, endAt: noon + HOUR, kcal: 120 },
    { startAt: noon, endAt: noon + HOUR, kcal: 120 },
    { startAt: noon + HOUR, endAt: noon + 3 * HOUR, kcal: 500 } ];
  const workout = { id: 'w1', at: noon + HOUR, minutes: 15, kcal: 80 };
  const result = clock([m], noon + HOUR, { walking, workouts: [workout, workout, { ...workout, id:'overlap', kcal:50 }, { ...workout, id:'future', at: noon + 2 * HOUR }] });
  near(result.remainingKcal, 500 - 50 - 30 - 80); near(result.walkingKcal, 90); near(result.workoutKcal, 80);
  near(clock([meal('later', noon + 2 * HOUR, 110)], noon + 2 * HOUR, { walking }).remainingKcal, 110);
});

test('a newly synced walking interval shares its burn only with meals active while it happened', () => {
  const meals = [meal('lunch', noon, 600), meal('snack', noon + HOUR / 2, 200)];
  const walking = [{ startAt: noon, endAt: noon + HOUR, kcal: 160 }];
  const before = clock(meals, noon + HOUR), synced = clock(meals, noon + HOUR, { walking });
  // Before the snack, lunch receives the whole walking rate. Then they share it equally.
  near(before.rows[0].remainingKcal - synced.rows[0].remainingKcal, 120);
  near(before.rows[1].remainingKcal - synced.rows[1].remainingKcal, 40);
  near(before.remainingKcal - synced.remainingKcal, 160);
});

test('a photo lacking fiber still has known calories; an unknown-calorie receipt never drains or blocks later meals', () => {
  const photo = { ...meal('plate', noon, 750), total: { calories: 750, fiber_g: null }, totalIsPartial: true };
  const receipt = meal('receipt', noon + HOUR / 2, null), later = meal('later', noon + HOUR, 200);
  const result = clock([photo, receipt, later], noon + 8 * HOUR);
  assert.equal(result.partial, true); near(result.remainingKcal, 150);
  assert.deepEqual(result.rows.map(row => row.meal.id), ['plate', 'receipt']);
  near(result.rows[0].remainingKcal, 150); assert.equal(result.rows[1].remainingKcal, null);
  const during = clock([photo, receipt, later], noon + 2 * HOUR);
  assert.deepEqual(during.rows.map(row => row.remainingKcal), [600, null, 150]);
  const plateOnly = clock([photo], noon + HOUR);
  near(plateOnly.rows[0].remainingKcal, 650); assert.equal(plateOnly.partial, false);
  const unknownOnly = clock([receipt], noon + HOUR);
  assert.equal(unknownOnly.remainingKcal, null); assert.equal(unknownOnly.rows[0].kcal, null);
  const covered = clock([photo, receipt], noon + 8 * HOUR);
  near(covered.remainingKcal, 0); assert.equal(covered.partial, true);
});

test('the saved local MET workout contributes only its amount above resting', () => {
  const workout = estimateExerciseBurn('walking 60 minutes', { weightKg: 80 });
  assert.equal(workout.source, 'local-met'); near(workout.kcal, 200);
  const result = clock([meal('lunch', noon, 500)], noon + HOUR, {
    restingKcalPerDay: 80 * 24,
    workouts: [{ id: 'walk', at: noon + HOUR, minutes: workout.minutes, kcal: workout.kcal }],
  });
  near(result.remainingKcal, 500 - 280);
});

test('total daily expenditure is all-in, dated and DST-aware, and a calorie target cannot drive burn', () => {
  const dst = Date.parse('2026-11-01T00:00:00-05:00'), mealA = meal('fall', dst, 600);
  const restingKcalPerDay = null;
  const allIn = { ...settings, expenditureEstimate: 2500, effectiveFrom: '2026-11-01' };
  const extra = { restingKcalPerDay, settings: allIn, walking: [{startAt:dst, endAt:dst+HOUR, kcal:120}], workouts:[{id:'gym',at:dst+HOUR,minutes:40,kcal:150}] };
  const result = clock([mealA], dst + HOUR, extra);
  assert.equal(result.baseline, 'daily-total'); near(result.remainingKcal, 500); near(result.walkingKcal, 0); near(result.workoutKcal, 0);
  const empty = clock([mealA], dst + HOUR, {restingKcalPerDay});
  assert.equal(empty.baseline, 'unavailable'); assert.equal(empty.remainingKcal, null);
  const prior = clock([meal('prior day', dst - HOUR, 500)], dst + HOUR, { restingKcalPerDay, settings: allIn });
  assert.equal(prior.baseline,'daily-total'); assert.equal(prior.rows[0].remainingKcal,null);
  assert.equal(prior.remainingKcal, null); assert.equal(prior.partial, true);
});

test('honors logged meal identity, explicit eaten time and actual calories, filtering drafts, date-only and future', () => {
  const a = meal('real', noon, 150);
  const r = clock([a, a, {...a, id:'draft', countedInTotals:false}, {...a, id:'no time', consumedAt:'2026-11-28', sheetLoggedAt:'2026-11-28'}, meal('future', noon + 2*HOUR, 300)], noon + HOUR);
  assert.equal(r.recentMealCount,1); near(r.remainingKcal,50);
  const none = clock([a], noon + 2*HOUR);
  assert.equal(none.rows.length,0); assert.equal(none.recentMealCount,1); near(none.remainingKcal,0);
  assert.equal(clock([a], noon + 16*HOUR).recentMealCount,0);
});

test('finish times share baseline until a meal clears and move sooner on recorded activity', () => {
  const input = [meal('plate', noon, 320), meal('snack', noon, 80), meal('unknown', noon, null)];
  const before = clock(input, noon);
  assert.equal(before.partial, true);
  assert.deepEqual(before.rows.find(r => r.meal.id === 'snack').finish, { inMs: 1.6 * HOUR, clipped: false });
  assert.deepEqual(before.finish, { inMs: 4 * HOUR, clipped: false });
  const after = clock(input, noon + HOUR, { walking:[{startAt:noon,endAt:noon+HOUR,kcal:60}] });
  assert.deepEqual(after.finish, { inMs: 2.4 * HOUR, clipped: false });
  assert.equal(after.rows.find(r => r.meal.id === 'unknown').finish, null);
  assert.equal(clock([meal('unknown',noon,null)],noon).finish,null);
  assert.equal(clock(input,noon,{restingKcalPerDay:null}).finish,null);
  assert.equal(clock(input,noon+16*HOUR).finish,null);
});

test('expiry with unspent calories is distinguished from burning to zero and frees other meals', () => {
  const result = clock([meal('older', noon-15*HOUR, 5000), meal('later',noon,300)], noon);
  assert.deepEqual(result.rows[0].finish, { inMs:HOUR, clipped:true });
  assert.deepEqual(result.rows[1].finish, { inMs:3.5*HOUR, clipped:false });
  assert.deepEqual(result.finish, { inMs:3.5*HOUR, clipped:true });
});

test('the same course, time, remaining energy and proportions drive each clock and meal bar', async () => {
  const { mealClockBand, mealClockEntry, mealClockFraction } = await importCupcakeSource('mealClockDial.ts');
  const main = meal('main', noon - HOUR, 400);
  const side = { ...meal('side', noon - HOUR / 2, 125), sameMealAs: main.id };
  const result = clock([main, side], noon);
  const {preview, segments, fraction} = mealClockBand(result);
  assert.deepEqual(preview, result.rows.map(mealClockEntry).reverse());
  assert.deepEqual(segments, [...preview].reverse());
  assert.equal(preview[0].name, 'Another course · side');
  assert.equal(preview[0].consumedAt, side.consumedAt);
  near(preview[0].fraction, 100 / 125);
  near(preview[1].fraction, 325 / 400);
  near(fraction, 425 / 525);
  assert.equal(fraction, mealClockFraction(result));
  assert.equal(mealClockEntry({...result.rows[0], remainingKcal: null}).fraction, null);
  assert.equal(mealClockEntry({...result.rows[0], remainingKcal: 0}).fraction, 0);
  assert.equal(mealClockEntry({...result.rows[0], kcal: 0, remainingKcal: 0}).fraction, null);
});

test('crowded dials keep genuine individual rings and every meal remains reachable, including unknown calories', async () => {
  const { mealClockBand } = await importCupcakeSource('mealClockDial.ts');
  const meals = Array.from({length: 11}, (_, i) => meal('bowl-' + i, noon - (11-i)*60000, 100+i));
  const unknown = meal('unsized snack', noon, null);
  const band = mealClockBand(clock([...meals, meals[1], unknown], noon));
  assert.equal(band.count, 11);
  assert.deepEqual(band.segments.map(row => row.id), [meals[0], ...meals.slice(-7)].map(m => m.id));
  assert.equal(new Set(band.preview.map(row => row.id)).size, 12);
  assert.equal(band.preview.find(row => row.id === unknown.id).remaining, null);
  assert.deepEqual(mealClockBand(clock([unknown], noon)).segments, []);
  assert.deepEqual(mealClockBand(clock([], noon)).preview, []);
});
