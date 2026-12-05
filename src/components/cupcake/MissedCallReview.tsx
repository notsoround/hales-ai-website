import { useEffect, useRef, useState } from 'react';
import { Check, MessageCircle, RotateCcw } from 'lucide-react';
import { notifyDataChanged, useDataChanged } from './dataChanges';
import { libraryRequest, type Conversation } from './library';
import { callDisposition, savedCallRecap } from './phoneCallHistory';
import { ReadAloudButton } from './ReadAloudButton';
import { callReviewDraftKey, writeChatStorage } from './quickChatRecovery';

type MissedCall = {id: string; occurredAt: string; reason: string | null; disposition: string; documentId: string | null; reviewed: boolean};
type ReviewQueue = {canReview: boolean; calls: MissedCall[]};
const date = new Intl.DateTimeFormat('en-US', {timeZone:'America/Chicago', month:'short', day:'numeric', hour:'numeric', minute:'2-digit'});

function CallDetails({id, onOpen}: {id: string; onOpen: (id: string)=>void}) {
  const [doc, setDoc] = useState<Conversation>();
  const [failed, setFailed] = useState(false);
  const inflight = useRef(false);
  async function load() {
    if (doc || inflight.current) return;
    inflight.current = true; setFailed(false);
    try {
      const result = await libraryRequest<{document:Conversation}>({action:'fetch', id});
      if (result.document.id !== id) throw Error();
      setDoc(result.document);
    } catch { setFailed(true); }
    finally { inflight.current = false; }
  }
  const recap = doc && savedCallRecap(doc);
  return <details onToggle={event=>{if (event.currentTarget.open) void load();}}>
    <summary>Call details</summary>
    {failed ? <p role="alert">Recap couldn’t load. <button type="button" onClick={load}>Retry</button></p>
      : doc ? <><p>{recap || 'No summary saved.'}</p>
        {recap && <ReadAloudButton text={recap} label="Listen to recap" deviceOnly />}
        <button className="cc-text-button" type="button" onClick={()=>onOpen(id)}>Open full transcript</button></>
      : <p role="status">Loading recap…</p>}
  </details>;
}

export default function MissedCallReview({onOpen, openReviewed = false}: {onOpen: (id:string)=>void; openReviewed?: boolean}) {
  const [queue, setQueue] = useState<ReviewQueue>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState('');
  useDataChanged(['call-review'], () => setReload(value => value + 1));
  useEffect(()=>{
    let active = true;
    setError('');
    libraryRequest<ReviewQueue>({action:'missed_call_review_list'}).then(result=>{
      if (!Array.isArray(result.calls)) throw Error();
      if (active) setQueue(result);
    }).catch(()=>{if (active) setError('Call review couldn’t load. Your saved call history is below.');});
    return ()=>{active = false;};
  }, [reload]);

  async function review(call: MissedCall) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await libraryRequest<{id:string; reviewed:boolean}>({action:'missed_call_review_set', id:call.id, reviewed:!call.reviewed});
      if (result.id !== call.id || result.reviewed === call.reviewed || typeof result.reviewed !== 'boolean') throw Error();
      setQueue(current=>current && {...current, calls:current.calls.map(item=>item.id===call.id ? {...item, reviewed:result.reviewed} : item)});
      setNotice(result.reviewed ? 'Marked reviewed.' : 'Moved back to calls to review.');
      notifyDataChanged('call-review');
    } catch { setError('Couldn’t confirm the change. Refresh before trying again.'); }
    finally { setBusy(false); }
  }
  function discuss(call: MissedCall) {
    const when = date.format(new Date(call.occurredAt));
    const context = 'About my missed call on '+when+' Central. '+(call.reason ? 'The recorded reason was '+call.reason+'.' : 'The reason was not recorded.')+' My update: ';
    if (!writeChatStorage(callReviewDraftKey, context)) {
      setError('Couldn’t open a draft with this call. Allow browser storage and try again.'); return;
    }
    history.replaceState({...history.state, scroll:window.scrollY}, '');
    history.pushState({scroll:0}, '', '/cupcake/account?tab=chat');
    window.dispatchEvent(new PopStateEvent('popstate', {state:history.state}));
  }
  function card(call: MissedCall) {
    return <article key={call.id} className="cc-card cc-call-review-item">
      <strong>{call.reason || 'Reason wasn’t saved'}</strong>
      <p className="cc-small cc-muted">{callDisposition({providerEndedReason:call.disposition})} · <time dateTime={call.occurredAt}>{date.format(new Date(call.occurredAt))} CT</time></p>
      <div className="cc-call-review-actions">
        <button type="button" className="cc-secondary" onClick={()=>discuss(call)}><MessageCircle size={16} aria-hidden="true"/>Discuss in chat</button>
        {queue?.canReview && <button type="button" className="cc-text-button" disabled={busy} onClick={()=>void review(call)}>
          {call.reviewed ? <RotateCcw size={16} aria-hidden="true"/> : <Check size={16} aria-hidden="true"/>}{call.reviewed ? 'Reopen' : 'Mark reviewed'}</button>}
      </div>
      {call.documentId ? <CallDetails id={call.documentId} onOpen={onOpen}/> : <small className="cc-muted">No saved transcript.</small>}
    </article>;
  }
  const pending = queue?.calls.filter(call=>!call.reviewed) || [];
  const reviewed = queue?.calls.filter(call=>call.reviewed) || [];
  return <section aria-label="Missed call review" className="cc-call-review">
    <h4>Calls to review</h4><small className="cc-muted">Last 7 days</small>
    {error && <p role="alert">{error} <button type="button" onClick={()=>setReload(n=>n+1)}>Refresh</button></p>}
    {!queue && !error && <p role="status">Loading calls…</p>}
    {queue && <>{!queue.canReview && <p className="cc-muted">Saving review status is unavailable.</p>}
      {pending.length ? card(pending[0]) : <p>You’re caught up.</p>}
      {pending.length > 1 && <details><summary>{pending.length - 1} more to review</summary>{pending.slice(1).map(card)}</details>}
      {reviewed.length>0 && <details open={openReviewed}><summary>Reviewed ({reviewed.length})</summary>{reviewed.map(card)}</details>}</>}
    <span className="sr-only" role="status">{notice}</span>
  </section>;
}
