import { nutritionDay, validDay } from './nutritionModel';

const ID = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const uuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export type VoiceReviewSnapshot = { requestId: string; ids: string[] };
export type ReviewReceipt = { requestId: string; newlyMarked: number; pendingCount: number; confirmedAt: string };
export type CallReviewActivity = {
  state: 'pending_confirmation' | 'completed' | 'already_applied' | 'unavailable' | 'failed' | 'cancelled';
  source: 'live' | 'post_call';
  requestId: string | null;
  requestedCount?: number;
  currentPendingCount?: number;
  receipt?: ReviewReceipt;
};
export type CallSteps =
  | { state: 'added' | 'duplicate'; day: string; added: number; total: number }
  | { state: 'review' | 'failed' };

function readCallSteps(v: unknown): CallSteps | undefined {
  if (!record(v)) return;
  if (v.state === 'review' || v.state === 'failed') return {state: v.state};
  if ((v.state === 'added' || v.state === 'duplicate') && count(v.total) && v.total <= 100000
    && count(v.added) && v.added <= v.total && (v.state === 'added' ? v.added > 0 : v.added === 0)
    && typeof v.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(v.day)
    && Number.isFinite(Date.parse(v.day)) && new Date(v.day).toISOString().startsWith(v.day))
    return {state:v.state, day:v.day, added:v.added, total:v.total};
}

export function callStepMessage(s?: CallSteps) {
  if (!s) return '';
  if (!('total' in s)) return s.state === 'review' ? 'Steps need review. Check your count in Fitness.' :
    'Step update unconfirmed. Check Fitness before retrying.';
  const message = s.state === 'added' ? '+' + s.added.toLocaleString('en-US') + ' steps.' : 'Already counted. No steps added again.';
  return message + ' Recorded total ' + s.total.toLocaleString('en-US') + ' · ' + s.day;
}

type SavedSet = {id:string; activity:string; reps:number};
// Keep the same display order as the verified phone workout receipt.
export const repActivities: readonly string[] = ['pushups','situps','jumping jacks','pullups','squats','lunges','burpees'];
export type ActivityReview = {
  day: string;
  // A phone transcript can support the workout but leave its step count unresolved.
  steps?: { count: number | null; requestId: string };
  exercise?: { activity: string; reps: number; requestId: string; performedAt: string };
  handledExercise?: true;
};

// Only the server may propose a review. Never synthesize a new id from text or
// turn a previously settled call back into a workout draft.
function readActivityReview(post: Record<string, unknown>): ActivityReview | undefined {
  const raw = post.activityReview;
  if (!record(raw) || typeof raw.day !== 'string' || !validDay(raw.day)) return;
  const review: ActivityReview = {day: raw.day};
  const { steps, exercise } = raw;
  if (post.steps == null && record(steps) && count(steps.count) && steps.count > 0 && steps.count <= 100000
      && typeof steps.requestId === 'string' && /^voice_steps_[a-f0-9]{32}$/.test(steps.requestId))
    review.steps = {count: steps.count, requestId: steps.requestId};
  if (raw.handledExercise === true || exercise != null) review.handledExercise = true;
  if (post.exercise == null && record(exercise) && typeof exercise.activity === 'string' && repActivities.includes(exercise.activity)
      && count(exercise.reps) && exercise.reps > 0 && exercise.reps <= 1000
      && typeof exercise.requestId === 'string' && /^ex_[a-f0-9]{32}$/.test(exercise.requestId)
      && typeof exercise.performedAt === 'string'
      && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(exercise.performedAt)
      && validDay(exercise.performedAt.slice(0, 10)) && nutritionDay(exercise.performedAt) === review.day)
    review.exercise = {activity: exercise.activity, reps: exercise.reps, requestId: exercise.requestId, performedAt: exercise.performedAt};
  if (review.steps || review.handledExercise) return review;
}

type CallExercise =
  | (SavedSet & {state:'saved'; additional?:SavedSet[]; reviewNeeded?:true})
  | {state:'failed'|'review'};

function readSet(value:unknown): SavedSet | undefined {
  if (!record(value)) return;
  if (typeof value.id==='string' && /^exe_[0-9a-f]{24}$/.test(value.id) &&
      typeof value.activity==='string' && repActivities.includes(value.activity)
      && count(value.reps) && value.reps>0 && value.reps<=1000)
    return {id:value.id, activity:value.activity, reps:value.reps};
}

function readCallExercise(value:unknown): CallExercise | undefined {
  if (!record(value)) return;
  if (value.state==='failed' || value.state==='review') return {state:value.state};
  const first=readSet(value);
  if (value.state!=='saved' || !first) return;
  const additional:SavedSet[]=[];
  if (value.additional!==undefined) {
    if (!Array.isArray(value.additional) || value.additional.length >= repActivities.length) return {state:'review'};
    for (const row of value.additional) {
      const next=readSet(row);
      if (!next || !record(row) || 'state' in row ||
          [first,...additional].some(x=>x.id===next.id || x.activity===next.activity)) return {state:'review'};
      additional.push(next);
    }
  }
  return {state:'saved',...first,...(additional.length ? {additional} : {}),
    ...(value.reviewNeeded===true ? {reviewNeeded:true} : {})};
}

export function callExerciseMessage(value?:CallExercise) {
  if (!value) return '';
  if (value.state==='saved') {
    const labels=[value,...(value.additional ?? [])].map(({reps,activity}) =>
      String(reps)+' '+(reps===1 ? activity.slice(0,-1) : activity));
    const list=labels.length < 3 ? labels.join(' and ') : labels.slice(0,-1).join(', ')+', and '+labels[labels.length-1];
    return 'Saved '+list+' in Fitness.'+
      (value.reviewNeeded ? ' Another set may already be there. Check before adding it.' : '');
  }
  return value.state==='review' ? 'Check Fitness before adding this set. It may already be there.'
    : 'Workout save unconfirmed. Check Fitness before retrying.';
}

export function callActivityMessage(post?:VoicePostCall) {
  return [callStepMessage(post?.steps),callExerciseMessage(post?.exercise)].filter(Boolean).join(' ');
}

type MemberTracker = 'meal' | 'win' | 'loss';
type MemberUpdates = {
  settledActivities: string[];
  saved: MemberTracker[];
  duplicates: MemberTracker[];
  review: string[];
};

function readMemberUpdates(value: unknown): MemberUpdates | undefined {
  if (!record(value) || !Array.isArray(value.saved) || !Array.isArray(value.duplicates)
    || !Array.isArray(value.review) || !['saved','duplicate','review'].includes(String(value.state))) return;
  // Step and rep receipts already have validated shapes and labels above.
  // A suggestion, draft, transcript line or generated summary is not proof.
  const kinds = (rows: unknown[]): MemberTracker[] => rows.flatMap(row => {
    if (!record(row) || typeof row.id !== 'string') return [];
    if (row.kind === 'meal' && /^meal_[a-f0-9]{32}$/.test(row.id)) return ['meal' as const];
    if ((row.kind === 'win' || row.kind === 'loss') && uuid(row.id)) return [row.kind as MemberTracker];
    return [];
  });
  const saved = kinds(value.saved), duplicates = kinds(value.duplicates);
  const settledActivities = [...value.saved,...value.duplicates].flatMap(row => {
    const set = record(row) && row.kind === 'exercise' ? readSet(row) : undefined;
    return set ? [set.activity] : [];
  });
  const review = value.review.flatMap(row => {
    if (!record(row) || typeof row.reason !== 'string') return [];
    if (typeof row.text === 'string' && row.text.trim()) return [row.text.trim().slice(0,300)];
    if (row.reason === 'unverified_session_or_turns' || row.reason === 'unverified_turn')
      return ['The app could not verify the session or speech timing. Check your logs before saving.'];
    if (['exercise','steps','meal','win','loss'].includes(String(row.kind)))
      return [String(row.kind) + ' · check your log before adding it again.'];
    return ['Check this conversation before adding anything.'];
  });
  return settledActivities.length || saved.length || duplicates.length || review.length
    ? {settledActivities,saved,duplicates,review:[...new Set(review)]} : undefined;
}

export function memberReviewPolicy(member?: MemberUpdates) {
  const handled = [...(member?.saved ?? []), ...(member?.duplicates ?? [])];
  return { settledActivities: member?.settledActivities, suppressMeals: handled.includes('meal'), suppressWin: handled.includes('win'), suppressLoss: handled.includes('loss') };
}

export function memberUpdateMessage(member?: MemberUpdates): string {
  if (!member) return '';
  const names = (items: MemberTracker[]) => items.map(k => k === 'meal' ? 'meal' : k === 'win' ? 'win' : 'setback').join(', ');
  return [member.saved.length ? 'Saved ' + names(member.saved) + '.' : '',
    member.duplicates.length ? 'Already logged ' + names(member.duplicates) + '.' : ''].filter(Boolean).join(' ');
}

export type VoicePostCall = {
  memberUpdates?: MemberUpdates;
  activityReview?: ActivityReview;
  steps?: CallSteps;
  exercise?: CallExercise;
  version: 1;
  state?: 'awaiting_evidence' | 'unavailable';
  note?: { summary: string };
  review?: CallReviewActivity;
  followUpNotes: string[];
  suggestedUpdatePreviews: string[];
};

export function readVoiceReviewSnapshot(value: unknown): VoiceReviewSnapshot | undefined {
  if (!record(value) || !uuid(value.requestId) || !Array.isArray(value.ids) || value.ids.length < 1 || value.ids.length > 100
    || !value.ids.every(id => typeof id === 'string' && ID.test(id)) || new Set(value.ids).size !== value.ids.length) return;
  return { requestId: value.requestId, ids: [...value.ids] };
}

export function validReviewReceipt(value: unknown): value is ReviewReceipt {
  return record(value) && uuid(value.requestId) && count(value.newlyMarked)
    && value.newlyMarked >= 1 && value.newlyMarked <= 100 && count(value.pendingCount)
    && typeof value.confirmedAt === 'string' && Number.isFinite(Date.parse(value.confirmedAt));
}

function readReviewActivity(value: unknown): CallReviewActivity | undefined {
  if (!record(value) || (value.source !== 'live' && value.source !== 'post_call')
    || (value.requestId !== null && !uuid(value.requestId))) return;
  const state = value.state;
  if (state !== 'completed' && state !== 'already_applied' && state !== 'pending_confirmation'
    && state !== 'unavailable' && state !== 'failed' && state !== 'cancelled') return;
  const receipt = validReviewReceipt(value.receipt) && value.receipt.requestId === value.requestId ? value.receipt : undefined;
  if (state === 'completed' && !receipt) return;
  return {
    state, source: value.source, requestId: value.requestId,
    ...(count(value.requestedCount) && value.requestedCount <= 100 ? { requestedCount: value.requestedCount } : {}),
    ...(count(value.currentPendingCount) ? { currentPendingCount: value.currentPendingCount } : {}),
    ...(receipt ? { receipt } : {}),
  };
}

export function readVoicePostCall(value: unknown): VoicePostCall | undefined {
  if (!record(value) || value.version !== 1) return;
  if (value.state === 'unavailable' || value.state === 'awaiting_evidence') {
    return { version: 1, state: value.state, followUpNotes: [], suggestedUpdatePreviews: [] };
  }
  const summary = record(value.note) && typeof value.note.summary === 'string'
    ? value.note.summary.trim().slice(0, 700)
    : '';
  const review = readReviewActivity(value.review);
  const activityReview = readActivityReview(value);
  const memberUpdates = readMemberUpdates(value.memberUpdates);
  const handled = memberReviewPolicy(memberUpdates);
  const updates = record(value.suggestedUpdates) ? value.suggestedUpdates : {};
  const suggestions: string[] = [];
  if (typeof updates.weightLb === 'number' && Number.isFinite(updates.weightLb) && updates.weightLb > 0) {
    suggestions.push(`Weight: ${updates.weightLb} lb`);
  }
  for (const [rows, field, label] of [[updates.meals, 'description', 'Meal'], [updates.exercises, 'description', 'Exercise'],
    [updates.outcomes, 'title', 'Check-in']] as const) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows.slice(0, 6)) {
      const text = record(row) && typeof row[field] === 'string' ? row[field].trim().slice(0, 180) : '';
      if (label === 'Meal' && handled.suppressMeals) continue;
      if (label === 'Check-in' && record(row) &&
        ((row.outcome === 'win' && handled.suppressWin) || (row.outcome === 'loss' && handled.suppressLoss))) continue;
      if (label === 'Exercise' && activityReview?.handledExercise &&
        /\b(?:push[ -]?ups?|pull[ -]?ups?|sit[ -]?ups?|squats?|lunges?|burpees?|jumping jacks?)\b/i.test(text)) continue;
      if (text) suggestions.push(`${label}: ${text}`);
    }
  }
  const suggestedUpdatePreviews = [...new Set(suggestions)].slice(0, 6);
  const followUpNotes: string[] = [];
  const seen = new Set([summary]);
  if (Array.isArray(value.followUpNotes)) {
    for (const line of value.followUpNotes.slice(0, 6)) {
      if (typeof line !== 'string' || !line.trim() || line.length > 700 || seen.has(line.trim())) continue;
      followUpNotes.push(line);
      seen.add(line.trim());
    }
  }
  const steps = readCallSteps(value.steps);
  const exercise = readCallExercise(value.exercise);
  if (!memberUpdates && !activityReview && !exercise && !steps && !summary && !review && !suggestedUpdatePreviews.length && !followUpNotes.length) return;
  return { version: 1, ...(memberUpdates ? {memberUpdates} : {}), ...(activityReview ? {activityReview} : {}), ...(exercise ? {exercise} : {}), ...(steps ? {steps} : {}), ...(summary ? { note: { summary } } : {}), ...(review ? { review } : {}), followUpNotes, suggestedUpdatePreviews };
}
