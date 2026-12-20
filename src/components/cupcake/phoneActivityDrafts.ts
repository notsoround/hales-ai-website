import type { ActivityReview } from './accountVoicePostCall';
import { phoneProviderTurns, stableHex } from './assistantActionsModel';
import { EXERCISE_MAX_AGE_MS } from './exerciseApi';
import type { Conversation, PhoneActivity } from './library';
import { nutritionDay, validDay } from './nutritionModel';
import { stepTotal } from './quickLogActions';

const movement = /\b(?:steps?|push[ -]?ups?|pull[ -]?ups?|sit[ -]?ups?|squats?|lunges?|burpees?|jumping jacks?)\b/g;
const activityName = (label: string) => label.replace(/^(push|pull|sit)[ -]up/, '$1up').replace(/s?$/, 's');
const positive = (n: unknown, max: number) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= max;

// The authenticated fetch attaches this receipt only to the current verified
// owner document. Checking, deleted and uncertain receipts never reopen a lane.
export function validPhoneActivity(call: Conversation, r: PhoneActivity) {
  const p = call.provenance;
  if (r.version !== 1 || (r.status !== 'review' && r.status !== 'saved')
      || call.sourceApp !== 'Cupcake phone transcript' || call.status !== 'ready'
      || call.isCurrentSourceVersion !== true || (call.sourceState && call.sourceState !== 'current')
      || call.supersededByDocumentId || call.supersedesVersion
      || p?.sourceSystem !== 'vapi-call-memory' || p.channel !== 'vapi-phone'
      || p.eventType !== 'phone.call_memory.finalized.v3' || p.attribution?.participantIdentity !== 'owner'
      || !p.sourceObjectId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(p.sourceObjectId)
      || (p.sessionId !== undefined && p.sessionId !== p.sourceObjectId)
      || (call.sourceVersion && call.sourceVersion !== p.sourceVersion)) return false;
  if ([r.handledSteps, r.handledExercise, r.exerciseDeleted].some(flag => flag !== undefined && flag !== true)
      || (r.stepsAdded !== undefined && (!r.handledSteps || !positive(r.stepsAdded, 100000)))
      || (r.exerciseDeleted && (!r.handledExercise || r.exercise))
      || (r.exercise !== undefined && (!r.handledExercise || !positive(r.exercise?.reps, 1000)
          || typeof r.exercise.activity !== 'string'
          || !/^(?:pushups|pullups|situps|squats|lunges|burpees|jumping jacks)$/.test(r.exercise.activity)))) return false;
  const sets = r.exercises;
  if (sets !== undefined && (!r.handledSteps || !r.handledExercise || r.exercise !== undefined
      || !Array.isArray(sets) || sets.length !== (r.exerciseDeleted ? 1 : 2)
      || !sets.every(item => positive(item?.reps, 1000) && ['pushups','situps'].includes(item.activity))
      || new Set(sets.map(item => item.activity)).size !== sets.length)) return false;
  return (r.status === 'saved') === !!(r.stepsAdded || r.exercise || sets);
}

// Use the structured speaker order from the V3 projection, never the free-form
// transcript, model recap, quoted prompt or commitments. Join ASR fragments
// only across consecutive owner turns. Unrecognized speaker boundaries fail closed.
function ownerSpeech(text: string): string[] {
  const groups: string[] = [];
  let adjacent = false;
  for (const turn of phoneProviderTurns(text) || []) {
    if (!turn.owner) { adjacent = false; continue; }
    if (adjacent) groups[groups.length - 1] += ' ' + turn.text;
    else groups.push(turn.text);
    adjacent = true;
  }
  return groups;
}

// Validate the ENTIRE count before using the existing spoken-number parser.
// The provider sometimes splits "one thousand four hundred" as "thousand 400".
function quantity(words: string): number {
  const value = words.replace(/^(?:another|extra|an additional) /, '')
    .replace(/ (?:extra|more|additional)$/, '').replace(/^a hundred$/, 'one hundred');
  if (/^(?:[1-9]\d{0,5}|[1-9]\d{0,2},\d{3})$/.test(value)) return Number(value.replace(',', ''));
  const mixed = /^(?:(a|one|[1-9]\d?) )?thousand (?:and )?([1-9]\d{0,2})$/.exec(value);
  if (mixed) return (Number(mixed[1]) || 1) * 1000 + Number(mixed[2]);
  if (value.length > 64 || !value.split(/[ -]/).every(word =>
    /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|and)$/.test(word))) return 0;
  return Number(stepTotal(value + ' steps'));
}

// Hold the recap on a correction, even when it follows a separate readback.
// General feedback ("why are you not tracking ...?") is not a retraction.
const retract = /\b(?:i (?:did not|didn't|didnt|haven't|never did|meant)|(?:do not|don't) (?:add|record|log|count|track|save)|i mean|correction|mistake|wrong|instead|make (?:that|it)|cancel|forget that|ignore that|scratch|delete|undo|remove|take (?:that|it) back|never mind)\b|^no\b/;
const reject = /\b(?:no|never|not|if|maybe|about|roughly|almost|actually|yesterday|tomorrow|last night|pretend|example|suppose|hypothetical|goal|plan|would|could|should|might)\b|["“”`]/;
const lead = /^(?:i(?:'ve| have)? (?:just |also |already )?(?:did|done|completed|finished|walked|took|taken|got) ){1,3}/;
const tail = /^(?:too|today|just now|this morning|as well)?$/;
// A speaker may restart mid-number before saying the unit. Keep only an
// explicit, longer completion of that exact prefix in the same owner group.
// A second labelled amount, another speaker or a conflict still blocks review.
function completedStepPrefix(text: string) {
  const restart = /\b(i(?:'ve| have)? (?:done|did|walked|taken|took) )(extra steps\. i(?:'ve| have)? (?:done|did|walked|taken|took) )?([1-9]\d{0,4}),? sorry[.,]? ([1-9]\d{0,5}|[1-9]\d{0,2},\d{3}) (extra |more |additional )?steps\b/g;
  return text.replace(restart, (original, verb, intro, prefix, digits, kind) => {
    const final = digits.replace(',', '');
    if (final.length <= prefix.length || !final.startsWith(prefix)) return original;
    return verb + final + (kind || intro ? ' extra steps' : ' steps');
  });
}

function reports(groups: string[]) {
  const counts = new Map<string, number>();
  for (const group of groups) {
    const text = completedStepPrefix(group.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' '));
    for (const part of text.match(/[^.!?]+[.!?]?/g) || []) {
      const sentence = part.trim();
      if (retract.test(sentence)) return;
      const units = [...sentence.matchAll(movement)];
      if (!units.length) {
        if (counts.size && /^(?:sorry\b|(?:it|that)(?: was|'s) (?:yesterday|last night)\b)/.test(sentence)) return;
        if (counts.size && /^(?:actually[, ]+|it was |that was |just )?(?:\d[\d,]*)(?:[.!]|$)/.test(sentence)) return;
        continue;
      }
      if (sentence.endsWith('?') && !/\d/.test(sentence) && /^(?:why|what|how|where|when)\b/.test(sentence)) continue;
      if (reject.test(sentence) || sentence.endsWith('?')) return;
      let start = 0;
      for (const unit of units) {
        const activity = activityName(unit[0]);
        const before = sentence.slice(start, unit.index).replace(/, +/g, ' ').trim()
          .replace(/^(?:yes |yeah |well |okay |ok |and |also |so ){1,4}/, '')
          .replace(/^i just told you /, '');
        if (!start && !lead.test(before)) return;
        const n = quantity(before.replace(lead, ''));
        if (!positive(n, activity === 'steps' ? 100000 : 1000)) return;
        if (counts.has(activity) && counts.get(activity) !== n) return;
        counts.set(activity, n);
        start = unit.index! + unit[0].length;
      }
      if (!tail.test(sentence.slice(start).replace(/[.!]$/, '').trim())) return;
    }
  }
  return counts;
}

/** Editable previews only. No fetch, storage, provider call or write. The signed-in
 * review card checks ledger revision and replay on the owner's individual tap. */
export async function phoneActivityDrafts(call: Conversation): Promise<ActivityReview[]> {
  const r = call.phoneActivity, p = call.provenance;
  if (!r || !p?.occurredAt || !validPhoneActivity(call, r) || !validDay(p.occurredAt.slice(0, 10))
      || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(p.occurredAt)) return [];
  const at = Date.parse(p.occurredAt);
  if (!Number.isFinite(at) || at > Date.now()) return [];
  const day = nutritionDay(p.occurredAt), performedAt = new Date(at).toISOString();
  const counts = reports(ownerSpeech(call.text || call.transcript || ''));
  if (!counts?.size) return [];
  const reviews: ActivityReview[] = [];
  // A corrected quantity, a repeated line and a reopened recap must all keep
  // the same id. The call ID and transcript are never sent as the request ID.
  const key = async (kind: string) => (await stableHex(JSON.stringify(['phone-activity:v1', p.sourceObjectId, kind]))).slice(0, 32);
  const saved = r.exercises ?? (r.exercise ? [r.exercise] : []);
  for (const [activity, reps] of counts) {
    if (activity === 'steps' || r.exerciseDeleted || (r.handledExercise && (!saved.length || saved.some(item => item.activity === activity)))
        || Date.now() - at > EXERCISE_MAX_AGE_MS) continue;
    reviews.push({day, exercise: {activity, reps, requestId: 'ex_' + await key(activity), performedAt}});
  }
  const steps = counts.get('steps');
  if (steps && !r.handledSteps) {
    if (!reviews.length) reviews.push({day});
    reviews[0].steps = {count: steps, requestId: 'voice_steps_' + await key('steps')};
  }
  return reviews;
}
