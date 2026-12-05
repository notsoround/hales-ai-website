import { accountData } from './accountSession';
import { personalStorage } from './personalStorage';

const ID = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const PENDING = 'voice-missed-call-review-request-v1';
const RECEIPT = 'voice-missed-call-review-receipt-v1';
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const timestamp = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const uuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export type ReviewReceipt = { requestId: string; newlyMarked: number; pendingCount: number; confirmedAt: string };
export type VerifiedReview = { receipt: ReviewReceipt; currentPendingCount: number };
export type ReviewRequest = { sessionId: string; requestId: string; ids: string[]; receipt?: ReviewReceipt };

function validReceipt(value: unknown): value is ReviewReceipt {
  return record(value) && uuid(value.requestId) && count(value.newlyMarked)
    && value.newlyMarked >= 1 && value.newlyMarked <= 100 && count(value.pendingCount) && timestamp(value.confirmedAt);
}

export async function readMissedCalls(signal?: AbortSignal) {
  const queue = await accountData<unknown>({ action: 'missed_call_review_list' }, signal);
  if (!record(queue) || queue.ok !== true || typeof queue.canReview !== 'boolean' || !Array.isArray(queue.calls)) throw Error('Invalid call review list');
  const calls = new Map<string, boolean>();
  for (const row of queue.calls) {
    if (!record(row) || typeof row.id !== 'string' || !ID.test(row.id) || typeof row.reviewed !== 'boolean' || calls.has(row.id)) {
      throw Error('Invalid call review row');
    }
    calls.set(row.id, row.reviewed);
  }
  return { canReview: queue.canReview, calls, pending: [...calls].filter(([, reviewed]) => !reviewed).map(([id]) => id) };
}

export async function applyMissedCallReview(request: ReviewRequest) {
  const response = await accountData<unknown>({
    action: 'missed_call_review_mark_all', requestId: request.requestId, confirmed: true, ids: request.ids,
  });
  if (!record(response) || response.ok !== true || !validReceipt(response.receipt)
    || response.receipt.requestId !== request.requestId || response.receipt.newlyMarked !== request.ids.length
    || typeof response.replayed !== 'boolean' || !count(response.currentPendingCount)) throw Error('Invalid call review receipt');
  return response.receipt;
}

export function readVoiceReviewRecovery(): { request?: ReviewRequest; saved?: VerifiedReview } {
  const out: { request?: ReviewRequest; saved?: VerifiedReview } = {};
  try {
    const request: unknown = JSON.parse(personalStorage('sessionStorage').getItem(PENDING) || 'null');
    if (record(request) && uuid(request.sessionId) && uuid(request.requestId)
      && Array.isArray(request.ids) && request.ids.length >= 1 && request.ids.length <= 100
      && request.ids.every(id => typeof id === 'string' && ID.test(id)) && new Set(request.ids).size === request.ids.length
      && (request.receipt === undefined || (validReceipt(request.receipt) && request.receipt.requestId === request.requestId
        && request.receipt.newlyMarked === request.ids.length))) out.request = request as ReviewRequest;
  } catch { /* The current view can still confirm and verify a request in memory. */ }
  try {
    const saved = JSON.parse(personalStorage('localStorage').getItem(RECEIPT) || 'null') as unknown;
    if (record(saved) && validReceipt(saved.receipt) && count(saved.currentPendingCount)) {
      out.saved = { receipt: saved.receipt, currentPendingCount: saved.currentPendingCount };
    }
  } catch { /* A browser receipt is only a copy of the verified server receipt. */ }
  return out;
}

export function saveVoiceReviewRequest(request: ReviewRequest | null) {
  try {
    const storage = personalStorage('sessionStorage');
    if (request) storage.setItem(PENDING, JSON.stringify(request));
    else storage.removeItem(PENDING);
  } catch { /* In-memory recovery continues on storage-restricted browsers. */ }
}

export function saveVerifiedVoiceReview(saved: VerifiedReview) {
  try {
    const previous = readVoiceReviewRecovery().saved;
    if (!previous || Date.parse(previous.receipt.confirmedAt) <= Date.parse(saved.receipt.confirmedAt)) {
      personalStorage('localStorage').setItem(RECEIPT, JSON.stringify(saved));
    }
  } catch { /* The receipt remains visible in the active conversation. */ }
}
