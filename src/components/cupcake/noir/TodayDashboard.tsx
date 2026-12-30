import { useWeighInDraft } from '../useWeighInDraft';
import { usePopupViewport } from '../usePopupViewport';
/** Today's readings, next step and optional daily commitment for the account app. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, Dumbbell, Footprints, Lightbulb, PhoneMissed, Radio, RotateCw, Scale, X } from 'lucide-react';
import { spendSourceLabel } from '../savesModel';
import { BarChart, TrendChart, type ChartScrub } from './NoirCharts';
import { libraryRequest } from '../library';
import { hasAppleWeighIn, loadWeightPage, normalizeWeightMeasurements, resolveHeadlineWeight, type BodyWeightSummary, type WeightPage } from '../weightApi';
import { parseGlucoseEntries, type GlucoseReading } from '../glucoseApi';
import { parseRingconnNight, type RingconnNight } from '../ringconnApi';
import { DAILY_STEP_GOAL, stepReadingTime, stepsSourceLabel, stepsSourceSummary, stepsTodayCaption, type StepsDay } from '../stepsApi';
import { addDays, foodDayCoverageReady, uncountedPhotoNotice, lastLoggedMeal, nutritionDay, nutritionDays, type NutritionHistory, type NutritionSettings } from '../nutritionModel';
import type { useStepsHistory } from './useStepsHistory';
import { PhotoScanMark } from '../MealPhotoScan';
import { useSubmittedMealPhotos } from './useSubmittedMealPhotos';
import { useDataChanged } from '../dataChanges';
import { useBackClose } from '../nativeFeel';
import { PullRefresh } from '../PullRefresh';
import { Sparkline } from '../design/Visuals';
import { useNowMinute } from '../useNowMinute';
import {
  dismissWeighReminder, readWeighReminderDismissal, useMorningWeighReminder,
  useTodayGuidance, useNextStepVisible, useTodayScore, useTodaySection,
} from '../todayGuidancePreference';
import { useDailySleep, recordedSleepMinutes, sleepDuration, sleepSourceLabel } from '../useDailySleep';
import './noir-today.css';
import './today-devices.css';
import { useLab } from '../labsFlags';
import { callHistoryUrl, openMissedCalls } from '../phoneCallHistory';
import type { TodayRecapSnapshot } from './WelcomeBack';
import type { CSSProperties } from 'react';
import { calorieState, stepInk } from './metricProgress';
import { SavedMealDialog } from '../SavedMealDialog';
import { MultiDial, UnavailableReadings, type DialMetric } from './MultiDial';
import { FAST_GOAL_MIN, GLUCOSE_FRESH_MS, SLEEP_TARGET_MIN, ageLabel, durationLabel, durationParts, glucoseSourceLabel, sleepVerdict } from './dialReadings';
import { DialScene } from './DialScene';
import { useDialMealBackdrop } from './useDialMealPhotos';
import { LivingSkyCanvas } from './LivingSkyCanvas';
import { TodayCommitmentBar } from './TodayCommitmentBar';
import './today-layout.css';
import { DayDiary } from './DayDiary';
import { BookOpen, ChevronDown } from 'lucide-react';
import { TodayNutrition } from './TodayNutrition';
import { TalkMealCheck } from './TalkMealCheck';
import type { TodayTone } from '../onboarding/model';
import { TodayNextStep } from './TodayNextStep';
import { commitmentActionKind, commitmentSuggestions, resolveLivingSky } from './livingSky';
import { commitmentProgress, shouldShowWeighReminder, stepCommitmentTarget } from './todayProgress';
import { useTodayCommitment } from './todayCommitment';
import { useAccountSky } from '../accountSkyPreference';
import { useMealEnergyClock } from '../useMealEnergyClock';
import { mealTimer, dayBalance } from '../mealRhythm';
import { MealRhythm } from './MealRhythm';
import { useFastingSchedule } from '../useFastingSchedule';
import { clockScore, singleDay } from '../clockPeriod';
import { useApprovedWidget, useWidgetScore, type ScoreShortcut } from '../widgetScoreSync';
import { WidgetScore } from '../WidgetScore';
import { clockScoreMeals } from '../clockScoreMeals';
import { useClockReport } from '../useClockReport';
import { fastingWindow } from '../fastingScheduleModel';
import { TodaySpending, TodaySpendButton } from './TodaySpending';
import { TodayScreenTime } from './TodayScreenTime';
import './noir-elevate.css';
import './noir-recap.css';
import './living-sky.css';

const TZ = 'America/Chicago';
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
const shortDay = (day: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${day}T12:00:00Z`));
const shortDate = (ms: number) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(new Date(ms));
const clock = (ms: number) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)).replace(' AM', 'a').replace(' PM', 'p');
/** The dial's big figure for a duration: "1 h 34 m" with the units set small, like every other unit on the dial. */
const bigDuration = (minutes: number) => { const { h, m } = durationParts(minutes); return <>{h}<sub>h</sub>{m}<sub>m</sub></>; };

/** Money spent today, as the account feed reports it. `amount` null means nothing has been reported. */
export type TodaySpend = { amount: number | null; count: number; lastTime: string | null; lastTitle: string | null; source: string; checkedAt: number | null; loading: boolean; failed: boolean; onRefresh: () => void; onOpen: () => void };
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
/** "14:05" from the feed becomes "2:05p". Anything else is shown as given. */
const feedClock = (t: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(t); if (!m) return t; const h = Number(m[1]); return `${h % 12 || 12}:${m[2]}${h < 12 ? 'a' : 'p'}`; };

/** Keep custom goals on whole-hour marks. Empty slots retain their true angles. */
function hourScale(hours: number) {
  const marks = new Set([0,1,2,3,4].map(n => Math.round(n * hours / 4)));
  return Array.from({ length: hours + 1 }, (_, h) => h === 0 ? '0' : marks.has(h) ? h + 'h' : '');
}

type Nutrition = { historyCheckedAt: number | null; refreshSince: (since: number) => void; history: NutritionHistory | null; settings: NutritionSettings; loading: boolean; refreshing?: boolean; stale?: boolean; historyError?: string; error?: string; reload?: () => void };
type SignalErrors = { weight: boolean; steps: boolean; glucose: boolean; nights: boolean };
type SignalsState = { weightPage: WeightPage | null; body: BodyWeightSummary | null; loaded: boolean; glucose: GlucoseReading[] | null; nights: RingconnNight[] | null; steps: StepsDay | null; errors: SignalErrors };
type Signals = SignalsState & { stepsStatus: ReturnType<typeof useStepsHistory>['status']; retrySignals: () => void; retrySteps: () => void };

function useSignals(steps: ReturnType<typeof useStepsHistory>): Signals {
  const [signals, setSignals] = useState<Omit<SignalsState, 'steps' | 'errors'> & { errors: Omit<SignalErrors, 'steps'> }>({
    weightPage: null,
    body: null,
    loaded: false,
    glucose: null,
    nights: null,
    errors: { weight: false, glucose: false, nights: false },
  });
  const [version, setVersion] = useState(0);
  const retrySignals = useCallback(() => setVersion(v => v + 1), []);
  useDataChanged(['weight', 'glucose', 'exercise'], retrySignals);
  useEffect(() => {
    let live = true;
    const today = nutritionDay(), start = addDays(today, -13);
    void Promise.allSettled([
      loadWeightPage(),
      libraryRequest<{ body?: BodyWeightSummary }>({ action: 'body_headline_get' }),
      libraryRequest<{ entries?: unknown }>({ action: 'glucose_manual_list', start: new Date(Date.now() - 14 * 864e5).toISOString(), limit: 50 }),
      libraryRequest<{ entries?: unknown }>({ action: 'ringconn_night_list', start, end: today }),
    ]).then(([w, b, g, n]) => {
      if (!live) return;
      setSignals({
        weightPage: w.status === 'fulfilled' ? w.value : null,
        body: b.status === 'fulfilled' ? b.value.body ?? null : null,
        loaded: true,
        glucose: g.status === 'fulfilled' ? parseGlucoseEntries(g.value.entries) : [],
        nights: n.status === 'fulfilled' && Array.isArray(n.value.entries) ? n.value.entries.map(parseRingconnNight).filter((x): x is RingconnNight => !!x && x.asleepMinutes !== null).sort((a, b) => a.nightId.localeCompare(b.nightId)) : [],
        errors: {
          weight: w.status === 'rejected' || b.status === 'rejected',
          glucose: g.status === 'rejected',
          nights: n.status === 'rejected',
        },
      });
    });
    return () => { live = false; };
  }, [version]);
  return { ...signals, stepsStatus: steps.status, steps: steps.days.find(d => d.date >= addDays(nutritionDay(), -6)) ?? null, errors: { ...signals.errors, steps: steps.status === 'error' }, retrySteps: steps.reload, retrySignals };
}

function useScrollAtmosphere() {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const apply = () => {
      raf = 0;
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const opacity = Math.max(0.12, Math.min(1, 1 - (y / 260) * 0.88));
      document.documentElement.style.setProperty('--nx-atmo-opacity', opacity.toFixed(3));
    };
    const onScroll = () => { if (!raf) raf = window.requestAnimationFrame(apply); };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      document.documentElement.style.removeProperty('--nx-atmo-opacity');
    };
  }, []);
}

function QuickWeighSheet({ open, latestLb, deltaLb, deltaRef, subtitle, trend, onClose, onOpenHistory, onSaved }: {
  open: boolean; latestLb: number | null; deltaLb: number | null; deltaRef: string | null; subtitle: string; trend: number[];
  onClose: () => void; onOpenHistory: () => void; onSaved: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  usePopupViewport(ref, open);
  const weighDraft = useWeighInDraft(open);
  const inputRef = useRef<HTMLInputElement>(null);
  const [raw, setRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useBackClose(open && !busy, onClose);
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    setError('');
    setRaw('');
    if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
    const prev = document.body?.style.overflow ?? '';
    if (document.body) document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 40);
    return () => {
      window.clearTimeout(focusTimer);
      if (dialog.open) dialog.close();
      if (document.body) document.body.style.overflow = prev;
    };
  }, [open]);
  const parsed = Number(raw.trim());
  const valid = raw.trim().length > 0 && Number.isFinite(parsed) && parsed >= 40 && parsed <= 999;
  const save = async () => {
    if (!valid || busy || weighDraft.saving) return;
    setBusy(true); setError('');
    try {
      if (!await weighDraft.save(parsed)) return;
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save weight right now.');
    } finally {
      setBusy(false);
    }
  };
  return <dialog ref={ref} className="nx-weigh-sheet" aria-label="Log a weigh-in"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={event => { if (!busy && event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose(); } }}>
    {open && <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <header>
        <div><small>Weight</small><h3>Log a weigh-in</h3></div>
        <button type="button" className="nx-recap-close" aria-label="Close weigh-in" disabled={busy} onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </header>
      {(latestLb !== null || trend.length >= 2) && <div className="nx-weigh-summary">
        <div>
          <strong>{latestLb !== null ? latestLb.toFixed(1) : '—'}{latestLb !== null && <small> lb</small>}</strong>
          <span>{subtitle}</span>
          {deltaLb !== null && <em className={deltaLb <= 0 ? 'is-good' : 'is-warn'}>{deltaLb <= 0 ? '▼ −' : '▲ +'}{Math.abs(deltaLb).toFixed(1)} lb {deltaRef}</em>}
        </div>
        {trend.length >= 2 && <div className="nx-weigh-spark" aria-hidden="true"><Sparkline values={trend} width={140} height={36} /><small>Scale · 30 days</small></div>}
      </div>}
      <label className="nx-weigh-field">
        <span>Current weight (lb)</span>
        <input ref={inputRef} type="number" inputMode="decimal" step="0.1" min="40" max="999" disabled={busy}
          value={raw} placeholder={latestLb !== null ? latestLb.toFixed(1) : 'e.g. 198.4'} onChange={e => { setRaw(e.target.value); setError(''); }} />
      </label>
      {error && <p className="cc-error" role="alert">{error}</p>}
      <div className="nx-weigh-actions">
        <button type="submit" className="is-primary" disabled={!valid || busy}>{busy ? 'Saving…' : 'Save weight'}</button>
        <button type="button" disabled={busy} onClick={() => { onClose(); onOpenHistory(); }}>Full history →</button>
      </div>
    </form>}
  </dialog>;
}

function TodayClockScore({ score, onOpen, checking }: { checking: boolean; score:ReturnType<typeof clockScore>; onOpen:()=>void }) {
  const { points, provisional, fasting, foodLogOnly } = score;
  if (points === null) return null;
  const label = foodLogOnly ? 'Food log only, ' + foodLogOnly : fasting?.only ? 'Fasting progress' : provisional ? 'Provisional Clock score' : 'Clock score';
  return <button type="button" className="nx-today-score" onClick={onOpen}
    aria-busy={checking} aria-label={checking ? 'Checking food log. Open Clock' : label + ', ' + points + ' out of 100. Open Clock'}>
    <span>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="19"/>
        <circle cx="22" cy="22" r="19" pathLength="100" strokeDasharray={(checking ? 0 : points) + ' 100'}/>
      </svg>
      {checking ? '…' : points}
    </span>
    {checking ? <b>Score<small>Checking</small></b> : foodLogOnly ? <b>Food log<small>{foodLogOnly}</small></b> :
      <b>Score<small>{fasting?.only ? 'Fasting' : provisional ? 'So far' : 'Clock'}</small></b>}
    <ChevronRight size={14} aria-hidden="true"/>
  </button>;
}

function deviceStatus(status: string) {
  return status === 'partial' ? 'Partial' : status === 'review' ? 'Check' : 'No data';
}

function TodayStepDevices({ day }: { day: StepsDay }) {
  const readings = day.deviceReadings;
  if (!readings) return null;
  const highest = Math.max(0, ...readings.map(r => r.status === 'verified' ? r.count ?? 0 : 0));
  const applied = day.source === 'owner-reported'
    ? !!day.untrackedSteps && highest === day.deviceSteps && highest + day.untrackedSteps === day.count
    : highest === day.count;
  return <span className="nx-today-devices" aria-hidden="true">
    {readings.map(r => {
      const valid = r.status === 'verified' && r.count !== null;
      const at = stepReadingTime(r);
      return <span key={r.source} data-source={r.source} data-best={applied && valid && r.count === highest || undefined}>
        <span>{stepsSourceLabel(r.source)}</span>
        {valid ? <b>{fmtInt(r.count!)}</b> : <em>{deviceStatus(r.status)}</em>}
        <i><span style={{ width: (valid && highest ? 100 * r.count! / highest : 0) + '%' }}/></i>
        <small>{valid ? at ?? 'Time unknown' : r.status === 'missing' ? 'Awaiting sync' :
          r.status === 'review' ? 'Excluded' : 'Incomplete'}</small>
      </span>;
    })}
  </span>;
}

export function TodayDashboard({ onAndroidSteps, stepsHistory, scoreShortcut, spend, name, assistantName, sassy, coachingStyle, nutrition, mealHint, missedCallsCount = 0, more, onCamera, onTalk, talkDisabled = false, onRecord, onExercise, onTip, onOpenFood, onOpenClock, onOpenHistory, onOpenWeight, onOpenFitness, onOpenSleep, onRecapSnapshot, weighRequest = 0, onWeighRequestHandled }: {
  scoreShortcut?: ScoreShortcut;
  spend?: TodaySpend; name: string; assistantName: string; sassy: boolean; coachingStyle?: TodayTone | null; nutrition: Nutrition; mealHint: string | null; missedCallsCount?: number;
  onAndroidSteps?: () => void;
  stepsHistory: ReturnType<typeof useStepsHistory>;
  more?: { open: boolean; toggle: () => void };
  onCamera: () => void; onTalk: React.MouseEventHandler<HTMLButtonElement>; talkDisabled?:boolean; onRecord: () => void; onExercise: () => void; onTip: () => void; onOpenFood: () => void; onOpenClock?: () => void; onOpenHistory: () => void; onOpenWeight?: () => void; onOpenFitness?: () => void; onOpenSleep?: (date: string) => void;
  onRecapSnapshot?: (snapshot: TodayRecapSnapshot) => void;
  weighRequest?: number;
  onWeighRequestHandled?: () => void;
}) {
  const photoProcessing = useSubmittedMealPhotos(nutrition.history);
  const showGuidance=useTodayGuidance();
  const nextStepVisible = useNextStepVisible();
  const showScore = useTodayScore();
  const showMeals = useTodaySection('meals');
  const showActivity = useTodaySection('activity');
  const showSpending = useTodaySection('spending');
  const showTrends = useTodaySection('trends');
  const morningWeigh = useMorningWeighReminder();
  const reviewCalls = useLab('missed-call-review');
  const stepsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (window.history.state?.cupcakeReturnControl === 'steps') {
      stepsButton.current?.focus({ preventScroll: true });
    }
  }, []);
  const openSteps = () => {
    window.history.replaceState({ ...window.history.state, cupcakeReturnControl: 'steps' }, '');
    const before = window.location.href;
    onOpenFitness?.();
    if (window.location.href !== before) {
      window.history.replaceState({ ...window.history.state, cupcakeFitnessTarget: 'steps' }, '');
    }
  };
  useScrollAtmosphere();
  const [boundary, setBoundary] = useState(0);
  const timeAnchor = useMemo(() => ({ history: nutrition.history, boundary }), [nutrition.history, boundary]);
  const nowMs = useNowMinute(timeAnchor);
  const signals = useSignals(stepsHistory);
  const [diaryOpen, setDiaryOpen] = useState(false);
  const [talkMealVisible, setTalkMealVisible] = useState(false);
  const [clockMealId, setClockMealId] = useState<string | null>(null);
  const [weighOpen, setWeighOpen] = useState(false);
  const [weighReminderDismissed, setWeighReminderDismissed] = useState(readWeighReminderDismissal);
  const [weighSavedDay, setWeighSavedDay] = useState<string | null>(null);
  useEffect(() => {
    if (!weighRequest) return;
    setWeighOpen(true);
    onWeighRequestHandled?.();
  }, [weighRequest, onWeighRequestHandled]);
  const [skyPref, setSkyPref] = useAccountSky();
  const openWeightHistory = onOpenWeight ?? onOpenHistory;
  const today = nutritionDay(new Date(nowMs));
  const dailyGoal = useTodayCommitment(today);
  const { commitment, commit, toggleDone, clear } = dailyGoal;
  const days14 = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)), [today]);
  const intake = useMemo(() => nutrition.history ? nutritionDays(nutrition.history.meals, days14, nutrition.settings, new Date(nowMs)) : null, [nutrition.history, nutrition.settings, days14, nowMs]);
  const day = intake?.[intake.length - 1] || null;
  const foodError = nutrition.stale || (nutrition.historyError ?? nutrition.error);
  const completeIntake = !foodError && !!nutrition.history && foodDayCoverageReady(nutrition.history, today) && !!day?.knownCalorieCount && !day.partial;
  const uncountedPhotos = uncountedPhotoNotice(nutrition.history, today);
  const target = day?.target ?? null, eaten = day?.calories ?? 0, left = target !== null && completeIntake ? target - eaten : null;
  const pace = target && day ? eaten / target - Math.min(1, Math.max(0, (day.elapsedFraction - 0.25) / 0.65)) : null;
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date(nowMs)));
  const expected = completeIntake && target && day ? Math.min(1, Math.max(0, (day.elapsedFraction - 0.25) / 0.65)) : null;
  const scale = target ? [0, 1, 2, 3].map(i => fmtInt(target * i / 3 / 10) === '0' ? '0' : fmtInt(Math.round(target * i / 3 / 10) * 10)) : [];
  const dateLine = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(nowMs));

  const weight = useMemo(() => normalizeWeightMeasurements(signals.weightPage), [signals.weightPage]);
  const headlineW = useMemo(() => resolveHeadlineWeight(signals.weightPage, signals.body), [signals.weightPage, signals.body]);
  const latestScaleW = headlineW?.latestScale ?? (weight.length ? weight[weight.length - 1] : null);
  const wDelta = headlineW?.deltaLb ?? null;
  const w30 = useMemo(() => weight.filter(m => nowMs - Date.parse(m.measuredAt) <= 30 * 864e5).map(m => m.weightLb), [weight, nowMs]);
  const w90 = weight.filter(m => nowMs - Date.parse(m.measuredAt) <= 90 * 864e5);
  const glucose = signals.glucose || [], latestG = glucose[glucose.length - 1];
  // Dated recap owns the result. Ring history is comparison data, never a substitute for a missing night.
  const priorNights = (signals.nights || []).filter(n => n.nightId < today);
  const avgSleep = priorNights.length ? priorNights.reduce((sum, n) => sum + n.asleepMinutes!, 0) / priorNights.length : null;
  const dailySleep = useDailySleep(today);
  const sleepMinutes = recordedSleepMinutes(dailySleep.sleep);
  const duration = sleepDuration(dailySleep.sleep);
  const sessionOnly = duration !== null && sleepMinutes === null;
  const sleepSource = dailySleep.sleep ? sleepSourceLabel(dailySleep.sleep) : '';
  const sleepMissing = dailySleep.loading ? 'Checking sleep…' : dailySleep.sleep?.reason === 'collecting' ? 'Phone is still collecting sleep' : dailySleep.error || dailySleep.sleep?.status === 'unavailable' ? 'Couldn’t load sleep' : dailySleep.sleep?.status === 'recorded' ? 'Sleep recorded. Duration unavailable.' : 'No sleep recorded for last night';
  const inRange = glucose.length ? Math.round(glucose.filter(g => g.valueMgDl >= 70 && g.valueMgDl <= 140).length / glucose.length * 100) : null;

  const foodReadStatus = nutrition.history ? null : nutrition.error ? 'Couldn’t load food log' : 'Loading food log…';
  const nutritionError = Boolean(foodError && (!day || !day.meals.length));
  const dialLabel = nutritionError
    ? 'Calories could not load today'
    : target !== null
      ? `${fmtInt(eaten)} calories eaten today, ${fmtInt(target)} calorie goal`
      : `${fmtInt(eaten)} calories eaten today`;
  const status = nutritionError
    ? 'Couldn’t load food log'
    : !day || !day.meals.length
      ? (mealHint ? `${mealHint} time` : 'Nothing logged yet')
      : pace === null
        ? `${day.mealCount} ${day.mealCount === 1 ? 'meal' : 'meals'} logged`
        : pace > 0.12 ? 'Ahead of pace' : pace < -0.2 ? 'Room to eat' : 'On pace';

  const schedule = useFastingSchedule(true,true);
  const { steady, displayPlan } = schedule;
  const [selectedMetric, setMetric] = useState<DialMetric['tone']>();
  const chosenMetric = selectedMetric ?? (steady ? 'cal' : 'fast');
  const openFoodSection = (id: 'meal-energy-clock' | 'fasting-schedule' | 'daily-burn') => {
    onOpenFood();
    const url = new URL(location.href);
    if (url.searchParams.get('tab') !== 'snap') return;
    if (url.searchParams.get('view') === 'receipts') {
      for (const key of ['view', 'receipt', 'transaction', 'receiptTab']) url.searchParams.delete(key);
    }
    url.hash = id;
    window.history.replaceState(window.history.state, '', url);
  };
  const pullArea = useRef<HTMLElement>(null);
  const [intakeScrub, setIntakeScrub] = useState<ChartScrub | null>(null);
  const [glucoseScrub, setGlucoseScrub] = useState<ChartScrub | null>(null);
  const [weightScrub, setWeightScrub] = useState<ChartScrub | null>(null);
  // Score and pay share the same signed-in Clock snapshot, even with one tile hidden.
  const widget = useApprovedWidget();
  const needsClock = widget || scoreShortcut || (showScore && onOpenClock) || (showSpending && spend);
  const clockScope = needsClock && (dailyGoal.revision !== null || dailyGoal.message)
    ? schedule.generation + '/' + dailyGoal.revision : null;
  const { report, retry: retryClock } = useClockReport(singleDay(today), clockScope);
  const planned = useMemo(() => displayPlan ? fastingWindow(displayPlan,nowMs) : null, [displayPlan,nowMs]);
  const scoreGoal = schedule.plan ? schedule.plan.hours*60 : FAST_GOAL_MIN;
  const goalHours = displayPlan?.hours ?? FAST_GOAL_MIN / 60, FAST_GOAL = goalHours * 60;
  const foodIssue = photoProcessing ? 'Checking your meal photo…' : foodError ? 'Refresh your food log' : null;
  const blocked = foodIssue ?? (schedule.enabled && !schedule.ready ? schedule.error ? 'Check your schedule' : 'Loading schedule…' : null);
  const timer = useMemo(() => mealTimer(nutrition.history, nowMs, goalHours, !!foodError), [nutrition.history, nowMs, goalHours, foodError]);
  // A snack on another device can reset this interval. Verify the food log once
  // across the boundary before lighting any ring or publishing the widget score.
  const { historyCheckedAt, refreshSince } = nutrition;
  const checkAt = !blocked && timer.phase === 'reached' && (historyCheckedAt === null || historyCheckedAt < timer.end)
    ? timer.end : null;
  useEffect(() => {
    if (checkAt !== null) refreshSince(checkAt);
  }, [checkAt, refreshSince]);
  const checking = checkAt !== null || !!nutrition.refreshing;
  const planIssue = blocked ?? (checking ? 'Checking food log…' : null);
  // A meal can land partway through a minute. Wake at the exact goal as well as on the normal minute tick.
  useEffect(() => {
    if (timer.end === null || timer.phase === 'reached' || planIssue) return;
    const id = window.setTimeout(() => setBoundary(t => t + 1), Math.max(0, Math.ceil(timer.end - Date.now())));
    return () => window.clearTimeout(id);
  }, [timer.end, timer.phase, planIssue]);
  const lastMealName = timer.last?.displayTitle || timer.last?.description;
  const lastMealAt = timer.start, activeFastMin = blocked ? null : timer.minutes;
  // Never celebrate while the goal-boundary food check is pending.
  const pastGoal = !steady && !planIssue ? timer.pastGoalMinutes : null;
  const goalText = pastGoal === null ? null : pastGoal === 0 ? 'Goal reached!' : durationLabel(pastGoal) + ' past goal';
  const balanceIssue = foodIssue ?? (checking ? 'Checking food log…' : nutrition.error ? 'Retry nutrition settings' : null);
  const energy = useMemo(() => dayBalance(nutrition.history, day, nowMs, !!balanceIssue), [nutrition.history, day, nowMs, balanceIssue]);
  // One calculation serves both the visible tile and the optional launcher snapshot.
  const needsScore = Boolean(showScore || widget || scoreShortcut);
  const scoreMeals = useMemo(() => report && needsScore
    ? clockScoreMeals(foodError ? null : nutrition.history,today,today,nowMs) : null,
    [report,needsScore,foodError,nutrition.history,today,nowMs]);
  const score = useMemo(() => report && needsScore ? clockScore(report,scoreMeals,scoreGoal) : null,
    [report,needsScore,scoreMeals,scoreGoal]);
  const scoreLoading = checking || report===undefined || !!nutrition.loading || dailyGoal.saving ||
    (schedule.enabled && !schedule.ready && !schedule.error);
  const freshScore = !scoreLoading && !foodError && !dailyGoal.message && !schedule.error &&
    report?.start===today && report.end===today && today===nutritionDay() &&
    nutrition.history && foodDayCoverageReady(nutrition.history,today) && scoreMeals?.length===1 ? score : null;
  const refreshScore = () => {
    retryClock();
    nutrition.reload?.();
    void dailyGoal.refresh();
    if (schedule.enabled) schedule.reload();
  };
  const scoreSync = useWidgetScore(widget, freshScore ? {day:today,points:freshScore.points,provisional:freshScore.provisional || !!freshScore.foodLogOnly} : null,refreshScore);
  const freshG = latestG && latestG.at <= nowMs && nowMs - latestG.at < GLUCOSE_FRESH_MS ? latestG : null;
  const SLEEP_GOAL = SLEEP_TARGET_MIN;
  const calorieUnavailable = nutritionError || !day?.knownCalorieCount;
  const partialIntake = !completeIntake;

  // One sleep target for the arc, the sentence in the middle and the tray: SLEEP_TARGET_MIN.
  const sleep = sleepMinutes !== null ? sleepVerdict(sleepMinutes) : null;
  const gSource = glucoseSourceLabel(latestG?.method);
  const gAge = latestG ? ageLabel(latestG.at, nowMs) : null;
  const metrics: DialMetric[] = [
    { key: 'cal', label: 'Calories', tone: 'cal', fraction: !calorieUnavailable && target ? Math.min(1, eaten / target) : null, state: calorieUnavailable ? 'empty' : calorieState(eaten, target), over: !calorieUnavailable && target ? Math.max(0, eaten / target - 1) : 0, notch: calorieUnavailable ? null : expected, scale,
      eyebrow: 'Eaten today', value: calorieUnavailable ? '—' : fmtInt(eaten), unit: calorieUnavailable ? undefined : 'kcal',
      detail: foodReadStatus ?? (uncountedPhotos ? day?.knownCalorieCount ? `Partial total · ${uncountedPhotos}` : uncountedPhotos : null) ?? (nutritionError ? <em>{status}</em> : calorieUnavailable ? day?.meals.length ? 'Calories unavailable for logged meals' : 'No calorie total yet' : partialIntake ? 'Partial calorie total'
        : target !== null ? `${fmtInt(Math.abs(left!))} ${left! < 0 ? 'over' : 'left'} · ${fmtInt(target)} goal` : <em>{status}</em>),
      highlight: energy?.direction === 'deficit' ? 'balance' : undefined,
      chip: calorieUnavailable ? '—' : fmtInt(eaten), chipNote: calorieUnavailable ? undefined : 'kcal eaten',
      spoken: foodReadStatus ? `Calories. ${foodReadStatus}` : calorieUnavailable && !nutritionError ? 'Calories, no total yet' : !calorieUnavailable && partialIntake ? `${dialLabel}, partial total` : dialLabel, drill: { label: 'Food log', run: onOpenFood },
      facts: foodReadStatus ? [{ k: 'Food log', v: foodReadStatus }] : [{ k: 'Eaten', v: calorieUnavailable ? 'Unknown' : `${fmtInt(eaten)} kcal${partialIntake ? ' logged · partial' : ''}` }, ...(target !== null ? [{ k: 'Target', v: `${fmtInt(target)} kcal` }] : []), ...(left !== null ? [{ k: left >= 0 ? 'Left today' : 'Over today', v: `${fmtInt(Math.abs(left!))} kcal` }] : []), ...(target && expected !== null ? [{ k: 'An even day would be at', v: `${fmtInt(target * expected)} kcal` }] : []), { k: 'Meals logged', v: String(day?.mealCount ?? 0) }] },
    { key: 'fast', label: 'Fasting', tone: 'fast', state: activeFastMin === null ? 'empty' : !checking && activeFastMin >= FAST_GOAL ? 'milestone' : 'normal', fraction: activeFastMin === null || checking ? null : Math.min(1, activeFastMin / FAST_GOAL), scale: hourScale(goalHours),
      eyebrow: activeFastMin === null || !steady ? 'Fasting' : energy?.empty ? 'Since last meal' : 'Fasted so far', value: activeFastMin === null ? '—' : bigDuration(activeFastMin),
      detail: foodReadStatus ?? planIssue ?? timer.reason ?? (!steady
        ? <em>{goalText ?? durationLabel(FAST_GOAL - (activeFastMin ?? 0)) + ' left'}</em>
        : energy?.empty && lastMealAt !== null ? <em>{clock(lastMealAt)} · {shortDate(lastMealAt)}</em>
        : <>Since your last logged meal · <em>{timer.phase === 'reached' ? `${goalHours} h elapsed` : `${durationLabel(FAST_GOAL - (activeFastMin ?? 0))} to ${goalHours} h`}</em></>),
      chip: activeFastMin === null ? '—' : durationLabel(activeFastMin),
      chipNote: activeFastMin === null ? undefined : checking ? 'Checking…' : !steady ? `${goalHours} h goal` : 'fasted',
      highlight: pastGoal !== null ? 'sparkle' : !steady && !planIssue && timer.phase === 'near' ? 'near' : undefined,
      spoken: planIssue || activeFastMin === null ? `Fasting. ${foodReadStatus ?? planIssue ?? timer.reason}` : `Fasted ${durationParts(activeFastMin).h} hours ${durationParts(activeFastMin).m} minutes since your last logged meal${goalText ? '. ' + goalText : ''}`, drill: { label: 'Meals', run: onOpenFood },
      scheduleLink: schedule.enabled ? () => openFoodSection('fasting-schedule') : undefined,
      facts: [...(planned ? [{k:planned.active ? 'Current planned fast' : 'Next planned fast',v:planned.label+' CT'}] : []),
        ...(activeFastMin !== null ? [{ k: 'Time since last logged meal', v: durationLabel(activeFastMin) }] : []),
        ...(lastMealAt !== null ? [{ k: 'Last logged meal', v: `${lastMealName ? lastMealName.slice(0, 32) + ' · ' : ''}${shortDate(lastMealAt)} · ${clock(lastMealAt)}` }] : []),
        ...(timer.end !== null && !planIssue ? [{ k: timer.phase === 'reached' ? `${goalHours} hours reached` : `${goalHours} hours lands at`, v: `${shortDate(timer.end)} · ${clock(timer.end)}` }] : []),
        { k: 'Measured from', v: 'Your food log (elapsed time only)' }] },
    { key: 'glucose', label: 'Glucose', tone: 'glucose', state: freshG ? 'normal' : 'empty', fraction: freshG && inRange !== null ? inRange / 100 : null, scale: ['0', '25%', '50%', '75%', '100%'],
      eyebrow: freshG ? 'Latest manual reading' : 'Manual glucose', value: freshG ? String(freshG.valueMgDl) : '—', unit: freshG ? 'mg/dL' : undefined,
      detail: freshG ? <>Manual · {clock(freshG.at)} · {gAge}<br /><em>Arc: {inRange}% in range, 14 days</em></> : latestG ? `No reading in the last 24 h · last was ${shortDate(latestG.at)}, ${clock(latestG.at)} (manual)` : signals.errors.glucose ? 'Couldn’t load readings' : 'No manual readings yet',
      chip: freshG ? String(freshG.valueMgDl) : '—', chipNote: freshG ? `mg/dL · ${gAge}` : latestG ? `last ${shortDate(latestG.at)}` : undefined,
      spoken: freshG ? `Latest glucose ${freshG.valueMgDl} milligrams per deciliter, a manual reading from ${clock(freshG.at)}, ${gAge}. The arc shows ${inRange} percent of readings in range over 14 days` : latestG ? `Glucose, no reading in the last 24 hours, last manual reading ${shortDate(latestG.at)}` : 'Glucose, no recent manual reading', drill: { label: 'Readings', run: onOpenHistory },
      facts: glucose.length ? [{ k: 'Latest', v: `${latestG!.valueMgDl} mg/dL · ${shortDate(latestG!.at)} ${clock(latestG!.at)}` }, { k: 'Age', v: freshG ? gAge! : `${gAge} · older than 24 h` }, { k: 'Source', v: gSource }, { k: 'Arc: readings in 70–140, 14 days', v: `${inRange}%` }, { k: 'Lowest to highest', v: `${Math.min(...glucose.map(g => g.valueMgDl))} to ${Math.max(...glucose.map(g => g.valueMgDl))} mg/dL` }, { k: 'Readings', v: String(glucose.length) }] : [{ k: 'Readings', v: 'None in 14 days' }] },
    { key: 'sleep', label: 'Sleep', tone: 'sleep', state: duration === null ? 'empty' : sleep?.reached ? 'milestone' : 'normal',
      fraction: sleepMinutes !== null ? Math.min(1, sleepMinutes / SLEEP_GOAL) : null, scale: sessionOnly ? [] : ['0', '2h', '4h', '6h', '8h'],
      eyebrow: sessionOnly ? 'Last night’s session' : 'Slept last night', value: duration !== null ? bigDuration(duration) : '—',
      detail: duration !== null ? <>{sleepSource} · <em>{sleep?.text ?? 'Time asleep unknown'}</em></> : sleepMissing,
      chip: duration !== null ? durationLabel(duration) : '—', chipNote: sessionOnly ? 'Session' : sleep ? sleepSource : undefined,
      spoken: sessionOnly ? `Sleep session ${durationLabel(duration)}, ${sleepSource}, time asleep unknown` :
        sleepMinutes !== null ? `Slept ${durationLabel(sleepMinutes)} last night, ${sleepSource}` : `Sleep. ${sleepMissing}`,
      drill: { label: 'Sleep in Fitness', run: onOpenSleep ? () => onOpenSleep(today) : onOpenFitness ?? onOpenHistory },
      facts: sessionOnly ? [{ k: 'Session', v: durationLabel(duration) }, { k: 'Time asleep', v: 'Unknown' }, { k: 'Source', v: sleepSource }] :
        sleepMinutes !== null && sleep ? [{ k: 'Asleep', v: durationLabel(sleepMinutes) },
          ...(dailySleep.sleep?.source === 'ringconn' && avgSleep !== null ? [{ k: 'RingConn average', v: durationLabel(avgSleep) }] : []),
          { k: 'Against 8 h target', v: sleep.reached ? 'Reached' : `${sleep.short} short` }, { k: 'Source', v: sleepSource }] :
        [{ k: 'Last night', v: sleepMissing }] },
  ];
  // A faster sleep response must not replace the selected dial while food loads.
  const available = metrics.filter(item => item.state !== 'empty');
  const metric = (available.find(item => item.key === chosenMetric) ?? available[0])?.key ?? chosenMetric;
  const { clock: mealClock } = useMealEnergyClock(nutrition.history, nutrition.settings, nowMs, metric === 'cal');
  const backdrop = useDialMealBackdrop(nutrition.history, today, metric === 'cal');
  // A completed photo can be newer than the last clock tick.
  const meal = day ? lastLoggedMeal(day.meals, new Date(nowMs)) : null;
  const weightError = signals.errors.weight && !headlineW;
  const weightSub = weightError
    ? "Couldn't load — Retry"
    : headlineW
      ? headlineW.isScale
        ? wDelta !== null
          ? `${wDelta <= 0 ? '−' : '+'}${Math.abs(wDelta).toFixed(1)} ${headlineW.deltaRef} · ${shortDate(headlineW.measuredAtMs!)}`
          : `Weighed ${shortDate(headlineW.measuredAtMs!)}`
        : `${headlineW.label} · ${shortDay(headlineW.dateIso)}${headlineW.latestScale ? ` · Scale ${headlineW.latestScale.weightLb.toFixed(1)} lb` : ''}`
      : 'No weigh-in yet';
  const stepsDay = signals.steps;
  const stepsToday = stepsDay && stepsDay.date === today ? stepsDay : null;
  const stepsShown = stepsToday ?? stepsDay;
  const deviceText = stepsShown?.deviceReadings?.map(r => {
    const value = r.status === 'verified' && r.count !== null
      ? fmtInt(r.count) + ' steps, ' + (stepReadingTime(r) ?? 'time unknown')
      : deviceStatus(r.status);
    return stepsSourceLabel(r.source) + ' ' + value;
  }).join('. ');
  const stepsError = signals.errors.steps && !stepsShown;
  const stepsStale = Boolean(stepsShown && nowMs - Date.parse(`${stepsShown.date}T23:59:59Z`) > 36 * 3600000);

  const stepRingR = 13;
  const stepRingC = 2 * Math.PI * stepRingR;
  const stepProvenance = stepsError
    ? "Couldn't load · Retry"
    : signals.errors.steps ? 'Last reading · Refresh failed'
    : stepsShown
      ? stepsStale
        ? `${stepsSourceSummary(stepsShown)} · Last synced ${shortDay(stepsShown.date)} · Open Fitness`
        : stepsTodayCaption(stepsShown, Date.now())
      : signals.stepsStatus === 'loading' ? 'Checking steps…'
        : signals.stepsStatus === 'unavailable' ? 'Check connections'
        : 'Check account & sync';
  const localHour = new Date(nowMs).getHours();
  const mealsTodayCount = day?.mealCount ?? 0;
  const stepsTodayCount = stepsToday?.count ?? 0;
  const weighHistoryKnown = Array.isArray(signals.weightPage?.measurements);
  const loggedWeighIn = hasAppleWeighIn(signals.body, today) || weight.some(record =>
    record.correction?.operation !== 'exclude' && Date.parse(record.measuredAt) <= Date.now() && nutritionDay(new Date(record.measuredAt)) === today);
  const weighedToday = weighSavedDay === today || loggedWeighIn ? true : weighHistoryKnown ? false : null;
  const skipWeigh = () => {
    dismissWeighReminder(today);
    setWeighReminderDismissed(today);
  };
  const weighReminder = shouldShowWeighReminder(morningWeigh, hour, weighedToday, weighReminderDismissed === today);
  const progress = commitmentProgress(commitment?.day === today ? commitment : null, {
    meals: day ? mealsTodayCount : null,
    steps: stepsToday?.windowBasis === 'calendar_day' ? stepsToday.count : null,
    weighed: weighedToday,
  });
  const stepTarget = stepsToday ? stepCommitmentTarget(commitment, today) ?? DAILY_STEP_GOAL : DAILY_STEP_GOAL;
  const stepGoalMet = Boolean(stepsToday && stepsToday.count >= stepTarget);
  const stepFraction = stepsShown ? Math.min(1, stepsShown.count / stepTarget) : 0;
  const stepSub = stepGoalMet ? `Goal reached · ${stepProvenance}` : stepProvenance;
  const effectiveDone = progress?.points === 1;
  const actionKind = commitment && !effectiveDone ? commitmentActionKind(commitment.text) : null;
  const commitAction = actionKind === 'camera'
    ? { label: 'Snap →', run: onCamera }
    : actionKind === 'weigh'
      ? { label: 'Weigh →', run: () => setWeighOpen(true) }
      : actionKind === 'fitness'
        ? { label: 'Fitness →', run: onOpenFitness ?? onExercise }
        : actionKind === 'talk' && !talkDisabled
          ? { label: 'Talk →', run: onTalk }
          : null;
  const sky = useMemo(
    () => resolveLivingSky({
      hour: localHour,
      mealsToday: mealsTodayCount,
      stepsToday: stepsTodayCount,
      weighedToday: weighedToday === true,
      missedCallsCount,
      hasCommitment: Boolean(commitment),
      commitmentDone: effectiveDone,
      caloriesLeft: left,
      persona: sassy ? 'cupcake' : 'matthieu',
    }),
    [localHour, mealsTodayCount, stepsTodayCount, weighedToday, missedCallsCount, commitment, effectiveDone, left, sassy],
  );
  const skySuggestions = useMemo(
    () => commitmentSuggestions({
      hour: localHour,
      mealsToday: mealsTodayCount,
      stepsToday: stepsTodayCount,
      weighedToday: weighedToday === true,
      missedCallsCount,
      assistantName,
    }),
    [localHour, mealsTodayCount, stepsTodayCount, weighedToday, missedCallsCount, assistantName],
  );
  const prevTierRef = useRef<number | null>(null);
  const [burstKey, setBurstKey] = useState(0);
  useEffect(() => {
    if (prevTierRef.current !== null && sky.tier > prevTierRef.current && sky.tier >= 2) {
      setBurstKey(k => k + 1);
    }
    prevTierRef.current = sky.tier;
  }, [sky.tier]);
  const recapWeightAt = headlineW?.measuredAtMs ?? (latestScaleW ? Date.parse(latestScaleW.measuredAt) : null);
  const recapSleep = duration === null ? sleepMissing : `${durationLabel(duration)}${sessionOnly ? ' session' : ''} · ${sleepSource}`;
  const glucoseAvailable = signals.loaded && !signals.errors.glucose;
  const glucoseAt = latestG?.at ?? null;
  const recapCalories = day?.meals.some(meal => typeof meal.total?.calories === 'number') ? eaten : null;
  useEffect(() => {
    if (!onRecapSnapshot || (!day && !signals.loaded && dailySleep.loading)) return;
    onRecapSnapshot({
      day: today, lastMealAt, mealsToday: day ? mealsTodayCount : null, loggedCalories: recapCalories,
      weightAt: recapWeightAt, weightWeekChange: headlineW?.isScale ? wDelta : null, weightAvailable: weighHistoryKnown || loggedWeighIn,
      glucoseAt, glucoseAvailable, sleepLabel: recapSleep, moodLabel: sky.label, photoProcessing, talkMealVisible, goalSuggestions: skySuggestions,
    });
  }, [onRecapSnapshot, day, today, signals.loaded, dailySleep.loading, lastMealAt, mealsTodayCount, recapCalories,
    recapWeightAt, wDelta, headlineW?.isScale, weighHistoryKnown, loggedWeighIn, glucoseAt, glucoseAvailable, recapSleep, sky.label, photoProcessing, talkMealVisible, skySuggestions]);
  return <section ref={pullArea} className="nx-today" data-compact={more ? true : undefined} aria-label="Today at a glance">
    {scoreShortcut && onOpenClock && <WidgetScore launch={scoreShortcut} score={freshScore} report={report}
      meals={scoreMeals?.[0]?.count??0} sync={scoreSync} openClock={onOpenClock} refresh={refreshScore} loading={scoreLoading}/>}
    <LivingSkyCanvas phase={sky.phase} mood={sky.mood} skyPref={skyPref} burstKey={burstKey} />
    <PullRefresh target={pullArea} />
    {clockMealId && <SavedMealDialog mealId={clockMealId} meals={nutrition.history?.meals ?? []} onClose={() => setClockMealId(null)} onSelect={setClockMealId} />}
    <div className="nx-day-heading">
      <header className="nx-today-head"><span>{dateLine}</span><div className="nx-day-title"><h2 className="nx-say">{showGuidance ? 'Today' : `${hour<12?'Morning':hour<17?'Afternoon':'Evening'}, ${name}.`}</h2>
        <button type="button" aria-label={diaryOpen ? 'Close diary' : 'Open diary'} aria-expanded={diaryOpen}
          className="nx-diary-trigger" onClick={() => setDiaryOpen(value => !value)}>
          <BookOpen size={15} aria-hidden="true"/>Diary<ChevronDown size={13} aria-hidden="true"/>
        </button></div></header>
      {showScore && onOpenClock && score && <TodayClockScore checking={checking && !!score.fasting?.live} score={score} onOpen={onOpenClock}/>}
    </div>
    <TalkMealCheck onFood={onOpenFood} onVisible={setTalkMealVisible}/>
    {diaryOpen && <DayDiary key={today} today={today} days={intake} foodBusy={nutrition.loading}
      pending={nutrition.history?.pendingByDay} foodStale={!!foodError || !nutrition.history?.complete}
      onMeal={setClockMealId} onFood={onOpenFood} onRetryFood={nutrition.reload} onFitness={onOpenFitness}
      disabled={talkDisabled}/>}
    {nutrition.error && <p className="nx-food-retry" role="status">{!nutrition.history ? 'Food data is unavailable.' : foodError ? 'Showing saved food data.' : 'Some food details couldn’t load.'} {nutrition.reload && <button type="button" className="cc-text-button" disabled={nutrition.loading || nutrition.refreshing} onClick={nutrition.reload}>{nutrition.loading || nutrition.refreshing ? 'Checking…' : 'Retry food log'}</button>}</p>}
    <QuickWeighSheet open={weighOpen} latestLb={headlineW?.valueLb ?? latestScaleW?.weightLb ?? null} deltaLb={wDelta} deltaRef={headlineW?.deltaRef ?? null} subtitle={weightSub} trend={w30}
      onClose={() => setWeighOpen(false)} onOpenHistory={openWeightHistory} onSaved={() => setWeighSavedDay(today)} />
    <div className="nx-today-top nx-today-primary">
      <div className="nx-today-dial">
        <DialScene tone={metric} {...backdrop} />
        {photoProcessing && metric === 'cal' && <small role="status" className="cc-muted"><PhotoScanMark/>Estimating meal photo…</small>}
        <MultiDial fastingFocus={!steady && showMeals} separateUnavailable={Boolean(more)} metrics={metrics} selected={metric} onSelect={setMetric} mealClock={mealClock} onOpenMeal={setClockMealId} onOpenMealClock={()=>openFoodSection('meal-energy-clock')} />
      </div>
      <div className="nx-today-plan">
        {showMeals && uncountedPhotos && !photoProcessing && <button className="nx-photo-review" type="button" onClick={onOpenFood}>
          <span>{uncountedPhotos}</span>Review photo <ChevronRight size={15} aria-hidden="true"/>
        </button>}
        {showMeals && day && day.meals.length > 0 &&
          <TodayNutrition day={day} latest={meal ?? undefined}
            preview={meal ? backdrop.thumbnails.get(meal.id) : undefined}
            incomplete={!completeIntake}
            onMeal={setClockMealId} onFood={onOpenFood} />}
        {showMeals && <MealRhythm steady={steady} saveSteady={schedule.saveSteady} loading={schedule.loadingTiming} timer={timer} energy={energy} now={nowMs} hours={goalHours}
          pace={pace} planIssue={planIssue} balanceIssue={balanceIssue} onSelect={setMetric}
          credit={freshScore?.fasting?.live ? { progress:freshScore.fasting.progress, hours:freshScore.timingLimit / 60 } : null}
          onSchedule={schedule.enabled ? () => openFoodSection('fasting-schedule') : undefined}
          onEstimate={() => openFoodSection('daily-burn')} />}
        <TodayCommitmentBar key={`commitment-${today}`}
          revision={dailyGoal.revision} saving={dailyGoal.saving} message={dailyGoal.message} onRefresh={dailyGoal.refresh}
          sky={sky}
          commitment={commitment?.day === today ? { ...commitment, done: effectiveDone } : null}
          trackedDone={effectiveDone && !commitment?.done}
          suggestions={skySuggestions}
          skyPref={skyPref}
          actionLabel={commitAction?.label}
          onAction={commitAction?.run}
          onToggleSkyPref={() => setSkyPref(skyPref === 'living' ? 'static' : 'living')}
          onCommit={commit}
          onToggleDone={toggleDone}
          onClear={clear}
        />
        {showScore && progress && <div className="nx-commitment-score" role="group" aria-label="Today’s commitment score">
          <div><strong>Commitment score</strong><span>{progress.steps
            ? `${fmtInt(progress.steps.recorded)} of ${fmtInt(progress.steps.target)} steps today`
            : progress.source}</span></div>
          <b>{progress.steps ? `${progress.steps.percentage}%` : progress.points === null ? 'Pending' : progress.points + ' of 1 point'}</b>
          {progress.steps && <progress aria-label="Step commitment progress" value={Math.min(progress.steps.recorded, progress.steps.target)} max={progress.steps.target} />}
        </div>}
        {weighReminder && <div className="nx-weigh-reminder" role="group" aria-label="Morning weigh-in reminder">
          <Scale size={19} aria-hidden="true" />
          <div><strong>Morning weigh-in</strong><span>No weigh-in logged today.</span></div>
          <button type="button" onClick={() => setWeighOpen(true)}>Log weight</button>
          <button type="button" onClick={skipWeigh} aria-label="Dismiss weigh-in reminder for today"><X size={16} aria-hidden="true" /></button>
        </div>}
      </div>
    </div>
    {(showActivity || (showSpending && spend)) && <div className="nx-day-signals" role="group" aria-label="Daily signals">
        {showActivity && onOpenFitness && (
          <button
            type="button"
            className="nx-steps-mini"
            data-devices={!!deviceText || undefined}
            ref={stepsButton}
            data-goal-met={stepGoalMet}
            style={{ '--step-ink': stepInk(stepsToday ? stepFraction : null) } as CSSProperties}
            onClick={stepsError ? signals.retrySteps : openSteps}
            aria-label={
              stepsError
                ? "Steps · Couldn't load · Retry"
                : stepsShown
                  ? stepsToday
                    ? `Steps today ${fmtInt(stepsShown.count)}, ${stepSub}. ${deviceText ? deviceText + '. ' : ''}Open Fitness`
                    : `Steps ${shortDay(stepsShown.date)} ${fmtInt(stepsShown.count)}, ${stepSub}. ${deviceText ? deviceText + '. ' : ''}Open Fitness`
                  : `Steps · ${stepProvenance}. Open Fitness`
            }
          >
            <span className="nx-steps-mini-gauge" aria-hidden="true">
              <svg viewBox="0 0 34 34" width="34" height="34">
                <circle className="nx-steps-mini-track" cx="17" cy="17" r={stepRingR} />
                <circle
                  className="nx-steps-mini-arc"
                  cx="17"
                  cy="17"
                  r={stepRingR}
                  strokeDasharray={stepRingC}
                  strokeDashoffset={stepRingC * (1 - stepFraction)}
                  transform="rotate(-90 17 17)"
                />
              </svg>
              {stepGoalMet ? <Check size={14} /> : <Footprints size={13} />}
            </span>
            <span className="nx-steps-mini-copy">
              <small>{stepsToday ? 'Steps today' : stepsShown ? `Steps · ${shortDay(stepsShown.date)}` : 'Steps'}</small>
              <b>{stepsShown ? fmtInt(stepsShown.count) : signals.stepsStatus === 'ready' ? 'No data' : '—'}</b>
              <span>{stepSub.replace(/\d+[mh] ago|Highest of 3|Higher of 2|Both match/g, label => label.replace(/ /g, '\u00a0'))}</span>
            </span>
            {deviceText && stepsShown && <TodayStepDevices day={stepsShown}/>}
            {stepsError ? <RotateCw size={15} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          </button>
        )}
        {showActivity && <button type="button" className="nx-spend nx-weightline" onClick={weightError ? signals.retrySignals : () => setWeighOpen(true)} aria-label={weightError ? "Weight · Couldn't load — Retry" : headlineW ? `Weight ${headlineW.valueLb.toFixed(1)} pounds, ${weightSub}. Log weigh-in or open history` : 'Weight, no weigh-in. Log weigh-in or open history'}>
          <span className="nx-spend-main"><small>Weight</small><b>{headlineW ? headlineW.valueLb.toFixed(1) : '—'}{headlineW ? <i> lb</i> : null}</b>
            <span>{weightSub}</span></span>
          {weightError ? <RotateCw size={15} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        </button>}
        {showSpending && spend && <TodaySpending date={today} onOpenBank={spend.onOpen} spending={report?.spending} retryClock={retryClock}>
          <div className="nx-spend" role="group" aria-label="Spent today">
          <TodaySpendButton spending={report?.spending} onOpen={spend.onOpen}
            value={spend.amount !== null ? money(spend.amount) : '—'}
            label={spend.source ? spendSourceLabel(spend.source) : ''}
            detail={spend.failed ? 'Could not check. Try refresh.' : spend.loading ? 'Checking…' : spend.lastTime ? <>{spend.lastTitle ? `${spend.lastTitle} · ` : 'Last '}{feedClock(spend.lastTime)}{spend.count > 1 ? ` · ${spend.count} purchases` : ''}</> : spend.amount !== null ? 'Day total so far' : 'Nothing reported today'}/>
          <button type="button" className="nx-spend-refresh" onClick={() => { spend.onRefresh(); retryClock(); }} disabled={spend.loading} aria-label={`Refresh spending${spend.checkedAt ? `, checked ${clock(spend.checkedAt)}` : ''}`}>
            {spend.checkedAt && !spend.loading ? <span>Checked {clock(spend.checkedAt)}</span> : null}<RotateCw size={15} aria-hidden="true" className={spend.loading ? 'is-spinning' : undefined} />
          </button>
        </div></TodaySpending>}
    </div>}
    {showActivity && onAndroidSteps && !stepsToday && ['ready', 'unavailable'].includes(signals.stepsStatus) &&
      <button type="button" className="cc-text-button cc-step-start" onClick={onAndroidSteps}>
        {stepsShown ? 'Update Android steps' : 'Set up Android steps'} <ChevronRight size={16} aria-hidden/>
      </button>}
    {missedCallsCount > 0 && (
      <a className="nx-missed-calls" href={callHistoryUrl} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault(); openMissedCalls();
      }}>
        <PhoneMissed size={14} aria-hidden="true" />
        <span>{reviewCalls ? 'Review '+missedCallsCount+' missed '+(missedCallsCount === 1 ? 'call' : 'calls')+' →' : 'Missed calls · Read or listen →'}</span>
      </a>
    )}
    <TodayScreenTime refreshDay={nutritionDay(new Date(nowMs))} />
    {more && <UnavailableReadings metrics={metrics}/>}
    {more && <button type="button" className="cc-secondary nx-today-more" aria-expanded={more.open} aria-controls="today-dashboard-details today-extra-details" onClick={more.toggle}>More on Today <ChevronRight size={16} aria-hidden="true"/></button>}
    <div className="nx-today-details" id="today-dashboard-details" hidden={more ? !more.open : undefined}>
    <div className="nx-today-top">
      <div className="nx-today-dial">
        {nextStepVisible && <TodayNextStep key={today} coachingStyle={coachingStyle} sassy={sassy} day={today} hour={hour} sleptMinutes={sleepMinutes} stepGoalMet={stepGoalMet} />}
        <div className="nx-minor" role="group" aria-label="More ways to log">
          <button type="button" onClick={event => { event.currentTarget.focus({ preventScroll: true }); onExercise(); }}><Dumbbell size={14} aria-hidden="true" />Exercise</button>
          <button type="button" onClick={onRecord}><Radio size={14} aria-hidden="true" />Record</button>
          <button type="button" onClick={onTip}><Lightbulb size={14} aria-hidden="true" />Quick tip</button>
        </div>
      </div>

      <div className="nx-today-side">
        {showTrends && intake && intake.some(d => d.knownCalorieCount) && <article className="nx-panel">
          <header><div><h3>Intake</h3><p>{intakeScrub ? `${intakeScrub.title} · ${intakeScrub.value}${intakeScrub.unit ? ` ${intakeScrub.unit}` : ''}` : (() => { const logged = intake.filter(d => d.knownCalorieCount && !d.partial && d.day !== today && nutrition.history && foodDayCoverageReady(nutrition.history, d.day)); const avg = logged.length ? logged.reduce((s, d) => s + d.calories, 0) / logged.length : null; return avg === null ? 'Last 14 days' : `Average ${fmtInt(avg)} kcal on ${logged.length} logged days`; })()}</p></div>
            <button type="button" className="nx-link" onClick={onOpenFood}>Food log<ChevronRight size={14} aria-hidden="true" /></button></header>
          <BarChart bars={intake.map(d => ({ key: d.day, label: shortDay(d.day), value: d.knownCalorieCount ? d.calories : null, title: (d.day === today ? 'Today so far' : shortDay(d.day)) + (d.partial || !foodDayCoverageReady(nutrition.history!, d.day) ? ' · partial' : '') }))}
            target={target} unit="kcal" axis={[{ index: 0, label: shortDay(days14[0]!) }, { index: 7, label: shortDay(days14[7]!) }, { index: 13, label: 'Today' }]}
            label={`Calories per day for the last 14 days${target ? `, target ${fmtInt(target)}` : ''}`} onScrub={setIntakeScrub} />
        </article>}
      </div>
    </div>

    {showTrends && <div className="nx-charts">
      {glucose.length > 1 && <article className="nx-panel">
        <header><div><h3>Glucose</h3><p>{glucoseScrub?.title ?? (inRange !== null ? `${inRange}% of readings in range · 14 days` : '14 days')}</p></div><span className="nx-kpi">{glucoseScrub?.value ?? latestG!.valueMgDl}<small>mg/dL</small></span></header>
        <TrendChart points={glucose.map(g => ({ t: g.at, v: g.valueMgDl, label: `${shortDate(g.at)} · ${clock(g.at)}` }))} band={[70, 140]} scatter unit="mg/dL" formatValue={v => String(Math.round(v))}
          formatTime={t => `${shortDate(t)} · ${clock(t)}`} axisTimes={[{ t: Date.now() - 13 * 864e5, label: shortDate(Date.now() - 13 * 864e5) }, { t: Date.now(), label: 'Today' }]}
          label={`Manual glucose readings for 14 days, latest ${latestG!.valueMgDl}`} onScrub={setGlucoseScrub} live />
        <p className="nx-legend"><i className="nx-dot-a" />Your readings<i className="nx-dot-band" />Target 70–140</p>
      </article>}
      {w90.length > 2 && latestScaleW && <article className="nx-panel">
        <header><div><h3>Weight</h3><p>{weightScrub ? `${weightScrub.title} · 7-day average` : (() => { const d = w90[w90.length - 1]!.weightLb - w90[0]!.weightLb; return <><span className={d <= 0 ? 'nx-good' : 'nx-warn'}>{d <= 0 ? '−' : '+'}{Math.abs(d).toFixed(1)} lb</span> since {shortDate(Date.parse(w90[0]!.measuredAt))} · 7-day average</>; })()}</p></div>
          <span className="nx-kpi">{weightScrub?.value ?? latestScaleW.weightLb.toFixed(1)}<small>lb</small></span></header>
        <TrendChart points={w90.map(m => ({ t: Date.parse(m.measuredAt), v: m.weightLb }))} average={7} unit="lb" tone="a2"
          formatTime={t => shortDate(t)} axisTimes={[0, 1, 2].map(i => { const t = Date.parse(w90[0]!.measuredAt) + (nowMs - Date.parse(w90[0]!.measuredAt)) * i / 2; return { t, label: i === 2 ? 'Today' : shortDate(t) }; })}
          label={`Weight over ${Math.round((nowMs - Date.parse(w90[0]!.measuredAt)) / 864e5)} days, latest ${latestScaleW.weightLb.toFixed(1)} pounds`} onScrub={setWeightScrub} />
      </article>}
    </div>}
    </div>
  </section>;
}
