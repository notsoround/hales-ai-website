import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AI_FEATURES, scopes, type AiScope, type makeAiSharing } from './accountAiSharing';
import { hasNativeTalkMedia, isNativeIPhone, supportsTalkCamera } from './accountDeviceChoice';
import { accountData } from './accountSession';
import { PilotPrivacy } from './PilotPrivacy';
import './account-ai-controls.css';

type Guard = ReturnType<typeof makeAiSharing>;
const submit = (body: Record<string,unknown>) => accountData<{sharing?:unknown}>(body);

function Review({guard,scope}:{guard:Guard;scope:AiScope}) {
  const details = AI_FEATURES[scope];
  const dialog = useRef<HTMLDialogElement>(null);
  const [error,setError] = useState('');
  const [remember,setRemember] = useState(false);
  const voice = scope === 'voice';
  const readReceipt = scope === 'receipts' && guard.reviewingReceipt();
  const offerRemember = (voice && guard.canRememberTalk) || guard.canRememberAnalysis(scope);
  const pending = guard.pending(scope);
  const extending = guard.allowed(scope);
  const start = guard.startsOnApproval(scope);
  const camera = scope==='camera';
  const persistentLabel=start ? (camera?'Always allow & share':'Always allow & start')
    : readReceipt ? 'Always allow & read' : 'Always allow';
  const keep = () => {
    try { guard.allowOnDevice(scope); }
    catch {
      setError('Couldn’t save this choice. Check browser storage or allow for this tab.');
      dialog.current?.querySelector('.cc-ai-content')?.scrollTo(0,0);
    }
  };
  useLayoutEffect(() => {
    const sheet = dialog.current!;
    // Android's keyboard can shrink and pan the visual viewport without
    // resizing the document. Anchor the whole sheet to the visible space.
    const viewport = window.visualViewport;
    function fit() {
      if (!viewport) return;
      sheet.style.setProperty('--sheet-height', viewport.height+'px');
      sheet.style.setProperty('--sheet-width', viewport.width+'px');
      sheet.style.top = (viewport.offsetTop + viewport.height/2)+'px';
      sheet.style.left = (viewport.offsetLeft + viewport.width/2)+'px';
    }
    fit();
    sheet.showModal();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      sheet.close();
    };
  },[]);
  const allow = async () => {
    setError('');
    try { await guard.decide(scope,true,submit,remember); }
    catch {
      setError(remember ? 'Couldn’t save this choice here. Uncheck Remember to allow it for this tab only.'
        : 'Cupcake couldn’t verify permission. Sharing stays off. Try again later or continue manually.');
      dialog.current?.querySelector('.cc-ai-content')?.scrollTo(0,0);
    }
  };
  return createPortal(
    <dialog className="cc-ai-sheet" ref={dialog} aria-labelledby="cc-ai-title" aria-describedby="cc-ai-details"
      onCancel={event=>{event.preventDefault();guard.dismiss();}}>
      <div className="cc-ai-content" tabIndex={0} role="region" aria-label="Sharing details">
        <p className="cc-ai-eyebrow">{voice?'Talk permission':camera?'Camera permission':'Optional AI sharing'}</p>
        <h2 id="cc-ai-title">{details.label}</h2>
        {error && <p role="alert">{error}</p>}
        <div id="cc-ai-details">
          {voice ? <p>Daily and Vapi carry your audio. Speech services and xAI help your coach respond. Relevant health, spending and account history may be included. Cupcake can save transcripts and notes.</p>
            : camera ? <p>Share selected frames with OpenRouter and OpenAI. Vapi and xAI receive descriptions. You choose when to start sharing.</p>
            : <p>{details.provider}</p>}
          {guard.canKeepDeviceChoice && !remember && <div className="cc-ai-device">
            <button type="button" disabled={pending} onClick={keep}>{persistentLabel}</button>
            <p>For this account on this device, even after signing back in. Change it in Settings → AI sharing.</p>
          </div>}
          {(voice || camera) && <p>{start && !remember ? camera ? '“Always allow & share” starts sharing for this call. Temporary access requires another tap.' : '“Always allow & start” uses your voice allowance now. Temporary access requires another tap.' :
            'This choice won’t start your microphone or camera.'} Your device may still ask for access.</p>}
          <details className="cc-ai-explain">
            <summary>Who receives what?</summary>
            <p>{details.provider}</p>
            {details.provider.includes('OpenRouter') && <p>OpenRouter can route the request to a provider hosting the model.</p>}
            <p>{details.details}</p>
            {voice && <p>This choice controls permission only. Talk can use relevant history from your account. Camera is separate.</p>}
            {readReceipt && <p>Allowing access reads this selected receipt now. You can also keep it saved for later.</p>}
            {!voice && !camera && !readReceipt && <p>Repeat your action when ready. You can still log manually.</p>}
          </details>
          {!extending && offerRemember && <label className="cc-ai-remember">
            <input type="checkbox" checked={remember} onChange={e=>{setRemember(e.target.checked);setError('');}}/>
            {voice ? <span><strong>Remember Talk for 4 hours</strong><br/>Temporary access across tabs and reloads.</span>
              : <span><strong>Remember on this device</strong><br/>Only until sign-out.</span>}
          </label>}
          {!extending && <p>{remember ? voice ? 'Temporary sharing lasts up to 4 hours.' : 'This temporary choice lasts until sign-out.'
            : <>Tab access ends on reload or after {guard.hours} hours.</>}</p>}
        </div>
        <PilotPrivacy/>
      </div>
      <div className="cc-ai-actions">
        <button type="button" onClick={()=>guard.dismiss()}>{extending?'Cancel':'Keep off'}</button>
        {!extending && <button type="button" disabled={pending} onClick={()=>void allow()}>{pending?'Checking…':readReceipt?'Allow and read':remember?voice?'Allow for 4 hours':'Allow and remember':'Allow for this tab'}</button>}
      </div>
    </dialog>, document.body);
}

export function AccountAiReview({guard}:{guard:Guard}) {
  useSyncExternalStore(guard.subscribe,guard.snapshot);
  useLayoutEffect(() => {
    window.addEventListener('storage',guard.onStorage);
    window.addEventListener('pageshow',guard.recheck);
    document.addEventListener('visibilitychange',guard.recheck);
    return () => {
      window.removeEventListener('storage',guard.onStorage);
      window.removeEventListener('pageshow',guard.recheck);
      document.removeEventListener('visibilitychange',guard.recheck);
    };
  },[guard]);
  const scope = guard.prompt();
  return scope ? <Review key={scope} guard={guard} scope={scope}/> : null;
}

function Choice({guard,scope}:{guard:Guard;scope:AiScope}) {
  const failed=guard.withdrawalFailed(scope);
  const waiting=scope==='camera' && guard.cameraAwaitingVoice();
  const enabled=guard.allowed(scope) || waiting, pending=guard.pending(scope);
  const until=scope==='voice' && guard.rememberedUntil();
  const status=waiting ? 'Remembered · Talk off' : guard.keptOnDevice(scope) ? 'Always allowed on this device' : guard.rememberedAnalysis(scope) ? 'On in this browser until sign-out' : until ? 'On in this browser until '+new Date(until).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})
    : enabled?'On in this tab':'Off';
  const stop = async () => {
    try { await guard.decide(scope,false,submit); }
    catch { /* Keep retry available even when Settings is closed and reopened. */ }
  };
  return <div className="cc-ai-choice">
    <div><strong>{AI_FEATURES[scope].label}</strong><span>{status}</span></div>
    <button className="cc-secondary" type="button" disabled={pending}
      aria-label={(failed?'Retry withdrawal for ':enabled?'Turn off ':'Review ')+AI_FEATURES[scope].label}
      onClick={()=>enabled||failed ? void stop() : guard.review(scope)}>
      {pending?'Checking…':failed?'Retry':enabled?'Turn off':'Review'}
    </button>
    {guard.canKeepDeviceChoice && enabled && !waiting && !guard.keptOnDevice(scope) && <button className="cc-secondary cc-keep" type="button"
      disabled={pending} aria-label={'Remember '+AI_FEATURES[scope].label+' until turned off'} onClick={()=>guard.review(scope)}>Remember until turned off</button>}
    {failed && <p role="alert">Off in this tab. Cupcake couldn’t confirm withdrawal. Please retry before reloading.</p>}
  </div>;
}

export function AccountAiControls({guard}:{guard:Guard}) {
  useSyncExternalStore(guard.subscribe,guard.snapshot);
  return <section aria-label="AI sharing choices">
    <p>Choose each feature separately. {guard.canKeepDeviceChoice ? 'Always allow remembers this choice for the same account in this browser until you turn it off, clear storage or the sharing notice changes.' : 'Permissions end on reload, sign-out or after 8 hours.'} Turning off Talk also stops camera sharing.</p>
    <p>Remembered permissions are separate from saved conversations. Signing in never starts recording.</p>
    {isNativeIPhone() && !hasNativeTalkMedia() && <p>This iPhone version may ask for microphone access again. Camera during Talk is unavailable in this build.</p>}
    {hasNativeTalkMedia() && <p>To reuse iOS permissions, open Health → Camera and microphone → Reuse approved access in Cupcake.</p>}
    <p>Turning sharing off stops new requests here. Requests already sent may finish. Use deletion help for existing copies.</p>
    {scopes.filter(scope=>scope!=='camera'||supportsTalkCamera()).map(scope=><Choice key={scope} guard={guard} scope={scope}/>)}
  </section>;
}
