import { asksForPurchaseRecords } from './chatSpending';
import { readLab } from './labsFlags';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { libraryRequest } from './library';
import { AssistantSuggestions } from './AssistantSuggestions';
import { currentAppState } from './assistantAppState';
import { replyText, voiceClockFor, voiceCardsRequest, wrapMessage } from './assistantActionsModel';
import { VoiceCardRecovery, type VoiceCardThread as Thread, type VoiceCardTurn as Turn } from './voiceCardRecovery';
import { cupcakeHref } from './accountMode';

const working = (turn?: Turn) => !!turn && !turn.response?.reply && ['queued', 'running'].includes(turn.status);
function problem(turn?: Turn): string {
  if (turn?.error?.startsWith('account_budget')) return 'There is no reply allowance for this right now. Nothing was saved.';
  return 'The assistant did not finish reading this conversation. Nothing was saved. Check its status or open the request in Assistant.';
}

/** Labs (voice-save-cards): one tap sends a saved voice transcript, with the same app data the
 *  typed chat sees, through the chat's suggestion protocol. Replies become the chat's Save cards;
 *  nothing is written until the owner taps Save on a card. One reply per conversation is kept on
 *  this device so reopening it never asks (or charges) again. */
export default function VoiceSaveCards({ sessionId, transcriptText, recordedAt }: { sessionId: string; transcriptText: string; recordedAt?: string | null }) {
  const [recovery] = useState(() => new VoiceCardRecovery(sessionId, body => libraryRequest<{ thread: Thread }>(body)));
  const [thread, setThread] = useState<Thread | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const requested=useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const load = useCallback(async () => {
    const loaded = await recovery.load();
    if (mounted.current) setThread(loaded);
    return loaded;
  }, [recovery]);
  useEffect(() => {
    void load().catch(() => { if (mounted.current) setError('The saved cards could not be loaded. Check the same request; no new reply was requested.'); });
  }, [load]);
  const last = thread?.turns[thread.turns.length - 1];
  useEffect(() => {
    if (!thread || !working(last)) return;
    let cancelled = false, timer = 0, delay = 2000;
    const poll = async () => {
      try { await load(); } catch { delay = Math.min(delay * 2, 20000); }
      finally { if (!cancelled) timer = window.setTimeout(poll, delay); }
    };
    timer = window.setTimeout(poll, delay);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [thread, last, load]);

  const ask = async () => {
    if (busy || working(last)) return;
    setBusy(true); setError(''); requested.current=true;
    try {
      const callerWords = transcriptText.split('\n').filter(line => /^You:\s/i.test(line)).join('\n');
      const loaded = await recovery.ask(async () => wrapMessage(voiceCardsRequest(transcriptText, recordedAt), await currentAppState(asksForPurchaseRecords(callerWords)),new Date(),readLab('spending-summary') && /\bcash\b/i.test(callerWords)));
      if (mounted.current && loaded) setThread(loaded);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error && /budget/.test(cause.message) ? 'There is no reply allowance for this right now. Nothing was saved.' : 'The saved cards request could not be confirmed. Check the same request; no extra reply will be requested.');
    } finally { if (mounted.current) setBusy(false); }
  };

  const reply = last?.response?.reply || '';
  const failed = !!last && !reply && !working(last);
  return <section className="nx-voice-updates" aria-label="Save cards from this conversation">
    <div className="nx-voice-updates-head">
      <div>
        <strong><span className="cc-labs-badge">Labs</span> Save cards from this talk</strong>
        <small>The assistant reads what you said with your current app data. Nothing changes until you tap Save.</small>
      </div>
      {(!last || failed || error) && <button type="button" className="nx-voice-updates-scan" disabled={busy} onClick={() => void ask()}>
        {busy ? <><Loader2 size={14} className="cc-spin" aria-hidden="true" /> Asking…</> : <><Sparkles size={14} aria-hidden="true" /> {failed || error ? 'Check saved cards' : 'Get Save cards'}</>}
      </button>}
    </div>
    {working(last) && <p role="status" className="nx-voice-updates-status"><Loader2 size={14} className="cc-spin" aria-hidden="true" /> Reading your conversation…</p>}
    {reply && <>
      <p className="nx-voice-updates-status">{replyText(reply)}</p>
      <AssistantSuggestions reply={reply} seed={`voice:${thread!.id}:${last!.id}`} legacySeed={last!.id} voiceClock={voiceClockFor(last?.text || '',recordedAt)} autoEstimate={requested.current} enabled />
    </>}
    {failed && <p role="alert" className="nx-voice-updates-status">{problem(last)}</p>}
    {failed && thread && <a className="cc-text-button" href={cupcakeHref(`/cupcake/account?tab=chat&thread=${encodeURIComponent(thread.id)}`)}>Open this request in Assistant</a>}
    {error && <p role="alert" className="nx-voice-updates-status">{error}</p>}
  </section>;
}
