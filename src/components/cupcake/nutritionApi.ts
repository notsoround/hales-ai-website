import { ACCOUNT_SESSIONS, privateFetch as fetch } from './accountMode';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { libraryRequest } from './library';
import { usePendingMealEstimates } from './usePendingMealEstimates';
import { nutritionRevision, subscribeDataChanges, useDataChanged } from './dataChanges';
import { privateAccessHeaders } from './privateAccess';
import { AccountRequestError, invalidateNutritionReads, sessionSnapshot, subscribeSession } from './accountSession';
import { addDays, EMPTY_NUTRITION_SETTINGS, mealDay, nutritionDay, nutritionDayStart, validDay, type FoodHistoryMeal, type NutritionHistory, type NutritionSettings, type NutritionSettingVersion } from './nutritionModel';

type NutritionScope = { generation: number; day: string; revision: number };
type NutritionState = { history: NutritionHistory | null; historyCheckedAt: number | null; settings: NutritionSettings; error: string; historyError: string; stale: boolean };
const EMPTY: NutritionState = { history: null, historyCheckedAt: null, settings: EMPTY_NUTRITION_SETTINGS, error: '', historyError: '', stale: false };
let sharedNutrition: (NutritionScope & NutritionState) | null = null;
let settingsWritten = 0;
const nutritionListeners = new Set<() => void>();

function currentScope(): NutritionScope {
  return { generation: ACCOUNT_SESSIONS ? sessionSnapshot().generation : 0, day: nutritionDay(), revision: nutritionRevision() };
}
function inScope(scope: NutritionScope) {
  return scope.generation === (ACCOUNT_SESSIONS ? sessionSnapshot().generation : 0)
    && scope.day === nutritionDay() && scope.revision === nutritionRevision();
}
function publishNutrition(scope: NutritionScope, next: NutritionState) {
  sharedNutrition = { ...next, ...scope };
  for (const listener of nutritionListeners) listener();
}

function subscribeNutritionSnapshot(listener: () => void) {
  nutritionListeners.add(listener);
  const offSession = subscribeSession(listener);
  const offData = subscribeDataChanges(listener);
  return () => { nutritionListeners.delete(listener); offSession(); offData(); };
}

function getNutritionSnapshot(): NutritionState {
  return sharedNutrition && inScope(sharedNutrition) ? sharedNutrition : EMPTY;
}

/** Read the latest loaded nutrition history & settings without triggering extra network calls. */
export function useNutritionSnapshot() {
  return useSyncExternalStore(subscribeNutritionSnapshot, getNutritionSnapshot, () => EMPTY);
}

export type FoodArchivePage = { meals: FoodHistoryMeal[]; total: number; nextCursor?: string | null; hasMore?: boolean; pendingCount: number; pendingByDay?: NutritionHistory['pendingByDay']; undatedLoggedCount: number; undatedMealIds?: string[]; coverageNote?: string };
export type FoodLedgerEntry = { id: string; type: string; date: string; time?: string; title?: string; calories?: number | null; details?: { mealId?: string | null; mealGroupId?: string; sameMealAs?: string; protein?: number | null; carbs?: number | null; fat?: number | null; sugar?: number | null } };
export type FoodLedgerPage = { items?: FoodLedgerEntry[]; nextCursor?: string | null; coverage?: { scope?: string; complete?: boolean; notes?: string[] } };

/** Parse only a saved, valid clock time. Missing/noon defaults and ambiguous DST clocks are never meal timestamps. */
export function foodLedgerTime(day: string, time: string | undefined): string | null {
  if (!validDay(day) || !time) return null;
  const qualified = /^(\d{2}):(\d{2}):(\d{2})([+-]\d{2}:\d{2})$/.exec(time.trim());
  if (qualified) {
    if (Number(qualified[1]) > 23 || Number(qualified[2]) > 59 || Number(qualified[3]) > 59) return null;
    const parsed = new Date(`${day}T${time.trim()}`);
    return Number.isFinite(parsed.getTime()) && nutritionDay(parsed) === day ? parsed.toISOString() : null;
  }
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(time.trim());
  if (!match) return null;
  let hour = Number(match[1]); const minute = Number(match[2]), second = Number(match[3] || 0), ampm = match[4]?.toUpperCase();
  if (minute > 59 || second > 59 || (ampm ? hour < 1 || hour > 12 : hour > 23)) return null;
  if (ampm) hour = hour % 12 + (ampm === 'PM' ? 12 : 0);
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const desired = `${String(hour).padStart(2, '0')}:${match[2]}:${String(second).padStart(2, '0')}`;
  // Both possible offsets cover DST changes; accept one unambiguous real instant.
  const nominal = Date.parse(`${day}T${desired}Z`), matches = [5, 6].map(offset => nominal + offset * 3600000).filter(ms => nutritionDay(new Date(ms)) === day && clock.format(new Date(ms)) === desired);
  return matches.length === 1 ? new Date(matches[0]).toISOString() : null;
}
export function mergeFoodHistory(archive: FoodArchivePage, ledger: FoodLedgerEntry[], complete: boolean): NutritionHistory {
  const meals = new Map<string, FoodHistoryMeal>();
  for (const meal of archive.meals) meals.set(meal.id, meal);
  const datedLedgerIds = new Set<string>();
  for (const entry of ledger) {
    if (entry.type !== 'food' || !entry.id || !validDay(entry.date)) continue;
    const canonical = /^meal_[a-f0-9]{32}$/.test(entry.details?.mealId || '') ? entry.details!.mealId! : entry.id;
    datedLedgerIds.add(canonical);
    if (meals.has(canonical)) continue;
    const calories = typeof entry.calories === 'number' && Number.isFinite(entry.calories) && entry.calories >= 0 ? entry.calories : null;
    meals.set(canonical, { id: canonical, source: 'food_sheet', date: entry.date, description: entry.title || 'Logged food',
      consumedAt: foodLedgerTime(entry.date, entry.time), sheetLoggedAt: 'canonical_food_sheet', countedInTotals: true, imageStored: false,
      ...(entry.details?.mealGroupId && /^meal_[a-f0-9]{32}$/.test(entry.details.mealGroupId) &&
          entry.details.sameMealAs && /^meal_[a-f0-9]{32}$/.test(entry.details.sameMealAs)
        ? { mealGroupId: entry.details.mealGroupId, sameMealAs: entry.details.sameMealAs } : {}),
      total: { calories, protein_g: entry.details?.protein ?? null, carbs_g: entry.details?.carbs ?? null, fat_g: entry.details?.fat ?? null, sugar_g: entry.details?.sugar ?? null }, totalIsPartial: calories === null });
  }
  const ids = archive.undatedMealIds;
  const undated = Array.isArray(ids) && new Set(ids).size === archive.undatedLoggedCount && ids.length === archive.undatedLoggedCount
    ? ids.filter(id => !datedLedgerIds.has(id)).length : archive.undatedLoggedCount;
  const values = [...meals.values()].filter(meal => !!mealDay(meal));
  return { meals: values, complete, pendingCount: archive.pendingCount, pendingByDay: archive.pendingByDay, undatedLoggedCount: undated, unknownTimeCount: values.filter(m => !m.consumedAt).length,
    scope: 'canonical_food_and_saved_photos', coverageNote: 'Saved photo meals and canonical Food ledger rows, matched once by meal ID. Calories are logged estimates; meals you did not log may be missing.' };
}

async function readLedgerPage(cursor?: string): Promise<FoodLedgerPage> {
  const response = await fetch(`https://automate.hales.ai/webhook/cupcake-feed?scope=food-history${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: privateAccessHeaders(), cache: 'no-store', signal: AbortSignal.timeout(60000) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.coverage?.scope !== 'food-history') throw Error('Older Food ledger history is unavailable. Saved photo totals may be incomplete.');
  return data;
}
export async function loadNutritionHistory(request = libraryRequest, readLedger = readLedgerPage): Promise<{ history: NutritionHistory; error: string }> {
  let archive: FoodArchivePage = { meals: [], total: 0, pendingCount: 0, undatedLoggedCount: 0 }, archiveError = '', ledgerError = '', archiveCause: unknown;
  const entries: FoodLedgerEntry[] = [];
  const archiveLoad = async () => {
    const seen = new Set<string>(); let cursor: string | undefined;
    do {
      const page = await request<FoodArchivePage>({ action: 'food_history', limit: 200, ...(cursor ? { cursor } : {}) });
      if (cursor && (archive.pendingCount !== page.pendingCount || archive.undatedLoggedCount !== page.undatedLoggedCount ||
        JSON.stringify(archive.pendingByDay) !== JSON.stringify(page.pendingByDay))) throw Error('Saved meal coverage changed while loading. Refresh to finish.');
      archive = { ...page, meals: [...archive.meals, ...page.meals] };
      if (page.hasMore && !page.nextCursor) throw Error('Saved meal pagination did not finish.');
      cursor = page.nextCursor || undefined;
      if (cursor && seen.has(cursor)) throw Error('Saved meal pagination did not advance.');
      if (cursor) seen.add(cursor);
    } while (cursor);
    if (new Set(archive.meals.map(m => m.id)).size < archive.total) throw Error('Saved meal history changed while loading. Refresh to finish.');
  };
  const ledgerLoad = async () => {
    const seen = new Set<string>(); let cursor: string | undefined;
    do {
      const page = await readLedger(cursor); entries.push(...(page.items || []));
      cursor = page.nextCursor || undefined;
      if (!cursor && page.coverage?.complete === false) throw Error('Older Food ledger history is incomplete.');
      if (cursor && seen.has(cursor)) throw Error('Food ledger pagination did not advance.');
      if (cursor) seen.add(cursor);
    } while (cursor);
  };
  await Promise.all([archiveLoad().catch(e => { archiveCause = e; archiveError = e instanceof Error ? e.message : 'Saved food photos could not load.'; }), (ACCOUNT_SESSIONS ? Promise.resolve() : ledgerLoad()).catch(e => { ledgerError = e instanceof Error ? e.message : 'Older Food ledger could not load.'; })]);
  // An account's only meal source failed before returning any entries. Keep this distinct from a successful empty log.
  if (ACCOUNT_SESSIONS && archiveError && (archive.meals.length === 0 || canKeepHistory(archiveCause))) throw archiveCause instanceof Error ? archiveCause : Error(archiveError);
  const error = [archiveError, ledgerError].filter(Boolean).join(' ');
  const history = mergeFoodHistory(archive, entries, !error);
  return { history: ACCOUNT_SESSIONS ? {...history, scope:'owned_local_saved_meals', coverageNote:'Saved meals from your account only. Private Food Sheet history is unavailable for account sign-in.'} : history, error };
}

/** A dropped connection or a timed-out/aborted request is worth one more try; a server answer, a sign-out or an account change is not. */
export function isTransientLoadError(error: unknown): boolean {
  const named = error as { name?: unknown; message?: unknown } | null;
  const name = typeof named?.name === 'string' ? named.name : '', message = typeof named?.message === 'string' ? named.message : '';
  if (name === 'AbortError') return !/account changed/i.test(message);
  if (name === 'TypeError') return true;
  return error instanceof Error && /failed to fetch|load failed|network ?error|timed out|aborted/i.test(message);
}
const FOOD_LOAD_FALLBACK = 'Couldn’t reach Cupcake right now. Try again.';
/** Plain wording for a failed Food load. Account request errors already carry friendly copy; raw browser errors do not. */
export function foodLoadErrorText(error: unknown): string {
  if (isTransientLoadError(error)) return FOOD_LOAD_FALLBACK;
  const message = error instanceof Error ? error.message.trim() : '';
  return message && message.length <= 200 ? message : FOOD_LOAD_FALLBACK;
}
/** Load Food history, trying once more after a network error or abort. `canRetry` lets the caller refuse when the screen or account has moved on. */
export async function loadNutritionHistoryRetrying(
  load: () => Promise<{ history: NutritionHistory; error: string }> = loadNutritionHistory,
  options: { canRetry?: () => boolean; delayMs?: number } = {},
): Promise<{ history: NutritionHistory; error: string }> {
  try { return await load(); }
  catch (first) {
    if (!isTransientLoadError(first) || (options.canRetry && !options.canRetry())) throw first;
    await new Promise<void>(resolve => setTimeout(resolve, options.delayMs ?? 700));
    if (options.canRetry && !options.canRetry()) throw first;
    return await load();
  }
}

function canKeepHistory(reason: unknown) {
  return isTransientLoadError(reason) || (reason instanceof AccountRequestError &&
    (reason.code === 'account_read_throttled' || reason.code === 'account_read_unavailable'));
}

export function useNutritionData() {
  // The account shell changes routes by unmounting them. Keep the last confirmed
  // history in the bell's scoped memory so a returning screen can still show it.
  // Legacy private-key sessions have no account generation, so stay mount-local.
  const shared = useNutritionSnapshot();
  const [local, setLocal] = useState(EMPTY);
  const data = ACCOUNT_SESSIONS ? shared : local;
  const [busy, setBusy] = useState(false);
  usePendingMealEstimates(data.history);
  const generation = useRef(0);
  const owner = ACCOUNT_SESSIONS ? sessionSnapshot().generation : 0;
  const attempted = useRef<{ scope: NutritionScope; startedAt: number; pending: boolean } | null>(null);
  const invalidate = useCallback(() => { generation.current++; attempted.current = null; }, []);
  const read = useCallback(async function load(fresh = false, recover = true): Promise<void> {
    if (ACCOUNT_SESSIONS) {
      if (!sessionSnapshot().identity || sessionSnapshot().generation !== owner) return;
      if (fresh || (attempted.current && attempted.current.scope.day !== nutritionDay())) {
        // A pre-resume or pre-goal request must not satisfy this check, even
        // when the transport has an identical request in flight. Preserve
        // only this account's confirmed data for a possible offline fallback.
        const previous = getNutritionSnapshot();
        invalidateNutritionReads();
        if (previous !== EMPTY) publishNutrition(currentScope(), previous);
      } else if (attempted.current?.pending && inScope(attempted.current.scope)) return;
    }
    const current = ++generation.current;
    const scope = currentScope();
    const sameScreen = () => current === generation.current && inScope(scope);
    const savedAtStart = settingsWritten;
    const attempt = { scope, startedAt: Date.now(), pending: true };
    attempted.current = attempt;
    setBusy(true);
    // Signed-in reads already have bounded retries at the transport layer.
    const [food, preferences] = await Promise.allSettled([
      ACCOUNT_SESSIONS ? loadNutritionHistory() : loadNutritionHistoryRetrying(loadNutritionHistory, { canRetry: sameScreen }),
      libraryRequest<{ settings: NutritionSettings }>({ action: 'food_settings_get' }),
    ]);
    attempt.pending = false;
    if (!sameScreen()) {
      // A verification can invalidate reads before emitting a confirmed edit.
      // If no newer load took over, recover once, then offer an explicit retry.
      if (current !== generation.current || currentScope().generation !== owner) return;
      if (ACCOUNT_SESSIONS && recover && document.visibilityState !== 'hidden') return load(false, false);
      if (ACCOUNT_SESSIONS && getNutritionSnapshot() === EMPTY) {
        const error = 'Your food log changed while loading. Refresh to check it again.';
        publishNutrition(currentScope(), { ...EMPTY, error, historyError: error });
      }
      setBusy(false);
      return;
    }
    const errors: string[] = [];
    let history: NutritionHistory | null = null, historyError = '', stale = false;
    if (food.status === 'fulfilled') {
      history = food.value.history;
      if (food.value.error) errors.push(food.value.error);
    } else {
      historyError = foodLoadErrorText(food.reason);
      errors.push(historyError);
      const previous = getNutritionSnapshot().history;
      if (ACCOUNT_SESSIONS && previous?.complete && canKeepHistory(food.reason)) {
        history = previous;
        stale = true;
      }
    }
    // Never let an older GET undo a save confirmed while this read was in flight.
    const saved = savedAtStart !== settingsWritten;
    const settings = saved ? getNutritionSnapshot().settings : preferences.status === 'fulfilled' ? preferences.value.settings : EMPTY_NUTRITION_SETTINGS;
    if (!saved && preferences.status === 'rejected') errors.push('Nutrition settings could not load. Target and energy comparisons are unavailable.');
    const historyCheckedAt = history?.complete && !stale ? attempt.startedAt : null;
    const next = { history, historyCheckedAt, settings, error: errors.join(' '), historyError, stale };
    if (!ACCOUNT_SESSIONS) setLocal(next);
    publishNutrition(scope, next);
    setBusy(false);
  }, [owner]);
  const reload = useCallback(() => read(), [read]);
  // Once per threshold, even after a failed check. An explicit retry, a
  // confirmed edit or the next foreground transition can try again.
  const refreshSince = useCallback((since: number) => {
    if (!ACCOUNT_SESSIONS || !Number.isFinite(since) || since > Date.now() || document.visibilityState === 'hidden') return;
    const last = attempted.current;
    if ((last && inScope(last.scope) && last.startedAt >= since) || (getNutritionSnapshot().historyCheckedAt ?? -Infinity) >= since) return;
    void read(true);
  }, [read]);
  const day = nutritionDay();
  useEffect(() => invalidate, [invalidate]);
  useEffect(() => {
    // Today’s minute ticker lives in a child. The nutrition owner needs its
    // own midnight wake, including on 23- and 25-hour Chicago days.
    const last = attempted.current?.scope;
    if (!ACCOUNT_SESSIONS || last?.generation !== owner || last.day !== day) void reload();
    if (!ACCOUNT_SESSIONS) return;
    const midnight = nutritionDayStart(addDays(day, 1));
    const wake = window.setTimeout(() => {
      if (document.visibilityState !== 'hidden' && attempted.current?.scope.day !== nutritionDay()) void reload();
    }, Math.max(0, midnight - Date.now() + 1));
    return () => window.clearTimeout(wake);
  }, [reload, owner, day]);
  useEffect(() => {
    if (!ACCOUNT_SESSIONS) return;
    let away = document.visibilityState === 'hidden';
    const leave = () => { away = true; };
    const resume = () => {
      if (document.visibilityState === 'hidden') { leave(); return; }
      if (!away) return;
      away = false;
      void read(true);
    };
    // Run before the shell's long-absence refresh. Its wildcard reload then
    // joins this check. A focus event alone (e.g. a picker) is not a return.
    document.addEventListener('visibilitychange', resume, true);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume, true);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('focus', resume);
    };
  }, [read]);
  useDataChanged(['food', 'food-refresh', 'plan', 'exercise'], () => { void reload(); });
  const saveSettings = useCallback(async (version: NutritionSettingVersion) => {
    const scope = currentScope();
    if (scope.generation !== owner) return;
    const response = await libraryRequest<{ settings: NutritionSettings }>({ action: 'food_settings_save', calorieTarget: version.calorieTarget, expenditureEstimate: version.expenditureEstimate, effectiveFrom: version.effectiveFrom }, { foodGesture: true });
    const now = currentScope();
    if (now.generation !== owner || now.day !== scope.day) return;
    settingsWritten++;
    if (!ACCOUNT_SESSIONS) setLocal(prev => ({ ...prev, settings: response.settings }));
    publishNutrition(now, { ...getNutritionSnapshot(), settings: response.settings });
  }, [owner]);
  return { ...data, loading: busy && !data.history, refreshing: busy && !!data.history, reload, refreshSince, saveSettings };
}
