import { ACCOUNT_SESSIONS, privateFetch as fetch } from './accountMode';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { libraryRequest } from './library';
import { usePendingMealEstimates } from './usePendingMealEstimates';
import { useDataChanged } from './dataChanges';
import { privateAccessHeaders } from './privateAccess';
import { sessionSnapshot } from './accountSession';
import { EMPTY_NUTRITION_SETTINGS, mealDay, nutritionDay, validDay, type FoodHistoryMeal, type NutritionHistory, type NutritionSettings, type NutritionSettingVersion } from './nutritionModel';

type SharedNutritionState = { generation: number; history: NutritionHistory | null; error: string; settings: NutritionSettings };
const EMPTY_SHARED: SharedNutritionState = { generation: -1, history: null, error: '', settings: EMPTY_NUTRITION_SETTINGS };
let sharedNutrition: SharedNutritionState = EMPTY_SHARED;
const nutritionListeners = new Set<() => void>();

function publishNutrition(history: NutritionHistory | null, settings: NutritionSettings, error: string) {
  const gen = ACCOUNT_SESSIONS ? sessionSnapshot().generation : 0;
  sharedNutrition = { generation: gen, history, settings, error };
  for (const listener of nutritionListeners) listener();
}

function subscribeNutritionSnapshot(listener: () => void) {
  nutritionListeners.add(listener);
  return () => { nutritionListeners.delete(listener); };
}

function getNutritionSnapshot(): SharedNutritionState {
  const gen = ACCOUNT_SESSIONS ? sessionSnapshot().generation : 0;
  return sharedNutrition.generation === gen ? sharedNutrition : EMPTY_SHARED;
}

/** Read the latest loaded nutrition history & settings without triggering extra network calls. */
export function useNutritionSnapshot() {
  return useSyncExternalStore(subscribeNutritionSnapshot, getNutritionSnapshot, () => EMPTY_SHARED);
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
  if (ACCOUNT_SESSIONS && archiveError && archive.meals.length === 0) throw archiveCause instanceof Error ? archiveCause : Error(archiveError);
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

export function useNutritionData() {
  const [history, setHistory] = useState<NutritionHistory | null>(null), [settings, setSettings] = useState<NutritionSettings>(EMPTY_NUTRITION_SETTINGS), [busy, setBusy] = useState(false), [error, setError] = useState(''), [historyError, setHistoryError] = useState(''), [stale, setStale] = useState(false);
  usePendingMealEstimates(history);
  const generation = useRef(0);
  // The last history that loaded for the signed-in account. A reload keeps showing it instead of blanking the dial.
  const lastGood = useRef<{ account: number; history: NutritionHistory } | null>(null);
  const invalidate = useCallback(() => { generation.current++; }, []);
  const reload = useCallback(async () => {
    const current = ++generation.current;
    const account = ACCOUNT_SESSIONS ? sessionSnapshot().generation : 0;
    const prior = lastGood.current && lastGood.current.account === account ? lastGood.current.history : null;
    setBusy(true); setError(''); setHistoryError(''); setStale(false);
    if (!prior) { lastGood.current = null; setHistory(null); }
    const sameScreen = () => current === generation.current && (ACCOUNT_SESSIONS ? sessionSnapshot().generation : 0) === account;
    const [food, preferences] = await Promise.allSettled([loadNutritionHistoryRetrying(loadNutritionHistory, { canRetry: sameScreen }), libraryRequest<{ settings: NutritionSettings }>({ action: 'food_settings_get' })]);
    if (current !== generation.current) return;
    const errors: string[] = [];
    let nextHistory: NutritionHistory | null = null;
    let nextSettings: NutritionSettings = EMPTY_NUTRITION_SETTINGS;
    let failedWithKept = false, foodError = '';
    if (food.status === 'fulfilled') { nextHistory = food.value.history; lastGood.current = { account, history: nextHistory }; setHistory(nextHistory); if (food.value.error) errors.push(food.value.error); }
    else {
      foodError = foodLoadErrorText(food.reason); errors.push(foodError);
      // A failed refresh never turns known numbers into blanks, and never into zeros: keep the last good history, marked stale.
      if (prior) { nextHistory = prior; failedWithKept = true; }
      else { lastGood.current = null; setHistory(null); }
    }
    if (preferences.status === 'fulfilled') { nextSettings = preferences.value.settings; setSettings(nextSettings); }
    else { setSettings(EMPTY_NUTRITION_SETTINGS); errors.push('Nutrition settings could not load. Target and energy comparisons are unavailable.'); }
    publishNutrition(nextHistory, nextSettings, errors.join(' '));
    setStale(failedWithKept); setHistoryError(foodError); setError(errors.join(' ')); setBusy(false);
  }, []);
  useEffect(() => { void reload(); return invalidate; }, [reload, invalidate]);
  useDataChanged(['food', 'exercise'], () => { void reload(); });
  const saveSettings = useCallback(async (version: NutritionSettingVersion) => {
    const response = await libraryRequest<{ settings: NutritionSettings }>({ action: 'food_settings_save', calorieTarget: version.calorieTarget, expenditureEstimate: version.expenditureEstimate, effectiveFrom: version.effectiveFrom }, { foodGesture: true });
    setSettings(response.settings);
    publishNutrition(getNutritionSnapshot().history, response.settings, getNutritionSnapshot().error);
  }, []);
  // `loading` keeps its meaning (nothing to show yet); `refreshing` is a reload over data that is already on screen.
  return { history, settings, loading: busy && !history, refreshing: busy && !!history, stale, error, historyError, reload, saveSettings };
}
