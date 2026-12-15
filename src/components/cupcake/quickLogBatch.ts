import { chicagoTime } from './exerciseApi';
import { nutritionDay } from './nutritionModel';
import {
  pastMealTime, quickLogItems, quickLogKind, quickLogWhen, quickLogRequest, saveQuickLog, stepTotal,
  type QuickLogDraft, type QuickLogKind, type QuickLogReceipt, type QuickLogRequest,
} from './quickLogActions';
import type { QuickLogContext } from './quickLog';
import { splitQuickLog } from './quickLogSplit';

export type QuickPart = Pick<QuickLogDraft, 'kind' | 'text'>;
export type ReviewRow = QuickLogDraft & { checked: boolean };
export const destinations = { meal: 'Food', exercise: 'Exercise', steps: 'Steps', nap: 'Nap', note: 'Note' };

export function reviewRows(text: string, parts: QuickPart[], context: QuickLogContext, now: number, requestId: string): ReviewRow[] {
  const first = quickLogWhen(parts[0]?.text ?? text, context, now);
  const suggested = parts.length ? parts : [
    { text, kind: quickLogKind(text) },
    { text: '', kind: 'note' as const },
  ];
  return suggested.map(({ text: phrase, kind }, index) => {
    // A single historical day scopes both clauses. Do not borrow a clock
    // time from a different activity or guess a date inside a range.
    const { day, time } = quickLogWhen(phrase, first.day ? { ...context, day: first.day } : context, now);
    const approx = !time && kind === 'meal' ? pastMealTime(phrase, day, now) : '';
    return {
      kind, text: phrase, snack: kind === 'meal' && /\bsnack(?:ed|ing)?\b/i.test(phrase), checked: true, day, time: time || approx, approximate: !!approx,
      stepCount: stepTotal(phrase),
      // Keep row identities distinct even if a category changes during review.
      requestId: index === 0 ? requestId : crypto.randomUUID(),
    };
  });
}

export type BatchEntry = { kind: QuickLogKind; request: QuickLogRequest; attempted?: boolean; receipt?: QuickLogReceipt };
type Send = Parameters<typeof saveQuickLog>[1];

// A retry is a replay of the original frozen request for unresolved entries
// only. No transcript, queued mutation or credential is persisted in storage.
export async function saveQuickEntries(plan: BatchEntry[], send: Send, confirmed: (result: QuickLogReceipt) => void) {
  for (const item of plan) {
    if (item.receipt) continue;
    item.attempted = true;
    const receipt = await saveQuickLog(item.request, async <T,>(body: Record<string, unknown>) => {
      const reply = await send<T>(body);
      if (item.request.action === 'exercise_log' && item.request.items.length) {
        const saved = (reply as { entry?: { items?: Workout['items'] } })?.entry?.items;
        if (!saved || saved.length !== item.request.items.length || item.request.items.some((x,i) =>
          x.activity !== saved[i]?.activity || x.reps !== saved[i]?.reps)) throw Error('Unconfirmed exercise details');
      }
      return reply;
    });
    item.receipt = receipt;
    confirmed(receipt);
  }
}

type StoredQuickMeal = {
  id: string; description?: string; consumedAt?: string; source?: string; note?: string;
  logState?: string; countedInTotals?: boolean; manualLoggedAt?: string;
  dedupeKey?: string; descriptionEstimateId?: string;
};

// Older releases sometimes sent a whole recording to Food. Only the verified
// Quick log receipt can anchor a recovery. Never infer identity from a food name.
export function savedQuickWorkout(meal: StoredQuickMeal) {
  const key = meal.dedupeKey;
  if (!key || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(key) ||
    meal.note !== 'Confirmed in Quick log · ' + key || meal.source !== 'manual-entry' ||
    !meal.manualLoggedAt || meal.countedInTotals !== true || meal.logState !== 'logged' ||
    !meal.description || !meal.consumedAt || !Number.isFinite(Date.parse(meal.consumedAt))) return;
  const parts = splitQuickLog(meal.description);
  const workout = parts.find(p => p.kind === 'exercise');
  if (parts.length !== 2 || !parts.some(p => p.kind === 'meal') || !workout || !quickLogItems(workout.text).length) return;
  // Recovery is intentionally narrower than a new review. A separate time
  // or uncertain date needs a fresh entry, never the meal's timestamp.
  if (/\b(?:ago|yesterday|earlier|last|later|before|after|at \d+|morning|evening|noon|midnight|\w+day)\b|\d:\d/i.test(meal.description)) return;
  return { key, text: workout.text, at: Date.parse(meal.consumedAt), mealId: meal.id, original: meal.description };
}

type Recovery = NonNullable<ReturnType<typeof savedQuickWorkout>>;
type Workout = { id: string; performedAt: string; description: string; items?: {activity: string; reps?: number}[] };

export async function recoverQuickWorkout(source: Recovery, send: Send, now: number, confirm = false) {
  const { meal } = await send<{ meal?: StoredQuickMeal }>({ action: 'food_get', mealId: source.mealId });
  const current = meal && savedQuickWorkout(meal);
  if (!current || current.key !== source.key || current.mealId !== source.mealId ||
    current.at !== source.at || current.original !== source.original || current.text !== source.text) throw Error('Meal changed');
  const { at, key, text } = current;
  const request = quickLogRequest({
    kind: 'exercise', requestId: key, text,
    day: nutritionDay(new Date(at)), time: chicagoTime(at),
  }, now);
  if (request.action !== 'exercise_log' || Date.parse(request.performedAt) !== at) throw Error('Check time');
  const items = request.items;
  if (!items?.length) throw Error('No exact strength detail');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cupcake-exercise-v1:' + request.requestId));
  const id = 'exe_' + Array.from(new Uint8Array(digest).slice(0,12), b => b.toString(16).padStart(2,'0')).join('');
  async function find() {
    const { entries, pageComplete } = await send<{ entries: Workout[]; pageComplete: boolean }>({
      action: 'exercise_list', start: new Date(at - 1800000).toISOString(), end: new Date(at + 1800000).toISOString(), limit: 100,
    });
    if (!pageComplete || !Array.isArray(entries)) throw Error('Incomplete exercise history');
    const saved = entries.find(e => e.id === id);
    if (saved) {
      if (Date.parse(saved.performedAt) !== at || saved.description !== request.description ||
        saved.items?.length !== items.length || items.some((x,i) =>
          x.activity !== saved.items?.[i].activity || x.reps !== saved.items?.[i].reps)) throw Error('Exercise mismatch');
      return 'saved';
    }
    const compact = (s: string) => s.toLowerCase().replace(/[ -]/g,'').replace(/s$/, '');
    if (entries.some(e => items.some(x => compact(e.description).includes(compact(x.activity))
      || e.items?.some(y => compact(y.activity) === compact(x.activity))))) return 'possible';
    return 'missing';
  }
  const state = await find();
  if (!confirm || state !== 'missing') return state;
  // There is deliberately no Food mutation in the recovery plan.
  await saveQuickEntries([{kind: 'exercise', request}], send, () => undefined);
  if (await find() !== 'saved') throw Error('Unconfirmed recovery');
  return 'saved' as const;
}
