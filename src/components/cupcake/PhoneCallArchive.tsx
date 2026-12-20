import { useCallback, useEffect, useRef, useState } from 'react';
import { libraryRequest, type Conversation } from './library';
import { HelpCircle, FileX, Hourglass, PhoneCall, PhoneMissed, Voicemail } from 'lucide-react';
import { pendingPhoneResultId, clearPendingPhoneResult, callDuration, callOutcome, callOutcomeDetail, callOutcomeLabels, callSummaryState, savedCallRecap, type CallOutcome } from './phoneCallHistory';
import { ReadAloudButton } from './ReadAloudButton';
import { useLab } from './labsFlags';
import { ACCOUNT_SESSIONS } from './accountMode';
import MissedCallReview from './MissedCallReview';
import JournalReview from './JournalReview';
import { parseJournalCard } from './journalCard';
import PhoneActivityReview from './PhoneActivityReview';
import VoiceSaveCards from './VoiceSaveCards';
import { phoneTranscriptForCards } from './assistantActionsModel';

type CallPage = { documents: Conversation[]; browseTotal: number; nextCursor?: string };
const central = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});
function when(call: Conversation) {
  const time = Date.parse(call.provenance?.occurredAt || call.createdAt);
  return Number.isFinite(time) ? central.format(time) : 'Date unavailable';
}

const outcomeIcons: Record<CallOutcome, typeof PhoneCall> = { answered: PhoneCall, voicemail: Voicemail, 'no-message': PhoneMissed, unclear: HelpCircle };
/** The call whose transcript is open, kept in the address so it can be linked and restored with Back. */
function linkedCall() {
  const id = new URLSearchParams(location.search).get('call') || '';
  return /^[\w.:-]{1,120}$/.test(id) ? id : undefined;
}

function linkedCallReview() {
  const review = new URLSearchParams(location.search).get('callReview');
  return review === 'pending' || review === 'reviewed' ? review : null;
}

export default function PhoneCallArchive({ onOpenDocument }: { onOpenDocument: (id: string) => void }) {
  const readFilter = () => new URLSearchParams(location.search).get('callFilter') === 'missed';
  const [missed, setMissed] = useState(readFilter);
  const [callReview, setCallReview] = useState(linkedCallReview);
  const [calls, setCalls] = useState<Conversation[]>([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<Conversation>();
  const [detailError, setDetailError] = useState('');
  const pageRequest = useRef(0), detailRequest = useRef(0);
  const reviewLab = useLab('missed-call-review');
  const reviewEnabled = missed && (reviewLab || (ACCOUNT_SESSIONS && callReview !== null));
  const [showArchive, setShowArchive] = useState(false);
  const voiceCards = useLab('voice-save-cards');

  const loadPage = useCallback(async (next?: string) => {
    const seq = ++pageRequest.current;
    setLoading(true); setError('');
    try {
      const page = await libraryRequest<CallPage>({ action: 'list', sourceFilter: missed ? 'missed-phone-calls' : 'phone-calls', ...(next ? { cursor: next } : {}) });
      if (seq !== pageRequest.current) return;
      setCalls(previous => next ? [...new Map([...previous, ...page.documents].map(row => [row.id, row])).values()] : page.documents);
      setCursor(page.nextCursor || undefined); setTotal(page.browseTotal);
    } catch {
      if (seq === pageRequest.current) setError('Phone history could not load.');
    } finally {
      if (seq === pageRequest.current) setLoading(false);
    }
  }, [missed]);

  useEffect(() => {
    const restore = () => {
      setMissed(new URLSearchParams(location.search).get('callFilter') === 'missed');
      setCallReview(linkedCallReview());
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  function showMissed(next: boolean) {
    if (next === missed) return;
    const url = new URL(location.href);
    if (next) url.searchParams.set('callFilter', 'missed');
    else {
      url.searchParams.delete('callFilter');
      url.searchParams.delete('callReview');
      setCallReview(null);
    }
    history.pushState({ scroll: window.scrollY }, '', url);
    setMissed(next);
  }

  useEffect(() => {
    setCalls([]); setCursor(undefined); setSelected(undefined); setDetail(undefined);
    void loadPage();
    return () => { pageRequest.current++; detailRequest.current++; };
  }, [loadPage]);

  async function open(id?: string) {
    const seq = ++detailRequest.current;
    setSelected(id); setDetail(undefined); setDetailError('');
    if (!id) return;
    try {
      const data = await libraryRequest<{document: Conversation}>({action:'fetch', id});
      if (seq === detailRequest.current && data.document.id === id) setDetail(data.document);
    } catch {
      if (seq === detailRequest.current) setDetailError('The recap could not load.');
    }
  }

  const updateJournal = useCallback((doc: Conversation) => {
    setDetail(old => old?.id === doc.id && old.sourceVersion === doc.sourceVersion ? doc : old);
    setCalls(list => list.map(row => row.id === doc.id && row.sourceVersion === doc.sourceVersion
      ? {...row, journalCard:doc.journalCard} : row));
  }, []);
  const openDocument = useRef(onOpenDocument); openDocument.current = onOpenDocument;
  const linked = useRef<string>();
  function openTranscript(id: string) {
    const url = new URL(location.href);
    url.searchParams.set('call', id);
    if (url.href !== location.href) {
      const state = history.state && typeof history.state === 'object' ? history.state : {};
      history.replaceState({ ...state, scroll: window.scrollY }, '');
      history.pushState({ scroll: window.scrollY, callOpened: true }, '', url);
    }
    linked.current = id;
    openDocument.current(id);
  }
  useEffect(() => {
    // A link, a reload or Forward that names a call opens its transcript again, with its recap underneath.
    const restoreCall = () => {
      const target = pendingPhoneResultId();
      if (target) {
        linked.current = undefined;
        // Filter changes re-run this effect after loading the new page.
        if (!missed) void open(target);
        return;
      }
      const id = linkedCall();
      if (id && id !== linked.current) { void open(id); openDocument.current(id); }
      linked.current = id;
    };
    restoreCall();
    window.addEventListener('popstate', restoreCall);
    return () => { linked.current = undefined; window.removeEventListener('popstate', restoreCall); };
  }, [missed]);

  const recapPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (detail && pendingPhoneResultId() === detail.id) {
      recapPanel.current?.focus({preventScroll:true});
      recapPanel.current?.scrollIntoView({block:'start'});
    }
  }, [detail]);
  // The bell may point beyond the first page of history.
  const pinned = selected && pendingPhoneResultId() === selected;
  const rows = pinned && detail && detail.id === selected
    ? [detail, ...calls.filter(c => c.id !== detail.id)] : calls;
  return <section className="cc-card cc-call-archive" aria-label="Saved phone calls">
    <div className="cc-heading-row"><h3>Phone calls</h3>
      <div role="group" className="cc-call-history-filter" aria-label="Call history filter">
        <button type="button" className="cc-text-button" aria-pressed={!missed} onClick={() => showMissed(false)}>All calls</button>
        <button type="button" className="cc-text-button" aria-pressed={missed} onClick={() => showMissed(true)}>Missed calls</button>
      </div>
    </div>
    {reviewEnabled && <><MissedCallReview onOpen={openTranscript} openReviewed={callReview === 'reviewed'}/><button type="button" className="cc-text-button" aria-expanded={showArchive} onClick={()=>setShowArchive(value=>!value)}>All missed call records</button></>}
    <div hidden={reviewEnabled && !showArchive}>
    {rows.length > 0 && <p className="cc-muted cc-small">{rows.length} of {Math.max(rows.length,total)} {missed ? 'confirmed missed calls with records' : 'saved calls'} · Central time</p>}
    {pinned && !detail && !calls.some(c => c.id === selected) &&
      (detailError ? <p role="alert">{detailError} <button type="button" onClick={() => void open(selected)}>Retry recap</button></p>
        : <p role="status">Loading recap…</p>)}
    {rows.map(call => {
      const expanded = selected === call.id;
      const known = detail && expanded ? { ...call, ...detail } : call;
      const outcome = callOutcome(call), OutcomeIcon = outcomeIcons[outcome], outcomeDetail = callOutcomeDetail(call);
      const facts = [when(call), call.provenance?.attribution?.participantIdentity === 'coach' ? 'Coach' : '', callDuration(call)].filter(Boolean);
      const reviewing = ACCOUNT_SESSIONS && parseJournalCard(known.journalCard)?.status === 'review';
      const line = savedCallRecap(known), summaryState = callSummaryState(known);
      const recap = detail && expanded ? savedCallRecap(detail) : '';
      return <div key={call.id}>
        <button type="button" className="cc-library-item cc-call-row" style={{ width: '100%', textAlign: 'left' }} aria-expanded={expanded} onClick={() => { clearPendingPhoneResult(); void open(expanded ? undefined : call.id); }}>
          <span>
            <strong>{call.title?.trim() || 'Phone call'}</strong>
            <small>{facts.join(' · ')}</small>
            {line && <span className="cc-call-row-summary">{line}</span>}
            <span className="cc-call-chips">
              <span className="cc-call-chip" data-outcome={outcome}><OutcomeIcon size={14} aria-hidden="true" />{callOutcomeLabels[outcome]}</span>
              {(summaryState === 'pending' || summaryState === 'none') && <span className="cc-call-chip" data-outcome="summary">{summaryState === 'pending' ? <Hourglass size={14} aria-hidden="true" /> : <FileX size={14} aria-hidden="true" />}{summaryState === 'pending' ? 'Summary pending' : 'No summary saved'}</span>}
              {outcomeDetail && <span className="cc-call-reason">{outcomeDetail}</span>}
            </span>
          </span>
          <span className="cc-call-row-action">{expanded ? 'Close' : reviewing ? 'Review' : 'Recap'}</span>
        </button>
        {expanded && <section ref={recapPanel} tabIndex={-1} aria-label="Call recap" className="cc-card cc-recap-panel">
          {detail ? <>
            {ACCOUNT_SESSIONS && (detail.journalCard !== undefined
              ? <JournalReview key={detail.id} call={detail} onChange={updateJournal}/>
              : detail.phoneActivity && <PhoneActivityReview key={'activity-' + detail.id} call={detail} onJournal={updateJournal} />)}
            <h4>Call summary</h4>
            <p>{recap || (callSummaryState(detail) === 'pending' ? 'The summary for this call is not ready yet.' : 'This call has no saved summary.')}</p>
            {recap && <ReadAloudButton key={call.id} text={recap} label="Listen to recap" deviceOnly />}
            {voiceCards && detail.journalCard === undefined && !detail.phoneActivity && detail.provenance?.eventType !== 'phone.call_memory.finalized.v3' && call.provenance?.attribution?.participantIdentity !== 'coach' && (() => {
              const spoken = phoneTranscriptForCards(detail.transcript || detail.text || '');
              return spoken ? <VoiceSaveCards key={call.id} sessionId={`phone-${call.id}`} transcriptText={spoken} recordedAt={detail.provenance?.occurredAt || null} /> : null;
            })()}
            <button type="button" className="cc-text-button" onClick={() => openTranscript(call.id)}>
              {call.sourceApp === 'Cupcake phone transcript' ? 'Open full transcript' : 'Open original record'}
            </button>
          </> : detailError ? <p role="alert">{detailError} <button type="button" onClick={() => void open(call.id)}>Retry recap</button></p>
          : <p role="status">Loading recap…</p>}
        </section>}
      </div>;
    })}
    {!loading && !error && !rows.length && !pinned && <p>{missed ? 'No confirmed missed calls have a saved recap or transcript here.' : 'No saved phone calls in your account.'}</p>}
    {loading && <p role="status">Loading calls…</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && (error || cursor) && <button type="button" className="cc-secondary" onClick={() => void loadPage(cursor)}>{error ? 'Retry calls' : 'Earlier calls'}</button>}
    </div>
  </section>;
}
