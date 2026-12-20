import { repActivities, type ActivityReview } from './accountVoicePostCall';
import { phoneProviderTurns, stableHex } from './assistantActionsModel';
import { EXERCISE_MAX_AGE_MS } from './exerciseApi';
import type { Conversation, PhoneActivity } from './library';
import { nutritionDay, validDay } from './nutritionModel';
import { stepTotal } from './quickLogActions';

// Wait past the 180-second automatic writer window before allowing manual saves.
export const PHONE_SETTLE_MS = 240_000;
const movement = /\b(?:steps?|push[ -]?ups?|pull[ -]?ups?|sit[ -]?ups?|squats?|lunges?|burpees?|jumping jacks?)\b/g;
const activityName = (label: string) => label.replace(/^(push|pull|sit)[ -]up/, '$1up').replace(/s?$/, 's');
const positive = (n: unknown, max: number) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= max;
const validSet = (item: PhoneActivity['exercise']) => !!item && positive(item.reps, 1000) && repActivities.includes(item.activity);

export function savedPhoneSets(receipt: PhoneActivity) {
  const sets = receipt.exercises ?? (receipt.exercise ? [receipt.exercise] : []);
  // Older receipts can arrive in spoken order. Leave the signed source intact.
  return [...sets].sort((a,b) => repActivities.indexOf(a.activity) - repActivities.indexOf(b.activity));
}

// The authenticated fetch attaches this receipt only to the current verified
// owner document. Checking, deleted and uncertain receipts never reopen a lane.
export function currentOwnerCall(call: Conversation) {
  const p = call.provenance;
  if (call.sourceApp !== 'Cupcake phone transcript' || call.status !== 'ready'
      || call.isCurrentSourceVersion !== true || (call.sourceState && call.sourceState !== 'current')
      || call.supersededByDocumentId || call.supersedesVersion
      || p?.sourceSystem !== 'vapi-call-memory' || p.channel !== 'vapi-phone'
      || p.eventType !== 'phone.call_memory.finalized.v3' || p.attribution?.participantIdentity !== 'owner'
      || !p.sourceObjectId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(p.sourceObjectId)
      || (p.sessionId !== undefined && p.sessionId !== p.sourceObjectId)
      || (call.sourceVersion && call.sourceVersion !== p.sourceVersion)) return false;
  return true;
}

export function validPhoneActivity(call: Conversation, r: PhoneActivity) {
  if (!currentOwnerCall(call) || r.version !== 1 || (r.status !== 'review' && r.status !== 'saved')) return false;
  if ([r.handledSteps, r.handledExercise, r.exerciseDeleted].some(flag => flag !== undefined && flag !== true)
      || (r.stepsAdded !== undefined && (!r.handledSteps || !positive(r.stepsAdded, 100000)))
      || (r.exerciseDeleted && (!r.handledExercise || r.exercise))
      || (r.exercise !== undefined && (!r.handledExercise || !validSet(r.exercise)))) return false;
  const sets = r.exercises;
  if (sets !== undefined) {
    // A group has at least two distinct sets. A deletion can leave one or
    // more survivors, or omit the array entirely if all sets were removed.
    if (!r.handledSteps || !r.handledExercise || r.exercise !== undefined || !Array.isArray(sets)
        || sets.length < (r.exerciseDeleted ? 1 : 2)
        || sets.length > repActivities.length - (r.exerciseDeleted ? 1 : 0)) return false;
    const names = new Set<string>();
    for (const item of sets) {
      if (!validSet(item) || names.has(item.activity)) return false;
      names.add(item.activity);
    }
  }
  return (r.status === 'saved') === !!(r.stepsAdded || r.exercise || sets);
}

// Use the structured speaker order from the V3 projection, never the free-form
// transcript, model recap, quoted prompt or commitments. Join ASR fragments
// only across consecutive owner turns. Unrecognized speaker boundaries fail closed.
type Speech = { owner: boolean; text: string };
function speechGroups(text: string): Speech[] {
  const groups: Speech[] = [];
  for (const turn of phoneProviderTurns(text) || []) {
    const last = groups[groups.length - 1];
    const line = turn.text.toLowerCase().replace(/’/g, "'").replace(/[‐‑]/g, '-').replace(/\s+/g, ' ');
    if (last?.owner === turn.owner) last.text += ' ' + line;
    else groups.push({owner:turn.owner, text:line});
  }
  return groups;
}

// Only a navigation hint for an unresolved call. Never use these mentions as
// evidence for quantities, or rely on the assistant's question or summary.
export function mentionsUnresolvedWorkout(call: Conversation) {
  const r = call.phoneActivity;
  if (!r || r.status !== 'review' || r.handledExercise || r.handledSteps || !validPhoneActivity(call,r)) return false;
  const activities = new Set<string>();
  let reported = false;
  for (const {owner,text} of speechGroups(call.text || call.transcript || '')) {
    if (!owner) continue;
    for (const line of text.split(/[.!?]+/)) {
      const units = line.match(movement);
      if (!units || /\b(?:goal|plan|tomorrow|pretend|example|never|didn't|did not|don't|do not)\b/.test(line)) continue;
      for (const unit of units) activities.add(activityName(unit));
      if (/\bi(?:'ve| have)? (?:just |also |already )?(?:did|done|completed|finished|took|taken|walked|got|meant)\b/.test(line)
          || /\b(?:log|record|add|save|forgot|missed)\b|^\s*\d/.test(line))
        reported = true;
    }
  }
  return reported && activities.size >= 2;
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
    const text = completedStepPrefix(group);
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

// Estimates require an uninterrupted caller report, exact question and assent.
// Consume each clause in full. The assistant may reorder the three quantities
// but cannot supply a missing count, turn a total into an increment or add a set.
function estimateCounts(line: string, owner: boolean) {
  const counts = new Map<string, number>();
  let start = 0;
  for (const unit of line.matchAll(movement)) {
    const activity = activityName(unit[0]);
    if (!['steps','pushups','situps'].includes(activity) || counts.has(activity)) return;
    let clause = line.slice(start,unit.index).trim();
    if (start) clause = clause.replace(/^[.,!]?\s*(?:and )?/, '');
    if (owner) {
      if (!start && !lead.test(clause)) return;
      clause = clause.replace(lead, '');
    }
    if (activity === 'steps' && !/ (?:extra|more|additional)$/.test(clause)) return;
    const count = quantity(owner ? clause.replace(/^(?:about|roughly|around|approximately) /, '') : clause);
    if (!positive(count,activity === 'steps' ? 100000 : 1000)) return;
    counts.set(activity,count);
    start = unit.index! + unit[0].length;
  }
  if (counts.size === 3 && /^[.!]?$/.test(line.slice(start))) return counts;
}

const recapQuestion = /^(?:i heard |so |you did )?(.+?)[.,]? (?:is that (?:right|correct)|did i get that right|correct|right)\?$/;
const assent = /^(?:(?:yes|yeah|yep|correct|that's (?:right|correct))(?:[.,! ]+|$)){1,3}$/;

function confirmedEstimates(groups: Speech[]) {
  const index = groups.findIndex(g => g.owner && /\b(?:about|roughly|around|approximately)\b/.test(g.text));
  if (index < 0 || groups.slice(0,index).some(g => retract.test(g.text) ||
      /\d|\b(?:total|goal|pretend|example|if|not|never|yesterday|tomorrow|tracked|already|device)\b/.test(g.text)
      || (g.owner && g.text.match(movement)))) return;
  const question = groups[index+1]?.text.match(recapQuestion);
  const answer = groups[index+2]?.text;
  if (!question || !answer || !assent.test(answer)) return;
  for (const turn of groups.slice(index+3)) {
    if (/^(?:hi|hello|thanks|thank you|bye|goodbye|talk soon)[.!?]*$/.test(turn.text)) continue;
    if (turn.owner || !/^(?:got it[,.! ]+(?:babe[.! ]+)?)?(?:i will|i'll) check (?:both|that|those|them|all three) after the call[.! ]+(?:(?:you )?can check fitness then[.! ]+)?(?:talk soon[.!]*)?$/.test(turn.text)) return;
  }
  const spoken = estimateCounts(groups[index].text,true);
  const heard = estimateCounts(question[1],false);
  if (spoken && heard && [...spoken].every(([name,n]) => heard.get(name) === n)) return spoken;
}

// A caller can pause on a movement and name the last unit before its count.
// Only fold an unnumbered restart into the SAME label. Require four distinct
// amounts on each side, with no other words, numbers or speaker changes.
function workoutCounts(line: string, owner: boolean) {
  line = line.replace(/\b(push|sit)[ ‐‑-]?ups\b/g, '$1ups');
  if (owner) {
    line = line.replace(/\bi've done (pushups|situps|jumping jacks)[.,] (?:i've done )?let's see[.,] i've done (\d{1,4}) \1\b/, "i've done $2 $1")
      .replace(/\band (?:then )?(pushups|situps|jumping jacks),? i've done (\d{1,4})[.!]?$/, "and i've done $2 $1");
  }
  const counts = new Map<string,number>();
  for (const part of line.replace(/[.!]$/, '').split(/[.,!] (?:and )?| and /)) {
    const item = /^([1-9]\d{0,5}|[1-9]\d{0,2},\d{3}) (steps|pushups|situps|jumping jacks)$/.exec(owner ? part.replace(lead, '') : part);
    if (!item || (owner && !lead.test(part)) || counts.has(item[2])) return;
    const n = quantity(item[1]);
    if (!positive(n, item[2] === 'steps' ? 100000 : 1000)) return;
    counts.set(item[2], n);
  }
  if (counts.size === 4) return counts;
}

function confirmedWorkout(groups: Speech[]) {
  if (groups.length > 7 || groups.some(g => g.text.length > 500)) return;
  const index = groups.findIndex(g => g.owner && g.text.match(movement));
  if (index < 0 || ![0,1,3].includes(index)) return;
  if (index === 3 && (groups[0].owner || !/^hey,? [a-z]+[.!] it's cupcake[.!] got a minute for me\?$/.test(groups[0].text)
      || !(assent.test(groups[1].text) || /^(?:yeah|yes|sure)[.,!]? i(?:'ve)? got a minute[.!]?$/.test(groups[1].text)))) return;
  if (index && !/^how many (?:extra )?steps,? push[ -]?ups,? sit[ -]?ups,? and jumping jacks did you do today\?$/.test(groups[index-1].text)) return;
  const question = groups[index+1]?.text.match(recapQuestion);
  const answer = groups[index+2];
  if (!question || !answer?.owner || !assent.test(answer.text)) return;
  const closing = groups[index+3];
  if (groups.length > index+4 || (closing && (closing.owner ||
      !/^i'll check that after the call[.!] you can check fitness then[.!]?$/.test(closing.text)))) return;
  const spoken = workoutCounts(groups[index].text, true);
  const heard = workoutCounts(question[1], false);
  if (spoken && heard && [...spoken].every(([key,n]) => heard.get(key) === n)) return spoken;
}

// A broken step number must not discard independently confirmed sets. This
// fallback never selects a step count, even if the assistant picked one. Only
// a matching, explicitly accepted readback can rescue direct owner reports.
function conflictingStepReview(groups: Speech[]) {
  if (groups.length > 40 || groups.some(g => g.text.length > 500)) return;
  const offers = groups.filter(g => !g.owner && /\bextra steps on top of\b/.test(g.text));
  if (offers.length !== 1) return;
  const question = offers[0].text.match(/^(?:as of [a-z0-9:., ]{1,40} i see [\d,]+ steps\. )?(?:should i|want me to) (?:log|add) ([\d,]+) extra steps on top of (?:that|what your devices tracked)[?,]? (?:plus|and) (.+)\?$/);
  const index = groups.indexOf(offers[0]);
  const answer = groups[index+1];
  if (!question || !answer?.owner || !/^(?:(?:yes|yeah|yep|correct)(?:,? please)?(?:[.,! ]+|$)){1,3}$/.test(answer.text)) return;
  for (const turn of groups.slice(index+2)) {
    if (turn.owner && !/^(?:(?:i said )?yes(?:,? please)?|(?:(?:ok|okay|alright|thanks|thank you|bye|goodbye)[,.! ]*){1,4})[.!]*$/.test(turn.text)) return;
    if (!turn.owner && (turn.text.match(movement) || retract.test(turn.text))) return;
  }
  const confirmed = reports(['i did ' + question[2]]);
  if (!confirmed?.size || confirmed.has('steps')) return;

  const sets = new Map<string,number>();
  let conflict = false;
  for (const turn of groups.slice(0,index)) {
    if (!turn.owner) {
      if (turn.text.match(movement) && /\d/.test(turn.text)) return;
      continue;
    }
    const line = turn.text;
    if (reject.test(line) || retract.test(line)
        || /\b(?:nope|nah|stop|total|tracked|already|device|or|don't|didn't|haven't|unsure|probably|last week|last month|before)\b/.test(line)) return;
    // A run of competing numeric fragments in a single owner turn. Never
    // concatenate digits across a tool message or a speaker boundary.
    const fragments = /\b(?:how many steps\?|i (?:walked|took|did)) ((?:[\d,]+[?!.] ){1,4}[\d,]+)(?=(?: and)?(?: steps?\b|$))/.exec(line);
    if (fragments && /\bsteps?\b/.test(line)) {
      const choices = new Set(fragments[1].split(/[?!.] /).map(quantity));
      if (conflict || choices.size < 2 || !choices.has(quantity(question[1])) ||
          [...choices].some(n => !positive(n,100000))) return;
      conflict = true;
    }
    let start = 0;
    for (const unit of line.matchAll(movement)) {
      const activity = activityName(unit[0]);
      const before = line.slice(start,unit.index).trim();
      start = unit.index! + unit[0].length;
      if (activity === 'steps') continue;
      const clause = /(?:^|[.,!?] )(?:and |also )?i (?:also |just )?(?:did|completed|finished) ([1-9]\d{0,3})$/.exec(before);
      if (!clause || sets.has(activity) || +clause[1] !== confirmed.get(activity) || line[start] === '?') return;
      sets.set(activity,+clause[1]);
    }
  }
  if (conflict && sets.size === confirmed.size) return sets;
}

// A later owner turn can fill an omitted exercise or correct the assistant's
// guess. Never infer a movement from an unlabelled number, including an ASR
// "setup". Only the owner can supply counts. A second labelled amount vetoes
// the draft even when the last assistant readback used one of the two.
function correctedOwnerSets(groups: Speech[]) {
  const claims: string[] = [];
  const aliases = new Set<number>();
  for (const turn of groups) {
    if (!turn.owner) continue;
    for (const part of turn.text.match(/[^.!?]+[.!?]?/g) || []) {
      const line = part.trim().replace(/[.!]$/, '');
      if (retract.test(line)) return;
      if (/^(?:(?:oh,? )?(?:yes|yeah|yep|okay|ok|i did)|hi|hello|hold on(?: a (?:second|moment))?|let me think)$/.test(line)) continue;
      if (!claims.length && /^(?:i(?:'ve)? (?:got|have) a (?:minute|moment)|what(?:'s| is) (?:up|going on)\?)$/.test(line)) continue;
      // A self-interruption with no unit is not evidence for any set.
      if (/^(?:i did (?:\d{1,4}(?: (?:and )?\d{1,4}){0,2} )?)?what did (?:i do|you ask me(?: again)?)\?$/.test(line)) continue;
      const clause = line.replace(/^(?:(?:well|actually|and then|and|also|then|so),? ){1,3}/, '')
        .replace(/^(?:on|for) (push[ -]?ups?|sit[ -]?ups?|jumping jacks?),? i (?:also )?did ([1-9]\d{0,3})$/, 'i did $2 $1')
        .replace(/^the rest is (?:right|correct),? but /, 'i did ')
        .replace(/^i (?:did(?: do)?|walked|took)(?:,? like,?)? ([\d,]+) steps?$/, 'i did $1 steps');
      const alias = /^i (?:also )?did ([1-9]\d{0,3}) setups?$/.exec(clause);
      if (alias) aliases.add(Number(alias[1]));
      else if (clause.match(movement) && !clause.endsWith('?')) claims.push(clause);
      else return;
    }
  }
  const counts = reports(claims);
  if (counts?.size !== 4 || !counts.has('steps') || [...aliases].some(n => n !== counts.get('situps'))) return;
  return counts;
}

// A fragmented readback is never a step amount or permission to add steps.
// Compare the complete last recap, not an earlier guess. Require direct
// assent with no follow-up correction. This path only yields editable reps.
function correctedSetReview(groups: Speech[], index: number) {
  if (groups.length > 40 || groups.some(g => g.text.length > 500)) return;
  const question = recapQuestion.exec(groups[index].text);
  const answer = groups[index+1];
  if (!question || !answer?.owner || !assent.test(answer.text)) return;
  for (const turn of groups.slice(index+2)) {
    if (turn.owner) {
      if (!/^(?:(?:thanks|thank you|bye|goodbye|okay|ok)[,.! ]*){1,3}$/.test(turn.text)) return;
    } else {
      const closing = turn.text.replace(/\b(?:anything else|what else is on your mind)(?:,? [a-z]+)?\?$/, '');
      if (closing.match(movement) || retract.test(closing)
          || /[\d?]|\b(?:not|wait|uncertain|unsure|unclear|except|but|or|no)\b/.test(closing)) return;
    }
  }
  const spoken = correctedOwnerSets(groups.slice(0,index));
  if (!spoken) return;
  const confirmed = new Map<string,number>();
  let steps = false;
  for (const part of question[1].split(/[.,] (?:and )?| and /)) {
    if (/^\d{1,5}(?: \d{1,5}){1,4} steps?$/.test(part)) {
      if (steps) return;
      steps = true;
      continue;
    }
    const item = /^([1-9]\d{0,3}) (push[ -]?ups?|sit[ -]?ups?|jumping jacks?)$/.exec(part);
    if (!item) return;
    const name = activityName(item[2]);
    if (confirmed.has(name) || spoken.get(name) !== Number(item[1])) return;
    confirmed.set(name, Number(item[1]));
  }
  if (steps && confirmed.size === 3) return confirmed;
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
  const groups = speechGroups(call.text || call.transcript || '');
  // Even a clean first owner turn must not prefill a fragmented final recap.
  let split = -1;
  groups.forEach((g,i) => {
    if (!g.owner && /\b\d+ \d+ steps?\b/.test(g.text)) split = i;
  });
  const direct = split >= 0 ? undefined : reports(groups.filter(g => g.owner).map(g => g.text))
    ?? confirmedEstimates(groups) ?? confirmedWorkout(groups);
  const counts = split >= 0 ? correctedSetReview(groups,split) : direct ?? conflictingStepReview(groups);
  if (!counts?.size) return [];
  const reviews: ActivityReview[] = [];
  // A corrected quantity, a repeated line and a reopened recap must all keep
  // the same id. The call ID and transcript are never sent as the request ID.
  const key = async (kind: string) => (await stableHex(JSON.stringify(['phone-activity:v1', p.sourceObjectId, kind]))).slice(0, 32);
  const saved = savedPhoneSets(r);
  for (const [activity, reps] of counts) {
    if (activity === 'steps' || r.exerciseDeleted || (r.handledExercise && (!saved.length || saved.some(item => item.activity === activity)))
        || Date.now() - at > EXERCISE_MAX_AGE_MS) continue;
    reviews.push({day, exercise: {activity, reps, requestId: 'ex_' + await key(activity), performedAt}});
  }
  const steps = direct ? counts.get('steps') : null;
  if (steps !== undefined && !r.handledSteps) {
    if (!reviews.length) reviews.push({day});
    reviews[0].steps = {count: steps, requestId: 'voice_steps_' + await key('steps')};
  }
  return reviews;
}
