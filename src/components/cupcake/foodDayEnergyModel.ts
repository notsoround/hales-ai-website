import { foodDayCoverageReady, nutritionDay, type NutritionDay, type NutritionHistory } from './nutritionModel.ts';

type Coverage = Pick<NutritionHistory, 'complete' | 'pendingCount' | 'pendingByDay' | 'undatedLoggedCount'>;

function comparisonIssue(day: NutritionDay, coverage: Coverage, now: Date, today: string) {
  if (day.day > today) return 'This date is still ahead.';
  if (!coverage.complete) return 'More saved meals are still loading.';
  if (!foodDayCoverageReady(coverage, day.day)) return 'Some food photos or meal dates still need review.';
  if (!day.meals.length) return 'No meals logged on this date.';
  if (day.partial || !day.knownCalorieCount) return 'One or more meals have incomplete calorie estimates.';
  if (day.day === today && day.meals.some(meal => {
    const eaten = meal.consumedAt;
    if (!eaten || !/(Z|[+-]\d\d:\d\d)$/.test(eaten)) return true;
    const timestamp = Date.parse(eaten);
    return !Number.isFinite(timestamp) || timestamp > now.getTime();
  })) {
    return 'A meal has a missing or later time. Check its eaten time to compare intake so far.';
  }
  return null;
}

/** The saved expenditure is an estimate for the whole day including usual activity.
 * nutritionDays prorates it across the actual local day, including DST transitions. */
export function foodDayEnergy(day: NutritionDay, coverage: Coverage, now: Date) {
  const today = nutritionDay(now);
  const issue = comparisonIssue(day, coverage, now, today);
  const balance = issue === null && day.balance !== null ? Math.round(day.balance) : null;
  const targetLeft = issue === null && day.target !== null ? Math.round(day.target - day.calories) : null;
  const dailyExpenditure = day.expenditure !== null && day.elapsedFraction > 0
    ? day.expenditure / day.elapsedFraction : null;
  const plannedDeficit = dailyExpenditure !== null && day.target !== null
    ? Math.round(dailyExpenditure - day.target) : null;
  return {
    today: day.day === today,
    balance,
    issue,
    targetLeft,
    plannedDeficit,
    targetFraction: targetLeft !== null && day.target !== null ? Math.min(1, day.calories / day.target) : null,
    partialIntake: day.partial || !foodDayCoverageReady(coverage, day.day),
    recorded: day.knownCalorieCount ? Math.round(day.calories) : null,
    direction: balance === null || balance === 0 ? 'neutral' : balance < 0 ? 'deficit' : 'surplus',
  };
}
