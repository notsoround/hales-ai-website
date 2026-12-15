import {
  addDays, foodDayCoverageReady, loggedMeals, mealDay, mealGroupKey, nutritionDay, nutritionDays, settingsForDay, validDay,
  type FoodHistoryMeal, type NutritionHistory, type NutritionSettings,
} from './nutritionModel';
import { buildMealEnergyClock, MEAL_CLOCK_WINDOW_MS } from './mealEnergyClock';

export interface ClockMealDay {
  date: string;
  meals: FoodHistoryMeal[];
  calories: number | null;
  count: number;
  protein: number | null;
  complete: boolean;
  fastingMinutes: number | null;
}

export function eatenAt(meal: FoodHistoryMeal): number | null {
  if (!meal.consumedAt || !/(?:Z|[+-]\d\d:\d\d)$/.test(meal.consumedAt)) return null;
  const ms = Date.parse(meal.consumedAt);
  return Number.isFinite(ms) ? ms : null;
}

// Match the Food calendar's counted entries and grouped portions, including date-only ledger rows.
// The previous day is context for the first overnight interval only. Never add it to the totals.
export function clockMealDays(history: NutritionHistory, start: string, end: string): ClockMealDay[] {
  if (!validDay(start) || !validDay(end) || start > end || Date.parse(end) - Date.parse(start) > 365 * 86_400_000) return [];
  const dates = [addDays(start, -1)];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    dates.push(date);
    if (date === end) break;
  }
  // The pending map is validated in full once. Unknown coverage must not pass as a complete day.
  const clearDate = dates.find(date => !history.pendingByDay?.[date]);
  const coverage = !!clearDate && foodDayCoverageReady(history, clearDate);
  const days = nutritionDays(history.meals, dates, undefined, new Date(end + 'T12:00Z'));
  const timed = days.map(({ meals, day }) => coverage && !history.pendingByDay?.[day]
    && meals.length > 0 && meals.every(m => eatenAt(m) !== null));
  return days.slice(1).map(({ day, meals, mealCount, calories, knownCalorieCount, partial }, i) => {
    const previous = days[i].meals;
    let fastingMinutes: number | null = null;
    if (timed[i] && timed[i + 1]) {
      const last = previous[previous.length - 1];
      if (mealGroupKey(last) !== mealGroupKey(meals[0])) {
        fastingMinutes = Math.floor((eatenAt(meals[0])! - eatenAt(last)!) / 60_000);
      }
    }
    const grams = meals.map(m => m.total?.protein_g);
    const protein = grams.length && grams.every((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)
      ? grams.reduce((sum, v) => sum + v, 0) : null;
    const complete = coverage && !history.pendingByDay?.[day] && !!mealCount && !partial;
    return { date: day, meals, count: mealCount, calories: knownCalorieCount ? calories : null,
      protein: complete ? protein : null, complete, fastingMinutes };
  });
}

// Only earlier entries that can overlap the clock affect a replay. A pending or date-only meal
// in that chain blocks a balance, but a missing timestamp months away should not.
function replayTimeline(history: NutritionHistory, date: string, at: number) {
  const logged = loggedMeals(history.meals);
  const chain: FoodHistoryMeal[] = [];
  let first = at;
  for (let i = logged.length - 1; i >= 0; i--) {
    const meal = logged[i], time = eatenAt(meal);
    if (time === null || time > at) continue;
    if (first - time >= MEAL_CLOCK_WINDOW_MS) break;
    if (meal.totalIsPartial || !Number.isFinite(meal.total?.calories)) return null;
    first = time;
    chain.push(meal);
  }
  if (!chain.length) return null;
  const from = nutritionDay(new Date(first - MEAL_CLOCK_WINDOW_MS));
  const overlaps = (day: string) => from <= day && day <= date;
  const untimed = logged.filter(m => eatenAt(m) === null);
  if ((history.unknownTimeCount ?? 0) > untimed.length || untimed.some(m => overlaps(mealDay(m))) ||
      Object.keys(history.pendingByDay ?? {}).some(overlaps)) return null;
  return chain;
}

// A partial serving can still have an observed time and a numeric subtotal.
// Never place an undated item in a guessed hour or plot missing calories as zero.
export function canReplayIntake(day:ClockMealDay) {
  return day.meals.length > 0 && day.meals.every(m => {
    const kcal=m.total?.calories, at=eatenAt(m);
    return at !== null && nutritionDay(new Date(at)) === day.date && typeof kcal==='number' && Number.isFinite(kcal) && kcal>=0;
  });
}

// Use only the burn estimate effective on the historical date. Today's body measurements,
// steps and workouts cannot reconstruct a previous day. Include earlier meals for carry-over.
export function replayMealEnergy(history: NutritionHistory, day: ClockMealDay, at: number, settings?: NutritionSettings) {
  if (!canReplayIntake(day) || nutritionDay(new Date(at)) !== day.date) return null;
  const calories = day.meals.reduce((sum, m) => eatenAt(m)! <= at ? sum + m.total!.calories! : sum, 0);
  let remaining: number | null = null;
  const meals = day.complete && settings && settingsForDay(settings, day.date)?.expenditureEstimate ? replayTimeline(history, day.date, at) : null;
  if (settings && meals) {
    const clock = buildMealEnergyClock({ meals, settings, now: at });
    if (!clock.partial && clock.recentMealCount) remaining = clock.remainingKcal;
  }
  return { calories, remaining };
}
