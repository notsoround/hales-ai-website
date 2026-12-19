import { chicagoTime, chicagoWallTime, EXERCISE_MAX_AGE_MS, type ExerciseItem } from './exerciseApi';
import { addDays, dayLabel, nutritionDay, validDay } from './nutritionModel';
import type { QuickLogContext } from './quickLog';
import type { RepeatChoice } from './repeatOrder';

export type QuickLogKind = 'meal' | 'exercise' | 'steps' | 'nap' | 'note';
export type QuickLogWhen = { day: string; time: string };
export type QuickLogDraft = QuickLogWhen & { copied?: RepeatChoice; snack?: boolean; stepCount?: string; expectedSteps?: number | null; expectedRevision?: number; approximate?: boolean; kind: QuickLogKind; text: string; requestId: string };
const compact = (value: string) => value.trim().replace(/\s+/g, ' ');
const normalized = (value: string) => compact(value).toLowerCase().replace(/[‘’]/g, "'").replace(/[‐‑–—]/g, '-');
const trailingRequest = /\b(?:can|could|would|will) you (?:please )?(?:log|save|record) (?:that|it|this)(?: (?:under|as|in) (?:my |an? )?(exercise|workout|food|meal|snack|nap|steps))?(?: for me)?[.?!]*$/;

// Suggestions are local. A question, plan, correction, transaction, or mixed
// account of several activities should never turn into a new meal by itself.
export function quickLogKind(text: string): QuickLogKind {
  // A request to log a preceding statement is not a question about whether
  // the activity happened. Keep the full original wording in the saved row.
  const words = normalized(text);
  if (stepIncrement(words) && /^(?:can|could|would) you (?:please )?add /.test(words)) return 'steps';
  const request = trailingRequest.exec(words);
  const value = request ? words.slice(0, request.index).trim() : words;
  if (!value || /\?|^(?:can|did (?:i|we|you)|do|what|when|why|how|will|is)\b/.test(value)
    || /\b(?:not|never|no|don't|didn't|haven't|hasn't|won't|should|would|could|might|if|tomorrow|plan(?:ning)?|going to|gonna|i'll|want to|need to|wish|thinking about|remind|remember|note|skipped)\b/.test(value)
    || /\b(?:remove|delete|reconcile|charged?|bought|paid|purchase|receipt)\b/.test(value)) return 'note';
  const nap = /\b(?:nap(?:s|ped)?|dozed off)\b/.test(value);
  const meal = /\b(?:ate|eaten|drank|consumed|snacked|whey|protein (?:shake|bar|powder)|(?:log|record) (?:my )?food)\b/.test(value)
    || /\b(?:breakfast|lunch|dinner|supper|meal|snack)\b/.test(value.replace(/\b(?:after|before|until|since) (?:my )?(?:breakfast|lunch|dinner|supper|meal|snack)\b/g, ''))
    || /\b(?:had|finished|log)\b.{0,55}\b(?:bananas?|apples?|fruit|almonds?|nuts|cand(?:y|ies)|chocolates?|peppermint bark|cookies?|yogurt|eggs?|toasts?|oatmeal|coffee|smoothie|milk|pizza|tacos?|chicken|soup|salad|sandwich|bread|rice|beef|fish)\b/.test(value);
  // A walked step total is one daily observation, never a second workout.
  if (/\b(?:steps|step (?:total|count))\b/.test(value)) {
    if (!meal && !nap && /\b(?:as (?:an? )?(?:workout|exercise)|log (?:an? )?(?:workout|exercise))\b/.test(value)) return 'exercise';
    if (!meal && !nap && stepIncrement(value) && !request?.[1]) return 'steps';
    if (meal || nap || /\b(?:push[ -]?ups?|squats?|reps?|sets?|goal|goals|target|more|additional|remaining|left|extra|another|per day)\b/.test(value)
      || (request?.[1] && request[1] !== 'steps')) return 'note';
    return 'steps';
  }
  if (/\b(?:instead|correct|change|update|edit)\b/.test(value)) return 'note';
  const exercise = /\b(?:push[ -]?ups?|pull[ -]?ups?|sit[ -]?ups?|squats?|lunges?|burpees?|planks?|jumping jacks?|deadlifts?|bench press|kettlebells?|work[ -]?out|worked out|lifted weights|exercised|(?:log|record) (?:my |an? )?exercise|jogged|walked|cycled|biked|swam|went (?:for a |on a )?(?:walk|run|ride|swim|hike)|(?:ran|walk|run|swim|hike) (?:for )?\w+ (?:miles?|km|minutes?|blocks?))\b/.test(value);
  if (Number(nap) + Number(meal) + Number(exercise) !== 1) return 'note';
  const kind = nap ? 'nap' : meal ? 'meal' : 'exercise';
  if (request?.[1]) {
    const target = request[1] === 'nap' ? 'nap' : ['exercise','workout'].includes(request[1]) ? 'exercise' : 'meal';
    if (kind !== target) return 'note';
  }
  return kind;
}

const monthDate = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.? (?:the )?(\d{1,2})(?:st|nd|rd|th)?\b(?:,? ((?:19|20)\d{2})\b(?! steps))?/;
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const spokenClock = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\b/;

export function spokenQuickLogTime(text: string): string {
  const clock = spokenClock.exec(normalized(text));
  return clock ? String(Number(clock[1]) % 12 + (clock[3] === 'p' ? 12 : 0)).padStart(2, '0') + ':' + (clock[2] ?? '00') : '';
}

// Resolve a spoken date in the selected period when possible. Never pick
// an arbitrary date in a multi-day range or quietly move a prior day to now.
function entryDay(value: string, context: QuickLogContext, today: string) {
  const { start, end } = context;
  const selected = context.day ?? (start && start === end ? start : '');
  const raw = /\b(\d{4}-\d\d-\d\d)\b/.exec(value);
  if (raw) return validDay(raw[1]) ? raw[1] : '';
  const month = monthDate.exec(value);
  const numeric = /\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/.exec(value);
  const date = month ?? numeric;
  if (date) {
    const md = String(month ? months.indexOf(month[1].slice(0,3)) + 1 : date[1]).padStart(2,'0') + '-' + date[2].padStart(2,'0');
    const year = date[3] ? (date[3].length===2 ? '20' + date[3] : date[3])
      : (start && end && md >= start.slice(5) ? start : end || selected || today).slice(0,4);
    return validDay(year + '-' + md) ? year + '-' + md : '';
  }
  if (/\b(?:yesterday|last night|last evening)\b/.test(value)) return addDays(today,-1);
  if (/\b(?:today|tonight|this morning|this afternoon|this evening)\b/.test(value)) return today;
  if (/\b(?:last week|last month|days? ago)\b/.test(value)) return '';
  const weekday = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(value);
  if (weekday) {
    if (!start || !end) return '';
    const index = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].indexOf(weekday[1]);
    const candidate = addDays(start, (index - new Date(start).getUTCDay() + 7) % 7);
    return candidate <= end && addDays(candidate,7) > end ? candidate : '';
  }
  return selected || (start ? '' : today);
}

// Match Clock's Chicago calendar. A period with multiple days and a past day
// without a time both require a choice rather than an invented meal timestamp.
export function quickLogWhen(text: string, context: QuickLogContext, now: number): QuickLogWhen {
  const value = normalized(text), today = nutritionDay(new Date(now));
  const ago = /\b(\d{1,3}) (minutes?|mins?|hours?|hrs?) ago\b/.exec(value);
  if (ago) {
    const at = now - Number(ago[1]) * (ago[2][0] === 'h' ? 3600000 : 60000);
    const day = nutritionDay(new Date(at));
    if (context.start && context.end && (day < context.start || day > context.end)) return { day: '', time: '' };
    return { day, time: chicagoTime(at) };
  }
  const day = entryDay(value, context, today);
  const earlier = /\b(?:earlier|morning|afternoon|evening|ago|at \d|noon|midnight)\b/.test(value);
  const time = spokenQuickLogTime(value) || (day === today && !earlier ? chicagoTime(now) : '');
  return { day, time };
}

// A named historical meal gets a visible, editable approximation. Missing
// or ambiguous times otherwise require a choice for time-based entries.
export function pastMealTime(text: string, day: string, now: number) {
  if (!validDay(day) || day >= nutritionDay(new Date(now))) return '';
  const value = normalized(text);
  if (/\b(?:before|after|since|around|until|at \d|noon|midnight|ago)\b|\d:\d/.test(value)) return '';
  const meal = value.match(/\b(?:breakfast|lunch|dinner|supper)\b/g);
  return meal?.length === 1 ? meal[0] === 'breakfast' ? '08:00' : meal[0] === 'lunch' ? '12:00' : '18:00' : '';
}

export type QuickLogQuestion = {
  field: 'detail' | 'day' | 'time' | 'steps';
  prompt: string;
  choices: { label: string; value: string }[];
};

// Ask only about missing evidence. A concrete description stays intact even
// if we do not recognize the name of the food or activity.
export function quickLogQuestion(draft: QuickLogDraft, context: QuickLogContext, now: number): QuickLogQuestion | null {
  const { text, kind, day, time } = draft;
  const today = nutritionDay(new Date(now));
  const detail = kind === 'meal' || kind === 'exercise';
  if (!text.trim() || text.trim().length > 2000 || (detail && compact(text).length > 300)) return null;
  if (detail) {
    const words = normalized(text).replace(trailingRequest, '').replace(monthDate, '').replace(spokenClock, '')
      .replace(/\bat \d{1,2}(?::\d{2})?\b/g, '')
      .replace(/\b(?:\d{4}-\d\d-\d\d|\d{1,2}\/\d{1,2}\/\d{2,4}|\d+ (?:minutes?|mins?|hours?|hrs?|days?) ago)\b/g, '')
      .replace(/\b(?:today|yesterday|tonight|this (?:morning|afternoon|evening)|last (?:night|week|month)|sunday|monday|tuesday|wednesday|thursday|friday|saturday|earlier|noon|midnight)\b/g, '')
      .replace(/\b(?:i|i've|just|had|did|have|finished|please|log|record|save|an?|my|some|on|at|for|the)\b|[.,!]/g, ' ');
    const bare = compact(words);
    const ask = (prompt: string, options: string[]): QuickLogQuestion => ({
      field: 'detail', prompt, choices: options.map(label => ({ label, value: label.toLowerCase() })),
    });
    if (kind === 'meal') {
      if (bare === 'drank') return ask('What did you drink?', ['Coffee', 'Water', 'Protein shake']);
      if (/^(?:(?:ate|eaten|snacked|consumed) )?(?:food|breakfast|lunch|dinner|supper|snack|meal|something|it|that)$|^(?:ate|eaten|snacked|consumed)$/.test(bare))
        return ask('What did you eat?', ['Eggs', 'Fruit', 'Chicken']);
    }
    if (kind === 'exercise' && /^(?:work[ -]?out|worked out|exercise|exercised)$/.test(bare))
      return ask('What kind of workout?', ['Walking', 'Weights', 'Cycling']);
  }
  if (!validDay(day) || day < '1970-01-01' || day > today) {
    const { start, end } = context;
    const days = start && end && start !== end ? [start, end] : [addDays(today, -1), today];
    return { field: 'day', prompt: 'Which day was that?', choices: days.filter(d => validDay(d) && d <= today)
      .map(value => ({ value, label: dayLabel(value, { month:'short', day:'numeric' }) })) };
  }
  if (kind === 'steps' && !(draft.stepCount ?? (stepIncrement(text) || stepTotal(text)))) {
    return { field: 'steps', prompt: 'How many steps in total?', choices: [] };
  }
  if (detail && !time) {
    return { field: 'time', prompt: kind === 'meal' ? 'What time was that?' : 'When did you work out?',
      choices: [{ label:'8 AM', value:'08:00' }, { label:'Noon', value:'12:00' }, { label:'6 PM', value:'18:00' }]
        .filter(({value}) => chicagoWallTime(day, value) <= now) };
  }
  return null;
}

// Keep the original request at the end so a dictated "can you log that?"
// still routes correctly after the owner fills in the missing detail.
export function quickLogReply(text: string, answer: string) {
  const words = compact(text);
  const at = trailingRequest.exec(words.toLowerCase())?.index ?? words.length;
  const lead = words.slice(0, at).trimEnd();
  const tail = at === words.length ? '' : ', ' + words.slice(at);
  return lead.replace(/,$/, '') + ' ' + answer.trim() + tail;
}

const amounts: Record<string, number> = {
  one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10,
  eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16, seventeen:17,
  eighteen:18, nineteen:19, twenty:20, thirty:30, forty:40, fifty:50, sixty:60, seventy:70, eighty:80, ninety:90,
};
const count = (value: string) => Number(value) || amounts[value];

// Only a single explicit total may fill the editable daily count. Do not
// interpret goals, deltas or a number next to a date as measured steps.
function spokenTotal(group: string[]): number | undefined {
  const words = [...group];
  const atHead = (value: string) => words[0] === value;
  const chunk = () => {
    const head = words.shift();
    if (!head) return NaN;
    const n = count(head);
    if (words[0] === 'hundred' && n > 0 && n < 10) {
      words.shift();
      if (!words.length || atHead('thousand')) return n * 100;
      if (atHead('and')) words.shift();
      return n * 100 + pair(count(words.shift() ?? ''));
    }
    return pair(n);
  };
  const pair = (n: number) => {
    if (n >= 20 && n <= 90 && n % 10 === 0 && count(words[0]) >= 1 && count(words[0]) <= 9) {
      return n + count(words.shift()!);
    }
    return n >= 1 && n <= 99 ? n : NaN;
  };
  let n = chunk();
  if (words[0] === 'thousand') {
    words.shift();
    n *= 1000;
    if (words.length) {
      if (atHead('and')) words.shift();
      n += chunk();
    }
  }
  return !words.length && Number.isSafeInteger(n) ? n : undefined;
}

// An increment is never a replacement. Keep the grammar narrow so a
// goal, a workout estimate or two competing counts cannot prefill a total.
const incremental = /\b(?:add(?:ed|ing)?|plus|increase(?:d)?|extra|another|additional|more|increment)\b|\+/;
export function stepIncrement(text: string) {
  const value = normalized(text).replace(trailingRequest, '').replace(/^(?:can|could|would) you (?:please )?add /,'add ').replace(/[.!?]+$/, '').trim();
  if (!incremental.test(value)) return '';
  const match = value.match(/^(?:(?:today|yesterday),? )?(?:(?:please )?(?:add|plus|log|record|i (?:just )?(?:did|walked|got|took|added|logged)|i've (?:just )?(?:walked|taken|done)) )?(?:\+ ?|another |an additional )?((?:\d{1,3}(?:,\d{3})+|\d+|[a-z -]+?))(?: (?:more|extra|additional))? steps(?: (?:today|yesterday|to (?:my |the )?(?:counter|total|step count|steps)))?$/);
  if (!match) return '';
  const n = stepTotal(match[1] + ' steps');
  return n && Number(n)>0 ? n : '';
}
export function stepTotal(text: string): string {
  if (incremental.test(normalized(text)) || /\b(?:workout|exercise)\b/i.test(text)) return '';
  const value = normalized(text).replace(monthDate, ' ');
  const marker = /\b(?:steps|step (?:count|total))\b/g;
  if ((value.match(marker)?.length ?? 0) !== 1
    || /\b(?:about|around|roughly|almost|something|some|ish|over|under|between|or|maybe|goal|goals|target|more|less|another|extra|remaining|additional|thousands|million)\b/.test(value)
    || /(?:\d|hundred|thousand)\s*(?:-|to|through|plus|\+|and|\/)\s*\d[\d,]*\s*steps?\b/.test(value)
    || /\d[\d,]* steps?\s*(?:to|through|plus|\+|and|\/)\s*\d/.test(value)) return '';
  const [before, after] = value.split(marker);
  if (/\d,? \d[\d,]*\s*$/.test(before)) return '';
  // A second dictation often arrives as “Log my steps. Six thousand …”.
  // A date, time or competing numeric answer is not the day's total.
  const following = after.replace(/^\s*(?:[.!,:]\s+)?(?:(?:for the day|today|yesterday|were|are|was|is|of|to|at|reached|totaled|total|:)\s*)*/, '');
  const digits = /(?:^|\s)(\d{1,3},\d{3}|\d{1,6}|\d{1,3}(?:\.\d{1,3})?\s*k)\s*$/;
  const prior = digits.exec(before)?.[1];
  const next = /^(\d{1,3},\d{3}|\d{1,6})\b(?![.,:/-]\d|\s*(?:[ap]\.?m\b|hundred|thousand|\d))/.exec(following)?.[1];
  if (prior && next) return '';
  const figure = prior ?? next;
  if (figure) {
    const number = figure.endsWith('k') ? Math.round(Number(figure.slice(0,-1)) * 1000) : Number(figure.replace(',',''));
    return String(number);
  }
  const tokens = before.trim().split(/[ -]/);
  if (tokens[tokens.length - 1] === 'zero') return '0';
  const group: string[] = [];
  for (const word of tokens.reverse()) {
    if (typeof amounts[word] !== 'number' && !['hundred','thousand','and'].includes(word)) break;
    group.unshift(word);
  }
  if (group[0] === 'and') group.shift();
  if (!group.length) {
    for (const word of following.split(/[ .,-]/)) {
      if (typeof amounts[word] !== 'number' && !['hundred','thousand','and'].includes(word)) break;
      group.push(word);
    }
  }
  return String(spokenTotal(group) ?? '');
}

export type StepReading = {
  day: string; steps: number | null; deviceSteps: number | null; revision: number;
  source: 'owner-reported' | 'device' | null; requestId: string | null;
};
const validTotal = (n: number | null) => n === null || Number.isInteger(n) && n >= 0 && n <= 100000;
export function validStepReading(entry: StepReading, day: string) {
  return entry?.day === day && Number.isSafeInteger(entry.revision) && entry.revision >= 0
    && validTotal(entry.steps) && validTotal(entry.deviceSteps) &&
    (entry.source === 'owner-reported' ? entry.steps !== null && !!entry.requestId
      : entry.source === 'device' ? entry.steps !== null && entry.steps === entry.deviceSteps
      : entry.source === null && entry.steps === null);
}

export function explicitMinutes(text: string): number | undefined {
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
  const value = normalized(text).replace(spokenClock, ' ');
  if (/\b(?:sets?|rounds?|each|times|hundred|thousand|x)\b|\d[.,:/-]\d/.test(value)) return [];
  const matches = value.matchAll(/\b(\w+) (?:more )?(push[ -]?ups?|pull[ -]?ups?|sit[ -]?ups?|squats?|lunges?|burpees?|jumping jacks?)\b/g);
  return Array.from(matches).flatMap(match => {
    if (/\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -]$/.test(value.slice(0, match.index))) return [];
    const [, amount, activity] = match;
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
  if (kind === 'steps') {
    const steps = draft.stepCount ?? (stepIncrement(text) || stepTotal(text));
    if (!/^\d{1,6}$/.test(steps) || !validTotal(Number(steps))) return 'Enter the day’s total, from 0 to 100,000.';
    if (stepIncrement(text)) {
      if (draft.expectedSteps === undefined) return 'Checking the starting count…';
      if (!validTotal(draft.expectedSteps) || !Number(steps) || (draft.expectedSteps ?? 0) + Number(steps) > 100000)
        return 'Enter extra steps above zero, up to a daily total of 100,000.';
    }
    if (draft.expectedRevision === undefined || !Number.isSafeInteger(draft.expectedRevision) || draft.expectedRevision < 0) return 'Checking saved steps…';
  }
  if (!detail) return '';
  const at = chicagoWallTime(day, time);
  if (!Number.isFinite(at) || chicagoTime(at) !== time || nutritionDay(new Date(at)) !== day) return 'Pick the time in Chicago.';
  if (at > now) return 'Choose a time that has already passed.';
  if (kind === 'exercise' && now - at > EXERCISE_MAX_AGE_MS) return 'Choose a workout within 31 days or save a note.';
  if (kind === 'meal' && now - at > 400 * 86400000) return 'Choose a meal within 400 days or save a note.';
  return '';
}

export function quickLogRequest(draft: QuickLogDraft, now: number, estimate = true) {
  const problem = quickLogProblem(draft, now);
  if (problem) throw Error(problem);
  const { kind, requestId, day, time, text } = draft;
  const description = compact(text);
  if (kind === 'steps' && stepIncrement(text)) return {
    action: 'clock_steps_add' as const, requestId, day, reason: text.trim(),
    delta: Number(draft.stepCount ?? stepIncrement(text)), expectedRevision: draft.expectedRevision!, expectedSteps: draft.expectedSteps ?? null,
  };
  if (kind === 'steps') return {
    action: 'clock_steps_save' as const, requestId, day, reason: text.trim(),
    steps: Number(draft.stepCount ?? (stepIncrement(text) || stepTotal(text))), expectedRevision: draft.expectedRevision!,
  };
  const copied = draft.copied?.description===description ? draft.copied : undefined;
  if (kind === 'meal') return {
    ...(draft.snack ? {mealKind: 'snack' as const} : {}),
    action: 'food_manual_log' as const, confirmConsumed: true, dedupeKey: requestId, description,
    consumedAt: new Date(chicagoWallTime(day, time)).toISOString(), source: 'manual-entry', total: copied?.total ?? {},
    note: (draft.approximate ? 'Approximate meal time · ' : '') + 'Confirmed in Quick log · ' + requestId
      + (copied ? ' · '+copied.source+' from '+copied.day+(copied.total?' · reused nutrition':'') : ''),
    ...(copied?.total || !estimate ? {} : {autoApplyEstimate: true, descriptionEstimateId: requestId}),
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
  if (request.action === 'clock_steps_add') {
    const result = await send<StepReading & { added: number; duplicate: boolean; recordedTotal: number }>(request);
    if (!validStepReading(result, request.day) || !Number.isInteger(result.recordedTotal) || !validTotal(result.recordedTotal)
      || (result.duplicate === true ? result.added !== 0
      : result.duplicate !== false || result.source !== 'owner-reported' || result.steps !== result.recordedTotal || result.added !== request.delta || result.requestId !== request.requestId
        || result.recordedTotal !== (request.expectedSteps ?? 0) + request.delta || result.revision !== request.expectedRevision + 1))
      throw Error('Step addition was not confirmed');
    return {area:'exercise',id:request.requestId, title:result.duplicate ? 'Already counted' : 'Steps added',
      detail:(result.duplicate ? 'No steps added again.' : '+' + result.added.toLocaleString('en-US') + ' steps.') +
        ' Recorded total ' + result.recordedTotal.toLocaleString('en-US') + ' · ' + dayLabel(request.day)};
  }
  if (request.action === 'clock_steps_save') {
    // A dropped response can hide a successful write. Recover only the
    // exact confirmed revision via an authenticated read, never a blind POST.
    const result = await send<StepReading>(request)
      .catch(() => send<StepReading>({ action: 'clock_steps_get', day: request.day }));
    if (!validStepReading(result, request.day) || result.source !== 'owner-reported' || result.requestId !== request.requestId
      || result.steps !== request.steps || result.revision !== request.expectedRevision + 1) throw Error('Step total was not confirmed');
    return { area:'exercise', id:request.requestId, title:'Steps saved',
      detail: result.steps.toLocaleString('en-US') + ' steps · ' + dayLabel(result.day) + '. Change or reset in Clock.' };
  }
  if (request.action === 'food_manual_log') {
    const result = await send<{ matchesRequest: boolean; meal?: { id: string } }>(request);
    if (!result.meal?.id || result.matchesRequest !== true) throw Error('Unconfirmed food log entry');
    const { meal } = await send<{ meal?: {
      id: string; mealKind?: 'snack'; source: string; description: string; consumedAt: string; manualLoggedAt?: string;
      logState: string; countedInTotals: boolean; nutritionEstimateStatus?: string; total?: Record<string,number|null>;
    } }>({ action: 'food_get', mealId: result.meal.id });
    if (!meal || meal.id !== result.meal.id || meal.mealKind !== request.mealKind || meal.source !== request.source || meal.description !== request.description
      || Date.parse(meal.consumedAt) !== Date.parse(request.consumedAt) || !meal.manualLoggedAt
      || meal.logState !== 'logged' || meal.countedInTotals !== true) throw Error('Meal not confirmed in food history');
    if (Object.entries(request.total).some(([key,value])=>meal.total?.[key]!==value)) throw Error('Meal totals not confirmed');
    const detail = meal.nutritionEstimateStatus === 'pending' ? 'Estimating nutrition now.'
      : meal.nutritionEstimateStatus === 'applied' ? 'Nutrition estimate applied.'
      : meal.nutritionEstimateStatus === 'unavailable' ? 'Calories unavailable. Open this meal in Food to add details.'
      : meal.total?.calories!=null ? meal.total.calories+' kcal saved.' : 'No nutrition estimate yet.';
    return { area: 'food', id: meal.id, title: request.mealKind ? 'Snack saved to Food' : 'Saved to Food', detail };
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
