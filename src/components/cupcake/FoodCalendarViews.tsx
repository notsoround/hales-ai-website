import type { RefObject } from 'react';
import { ChevronRight } from 'lucide-react';
import { outsideMealClockView } from './mealEnergyClock';
import { mealDialColor } from './mealClockDial';
import { dayLabel, elapsedLabel, loggedMeals, mealGroupKey, mealTimeLabel, NUTRITION_TIME_ZONE, periodNutrition, signedCalories, type FoodHistoryMeal, type NutritionDay } from './nutritionModel';
import './food-calendar.css';

const shortTime = new Intl.DateTimeFormat('en-US', { timeZone: NUTRITION_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function mealTitle(description: string) {
  const first = description.trim().split(/(?:\n|(?<=[.!?])\s)/, 1)[0] || 'Logged meal';
  return first.length <= 58 ? first : first.slice(0, 56).replace(/\s+\S*$/, '') + '…';
}

export function FoodDayTimeline({ day, historyMeals, now, clockEnabled, timelineRef, onOpenMeal }: {
  day: NutritionDay; historyMeals: FoodHistoryMeal[]; now: Date; clockEnabled: boolean;
  timelineRef: RefObject<HTMLDivElement>; onOpenMeal: (id: string) => void;
}) {
  const ordered = loggedMeals(historyMeals);
  const priorById = new Map(ordered.map((meal, i) => [meal.id, ordered[i - 1]]));
  const timing = day.meals.map(meal => {
    const prior = priorById.get(meal.id);
    const gap = prior?.consumedAt && meal.consumedAt && mealGroupKey(prior) !== mealGroupKey(meal) ? Date.parse(meal.consumedAt) - Date.parse(prior.consumedAt) : 0;
    const outside = clockEnabled && outsideMealClockView(meal, now.getTime());
    return { meal, prior, gap, outside };
  }).filter(row => row.gap > 0 || row.outside);
  return <div className="cc-nutrition-timeline cc-food-day" ref={timelineRef} tabIndex={-1} aria-label="Meals and timing">
    <div className="cc-nutrition-heading"><h3>Meals</h3><span>{day.mealCount} logged</span></div>
    {!day.meals.length && <p className="cc-nutrition-empty">No meals logged on this date.</p>}
    {day.meals.map(meal => {
      const kcal = meal.total?.calories;
      const hasCalories = typeof kcal === 'number' && Number.isFinite(kcal) && kcal >= 0;
      const timestamp = Date.parse(meal.consumedAt || '');
      return <div key={meal.id} className="cc-nutrition-timeline-item">
        <button className="cc-food-day-row" type="button" onClick={() => onOpenMeal(meal.id)}>
          <i aria-hidden="true" style={{ backgroundColor: mealDialColor(mealGroupKey(meal)) }}/>
          <time dateTime={Number.isFinite(timestamp) ? meal.consumedAt! : undefined}>{Number.isFinite(timestamp) ? shortTime.format(timestamp) : 'No time'}</time>
          <span className="cc-food-day-title">{meal.mealKind === 'snack' ? 'Snack · ' : meal.sameMealAs && 'Another course · '}{mealTitle(meal.description)}</span>
          <span className="cc-food-day-kcal">{hasCalories ? <>{meal.totalIsPartial && <abbr title="Partial estimate">~</abbr>}{Math.round(kcal).toLocaleString()} <small>kcal</small></> : <><span aria-hidden="true">—</span><span className="cc-food-sr">Calories unknown</span></>}</span>
          <ChevronRight size={15} aria-hidden="true"/>
        </button>
      </div>;
    })}
    {timing.length > 0 && <details className="cc-nutrition-method cc-food-timing"><summary>Meal timing</summary><ul>{timing.map(({meal, prior, gap, outside}) =>
      <li key={meal.id}><strong>{mealTitle(meal.description)}</strong>{gap > 0 && <span>{elapsedLabel(gap)} since the previous meal · {mealTimeLabel(prior?.consumedAt)}</span>}{outside && <span>Outside the 16-hour view</span>}</li>
    )}</ul></details>}
  </div>;
}

export function FoodCalendarGrid({ days, scale, today, onChooseDay }: {
  days: NutritionDay[]; scale: 'week' | 'month'; today: string; onChooseDay: (day: string) => void;
}) {
  const inset = scale === 'month' ? (new Date(days[0].day + 'T12:00:00Z').getUTCDay() + 6) % 7 : 0;
  const maxCalories = Math.max(1, ...days.map(day => day.calories));
  const partial = days.some(day => day.partial && day.knownCalorieCount > 0);
  return <div className="cc-food-calendar-block">
    <div className={'cc-food-calendar-grid cc-nutrition-' + scale} aria-label={scale === 'week' ? 'Weekly food calendar' : 'Monthly food calendar'} role="group">
      {weekdays.map(weekday => <span key={weekday} aria-hidden="true" className="cc-nutrition-weekday">{weekday}</span>)}
      {Array.from({ length: inset }, (_, i) => <span key={'blank-' + i} aria-hidden="true"/>)}
      {days.map(day => {
        const count = day.mealCount;
        const known = day.knownCalorieCount > 0;
        const upcoming = day.day > today;
        const value = Math.round(day.calories);
        const details = upcoming ? 'upcoming' : !count ? 'no meals logged' : [
          count + (count === 1 ? ' meal' : ' meals'), known ? value.toLocaleString() + ' kcal' : 'calories unknown', day.partial ? 'partial estimate' : ''
        ].filter(Boolean).join(', ');
        return <button key={day.day} type="button" disabled={upcoming} aria-current={day.day === today ? 'date' : undefined}
          className={day.day === today ? 'is-today' : undefined} data-logged={count > 0 || undefined} aria-label={dayLabel(day.day) + ', ' + details} onClick={() => onChooseDay(day.day)}>
          <span className="cc-food-calendar-date">{Number(day.day.slice(-2))}</span>
          <span className="cc-food-calendar-value">{upcoming ? '' : known ? (day.partial ? '~' : '') + compactNumber.format(value) : count ? '•' : '—'}</span>
          {scale === 'week' && <span className="cc-food-calendar-bar" aria-hidden="true">{known && value > 0 && <i style={{ width: Math.max(3, day.calories / maxCalories * 100) + '%' }}/>}</span>}
        </button>;
      })}
    </div>
    <p className="cc-food-calendar-key"><span>Kcal</span> · — No log{partial && ' · ~ Partial'}{days.some(d => d.meals.length && !d.knownCalorieCount) && ' · • Calories unknown'}</p>
  </div>;
}

export function FoodPeriodSummary({ totals, ready }: { totals: ReturnType<typeof periodNutrition>; ready: boolean }) {
  const comparison = ready && totals.balance !== null;
  const target = ready && totals.mealCount > 0 && totals.daysWithLogs === totals.elapsedDays && !totals.partial ? totals.target : null;
  return <div className="cc-food-period-summary">
    <div className="cc-food-period-line"><strong>{totals.knownCalorieCount ? Math.round(totals.calories).toLocaleString() : '—'} <small>{totals.partial ? 'known kcal' : 'kcal logged'}</small></strong>
      <span>{totals.daysWithLogs} of {totals.elapsedDays} days logged</span></div>
    <details className="cc-nutrition-method"><summary>Period details</summary>
      <p>{totals.mealCount} logged {totals.mealCount === 1 ? 'meal' : 'meals'}. Coverage counts days through today with at least one saved meal.</p>
      {target !== null && <p>{signedCalories(totals.calories - target)} kcal vs the {Math.round(target).toLocaleString()} kcal intake target.</p>}
      <p>Estimated energy balance · {comparison ? signedCalories(totals.balance!) + ' kcal' : !ready ? 'Unavailable while the food history is incomplete.' : totals.expenditure === null ? 'Set daily expenditure for this period to compare.' : totals.daysWithLogs < totals.elapsedDays ? 'Some days have no logged intake.' : 'Some calories are unknown.'}</p>
    </details>
  </div>;
}
