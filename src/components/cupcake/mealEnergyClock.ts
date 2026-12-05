import { addDays, countMealGroups, mealIsCounted, nutritionDay, nutritionDayStart, settingsForDay, type FoodHistoryMeal, type NutritionSettings } from './nutritionModel';

const HOUR = 3_600_000;
export const MEAL_CLOCK_WINDOW_MS = 16 * HOUR;
/** Net kcal above resting. The workout log has one performed-at instant; for display we
 * treat it as completion and spread the recorded duration backward from there. */
export type ClockWorkout = { id: string; at: number; minutes?: number; kcal: number | null };
/** One elapsed interval from an owned, single-source step series, estimated in net kcal. */
export type ClockWalking = { startAt: number; endAt: number; kcal: number };
export type ClockFinish = { inMs: number; clipped: boolean };
export type MealClockRow = { meal: FoodHistoryMeal; at: number; kcal: number | null; remainingKcal: number | null; finish: ClockFinish | null };
export type MealEnergyClock = {
  rows: MealClockRow[]; recentMealCount: number; remainingKcal: number | null;
  lastOutsideView: FoodHistoryMeal | null;
  finish: ClockFinish | null;
  baseline: 'resting' | 'daily-total' | 'unavailable'; partial: boolean;
  /** Net activity within the viewing window. Only burn after a meal affects its balance. */
  walkingKcal: number; workoutKcal: number;
};
export type MealClockInput = {
  meals: readonly FoodHistoryMeal[]; settings: NutritionSettings; now: number;
  restingKcalPerDay?: number | null; workouts?: readonly ClockWorkout[]; walking?: readonly ClockWalking[];
};

type Balance = Omit<MealClockRow, 'remainingKcal' | 'finish'> & { low: number; high: number };
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

function clockMealTime(meal: FoodHistoryMeal): number {
  if (!meal.id || !mealIsCounted(meal) || !meal.consumedAt || !/(Z|[+-]\d\d:\d\d)$/.test(meal.consumedAt)) return NaN;
  return Date.parse(meal.consumedAt);
}

export function outsideMealClockView(meal: FoodHistoryMeal, now: number): boolean {
  return clockMealTime(meal) <= now - MEAL_CLOCK_WINDOW_MS;
}

function timedMeals(meals: readonly FoodHistoryMeal[], now: number): Balance[] {
  const seen = new Set<string>();
  const balances: Balance[] = [];
  for (const meal of meals) {
    if (seen.has(meal.id)) continue;
    const at = clockMealTime(meal);
    if (!Number.isFinite(at) || at > now) continue;
    seen.add(meal.id);
    const energy = meal.total?.calories;
    const kcal = typeof energy === 'number' && Number.isFinite(energy) && energy >= 0 ? energy : null;
    // This ledger allocates only known calories. A missing macro can mark the whole
    // nutrition record partial without making its calorie estimate unknown.
    balances.push({ meal, at, kcal, low: kcal ?? 0, high: kcal ?? 0 });
  }
  return balances.sort((a, b) => a.at - b.at || a.meal.id.localeCompare(b.meal.id));
}

function shareBurn(meals: Balance[], bound: 'low' | 'high', burn: number) {
  // All active meters fall at the same rate. Settle the smallest first so any share
  // it cannot use goes to the remaining meters within this same interval.
  const active = meals.filter(meal => meal[bound] > 0).sort((a, b) => a[bound] - b[bound]);
  for (let i = 0; i < active.length; i++) {
    const meal = active[i];
    const used = Math.min(meal[bound], burn / (active.length - i));
    meal[bound] -= used;
    burn -= used;
  }
}

function workoutIntervals(workouts: readonly ClockWorkout[], now: number): ClockWalking[] {
  const seen = new Set<string>();
  const intervals: ClockWalking[] = [];
  for (const workout of workouts) {
    if (!workout.id || seen.has(workout.id) || !Number.isFinite(workout.at) || workout.at > now || !positive(workout.minutes) || !positive(workout.kcal)) continue;
    seen.add(workout.id);
    intervals.push({ startAt: workout.at - workout.minutes * 60000, endAt: workout.at, kcal: workout.kcal });
  }
  return intervals;
}

// Slice boundaries include every interval endpoint. Concurrent records describe overlapping time;
// use one rate rather than summing them. A documented workout takes priority over inferred walking.
function activeRate(intervals: ClockWalking[], at: number): number {
  let rate = 0;
  for (const interval of intervals) {
    if (interval.startAt <= at && at < interval.endAt) rate = Math.max(rate, interval.kcal / (interval.endAt - interval.startAt));
  }
  return rate;
}

/** Project the existing balance at the current baseline. No future meals or extra activity are
 * assumed. At any event each active meal has received the same additional share of burn. */
function projectFinish(rows: MealClockRow[], rate: number | undefined, now: number): ClockFinish | null {
  if (!rate || rows.some(r => r.kcal !== null && r.remainingKcal === null)) return null;
  const pending = rows.filter(r => r.remainingKcal !== null && r.remainingKcal > 0);
  if (!pending.length) return null;
  const byBalance = [...pending].sort((a, b) => a.remainingKcal! - b.remainingKcal!);
  // The rows already follow eaten-time order, so their cutoffs follow the same order.
  let count = pending.length;
  let nextBalance = 0, nextCutoff = 0;
  let shared = 0, elapsed = 0, clipped = false;
  while (count) {
    while (byBalance[nextBalance].finish) nextBalance++;
    while (pending[nextCutoff].finish) nextCutoff++;
    const smallest = byBalance[nextBalance], oldest = pending[nextCutoff];
    const zeroAt = elapsed + Math.max(0, smallest.remainingKcal! - shared) * count / rate;
    const cutoffAt = oldest.at + MEAL_CLOCK_WINDOW_MS - now;
    const hitsCutoff = cutoffAt < zeroAt;
    const end = hitsCutoff ? cutoffAt : zeroAt;
    shared += (end - elapsed) * rate / count;
    (hitsCutoff ? oldest : smallest).finish = { inMs: end, clipped: hitsCutoff };
    elapsed = end;
    clipped ||= hitsCutoff;
    count--;
  }
  return { inMs: elapsed, clipped };
}

export function clockDuration(milliseconds: number): string {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60000));
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  if (!hours) return minutes + 'm';
  return rest ? hours + 'h ' + rest + 'm' : hours + 'h';
}

/** A chronological energy-budget illustration. The 16-hour rule removes cards from the display;
 * it makes no assertion about absorption, fuel selection or the biological state of a meal. */
export function buildMealEnergyClock({ meals, settings, now, restingKcalPerDay, workouts = [], walking = [] }: MealClockInput): MealEnergyClock {
  const windowStart = now - MEAL_CLOCK_WINDOW_MS;
  const timed = timedMeals(meals, now);
  const recent = timed.filter(row => row.at > windowStart);
  // History before the last empty window cannot affect today's queue. Earlier overlapping meals
  // must still absorb the burn while they were visible, even if they have since left the screen.
  let first = timed.length - recent.length;
  const lastOutsideView = timed[first - 1]?.meal ?? null;
  while (first > 0 && first < timed.length && timed[first].at - timed[first - 1].at < MEAL_CLOCK_WINDOW_MS) first--;
  const connected = timed.slice(first);
  const start = Math.min(windowStart, connected[0]?.at ?? windowStart);
  const exercise = workoutIntervals(workouts, now).filter(row => row.endAt > start);
  const steps = walking.filter(row => Number.isFinite(row.startAt) && Number.isFinite(row.endAt) && row.startAt < row.endAt && row.endAt <= now && row.endAt > start && positive(row.kcal));
  const boundaries = new Set([start, windowStart, now]);
  for (const row of connected) { boundaries.add(row.at); boundaries.add(Math.min(now, row.at + MEAL_CLOCK_WINDOW_MS)); }
  for (const interval of [...exercise, ...steps]) { boundaries.add(Math.max(start, interval.startAt)); boundaries.add(interval.endAt); }
  const resting = positive(restingKcalPerDay) ? restingKcalPerDay : null;
  const dailyRates = new Map<string, number>();
  // Resting kcal/day denotes a physiological 24-hour rate. A saved calendar-day total instead
  // spans the actual Chicago day (including the 23/25-hour DST transition).
  if (!resting) {
    const today = nutritionDay(new Date(now));
    for (let day = nutritionDay(new Date(start)); day <= today; day = addDays(day, 1)) {
      const midnight = nutritionDayStart(day), next = nutritionDayStart(addDays(day, 1));
      if (midnight > start) boundaries.add(midnight);
      const expenditure = settingsForDay(settings, day)?.expenditureEstimate;
      if (positive(expenditure)) dailyRates.set(day, expenditure / (next - midnight));
    }
  }
  const baseline = resting ? 'resting' : dailyRates.has(nutritionDay(new Date(now))) ? 'daily-total' : 'unavailable';
  const times = [...boundaries].sort((a, b) => a - b);
  let queue: Balance[] = [], mealIndex = 0, walkingKcal = 0, workoutKcal = 0;
  for (let index = 0; index + 1 < times.length; index++) {
    const at = times[index], duration = times[index + 1] - at;
    queue = queue.filter(row => at < row.at + MEAL_CLOCK_WINDOW_MS && row.high > 0);
    while (mealIndex < connected.length && connected[mealIndex].at === at) queue.push(connected[mealIndex++]);
    const rate = resting ? resting / (24 * HOUR) : dailyRates.get(nutritionDay(new Date(at)));
    if (rate === undefined) {
      // Without a baseline the lower bound may already have been used, but the upper bound
      // remains. This uncertainty survives midnight and cannot turn into a false zero.
      for (const row of queue) row.low = 0;
      continue;
    }
    const workoutRate = resting ? activeRate(exercise, at) : 0;
    const walkRate = resting && !workoutRate ? activeRate(steps, at) : 0;
    if (at >= windowStart) { workoutKcal += duration * workoutRate; walkingKcal += duration * walkRate; }
    const burn = duration * (rate + workoutRate + walkRate);
    shareBurn(queue, 'low', burn);
    shareBurn(queue, 'high', burn);
  }
  const rows: MealClockRow[] = [];
  let knownTotal = 0, resolved = 0;
  for (const row of recent) {
    const remainingKcal = row.kcal !== null && baseline !== 'unavailable' && row.high - row.low < 1e-7 ? row.low : null;
    if (remainingKcal !== null) { knownTotal += remainingKcal; resolved++; }
    if (row.kcal !== null && row.high < 1e-7) continue;
    rows.push({ meal: row.meal, at: row.at, kcal: row.kcal, remainingKcal, finish: null });
  }
  const partial = rows.some(row => row.remainingKcal === null);
  const rate = resting ? resting / (24 * HOUR) : dailyRates.get(nutritionDay(new Date(now)));
  const finish = projectFinish(rows, rate, now);
  return { rows, finish, lastOutsideView, recentMealCount: countMealGroups(recent.map(row => row.meal)), remainingKcal: baseline === 'unavailable' || (recent.length > 0 && !resolved) ? null : knownTotal,
    baseline, partial, walkingKcal, workoutKcal };
}
