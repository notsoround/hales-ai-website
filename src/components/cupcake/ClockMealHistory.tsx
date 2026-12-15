import { useId, useMemo, useState } from 'react';
import { ChevronRight, Moon, Utensils } from 'lucide-react';
import { canReplayIntake, clockMealDays, eatenAt, replayMealEnergy, type ClockMealDay } from './clockMealHistory.ts';
import { clockKcal, mealDialColor } from './mealClockDial';
import { durationLabel } from './noir/dialReadings';
import {
  addDays, countMealGroups, dayLabel, mealTimeLabel, nutritionDay, nutritionDayStart, settingsForDay,
  type NutritionHistory, type NutritionSettings,
} from './nutritionModel';
import './clock-meal-history.css';

type HistoryProps = {
  start: string; end: string; history: NutritionHistory; settings?: NutritionSettings;
  onPickDay: (date: string) => void;
  onOpenMeal: (id: string, trigger: HTMLElement) => void;
};

const mealCount = (n: number) => n === 1 ? '1 meal' : n + ' meals';
const shortDay = (date: string) => dayLabel(date, { month: 'short', day: 'numeric' });
const dayTotal = (day: ClockMealDay) => day.calories === null ? day.count ? 'Unestimated' : 'No log'
  : clockKcal(day.calories) + (day.complete ? ' kcal' : ' kcal · partial');

// One native touch and keyboard control spans the whole chart. Long ranges preserve every date.
function Bars({ values, selected, label, text, onChange }: {
  values: (number | null)[]; selected: number; label: string; text: string; onChange: (index: number) => void;
}) {
  const max = Math.max(1, ...values.map(v => v ?? 0));
  return <div className="cc-past-bars" data-dense={values.length > 40}>
    {values.map((value, i) => <span key={i} data-selected={selected === i} aria-hidden="true">
      <i style={{ height: value === null ? 0 : Math.max(4, value / max * 100) + '%' }} />
    </span>)}
    <input aria-label={label} aria-valuetext={text} type="range" min={0} max={values.length - 1}
      value={selected} onChange={event => onChange(event.currentTarget.valueAsNumber)} />
  </div>;
}

function DayPicker({ days, onPickDay }: { days: ClockMealDay[]; onPickDay: HistoryProps['onPickDay'] }) {
  const [picked, setPicked] = useState<number | null>(null);
  const selected = picked ?? Math.max(0, days.map(d => d.count > 0).lastIndexOf(true));
  const day = days[selected];
  const label = dayLabel(day.date, {weekday: 'short', month:'short', day:'numeric'});
  return <>
    <Bars values={days.map(d => d.calories)} selected={selected} onChange={setPicked}
      label="Explore daily calories" text={label + ' · ' + dayTotal(day)} />
    <div className="cc-past-axis" aria-hidden="true">
      <span>{shortDay(days[0].date)}</span><span>Slide to explore</span><span>{shortDay(days[days.length - 1].date)}</span>
    </div>
    <button type="button" className="cc-past-row" onClick={() => onPickDay(day.date)}>
      <span><strong>{label}</strong>{day.count > 0 && <small>{mealCount(day.count)}</small>}</span>
      <b>{dayTotal(day)}</b><ChevronRight size={16} aria-hidden="true" />
    </button>
  </>;
}

function Replay({ day, history, settings }: Pick<HistoryProps, 'history'|'settings'> & { day: ClockMealDay }) {
  const [picked, setPicked] = useState<number | null>(null);
  const start = useMemo(() => nutritionDayStart(day.date), [day.date]);
  // Each bar covers one real hour. The local spring and autumn transitions produce 23 and 25 bars.
  const values = useMemo(() => {
    const hours = (nutritionDayStart(addDays(day.date, 1)) - start) / 3_600_000;
    const buckets = Array<number | null>(hours).fill(null);
    for (const meal of day.meals) {
      const hour = Math.floor((eatenAt(meal)! - start) / 3_600_000);
      buckets[hour] = (buckets[hour] ?? 0) + meal.total!.calories!;
    }
    return buckets;
  }, [day, start]);
  const selected = picked ?? Math.floor((eatenAt(day.meals[day.meals.length - 1])! - start) / 3_600_000);
  const at = start + (selected + 1) * 3_600_000 - 1;
  const snapshot = useMemo(() => replayMealEnergy(history, day, at, settings), [history, day, at, settings]);
  if (!snapshot) return null;
  const time = mealTimeLabel(new Date(at).toISOString(), false);
  const logged = clockKcal(snapshot.calories) + (day.complete ? ' kcal logged' : ' known kcal logged');
  return <>
    <div className="cc-past-axis" aria-hidden="true"><span>Hourly intake</span><span>Slide to replay</span></div>
    <Bars values={values} selected={selected} label="Replay hourly meal energy" text={time + ' · ' + logged} onChange={setPicked}/>
    <div className="cc-past-axis"><span>Replay · {time}</span><span>{logged}</span></div>
    {!day.complete && <small className="cc-past-burn">Partial log · remaining energy unavailable</small>}
    {snapshot.remaining !== null && <small className="cc-past-burn">
      ~{clockKcal(snapshot.remaining)} kcal left in the 16 h view · saved daily burn estimate
    </small>}
  </>;
}

export function ClockMealHistory({ start, end, history, settings, onOpenMeal, onPickDay }: HistoryProps) {
  const heading = useId();
  const days = useMemo(() => clockMealDays(history, start, end), [history, start, end]);
  const meals = days.flatMap(d => d.meals);
  const single = days.length === 1;
  const known = days.filter(d => d.calories !== null);
  const total = known.reduce((sum, day) => sum + day.calories!, 0);
  const gaps = days.flatMap(d => d.fastingMinutes === null ? [] : [d.fastingMinutes]);
  const target = single && settings ? settingsForDay(settings, start)?.calorieTarget : null;
  if (!meals.length) return null;
  return <section key={start + end} className="cc-past-energy cc-card" aria-labelledby={heading}>
    <header><h2 id={heading}><Utensils size={16} aria-hidden="true" />Meal energy</h2>
      <small>{mealCount(countMealGroups(meals))}</small></header>
    {known.length > 0 && <div className="cc-past-total">
      <strong>{clockKcal(total)}</strong> kcal logged
      {days.some(d => (d.count || history.pendingByDay?.[d.date]) && !d.complete) && <small>Partial</small>}
    </div>}
    <div className="cc-past-notes">
      {!single && <span>{days.filter(d => d.count).length} of {days.length} days logged</span>}
      {target != null && target > 0 && <span>{clockKcal(target)} kcal target</span>}
      {single && days[0].protein !== null && <span>{Math.round(days[0].protein)} g protein</span>}
      {gaps.length > 0 && <span><Moon size={13} aria-hidden="true" />{durationLabel(gaps.reduce((a,b) => a + b, 0) / gaps.length)}
        {single ? ' overnight gap' : ' avg gap · ' + gaps.length + (gaps.length === 1 ? ' night' : ' nights')}</span>}
    </div>
    {single ? <>
      {start < nutritionDay() && canReplayIntake(days[0]) &&
        <Replay day={days[0]} history={history} settings={settings}/>}
      {meals.map(meal => {
        const energy = meal.total?.calories;
        const knownEnergy = typeof energy === 'number' && Number.isFinite(energy) && energy >= 0;
        return <button type="button" key={meal.id} className="cc-past-row" onClick={event => onOpenMeal(meal.id, event.currentTarget)}>
          <span><strong>{meal.mealKind === 'snack' ? 'Snack · ' : meal.sameMealAs && 'Another course · '}{meal.description || 'Logged meal'}</strong>
            <small><i style={{ background: mealDialColor(meal.id) }} />{eatenAt(meal) === null ? 'Time unknown' : mealTimeLabel(meal.consumedAt, false)}</small></span>
          <b>{knownEnergy ? clockKcal(energy) + ' kcal' : meal.nutritionEstimateStatus === 'pending' ? 'Estimating' : 'No estimate'}</b>
          <ChevronRight size={16} aria-hidden="true" />
        </button>;
      })}
    </> : <DayPicker days={days} onPickDay={onPickDay}/>}
  </section>;
}
