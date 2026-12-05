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
export type VoicePostCall = {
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
  if (!summary && !review && !suggestedUpdatePreviews.length && !followUpNotes.length) return;
  return { version: 1, ...(summary ? { note: { summary } } : {}), ...(review ? { review } : {}), followUpNotes, suggestedUpdatePreviews };
}
