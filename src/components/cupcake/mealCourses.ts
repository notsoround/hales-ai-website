import { mealGroupKey, mealIsCounted, type FoodHistoryMeal } from './nutritionModel';

type Course = Omit<FoodHistoryMeal, 'description'> & { description?: string };

export function courseCalories(row: Course) {
  const value = row.total?.calories;
  return row.nutritionEstimateStatus !== 'pending' && typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value : null;
}

/** Only explicit course links count. The current readback supersedes its older history row. */
export function mealCourses(current: Course, history: readonly FoodHistoryMeal[], incomplete = false) {
  if (!current.id || !mealIsCounted(current)) return null;
  const key = mealGroupKey(current);
  const members = new Map<string, Course>([[current.id, current]]);
  for (const row of history) {
    if (row.id && !members.has(row.id) && mealGroupKey(row) === key && mealIsCounted(row)) members.set(row.id, row);
  }
  if (members.size < 2) return null;
  const rows = [...members.values()].sort((a,b) => (Date.parse(a.consumedAt || '') - Date.parse(b.consumedAt || ''))
    || Number(b.id === key) - Number(a.id === key) || a.id.localeCompare(b.id));
  const kcal = rows.map(courseCalories).filter((v): v is number => v !== null);
  const partial = incomplete || !members.has(key) || kcal.length !== rows.length
    || rows.some(row => row.totalIsPartial || (row.sameMealAs && !members.has(row.sameMealAs)));
  const calories = kcal.length ? Math.round(kcal.reduce((total,n) => total+n, 0)) : null;
  const amount = calories === null ? 'Calories unknown' : '≈' + calories.toLocaleString() + ' kcal' + (partial ? ' · partial' : '');
  return { rows, calories, partial, amount, count: rows.length + ' courses' };
}
export type MealCourses = NonNullable<ReturnType<typeof mealCourses>>;
