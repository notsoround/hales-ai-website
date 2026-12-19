import { parseExerciseEntry, type ExerciseItem } from './exerciseApi';
import { explicitMinutes, quickLogItems, quickLogKind } from './quickLogActions';

export type VoiceExercise = {
  requestId: string; description: string; performedAt: string;
  minutes: number; kcal: number; items: ExerciseItem[];
};

// Drop the whole assistant line before sentence splitting, including examples
// it quotes. Raw, single-speaker recordings have no role prefixes.
export function voiceUserSpeech(text: string) {
  const lines = text.trim().split(/\r?\n/).map(line => line.trim());
  const labels = /^(?:assistant|bot|ai|cupcake|matthieu|you|user|me|i|human|caller)\s*:/i;
  if (!lines.some(line => labels.test(line))) return text.trim();
  return lines.flatMap(line => {
    const match = /^(?:you|user|me|i|human|caller)\s*:\s*(.+)$/i.exec(line);
    return match ? [match[1]] : [];
  }).join('\n');
}

const compact = (text: string) => text.replace(/\s+/g,' ').replace(/^[ .,:;-]+|[ .,:;-]+$/g,'');
const activityKey = (name: string) => name.toLowerCase().replace(/^(push|pull|sit)[ -]up/,'$1up');
type SavedSet = {activity:string; reps:number};
export type SavedExercise = SavedSet & {additional?:SavedSet[]};
export function matchesSavedExercise(draft: VoiceExercise,saved?: SavedExercise) {
  if (!saved) return false;
  // A compound draft is saved as one unit. Replaying even part of it would
  // count a confirmed set twice.
  const confirmed=[saved,...(saved.additional ?? [])];
  return draft.items.some(item=>confirmed.some(set=>item.reps===set.reps &&
    activityKey(item.activity)===activityKey(set.activity)));
}

const repActivity = /\b(?:push[ -]?ups?|pull[ -]?ups?|sit[ -]?ups?|squats?|lunges?|burpees?|jumping jacks?)\b/ig;

function strength(text: string, reported: unknown): ExerciseItem[] | undefined {
  const movements = text.match(repActivity);
  if (!movements) return [];
  // Never accept just the parseable part of a range, set or compound count.
  if (/\b(?:to|through|between|or|about|around|roughly|maybe|almost|approximately|over|under|each|per|total|goal|target|at least)\b|\d\s*[-+×/:.,]\s*\d|[-+]\d/i.test(text)) return;
  const items = quickLogItems(text).map(({activity,reps}) => ({activity:activityKey(activity),reps}));
  if (items.length !== movements.length) return;
  if (reported != null) {
    if (!Array.isArray(reported) || reported.length !== items.length || !reported.every((item,i) =>
      typeof item?.activity==='string' && activityKey(item.activity)===items[i].activity && item.reps===items[i].reps)) return;
  }
  return items;
}

// Use the same request on a retry, rescan or reload. No transcript is stored
// in the ID and identical words in a different call remain a separate event.
async function requestId(sourceId: string, key: string) {
  const bytes = new TextEncoder().encode(JSON.stringify(['voice-exercise:v1',sourceId,key]));
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  return 'ex_' + Array.from(new Uint8Array(hash,0,16), x=>x.toString(16).padStart(2,'0')).join('');
}

export async function voiceExerciseDrafts(text: string, sourceId: string, recordedAt: string|null, server?: unknown[]) {
  const drafts: VoiceExercise[] = [];
  if (!sourceId || !recordedAt || !Number.isFinite(Date.parse(recordedAt))) return drafts;
  const performedAt = new Date(recordedAt).toISOString();
  const seen = new Set<string>();
  const clauses = voiceUserSpeech(text).split(/(?<=[!?])\s+|\.\s+|\n+|;\s+/).map(compact);
  for (const description of clauses) {
    const key = description.toLowerCase();
    if (!key || seen.has(key) || key.length > 140 || /\?|\b(?:steps?|missed|planned|someone|he|she|they|you|would|could|should|not|never|skip(?:ped)?|didn['’]t|haven['’]t|tomorrow|will|going to|gonna|want to|need to)\b/i.test(description)) continue;
    const match = server?.find(v => {
      const line = typeof v==='string' ? v : v && typeof v==='object' && 'description' in v ? v.description : '';
      return typeof line==='string' && compact(line).toLowerCase()===key;
    });
    if (server && !match) continue;
    if (quickLogKind(description)!=='exercise' &&
      !/\b(?:(?:did|finished|went|completed)\b.*\b(?:yoga|pilates|cardio|rowing|swimming|strength training|hiking)|rowed|ran|hiked|lifted weights)\b/i.test(description)) continue;
    const rec = match && typeof match==='object' ? match as Record<string, unknown> : undefined;
    const items = strength(description,rec?.items);
    if (!items) continue;
    const burn = /\bburn(?:ed|ing)?\s+(?:(?:about|around)\s+)?(\d{1,4})\s*(?:kcal|calories?|cals?)\b/i.exec(description);
    const kcal = burn && Number(burn[1])<=5000 ? Number(burn[1]) : 0;
    const statedDuration = /\b(?:minutes?|mins?|hours?|hrs?)\b/i.test(description) && !/\bago\b/i.test(description);
    const minutes = statedDuration && typeof rec?.minutes==='number' && rec.minutes>0 && rec.minutes<=1440
      ? rec.minutes : explicitMinutes(description) ?? 0;
    seen.add(key);
    drafts.push({requestId:await requestId(sourceId,key),description,performedAt,minutes,kcal,items});
    if (drafts.length>=10) break;
  }
  return drafts;
}

export async function saveVoiceExercise(send:<T>(body:Record<string,unknown>)=>Promise<T>, draft:VoiceExercise) {
  const {requestId,description,performedAt,minutes,kcal,items} = draft;
  const basis = kcal ? 'voice-estimate' : 'quick-log-unestimated';
  const result = await send<{entry?:unknown}>({action:'exercise_log',requestId,description,performedAt,minutes,kcal,items,basis});
  const entry = parseExerciseEntry(result.entry);
  if (!entry?.id || entry.description!==description || entry.at!==Date.parse(performedAt) || entry.minutes!==minutes ||
      entry.kcal!==kcal || entry.basis!==basis || entry.items.length!==items.length ||
      entry.items.some((v,i)=>v.activity!==items[i].activity || v.reps!==items[i].reps))
    throw Error('The saved workout could not be verified. Retry the same update.');
}
