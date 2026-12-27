import { foodDayEnergy } from './foodDayEnergyModel.ts';
import { addDays, foodDayCoverageReady, loggedMeals, mealDay, nutritionDay, nutritionDayStart, NUTRITION_TIME_ZONE,
  type NutritionDay, type NutritionHistory } from './nutritionModel.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const time = new Intl.DateTimeFormat('en-US', { timeZone: NUTRITION_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
export function rhythmTime(at: number, now: number) {
  const day = nutritionDay(new Date(at)), today = nutritionDay(new Date(now));
  if (day < addDays(today, -1)) return new Intl.DateTimeFormat('en-US', {
    timeZone: NUTRITION_TIME_ZONE, month:'short', day:'numeric', hour:'numeric', minute:'2-digit',
  }).format(at) + ' CT';
  const suffix = day === today ? '' : day > today ? ' tomorrow' : ' yesterday';
  return time.format(at) + ' CT' + suffix;
}

/** The schedule sets a duration. Only a counted meal with a real eaten time can start the timer.
 * Pending items on unrelated dates do not invalidate an otherwise complete overnight interval. */
export function mealTimer(history: NutritionHistory | null, now: number, hours: number, stale = false) {
  const meals = history ? loggedMeals(history.meals) : [];
  const timed = meals.filter(m => m.consumedAt && /(?:Z|[+-]\d\d:\d\d)$/.test(m.consumedAt) && Number.isFinite(Date.parse(m.consumedAt)));
  const known = timed.filter(m => Date.parse(m.consumedAt!) <= now);
  const eligible = new Set(known);
  const last = known[known.length - 1];
  const start = last ? Date.parse(last.consumedAt!) : null;
  const today = nutritionDay(new Date(now));
  const expired = start !== null && now - start >= 24 * HOUR;
  const first = last && !expired ? mealDay(last) : today;
  const paused = (reason: string) => ({ phase:'paused' as const, reason, last, start, minutes:null, end:null, pastGoalMinutes:null });
  if (stale) return paused('Refresh the food log');
  if (!history?.complete) return paused('Waiting for the food log');
  if ((history.unknownTimeCount ?? 0) > meals.length - timed.length) return paused('Check missing meal times');
  for (let date = first; date <= today; date = addDays(date, 1)) {
    if (!foodDayCoverageReady(history, date)) return paused('Review the food log');
    if (meals.some(m => mealDay(m) === date && !eligible.has(m))) {
      return paused('Check the time on a meal');
    }
  }
  if (start === null) return paused('No meal logged yet');
  if (expired) return paused('Paused after 24 h');
  const end = start + hours * HOUR;
  const phase = now >= end ? 'reached' : end - now <= Math.min(HOUR, hours * HOUR / 4) ? 'near' : 'tracking';
  const pastGoalMinutes = phase === 'reached' ? Math.floor((now - end) / MIN) : null;
  return { phase, reason:null, last, start, end, minutes: Math.floor((now - start) / MIN), pastGoalMinutes } as const;
}

export type MealTimer = ReturnType<typeof mealTimer>;

/** Match Food's calendar-day balance. Its daily expenditure already includes activity.
 * The crossover is conditional on the log staying unchanged and ends at local midnight. */
export function dayBalance(history: NutritionHistory | null, day: NutritionDay | null, now: number, stale = false) {
  if (!day || !history || stale || day.day !== nutritionDay(new Date(now))) return null;
  const reading = foodDayEnergy(day, history, new Date(now));
  const midnight = nutritionDayStart(day.day), next = nutritionDayStart(addDays(day.day, 1));
  const daily = day.expenditure !== null && day.elapsedFraction > 0 ? day.expenditure / day.elapsedFraction : 0;
  const even = daily > 0 && reading.balance !== null && reading.balance > 0
    ? midnight + (next - midnight) * day.calories / daily : null;
  // Only show a future minute, never a spurious midnight forecast or an extrapolation into tomorrow.
  const at = even === null ? null : Math.ceil(even / MIN) * MIN;
  const crossing = at !== null && at < next && at > now ? at : null;
  return { ...reading, crossing, hasBurn: day.expenditure !== null, empty: day.meals.length === 0 && foodDayCoverageReady(history, day.day) };
}
export type DayBalance = ReturnType<typeof dayBalance>;
