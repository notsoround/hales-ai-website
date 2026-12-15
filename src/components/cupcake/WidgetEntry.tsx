import { useEffect, useRef, useState } from 'react';
import { Mic, X } from 'lucide-react';
import { openQuickLog } from './quickLog';
import { SignalSheet } from './SignalSheet';
import { sessionSnapshot } from './accountSession';
import { checkWidgetProof, consumeWidgetTap, type NoteTap } from './widgetProof';

export function NoteShortcut({fragment, dismiss}:{fragment:string;dismiss:()=>void}) {
  const [proof,setProof]=useState<NoteTap|null>();
  const [code,setCode]=useState('');
  const [error,setError]=useState('');
  const [generation]=useState(()=>sessionSnapshot().generation);
  const attempts=useRef(0);
  const done=useRef(false);
  useEffect(()=>{
    let active=true;
    const leave=()=>{active=false;done.current=true;dismiss();};
    const hidden=()=>{if (document.hidden) leave();};
    window.addEventListener('popstate',leave);
    document.addEventListener('visibilitychange',hidden);
    void (async()=>{
      const tap=await checkWidgetProof(fragment);
      if (!active || done.current || sessionSnapshot().generation!==generation) return;
      const mode=tap ? await consumeWidgetTap(tap) : 'manual';
      if (!active || done.current || document.hidden || sessionSnapshot().generation!==generation) return;
      const trigger=document.querySelector<HTMLButtonElement>('.cc-header-note');
      if (mode==='record' && trigger && !trigger.disabled && document.hasFocus() &&
          !document.querySelector('dialog[open],textarea:focus,input:focus')) {
        done.current=true;
        dismiss();
        openQuickLog(trigger,{},'note');
      } else setProof(mode==='link'?tap:null);
    })();
    return ()=>{
      active=false;
      window.removeEventListener('popstate',leave);
      document.removeEventListener('visibilitychange',hidden);
    };
  },[fragment,dismiss,generation]);

  function cancel() { done.current=true;dismiss(); }
  async function start(event:React.MouseEvent, pair:boolean, type=false) {
    if (done.current || !event.isTrusted || document.hidden || generation!==sessionSnapshot().generation) return;
    if (pair && proof) {
      if (proof.code!==code) {
        if (++attempts.current>=3) setProof(null);
        setCode(''); setError('Check the code in Cupcake Quick Actions.');
        return;
      }
      if (await consumeWidgetTap(proof,code)!=='record') {
        setProof(null); setError('Open the widget again to link it.'); return;
      }
    }
    const trigger=document.querySelector<HTMLButtonElement>('.cc-header-note');
    if (!trigger || trigger.disabled || !trigger.isConnected || done.current || document.hidden || generation!==sessionSnapshot().generation) return;
    cancel();
    openQuickLog(trigger,{},type?'type':'note');
  }
  if (proof===undefined) return null;
  return <SignalSheet open label="Quick note" onClose={cancel}>
    <div className="cc-quick-capture cc-note-widget">
      <header><h2>Quick note</h2><button type="button" aria-label="Close quick note" onClick={cancel}><X size={19}/></button></header>
      {proof && <>
        <p>Want one-tap recording? Enter the code from the Cupcake Widget app on this phone. Future widget taps will start the mic.</p>
        <input type="text" inputMode="numeric" autoComplete="off" maxLength={6} aria-label="Widget pairing code"
          value={code} placeholder="6-digit code" onChange={e=>{ setCode(e.target.value.replace(/\D/g,''));setError(''); }}/>
        <button type="button" className="cc-primary" disabled={code.length!==6} onClick={e=>void start(e,true)}>Link &amp; record</button>
      </>}
      {error && <small role="alert">{error}</small>}
      <button type="button" className={proof?'cc-secondary':'cc-primary'} onClick={e=>void start(e,false)}>
        <Mic size={17}/>{proof?'Record once':'Start recording'}</button>
      <button type="button" className="cc-secondary" onClick={e=>void start(e,false,true)}>Type instead</button>
    </div>
  </SignalSheet>;
}
