import { chicagoTime, chicagoWallTime, EXERCISE_MAX_AGE_MS, type ExerciseItem } from './exerciseApi';
import { addDays, nutritionDay, validDay } from './nutritionModel';
import type { QuickLogContext } from './quickLog';

export type QuickLogKind = 'meal' | 'exercise' | 'nap' | 'note';
export type QuickLogWhen = { day: string; time: string };
export type QuickLogDraft = QuickLogWhen & { kind: QuickLogKind; text: string; requestId: string };
const compact = (value: string) => value.trim().replace(/\s+/g, ' ');
const normalized = (value: string) => compact(value).toLowerCase().replace(/[‘’]/g, "'").replace(/[‐‑–—]/g, '-');

// Suggestions are local. A question, plan, correction, transaction, or mixed
// account of several activities should never turn into a new meal by itself.
export function quickLogKind(text: string): QuickLogKind {
  // A request to log a preceding statement is not a question about whether
  // the activity happened. Keep the full original wording in the saved row.
  const words = normalized(text);
  const request = /\b(?:can|could|would|will) you (?:please )?(?:log|save|record) (?:that|it|this)(?: (?:under|as|in) (?:my |an? )?(exercise|workout|food|meal|snack|nap))?(?: for me)?[.?!]*$/.exec(words);
  const value = request ? words.slice(0, request.index).trim() : words;
  if (!value || /\?|^(?:can|did (?:i|we|you)|do|what|when|why|how|will|is)\b/.test(value)
    || /\b(?:not|never|no|don't|didn't|haven't|hasn't|won't|should|would|could|might|if|tomorrow|plan(?:ning)?|going to|gonna|i'll|want to|need to|wish|thinking about|remind|remember|note|skipped)\b/.test(value)
    || /\b(?:instead|correct|change|update|edit|remove|delete|reconcile|charged?|bought|paid|purchase|receipt)\b/.test(value)) return 'note';
  const nap = /\b(?:nap(?:s|ped)?|dozed off)\b/.test(value);
  const meal = /\b(?:ate|eaten|drank|consumed|snacked|whey|protein (?:shake|bar|powder))\b/.test(value)
    || /\b(?:breakfast|lunch|dinner|supper|meal|snack)\b/.test(value.replace(/\b(?:after|before|until|since) (?:my )?(?:breakfast|lunch|dinner|supper|meal|snack)\b/g, ''))
    || /\b(?:had|finished|log)\b.{0,55}\b(?:bananas?|apples?|fruit|almonds?|nuts|cookies?|yogurt|eggs?|toasts?|oatmeal|coffee|smoothie|milk|pizza|tacos?|chicken|soup|salad|sandwich|bread|rice|beef|fish)\b/.test(value);
  const exercise = /\b(?:push[ -]?ups?|pull[ -]?ups?|sit[ -]?ups?|squats?|lunges?|burpees?|planks?|jumping jacks?|deadlifts?|bench press|kettlebells?|work[ -]?out|worked out|lifted weights|exercised|jogged|walked|cycled|biked|swam|went (?:for a |on a )?(?:walk|run|ride|swim|hike)|(?:ran|walk|run|swim|hike) (?:for )?\w+ (?:miles?|km|minutes?|blocks?))\b/.test(value);
  if (Number(nap) + Number(meal) + Number(exercise) !== 1) return 'note';
  const kind = nap ? 'nap' : meal ? 'meal' : 'exercise';
  if (request?.[1]) {
    const target = request[1] === 'nap' ? 'nap' : ['exercise','workout'].includes(request[1]) ? 'exercise' : 'meal';
    if (kind !== target) return 'note';
  }
  return kind;
}

// Match Clock's Chicago calendar. A period with multiple days and a past day
// without a time both require a choice rather than an invented meal timestamp.
export function quickLogWhen(text: string, context: QuickLogContext, now: number): QuickLogWhen {
  const value = normalized(text), today = nutritionDay(new Date(now));
  const ago = /\b(\d{1,3}) (minutes?|mins?|hours?|hrs?) ago\b/.exec(value);
  if (ago) {
    const at = now - Number(ago[1]) * (ago[2][0] === 'h' ? 3600000 : 60000);
    return { day: nutritionDay(new Date(at)), time: chicagoTime(at) };
  }
  const clock = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\b/.exec(value);
  const weekOrDate = /\b(?:last week|last month|days? ago|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/.test(value);
  const day = /\b(?:yesterday|last night|last evening)\b/.test(value) ? addDays(today, -1)
    : weekOrDate ? ''
    : /\b(?:just now|i just|today|this morning|this afternoon|this evening|tonight)\b/.test(value) ? today
    : context.day ?? (context.start && context.start !== context.end ? '' : context.start || today);
  const earlier = /\b(?:earlier|morning|afternoon|evening|ago|at \d|noon|midnight)\b/.test(value);
  const time = clock ? String(Number(clock[1]) % 12 + (clock[3] === 'p' ? 12 : 0)).padStart(2, '0') + ':' + (clock[2] ?? '00')
    : day === today && !earlier ? chicagoTime(now) : '';
  return { day, time };
}

const amounts: Record<string, number> = {
  one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10,
  eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16, seventeen:17,
  eighteen:18, nineteen:19, twenty:20, thirty:30, forty:40, fifty:50, sixty:60,
};
const count = (value: string) => Number(value) || amounts[value];

function explicitMinutes(text: string): number | undefined {
  const value = normalized(text);
  if (/\b(?:ago|sets?|each|times|and a half|hundred|thousand)\b/.test(value)
    || (value.match(/(?:minutes?|mins?|hours?|hrs?)\b/g)?.length ?? 0) > 1) return;
  const duration = /\b(\w+)[ -]?(minutes?|mins?|hours?|hrs?)\b/.exec(value);
  if (!duration || /\d[.,:]\d|\b(?:twenty|thirty|forty|fifty|sixty|hundred)[ -]\w+\s+(?:min|hour)/.test(value)) return;
  const minutes = count(duration[1]) * (duration[2][0] === 'h' ? 60 : 1);
  return minutes > 0 && minutes <= 1440 ? minutes : undefined;
}

// Keep an exact rep count when stated. No inferred sets, body weight, exercise
// duration, intensity, or calorie burn. The complete description is always kept.
export function quickLogItems(text: string): ExerciseItem[] {
  const value = normalized(text);
  if (/\b(?:sets?|rounds?|each|times|hundred|thousand|x)\b|\d[.,:/-]\d/.test(value)) return [];
  const matches = value.matchAll(/\b(\w+) (push[ -]?ups?|pull[ -]?ups?|sit[ -]?ups?|squats?|lunges?|burpees?|jumping jacks?)\b/g);
  return Array.from(matches).flatMap(([raw, amount, activity]) => {
    if (/\b(?:twenty|thirty|forty|fifty|sixty)[ -]$/.test(value.slice(0, value.indexOf(raw)))) return [];
    const reps = count(amount);
    return Number.isInteger(reps) && reps > 0 && reps <= 1000 ? [{ activity, reps }] : [];
  }).slice(0, 20);
}

export function quickLogProblem(draft: QuickLogDraft, now: number) {
  const { kind, text, day, time } = draft;
  if (!text.trim()) return 'Say or type what happened.';
  const detail = kind === 'meal' || kind === 'exercise';
  if (text.trim().length > 2000) return 'Shorten this to 2,000 characters.';
  if (detail && compact(text).length > 300) return 'Shorten this to 300 characters or keep the full text as a note.';
  if (!validDay(day) || day < '1970-01-01' || day > nutritionDay(new Date(now))) return 'Choose a date through today.';
  if (!detail) return '';
  const at = chicagoWallTime(day, time);
  if (!Number.isFinite(at) || chicagoTime(at) !== time || nutritionDay(new Date(at)) !== day) return 'Pick the time in Chicago.';
  if (at > now) return 'Choose a time that has already passed.';
  if (kind === 'exercise' && now - at > EXERCISE_MAX_AGE_MS) return 'Choose a workout within 31 days or save a note.';
  if (kind === 'meal' && now - at > 400 * 86400000) return 'Choose a meal within 400 days or save a note.';
  return '';
}

export function quickLogRequest(draft: QuickLogDraft, now: number) {
  const problem = quickLogProblem(draft, now);
  if (problem) throw Error(problem);
  const { kind, requestId, day, time, text } = draft;
  const description = compact(text);
  if (kind === 'meal') return {
    action: 'food_manual_log' as const, confirmConsumed: true, dedupeKey: requestId, description,
    consumedAt: new Date(chicagoWallTime(day, time)).toISOString(), source: 'manual-entry', total: {},
    note: 'Confirmed in Quick log · ' + requestId, autoApplyEstimate: true, descriptionEstimateId: requestId,
  };
  const minutes = explicitMinutes(text);
  if (kind === 'exercise') return {
    action: 'exercise_log' as const, requestId: 'ex_' + requestId, description, performedAt: new Date(chicagoWallTime(day, time)).toISOString(),
    minutes: minutes ?? 0, items: quickLogItems(text), kcal: 0, basis: 'quick-log-unestimated',
  };
  // Unscored outcomes are account records searchable as notes. Never turn a
  // reported nap into a wearable reading, or silently award a win or a loss.
  const title = kind === 'nap' ? 'Nap' + (minutes ? ' · ' + minutes + ' min' : '') : Array.from(description).slice(0, 100).join('').trimEnd();
  return {
    action: 'outcome_record' as const, id: requestId, date: day, title, note: text.trim(), outcome: 'unscored', metrics: {},
    source: { type: 'owner-request', reference: 'cupcake-quick-log:' + requestId, description: 'Confirmed ' + kind + ' in Quick log.' },
  };
}

export type QuickLogRequest = ReturnType<typeof quickLogRequest>;
export type QuickLogReceipt = {
  id: string;
  title: string;
  detail: string;
  area: 'food' | 'exercise' | 'outcome';
};
type Send = <T>(body: Record<string, unknown>) => Promise<T>;

// The server validates the session and request identity. Verify the saved
// account row before announcing success or invalidating the relevant views.
export async function saveQuickLog(request: QuickLogRequest, send: Send): Promise<QuickLogReceipt> {
  if (request.action === 'food_manual_log') {
    const result = await send<{ matchesRequest: boolean; meal?: { id: string } }>(request);
    if (!result.meal?.id || result.matchesRequest !== true) throw Error('Unconfirmed food log entry');
    const { meal } = await send<{ meal?: {
      id: string; source: string; description: string; consumedAt: string; manualLoggedAt?: string;
      logState: string; countedInTotals: boolean; nutritionEstimateStatus?: string;
    } }>({ action: 'food_get', mealId: result.meal.id });
    if (!meal || meal.id !== result.meal.id || meal.source !== request.source || meal.description !== request.description
      || Date.parse(meal.consumedAt) !== Date.parse(request.consumedAt) || !meal.manualLoggedAt
      || meal.logState !== 'logged' || meal.countedInTotals !== true) throw Error('Meal not confirmed in food history');
    const detail = meal.nutritionEstimateStatus === 'pending' ? 'Estimating nutrition now.'
      : meal.nutritionEstimateStatus === 'applied' ? 'Nutrition estimate applied.' : 'No nutrition estimate yet.';
    return { area: 'food', id: meal.id, title: 'Saved to Food', detail };
  }
  if (request.action === 'exercise_log') {
    const { entry } = await send<{ entry?: {
      id: string; description: string; basis: string; performedAt: string; minutes: number; kcal: number;
    } }>(request);
    if (!entry?.id || entry.description !== request.description || entry.basis !== request.basis
      || entry.kcal !== request.kcal || entry.minutes !== request.minutes || Date.parse(entry.performedAt) !== Date.parse(request.performedAt)) {
      throw Error('Unconfirmed exercise entry');
    }
    return { area: 'exercise', id: entry.id, title: 'Exercise logged', detail: 'Saved without a calorie estimate.' };
  }
  const { entry, libraryIndexed } = await send<{ entry?: {
    id: string; title: string; date: string; note: string; outcome: string; source?: { reference: string };
  }; libraryIndexed?: boolean }>(request);
  if (entry?.id !== request.id || entry.date !== request.date || entry.outcome !== 'unscored' || entry.note !== request.note
    || entry.title !== request.title || entry.source?.reference !== request.source.reference) throw Error('Unconfirmed note');
  return { area: 'outcome', id: entry.id, title: libraryIndexed === true ? 'Saved to Library' : 'Saved to your account',
    detail: libraryIndexed === true ? 'Find it under unscored outcomes, too.' : 'Open unscored outcomes. Library indexing is unconfirmed.' };
}
