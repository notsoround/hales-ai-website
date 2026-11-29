import { useId, useState } from 'react';
import { ChevronRight, Clock3, Utensils } from 'lucide-react';
import { elapsedLabel, mealTimeLabel, nutritionDay } from './nutritionModel';
import type { MealEnergyClock as ClockEstimate } from './mealEnergyClock';
import { useMealThumbnails } from './noir/useDialMealPhotos';
import { mealDialColor } from './mealClockDial';
import './meal-energy-clock.css';

const PAGE_SIZE = 4;
function kcal(value: number) {
  return value > 0 && value < 1 ? '<1' : Math.round(value).toLocaleString();
}

export function MealEnergyClock({ clock, now, onOpenMeal, onOpenHistory, activity, historyComplete }: {
  clock: ClockEstimate;
  now: number;
  onOpenMeal: (mealId: string) => void;
  onOpenHistory: (day: string) => void;
  historyComplete: boolean;
  activity: {
    restingSource: 'scale' | 'weight' | null;
    walkingStatus: 'available' | 'unavailable';
    workoutStatus: 'available' | 'unavailable';
    loading: boolean;
  };
}) {
  const heading = useId();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const visible = clock.rows.slice(0, limit);
  const photoIds = visible.filter(({ meal, kcal }) => meal.imageStored && kcal !== null).map(({ meal }) => meal.id);
  const photos = useMealThumbnails(photoIds, true, 'meal-energy-clock');
  const balance = clock.remainingKcal;
  const unknownMeals = clock.rows.filter(row => row.kcal === null).length;
  const showBalance = balance !== null && clock.recentMealCount > unknownMeals && (balance > 0 || historyComplete);
  const olderMeal = clock.recentMealCount === 0 ? clock.lastOutsideView : null;
  const olderDay = olderMeal?.consumedAt && nutritionDay(olderMeal.consumedAt);
  let emptyMessage = 'No meals with a saved eating time in the last 16 hours.';
  if (!historyComplete || clock.partial) emptyMessage = 'No active meals in the available entries.';
  else if (clock.recentMealCount > 0) emptyMessage = 'Estimated burn has covered the logged calories from these meals.';

  return <section id="meal-energy-clock" tabIndex={-1} className="cc-card cc-meal-clock" aria-labelledby={heading}>
    <header className="cc-meal-clock-heading">
      <h3 id={heading}><Clock3 size={19} aria-hidden="true"/> Meal energy clock</h3>
      <span>Last 16 hours</span>
    </header>
    {showBalance && <p className="cc-meal-clock-balance">
      <span>{kcal(balance)} <small>kcal</small></span>
      <span>Estimated balance of logged calories</span>
    </p>}
    {clock.rows.length > 0 && <p className="cc-meal-clock-note">{clock.baseline === 'resting'
      ? 'Walking and workouts recorded after a meal can lower its estimated balance faster. Its 16-hour window stays fixed.'
      : clock.baseline === 'daily-total'
        ? 'Your daily estimate already includes activity. Each meal has a fixed 16-hour window.'
        : 'Each meal has a fixed 16-hour window from the time you ate it.'}</p>}
    {clock.rows.length ? <ul className="cc-meal-clock-list">
      {visible.map(row => {
        const { meal, remainingKcal } = row;
        const photo = photos.get(meal.id);
        const time = mealTimeLabel(meal.consumedAt, false);
        return <li key={meal.id}>
          <button type="button" className="cc-meal-clock-row" onClick={() => onOpenMeal(meal.id)}>
            <span className="cc-meal-clock-photo" aria-hidden="true">
              {photo ? <img src={photo} alt="" width="48" height="48" loading="lazy" decoding="async"/> : <Utensils size={18}/>}
            </span>
            <span className="cc-meal-clock-detail">
              <strong>{meal.description || 'Logged meal'}</strong>
              <span className="cc-meal-clock-meta"><time dateTime={meal.consumedAt ?? undefined}>{time}</time> · {elapsedLabel(now - row.at)} ago</span>
              {row.kcal !== null && row.kcal > 0 && remainingKcal !== null ? <>
                <span className="cc-meal-clock-track" aria-hidden="true"><span style={{ backgroundColor: mealDialColor(meal.id), width: Math.min(100, Math.max(0, remainingKcal / row.kcal * 100)) + '%' }}/></span>
                <span className="cc-meal-clock-caption">{kcal(remainingKcal)} of {kcal(row.kcal)} kcal remaining</span>
              </> : <span className="cc-meal-clock-caption">{row.kcal === null ? 'Calories unknown · excluded from balance' : `${kcal(row.kcal)} kcal logged`}</span>}
            </span>
            <ChevronRight size={16} aria-hidden="true"/>
          </button>
        </li>;
      })}
    </ul> : <p className="cc-meal-clock-note">{emptyMessage}</p>}
    {olderMeal && olderDay && <div className="cc-meal-clock-note">
      <p>{olderMeal.description || 'Logged meal'} · Outside the 16-hour view</p>
      <button type="button" className="cc-text-button cc-meal-clock-more" onClick={() => onOpenHistory(olderDay)}>View meal in food history</button>
    </div>}
    {clock.rows.length > limit && <button type="button" className="cc-text-button cc-meal-clock-more" onClick={() => setLimit(current => current + PAGE_SIZE)}>Show more meals ({clock.rows.length - limit})</button>}
    {activity.loading && <p className="cc-meal-clock-note" role="status">Checking activity estimates…</p>}
    {!activity.loading && clock.baseline === 'unavailable' && clock.rows.length > 0 && <p className="cc-meal-clock-note">Add a daily expenditure estimate in Food settings to start the meters.</p>}
    {!historyComplete && <p className="cc-meal-clock-note">Based on the meals loaded so far.</p>}
    {historyComplete && clock.partial && !unknownMeals && clock.baseline !== 'unavailable' && <p className="cc-meal-clock-note">Partial estimate · some burn data is missing.</p>}
    <details className="cc-meal-clock-method">
      <summary>How the clock works</summary>
      <p>Estimated burn is shared equally among active meals. Two meals each get half, three each get a third. When one reaches zero, its share goes to the others. A new meal joins at its logged time.</p>
      <p>Each colored segment shows how much of a meal’s logged calories are still on the clock. Meals with unknown calories are excluded. After 16 hours a meal leaves the clock and stays in your food log.</p>
      {clock.baseline === 'resting' && <>
        <p>{activity.restingSource === 'scale'
          ? 'Resting burn uses the basal metabolic rate from your recent scale check-in.'
          : activity.restingSource === 'weight' ? 'Resting burn is estimated from your recent body weight.' : 'Resting burn accrues with time.'}
          {' '}Only activity after a meal can reduce its balance. Workout minutes end at the logged time. Overlapping walking and workout minutes count once.</p>
        {clock.walkingKcal > 0 && <p>Walking calories use the step-count change between timed phone readings, your weight and an assumed pace of 100 steps per minute.</p>}
        {!activity.loading && <ul className="cc-meal-clock-sources">
          <li>{activity.walkingStatus === 'unavailable' ? 'Timed walking data unavailable' : clock.walkingKcal > 0 ? `Estimated walking in this window · ${kcal(clock.walkingKcal)} kcal` : 'No additional timed walking calories in this window'}</li>
          <li>{activity.workoutStatus === 'unavailable' ? 'Workout data unavailable' : clock.workoutKcal > 0 ? `Estimated workouts in this window · ${kcal(clock.workoutKcal)} kcal` : 'No additional workout calories in this window'}</li>
        </ul>}
      </>}
      {clock.baseline === 'daily-total' && <p>Your daily expenditure estimate already includes activity. The clock spreads it across the day and counts it once.</p>}
      <p>Digestion and the body’s fuel use follow their own timing. This meter tracks an energy estimate.</p>
    </details>
  </section>;
}
