import { accountData, assertGeneration, sessionSnapshot } from './accountSession';
import { notifyDataChanged } from './dataChanges';
import { nutritionDay } from './nutritionModel';
import { quickLogRequest } from './quickLogActions';

// Keep the request in the current visit only. The same object pins the UUID,
// Chicago date, text and originating session across a lost response or midnight.
const attempts = new WeakMap<object, { generation: number; pending?: Promise<void>; saved?: boolean }>();

export function createFirstNote(text: string) {
  if (text.includes('\0') || /[\uD800-\uDFFF]/u.test(text)) throw Error('Remove invalid characters from the note.');
  const now = Date.now();
  const draft = quickLogRequest({
    kind: 'note', text, day: nutritionDay(new Date(now)), time: '', requestId: crypto.randomUUID(),
  }, now, false);
  if (draft.action !== 'outcome_record') throw Error('Choose a text note.');
  const request = Object.freeze({
    ...draft, source: Object.freeze(draft.source), metrics: Object.freeze(draft.metrics),
  });
  attempts.set(request, { generation: sessionSnapshot().generation });
  return request;
}

type FirstNote = ReturnType<typeof createFirstNote>;

function checkSession(generation: number, signal: AbortSignal) {
  assertGeneration(generation);
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
}

// Give the independent read its own budget if the write times out.
async function send<T>(body: Record<string, unknown>, generation: number, signal: AbortSignal) {
  checkSession(generation, signal);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 5_000);
  try {
    const response = await accountData<T>(body, controller.signal);
    checkSession(generation, controller.signal);
    return response;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

async function writeAndVerify(request: FirstNote, generation: number, signal: AbortSignal) {
  // An acknowledgement alone cannot prove persistence. A lost acknowledgement
  // can still be recovered by reading this exact ID in the same account.
  try { await send(request, generation, signal); }
  catch { checkSession(generation, signal); }
  const { found, entry } = await send<{ found?: boolean; entry?: Partial<FirstNote> }>(
    { action: 'outcome_get', id: request.id }, generation, signal,
  );
  checkSession(generation, signal);
  if (found !== true || entry?.id !== request.id || entry.date !== request.date
    || entry.title !== request.title || entry.note !== request.note || entry.outcome !== 'unscored'
    || entry.source?.type !== request.source.type || entry.source.reference !== request.source.reference
    || entry.source.description !== request.source.description || !entry.metrics
    || typeof entry.metrics !== 'object' || Array.isArray(entry.metrics) || Object.keys(entry.metrics).length) {
    throw Error('The saved note could not be confirmed.');
  }
}

export async function saveFirstNote(request: FirstNote, generation: number, signal: AbortSignal): Promise<void> {
  checkSession(generation, signal);
  const attempt = attempts.get(request);
  if (attempt?.generation !== generation) throw Error('This note belongs to a different session.');
  if (attempt.saved) return;
  if (!attempt.pending) {
    attempt.pending = writeAndVerify(request, generation, signal).then(() => {
      checkSession(generation, signal);
      attempt.saved = true;
      notifyDataChanged('outcome');
    }).finally(() => { attempt.pending = undefined; });
  }
  await attempt.pending;
  checkSession(generation, signal);
}
