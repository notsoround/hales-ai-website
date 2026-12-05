import { useId, useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronRight, Utensils } from 'lucide-react';
import { elapsedLabel, mealTimeLabel, nutritionDay } from './nutritionModel';
import { clockDuration, type MealClockRow, type MealEnergyClock as ClockEstimate } from './mealEnergyClock';
import { sessionSnapshot, subscribeSession } from './accountSession';
import { useLab } from './labsFlags';
import { useSavedMealIllustration } from './noir/useSavedMealIllustration';
import { mealIllustration } from './noir/mealIllustration';
import { ClockMeter } from './MealClockDialBand';
import { useMealThumbnails } from './noir/useDialMealPhotos';
import { mealDialColor } from './mealClockDial';
import './meal-energy-clock.css';

const PAGE_SIZE = 4;
function kcal(value: number) {
  return value > 0 && value < 1 ? '<1' : Math.round(value).toLocaleString();
}

function MealRow({ row, now, photo, generation, illustrated, onOpenMeal, showProtein }: {
  row: MealClockRow; now: number; photo?: string; generation: number; illustrated: boolean; showProtein: boolean; onOpenMeal: (id: string, trigger: HTMLButtonElement) => void;
}) {
  const { meal, remainingKcal, finish } = row;
  const protein = meal.total?.protein_g;
  const described = meal.source === 'manual-entry' && !meal.imageStored;
  const art = useSavedMealIllustration(described && meal.illustrationRequested ? meal.id : null, generation);
  const illustration = art?.url || (described && illustrated ? mealIllustration(meal.description) : undefined);
  const image = photo || illustration;
  const amount = remainingKcal !== null ? `~${kcal(remainingKcal)} kcal left`
    : row.kcal === null ? (meal.nutritionEstimateStatus==='pending' ? 'Estimating calories' : 'Calories needed') : 'Burn estimate unavailable';
  return <li><details className="cc-meal-clock-entry">
    <summary className="cc-meal-clock-row">
      <span className="cc-meal-clock-photo">
        {image ? <img src={image} alt={photo ? '' : art?.url ? 'AI meal illustration' : 'Meal illustration'} width="40" height="40" loading="lazy" decoding="async"/> : <Utensils size={17} aria-hidden="true"/>}
      </span>
      <span className="cc-meal-clock-detail">
        <strong>{meal.sameMealAs && 'Another course · '}{meal.description || 'Logged meal'}</strong>
        <span className="cc-meal-clock-meta"><time dateTime={meal.consumedAt ?? undefined}>{mealTimeLabel(meal.consumedAt, false)}</time> · {amount}</span>
        {remainingKcal !== null && row.kcal !== null && row.kcal > 0 && <span className="cc-meal-clock-track" aria-hidden="true"><span style={{ backgroundColor: mealDialColor(meal.id), width: Math.min(100, remainingKcal / row.kcal * 100) + '%' }}/></span>}
      </span>
      <ChevronDown className="cc-meal-clock-arrow" size={15} aria-hidden="true"/>
    </summary>
    <div className="cc-meal-clock-entry-body">
      <p>{finish ? (finish.clipped ? `Leaves the 16-hour view in ${clockDuration(finish.inMs)}.` : `About ${clockDuration(finish.inMs)} to zero at the current baseline.`)
        : meal.nutritionEstimateStatus==='pending' ? 'The meter starts when your calorie estimate is ready.' : row.kcal === null ? 'A calorie estimate is needed to start this meter.' : 'More burn data is needed to estimate a finish time.'}</p>
      {image && !photo && <p>{art?.url ? 'AI meal illustration' : 'Meal illustration'}</p>}
      {showProtein && typeof protein === 'number' && Number.isFinite(protein) && protein >= 0 && <p>{Math.round(protein * 10) / 10} g protein logged</p>}
      {row.kcal !== null && <p>{remainingKcal !== null ? `${kcal(remainingKcal)} of ${kcal(row.kcal)} kcal remaining` : `${kcal(row.kcal)} kcal logged`} · eaten {elapsedLabel(now - row.at)} ago</p>}
      <button type="button" className="cc-text-button cc-meal-clock-more" onClick={event => onOpenMeal(meal.id, event.currentTarget)}>
        {described && row.kcal === null && !meal.nutritionEstimateStatus ? 'Estimate nutrition' : 'View meal details'} <ChevronRight size={14} aria-hidden="true"/>
      </button>
    </div>
  </details></li>;
}

export function MealEnergyClock({ clock, now, onOpenMeal, onOpenHistory, activity, historyComplete, timeMissing, initiallyExpanded = false, compact = false }: {
  clock: ClockEstimate;
  now: number;
  onOpenMeal: (mealId: string, trigger: HTMLButtonElement) => void;
  onOpenHistory: (day: string) => void;
  historyComplete: boolean;
  timeMissing: boolean;
  initiallyExpanded?: boolean;
  compact?: boolean;
  activity: {
    restingSource: 'scale' | 'weight' | null;
    walkingStatus: 'available' | 'unavailable';
    workoutStatus: 'available' | 'unavailable';
    loading: boolean;
  };
}) {
  const heading = useId();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const { generation } = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const illustrated = useLab('meal-illustrations');
  const visible = expanded ? clock.rows.slice(-limit).reverse() : [];
  const photoIds = visible.filter(({ meal }) => meal.imageStored).map(({ meal }) => meal.id);
  const photos = useMealThumbnails(photoIds, true, 'meal-energy-clock');
  const balance = clock.remainingKcal;
  const unknownMeals = clock.rows.filter(row => row.kcal === null).length;
  const showBalance = balance !== null && clock.recentMealCount > 0 && (balance > 0 || historyComplete);
  const olderMeal = clock.recentMealCount === 0 ? clock.lastOutsideView : null;
  const olderDay = olderMeal?.consumedAt && nutritionDay(olderMeal.consumedAt);
  let emptyMessage = 'No meals with a saved eating time in the last 16 hours.';
  if (!historyComplete || clock.partial) emptyMessage = 'No active meals in the available entries.';
  else if (clock.recentMealCount > 0) emptyMessage = 'Estimated burn has covered the logged calories from these meals.';

  const knownKcal = clock.rows.reduce((sum, row) => sum + (row.remainingKcal === null ? 0 : row.kcal ?? 0), 0);
  const partial = !historyComplete || clock.partial;
  const eta = clock.finish;
  let headline = emptyMessage;
  if (showBalance) {
    const prefix = partial ? 'Known balance' : 'Balance';
    headline = eta ? (eta.clipped ? `View clears in ${clockDuration(eta.inMs)}` : `~${clockDuration(eta.inMs)} to zero`)
      : balance === 0 ? 'Estimated balance at zero' : 'Finish time unavailable';
    if (partial && eta) headline = eta.clipped ? `Known entries clear in ${clockDuration(eta.inMs)}` : `Known balance · ~${clockDuration(eta.inMs)} left`;
    if (balance > 0) headline += ` · ${kcal(balance)} kcal`;
    else if (partial) headline = `${prefix} at zero`;
  } else if (clock.rows.length) headline = unknownMeals ? 'Calories needed' : 'Burn estimate unavailable';

  return <section id="meal-energy-clock" tabIndex={-1} className="cc-card cc-meal-clock" aria-labelledby={heading}>
    <details className="cc-meal-clock-disclosure" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="cc-meal-clock-heading">
        <ClockMeter fraction={knownKcal && balance !== null ? balance / knownKcal : 0}/>
        <span className="cc-meal-clock-detail"><strong id={heading}>{compact ? 'Meal details' : 'Meal energy clock'}</strong>{!compact && <span>{headline}</span>}</span>
        <ChevronDown className="cc-meal-clock-arrow" size={17} aria-hidden="true"/>
      </summary>
      {expanded && <div className="cc-meal-clock-expanded">
        {compact && !clock.rows.length && <p className="cc-meal-clock-note">{headline}</p>}
        <p className="cc-meal-clock-note">Last 16 hours{unknownMeals > 0 && ` · ${unknownMeals} ${unknownMeals === 1 ? 'meal needs' : 'meals need'} calories`}</p>
        {visible.length > 0 && <ul className="cc-meal-clock-list">
          {visible.map(row => <MealRow key={row.meal.id} row={row} now={now} photo={photos.get(row.meal.id)} generation={generation} illustrated={illustrated} onOpenMeal={onOpenMeal} showProtein={compact}/>)}
        </ul>}
        {olderMeal && olderDay && <div className="cc-meal-clock-note">
          <p>{olderMeal.description || 'Logged meal'} · Outside the 16-hour view</p>
          <button type="button" className="cc-text-button cc-meal-clock-more" onClick={() => onOpenHistory(olderDay)}>View meal in food history</button>
        </div>}
        {clock.rows.length > limit && <button type="button" className="cc-text-button cc-meal-clock-more" onClick={() => setLimit(current => current + PAGE_SIZE)}>Show more meals ({clock.rows.length - limit})</button>}
        {activity.loading && <p className="cc-meal-clock-note" role="status">Checking activity estimates…</p>}
        {!activity.loading && clock.baseline === 'unavailable' && clock.rows.length > 0 && <p className="cc-meal-clock-note">Add a daily expenditure estimate in Food settings to start the meters.</p>}
        {timeMissing && <p className="cc-meal-clock-note">Meals without a saved eating time are excluded from the clock.</p>}
        {!historyComplete && <p className="cc-meal-clock-note">Based on the meals loaded so far.</p>}
        {historyComplete && !timeMissing && clock.partial && !unknownMeals && clock.baseline !== 'unavailable' && <p className="cc-meal-clock-note">Partial estimate · some burn data is missing.</p>}
        <details className="cc-meal-clock-method">
          <summary>How the clock works</summary>
          <p>A finish time projects the current baseline without additional meals or activity. New walking or workout records can bring it forward. A meal that reaches the 16-hour cutoff leaves the view with any remaining balance.</p>
          <p>Estimated burn is shared equally among active food entries. A separately timed course joins at its own logged time. When an entry reaches zero, its share goes to the others.</p>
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
        </div>}
    </details>
  </section>;
}
