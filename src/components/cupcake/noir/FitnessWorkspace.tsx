import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Check, ChevronRight, Dumbbell, Footprints, RefreshCw, Scale } from 'lucide-react';
import { ACCOUNT_SESSIONS } from '../accountMode';
import { libraryRequest } from '../library';
import { feedRequest } from '../feedApi';
import { useNutritionData } from '../nutritionApi';
import { addDays, nutritionDay } from '../nutritionModel';
import { TodayEnergy, useTodayExercise } from '../TodayEnergy';
import { AccountWorkoutPlan } from '../AccountWorkoutPlan';
import { SectionBoundary } from '../SectionBoundary';
import { useDataChanged } from '../dataChanges';
import { isUnknownAction } from '../exerciseApi';
import {
  hasRingconnMetrics,
  latestRingconnNight,
  RingconnUnavailableError,
  type RingconnNight,
} from '../ringconnApi';
import {
  DAILY_STEP_GOAL,
  type StepsDay,
  stepsWindowLabel,
  stepsDayLabel,
  stepsSourceLabel,
  stepsSourceSummary,
  stepsUpdatedLabel,
} from '../stepsApi';
import {
  loadWeightPage,
  normalizeWeightMeasurements,
  recordQuickWeight,
  resolveHeadlineWeight,
  type BodyWeightSummary,
  type WeightPage,
} from '../weightApi';
import { StepHistoryDisclosure } from './StepHistoryDisclosure';
import { useStepsHistory } from './useStepsHistory';
import { Sparkline } from '../design/Visuals';


const STALE_SYNC_MS = 36 * 3600000;
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
const shortMonthDay = (dayIso: string) =>
  new Date(`${dayIso}T12:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  });

function isOlderThan36h(dateIso: string, timestampIso?: string, nowMs = Date.now()): boolean {
  if (timestampIso) {
    const ms = Date.parse(timestampIso);
    if (Number.isFinite(ms)) return nowMs - ms > STALE_SYNC_MS;
  }
  const dayEndMs = Date.parse(`${dateIso}T23:59:59Z`);
  return Number.isFinite(dayEndMs) && nowMs - dayEndMs > STALE_SYNC_MS;
}

type FeedRow = {
  id?: string;
  type: string;
  date: string;
  time: string;
  title: string;
  body: string;
  ts: number;
  amount?: number | null;
  currency?: string | null;
  details?: Record<string, unknown>;
};

function InlineErrorLine({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      className="nx-fitness-error"
      role="alert"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '4px 12px',
        padding: '8px 12px',
        borderLeft: '2px solid var(--nx-warm)',
        borderRadius: '0 12px 12px 0',
        background: 'color-mix(in oklab, var(--nx-warm) 9%, transparent)',
        color: 'var(--nx-ink)',
        fontSize: '13.5px',
        lineHeight: 1.4,
      }}
    >
      <span>{message}</span>
      <button
        type="button"
        className="cc-text-button nx-retry-btn"
        onClick={onRetry}
        style={{ minHeight: 44, padding: '0 4px', fontWeight: 600 }}
      >
        Retry
      </button>
    </div>
  );
}

export function FitnessWorkspace({
  openSleep = false,
  onOpenWeight,
}: {
  onOpenWeight: () => void;
  openSleep?: boolean;
}) {
  const sleepSource = useRef<HTMLElement>(null);
  useEffect(() => {
    if (openSleep) { sleepSource.current?.focus({preventScroll:true}); sleepSource.current?.scrollIntoView({block:"center"}); }
  }, [openSleep]);
  const today = nutritionDay();
  const nutrition = useNutritionData();
  const exercise = useTodayExercise();
  const [logExerciseRequest, setLogExerciseRequest] = useState(0);
  const [items, setItems] = useState<FeedRow[] | null>(null);

  const stepsState = useStepsHistory(today, 30);
  const stepsHeading = useRef<HTMLHeadingElement>(null);
  const [archivedStep, setArchivedStep] = useState<StepsDay | null>(null);
  const [selectedStepDate, setSelectedStepDate] = useState<string | null>(null);

  const [weightState, setWeightState] = useState<{
    loading: boolean;
    error: boolean;
    page: WeightPage | null;
    body: BodyWeightSummary | null;
  }>({ loading: true, error: false, page: null, body: null });

  const [sleepState, setSleepState] = useState<{
    status: 'loading' | 'ready' | 'unavailable' | 'error';
    night: RingconnNight | null;
  }>({ status: 'loading', night: null });

  const [weighOpen, setWeighOpen] = useState(false);
  const [weighRaw, setWeighRaw] = useState('');
  const [weighBusy, setWeighBusy] = useState(false);
  const [weighErr, setWeighErr] = useState('');
  const [weighSaved, setWeighSaved] = useState('');
  const loadFeed = useCallback(() => {
    feedRequest({ start: today, end: today })
      .then(d => setItems((d.items || []) as FeedRow[]))
      .catch(() => setItems([]));
  }, [today]);

  const loadWeight = useCallback(() => {
    setWeightState(prev => ({ ...prev, loading: true, error: false }));
    void Promise.allSettled([
      loadWeightPage(),
      libraryRequest<{ body?: BodyWeightSummary }>({ action: 'body_headline_get' }),
    ]).then(([w, b]) => {
      const pageFailed = w.status === 'rejected';
      const bodyFailed = b.status === 'rejected' && !isUnknownAction(b.reason);
      setWeightState(prev => ({
        loading: false,
        error: pageFailed || bodyFailed,
        page: w.status === 'fulfilled' ? w.value : prev.page,
        body: b.status === 'fulfilled' ? (b.value.body ?? null) : prev.body,
      }));
    });
  }, []);

  const loadSleep = useCallback(() => {
    setSleepState(prev => ({ ...prev, status: 'loading' }));
    latestRingconnNight(body => libraryRequest(body), addDays(today, -30), today)
      .then(night => setSleepState({ status: 'ready', night }))
      .catch(err =>
        setSleepState(prev => ({
          status: err instanceof RingconnUnavailableError ? 'unavailable' : 'error',
          night: err instanceof RingconnUnavailableError ? null : prev.night,
        })),
      );
  }, [today]);

  useEffect(() => {
    loadFeed();
    loadWeight();
    loadSleep();
  }, [loadFeed, loadWeight, loadSleep]);

  useDataChanged([], loadSleep);
  useDataChanged(['weight'], loadWeight);
  useDataChanged(['exercise', 'food', 'glucose'], loadFeed);

  const exerciseWithRefresh = ACCOUNT_SESSIONS
    ? {
        ...exercise,
        add: (entry: Parameters<typeof exercise.add>[0]) => { exercise.add(entry); loadFeed(); },
        remove: (id: string) => { exercise.remove(id); loadFeed(); },
      }
    : exercise;

  const latestSteps = stepsState.days[0];
  const activeDate = selectedStepDate ?? latestSteps?.date ?? today;
  const activeSteps = stepsState.days.find(day => day.date === activeDate) ?? (archivedStep?.date === activeDate ? archivedStep : null);
  const windowLabel = activeSteps && stepsWindowLabel(activeSteps);
  const recent7 = useMemo(() => {
    const byDate = new Map(stepsState.days.map(d => [d.date, d]));
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i - 6);
      return { date, day: byDate.get(date) || null };
    });
  }, [stepsState.days, today]);
  function openHistoryDay(day: StepsDay) {
    flushSync(() => {
      setArchivedStep(day.date < addDays(today, -30) ? day : null);
      setSelectedStepDate(day.date);
    });
    stepsHeading.current?.focus({ preventScroll: true });
    stepsHeading.current?.scrollIntoView({ block: 'start' });
  }

  useEffect(() => {
    let frame = 0;
    const focusWeight = () => {
      if (weightState.loading || history.state?.cupcakeFitnessTarget !== 'weight') return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const card = document.getElementById('cc-fitness-weight');
        if (!card) return;
        card.scrollIntoView({ block: 'start', behavior: 'instant' }); card.focus({ preventScroll: true });
        const next = { ...history.state }; delete next.cupcakeFitnessTarget; history.replaceState(next, '');
      });
    };
    focusWeight();
    window.addEventListener('cupcake:fitness-weight', focusWeight);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('cupcake:fitness-weight', focusWeight); };
  }, [weightState.loading]);
  const measurements = useMemo(() => normalizeWeightMeasurements(weightState.page), [weightState.page]);
  const headlineW = useMemo(() => resolveHeadlineWeight(weightState.page, weightState.body), [weightState.page, weightState.body]);
  const trend30 = useMemo(() => {
    const now = Date.now();
    return measurements.filter(m => now - Date.parse(m.measuredAt) <= 30 * 864e5).map(m => m.weightLb);
  }, [measurements]);

  const parsedWeight = Number(weighRaw.trim());
  const weightValid = weighRaw.trim().length > 0 && Number.isFinite(parsedWeight) && parsedWeight >= 40 && parsedWeight <= 999;

  const submitWeighIn = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!weightValid || weighBusy) return;
    setWeighBusy(true);
    setWeighErr('');
    setWeighSaved('');
    try {
      await recordQuickWeight(parsedWeight);
      setWeighRaw('');
      setWeighOpen(false);
      setWeighSaved(`Saved ${parsedWeight.toFixed(1)} lb`);
      loadWeight();
    } catch (e) {
      setWeighErr(e instanceof Error ? e.message : 'Could not save weigh-in right now.');
    } finally {
      setWeighBusy(false);
    }
  };

  const nowMs = Date.now();
  const stepPct = activeSteps ? Math.min(100, Math.floor(activeSteps.count / DAILY_STEP_GOAL * 100)) : 0;
  const stepGoalMet = Boolean(activeSteps && activeSteps.count >= DAILY_STEP_GOAL);
  const stepsStale = Boolean(!selectedStepDate && activeSteps && isOlderThan36h(activeSteps.date, activeSteps.updatedAt, nowMs));
  const sleepNight = sleepState.night;
  const validSleepNight = sleepNight && hasRingconnMetrics(sleepNight) ? sleepNight : null;
  const sleepStale = Boolean(validSleepNight && isOlderThan36h(validSleepNight.nightId, validSleepNight.capturedAt, nowMs));
  const hasConnectedHealthState = Boolean(
    latestSteps ||
    validSleepNight ||
    measurements.some(m => m.basis === 'health_connect' || m.source.toLowerCase().includes('health')),
  );
  const emptyStepsLabel = selectedStepDate
    ? `No step reading for ${stepsDayLabel(selectedStepDate)}.`
    : validSleepNight
      ? `Last synced ${shortMonthDay(validSleepNight.nightId)} · Check Health Connect in Settings`
      : hasConnectedHealthState
        ? 'No recent steps synced · Check Health Connect in Settings'
        : 'No steps synced in the last 30 days. Connect Apple Health or Health Connect in Settings → Connections.';
  const sleepMissingConnected = sleepState.status === 'ready' && !validSleepNight && hasConnectedHealthState;

  return (
    <section className="nx-fitness" aria-label="Fitness">
      <header className="nx-fitness-head">
        <div>
          <span className="cc-eyebrow">Movement &amp; body</span>
          <h2>Fitness</h2>
        </div>
        <button
          type="button"
          className="cc-primary nx-fitness-log-btn"
          onClick={() => setLogExerciseRequest(n => n + 1)}
        >
          <Dumbbell size={16} aria-hidden="true" />
          <span>Log exercise</span>
        </button>
      </header>

      <div className="nx-fitness-top">
      <article className="cc-card nx-steps-card" aria-label="Steps" data-goal-met={stepGoalMet}>
        <div className="cc-heading-row">
          <h3 className="cc-card-title" ref={stepsHeading} tabIndex={-1}>
            <Footprints size={16} aria-hidden="true" />
            <span>{activeDate === today ? 'Steps today' : `Steps · ${stepsDayLabel(activeDate)}`}</span>
          </h3>
          <button
            type="button"
            className="cc-text-button"
            disabled={stepsState.status === 'loading'}
            onClick={stepsState.reload}
            aria-label="Refresh steps"
          >
            <RefreshCw size={14} aria-hidden="true" className={stepsState.status === 'loading' ? 'is-spinning' : undefined} />
            <span>Refresh</span>
          </button>
        </div>

        {stepsState.status === 'loading' && !latestSteps ? (
          <p className="cc-muted" role="status">Checking synced steps…</p>
        ) : stepsState.status === 'unavailable' ? (
          <p className="cc-muted">Steps sync isn’t enabled on this account yet. Connect Apple Health or Health Connect in Settings → Connections.</p>
        ) : stepsState.status === 'error' && !latestSteps ? (
          <InlineErrorLine message="Couldn't load steps right now." onRetry={stepsState.reload} />
        ) : !activeSteps ? (
          <div className="nx-steps-empty">
            <strong className="nx-steps-big">—</strong>
            <p className="cc-muted">{emptyStepsLabel}</p>
          </div>
        ) : (
          <>
            <div className="nx-steps-hero">
              <div aria-live="polite" aria-atomic="true">
                <strong className="nx-steps-big">{fmtInt(activeSteps.count)}</strong>
                <span className="nx-steps-goal">
                  {stepGoalMet && <Check size={14} aria-hidden="true" />}
                  {stepGoalMet ? `${fmtInt(DAILY_STEP_GOAL)} goal reached` : `of ${fmtInt(DAILY_STEP_GOAL)} goal (${stepPct}%)`}
                </span>
              </div>
              <div className="nx-steps-meta">
                <span className="nx-steps-source">{stepsSourceSummary(activeSteps)}</span>
                <small>{stepsUpdatedLabel(activeSteps, nowMs)}</small>
                {windowLabel && <small>{windowLabel}</small>}
              </div>
            </div>

            <div className="nx-steps-bar" role="progressbar" aria-valuenow={Math.min(activeSteps.count, DAILY_STEP_GOAL)} aria-valuetext={`${fmtInt(activeSteps.count)} of ${fmtInt(DAILY_STEP_GOAL)} steps`} aria-valuemin={0} aria-valuemax={DAILY_STEP_GOAL} aria-label="Daily step progress">
              <i style={{ width: `${stepPct}%` }} />
            </div>

            {stepsState.status === 'error' && (
              <InlineErrorLine message="Couldn't load steps right now." onRetry={stepsState.reload} />
            )}

            {stepsStale && (
              <p className="nx-stale-note cc-muted cc-small" role="status" style={{ margin: 0 }}>
                Last synced {shortMonthDay(activeSteps.date)} · Check Health Connect in Settings
              </p>
            )}

            {activeSteps.sources && activeSteps.sources.length > 1 && (
              <div className="nx-steps-sources" aria-label="Synced devices">
                {activeSteps.sources.map(src => (
                  <span key={src.source} className={src.source === (activeSteps.winningSource || activeSteps.source) ? 'is-winner' : undefined}>
                    {stepsSourceLabel(src.source)} · {fmtInt(src.count)}
                  </span>
                ))}
              </div>
            )}
          </>
        )}

        {(latestSteps || stepsState.status === 'ready') && (
          <>
            <div className="nx-steps-week" role="group" aria-label="Select a day from the last seven days">
              {recent7.map(({ date, day }) => {
                const label = date === today ? 'Today' : stepsDayLabel(date);
                const weekday = date === today ? 'Today' : label.split(',')[0];
                const reached = day !== null && day.count >= DAILY_STEP_GOAL;
                return (
                  <button type="button" key={date} className="nx-steps-col"
                    data-goal-met={reached} data-no-reading={!day} aria-pressed={date === activeDate}
                    aria-label={`${label}, ${day ? `${fmtInt(day.count)} steps${reached ? ', goal reached' : ''}` : 'no reading'}`}
                    onClick={() => setSelectedStepDate(date)}>
                    <small>{weekday}</small>
                    <strong aria-hidden="true">{Number(date.slice(-2))}</strong>
                    <span className="nx-step-day-progress" aria-hidden="true">
                      {day && day.count > 0 && <i style={{ width: `${Math.min(100, day.count / DAILY_STEP_GOAL * 100)}%` }} />}
                    </span>
                  </button>
                );
              })}
            </div>
            <StepHistoryDisclosure phoneAverage={stepsState.phoneAverage} today={today} days={stepsState.days} selectedDate={activeDate} onSelect={openHistoryDay} />
          </>
        )}
      </article>

      <article className="cc-card nx-fitness-weight" aria-label="Weight" id="cc-fitness-weight" tabIndex={-1}>
        <div className="cc-heading-row">
          <h3 className="cc-card-title">
            <Scale size={16} aria-hidden="true" />
            <span>Weight</span>
          </h3>
          <button type="button" className="cc-text-button" onClick={onOpenWeight}>
            <span>Full history</span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="nx-fitness-weight-row">
          <div>
            <strong className="nx-fitness-weight-val">
              {weightState.loading && !headlineW ? '—' : headlineW ? headlineW.valueLb.toFixed(1) : '—'}
              {headlineW && <small> lb</small>}
            </strong>
            {weightState.loading && !headlineW ? (
              <span className="cc-muted cc-small">Checking weight…</span>
            ) : weightState.error && !headlineW ? null : (
              <span className="cc-muted cc-small">
                {headlineW
                  ? headlineW.deltaLb !== null
                    ? `${headlineW.deltaLb <= 0 ? '▼ −' : '▲ +'}${Math.abs(headlineW.deltaLb).toFixed(1)} lb this week`
                    : headlineW.label
                  : 'No weigh-in logged yet'}
              </span>
            )}
          </div>
          {trend30.length >= 2 && (
            <div className="nx-fitness-spark" aria-hidden="true">
              <Sparkline values={trend30} width={132} height={36} />
              <small>30 days</small>
            </div>
          )}
        </div>

        {weightState.error && (
          <InlineErrorLine message="Couldn't load weight right now." onRetry={loadWeight} />
        )}

        {weighSaved && <p className="nx-fitness-saved" role="status">{weighSaved}</p>}

        {!weighOpen ? (
          <div className="nx-fitness-weight-actions">
            <button type="button" className="cc-secondary" onClick={() => { setWeighOpen(true); setWeighSaved(''); }}>
              Quick weigh-in
            </button>
          </div>
        ) : (
          <form className="nx-fitness-weigh-form" onSubmit={e => void submitWeighIn(e)}>
            <label className="cc-label">
              <span>Current weight (lb)</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="40"
                max="999"
                disabled={weighBusy}
                value={weighRaw}
                placeholder={headlineW ? headlineW.valueLb.toFixed(1) : 'e.g. 198.4'}
                onChange={e => { setWeighRaw(e.target.value); setWeighErr(''); }}
              />
            </label>
            {weighErr && <p className="cc-error" role="alert">{weighErr}</p>}
            <div className="nx-fitness-weight-actions">
              <button type="submit" className="cc-primary" disabled={!weightValid || weighBusy}>
                {weighBusy ? 'Saving…' : 'Save weigh-in'}
              </button>
              <button type="button" className="cc-secondary" disabled={weighBusy} onClick={() => setWeighOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </article>
      </div>

      <section ref={sleepSource} aria-label="Sleep sync" tabIndex={-1}>
      {openSleep && <><h2>Sleep sync</h2><p className="cc-muted">{validSleepNight ? `Last RingConn night · ${shortMonthDay(validSleepNight.nightId)}` : sleepState.status === 'loading' ? 'Checking your RingConn sleep source…' : 'No RingConn night available.'}</p></>}
      {sleepState.status === 'error' ? (
        <InlineErrorLine message="Couldn't load RingConn sleep sync right now." onRetry={loadSleep} />
      ) : sleepStale && validSleepNight ? (
        <p className="nx-stale-note cc-muted cc-small" role="status" style={{ margin: 0 }}>
          RingConn last synced {shortMonthDay(validSleepNight.nightId)} · Open RingConn app to sync
        </p>
      ) : sleepMissingConnected ? (
        <p className="nx-stale-note cc-muted cc-small" role="status" style={{ margin: 0 }}>
          No recent RingConn sleep · Open RingConn app to sync
        </p>
      ) : null}
      </section>

      <SectionBoundary label="Exercise & energy">
        <TodayEnergy
          items={items}
          nutrition={nutrition}
          exercise={exerciseWithRefresh}
          openLogRequest={logExerciseRequest}
        />
      </SectionBoundary>

      {ACCOUNT_SESSIONS && (
        <SectionBoundary label="Workout plan">
          <AccountWorkoutPlan />
        </SectionBoundary>
      )}
    </section>
  );
}
