import { useCallback, useEffect, useRef, useState } from 'react';
import { AccountRequestError, sessionSnapshot, subscribeSession } from './accountSession';
import { notifyDataChanged } from './dataChanges';
import type { CallReviewActivity, VoiceReviewSnapshot } from './accountVoicePostCall';
import type { MissedCallVoiceIntent } from './missedCallVoiceIntent';
import {
  applyMissedCallReview, missedCallReviewUrl as callsUrl, readMissedCalls, readVoiceReviewRecovery, saveVerifiedVoiceReview,
  saveVoiceReviewRequest, type ReviewRequest, type VerifiedReview,
} from './missedCallVoiceReview';

export type VoiceCallReviewIntent = {
  sessionId: string; generation: number; intent: MissedCallVoiceIntent; snapshot?: VoiceReviewSnapshot; openedByOwner?: true;
};
type Target = { sessionId: string; count: number | null; snapshot?: VoiceReviewSnapshot };
type View = { kind: 'loading' | 'unavailable' | 'empty' | 'snapshot-changed'; target: Target }
  | { kind: 'ready' | 'mismatch'; target: Target; ids: string[]; changed: boolean }
  | { kind: 'saving' | 'retry' | 'checking' | 'readback' | 'list-changed'; request: ReviewRequest }
  | { kind: 'confirmed'; saved: VerifiedReview };

const calls = (count: number) => count === 1 ? '1 missed call' : `${count} missed calls`;

export default function VoiceMissedCallReview({ signal, settled, onConfirmed }: {
  signal: VoiceCallReviewIntent | null;
  settled?: { sessionId: string; review: CallReviewActivity } | undefined;
  onConfirmed: (sessionId: string, verified: VerifiedReview) => void;
}) {
  const [view, setView] = useState<View | null>(null);
  const current = useRef<View | null>(null), version = useRef(0), mounted = useRef(false);
  const panel = useRef<HTMLElement>(null);
  const handled = useRef(new Set<string>());
  const latestConfirmed = useRef(onConfirmed); latestConfirmed.current = onConfirmed;
  const show = useCallback((next: View | null) => { current.current = next; setView(next); }, []);

  useEffect(() => {
    mounted.current = true;
    const restore = () => {
      version.current++;
      handled.current.clear();
      if (!sessionSnapshot().identity) { show(null); return; }
      const { request, saved } = readVoiceReviewRecovery();
      if (request) show({ kind: request.receipt ? 'readback' : 'retry', request });
      else show(saved ? { kind: 'confirmed', saved } : null);
    };
    restore();
    const unsubscribe = subscribeSession(restore);
    return () => { mounted.current = false; unsubscribe(); };
  }, [show]);

  const load = useCallback(async (target: Target, changed = false) => {
    const token = ++version.current;
    const generation = sessionSnapshot().generation;
    const valid = () => mounted.current && version.current === token && sessionSnapshot().generation === generation;
    show({ kind: 'loading', target });
    try {
      const queue = await readMissedCalls();
      if (!valid()) return;
      if (!queue.canReview || queue.pending.length > 100) show({ kind: 'unavailable', target });
      else if (target.snapshot && (target.snapshot.ids.length !== queue.pending.length
        || !target.snapshot.ids.every(id => queue.calls.get(id) === false))) show({ kind: 'snapshot-changed', target });
      else if (!queue.pending.length) show({ kind: 'empty', target });
      else show({
        kind: target.count !== null && target.count !== queue.pending.length ? 'mismatch' : 'ready',
        target, ids: queue.pending, changed,
      });
    } catch { if (valid()) show({ kind: 'unavailable', target }); }
  }, [show]);

  useEffect(() => {
    const session = sessionSnapshot();
    if (!signal || !session.identity || signal.generation !== session.generation || (handled.current.has(signal.sessionId) && !signal.openedByOwner)) return;
    const previous = current.current;
    if (previous && 'request' in previous) return;
    if (signal.intent.kind === 'cancel') {
      if (previous && 'target' in previous && previous.target.sessionId === signal.sessionId) {
        version.current++;
        handled.current.add(signal.sessionId);
        show(null);
      }
      return;
    }
    if (previous && 'target' in previous && previous.target.sessionId === signal.sessionId
      && previous.target.count === signal.intent.count) return;
    handled.current.delete(signal.sessionId);
    void load({ sessionId: signal.sessionId, count: signal.intent.count, snapshot: signal.snapshot });
  }, [signal, load, show]);

  useEffect(() => {
    const pending = current.current;
    if (!settled || (settled.review.state !== 'completed' && settled.review.state !== 'already_applied' && settled.review.state !== 'cancelled')
      || !pending || !('target' in pending) || pending.target.sessionId !== settled.sessionId) return;
    version.current++;
    handled.current.add(settled.sessionId);
    show(null);
  }, [settled, show]);

  useEffect(() => {
    if (signal?.openedByOwner && view && 'target' in view && view.target.sessionId === signal.sessionId && view.kind !== 'loading') {
      panel.current?.focus();
    }
  }, [signal, view]);

  function dismiss(target: Target) {
    version.current++;
    handled.current.add(target.sessionId);
    const { saved } = readVoiceReviewRecovery();
    show(saved ? { kind: 'confirmed', saved } : null);
  }

  async function confirm(pending: ReviewRequest) {
    const previous = current.current;
    if (handled.current.has(pending.sessionId) || previous?.kind === 'saving' || previous?.kind === 'checking') return;
    const token = ++version.current;
    const generation = sessionSnapshot().generation;
    const valid = () => mounted.current && version.current === token && sessionSnapshot().generation === generation;
    let request = pending;
    if (!request.receipt) {
      saveVoiceReviewRequest(request);
      show({ kind: 'saving', request });
      try {
        const receipt = await applyMissedCallReview(request);
        if (!valid()) return;
        request = { ...request, receipt };
        saveVoiceReviewRequest(request);
      } catch (error) {
        if (!valid()) return;
        if (error instanceof AccountRequestError && ['missed_call_review_changed', 'missed_call_review_request_conflict'].includes(error.code)) {
          saveVoiceReviewRequest(null);
          if (request.pinned) show({ kind: 'snapshot-changed', target: { sessionId: request.sessionId, count: null } });
          else void load({ sessionId: request.sessionId, count: null }, true);
        } else show({ kind: 'retry', request });
        return;
      }
    }
    const receipt = request.receipt;
    if (!receipt) return;
    show({ kind: 'checking', request });
    let queue;
    try { queue = await readMissedCalls(); }
    catch { if (valid()) show({ kind: 'readback', request }); return; }
    if (!valid()) return;
    if (!queue.canReview || !request.ids.every(id => queue.calls.get(id) === true)) {
      show({ kind: 'list-changed', request });
      return;
    }
    const saved = { receipt, currentPendingCount: queue.pending.length };
    saveVerifiedVoiceReview(saved);
    saveVoiceReviewRequest(null);
    handled.current.add(request.sessionId);
    show({ kind: 'confirmed', saved });
    notifyDataChanged('call-review');
    latestConfirmed.current(request.sessionId, saved);
  }

  if (!view) return null;
  return <section className="cc-card cc-voice-call-review" aria-label="Review missed calls" id="voice-missed-call-review" ref={panel} tabIndex={-1}>
    <h3>Missed calls</h3>
    {view.kind === 'loading' && <p role="status">Checking your calls to review…</p>}
    {view.kind === 'unavailable' && <p role="status">Couldn’t verify calls to review. <a href={callsUrl('pending')}>Open missed calls</a></p>}
    {view.kind === 'empty' && <p role="status">No missed calls are waiting for review.</p>}
    {view.kind === 'snapshot-changed' && <p role="status">The waiting calls have changed since this conversation started. <a href={callsUrl('pending')}>Open the current review list</a></p>}
    {view.kind === 'mismatch' && <p role="status">You asked to review {calls(view.target.count!)}. There are {calls(view.ids.length)} waiting. <a href={callsUrl('pending')}>Open missed calls</a></p>}
    {view.kind === 'ready' && <>
      <p role="status">{view.changed ? 'The list changed. Confirm the current calls to review.' : 'Confirm the calls you want to move to Reviewed.'} Original call records stay in Library.</p>
      <button type="button" className="cc-primary" onClick={() => {
        if (current.current !== view) return;
        const snapshot = view.target.snapshot;
        void confirm({ sessionId: view.target.sessionId, requestId: snapshot?.requestId ?? crypto.randomUUID(),
          ids: snapshot?.ids ?? view.ids, ...(snapshot ? { pinned: true } : {}) });
      }}>Mark {view.ids.length} reviewed</button>
    </>}
    {'target' in view && <button type="button" className="cc-text-button" onClick={() => dismiss(view.target)}>Dismiss</button>}
    {view.kind === 'saving' && <p role="status">Saving your confirmation…</p>}
    {view.kind === 'checking' && <p role="status">Checking the saved review…</p>}
    {view.kind === 'retry' && <p role="status">The save could not be confirmed. <button type="button" className="cc-text-button" onClick={() => void confirm(view.request)}>Retry same confirmation</button> <a href={callsUrl('pending')}>Open missed calls</a></p>}
    {(view.kind === 'readback' || view.kind === 'list-changed') && <p role="status">
      {view.kind === 'list-changed' ? 'The app received a receipt, but the current list has changed.' : 'The app received a receipt and still needs to check the current list.'}{' '}
      <button type="button" className="cc-text-button" onClick={() => void confirm(view.request)}>Check reviewed list</button>
      {' '}<a href={callsUrl('reviewed')}>Open Reviewed</a>
      {view.kind === 'list-changed' && <button type="button" className="cc-text-button" onClick={() => {
        saveVoiceReviewRequest(null);
        handled.current.add(view.request.sessionId);
        show(null);
      }}>Dismiss receipt</button>}
    </p>}
    {view.kind === 'confirmed' && <>
      <p role="status">{calls(view.saved.receipt.newlyMarked)} marked reviewed. Original call records stay in Library.</p>
      <p className="cc-muted cc-small">Confirmed <time dateTime={view.saved.receipt.confirmedAt}>{new Date(view.saved.receipt.confirmedAt).toLocaleString()}</time></p>
      <a className="cc-text-button" href={callsUrl('reviewed')}>Open Reviewed</a>
    </>}
  </section>;
}
