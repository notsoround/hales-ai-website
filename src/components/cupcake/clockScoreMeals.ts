import { clockMealDays, eatenAt, type ClockMealDay } from './clockMealHistory';
import { addDays, foodDayCoverageReady, nutritionDay, type NutritionHistory } from './nutritionModel';

type ScoreDay = ClockMealDay & { inProgress?: boolean };

/** Score the same overnight gaps as Clock history. Before today's first log,
 * use the last timestamp from yesterday and stop the interval on the first log.
 * No open interval is projected onto a completed day. */
export function clockScoreMeals(history: NutritionHistory | null, start: string, end: string, now: number): ScoreDay[] | null {
  if (!history?.complete || history.undatedLoggedCount) return null;
  const today = nutritionDay(new Date(now));
  if (!today || end > today) return null;
  const asOf = end === today ? { ...history, meals: history.meals.filter(meal => (eatenAt(meal) ?? 0) <= now) } : history;
  // Load yesterday in the same pass for a live single-day score. It is context only.
  const singleLive = start === today;
  const timeline = clockMealDays(asOf, singleLive ? addDays(start, -1) : start, end);
  const days: ScoreDay[] = singleLive ? timeline.slice(1) : timeline;
  // If even the date of a missing time cannot be located, keep meal credit only.
  const missing = history.unknownTimeCount ?? 0;
  if (missing > 0 &&
      history.meals.filter(meal => eatenAt(meal) === null && meal.date).length < missing) {
    return days.map(day => ({ ...day, fastingMinutes: null }));
  }
  const latest = days[days.length - 1];
  if (end !== today || !latest || latest.count || !foodDayCoverageReady(history, today)) return days;
  const yesterday = addDays(today, -1);
  if (!foodDayCoverageReady(history, yesterday)) return days;
  const previous = timeline[timeline.length - 2]?.meals;
  if (!previous?.length || previous.some(meal => eatenAt(meal) === null)) return days;
  const last = eatenAt(previous[previous.length - 1])!;
  latest.fastingMinutes = Math.floor((now - last) / 60_000);
  latest.inProgress = true;
  return days;
}
