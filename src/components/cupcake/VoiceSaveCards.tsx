import { asksForPurchaseRecords } from './chatSpending';
import { readLab } from './labsFlags';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { libraryRequest } from './library';
import { AssistantSuggestions } from './AssistantSuggestions';
import { currentAppState } from './assistantAppState';
import { replyText, voiceClockFor, voiceCardsRequest, voiceReviewFor, wrapMessage, type VoiceReviewPolicy } from './assistantActionsModel';
import { VoiceCardRecovery, type VoiceCardThread as Thread, type VoiceCardTurn as Turn } from './voiceCardRecovery';
import { aiSharing, cupcakeHref } from './accountMode';

const working = (turn?: Turn) => !!turn && !turn.response?.reply && ['queued', 'running'].includes(turn.status);
function problem(turn?: Turn): string {
  if (turn?.error?.startsWith('account_budget')) return 'There is no reply allowance for this right now. Nothing was saved.';
  return 'The assistant did not finish reading this conversation. Nothing was saved. Check its status or open the request in Assistant.';
}

/** Labs (voice-save-cards): one tap sends a saved voice transcript, with the same app data the
 *  typed chat sees, through the chat's suggestion protocol. Replies become the chat's Save cards;
 *  nothing is written until the owner taps Save on a card. One reply per conversation is kept on
 *  this device so reopening it never asks (or charges) again. */
type Props = VoiceReviewPolicy & { sessionId: string; transcriptText: string; recordedAt?: string | null };
export default function VoiceSaveCards({ sessionId, transcriptText, recordedAt, suppressExercise, suppressSteps, suppressMeals, suppressWin, suppressLoss }: Props) {
  const prompt = useMemo(() => voiceCardsRequest(transcriptText, recordedAt, { suppressExercise, suppressSteps, suppressMeals, suppressWin, suppressLoss }),
    [transcriptText, recordedAt, suppressExercise, suppressSteps, suppressMeals, suppressWin, suppressLoss]);
  const callerWords = prompt.split('\n').filter(line => /^You:\s/i.test(line)).join('\n');
  const [recovery] = useState(() => new VoiceCardRecovery(sessionId, body => libraryRequest<{ thread: Thread }>(body)));
  const [thread, setThread] = useState<Thread | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const load = useCallback(async () => {
    const loaded = await recovery.load();
    if (mounted.current) setThread(loaded);
    return loaded;
  }, [recovery]);
  useEffect(() => {
    void load().catch(() => { if (mounted.current) setError('The saved cards could not be loaded. Check the same request. No new reply was requested.'); })
      .finally(() => { if (mounted.current) setLoading(false); });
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
    if (loading || busy || working(last) || !callerWords) return;
    if (!thread && !error && aiSharing && !aiSharing.check('chat')) return;
    setBusy(true); setError('');
    try {
      const loaded = await recovery.ask(async () => wrapMessage(prompt, await currentAppState(asksForPurchaseRecords(callerWords)),new Date(),readLab('spending-summary') && /\bcash\b/i.test(callerWords)));
      if (mounted.current && loaded) setThread(loaded);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error && /budget/.test(cause.message) ? 'There is no reply allowance for this right now. Nothing was saved.' : 'The saved cards request could not be confirmed. Check the same request to recover it.');
    } finally { if (mounted.current) setBusy(false); }
  };

  const reply = last?.response?.reply || '';
  const failed = !!last && !reply && !working(last);
  const saved = voiceReviewFor(last?.text || '');
  const policy = {
    independentEfforts: saved?.independentEfforts,
    suppressExercise: suppressExercise || saved?.suppressExercise,
    suppressSteps: suppressSteps || saved?.suppressSteps,
    suppressMeals: suppressMeals || saved?.suppressMeals,
    suppressWin: suppressWin || saved?.suppressWin,
    suppressLoss: suppressLoss || saved?.suppressLoss,
  };
  const question = replyText(reply);
  const partial = (last?.text || prompt).includes('\nPartial transcript. Do not infer omitted details.');
  const chatLink = thread && cupcakeHref(`/cupcake/account?tab=chat&thread=${encodeURIComponent(thread.id)}`);
  return <section className="nx-voice-updates" aria-label="Save cards from this conversation">
    <div className="nx-voice-updates-head">
      <div>
        <strong>From our conversation</strong>
        {!last && !loading && <small>{callerWords
          ? 'Use one AI reply to check food, portions and activity against your app data. You choose what to save.'
          : 'I couldn’t find a complete turn from you to review. No AI reply requested.'}</small>}
        {partial && !!callerWords && <small>This conversation is long. The review uses an excerpt.</small>}
        {(policy.suppressExercise || policy.suppressSteps || policy.suppressMeals || policy.suppressWin || policy.suppressLoss) &&
          <small>Handled separately here · {[policy.suppressExercise && 'Rep counts', policy.suppressSteps && 'Steps', policy.suppressMeals && 'Meals', policy.suppressWin && 'Win', policy.suppressLoss && 'Setback'].filter(Boolean).join(' · ')}</small>}
      </div>
      {!loading && !!callerWords && (!last || failed || error) && <button type="button" className="nx-voice-updates-scan" disabled={busy} onClick={() => void ask()}>
        {busy ? <><Loader2 size={14} className="cc-spin" aria-hidden="true" /> Asking…</> : <><Sparkles size={14} aria-hidden="true" /> {failed || error ? 'Check saved cards' : 'Review with AI'}</>}
      </button>}
    </div>
    {working(last) && <p role="status" className="nx-voice-updates-status"><Loader2 size={14} className="cc-spin" aria-hidden="true" /> Reading your conversation…</p>}
    {reply && <>
      {question && <p className="nx-voice-updates-status">{question}</p>}
      {chatLink && /[?？]/.test(question) && <a className="cc-text-button" href={chatLink}>Answer in this chat</a>}
      <AssistantSuggestions reply={reply} seed={`voice:${thread!.id}:${last!.id}`} legacySeed={last!.id} voiceClock={voiceClockFor(last?.text || '',recordedAt)} voiceReview={policy} enabled />
    </>}
    {failed && <p role="alert" className="nx-voice-updates-status">{problem(last)}</p>}
    {failed && chatLink && <a className="cc-text-button" href={chatLink}>Open this request in Assistant</a>}
    {error && <p role="alert" className="nx-voice-updates-status">{error}</p>}
  </section>;
}
