import { ChevronRight, Utensils } from 'lucide-react';
import { mealCourses } from '../mealCourses';
import { type FoodHistoryMeal, type NutritionDay } from '../nutritionModel';
import { shortMealTitle } from '../presentationText';

const nutrients = [
  ['Protein', 'protein_g'], ['Carbs', 'carbs_g'], ['Fat', 'fat_g'],
] as const;

export function TodayNutrition({ day, latest, preview, incomplete, onMeal, onFood }: {
  day: NutritionDay;
  latest: FoodHistoryMeal | undefined;
  preview?: string;
  incomplete: boolean;
  onMeal: (id: string) => void;
  onFood: () => void;
}) {
  const totals = nutrients.map(([label, key]) => {
    const values = day.meals.map(meal => meal.total?.[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);
    const grams = values.length ? Math.round(values.reduce((sum, v) => sum + v, 0)) : null;
    return { label, grams, missing: values.length < day.meals.length };
  });
  const hasMacros = totals.some(item => item.grams !== null);
  const partial = incomplete || totals.some(item => item.missing);
  const group = latest && mealCourses(latest, day.meals);
  const label = latest?.sameMealAs || group ? 'Latest course' : latest?.mealKind === 'snack' ? 'Latest snack' : 'Latest meal';
  const kcal = latest?.total?.calories;
  const estimate = latest?.nutritionEstimateStatus === 'pending' ? 'Estimating…'
    : typeof kcal === 'number' && Number.isFinite(kcal) && kcal >= 0 ? Math.round(kcal).toLocaleString() + (latest?.nutritionEstimateStatus === 'applied' ? ' kcal est.' : ' kcal') : null;

  return <section className="nx-nutrition" aria-label="Food at a glance">
    {latest && <button type="button" className="nx-last-meal" onClick={() => onMeal(latest.id)}>
      {preview ? <img alt="" src={preview}/> : <span className="nx-meal-symbol"><Utensils size={19} aria-hidden="true"/></span>}
      <span className="nx-meal-copy">
        <small>{label}{estimate && ' · ' + estimate}{latest.totalIsPartial && ' · Partial'}</small>
        <strong>{shortMealTitle(latest.displayTitle || latest.description || 'View meal')}</strong>
        {group && <small>Meal · {group.count} · {group.amount}</small>}
      </span>
      <ChevronRight size={16} aria-hidden="true"/>
    </button>}
    <button type="button" className="nx-day-totals" onClick={onFood}>
      <span className="nx-macro-heading">{hasMacros ? 'Macros today' : 'View food log'}{hasMacros && partial && ' · Partial'}<ChevronRight size={15} aria-hidden="true"/></span>
      {hasMacros && <span className="nx-macros">
        {totals.map(({ label, grams }) => <span className="nx-nutrient" key={label}>
          <b>{grams === null ? '—' : <>{grams.toLocaleString()}<small> g</small></>}</b>{label}
        </span>)}
      </span>}
    </button>
  </section>;
}
