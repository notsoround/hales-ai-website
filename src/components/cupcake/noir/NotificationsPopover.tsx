import { usePopupViewport } from '../usePopupViewport';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, ChevronRight, Mic, PhoneCall, PhoneMissed, Receipt, RefreshCw, Scale, Sparkles, Utensils, X } from 'lucide-react';
import { cue } from '../feedback';
import { AccountRequestError, sessionSnapshot } from '../accountSession';
import { libraryRequest, openLibraryReceipts } from '../library';
import { MEAL_LOGGED_EVENT, notifyDataChanged, nutritionRevision, useDataChanged } from '../dataChanges';
import { loadNutritionHistory, useNutritionSnapshot } from '../nutritionApi';
import { useTodayGuidance, useNextStepVisible, useSteadyMeals } from '../todayGuidancePreference';
import { useNowMinute } from '../useNowMinute';
import { useSnackCheck } from '../useSnackCheck';
import { SnackCheck } from '../SnackCheck';
import { SavedMealDialog } from '../SavedMealDialog';
import { CommitmentChoices } from './CommitmentChoices';
import { mealGoals } from './livingSky';
import { useTodayCommitment } from './todayCommitment';
import { todayGuidance } from './todayGuidance';
import { BellMessage, BellMessagePreview } from './BellMessage';
import { useBackClose, useResumed } from '../nativeFeel';
import { loadWeightPage, normalizeWeightMeasurements } from '../weightApi';
import { lastLoggedMeal, nutritionDay, type FoodHistoryMeal, type NutritionHistory } from '../nutritionModel';
import { useLab } from '../labsFlags';
import { openMissedCalls, openPhoneResult, phoneResultDocumentId } from '../phoneCallHistory';
import { personalStorage } from '../personalStorage';
import { TodayHeaderRecap, type HeaderRecap } from './WelcomeBack';

export type NotificationTarget = 'talk' | 'voice-history' | 'snap' | 'fitness' | 'library' | 'week' | 'settings' | 'receipts';

export type NotificationActionItem = {
  id: string;
  kind: 'talk_result' | 'phone_result' | 'missed_calls' | 'unmatched_receipts' | 'low_allowance' | 'stale_sync' | 'no_meal' | 'general';
  count: number;
  title: string;
  detail: string;
  target: NotificationTarget;
};

export type NotificationsSummarySnapshot = {
  unreadCount: number;
  missedCalls7d: number;
  unmatchedReceipts: number;
  lowAllowance: boolean;
  staleSyncs: number;
  items: NotificationActionItem[];
  source: 'server' | 'fallback';
};

type ServerNotificationItem = {
  id?: unknown;
  kind?: unknown;
  count?: unknown;
  title?: unknown;
  detail?: unknown;
  targetTab?: unknown;
  action?: unknown;
  ts?: unknown;
};

type ServerSummaryResponse = {
  unreadCount?: unknown;
  missedCalls7d?: unknown;
  unreviewedMissedCalls7d?: unknown;
  unmatchedReceipts?: unknown;
  lowAllowance?: unknown;
  staleSyncs?: unknown;
  items?: unknown;
};

type FallbackReceipt = {
  id?: string;
  status?: string;
  matchedTransactionId?: string | null;
  paymentMethod?: string | null;
  paidWithCash?: boolean;
  reviewArchivedAt?: string;
};

const CASH_RECEIPTS_KEY = 'cupcake-receipt-cash-v1';
const SEEN_NOTIF_KEY = 'cc-notif-seen-v1';
const INITIAL_FETCH_DELAY_MS = 600;

function readCashReceiptIds(): Set<string> {
  try {
    const raw = personalStorage('localStorage').getItem(CASH_RECEIPTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

/** A saved receipt that still needs a bank match: not matched and not marked cash (same rule as the Receipts "Unmatched" filter). */
function receiptNeedsMatch(r: FallbackReceipt, cashIds: Set<string>): boolean {
  if (r.reviewArchivedAt) return false;
  const matched = r.status === 'matched' || !!r.matchedTransactionId;
  const cash = r.paymentMethod === 'cash' || r.paidWithCash === true || (r.id ? cashIds.has(r.id) : false);
  return !matched && !cash;
}

/** The summary reports a count, not which receipt. Name the receipt only when the saved list holds exactly one unmatched receipt. */
async function singleUnmatchedReceiptId(): Promise<string | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const data = await Promise.race([
      libraryRequest<{ receipts?: FallbackReceipt[] }>({ action: 'receipt_list' }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('receipt list is slow')), 2500); }),
    ]);
    if (!Array.isArray(data.receipts)) return undefined;
    const cashIds = readCashReceiptIds();
    const open = data.receipts.filter(r => receiptNeedsMatch(r, cashIds));
    return open.length === 1 ? open[0].id || undefined : undefined;
  } catch {
    return undefined;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function readSeenFingerprint(): string {
  try {
    return personalStorage('localStorage').getItem(SEEN_NOTIF_KEY) || '';
  } catch {
    return '';
  }
}

function writeSeenFingerprint(fingerprint: string) {
  try {
    if (fingerprint) personalStorage('localStorage').setItem(SEEN_NOTIF_KEY, fingerprint);
  } catch {
    // Storage may be unavailable or signed out.
  }
}

function notificationSummaryFingerprint(summary: NotificationsSummarySnapshot | null): string {
  if (!summary || !summary.items.length) return '';
  return summary.items
    .map(item => `${item.id}:${item.kind}:${item.count}:${item.title}`)
    .sort()
    .join('|');
}

function isActionUnsupportedError(error: unknown): boolean {
  if (error instanceof AccountRequestError) {
    return error.code === 'unknown_action' || error.code === 'account_action_not_ready';
  }
  if (error instanceof Error) {
    return error.message === 'unknown_action' || error.message === 'account_action_not_ready';
  }
  return false;
}

function asNonNegInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function mapTarget(rawTarget: string, kind: string): NotificationTarget {
  const t = rawTarget.toLowerCase();
  if (t === 'talk' || t === 'voice') return 'talk';
  if (t === 'receipts' || kind.includes('receipt')) return 'receipts';
  if (t === 'snap' || t === 'food') return 'snap';
  if (t === 'fitness' || t === 'steps' || t === 'weight') return 'fitness';
  if (t === 'library') return 'library';
  if (t === 'week' || t === 'history') return 'week';
  if (t === 'settings' || t === 'connections') return 'settings';
  if (kind.includes('call')) return 'talk';
  if (kind.includes('allowance') || kind.includes('budget')) return 'settings';
  if (kind.includes('sync') || kind.includes('stale') || kind.includes('step') || kind.includes('weight')) return 'fitness';
  if (kind.includes('meal') || kind.includes('food')) return 'snap';
  return 'talk';
}

function mapKind(rawKind: string): NotificationActionItem['kind'] {
  const k = rawKind.toLowerCase();
  if (k === 'talk_result' || k === 'phone_result') return k;
  if (k.includes('call') || k.includes('missed')) return 'missed_calls';
  if (k.includes('receipt')) return 'unmatched_receipts';
  if (k.includes('allowance') || k.includes('budget')) return 'low_allowance';
  if (k.includes('stale') || k.includes('sync') || k.includes('weight') || k.includes('step')) return 'stale_sync';
  if (k.includes('meal') || k.includes('food')) return 'no_meal';
  return 'general';
}

function parseServerSummary(data: ServerSummaryResponse, reviewEnabled: boolean): NotificationsSummarySnapshot {
  const recorded = asNonNegInt(data.missedCalls7d);
  // Talk can mark calls reviewed even when the optional Review screen is off.
  // Legacy servers only send the recorded count. Never treat an invalid count as zero.
  const pending = data.unreviewedMissedCalls7d;
  const hasReviewCount = typeof pending === 'number' && Number.isSafeInteger(pending) && pending >= 0 && pending <= recorded;
  const missedCalls7d = hasReviewCount ? pending : recorded;
  const callTitle = reviewEnabled ? 'Missed calls to review' : 'Missed call recaps';
  const callDetail = reviewEnabled ? 'See why your assistant called' : 'Read or listen to saved recaps';
  const unmatchedReceipts = asNonNegInt(data.unmatchedReceipts);
  const lowAllowance = data.lowAllowance === true;
  const staleSyncs = asNonNegInt(data.staleSyncs);
  const items: NotificationActionItem[] = [];

  if (Array.isArray(data.items)) {
    for (let i = 0; i < data.items.length; i++) {
      const raw = data.items[i] as ServerNotificationItem;
      if (!raw || typeof raw !== 'object') continue;
      const rawKind = asString(raw.kind);
      const kind = mapKind(rawKind);
      // Keep transcript fragments and measurements out of the bell and its stored fingerprint.
      const id = asString(raw.id);
      if (kind === 'phone_result' || raw.action === 'open_phone_result' || id.startsWith('phone-doc_')) {
        if (kind === 'phone_result' && raw.targetTab === 'calls' && raw.action === 'open_phone_result' && phoneResultDocumentId(id)
            && !items.some(item => item.id === id)) {
          items.push({ id, kind, count: 1, title: 'Your phone recap is ready',
            detail: 'Review your conversation and any updates.', target: 'library' });
        }
        continue;
      }
      if (kind === 'talk_result') {
        if (/^talk-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) {
          items.push({ id, kind, count: 1, title: 'Your Talk recap is ready',
            detail: 'See what saved and what needs your confirmation.', target: 'voice-history' });
        }
        continue;
      }
      if (hasReviewCount && kind === 'missed_calls' && !missedCalls7d) continue;
      const count = hasReviewCount && kind === 'missed_calls' ? missedCalls7d : asNonNegInt(raw.count);
      const title = asString(raw.title);
      const detail = asString(raw.detail);
      if (!title) continue;
      items.push({
        id: id || `srv-${kind}-${i}`,
        kind,
        count: count || 1,
        title: kind === 'missed_calls' ? callTitle : title,
        detail: kind === 'missed_calls' ? callDetail : detail || (kind === 'unmatched_receipts' ? 'Review →' : 'Open →'),
        target: mapTarget(asString(raw.targetTab) || asString(raw.action), rawKind),
      });
    }
  }

  if (!items.length) {
    if (missedCalls7d > 0) {
      items.push({
        id: 'missed-calls',
        kind: 'missed_calls',
        count: missedCalls7d,
        title: callTitle,
        detail: callDetail,
        target: 'library',
      });
    }
    if (unmatchedReceipts > 0) {
      items.push({
        id: 'unmatched-receipts',
        kind: 'unmatched_receipts',
        count: unmatchedReceipts,
        title: `${unmatchedReceipts} unmatched ${unmatchedReceipts === 1 ? 'receipt' : 'receipts'}`,
        detail: 'Review →',
        target: 'receipts',
      });
    }
    if (lowAllowance) {
      items.push({
        id: 'low-allowance',
        kind: 'low_allowance',
        count: 1,
        title: 'AI allowance running low',
        detail: 'Review budget & settings →',
        target: 'settings',
      });
    }
    if (staleSyncs > 0) {
      items.push({
        id: 'stale-syncs',
        kind: 'stale_sync',
        count: staleSyncs,
        title: staleSyncs === 1 ? 'Health sync needs a check' : `${staleSyncs} health syncs are stale`,
        detail: 'Check steps & weight →',
        target: 'fitness',
      });
    }
  }

  const derivedCount = items.length;
  const reportedUnread = Math.max(0, asNonNegInt(data.unreadCount) - (recorded - missedCalls7d));
  const unreadCount = items.length > 0
    ? (reportedUnread > 0 && reportedUnread < derivedCount ? reportedUnread : derivedCount)
    : reportedUnread;

  return {
    unreadCount,
    missedCalls7d,
    unmatchedReceipts,
    lowAllowance,
    staleSyncs,
    items,
    source: 'server',
  };
}

async function deriveClientFallback(): Promise<NotificationsSummarySnapshot> {
  const items: NotificationActionItem[] = [];
  let unmatchedReceipts = 0;
  let staleSyncs = 0;

  const today = nutritionDay();
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));

  const [receiptsRes, foodRes, weightRes] = await Promise.allSettled([
    libraryRequest<{ receipts?: FallbackReceipt[] }>({ action: 'receipt_list' }),
    libraryRequest<{ meals?: FoodHistoryMeal[] }>({ action: 'food_history', days: 2 }),
    loadWeightPage(),
  ]);

  if (receiptsRes.status === 'fulfilled' && Array.isArray(receiptsRes.value.receipts)) {
    const cashIds = readCashReceiptIds();
    for (const r of receiptsRes.value.receipts) {
      if (receiptNeedsMatch(r, cashIds)) unmatchedReceipts += 1;
    }
    if (unmatchedReceipts > 0) {
      items.push({
        id: 'fallback-receipts',
        kind: 'unmatched_receipts',
        count: unmatchedReceipts,
        title: `${unmatchedReceipts} unmatched ${unmatchedReceipts === 1 ? 'receipt' : 'receipts'}`,
        detail: 'Review →',
        target: 'receipts',
      });
    }
  }

  if (foodRes.status === 'fulfilled' && Array.isArray(foodRes.value.meals) && hour >= 10) {
    const last = lastLoggedMeal(foodRes.value.meals);
    const lastDay = last?.consumedAt
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.parse(last.consumedAt)))
      : '';
    if (lastDay !== today) {
      items.push({
        id: 'fallback-meal',
        kind: 'no_meal',
        count: 1,
        title: 'No meal logged yet today',
        detail: 'Snap or log a meal →',
        target: 'snap',
      });
    }
  }

  if (weightRes.status === 'fulfilled') {
    const measurements = normalizeWeightMeasurements(weightRes.value);
    const latest = measurements[measurements.length - 1];
    if (latest) {
      const ageMs = Date.now() - Date.parse(latest.measuredAt);
      if (Number.isFinite(ageMs) && ageMs > 48 * 3600000) {
        staleSyncs += 1;
        const days = Math.max(2, Math.round(ageMs / 86400000));
        items.push({
          id: 'fallback-weight',
          kind: 'stale_sync',
          count: 1,
          title: `Weight not synced for ${days} days`,
          detail: 'Log weigh-in →',
          target: 'fitness',
        });
      }
    }
  }

  return {
    unreadCount: items.length,
    missedCalls7d: 0,
    unmatchedReceipts,
    lowAllowance: false,
    staleSyncs,
    items,
    source: 'fallback',
  };
}

function ItemIcon({ kind }: { kind: NotificationActionItem['kind'] }) {
  if (kind === 'talk_result') return <Mic size={16} aria-hidden="true" />;
  if (kind === 'phone_result') return <PhoneCall size={16} aria-hidden="true" />;
  if (kind === 'missed_calls') return <PhoneMissed size={16} aria-hidden="true" />;
  if (kind === 'unmatched_receipts') return <Receipt size={16} aria-hidden="true" />;
  if (kind === 'low_allowance') return <Sparkles size={16} aria-hidden="true" />;
  if (kind === 'stale_sync') return <Scale size={16} aria-hidden="true" />;
  if (kind === 'no_meal') return <Utensils size={16} aria-hidden="true" />;
  return <Bell size={16} aria-hidden="true" />;
}

function BellGoalPicker({ suggestions, onPick, saving }: {
  suggestions: string[]; onPick: (text: string) => void; saving: boolean;
}) {
  const [draft, setDraft] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  return <section className="nx-bell-message nx-bell-goals" aria-label="Pick today’s goal">
    <h3 ref={title} tabIndex={-1}>Pick a goal for today</h3>
    <CommitmentChoices suggestions={suggestions} draft={draft} setDraft={setDraft} disabled={saving} onPick={onPick} />
  </section>;
}

export function NotificationsPopover({
  onNavigate,
  onSummary,
  recap, ownerName = 'there', previewSurface,
}: {
  onNavigate: (target: NotificationTarget, talkSessionId?: string) => void;
  onSummary?: (summary: NotificationsSummarySnapshot) => void;
  recap?: HeaderRecap;
  ownerName?: string;
  previewSurface?: 'feed' | 'snap';
}) {
  const previewOnToday = previewSurface === 'feed';
  const [justLoggedId, setJustLoggedId] = useState<string | null>(null);
  useEffect(() => {
    setJustLoggedId(null);
    if (previewSurface !== 'snap') return;
    const onLogged = (event: Event) => setJustLoggedId((event as CustomEvent<string>).detail);
    window.addEventListener(MEAL_LOGGED_EVENT, onLogged);
    return () => window.removeEventListener(MEAL_LOGGED_EVENT, onLogged);
  }, [previewSurface]);
  const reviewEnabled = useLab('missed-call-review');
  const [open, setOpen] = useState(false);
  const [goalForDay, setGoalForDay] = useState<string | null>(null);
  const [showRecap, setShowRecap] = useState(false);
  const recapId = useId();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const latestRequest = useRef<symbol>();
  const [summary, setSummary] = useState<NotificationsSummarySnapshot | null>(null);
  const [seenFingerprint, setSeenFingerprint] = useState<string>(() => readSeenFingerprint());
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  usePopupViewport(panelRef, open);
  const mountedRef = useRef(true);
  const ownerGeneration = useRef(sessionSnapshot().generation);
  const openRef = useRef(false);
  openRef.current = open;
  const initialTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const previousUnread = useRef<number>();
  const onSummaryRef = useRef(onSummary);
  onSummaryRef.current = onSummary;

  const markSeen = useCallback((target: NotificationsSummarySnapshot | null) => {
    const fingerprint = notificationSummaryFingerprint(target);
    if (!fingerprint) return;
    writeSeenFingerprint(fingerprint);
    setSeenFingerprint(fingerprint);
  }, []);

  const refresh = useCallback(async () => {
    if (initialTimerRef.current !== undefined) {
      window.clearTimeout(initialTimerRef.current);
      initialTimerRef.current = undefined;
    }
    // Opening the bell, a data change and a manual refresh can overlap.
    // A superseded request must never update the badge or mark a newer account's items seen.
    const request = Symbol();
    latestRequest.current = request;
    const generation = sessionSnapshot().generation;
    const current = () => mountedRef.current && request === latestRequest.current
      && generation === sessionSnapshot().generation;
    setLoading(true);
    try {
      let next: NotificationsSummarySnapshot;
      try {
        const raw = await libraryRequest<ServerSummaryResponse>({ action: 'notifications_summary' });
        if (!current()) return;
        next = parseServerSummary(raw, reviewEnabled);
        if (!next.items.length && (!Array.isArray(raw.items) || next.unreadCount > 0 ||
            raw.items.some(item => !item || !asString(item.title)))) {
          throw new Error('Incomplete notification summary');
        }
      } catch (error) {
        if (!current()) return;
        if (!isActionUnsupportedError(error)) throw error;
        next = await deriveClientFallback();
        if (!current()) return;
        // The fallback only covers some sources, even when they all respond.
        if (!next.items.length) throw new Error('No verified notification summary');
      }
      // Only new, verified increases while here. Initial load and opening the inbox stay quiet.
      if (next.source === 'server' && !openRef.current && previousUnread.current !== undefined &&
          next.unreadCount > previousUnread.current && notificationSummaryFingerprint(next) !== readSeenFingerprint()) {
        cue('notice');
      }
      previousUnread.current = next.source === 'server' ? next.unreadCount : undefined;
      setSummary(next);
      setFailed(false);
      if (openRef.current) markSeen(next);
      onSummaryRef.current?.(next);
    } catch {
      if (current()) setFailed(true);
    } finally {
      if (current()) setLoading(false);
    }
  }, [markSeen, reviewEnabled]);

  useEffect(() => {
    mountedRef.current = true;
    initialTimerRef.current = window.setTimeout(() => {
      initialTimerRef.current = undefined;
      void refresh();
    }, INITIAL_FETCH_DELAY_MS);
    return () => {
      mountedRef.current = false;
      latestRequest.current = undefined;
      if (initialTimerRef.current !== undefined) {
        window.clearTimeout(initialTimerRef.current);
        initialTimerRef.current = undefined;
      }
    };
  }, [refresh]);

  // A provider receipt can arrive minutes after the member resumes the app.
  // Poll only the authenticated summary while visible, never another session's
  // library. Stop immediately on account change and avoid overlapping reads.
  const busy = useRef(loading);
  busy.current = loading;
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false ||
          !mountedRef.current || busy.current || ownerGeneration.current !== sessionSnapshot().generation) return;
      void refresh();
    };
    const timer = window.setInterval(tick, 60_000);
    window.addEventListener('online', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', tick);
    };
  }, [refresh]);
  useResumed(15_000, () => {
    if (!busy.current && navigator.onLine !== false && ownerGeneration.current === sessionSnapshot().generation) void refresh();
  });

  useDataChanged(['food', 'weight', 'exercise', 'outcome', 'purchase', 'call-review'], () => {
    void refresh();
  });

  const close = useCallback((byPointer = false) => {
    setOpen(false);
    setGoalForDay(null);
    if (byPointer) {
      triggerRef.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    } else {
      triggerRef.current?.focus();
    }
  }, []);
  const closeByKeyboard = useCallback(() => close(false), [close]);

  useBackClose(open, closeByKeyboard);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, close]);

  const nutrition = useNutritionSnapshot();
  const snack = useSnackCheck(nutrition.history);
  const inboxScope = [sessionSnapshot().generation, nutritionDay(), nutritionRevision()].join(':');
  const [inboxFood, setInboxFood] = useState<{ history: NutritionHistory | null; error: string; scope: string } | null>(null);
  const fallback = inboxFood?.scope === inboxScope ? inboxFood : null;
  const food = open && !previewOnToday && !nutrition.history && !nutrition.error && fallback ? fallback : nutrition;
  const now = useNowMinute(food.history);
  const day = nutritionDay(new Date(now));
  const guidanceEnabled = useTodayGuidance();
  const nextStepEnabled = useNextStepVisible();
  const dailyGoal = useTodayCommitment(day);
  const { commitment, commit } = dailyGoal;
  const openedRevision = useRef<number | null>(null);
  const [reviewMealId, setReviewMealId] = useState<string | null>(null);
  // A direct visit to another tab may precede the first Today read. Fetch only when the owner opens the bell.
  useEffect(() => {
    if (!open || !guidanceEnabled || previewOnToday || nutrition.history || nutrition.error) return;
    let current = true;
    void loadNutritionHistory().then(data => {
      if (current) setInboxFood({ ...data, scope: inboxScope });
    }).catch(() => { if (current) setInboxFood({ history: null, error: 'Food log unavailable', scope: inboxScope }); });
    return () => { current = false; };
  }, [open, guidanceEnabled, previewOnToday, nutrition.history, nutrition.error, day, inboxScope]);
  const message = todayGuidance({ name: ownerName, now, history: food.history, error: food.error,
    processing: previewOnToday && recap?.snapshot?.day === day && recap.snapshot.photoProcessing });
  const steady = useSteadyMeals();
  // Fasting mode replaces the empty-day breakfast prompt with the live goal on Today.
  // Saved meals, pending reviews and errors still belong in the bell.
  const hasMessage = !!recap && guidanceEnabled && !!message.action && (steady || message.state !== 'empty');
  const appRoot = triggerRef.current?.closest('.cc-app');
  const retryFood = () => {
    close(true);
    if (!previewOnToday) onNavigate('snap');
    notifyDataChanged('food-refresh');
  };
  const actOnMessage = () => {
    if (message.action === 'retry') return retryFood();
    close(true);
    if (message.action === 'meal' && message.mealId) setReviewMealId(message.mealId);
    else if (message.action === 'camera' && triggerRef.current) recap?.onCamera(triggerRef.current);
    else onNavigate('snap');
  };

  const currentFingerprint = notificationSummaryFingerprint(summary);
  const seen = Boolean(currentFingerprint && currentFingerprint === seenFingerprint);
  const unread = seen ? 0 : (summary?.unreadCount ?? 0);
  const badge = unread > 99 ? '99+' : String(unread);
  const items = summary?.items ?? [];

  const handleToggle = () => {
    setInboxFood(null);
    setGoalForDay(null);
    const next = !open;
    setOpen(next);
    cue(!next || !summary ? 'tap' : unread > 0 ? 'notice' : 'empty');
    if (next) {
      setShowRecap(false);
      markSeen(summary);
      void dailyGoal.refresh();
      void refresh();
    }
  };

  const currentGoal = commitment?.day === day ? commitment : null;
  const offerGoal = nextStepEnabled && message.action === 'meal' && !currentGoal && !food.error && dailyGoal.revision !== null;
  const snapshot = recap?.snapshot;
  // Keep the generic meal prompt inside the bell while Today is checking a specific meal.
  const showEmptyPreview = message.state === 'empty' && !(previewOnToday && snapshot?.talkMealVisible);
  const previewAfterSave = previewSurface === 'snap' && offerGoal && justLoggedId === message.mealId;
  const suggestions = snapshot?.day === day && (snapshot.mealsToday ?? 0) > 0 ? snapshot.goalSuggestions : undefined;
  const openGoalPicker = () => {
    if (!open) handleToggle();
    openedRevision.current = dailyGoal.revision;
    setGoalForDay(day);
  };
  const saveGoal = async (text: string) => {
    if (nutritionDay() !== day) { close(); return; }
    const result = await commit(text, openedRevision.current);
    openedRevision.current = result.revision;
    if (result.saved) {
      setGoalForDay(null);
      panelRef.current?.focus({ preventScroll: true });
    }
  };

  const handlePick = (item: NotificationActionItem) => {
    if (!mountedRef.current || ownerGeneration.current !== sessionSnapshot().generation) return;
    setOpen(false);
    if (item.kind === 'talk_result') onNavigate('voice-history', item.id.slice(5));
    else if (item.kind === 'phone_result') openPhoneResult(item.id);
    else if (item.kind === 'missed_calls') openMissedCalls();
    else if (item.target === 'receipts') {
      // Library → Receipts opens on its Unmatched filter whenever a receipt still needs a match.
      if (item.count === 1) void singleUnmatchedReceiptId().then(id => openLibraryReceipts(id ? { receipt: id } : {}));
      else openLibraryReceipts();
    }
    else {
      onNavigate(item.target);
      if (item.target === 'fitness' && /weight/i.test(item.id + ' ' + item.title)) {
        history.replaceState({ ...history.state, cupcakeFitnessTarget: 'weight' }, '');
        window.dispatchEvent(new Event('cupcake:fitness-weight'));
      }
    }
  };

  return (
    <div className={`nx-notif${open ? ' is-open' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className="nx-notif-btn"
        aria-label={`${recap ? 'Notifications and recap' : 'Notifications'}${unread > 0 ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={handleToggle}
      >
        <Bell size={18} aria-hidden="true" />
        {unread > 0 && <span className="nx-notif-badge" aria-hidden="true">{badge}</span>}
      </button>

      {snack.notice && appRoot && createPortal(<SnackCheck notice={snack.notice} name={ownerName}
        close={snack.dismiss} review={() => {
          if (!snack.notice || snack.notice.preview) return;
          setReviewMealId(snack.notice.id);
          snack.dismiss();
        }}/>, appRoot)}
      {hasMessage && !snack.notice && (!snack.suppressed || message.mealId !== snack.suppressed) && <BellMessagePreview day={day} message={message} assistant={recap.assistantName}
        anchor={triggerRef} eligible={(previewOnToday || previewAfterSave) && !nutrition.error && !reviewMealId && (showEmptyPreview || message.state === 'saved')}
        centerOpen={open} onAction={actOnMessage} onPickGoal={offerGoal ? openGoalPicker : undefined} />}
      {reviewMealId && appRoot && createPortal(<SavedMealDialog mealId={reviewMealId} meals={nutrition.history?.meals || fallback?.history?.meals || []} onSelect={setReviewMealId}
        returnFocus={triggerRef} onClose={() => setReviewMealId(null)} />, appRoot)}

      {open && (
        <>
          <div className="nx-notif-scrim" aria-hidden="true" onClick={() => close(true)} />
          <div ref={panelRef} className="nx-notif-panel" tabIndex={-1} role="dialog" aria-label={recap ? 'Notifications and recap' : 'Notifications'}>
            <header className="nx-notif-head">
              <div>
                <strong>Notifications</strong>
                {items.length > 0 && <small>{items.length} needing attention</small>}
              </div>
              <div className="nx-notif-head-actions">
                {!failed && <button
                  type="button"
                  className="nx-notif-icon-btn"
                  aria-label="Refresh notifications"
                  disabled={loading}
                  onClick={() => void refresh()}
                >
                  <RefreshCw size={15} aria-hidden="true" className={loading ? 'is-spinning' : undefined} />
                </button>}
                <button
                  type="button"
                  className="nx-notif-icon-btn"
                  aria-label="Close notifications"
                  onClick={event => close(event.detail > 0)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </header>

            {hasMessage && (goalForDay === day && offerGoal
              ? <BellGoalPicker suggestions={suggestions ?? Object.values(mealGoals)} onPick={saveGoal} saving={dailyGoal.saving} />
              : <BellMessage message={message} assistant={recap.assistantName} onAction={actOnMessage}
                  onPickGoal={offerGoal ? openGoalPicker : undefined} goalText={nextStepEnabled && message.action === 'meal' ? currentGoal?.text : undefined} />)}
            {hasMessage && nutrition.stale && message.action !== 'retry' &&
              <button type="button" className="cc-text-button" onClick={retryFood}>Retry food log</button>}
            {hasMessage && nextStepEnabled && message.action === 'meal' && (dailyGoal.message || dailyGoal.saving) &&
              <p className="nx-bell-meta" role="status">{dailyGoal.saving ? 'Saving goal…' : dailyGoal.message}
                {dailyGoal.message && !dailyGoal.saving && <button type="button" className="cc-text-button" onClick={() => void dailyGoal.refresh()}>Refresh goal</button>}
              </p>}
            {recap && <div className="nx-notif-recap">
              <button type="button" className="nx-notif-recap-toggle" aria-expanded={showRecap} aria-controls={recapId}
                onClick={() => setShowRecap(value => !value)}>
                Today’s recap<ChevronRight size={16} aria-hidden="true" />
              </button>
              <div id={recapId} hidden={!showRecap}>
                {showRecap && <TodayHeaderRecap recap={recap} onAction={() => setOpen(false)} />}
              </div>
            </div>}

            {failed ? (
              <p className="nx-notif-empty" role="status">
                {loading ? 'Checking your updates…' : items.length ? 'Showing earlier updates.' : 'Couldn’t check for updates.'}{' '}
                <button type="button" className="cc-text-button" aria-label="Refresh notifications"
                  disabled={loading} onClick={() => void refresh()}>Retry</button>
              </p>
            ) : !items.length && (
              <p className="nx-notif-empty" role="status">{loading || !summary
                ? 'Checking your updates…' : 'You’re all caught up. Nothing needs attention right now.'}</p>
            )}
            {items.length > 0 && (
              <ul className="nx-notif-list">
                {items.map(item => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`nx-notif-item is-${item.kind}`}
                      onClick={() => handlePick(item)}
                    >
                      <span className="nx-notif-item-ico"><ItemIcon kind={item.kind} /></span>
                      <span className="nx-notif-item-copy">
                        <strong>{item.title}</strong>
                        <small>{item.detail}</small>
                      </span>
                      <ChevronRight size={15} aria-hidden="true" className="nx-notif-item-chev" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
