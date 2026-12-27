import { mealCourses } from './mealCourses';
import { mealGroupKey, type FoodHistoryMeal } from './nutritionModel';
import { shortMealTitle } from './presentationText';

/** A receipt links to one existing meal. Count only explicit course associations,
 * never two photos that happen to share a time, name or price. */
export function receiptMealGroups(meals: FoodHistoryMeal[], truncated: boolean) {
  const groups = new Map<string, Map<string, FoodHistoryMeal>>();
  for (const meal of meals) {
    if (!meal.id || meal.countedInTotals === false) continue;
    const key = mealGroupKey(meal);
    const members = groups.get(key) ?? new Map<string, FoodHistoryMeal>();
    members.set(meal.id, meal);
    groups.set(key, members);
  }

  return Array.from(groups, ([id, members]) => {
    const rows = Array.from(members.values());
    const root = members.get(id);
    const first = root ?? rows[0];
    const missing = !root || rows.some(row => row.sameMealAs && !members.has(row.sameMealAs));
    const courses = mealCourses(first, rows, truncated || missing);
    const count = rows.length;
    const title = shortMealTitle(first.description);
    return {
      id, members, first, missing, courses, count,
      label: count > 1 ? count + ' courses · ' + title : title,
    };
  });
}
export type ReceiptMealGroup = ReturnType<typeof receiptMealGroups>[number];

// A link saved before group support can still point at a later course.
// Preserve that exact stored id as previousMealId when unlinking it.
export function receiptMealFor(groups: ReceiptMealGroup[], id?: string | null) {
  return id ? groups.find(group => group.members.has(id)) : undefined;
}
