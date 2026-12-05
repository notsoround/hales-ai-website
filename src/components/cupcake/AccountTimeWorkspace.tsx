import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Moon } from 'lucide-react';
import { sessionSnapshot, subscribeSession } from './accountSession';
import { notifyDataChanged } from './dataChanges';
import { fastingWindow } from './fastingScheduleModel';
import { MealEnergyClock } from './MealEnergyClockCard';
import { AccountScreenTime } from './noir/TodayScreenTime';
import { durationLabel } from './noir/dialReadings';
import { useNutritionData } from './nutritionApi';
import { addDays, dayLabel, lastLoggedMeal, mealTimeLabel, nutritionDay, validDay } from './nutritionModel';
import { SavedMealDialog } from './SavedMealDialog';
import { recordedSleepMinutes, sleepSourceLabel, useDailySleep } from './useDailySleep';
import { useFastingSchedule } from './useFastingSchedule';
import { useMealEnergyClock } from './useMealEnergyClock';
import './account-time-workspace.css';

const EARLIEST_SLEEP_DATE = '1970-01-01';

type TimeWorkspaceProps = {
  onOpenFood: () => void;
  onOpenSleep: () => void;
};

export function AccountTimeWorkspace(props: TimeWorkspaceProps) {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return session.identity ? <AccountTimeReading key={session.generation} {...props} /> : null;
}

function AccountTimeReading({ onOpenFood, onOpenSleep }: TimeWorkspaceProps) {
  const [now, setNow] = useState(Date.now);
  const [mealId, setMealId] = useState<string | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const { history, settings, loading, error, reload } = useNutritionData();
  const { clock, activity } = useMealEnergyClock(history, settings, now, true, true);
  const { plan } = useFastingSchedule();
  const nextFast = plan && fastingWindow(plan, now);
  const today = nutritionDay(new Date(now));
  const lastMeal = history && lastLoggedMeal(history.meals, new Date(now));
  const lastMealTime = lastMeal?.consumedAt;
  const missingTimes = Boolean(history?.undatedLoggedCount || history?.unknownTimeCount);
  const partialHistory = !!history && (!history.complete || missingTimes);
  const checkingFood = !history && !error;

  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return <section className="cc-time-workspace" aria-labelledby="cc-time-title">
    <header className="cc-time-header">
      <h1 id="cc-time-title">Clock</h1>
      <p><CalendarDays size={16} aria-hidden="true" /> <time dateTime={today}>
        {dayLabel(today, { weekday: 'long', month: 'long', day: 'numeric' })}
      </time> · Central time</p>
    </header>
    {clock ? <MealEnergyClock clock={clock} activity={activity} now={now}
      historyComplete={!!history?.complete} timeMissing={missingTimes} initiallyExpanded
      onOpenMeal={id => {
        returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setMealId(id);
      }}
      onOpenHistory={onOpenFood} /> :
      <section className="cc-card cc-time-card" aria-labelledby="cc-time-meal-heading">
        <h2 id="cc-time-meal-heading">Meal energy clock</h2>
        <p role="status">{checkingFood || loading || (history && activity.loading) ?
          'Checking the meal log and energy estimates…' : 'Meal energy clock is unavailable.'}</p>
      </section>}
    <section className="cc-card cc-time-card" aria-labelledby="cc-time-elapsed-heading">
      <h2 id="cc-time-elapsed-heading">{partialHistory ? 'Time since latest timed meal entry' : 'Time since last logged meal'}</h2>
      {lastMealTime ? <>
        <p className="cc-time-reading">{durationLabel(Math.floor((now - Date.parse(lastMealTime)) / 60_000))}</p>
        <p><time dateTime={lastMealTime}>{mealTimeLabel(lastMealTime)}</time></p>
        <p>{partialHistory ? 'The log has gaps or meals without a saved time.' : 'Based on confirmed entries in your food log.'}</p>
      </> : <p role="status">{checkingFood || loading ? 'Checking the meal log…' : !history ? 'Couldn’t load the meal log.' :
        partialHistory ? 'No timed meal entry in the available history.' : 'No meals with a saved eating time yet.'}</p>}
      {nextFast && <div className="cc-time-plan">
        <strong>{nextFast.active ? 'Scheduled fasting window' : 'Next planned fast'}</strong>
        <p><time dateTime={new Date(nextFast.start).toISOString()}>{mealTimeLabel(new Date(nextFast.start).toISOString())}</time>
          {' – '}<time dateTime={new Date(nextFast.end).toISOString()}>{mealTimeLabel(new Date(nextFast.end).toISOString())}</time></p>
        <p>From your fasting schedule.</p>
      </div>}
      {error && <p role="status">{error}</p>}
      <div className="cc-time-actions">
        <button type="button" className="cc-secondary" onClick={onOpenFood}>Food log <ChevronRight size={15} aria-hidden="true" /></button>
        {error && <button type="button" className="cc-secondary" onClick={() => void reload()}>Retry meal log</button>}
      </div>
    </section>
    <SleepReading today={today} onOpenSleep={onOpenSleep} />
    <AccountScreenTime refreshDay={today} expanded />
    {mealId && <SavedMealDialog mealId={mealId} meals={history?.meals ?? []} onSelect={setMealId}
      onClose={() => setMealId(null)} returnFocus={returnFocus} onUpdated={() => notifyDataChanged('food')} />}
  </section>;
}

function SleepReading({ today, onOpenSleep }: Pick<TimeWorkspaceProps, 'onOpenSleep'> & { today: string }) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const headingId = useId();
  const dateId = useId();
  const day = selectedDay ?? today;
  const { sleep, loading, error, retry } = useDailySleep(day);
  const asleep = recordedSleepMinutes(sleep);
  const session = sleep?.status === 'recorded' && typeof sleep.sessionMinutes === 'number' &&
    Number.isFinite(sleep.sessionMinutes) && sleep.sessionMinutes >= 0 && sleep.sessionMinutes <= 1440 ? sleep.sessionMinutes : null;
  const reportedAt = sleep?.status === 'recorded' && typeof sleep.reportedAt === 'string' &&
    /(?:Z|[+-]\d\d:\d\d)$/.test(sleep.reportedAt) && Number.isFinite(Date.parse(sleep.reportedAt)) ? sleep.reportedAt : null;
  const unavailable = error || sleep?.status === 'unavailable';
  const selectDay = (value: string) => {
    if (validDay(value) && value >= EARLIEST_SLEEP_DATE && value <= today) setSelectedDay(value === today ? null : value);
  };

  return <section className="cc-card cc-time-card" aria-labelledby={headingId}>
    <h2 id={headingId}><Moon size={19} aria-hidden="true" /> Sleep</h2>
    <div className="cc-time-date-field">
      <label htmlFor={dateId}>Sleep date</label>
      <div className="cc-time-date-controls">
        <button type="button" className="cc-secondary" aria-label="Previous sleep date" disabled={day === EARLIEST_SLEEP_DATE} onClick={() => selectDay(addDays(day, -1))}>
          <ChevronLeft size={19} aria-hidden="true" />
        </button>
        <input id={dateId} type="date" value={day} min={EARLIEST_SLEEP_DATE} max={today} onChange={event => selectDay(event.target.value)} />
        <button type="button" className="cc-secondary" aria-label="Next sleep date" onClick={() => selectDay(addDays(day, 1))} disabled={day >= today}>
          <ChevronRight size={19} aria-hidden="true" />
        </button>
      </div>
    </div>
    {loading ? <p role="status">Checking sleep…</p> :
      unavailable ? <p role="status">Couldn’t load sleep for this date.</p> :
      sleep?.status === 'recorded' ? <>
        {asleep !== null && <p className="cc-time-reading">{durationLabel(asleep)} <small>asleep</small></p>}
        {session !== null && <p className={asleep === null ? 'cc-time-reading' : undefined}>{durationLabel(session)} <small>session</small></p>}
        {asleep === null && session === null && <p>Sleep recorded. Duration unavailable.</p>}
        <p>{sleepSourceLabel(sleep)}</p>
        {reportedAt && <p>{sleep.source === 'google_sleep_api_phone' ? 'Phone estimate ended' : 'Reported'}{' '}
          <time dateTime={reportedAt}>{mealTimeLabel(reportedAt)}</time></p>}
        <p>Bedtime and wake time aren’t included in this summary.</p>
      </> : <p role="status">{sleep?.reason === 'collecting' ? 'Phone is still collecting sleep.' : 'No sleep recorded for this date.'}</p>}
    <div className="cc-time-actions">
      <button type="button" className="cc-secondary" onClick={onOpenSleep}>Fitness <ChevronRight size={15} aria-hidden="true" /></button>
      {unavailable && <button type="button" className="cc-secondary" onClick={retry}>Retry sleep</button>}
    </div>
  </section>;
}
