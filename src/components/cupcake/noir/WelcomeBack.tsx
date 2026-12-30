import { useEffect, useState, type MouseEventHandler } from 'react';
import { useLab } from '../labsFlags';
import { addDays, nutritionDay } from '../nutritionModel';
import { centralMidnight } from '../weightApi';
import { DailyRecap } from './DailyRecap';
import './welcome-back.css';

export type TodayRecapSnapshot = {
  day: string;
  lastMealAt: number | null;
  mealsToday: number | null;
  loggedCalories: number | null;
  weightAt: number | null;
  weightWeekChange: number | null;
  weightAvailable: boolean;
  glucoseAt: number | null;
  glucoseAvailable: boolean;
  sleepLabel: string;
  moodLabel?: string;
  photoProcessing?: boolean;
  talkMealVisible?: boolean;
  goalSuggestions?: string[];
};

export type HeaderRecap = {
  assistantName: string;
  snapshot: TodayRecapSnapshot | null;
  onCamera: (trigger: HTMLButtonElement) => void;
  onTalk: MouseEventHandler<HTMLButtonElement>;
  onWeigh: () => void;
  onOpenToday: () => void;
  talkDisabled?: boolean;
};

function recordedTime(timestamp: number) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(timestamp));
}

function Snapshot({ data }: { data: TodayRecapSnapshot }) {
  const rows = [
    ['Meals today', data.mealsToday === null ? 'Meal log unavailable' : data.mealsToday === 0 ? 'None logged' :
      `${data.mealsToday} logged${data.loggedCalories === null ? '' : ' · ' + Math.round(data.loggedCalories).toLocaleString('en-US') + ' est. kcal'}`],
    ...(data.lastMealAt === null ? [] : [['Last logged meal', recordedTime(data.lastMealAt)]]),
    ['Weight', data.weightAt !== null
      ? `${recordedTime(data.weightAt)}${data.weightWeekChange !== null ? ' · ' + (data.weightWeekChange > 0 ? '+' : '') + data.weightWeekChange.toFixed(1) + ' lb this week' : ''}`
      : data.weightAvailable ? 'No weigh-in recorded' : 'Reading unavailable'],
    ['Glucose', data.glucoseAt !== null ? recordedTime(data.glucoseAt) : data.glucoseAvailable ? 'No reading recorded' : 'Reading unavailable'],
    ['Sleep', data.sleepLabel],
    ...(data.moodLabel ? [['Sky', data.moodLabel]] : []),
  ];
  return <dl>{rows.map(([label, value]) => (
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  ))}</dl>;
}

export function TodayHeaderRecap({ recap, onAction }: { recap: HeaderRecap; onAction: () => void }) {
  const detailed = useLab('daily-recap');
  const [day, setDay] = useState(() => nutritionDay());
  useEffect(() => {
    const update = () => setDay(nutritionDay());
    const nextMidnight = Date.parse(centralMidnight(addDays(day, 1)));
    const timer = window.setTimeout(update, Math.max(0, nextMidnight - Date.now()));
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [day]);
  const snapshot = recap.snapshot?.day === day ? recap.snapshot : null;
  return <section className="nx-header-recap" aria-label="Today’s recap">
    {detailed && <DailyRecap />}
    {snapshot && (detailed
      ? <details className="nx-recap-snapshot"><summary>Current snapshot</summary><Snapshot data={snapshot} /></details>
      : <Snapshot data={snapshot} />)}
    {!snapshot && !detailed && <p>Open Today to see your current readings.</p>}
    <div className="nx-recap-actions">
      {!snapshot && !detailed && <button type="button" onClick={() => { onAction(); recap.onOpenToday(); }}>Open Today</button>}
      <button type="button" onClick={event => { onAction(); recap.onCamera(event.currentTarget); }}>Log a meal</button>
      <button type="button" onClick={() => { onAction(); recap.onWeigh(); }}>Log a weigh-in</button>
      <button type="button" aria-controls="cupcake-live-call" aria-describedby="cupcake-voice-terms" disabled={recap.talkDisabled}
        onClick={event => { onAction(); recap.onTalk(event); }}>Talk to {recap.assistantName}</button>
    </div>
  </section>;
}
