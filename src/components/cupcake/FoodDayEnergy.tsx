import { ChevronDown } from 'lucide-react';
import type { NutritionDay, NutritionHistory } from './nutritionModel';
import { foodDayEnergy } from './foodDayEnergyModel';
import './food-day-energy.css';

const kcal = (value: number) => Math.round(Math.abs(value)).toLocaleString('en-US');

export function FoodDayEnergy({ day, now, history }: { day: NutritionDay; now: Date; history: NutritionHistory }) {
  const reading = foodDayEnergy(day, history, now);
  const { balance, direction, plannedDeficit, targetLeft } = reading;
  const intake = reading.recorded === null ? 'No calorie total' : `${kcal(reading.recorded)} kcal logged`;
  const dailyTarget = day.target === null ? null : `${kcal(day.target)} kcal target`;
  const status = balance === null ? 'Unavailable' : balance === 0 ? 'Even' : `${kcal(balance)} kcal ${direction}`;
  return <details className="cc-food-day-energy" data-balance={direction}>
    <summary>
      <span className="cc-food-day-energy-heading">
        <span>Estimated balance{reading.today ? ' so far' : ''}</span>
        <strong>{status}</strong><ChevronDown size={16} aria-hidden="true"/>
      </span>
      <small>{intake}{reading.recorded !== null && (day.partial || !history.complete || history.pendingCount > 0 || history.undatedLoggedCount > 0) ? ' (partial)' : ''}{dailyTarget && <> · {dailyTarget}</>}</small>
      {reading.targetFraction !== null && <span className="cc-food-day-energy-track" aria-hidden="true"><i style={{ width: `${reading.targetFraction * 100}%` }}/></span>}
    </summary>
    <div className="cc-food-day-energy-detail">
      {reading.issue && <p>{reading.issue}</p>}
      {day.expenditure !== null && day.elapsedFraction > 0 && <p><strong>{kcal(day.expenditure)} kcal</strong> estimated burn {reading.today ? 'since midnight' : 'for this day'}.</p>}
      {day.expenditure === null && <p>Set estimated daily expenditure in <strong>Targets &amp; estimates</strong> to enable energy balance for this date.</p>}
      {targetLeft !== null && <p>{targetLeft === 0 ? 'Logged intake equals your daily target.' : <><strong>{kcal(targetLeft)} kcal</strong> {targetLeft > 0 ? 'under' : 'over'} your full-day intake target.</>}</p>}
      {plannedDeficit !== null && <p>Eating to your daily target {plannedDeficit === 0 ? 'would match estimated maintenance.' : <>would give an estimated <strong>{kcal(plannedDeficit)} kcal {plannedDeficit > 0 ? 'deficit' : 'surplus'}</strong> at day’s end.</>}</p>}
      <p>Balance compares logged food with your saved daily burn estimate. Estimated burn accrues evenly through the day and includes usual activity. Unlogged food can change the result.</p>
    </div>
  </details>;
}
