import { useQuietDuringDictation } from './feedback';
import { ACCOUNT_SESSIONS, aiSharing } from './accountMode';
import { invalidateAccountReads, sessionSnapshot } from './accountSession';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Mic, Square } from 'lucide-react';
import { libraryRequest } from './library';
import { useDataChanged } from './dataChanges';
import { addDays, nutritionDay, nutritionDayStart, signedCalories, type NutritionHistory, type NutritionSettings } from './nutritionModel';
import { buildMetabolicSeries, monotonePath, sampleNetAt, type BoughtEvent, type MetabolicSeries } from './metabolicSeries';
import { preparedPurchases } from './purchases';
import { SIX_PM_WINDOW_MS, chicagoHourOnDay, closestReading, loadGlucoseReadings, type GlucoseReading, type LibraryRequest } from './glucoseApi';
import { ExerciseUnavailableError, burnedLabel, chicagoDate, chicagoTime, chicagoWallTime, deleteExercise, exerciseDescription, exercisePerformedAt, formatExerciseItem, listExercises, logExercise, toStoredItems, type ExerciseEntry, type ExerciseWhen } from './exerciseApi';
import type { useStepsHistory } from './noir/useStepsHistory';
import { useVisibleStepsRefresh } from './noir/useVisibleStepsRefresh';
import { StepsUnavailableError, latestSteps, stepsDayLabel, stepsDaySource, type StepsDay } from './stepsApi';
import { RingconnUnavailableError, hoursMinutes, latestRingconnNight, nightSummary, type RingconnNight } from './ringconnApi';
import { estimateExerciseBurn } from './exerciseEstimate';
import { speechDictationSupported, startDictation, type DictationSession } from './speechDictation';
import './energy.css';
import { MealDialog } from './MealDialog';
import { useBackClose } from './nativeFeel';
import { useDailySleep, recordedSleepMinutes, sleepDuration, sleepSourceLabel } from './useDailySleep';
import AccountCGMCard from './AccountCGMCard';
import { ToneIcon } from './design/ToneIcon';
import { exerciseCoverageNote, exerciseStat } from './dataState';
import { feedOnlyWorkouts } from './exerciseTimeline';
import { foodDayEnergy } from './foodDayEnergyModel';

type FeedLike = Parameters<typeof preparedPurchases>[0];
type NutritionState = { history: NutritionHistory | null; settings: NutritionSettings; loading: boolean };
const request: LibraryRequest = body => libraryRequest(body);
const kcal = (n: number) => Math.round(n).toLocaleString('en-US');
const clock = (t: number) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });

function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60000); return () => window.clearInterval(timer); }, []);
  return now;
}

/** Today: 6 PM sugar, energy-balance curve and exercise quick-log. `exercise` comes from useTodayExercise() so the Timeline shares it. */
export function TodayEnergy({ stepsHistory, items, nutrition, exercise, openLogRequest = 0, sleepDate }: { stepsHistory?: ReturnType<typeof useStepsHistory>; sleepDate?: string | null; items: FeedLike; nutrition: NutritionState; exercise: ExerciseState; openLogRequest?: number }) {
  const now = useMinuteClock(), day = nutritionDay(now), dayStart = nutritionDayStart(day), dayEnd = nutritionDayStart(addDays(day, 1));
  const localSteps = useLatestSteps(day, !stepsHistory);
  const steps = stepsHistory ? {
    status: stepsHistory.status,
    day: stepsHistory.days.find(d => d.date >= addDays(day, -13) && d.date <= day) ?? null,
  } : localSteps;
  const bought = useMemo<BoughtEvent[]>(() => preparedPurchases(items, dayStart, now.getTime(), ACCOUNT_SESSIONS).map(p => ({ id: p.id, at: p.at, label: p.merchant, amount: p.amount, currency: p.currency })), [items, dayStart, now]);
  // The Timeline also shows workouts that arrive in the feed. Count those here too, once: a feed row that is one of the
  // logged entries is skipped. If the log could not be read there is nothing to check against, so the card says so instead.
  const timelineOnly = useMemo(() => exercise.status === 'error' || exercise.status === 'unavailable' ? [] : feedOnlyWorkouts(items, exercise.entries, dayStart, Math.min(dayEnd, now.getTime() + 300000)), [items, exercise.entries, exercise.status, dayStart, dayEnd, now]);
  const unmeasured = timelineOnly.filter(w => w.kcal === null).length;
  const series = useMemo(() => nutrition.history ? buildMetabolicSeries({ meals: nutrition.history.meals, settings: nutrition.settings, exercise: [...exercise.entries.map(e => ({ id: e.id, at: e.at, kcal: e.kcal, description: e.description })), ...timelineOnly.flatMap(w => w.kcal === null ? [] : [{ id: w.id, at: w.at, kcal: w.kcal, description: w.description }])].sort((a, b) => a.at - b.at), bought, steps: steps.day?.count ?? null, now }) : null, [nutrition.history, nutrition.settings, exercise.entries, timelineOnly, bought, steps.day, now]);
  return <section className="cc-energy" aria-label={ACCOUNT_SESSIONS ? undefined : 'Energy today'}>
    <SugarCard day={day} dayStart={dayStart} dayEnd={dayEnd} now={now.getTime()}/>
    <AccountCGMCard/>
    <LastNightCard key={sleepDate ?? day} day={sleepDate ?? day} selected={!!sleepDate}/>
    <div className="cc-card cc-energy-curve" data-empty={nutrition.history && !series ? '' : undefined}>
      <div className="cc-heading-row"><h3 className="cc-card-title"><ToneIcon tone="energy"/>Energy balance today</h3></div>
      {!nutrition.history ? <p className="cc-muted">{nutrition.loading ? 'Loading food log…' : 'The curve needs your food log, which is not loaded.'}</p>
        : !series ? <p className="cc-muted">Add a daily expenditure estimate in Food settings to draw today’s curve.</p>
          : <EnergyCurve series={series} day={day} history={nutrition.history} steps={steps} exerciseStatus={exercise.status} unmeasuredWorkouts={unmeasured}/>}
      <ExerciseQuickLog state={exercise} openRequest={openLogRequest}/>
    </div>
  </section>;
}

function LastNightCard({ day, selected }: { day: string; selected: boolean }) {
  const card = useRef<HTMLDivElement>(null);
  const { sleep, loading, error, retry } = useDailySleep(day);
  const minutes = sleepDuration(sleep);
  const asleep = recordedSleepMinutes(sleep);
  const readRing = !ACCOUNT_SESSIONS || (sleep?.status === 'recorded' && sleep.source === 'ringconn');
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'unavailable' | 'error'; night: RingconnNight | null }>({ status: 'loading', night: null });
  useEffect(() => {
    if (!selected) return;
    card.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView({ block: 'center' });
  }, [selected]);
  useEffect(() => {
    if (!readRing) return;
    let live = true;
    setState({ status: 'loading', night: null });
    latestRingconnNight(request, day, day).then(night => {
      if (live) setState({ status: 'ready', night: night?.nightId === day ? night : null });
    }).catch(error => {
      if (live) setState({ status: error instanceof RingconnUnavailableError ? 'unavailable' : 'error', night: null });
    });
    return () => { live = false; };
  }, [day, readRing, sleep?.reportedAt]);
  // Detailed measurements may only enrich the exact RingConn result that won this date.
  const n = state.night;
  const ring = n && readRing && (!ACCOUNT_SESSIONS || (minutes !== null && n.asleepMinutes === asleep &&
    (n.asleepMinutes ?? n.sessionMinutes) === minutes && (!sleep?.reportedAt || Date.parse(n.capturedAt) === Date.parse(sleep.reportedAt)))) ? n : null;
  const checking = ACCOUNT_SESSIONS ? loading : state.status === 'loading';
  const failed = ACCOUNT_SESSIONS ? error || sleep?.status === 'unavailable' : state.status === 'error' || state.status === 'unavailable';
  const reported = sleep?.reportedAt ? Date.parse(sleep.reportedAt) : NaN;
  const heading = selected ? `Sleep · ${stepsDayLabel(day)}, ${day.slice(0, 4)}` : 'Last night';
  return <div ref={card} className="cc-card cc-last-night" role={selected ? 'region' : undefined}
    aria-label={selected ? 'Sleep sync' : undefined} tabIndex={selected ? -1 : undefined}
    aria-live="polite" data-empty={!selected && !checking && !ring && minutes === null ? '' : undefined}>
    <span className="cc-eyebrow" role="heading" aria-level={3}><ToneIcon tone="sleep"/>{heading}</span>
    {checking ? <p className="cc-muted">Checking sleep…</p>
      : ring ? <><SleepSummary n={ring}/><p className="cc-muted cc-last-night-src">RingConn estimate · Health Connect · snapshot {clock(Date.parse(ring.capturedAt))}{ring.complete ? '' : ` · partial${ring.failed.length ? `: ${ring.failed.join(', ')} unavailable` : ''}`}</p></>
      : sleep && minutes !== null ? <>
          <p className="cc-sleep-main">{hoursMinutes(minutes)} <small>{asleep === null ? 'session' : 'asleep'}</small></p>
          <p className="cc-muted">{sleepSourceLabel(sleep)}{Number.isFinite(reported) && ` · ${sleep.source === 'google_sleep_api_phone' ? 'ended' : 'reported'} ${clock(reported)} CT`}</p>
        </>
      : failed ? <p className="cc-muted">Sleep could not load. {ACCOUNT_SESSIONS && <button type="button" className="cc-text-button" onClick={retry}>Retry sleep</button>}</p>
      : <p className="cc-muted">{sleep?.reason === 'collecting' ? 'Phone sleep is still collecting.' : sleep?.status === 'recorded' ? 'Sleep recorded. Duration unavailable.' : selected ? 'No sleep recorded for this date.' : 'No sleep recorded for last night.'}</p>}
  </div>;
}

function SugarCard({ day, dayStart, dayEnd, now }: { day: string; dayStart: number; dayEnd: number; now: number }) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; rows: GlucoseReading[] }>({ status: 'loading', rows: [] });
  const target = chicagoHourOnDay(day, 18);
  useEffect(() => {
    let live = true;
    setState({ status: 'loading', rows: [] });
    loadGlucoseReadings(request, dayStart, dayEnd).then(rows => { if (live) setState({ status: 'ready', rows }); }).catch(() => { if (live) setState({ status: 'error', rows: [] }); });
    return () => { live = false; };
  }, [dayStart, dayEnd, target]);
  // Only a reading within ±90 min of 6 PM counts as the 6 PM sugar; earlier readings are not relabelled.
  const r = closestReading(state.rows, target, SIX_PM_WINDOW_MS), offMinutes = r ? Math.round(Math.abs(r.at - target) / 60000) : 0;
  const latest = state.rows.length ? state.rows[state.rows.length - 1] : null;
  const windowOpen = now < target + SIX_PM_WINDOW_MS;
  return <div className="cc-card cc-sugar" aria-live="polite" data-empty={state.status === 'ready' && !r ? '' : undefined}>
    <span className="cc-eyebrow" role="heading" aria-level={3}><ToneIcon tone="glucose"/>6 PM blood sugar</span>
    {state.status === 'loading' ? <p className="cc-muted">Loading…</p>
      : state.status === 'error' ? <p className="cc-muted">Manual glucose readings could not load.</p>
        : r ? <><b>{r.valueMgDl} <small>mg/dL</small></b><p className="cc-muted">Manual reading at {clock(r.at)}{offMinutes ? ` · ${offMinutes} min from 6 PM` : ' · right at 6 PM'}</p></>
          : <><b className="cc-sugar-none">{windowOpen && now < target - SIX_PM_WINDOW_MS ? 'Not yet' : 'No 6 PM reading'}</b>
            <p className="cc-muted">{windowOpen ? 'Log a reading between 4:30 and 7:30 PM and it shows here.' : 'No reading was logged between 4:30 and 7:30 PM today.'}{latest ? ` Latest today: ${latest.valueMgDl} mg/dL at ${clock(latest.at)}.` : ''}</p></>}
  </div>;
}

/** Big asleep time, an asleep / in-bed bar and small stat chips instead of one dense sentence. */
function SleepSummary({ n }: { n: RingconnNight }) {
  const chips = [n.restingHeartRate !== null && `Resting HR ${Math.round(n.restingHeartRate)}`, n.avgHeartRate !== null && `Avg HR ${Math.round(n.avgHeartRate)}`,
    n.spo2Mean !== null && `SpO₂ ${Math.round(n.spo2Mean)}%${n.spo2Min !== null ? ` · min ${Math.round(n.spo2Min)}` : ''}`].filter(Boolean) as string[];
  const main = n.asleepMinutes ?? n.sessionMinutes;
  const share = n.asleepMinutes !== null && n.sessionMinutes ? Math.min(1, n.asleepMinutes / n.sessionMinutes) : null;
  return <div className="cc-sleep" aria-label={nightSummary(n)}>
    <b className="cc-sleep-main"><span>{main !== null ? hoursMinutes(main) : 'No sleep session'}</span>{main !== null && <> <small className="cc-sleep-unit">{n.asleepMinutes !== null ? 'asleep' : 'session'}</small></>}</b>
    {share !== null && <><div className="cc-sleep-bar" aria-hidden="true"><i style={{ width: `${Math.round(share * 100)}%` }}/></div>
      <span className="cc-sleep-of">of {hoursMinutes(n.sessionMinutes!)} session · {Math.round(share * 100)}% asleep</span></>}
    {chips.length > 0 && <div className="cc-sleep-chips">{chips.map(c => <span key={c}>{c}</span>)}</div>}
  </div>;
}

const H = 210, PAD = { l: 44, r: 12, t: 12, b: 34 };
/** Draw at the rendered width so axis labels keep their real size on phones instead of shrinking with the viewBox. */
function useWidth(fallback: number) {
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => { const w = Math.round(el.clientWidth); if (w > 0) setWidth(Math.max(300, w)); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}
function EnergyCurve({ series, day, history, steps, exerciseStatus, unmeasuredWorkouts = 0 }: { series: MetabolicSeries; day: string; history: NutritionHistory; steps: StepsState; exerciseStatus: ExerciseState['status']; unmeasuredWorkouts?: number }) {
  const exerciseFigure = exerciseStat(exerciseStatus, series.exercise, unmeasuredWorkouts);
  const [svgRef, W] = useWidth(640);
  const span = series.dayEnd - series.dayStart;
  const values = [0, ...series.samples.map(s => s.net), series.projectedEndOfDay];
  const lo = Math.min(...values), hi = Math.max(...values), range = Math.max(200, hi - lo), pad = range * 0.08;
  const x = (t: number) => PAD.l + ((t - series.dayStart) / span) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + ((hi + pad - v) / (range + 2 * pad)) * (H - PAD.t - PAD.b);
  const line = monotonePath(series.samples.map(s => ({ x: x(s.t), y: y(s.net) })));
  const lane = H - PAD.b + 12;
  const step = range + 2 * pad > 3000 ? 1000 : 500;   // labelled gridlines either side of zero
  const levels: number[] = [];
  for (let v = Math.ceil((lo - pad) / step) * step; v <= hi + pad; v += step) if (v !== 0) levels.push(v);
  const ticks = [0, 6, 12, 18, 24].map(h => ({ h, at: series.dayStart + (span * h) / 24 }));
  const meals = series.events.filter(e => e.kind === 'meal'), workouts = series.events.filter(e => e.kind === 'exercise');
  const untimed = meals.filter(m => m.untimed).length, unknown = meals.filter(m => m.kcal === null).length;
  const known = meals.some(m => m.kcal !== null);
  const reading = foodDayEnergy(series.daySummary, history, new Date(series.now));
  const canCompare = reading.balance !== null;
  return <>
    <svg ref={svgRef} className="cc-energy-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={canCompare ? `Estimated net energy now ${signedCalories(series.net)} kcal` : 'Energy timeline. Estimated balance unavailable.'}>
      {ticks.map(t => <g key={t.h}><line x1={x(t.at)} x2={x(t.at)} y1={PAD.t} y2={H - PAD.b} className="cc-energy-grid"/><text x={x(t.at)} y={H - 4} textAnchor="middle" className="cc-energy-tick">{t.h === 0 || t.h === 24 ? '12a' : t.h === 12 ? '12p' : t.h < 12 ? `${t.h}a` : `${t.h - 12}p`}</text></g>)}
      {levels.map(v => <g key={v}><line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="cc-energy-grid"/><text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" className="cc-energy-tick">{v > 0 ? '+' : v < 0 ? '−' : ''}{kcal(Math.abs(v))}</text></g>)}
      <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} className="cc-energy-zero"/>
      <text x={PAD.l - 6} y={y(0) + 4} textAnchor="end" className="cc-energy-tick">0</text>
      <text x={PAD.l - 6} y={PAD.t - 2} textAnchor="end" className="cc-energy-tick cc-energy-unit">kcal</text>
      {canCompare && <line x1={x(series.now)} x2={x(series.dayEnd)} y1={y(series.net)} y2={y(series.projectedEndOfDay)} className="cc-energy-projection"/>}
      {canCompare && <path d={line} className="cc-energy-line"/>}
      {meals.map(m => <circle key={m.id} cx={x(m.at)} cy={canCompare ? y(sampleNetAt(series.samples, m.at)) : y(0)} r={4.5} className="cc-energy-meal"><title>{`${m.label} · ${m.kcal === null ? 'calories unknown' : `${kcal(m.kcal)} kcal`}${m.untimed ? ' · no time logged' : ` · ${clock(m.at)}`}`}</title></circle>)}
      {workouts.map(e => <path key={e.id} d={`M${x(e.at) - 5},${(canCompare ? y(sampleNetAt(series.samples, e.at)) : y(0)) - 4}h10l-5,8z`} className="cc-energy-exercise"><title>{`${e.label} · ${burnedLabel(e.kcal || 0)} · ${clock(e.at)}`}</title></path>)}
      {series.bought.map(b => <g key={b.id} transform={`translate(${x(b.at)},${lane})`}><path d="M0,-5L5,0L0,5L-5,0Z" className="cc-energy-bought"/><title>{`Bought at ${b.label} · ${b.amount.toLocaleString('en-US', { style: 'currency', currency: b.currency })} · ${clock(b.at)} · context only, not counted as eaten`}</title></g>)}
      {canCompare && <circle cx={x(series.now)} cy={y(series.net)} r={5} className="cc-energy-now"/>}
    </svg>
    <dl className="cc-energy-stats">
      <div><dt>Eaten (logged)</dt><dd>{known ? kcal(series.eaten) : <span className="cc-na">Not available</span>}</dd></div>
      <div><dt>Estimated burn so far</dt><dd>{kcal(series.living)}</dd></div>
      <div><dt>Exercise</dt><dd>{exerciseFigure.kind === 'value' ? <>{exerciseFigure.text} <small className="cc-energy-unit-word">burned</small></> : exerciseFigure.kind === 'loading' ? exerciseFigure.text : <span className="cc-na">{exerciseFigure.text}</span>}</dd></div>
      <div><dt>Steps{steps.day ? ` · ${steps.day.date === day ? 'Today' : stepsDayLabel(steps.day.date)}` : ''}</dt><dd>{steps.day ? steps.day.count.toLocaleString('en-US') : steps.status === 'loading' ? '…' : <span className="cc-na">Not available</span>}</dd></div>
      <div><dt>Estimated net now</dt><dd>{canCompare ? signedCalories(series.net) : <span className="cc-na">Not available</span>}</dd></div>
      <div><dt>Midnight if no more food</dt><dd>{canCompare ? signedCalories(series.projectedEndOfDay) : <span className="cc-na">Not available</span>}</dd></div>
    </dl>
    <p className="cc-muted cc-energy-note">
      {reading.issue && `${reading.issue} `}Your saved daily burn includes usual activity.{' '}
      {series.bought.length ? `${series.bought.length === 1 ? '1 café/takeout purchase is' : `${series.bought.length} café/takeout purchases are`} marked ◆ as context; only logged meals count as eaten. ` : ''}
      {untimed ? `${untimed === 1 ? '1 meal has' : `${untimed} meals have`} no time and ${untimed === 1 ? 'is' : 'are'} shown at midnight. ` : ''}
      {unknown ? `${unknown === 1 ? '1 meal has' : `${unknown} meals have`} unknown calories. ` : ''}
      {series.exercise ? `Workouts burned ${kcal(series.exercise)} kcal in logged estimates. Each ▼ marks a workout. ` : ''}
      {unmeasuredWorkouts ? `${unmeasuredWorkouts === 1 ? '1 workout on your timeline has' : `${unmeasuredWorkouts} workouts on your timeline have`} no burn figure. ` : ''}
      {exerciseCoverageNote(exerciseStatus)}
      {stepsNote(steps)}
    </p>
  </>;
}

type StepsState = { status: 'loading' | 'ready' | 'unavailable' | 'error'; day: StepsDay | null };
function stepsNote(steps: StepsState): string {
  if (steps.day) return `Steps: ${steps.day.count.toLocaleString('en-US')} on ${stepsDayLabel(steps.day.date)}, ${stepsDaySource(steps.day)}. Shown separately from calorie burn.`;
  if (steps.status === 'loading') return 'Loading steps…';
  if (steps.status === 'unavailable') return 'Steps are not available from the library yet.';
  if (steps.status === 'error') return 'Steps could not load.';
  return 'No steps saved in the last 14 days.';
}
function useLatestSteps(day: string, enabled: boolean): StepsState {
  const [state, setState] = useState<StepsState>({ status: 'loading', day: null });
  const [revision, setRevision] = useState(0);
  const update = useCallback(() => setRevision(v => v + 1), []);
  useVisibleStepsRefresh(update, enabled, 'today');
  useDataChanged(['exercise', 'call-review'], update);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setState(s => ({ ...s, status: 'loading' }));
    latestSteps(request, addDays(day, -13), day).then(found => { if (live) setState({ status: 'ready', day: found }); })
      .catch(error => { if (live) setState({ status: error instanceof StepsUnavailableError ? 'unavailable' : 'error', day: null }); });
    return () => { live = false; };
  }, [day, revision, enabled]);
  return state;
}

export type ExerciseState = { status: 'loading' | 'ready' | 'unavailable' | 'error'; entries: ExerciseEntry[]; reload: () => void; add: (entry: ExerciseEntry) => void; remove: (id: string) => void };
/** Today's exercise log (Chicago day), shared by the Energy card and the Timeline. */
export function useTodayExercise(): ExerciseState {
  const day = nutritionDay(useMinuteClock());
  return useExercise(nutritionDayStart(day), nutritionDayStart(addDays(day, 1)));
}
function useExercise(dayStart: number, dayEnd: number): ExerciseState {
  const generation = sessionSnapshot().generation;
  const [log, setLog] = useState<{ generation: number; dayStart: number; status: ExerciseState['status']; entries: ExerciseEntry[] }>(
    { generation, dayStart, status: 'loading', entries: [] });
  const sequence = useRef(0);
  const busy = useRef(false);
  const invalidate = useCallback(() => { sequence.current++; busy.current = false; }, []);
  const read = useCallback(async (automatic: boolean) => {
    if (generation !== sessionSnapshot().generation || (automatic && busy.current)) return;
    const id = ++sequence.current;
    const current = () => id === sequence.current && generation === sessionSnapshot().generation;
    busy.current = true;
    if (!automatic) setLog(prev => ({ ...prev, status: 'loading' }));
    try {
      const entries = await listExercises(request, dayStart, dayEnd);
      if (current()) setLog({ generation, dayStart, status: 'ready', entries });
    } catch (error) {
      if (!current()) return;
      if (error instanceof ExerciseUnavailableError) setLog({ generation, dayStart, status: 'unavailable', entries: [] });
      else setLog(prev => ({ generation, dayStart, status: 'error',
        entries: prev.dayStart === dayStart && prev.generation === generation ? prev.entries : [] }));
    } finally {
      if (id === sequence.current) busy.current = false;
    }
  }, [dayStart, dayEnd, generation]);
  const reload = useCallback(() => { void read(false); }, [read]);
  const refresh = useCallback(() => { void read(true); }, [read]);
  useEffect(() => { reload(); return invalidate; }, [reload, invalidate]);
  // Phone calls can settle outside this tab, including shortly after it regains focus.
  useVisibleStepsRefresh(refresh, ACCOUNT_SESSIONS, 'today');
  useDataChanged(['exercise'], reload);
  const edit = (change: (rows: ExerciseEntry[]) => ExerciseEntry[]) => {
    if (generation !== sessionSnapshot().generation) return;
    invalidate(); // A pre-edit read must not undo a confirmed save or removal.
    if (ACCOUNT_SESSIONS) invalidateAccountReads(['exercise_list']);
    setLog(prev => prev.dayStart === dayStart && prev.generation === generation
      ? { ...prev, status: 'ready', entries: change(prev.entries) } : prev);
  };
  const sameDay = log.generation === generation && log.dayStart === dayStart;
  return { status: sameDay ? log.status : 'loading', entries: sameDay ? log.entries : [], reload,
    add: entry => {
      if (entry.at >= dayStart && entry.at < dayEnd) edit(rows => [...rows.filter(r => r.id !== entry.id), entry].sort((a, b) => a.at - b.at));
    },
    remove: id => edit(rows => rows.filter(r => r.id !== id)) };
}

const WHEN_LABEL: Record<ExerciseWhen, string> = { now: 'Now', earlier: 'Earlier today', yesterday: 'Yesterday' };
/** Default time for a past pick: an hour ago (rounded to 5 min) today, 6:00 PM yesterday. */
const defaultTime = (when: ExerciseWhen) => { if (when === 'yesterday') return '18:00'; const t = Date.now() - 3600000; return chicagoTime(t - t % 300000); };
const requestId = () => `ex_${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`}`;
/** One-tap fills. Matt's usual weights: 25 lb KB, 15 lb DBs. Each fills the text, so it stays editable and the estimate is the same as typing it. */
const ROUTINE_CHIPS: ReadonlyArray<{ label: string; text: string }> = [
  { label: 'McGill Big Three', text: 'McGill Big Three' },
  { label: 'Kettlebell', text: 'KB swings 3x15 @ 25 lb, goblet squats 4x10 @ 25 lb' },
  { label: 'Dumbbells', text: 'DB floor fly 4x10 @ 15 lb, one-arm DB row 4x15 @ 15 lb, seated DB shoulder press 4x15 @ 15 lb' },
  { label: 'Rowing', text: '20 min rowing' },
];
const PARTIAL_STEPS = [25, 50, 75] as const;

/** Talk-or-type exercise log (cupcake-opolis exercise-quick-log). Saves only to the library. */
function ExerciseQuickLog({ state, openRequest = 0 }: { state: ExerciseState; openRequest?: number }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [busy, setBusy] = useState(false), [listening, setListening] = useState(false), [message, setMessage] = useState('');
  useQuietDuringDictation(listening);
  // When: picked by Matt (manual) or set from words in the text ("yesterday"), which he can override.
  const [whenPick, setWhenPick] = useState<{ when: ExerciseWhen; time: string } | null>(null);
  // Partial: null = follow the text ("about half"), 100 = full, otherwise the % Matt picked.
  const [partialPick, setPartialPick] = useState<number | null>(null);
  const dictation = useRef<DictationSession | null>(null), returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => () => dictation.current?.abort(), []);
  useEffect(()=>aiSharing?.subscribe(()=>{
    if (aiSharing && !aiSharing.allowed('speech') && dictation.current) {
      dictation.current.abort(); dictation.current=null; setListening(false);
    }
  }),[]);
  // The Today header's "Log exercise" quick action opens this same form.
  useEffect(() => { if (!openRequest) return; returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setOpen(true); }, [openRequest]);
  const close = () => { dictation.current?.abort(); setOpen(false); setText(''); setWhenPick(null); setPartialPick(null); };
  useBackClose(open, close);
  const estimate = text.trim() ? estimateExerciseBurn(text, { fraction: partialPick === null ? null : partialPick / 100 }) : null;
  const recognised = !!estimate && estimate.items.length > 0 && estimate.kcal >= 1;
  const detected = estimate?.when ?? null;
  const when: ExerciseWhen = whenPick?.when ?? detected?.when ?? 'now';
  const time = whenPick ? whenPick.time : detected ? (detected.time && (detected.when === 'yesterday' || chicagoWallTime(chicagoDate(Date.now()), detected.time) <= Date.now()) ? detected.time : defaultTime(detected.when)) : '';
  const percent = Math.round((estimate?.fraction ?? (partialPick ?? 100) / 100) * 100);
  const partial = percent < 100;
  if (state.status === 'unavailable') return <p className="cc-energy-unavailable" role="status"><Activity size={16}/> Exercise storage is not available yet. Nothing is saved or shown until the library supports it.</p>;
  const save = async () => {
    // Nothing recognised: nothing is sent, whatever the button state or an Enter key press.
    if (!estimate || !recognised || busy) { setMessage(estimate ? 'Cupcake could not recognise an exercise yet. Try a chip, or “10 kettlebell squats”, “20 min rowing”.' : ''); return; }
    const at = exercisePerformedAt(when, time, Date.now());
    if ('error' in at) { setMessage(at.error); return; }
    setBusy(true); setMessage('');
    try {
      const items = toStoredItems(estimate.items);
      const description = exerciseDescription(text, estimate.notes, estimate.routine ?? 'Workout');
      const entry = await logExercise(request, { requestId: requestId(), description, performedAt: at.performedAt, minutes: Math.round(estimate.minutes * 10) / 10, kcal: estimate.kcal, basis: estimate.source, ...(items.length ? { items } : {}) });
      state.add(entry); close();
      setMessage(when === 'now' ? `Logged · ${burnedLabel(entry.kcal)}.` : `Logged for ${when === 'yesterday' ? 'yesterday' : 'today'} at ${clock(entry.at)} · ${burnedLabel(entry.kcal)}.`);
    } catch (error) {
      if (error instanceof ExerciseUnavailableError) state.reload();
      setMessage(error instanceof Error ? error.message : 'Exercise could not be saved.');
    } finally { setBusy(false); }
  };
  const undo = async (entry: ExerciseEntry) => {
    setBusy(true); setMessage('');
    try { if (await deleteExercise(request, entry.id)) { state.remove(entry.id); setMessage(`Removed ${entry.description}.`); } else setMessage('Cupcake did not confirm the removal.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Exercise could not be removed.'); }
    finally { setBusy(false); }
  };
  const listen = () => {
    if (listening) { dictation.current?.stop(); return; }
    if (aiSharing && !aiSharing.check('speech')) return;
    const session = startDictation({ onTranscript: setText, onEnd: final => { setListening(false); dictation.current = null; if (final) setText(final); }, onError: () => { setListening(false); setMessage('Dictation stopped. You can type instead.'); } }, 'en-US');
    if (session) { dictation.current = session; setListening(true); }
  };
  return <div className="cc-exercise" id="cc-exercise-log">
    {!open ? <button type="button" className="cc-secondary" disabled={state.status === 'loading'} onClick={event => { returnFocus.current = event.currentTarget; setOpen(true); }}><Activity size={18}/>Log exercise</button>
      : <MealDialog open={open} onClose={close} returnFocus={returnFocus} heading="Log exercise" closeLabel="Close exercise"><form className="cc-exercise-form" onSubmit={event => { event.preventDefault(); void save(); }}>
        <div className="cc-exercise-chips" role="group" aria-label="Routines">{ROUTINE_CHIPS.map(chip => <button key={chip.label} type="button" className={text === chip.text ? 'cc-chip cc-chip-on' : 'cc-chip'} aria-pressed={text === chip.text} onClick={() => { setText(chip.text); setMessage(''); }}>{chip.label}</button>)}</div>
        <label className="cc-label" htmlFor="cc-exercise-text">What did you do?</label>
        <div className="cc-exercise-row">
          <input id="cc-exercise-text" value={text} maxLength={300} placeholder="10 kettlebell squats, 20 min rowing" onChange={event => setText(event.target.value)}/>
          {speechDictationSupported() && <button type="button" className="cc-secondary" aria-pressed={listening} aria-label={listening ? 'Stop dictation' : 'Dictate'} onClick={listen}>{listening ? <Square size={16}/> : <Mic size={16}/>}</button>}
        </div>
        {estimate && (recognised
          ? <div className="cc-exercise-preview" aria-live="polite"><strong>About {kcal(estimate.kcal)} kcal burned · {Math.round(estimate.minutes) || '<1'} min{estimate.routine ? ` · ${estimate.routine}` : ''}</strong>
              <ul>{toStoredItems(estimate.items).map((item, i) => <li key={i}>{formatExerciseItem(item)}</li>)}</ul>
              {estimate.notes.length > 0 && <small>Note: {estimate.notes.join(', ')}</small>}
              {estimate.unrecognized.length > 0 && <small>Not counted: {estimate.unrecognized.join(', ')}</small>}</div>
          : <p className="cc-muted" role="status">No exercise recognised yet, so nothing can be saved. Try a chip above, or “10 kettlebell squats”, “20 min rowing”.</p>)}
        <fieldset className="cc-exercise-when">
          <legend className="cc-label">When{!whenPick && detected ? <span className="cc-exercise-auto"> · set from “{detected.phrase}”</span> : null}</legend>
          <div className="cc-exercise-when-picks" role="radiogroup" aria-label="When">{(Object.keys(WHEN_LABEL) as ExerciseWhen[]).map(key => <button key={key} type="button" role="radio" aria-checked={when === key} className={when === key ? 'cc-chip cc-chip-on' : 'cc-chip'} onClick={() => { setWhenPick({ when: key, time: key === 'now' ? '' : defaultTime(key) }); setMessage(''); }}>{WHEN_LABEL[key]}</button>)}</div>
          {when !== 'now' && <label className="cc-exercise-time">Time <input type="time" value={time} step={300} required onChange={event => setWhenPick({ when, time: event.target.value })} aria-label={`Time ${WHEN_LABEL[when].toLowerCase()}`}/></label>}
        </fieldset>
        <fieldset className="cc-exercise-when cc-exercise-partial">
          <legend className="cc-label">How much{partialPick === null && estimate?.fractionSource === 'text' ? <span className="cc-exercise-auto"> · set from your words</span> : null}</legend>
          <div className="cc-exercise-when-picks" role="radiogroup" aria-label="How much of it">
            <button type="button" role="radio" aria-checked={!partial} className={!partial ? 'cc-chip cc-chip-on' : 'cc-chip'} onClick={() => setPartialPick(100)}>All of it</button>
            {PARTIAL_STEPS.map(p => <button key={p} type="button" role="radio" aria-checked={partial && percent === p} className={partial && percent === p ? 'cc-chip cc-chip-on' : 'cc-chip'} onClick={() => setPartialPick(p)}>Partial {p}%</button>)}
          </div>
        </fieldset>
        <div className="cc-exercise-row"><button type="submit" className="cc-primary" disabled={busy || !recognised}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="cc-text-button" onClick={close}>Cancel</button></div>
      </form></MealDialog>}
    {state.status === 'error' && <p className="cc-muted" role="alert">Exercise could not load. <button type="button" className="cc-text-button" onClick={state.reload}>Retry</button></p>}
    {message && <p className="cc-muted" role="status">{message}</p>}
    {state.entries.length > 0 && <ul className="cc-exercise-list">{state.entries.map(e => <li key={e.id}><span className="cc-exercise-entry"><span>{e.description}</span>{e.items.length > 0 && <small className="cc-exercise-items">{e.items.map(formatExerciseItem).join(' · ')}</small>}</span><span className="cc-exercise-burn">{burnedLabel(e.kcal)} · {clock(e.at)}</span><button type="button" className="cc-text-button" disabled={busy} onClick={() => void undo(e)}>Undo</button></li>)}</ul>}
  </div>;
}
