import { mealIsCounted, type FoodHistoryMeal } from './nutritionModel';

export type SnackLevel = 1 | 2 | 3;
export type SnackSignal = {
  id: string; level: SnackLevel; count: number; grams: number | null;
  incomplete: boolean; gapMinutes: number | null; label: string;
};
const MINUTE = 60000;
export const WINDOW_MINUTES = 90;
const sweet = /\b(cand(y|ies)|peppermint bark|chocolate (?:squares?|bars?|truffles?)|chocolates?|gummi(?:es|y)|gummy|skittles|m\s*&\s*m'?s|lollipops?|caramels?|fudge|toffee|jelly beans?|desserts?|cookies?|cupcakes?|brownies?|(?:cheese)?cakes?|ice cream|doughnuts?|donuts?|milkshakes?|sodas?|cola|soft drinks?|sweet tea|lemonade|sweets?)\b/i;
const ambiguous = /\b(?:sugar[ -]?free|no added sugar|zero[ -]?(?:sugar|calorie|carb)|unsweetened|diet|whey|protein (?:shake|powder|bar)|sugar substitute|chocolate (?:flavou?red|milk protein)|cookie dough protein|didn['’]?t eat|skipped|without|instead of)\b/i;
const sugar = (m:FoodHistoryMeal) => {
  const n = m.total?.sugar_g;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
};
function relevant(m: FoodHistoryMeal) {
  const g = sugar(m);
  if (g !== null && g >= 15) return true;
  const text = (m.description || '').replace(/^(?:(?:hey|hi|okay|ok)\s+)?cupcake[,!. ]+/i, '');
  return g !== 0 && sweet.test(text) && !ambiguous.test(text);
}

// These are prompt settings, never a blood-glucose estimate or nutrition grade.
// Work from distinct, counted entries. A second course is its own food, not a
// copy of the preceding meal. Do not attribute all carbs to sugar.
export function snackSignal(meals: FoodHistoryMeal[], id: string, now: number): SnackSignal | null {
  const meal = meals.find(m => m.id === id);
  if (!id || !meal || !mealIsCounted(meal) || !relevant(meal)) return null;
  const at = Date.parse(meal.consumedAt || '');
  if (!Number.isFinite(at) || at > now || now-at > 15*MINUTE) return null;
  const saved = Date.parse(meal.sheetLoggedAt || meal.accountLoggedAt || meal.createdAt || '');
  if (Number.isFinite(saved) && (now - saved > 15*MINUTE || saved > now + MINUTE)) return null;
  const recent = new Map<string, FoodHistoryMeal>();
  for (const item of meals) {
    const t = Date.parse(item.consumedAt || '');
    if (item.id && mealIsCounted(item) && relevant(item) && t >= now - WINDOW_MINUTES*MINUTE && t <= now) {
      recent.set(item.id, item);
    }
  }
  const entries = [...recent.values()];
  const known = entries.map(sugar).filter((n): n is number => n !== null);
  const grams = known.length ? Math.round(known.reduce((a,b) => a+b,0)*10)/10 : null;
  const count = recent.size;
  const prior = Math.max(...entries.filter(m => m.id !== id).map(m => Date.parse(m.consumedAt || '')).filter(t => t <= at));
  const gapMinutes = Number.isFinite(prior) ? Math.max(0, Math.round((at-prior)/MINUTE)) : null;
  const level = count >= 3 || (count >= 2 && (grams ?? 0) >= 40) ? 3
    : count >= 2 || (grams ?? 0) >= 25 ? 2 : 1;
  const name = (meal.description ?? '').trim().replace(/\s+/g, ' ');
  const label = name.length <= 46 ? name : name.slice(0,44).replace(/\s+\S*$/, '')+'…';
  return { id, count, level, grams, label, incomplete: known.length < count, gapMinutes };
}

export function snackDemo(level: SnackLevel): SnackSignal {
  return {id:'preview', label:['Peppermint bark','Chocolate cookie','Gummy bears'][level-1], level, count:level, grams:[5,18,32][level-1],
    incomplete:false, gapMinutes:level === 1 ? null : level === 2 ? 24 : 12};
}
