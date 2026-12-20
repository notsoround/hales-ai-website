import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Coins, Moon, Timer, Utensils } from 'lucide-react';
import { sessionSnapshot, subscribeSession } from './accountSession';
import { useDataChanged } from './dataChanges';
import { fastingWindow, type FastingSchedule } from './fastingScheduleModel';
import { openLibraryReceipts } from './library';
import { ClockMeter, MealClockDialBand } from './MealClockDialBand';
import { clockKcal, mealClockBand } from './mealClockDial';
import { clockDuration, outsideMealClockView, type MealEnergyClock as ClockEstimate } from './mealEnergyClock';
import { MealEnergyClock } from './MealEnergyClockCard';
import { AccountScreenTime, type ScreenTimeCoverage } from './noir/TodayScreenTime';
import { durationLabel } from './noir/dialReadings';
import { useNutritionData } from './nutritionApi';
import { addDays, lastLoggedMeal, mealTimeLabel, nutritionDay, validDay, type FoodHistoryMeal } from './nutritionModel';
import { SavedMealDialog } from './SavedMealDialog';
import { bankCheckLabel, pendingActivity, spendMoney, waitingOnAlerts } from './spendingSummary';
import { recordedSleepMinutes, sleepDuration, sleepSourceLabel, useDailySleep, type DailySleep } from './useDailySleep';
import { useFastingSchedule } from './useFastingSchedule';
import { useMealEnergyClock } from './useMealEnergyClock';
import { useSpendingSummary } from './useSpendingSummary';
import './account-time-workspace.css';
import { ClockMealHistory } from './ClockMealHistory.tsx';
import { ClockPeriodBar } from './ClockPeriodBar';
import { clockRangeValid, hasSpendGuide, singleDay, type ClockPeriod } from './clockPeriod';
import { ClockReadings, ClockReview } from './ClockReview';
import { useClockReport } from './useClockReport';

const EARLIEST_SLEEP_DATE = '1970-01-01';

type TimeWorkspaceProps = {
  onOpenFood: () => void;
  onOpenSleep: (date: string) => void;
  onOpenSpending?: () => void;
};

export function AccountTimeWorkspace(props: TimeWorkspaceProps) {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return session.identity ? <AccountTimeReading key={session.generation} {...props} /> : null;
}

type CalendarState = { selected:ClockPeriod|null; returnTo?:ClockPeriod|null; generation:number };
function AccountTimeReading(props:TimeWorkspaceProps) {
  const [now, setNow] = useState(Date.now);
  const [mealId, setMealId] = useState<string | null>(null);
  const mealTrigger = useRef<HTMLElement | null>(null);
  const anchor = useRef<HTMLElement>(null);
  const nutrition=useNutritionData();
  const { plan } = useFastingSchedule();
  const { history, settings, loading, error, reload, stale }=nutrition;
  const today=nutritionDay(new Date(now));
  const generation=sessionSnapshot().generation;
  const [calendar,setCalendar]=useState<CalendarState>(()=>{
    const saved:CalendarState|undefined=globalThis.history.state?.clockPeriod;
    return saved?.generation===generation && (!saved.selected || clockRangeValid(saved.selected,today))
      && (!saved.returnTo || clockRangeValid(saved.returnTo,today)) ? saved : {generation,selected:null};
  });
  const period=calendar.selected ?? singleDay(today);
  const periodKey=period.start+'/'+period.end;
  const live=period.start===today && period.end===today;
  const {report,retry}=useClockReport(period);
  const choose=(next:ClockPeriod,returnTo?:ClockPeriod)=>{
    if (!clockRangeValid(next,today)) return;
    const state={generation, selected:next.kind==='day' && next.start===today ? null : next, returnTo};
    globalThis.history.replaceState({...globalThis.history.state,clockPeriod:state},'');
    setMealId(null);
    setCalendar(state);
    if(returnTo) {
      anchor.current?.scrollIntoView({block:'start',behavior:'instant'});
      anchor.current?.querySelector<HTMLButtonElement>('.cc-period-nav button[aria-expanded]')?.focus({preventScroll:true});
    }
  };
  const chooseDay=(day:string)=>choose(singleDay(day),period);
  const openMeal = (id: string, trigger: HTMLElement) => {
    mealTrigger.current = trigger;
    setMealId(id);
  };

  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = globalThis.setInterval(update, 15_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      globalThis.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return <section className="cc-time-workspace" data-quick-log-start={period.start} data-quick-log-end={period.end} ref={anchor} aria-labelledby="cc-time-title">
    <ClockPeriodBar period={period} today={today} onPick={choose} returnTo={calendar.returnTo}/>
    <ClockReview onOpenSpending={props.onOpenSpending} now={now} targetMinutes={plan ? plan.hours * 60 : undefined} key={'score-'+periodKey} report={report} retry={retry} history={stale?null:history}/>
    {live ? <LiveClock {...props} fallbackSpend={report!==undefined && !hasSpendGuide(report?.spending)} plan={plan} now={now} nutrition={nutrition} openMeal={openMeal}/> : <>
      {history && <ClockMealHistory key={'meals-'+periodKey} history={history} settings={settings} start={period.start} end={period.end}
        onPickDay={chooseDay} onOpenMeal={openMeal}/>}
      {!history && loading && <p role="status">Checking your meal log…</p>}
      {error && <p className="cc-period-notice">{error} <button type="button" onClick={()=>void reload()}>Retry meal log</button></p>}
      {report && <ClockReadings key={'metrics-'+periodKey} report={report} onSleep={props.onOpenSleep} onPickDay={chooseDay}/>}
    </>}
    {mealId && <SavedMealDialog mealId={mealId} meals={history?.meals ?? []} onSelect={setMealId}
      onClose={() => setMealId(null)} returnFocus={mealTrigger} />}
  </section>;
}

function LiveClock({fallbackSpend,onOpenFood,onOpenSleep,onOpenSpending=()=>openLibraryReceipts({bank:true}),now,plan,nutrition,openMeal}:
  TimeWorkspaceProps & {fallbackSpend:boolean;now:number;plan:FastingSchedule|null;nutrition:ReturnType<typeof useNutritionData>;openMeal:(id:string,trigger:HTMLElement)=>void}) {
  const {history,settings,loading,error,reload}=nutrition;
  const [sleepHistoryOpen, setSleepHistoryOpen] = useState(false);
  const [screenTimeCoverage, setScreenTimeCoverage] = useState<ScreenTimeCoverage>('checking');
  const [spendRevision, setSpendRevision] = useState(0);
  const sleepHistory = useRef<HTMLElement>(null);
  const { clock, activity } = useMealEnergyClock(history, settings, now, true, true);
  const today = nutritionDay(new Date(now));
  const lastMeal = history && lastLoggedMeal(history.meals, new Date(now));
  const lastMealTime = lastMeal?.consumedAt;
  const elapsedMinutes = lastMealTime ? Math.floor((now - Date.parse(lastMealTime)) / 60000) : null;
  const missingTimes = Boolean(history?.undatedLoggedCount || history?.unknownTimeCount);
  const partialHistory = !!history && (!history.complete || missingTimes);
  const window = plan && fastingWindow(plan, now);
  const fastingTarget = !partialHistory && elapsedMinutes !== null ? plan?.hours : undefined;
  const targetReached = fastingTarget !== undefined && elapsedMinutes !== null && elapsedMinutes >= fastingTarget * 60;
  const sleep = useDailySleep(today);
  const sleepMinutes = sleepDuration(sleep.sleep);
  const spending = useSpendingSummary(fallbackSpend ? today : null, 'day', spendRevision);
  const refreshSpending = () => setSpendRevision(n => n + 1);
  useDataChanged(['purchase'], refreshSpending);
  const spend = spending.summary;
  const knownSpend = typeof spend?.netCents === 'number';
  const spendActivity = spend && pendingActivity(spend);
  const pending = spendActivity?.preview;
  const waiting = waitingOnAlerts(spend);
  const bankChecked = bankCheckLabel(spend?.coverage.bankCheckedAt);
  const showSleepHistory = () => {
    // Only the shortcut should move focus. Open the disclosure before measuring its contents.
    flushSync(() => setSleepHistoryOpen(true));
    sleepHistory.current?.focus({ preventScroll: true });
    sleepHistory.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  };
  return <>
    <div className="cc-time-readings">
      {lastMeal && elapsedMinutes !== null && <LiveMealEnergy clock={clock} meal={lastMeal} now={now}
        partialHistory={partialHistory} openMeal={openMeal}>
        {clock && <MealEnergyClock clock={clock} activity={activity} now={now} compact initiallyExpanded
          historyComplete={!!history?.complete} timeMissing={missingTimes} onOpenMeal={openMeal} onOpenHistory={onOpenFood} />}
      </LiveMealEnergy>}
      {(elapsedMinutes !== null || window) && <details className="cc-time-reading-panel cc-card">
        <summary><Timer size={18} aria-hidden="true" /><span>Fasting
          {targetReached ? <small className="cc-time-target-reached"><Check size={13} aria-hidden="true" />Target reached<span className="cc-time-sr-only"> · {fastingTarget}-hour saved target based on your food log</span></small> :
            <small>{partialHistory ? 'Since latest timed entry' : 'Since last logged meal'}</small>}</span>
          {elapsedMinutes !== null && <strong>{durationLabel(elapsedMinutes)}</strong>}<ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="cc-time-reading-body">
          <p>{partialHistory ? 'Some confirmed entries may be missing a time or absent from the loaded history.' : 'Elapsed time follows the last confirmed eating time in your food log.'}</p>
          {window && plan && <>
            <p>{window.active ? 'Scheduled window' : 'Next planned fast'} · <time dateTime={new Date(window.start).toISOString()}>{mealTimeLabel(new Date(window.start).toISOString())}</time>
              {' – '}<time dateTime={new Date(window.end).toISOString()}>{mealTimeLabel(new Date(window.end).toISOString())}</time></p>
          </>}
          {fastingTarget !== undefined && <p className="cc-time-target" data-reached={targetReached}>
            {targetReached ? 'Logged time reached' : 'Working toward'} your saved {fastingTarget} h target.
          </p>}
        </div>
      </details>}
      {sleepMinutes !== null && sleep.sleep && <details className="cc-time-reading-panel cc-card">
        <summary><Moon size={18} aria-hidden="true" /><span>Sleep<small>{recordedSleepMinutes(sleep.sleep) === null ? 'Last night’s session' : 'Last night'}</small></span>
          <strong>{durationLabel(sleepMinutes)}</strong><ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="cc-time-reading-body">
          <SleepReading sleep={sleep.sleep} />
          <button type="button" className="cc-secondary" onClick={showSleepHistory}>Sleep history</button>
        </div>
      </details>}
      <AccountScreenTime refreshDay={today} compact onCoverage={setScreenTimeCoverage} />
      {knownSpend && spend && <details className="cc-time-reading-panel cc-card" onToggle={event => {
        const target = event.currentTarget;
        if (target.open && target.getBoundingClientRect().bottom > globalThis.innerHeight - 124)
          target.scrollIntoView({ block: 'center', behavior: 'instant' });
      }}>
        <summary><Coins size={18} aria-hidden="true" /><span>Spent today<small>{waiting ? 'Waiting for bank details' : spend.coverage.status === 'complete' ? 'Net spending' : 'Recorded subtotal'}</small>
          {pending && <small>{pending}</small>}</span>
          <strong>{waiting ? 'Pending' : spendMoney(spend.netCents)}</strong><ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="cc-time-reading-body">
          <dl>{([['Posted charges', spend.postedCents], ['Cash', spend.cashCents], ['Refunds', spend.refundCents]] as const)
            .filter(([, cents]) => cents !== null)
            .map(([label, cents]) => <div key={label}><dt>{label}</dt><dd>{spendMoney(cents)}</dd></div>)}</dl>
          <p>{spend.coverage.bankComplete ? 'Posted charges and logged cash, less refunds.' : 'Bank coverage is incomplete. This subtotal uses the records available.'}</p>
          {pending && <p>{pending}{!spendActivity?.alertLabel && ' · separate from this total'}</p>}
          {bankChecked && <p>{bankChecked}</p>}
          <button type="button" className="cc-secondary" onClick={onOpenSpending}>Receipts and bank history <ChevronRight size={15} aria-hidden="true" /></button>
        </div>
      </details>}
    </div>
    <details className="cc-time-sources" open={sleepHistoryOpen || undefined} onToggle={event => setSleepHistoryOpen(event.currentTarget.open)}>
      <summary>Sources and history <ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="cc-time-reading-body">
        {!lastMeal && <p>{loading || (!history && !error) ? 'Checking your meal log…' : !history ? 'Couldn’t load your meal log.' : 'No confirmed meal with a saved eating time.'}</p>}
        {error && <p>{error} <button type="button" onClick={() => void reload()}>Retry meal log</button></p>}
        <p>{screenTimeCoverage === 'recorded' ? 'Screen time covers the Android apps in your saved reports.' :
          screenTimeCoverage === 'no_report' ? 'No tracked app time is available in the last 7 days.' :
          screenTimeCoverage === 'unavailable' ? 'Couldn’t load screen-time reports.' : 'Checking screen-time reports…'}</p>
        {fallbackSpend && !knownSpend && <p>{spending.failed ? 'Couldn’t load spending.' : spend ? 'No spending total is available for today.' : 'Checking spending…'}
          {spending.failed && <> <button type="button" onClick={refreshSpending}>Retry spending</button></>}</p>}
        <div className="cc-time-links">
          <button className="cc-secondary" type="button" onClick={onOpenFood}>Food log</button>
          <button className="cc-secondary" type="button" onClick={onOpenSpending}>Receipts and bank history</button>
        </div>
        {sleepHistoryOpen && <section ref={sleepHistory} tabIndex={-1} className="cc-time-sleep-history" aria-label="Sleep history">
          <SleepHistory today={today} current={sleep} onOpenSleep={onOpenSleep} />
        </section>}
      </div>
    </details>
  </>;
}

function LiveMealEnergy({ clock, meal, now, partialHistory, openMeal, children }: {
  clock: ClockEstimate | null; meal: FoodHistoryMeal; now: number; partialHistory: boolean;
  openMeal: (id: string, trigger: HTMLElement) => void; children: React.ReactNode;
}) {
  // Keep the estimate live while closed. Load the meal photos and detail controls only on request.
  const [open, setOpen] = useState(false);
  const band = clock && mealClockBand(clock);
  const expired = outsideMealClockView(meal, now);
  const balance = band?.remaining;
  const measured = !expired && typeof balance === 'number' && (balance > 0 || !band?.partial);
  const amount = measured ? (balance >= 1 ? '~' : '') + clockKcal(balance) : null;
  const protein = meal.total?.protein_g;
  const description = meal.description || 'Logged meal';
  const entryLabel = meal.mealKind === 'snack' ? 'Last logged snack' : meal.sameMealAs ? 'Last logged course' : 'Last logged meal';
  const status = expired ? 'Outside the 16-hour view' : !clock ? 'Checking meal energy…' : 'Energy estimate unavailable';
  return <section className="cc-time-hero" aria-label="Meal energy">
    <details className="cc-time-reading-panel cc-card" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        {measured && band ? <ClockMeter fraction={band.fraction}/> : <Utensils size={18} aria-hidden="true"/>}
        <span>Meal energy<small>{band?.partial && !expired ? 'Partial · ' : ''}{description}</small></span>
        <strong>{amount !== null ? amount + ' kcal left' : expired ? 'Outside view' : clock ? '—' : '…'}</strong>
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      {open && <>
        {measured && band ? <div className="cc-time-dial" data-meter="depletion">
          <svg viewBox="0 0 256 220" aria-hidden="true">
            <path className="cc-time-arc-track" d="M 51.6 204.4 A 108 108 0 1 1 204.4 204.4" />
            <MealClockDialBand band={band} size={256} radius={98} />
          </svg>
          <div className="cc-time-dial-reading">
            <strong>{amount}</strong>
            <span>{balance === 0 ? 'Estimated balance cleared' : band.partial ? 'known kcal remaining' : 'estimated kcal remaining'}</span>
            {band.finish && <small>{band.finish.clipped ? 'View clears in ' : 'Estimated time left '}<b>{clockDuration(band.finish.inMs)}</b></small>}
          </div>
        </div> : <p className="cc-time-energy-status">{status}</p>}
        {typeof protein === 'number' && Number.isFinite(protein) && protein >= 0 &&
          <p className="cc-time-meal-summary">{Math.round(protein * 10) / 10} g protein logged</p>}
        <button className="cc-time-latest" type="button" onClick={event => openMeal(meal.id, event.currentTarget)}>
          <span><small>{partialHistory ? 'Latest timed entry' : entryLabel}</small><strong>{description}</strong></span>
          <time dateTime={meal.consumedAt ?? undefined}>{mealTimeLabel(meal.consumedAt, false)}</time>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
        {children}
      </>}
    </details>
  </section>;
}

function SleepReading({ sleep }: { sleep: DailySleep }) {
  const reportedAt = typeof sleep.reportedAt === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(sleep.reportedAt) &&
    Number.isFinite(Date.parse(sleep.reportedAt)) ? sleep.reportedAt : null;
  return <>
    <p>{sleepSourceLabel(sleep)}</p>
    {reportedAt && <p>{sleep.source === 'google_sleep_api_phone' ? 'Phone estimate ended' : 'Reported'}{' '}
      <time dateTime={reportedAt}>{mealTimeLabel(reportedAt)}</time></p>}
    <p>Bedtime and wake time aren’t included in this summary.</p>
  </>;
}

function SleepHistory({ today, current, onOpenSleep }: Pick<TimeWorkspaceProps, 'onOpenSleep'> & {
  today: string; current: ReturnType<typeof useDailySleep>;
}) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const dateId = useId();
  const day = selectedDay ?? today;
  const selectDay = (value: string) => {
    if (validDay(value) && value >= EARLIEST_SLEEP_DATE && value <= today) setSelectedDay(value === today ? null : value);
  };
  return <>
    <div className="cc-time-sleep-heading">
      <h2>Sleep history</h2>
      <button className="cc-secondary" type="button" onClick={() => onOpenSleep(day)}>Fitness <ChevronRight size={15} aria-hidden="true" /></button>
    </div>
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
    {day === today ? <SleepResult {...current} /> : <EarlierSleep day={day} />}
  </>;
}

function EarlierSleep({ day }: { day: string }) {
  const reading = useDailySleep(day);
  return <SleepResult {...reading} />;
}

function SleepResult({ sleep, loading, error, retry }: ReturnType<typeof useDailySleep>) {
  if (loading) return <p role="status">Checking sleep…</p>;
  if (error || sleep?.status === 'unavailable') return <p role="status">Couldn’t load sleep for this date. <button type="button" onClick={retry}>Retry sleep</button></p>;
  if (sleep?.status !== 'recorded') return <p role="status">{sleep?.reason === 'collecting' ? 'Phone is still collecting sleep.' : 'No sleep recorded for this date.'}</p>;
  const minutes = sleepDuration(sleep);
  return <>
    <p>{minutes === null ? 'Sleep recorded. Duration unavailable.' : durationLabel(minutes) + (recordedSleepMinutes(sleep) === null ? ' session' : ' asleep')}</p>
    <SleepReading sleep={sleep} />
  </>;
}
