import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AI_FEATURES, scopes, type AiScope, type makeAiSharing } from './accountAiSharing';
import { isNativeIPhone } from './accountDeviceChoice';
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
        <p className="cc-ai-eyebrow">Optional AI sharing</p>
        <h2 id="cc-ai-title">{details.label}</h2>
        {error && <p role="alert">{error}</p>}
        {offerRemember && <label className="cc-ai-remember">
          <input type="checkbox" checked={remember} onChange={e=>{setRemember(e.target.checked);setError('');}}/>
          {voice ? <span><strong>Remember Talk for 4 hours</strong><br/>Use this account’s choice across tabs and reloads in this browser.</span>
            : <span><strong>Remember on this device</strong><br/>For this feature and account in this browser until you sign out or turn it off in Settings.</span>}
        </label>}
        <div id="cc-ai-details">
          <h3>Who receives your data</h3>
          <p>{details.provider}</p>
          {details.provider.includes('OpenRouter') && <p>OpenRouter can route the request to a provider hosting the model.</p>}
          <h3>What they use</h3>
          <p>{details.details}</p>
          <p>{remember ? voice ? 'Talk stays on for up to 4 hours across reloads.' : 'This choice stays on across reloads.'
            : <>Sharing ends on reload or after {guard.hours} hours.</>} Turn it off in <strong>Settings → AI sharing</strong> or sign out.</p>
          {voice ? <p>Allowing sharing won’t start a call. Your microphone and camera each need separate permission. You can always type instead.</p>
            : readReceipt ? <p>Allow sharing to read the selected receipt now. If you keep it off, your photo stays saved and you can read it later.</p>
            : <p>You can still type notes, review your history and log manually. Allowing sharing won’t resend anything. Repeat your action when ready.</p>}
        </div>
        <PilotPrivacy/>
      </div>
      <div className="cc-ai-actions">
        <button type="button" onClick={()=>guard.dismiss()}>Keep off</button>
        <button type="button" disabled={pending} onClick={()=>void allow()}>{pending?'Checking…':readReceipt?'Allow and read':remember?voice?'Allow for 4 hours':'Allow and remember':'Allow for this tab'}</button>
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
  const enabled=guard.allowed(scope), pending=guard.pending(scope);
  const until=scope==='voice' && guard.rememberedUntil();
  const status=guard.rememberedAnalysis(scope) ? 'On in this browser until sign-out' : until ? 'On in this browser until '+new Date(until).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})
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
    {failed && <p role="alert">Off in this tab. Cupcake couldn’t confirm withdrawal. Please retry before reloading.</p>}
  </div>;
}

export function AccountAiControls({guard}:{guard:Guard}) {
  useSyncExternalStore(guard.subscribe,guard.snapshot);
  return <section aria-label="AI sharing choices">
    <p>Choose each feature separately. {guard.canRememberTalk ? 'Remembered analysis choices last in this browser until sign-out. Talk can be remembered for 4 hours. Other permissions end on reload or after 4 hours.' : 'Permissions end on reload, sign-out or after 8 hours.'} Turning off Talk also stops camera sharing. Phone check-ins have separate controls.</p>
    <p>Turning sharing off stops new requests here. Requests already sent may finish. Use deletion help for existing copies.</p>
    {scopes.filter(scope=>scope!=='camera'||!isNativeIPhone()).map(scope=><Choice key={scope} guard={guard} scope={scope}/>)}
  </section>;
}
