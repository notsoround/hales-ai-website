import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Keyboard, Mic, X } from 'lucide-react';
import { openQuickLog } from './quickLog';
import { SignalSheet } from './SignalSheet';
import { sessionSnapshot } from './accountSession';
import { checkWidgetProof, consumeWidgetTap, pairingTimeLeft, type NoteTap } from './widgetProof';

const retry = 'To link, tap Quick note on your Home screen widget again.';

export function NoteShortcut({fragment, dismiss}:{fragment:string;dismiss:()=>void}) {
  const [proof,setProof]=useState<NoteTap|null>();
  const [expanded,setExpanded]=useState(false);
  const [pending,setPending]=useState(false);
  const [code,setCode]=useState('');
  const [error,setError]=useState('');
  const [generation]=useState(()=>sessionSnapshot().generation);
  const attempts=useRef(0);
  const phase=useRef<'checking'|'idle'|'linking'|'closed'>('checking');

  useEffect(()=>{
    let active=true;
    phase.current='checking';
    const current=()=>active && phase.current!=='closed' && sessionSnapshot().generation===generation;
    const leave=()=>{active=false;phase.current='closed';dismiss();};
    const visibility=()=>{
      if (!current()) return leave();
      if (!document.hidden) return;
      // The code lives in another app. Only the idle prompt may survive a switch.
      if (phase.current!=='idle') return leave();
      setCode('');
    };
    window.addEventListener('popstate',leave);
    window.addEventListener('pagehide',leave);
    document.addEventListener('visibilitychange',visibility);
    void (async()=>{
      const tap=await checkWidgetProof(fragment);
      if (!current()) return;
      const mode=tap ? await consumeWidgetTap(tap,current) : 'manual';
      if (!current() || document.hidden) return;
      const trigger=document.querySelector<HTMLButtonElement>('.cc-header-note');
      if (mode==='record' && trigger && !trigger.disabled && document.hasFocus() &&
          !document.querySelector('dialog[open],textarea:focus,input:focus')) {
        phase.current='closed';
        dismiss();
        openQuickLog(trigger,{},'note');
      } else {
        phase.current='idle';
        setProof(mode==='link'?tap:null);
      }
    })();
    return ()=>{
      active=false;
      phase.current='closed';
      window.removeEventListener('popstate',leave);
      window.removeEventListener('pagehide',leave);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[fragment,dismiss,generation]);

  useEffect(()=>{
    if (!proof) return;
    const expire=()=>{
      if (phase.current==='idle' && !pairingTimeLeft(proof)) {
        setProof(null); setCode(''); setError(expanded ? 'Pairing timed out. '+retry : '');
      }
    };
    const timer=window.setTimeout(expire,pairingTimeLeft(proof));
    document.addEventListener('visibilitychange',expire);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',expire);
    };
  },[proof,expanded]);

  function cancel() { phase.current='closed';dismiss(); }
  async function start(event:React.MouseEvent, action:'record'|'type'|'link') {
    const current=()=>!document.hidden && document.hasFocus() && generation===sessionSnapshot().generation;
    if (phase.current!=='idle' || !event.isTrusted || !current()) return;
    if (action==='link') {
      if (!proof || !expanded) return;
      if (proof.code!==code) {
        setCode('');
        if (++attempts.current>=3) { setProof(null); setError(retry); }
        else setError('Check Quick note pairing code in the Cupcake Widget app.');
        return;
      }
      phase.current='linking';
      setPending(true);
      const linking=()=>phase.current==='linking' && current();
      const result=await consumeWidgetTap(proof,linking,code);
      if (phase.current!=='linking') return;
      phase.current='idle';
      setPending(false);
      setCode('');
      if (result!=='record') { setProof(null); setError(retry); return; }
    }
    const trigger=document.querySelector<HTMLButtonElement>('.cc-header-note');
    if (!trigger || trigger.disabled || !trigger.isConnected || !current()) return;
    cancel();
    openQuickLog(trigger,{},action==='type'?'type':'note');
  }
  if (proof===undefined) return null;
  return <SignalSheet open label="Quick note" onClose={cancel}>
    <div className="cc-quick-capture cc-note-widget">
      <header><h2>Quick note</h2><button type="button" aria-label="Close quick note" onClick={cancel}><X size={19}/></button></header>
      {proof && <p>Record or type a note without a code.</p>}
      <button type="button" className="cc-primary" disabled={pending} onClick={e=>void start(e,'record')}>
        <Mic size={17} aria-hidden="true"/>{proof?'Record once':'Start recording'}</button>
      <button type="button" className="cc-secondary" disabled={pending} onClick={e=>void start(e,'type')}>
        <Keyboard size={18} aria-hidden="true"/>Type instead</button>
      {proof && <>
        <button type="button" className="cc-note-setup" disabled={pending} aria-expanded={expanded} aria-controls="cc-note-pair"
          onClick={()=>{setExpanded(!expanded);setCode('');setError('');}}>
          Set up one-tap recording <ChevronDown size={18} aria-hidden="true"/>
        </button>
        <div id="cc-note-pair" hidden={!expanded}>
          {expanded && <>
            <ol>
              <li>Swipe up on your Home screen and open the <strong>Cupcake Widget</strong> app.</li>
              <li>Scroll below <strong>Clock score</strong> and tap <strong>Quick note pairing code</strong>.</li>
              <li>Return to <strong>Cupcake</strong> and enter the six digits.</li>
            </ol>
            <input type="text" inputMode="numeric" autoComplete="off" maxLength={6} disabled={pending} aria-label="Widget pairing code"
              value={code} placeholder="6-digit code" onChange={e=>{ setCode(e.target.value.replace(/\D/g,''));setError(''); }}/>
            <p>Linking starts the mic now and on future Quick note taps from this widget.</p>
            <button type="button" className="cc-primary" disabled={pending || code.length!==6} onClick={e=>void start(e,'link')}>
              {pending?'Linking…':'Link & record'}</button>
          </>}
        </div>
      </>}
      {error && <small role="alert">{error}</small>}
    </div>
  </SignalSheet>;
}
