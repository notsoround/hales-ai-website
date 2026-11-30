import { mealIsCounted, type FoodHistoryMeal } from './nutritionModel';

const NEARBY_WINDOW = 3 * 3600000;
const generic = new Set('about after and ate baked bowl breaded breakfast cooked cup cups dinner portion food for fried grilled had half large log logged lunch meal medium mixed one order pieces piece plate serving servings side sides slice slices small snack some tbsp tablespoon the thin three today two with whole'.split(' '));

function foodWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}]{3,}/gu) || [];
  return new Set(words.filter(word => !generic.has(word)).map(word => word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word));
}

/** Names and meal times suggest a choice. Only the owner decides whether the two descriptions are one meal. */
export function matchingLoggedMeals(meals: FoodHistoryMeal[], description: string, eatenAt: number): FoodHistoryMeal[] {
  const foods = foodWords(description);
  const seen = new Set<string>();
  const matches: Array<{meal:FoodHistoryMeal; overlap:number; distance:number}> = [];
  for (const meal of meals) {
    if (!meal?.id || seen.has(meal.id) || typeof meal.description !== 'string' || !mealIsCounted(meal)) continue;
    const distance = Math.abs(Date.parse(meal.consumedAt || '') - eatenAt);
    if (!(distance <= NEARBY_WINDOW)) continue;
    const overlap = [...foodWords(meal.description)].filter(word => foods.has(word)).length;
    if (overlap) { seen.add(meal.id); matches.push({ meal, overlap, distance }); }
  }
  return matches.sort((a,b) => b.overlap - a.overlap || a.distance - b.distance).slice(0,3).map(match => match.meal);
}

/** A photo has no food description before analysis. Show nearby named entries as choices only. */
export function nearbyMealsWithoutPhoto(meals: FoodHistoryMeal[], eatenAt: number): FoodHistoryMeal[] {
  return meals.filter(meal => meal?.source === 'manual-entry' && /^meal_[a-f0-9]{32}$/.test(meal.id)
    && meal.imageStored === false && mealIsCounted(meal) && typeof meal.description === 'string'
    && Math.abs(Date.parse(meal.consumedAt || '') - eatenAt) <= NEARBY_WINDOW)
    .sort((a,b) => Math.abs(Date.parse(a.consumedAt!) - eatenAt) - Math.abs(Date.parse(b.consumedAt!) - eatenAt)).slice(0,3);
}
