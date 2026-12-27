import { useState } from 'react';
import { ChevronDown, CheckCircle2, MoonStar, Sparkles, Utensils } from 'lucide-react';
import { rhythmTime, type MealTimer, type DayBalance } from '../mealRhythm';
import { writeSteadyMeals } from '../todayGuidancePreference';
import './meal-rhythm.css';

type Props = {
  steady: boolean; timer: MealTimer; energy: DayBalance; now: number; hours: number;
  pace: number | null; credit: { progress: number; hours: number } | null; balanceIssue: string | null; planIssue: string | null;
  onSelect: (metric: 'cal' | 'fast') => void; onEstimate: () => void; onSchedule?: () => void;
};

function energyLabel(energy: DayBalance) {
  if (energy?.balance == null) return null;
  if (energy.balance === 0) return 'About even so far';
  return Math.abs(energy.balance).toLocaleString('en-US') + ' kcal estimated ' + energy.direction;
}

function paceMessage(energy: DayBalance, onPace: boolean) {
  if (!energy) return 'Checking your food log…';
  if (energy.empty) return 'No meals logged today';
  if (energy.issue) return 'Waiting for a complete log';
  if (energy.targetLeft === null) return 'Meals today';
  if (energy.targetLeft === 0) return 'Daily target met';
  if (onPace) return 'Right on pace';
  const left = Math.abs(energy.targetLeft).toLocaleString('en-US');
  return left + (energy.targetLeft > 0 ? ' kcal left today' : ' kcal over target');
}

export function MealRhythm({steady,timer,energy,now,hours,pace,credit,balanceIssue,planIssue,onSelect,onEstimate,onSchedule}: Props) {
  const [saveFailed, setSaveFailed] = useState(false);
  const select = (regular: boolean) => {
    const saved = writeSteadyMeals(regular);
    setSaveFailed(!saved);
    if (saved) onSelect(regular ? 'cal' : 'fast');
  };
  const phase = steady ? 'steady' : planIssue ? 'paused' : timer.phase;
  const reached = phase === 'reached';
  const goal = timer.end !== null ? rhythmTime(timer.end, now) : null;
  const balance = energyLabel(energy);
  const onPace = pace !== null && pace >= -0.2 && pace <= 0.12 && energy?.targetLeft != null && energy.targetLeft >= 0;
  const paceLabel = balanceIssue ?? paceMessage(energy, onPace);
  const heading = steady ? paceLabel : planIssue ?? timer.reason ?? (reached ? 'Nice work! ' + hours + ' h logged' : hours + ' h at ' + goal);
  const crossover = energy?.crossing != null ? 'Even around ' + rhythmTime(energy.crossing, now) + ' if intake stays here' : null;
  const steadyNote = balanceIssue ? 'Balance paused' : crossover ?? balance ??
    (energy?.empty ? 'Your next meal starts today’s total' : energy?.issue ??
      (energy?.hasBurn === false ? 'Set up your burn estimate' : 'Based on logged meals'));
  const note = steady ? steadyNote : reached ? 'Goal reached at ' + goal : planIssue || timer.reason ? 'Time since your last logged meal'
    : phase === 'near' ? 'In the final hour' : 'From your last logged meal';
  const positive = reached || (steady && (onPace || energy?.targetLeft === 0));
  const Icon = reached ? Sparkles : positive ? CheckCircle2 : steady ? Utensils : MoonStar;
  return <section className="nx-rhythm" aria-label="Meal timing" data-phase={phase} data-positive={positive || undefined}>
    <div className="nx-rhythm-switch" role="group" aria-label="Today’s meal focus">
      <button type="button" aria-pressed={steady} onClick={() => select(true)}><Utensils size={15} aria-hidden="true"/>Steady meals</button>
      <button type="button" aria-pressed={!steady} onClick={() => select(false)}><MoonStar size={16} aria-hidden="true"/>Fasting</button>
    </div>
    {saveFailed && <p role="alert">Couldn’t save your choice on this device.</p>}
    <details>
      <summary>
        <Icon className="nx-rhythm-mark" size={19} aria-hidden="true"/>
        <span><strong aria-live="polite">{heading}</strong><small data-deficit={steady && energy?.direction === 'deficit' || undefined}>{note}</small>
          {!steady && !planIssue && balance && <small data-deficit={energy?.direction === 'deficit' || undefined}>{crossover ?? balance}</small>}
        </span>
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      <div className="nx-rhythm-body">
        {!steady && <>
          {timer.start !== null && <p>Last logged meal · {rhythmTime(timer.start, now)}</p>}
          <p>New meals and snacks reset this timer. The goal measures elapsed time. It can’t tell when your body changes fuel sources.</p>
          {credit && !planIssue && timer.end !== null &&
            <p>Clock · {Math.floor(credit.progress * 100)}% of overnight timing credit. Credit stops at {credit.hours} h.</p>}
          {onSchedule ? <button type="button" onClick={onSchedule}>Edit fasting schedule</button>
            : <p>To change the duration, turn on Weekly fasting schedule in Settings → Labs.</p>}
        </>}
        {steady && energy?.targetLeft != null && <p>The dial marker shows how your daily target would spread evenly from morning to evening.</p>}
        {crossover && balance && <b data-deficit={energy?.direction === 'deficit' || undefined}>{balance}</b>}
        {energy?.crossing != null && <p>If intake stays the same, estimated burn catches up around <b>{rhythmTime(energy.crossing, now)}</b>.</p>}
        {energy?.hasBurn === false ? <>
          <p>Your food target is separate from the calories you use. Add a daily burn estimate to see your balance.</p>
          <button type="button" onClick={onEstimate}>Estimate daily burn</button>
        </> : energy?.hasBurn && <p>Balance compares logged meals with estimated burn since midnight. Burn accrues evenly and includes usual activity. Missing food changes the result.</p>}
        <small>This view is saved for your account on this device.</small>
      </div>
    </details>
  </section>;
}
