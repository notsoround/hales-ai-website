import { Mic, Square, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dayLabel, nutritionDay } from './nutritionModel';
import { ClockLogReview } from './ClockLogReview';
import { QuickLogReview } from './QuickLogReview';
import { SignalSheet } from './SignalSheet';
import { aiSharing } from './accountMode';
import { sessionSnapshot } from './accountSession';
import { useQuietDuringDictation } from './feedback';
import { useScreenAwake } from './nativeFeel';
import { bindQuickLog, type QuickLogContext } from './quickLog';
import { speechDictationSupported, startDictation, type DictationSession } from './speechDictation';
import { forgetWidget, widgetLinked } from './widgetProof';
import './quick-log-capture.css';

type Request = { startedAt: number; id: string; context: QuickLogContext; held: boolean; note: boolean; appending?: boolean };
type Phase = 'ready' | 'starting' | 'listening' | 'stopping';
type Capture = { session?: DictationSession; timeout?: number; stop: () => void };

function micError(code: string) {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Allow microphone access to dictate, or type below.';
  if (code === 'network') return 'Dictation lost its connection. Check the text or try again.';
  return 'The microphone couldn’t start. Try again or type below.';
}

/** Browser dictation only. Review owns explicit confirmation and any account writes. */
export function QuickLogCapture({ disabled }: { disabled: boolean }) {
  const [request, setRequest] = useState<Request | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [draft, setDraft] = useState('');
  const [partial, setPartial] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [micLocked, setMicLocked] = useState(false);
  const [multi, setMulti] = useState(false);
  const [saved, setSaved] = useState(false);
  const capture = useRef<Capture | null>(null);
  const scroll = useRef<HTMLParagraphElement>(null);
  const recording = phase !== 'ready';
  useQuietDuringDictation(recording);
  useScreenAwake(recording);

  const abort = useCallback(() => {
    const current = capture.current;
    capture.current = null;
    window.clearTimeout(current?.timeout);
    try { current?.session?.abort(); } catch { /* The browser may already have released the mic. */ }
  }, []);
  useLayoutEffect(() => abort, [abort]);
  useEffect(()=>aiSharing?.subscribe(()=>{
    if (aiSharing && !aiSharing.allowed('speech') && capture.current) {
      abort(); setPhase('ready'); setHint('Dictation stopped. Type below to continue.');
    }
  }),[abort]);

  const close = useCallback(() => {
    abort();
    setRequest(null);
    setPhase('ready');
    setDraft('');
    setPartial('');
    setHint('');
    setBusy(false);
    setMicLocked(false);
    setMulti(false);
    setSaved(false);
  }, [abort]);

  const start = useCallback((prefix: string) => {
    if (disabled || capture.current || document.hidden || !sessionSnapshot().identity) return;
    if (aiSharing && !aiSharing.check('speech')) {
      setHint('Type below, or tap the mic again after allowing dictation.'); return;
    }
    const generation = sessionSnapshot().generation;
    const current: Capture = { stop };
    capture.current = current;
    setPhase('starting');
    setPartial('');
    setHint('');
    // Keep the last visible words if a mobile engine ends without finalizing.
    let latest = '';
    const active = () => capture.current === current && generation === sessionSnapshot().generation;
    function finish(message = '') {
      if (!active()) return;
      abort();
      setDraft([prefix.trim(), latest.trim()].filter(Boolean).join(' '));
      setPartial('');
      setPhase('ready');
      setHint(message || (!latest ? 'Didn’t hear anything. Tap the mic to retry or type below.' : ''));
    }
    function stop() {
      if (!active() || current.timeout !== undefined) return;
      setPhase('stopping');
      current.timeout = window.setTimeout(() => finish('Check the last few words before saving.'), 2500);
      try { current.session?.stop(); } catch { finish(); }
    }
    try {
      const session = startDictation({
        onStart: () => { if (active() && current.timeout === undefined) setPhase('listening'); },
        onTranscript: words => {
          if (!active()) return;
          if (current.timeout === undefined) setPhase('listening');
          latest = words || latest;
          setPartial(latest);
        },
        onEnd: words => { if (!latest) latest = words; finish(); },
        onError: code => finish(micError(code)),
      }, undefined, true);
      if (!session) finish(speechDictationSupported() ? micError('start') : '');
      else current.session = session;
    } catch { finish(micError('start')); }
  }, [abort, disabled]);

  useLayoutEffect(() => bindQuickLog((trigger, context, mode) => {
    if (request || !trigger.isConnected || !sessionSnapshot().identity || document.hidden) return;
    trigger.focus({ preventScroll: true });
    setRequest({ id: crypto.randomUUID(), startedAt: Date.now(), context, held: mode === 'hold', note: mode === 'note' });
    if (mode !== 'type' && speechDictationSupported() && (!aiSharing || aiSharing.allowed('speech'))) start('');
    const current = capture.current;
    if (mode !== 'hold') return;
    return cancelled => {
      if (!current || capture.current !== current) return;
      if (cancelled) close();
      else current.stop();
    };
  }), [request, start, close]);

  useEffect(() => {
    if (!request) return;
    const hide = () => { if (document.hidden && capture.current) close(); };
    const leave = () => { if (!busy) close(); };
    window.addEventListener('pagehide', leave);
    window.addEventListener('popstate', leave);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('popstate', leave);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [request, busy, close]);
  useEffect(() => { if (disabled && capture.current) close(); }, [disabled, close]);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [partial]);

  if (!request) return null;
  const { context, held, id } = request;
  const isClock = !!(context.start && context.end);
  const selected = context.day ?? context.start ?? nutritionDay(new Date(request.startedAt));
  const date = !context.day && context.end && context.end !== selected
    ? dayLabel(selected, { month: 'short', day: 'numeric' }) + ' – ' + dayLabel(context.end)
    : dayLabel(selected);
  const Review = isClock ? ClockLogReview : QuickLogReview;
  const title = context.transactionId ? 'Explain charge' : isClock ? 'Clock update' : request.note ? 'Quick note' : 'Quick log';
  const supported = speechDictationSupported();
  const status = phase === 'starting' ? 'Starting mic…' : phase === 'stopping' ? 'Finishing…' : 'Listening';
  const notice = disabled ? 'Voice is in use. Type below or try later.' : !supported ? 'Browser dictation unavailable. Type or use your keyboard mic.' : hint;

  return <SignalSheet open label={title} onClose={() => { if (!busy) close(); }}>
    <div className="cc-quick-capture">
      <header>
        <h2>{title}</h2>
        {!recording && !saved && !multi && !micLocked && !disabled && supported &&
          <button type="button" disabled={busy} className="cc-quick-capture-mic" onClick={() => {
            setRequest({ ...request, held: false, appending: true });
            start(draft);
          }}><Mic size={17} aria-hidden="true"/>{draft.trim() ? 'Add more' : 'Dictate'}</button>}
        <button type="button" disabled={busy} aria-label={saved ? 'Close' : 'Cancel quick log'} onClick={close}>
          <X size={20} aria-hidden="true"/>
        </button>
      </header>
      {recording && <>
        {!request.appending && <p className="cc-quick-capture-date">{date} · Chicago</p>}
        <div className="cc-quick-capture-state" role="status">
          <span aria-hidden="true"><Mic size={20}/></span>
          {status}
          {held && phase === 'listening' && <small>Release to review</small>}
        </div>
        <p className="cc-quick-capture-words" ref={scroll}>{partial || (context.merchant || (isClock ? 'What should change?' : 'What did you do?'))}</p>
        <button type="button" className="cc-secondary" disabled={phase === 'stopping'} onClick={() => capture.current?.stop()}>
          <Square size={14} fill="currentColor" aria-hidden="true"/> Stop &amp; review
        </button>
        <p className="cc-quick-capture-note">No call. Your browser may process speech.</p>
      </>}
      {/* Preserve reviewed date, category and charge while adding more words. */}
      {(!recording || request.appending) && <div hidden={recording}>
        {notice && !saved && <p role="status" className="cc-quick-capture-note">{notice}</p>}
        <Review onMulti={setMulti} requestId={id} startedAt={request.startedAt} context={context} text={draft} onTextChange={setDraft} onClose={close}
          onBusy={(value: boolean) => { setBusy(value); if (value) setMicLocked(true); }} onSaved={() => { setSaved(true); setHint(''); }}/>
        {request.note && !saved && !busy && widgetLinked() && <button type="button" className="cc-text-button cc-note-unlink" onClick={() => {
          setHint(forgetWidget() ? 'One-tap widget recording off.' : 'Couldn’t unlink this widget.');
        }}>Turn off one-tap widget recording</button>}
      </div>}
    </div>
  </SignalSheet>;
}
