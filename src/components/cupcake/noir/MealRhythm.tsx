import { useState } from 'react';
import { ChevronDown, CheckCircle2, MoonStar, Sparkles, Utensils } from 'lucide-react';
import { rhythmTime, type MealTimer, type DayBalance } from '../mealRhythm';
import { NUTRITION_TIME_ZONE } from '../nutritionModel';
import { cue } from '../feedback';
import './meal-rhythm.css';

const shortDate = new Intl.DateTimeFormat('en-US', { timeZone: NUTRITION_TIME_ZONE, month:'short', day:'numeric' });
const shortTime = new Intl.DateTimeFormat('en-US', { timeZone: NUTRITION_TIME_ZONE, hour:'numeric', minute:'2-digit' });

type Props = {
  steady: boolean; saveSteady:(steady:boolean)=>Promise<boolean>; loading:boolean; timer: MealTimer; energy: DayBalance; now: number; hours: number;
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

export function MealRhythm({steady,saveSteady,loading,timer,energy,now,hours,pace,credit,balanceIssue,planIssue,onSelect,onEstimate,onSchedule}: Props) {
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving,setSaving] = useState(false);
  const select = async (regular: boolean) => {
    if (loading || saving) return;
    setSaving(true);
    const saved = await saveSteady(regular);
    setSaving(false);
    setSaveFailed(!saved);
    if (saved) {
      if (regular !== steady) cue('tap');
      onSelect(regular ? 'cal' : 'fast');
    }
  };
  const phase = steady ? 'steady' : planIssue ? 'paused' : timer.phase;
  const reached = phase === 'reached';
  const interval = !steady && !planIssue && timer.end !== null && timer.start !== null
    ? { date:shortDate.format(timer.start), start:shortTime.format(timer.start), end:rhythmTime(timer.end, now),
        position:Math.max(0, Math.min(1, (now - timer.start) / (timer.end - timer.start))) }
    : null;
  const balance = energyLabel(energy);
  const onPace = pace !== null && pace >= -0.2 && pace <= 0.12 && energy?.targetLeft != null && energy.targetLeft >= 0;
  const paceLabel = balanceIssue ?? paceMessage(energy, onPace);
  const heading = steady ? paceLabel : planIssue ?? timer.reason;
  const crossover = energy?.crossing != null ? 'Even around ' + rhythmTime(energy.crossing, now) + ' if intake stays here' : null;
  const steadyNote = balanceIssue ? 'Balance paused' : crossover ?? balance ??
    (energy?.empty ? 'Your next meal starts today’s total' : energy?.issue ??
      (energy?.hasBurn === false ? 'Set up your burn estimate' : 'Based on logged meals'));
  const note = steady ? steadyNote : 'Time since your last logged meal';
  const positive = reached || (steady && (onPace || energy?.targetLeft === 0));
  const Icon = positive ? CheckCircle2 : steady ? Utensils : MoonStar;
  return <section className="nx-rhythm" aria-label="Meal timing" data-phase={phase} data-positive={positive || undefined}>
    <div className="nx-rhythm-switch" role="group" aria-label="Today’s meal focus">
      <button type="button" aria-pressed={steady} disabled={loading || saving} onClick={() => void select(true)}><Utensils size={15} aria-hidden="true"/>Steady meals</button>
      <button type="button" aria-pressed={!steady} disabled={loading || saving} onClick={() => void select(false)}><MoonStar size={16} aria-hidden="true"/>Fasting</button>
    </div>
    {saveFailed && <p role="alert">Couldn’t confirm your choice. Check the selected mode and try again.</p>}
    <details>
      <summary data-interval={interval ? true : undefined}>
        {interval ? <>
          <span className="nx-rhythm-span">
            <span><small>Last meal · {interval.date}</small><strong>{interval.start}</strong></span>
            <span aria-hidden="true" className="nx-rhythm-line">
              <span style={{ width: (100 * interval.position) + '%' }} />
            </span>
            <span aria-live="polite">
              <small>{reached && <Sparkles size={13} className="nx-rhythm-mark" aria-hidden="true"/>}
                {hours} h {reached ? 'done!' : 'goal'}</small>
              <strong>{interval.end}</strong>
            </span>
          </span>
          {balance && <small className="nx-rhythm-energy" data-deficit={energy?.direction === 'deficit' || undefined}>{crossover ?? balance}</small>}
        </> : <>
          <Icon className="nx-rhythm-mark" size={19} aria-hidden="true"/>
          <span><strong aria-live="polite">{heading}</strong><small data-deficit={steady && energy?.direction === 'deficit' || undefined}>{note}</small></span>
        </>}
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      <div className="nx-rhythm-body">
        <p>Your focus follows your account. Switching changes this view only. Clock still counts overnight gaps in either mode.</p>
        {!steady && <>
          {reached && <p><strong>How do you feel?</strong> Hungry, or is it your usual mealtime? You’ve met your goal. Eat when you’re ready.</p>}
          {!interval && timer.start !== null && <p>Last logged meal · {rhythmTime(timer.start, now)}</p>}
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
