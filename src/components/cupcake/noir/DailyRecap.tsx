import { useEffect, useState } from 'react';
import { accountData } from '../accountSession';
import { dayLabel, mealTimeLabel, NUTRITION_TIME_ZONE, nutritionDay, validDay } from '../nutritionModel';
import { stepsSourceLabel } from '../stepsApi';

type RecordStatus = 'recorded' | 'no_record' | 'unavailable';
type Reading = { status: RecordStatus; source?: string };
type Entry = { description: string; at: string; calories?: number | null; minutes?: number | null; partial?: boolean; course?: boolean };
type Log = Reading & {
  recordCount: number | null; entries: Entry[]; entriesTruncated: boolean; partial: boolean;
  loggedCalories?: number | null; loggedMinutes?: number | null;
};
type Recap = {
  date: string; timezone: string; meals: Log; exercise: Log;
  steps: Reading & { count?: number; windowBasis?: string };
  sleep: Reading & { asleepMinutes?: number | null; sessionMinutes?: number | null; estimated?: boolean; reason?: string };
  weight: Reading & { pounds?: number };
};

const present = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 1 });
function duration(minutes: number) {
  const total = Math.round(minutes), hours = Math.floor(total / 60), rest = total % 60;
  return hours ? [hours + ' h', ...(rest ? [rest + ' min'] : [])].join(' ') : rest + ' min';
}

function logSummary(log: Log, meals: boolean) {
  if (log.status === 'unavailable') return 'Records unavailable';
  if (log.status === 'no_record') return meals ? 'No meals logged' : 'No exercise logged';
  const count = log.recordCount, value = meals ? log.loggedCalories : log.loggedMinutes;
  const item = meals ? 'meal' : 'workout';
  const countLabel = present(count) ? number(count) + ' ' + item + (count === 1 ? '' : 's') : 'Count unavailable';
  const amount = present(value) ? (meals ? number(value) + ' est. kcal' : duration(value)) : (meals ? 'calories unknown' : 'duration unknown');
  return countLabel + ' · ' + amount + (log.partial && present(value) ? ' (partial)' : '');
}

function summary(recap: Recap) {
  const missing = (reading: Reading) => reading.status === 'no_record' ? 'No reading logged' : 'Reading unavailable';
  const { steps, sleep, weight } = recap;
  const sources: Record<string,string> = { google_sleep_api_phone: 'Phone', ringconn: 'RingConn', apple_health: 'Apple Health', health_connect: 'Health Connect' };
  let night = sleep.reason === 'collecting' ? 'Still collecting' : missing(sleep);
  if (sleep.status === 'recorded') {
    const label = present(sleep.asleepMinutes) ? duration(sleep.asleepMinutes) + ' asleep' :
      present(sleep.sessionMinutes) ? duration(sleep.sessionMinutes) + ' session' : 'Duration unknown';
    const source = sleep.source && sources[sleep.source];
    night = [label, [source, sleep.estimated ? 'estimate' : ''].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  }
  return [
    ['Meals', logSummary(recap.meals, true)], ['Exercise', logSummary(recap.exercise, false)],
    ['Steps', steps.status === 'recorded' && present(steps.count) ? [number(steps.count), steps.source && stepsSourceLabel(steps.source), steps.windowBasis === 'trailing_24h_previous_day' ? 'rolling 24 h' : ''].filter(Boolean).join(' · ') : missing(steps)],
    ['Sleep', night], ['Weight', weight.status === 'recorded' && present(weight.pounds) ? number(weight.pounds) + ' lb' : missing(weight)],
  ];
}

function entries(recap: Recap) {
  return [...recap.meals.entries.map(entry => ({ ...entry, kind: entry.course ? 'Course' : 'Meal' })), ...recap.exercise.entries.map(entry => ({ ...entry, kind: 'Workout' }))]
    .sort((a,b) => Date.parse(a.at) - Date.parse(b.at)).map(entry => {
      const calories = present(entry.calories) ? number(entry.calories) + ' est. kcal' + (entry.partial ? ' (partial)' : '') : '';
      const amount = present(entry.minutes) ? duration(entry.minutes) : calories;
      return [mealTimeLabel(entry.at, false), entry.kind, entry.description, amount].filter(Boolean).join(' · ');
    });
}

function RecapContents({ recap }: { recap: Recap }) {
  const [message, setMessage] = useState('');
  const rows = summary(recap), events = entries(recap);
  const incomplete = recap.meals.entriesTruncated || recap.exercise.entriesTruncated;
  async function copy() {
    const text = ['Daily recap · ' + dayLabel(recap.date) + ' (Central time)', ...rows.map(([key,value]) => key + ' — ' + value),
      ...events, ...(incomplete && events.length ? ['Entry list is partial.'] : [])].join('\n');
    try { await navigator.clipboard.writeText(text); setMessage('Recap copied.'); }
    catch { setMessage('Couldn’t copy. Select the recap text to copy it.'); }
  }
  return <>
    <dl>{rows.map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    {events.length > 0 && <details><summary>Meals and workouts</summary><ul>{events.map((event,index) => <li key={index}>{event}</li>)}</ul>{incomplete && <p>Entry list is partial.</p>}</details>}
    <div className="nx-recap-actions"><button type="button" onClick={copy}>Copy recap</button><span role="status">{message}</span></div>
  </>;
}

export function DailyRecap() {
  const today = nutritionDay();
  const [date, setDate] = useState(today), [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ date: string; recap?: Recap } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    void accountData<{ recap?: Recap }>({ action: 'daily_recap', date }, controller.signal).then(({ recap }) => {
      if (!recap || recap.date !== date || recap.timezone !== NUTRITION_TIME_ZONE || !Array.isArray(recap.meals?.entries)
          || !Array.isArray(recap.exercise?.entries) || ![recap.meals, recap.exercise, recap.steps, recap.sleep, recap.weight]
            .every(item => ['no_record','unavailable','recorded'].includes(item?.status))) throw Error('Incomplete recap');
      if (!controller.signal.aborted) setResult({ date, recap });
    }).catch(() => { if (!controller.signal.aborted) setResult({ date }); });
    return () => controller.abort();
  }, [date, attempt]);
  return <section className="nx-daily-recap" aria-label="Dated health recap">
    <label>Day <span>(Central time)</span><input type="date" aria-label="Recap date" min="1970-01-01" max={today} value={date}
      onChange={event => { const day = event.target.value; if (validDay(day) && day >= '1970-01-01' && day <= today) setDate(day); }} /></label>
    {result?.date !== date ? <p role="status">Loading recap…</p> : result.recap ? <RecapContents key={date} recap={result.recap} /> :
      <div className="nx-recap-actions"><span role="status">Couldn’t load this day.</span><button type="button" onClick={() => retry(attempt + 1)}>Retry</button></div>}
  </section>;
}
