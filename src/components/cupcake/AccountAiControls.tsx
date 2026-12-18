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
  const pending = guard.pending(scope);
  useLayoutEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    return () => sheet.close();
  },[]);
  const allow = async () => {
    setError('');
    try { await guard.decide(scope,true,submit); }
    catch { setError('Cupcake couldn’t verify permission. Sharing stays off. Try again later or continue manually.'); }
  };
  return createPortal(
    <dialog className="cc-ai-sheet" ref={dialog} aria-labelledby="cc-ai-title" aria-describedby="cc-ai-details"
      onCancel={event=>{event.preventDefault();guard.dismiss();}}>
      <p className="cc-ai-eyebrow">Optional AI sharing</p>
      <h2 id="cc-ai-title">{details.label}</h2>
      <div id="cc-ai-details">
        <h3>Who receives your data</h3>
        <p>{details.provider}</p>
        {details.provider.includes('OpenRouter') && <p>OpenRouter can route the request to a provider hosting the model.</p>}
        <h3>What they use</h3>
        <p>{details.details}</p>
        <p>Permission lasts in this tab until you reload, sign out or reach the time limit of up to {guard.hours} hours. Turn it off sooner under <strong>Settings → AI sharing</strong>.</p>
        <p>You can still type notes, review your history and log manually. Allowing sharing won’t resend anything. Repeat your action when ready.</p>
      </div>
      <PilotPrivacy/>
      {error && <p role="alert">{error}</p>}
      <div className="cc-ai-actions">
        <button type="button" onClick={()=>guard.dismiss()}>Keep off</button>
        <button type="button" disabled={pending} onClick={()=>void allow()}>{pending?'Checking…':'Allow for this tab'}</button>
      </div>
    </dialog>, document.body);
}

export function AccountAiReview({guard}:{guard:Guard}) {
  useSyncExternalStore(guard.subscribe,guard.snapshot);
  useLayoutEffect(() => {
    window.addEventListener('pageshow',guard.recheck);
    document.addEventListener('visibilitychange',guard.recheck);
    return () => {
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
  const stop = async () => {
    try { await guard.decide(scope,false,submit); }
    catch { /* Keep retry available even when Settings is closed and reopened. */ }
  };
  return <div className="cc-ai-choice">
    <div><strong>{AI_FEATURES[scope].label}</strong><span>{enabled?'On in this tab':'Off'}</span></div>
    <button className="cc-secondary" type="button" disabled={pending}
      aria-label={(failed?'Retry withdrawal for ':enabled?'Turn off ':'Review ')+AI_FEATURES[scope].label}
      onClick={()=>enabled||failed ? void stop() : guard.review(scope)}>
      {pending?'Checking…':failed?'Retry':enabled?'Turn off':'Review'}
    </button>
    {failed && <p role="alert">Off in this tab. Cupcake couldn’t confirm withdrawal with the server. Retry when connected.</p>}
  </div>;
}

export function AccountAiControls({guard}:{guard:Guard}) {
  useSyncExternalStore(guard.subscribe,guard.snapshot);
  return <section aria-label="AI sharing choices">
    <p>Choose each feature separately. Permissions apply to this tab and end on reload, sign-out or expiry. Turning off Talk also stops camera sharing. Phone check-ins have separate controls.</p>
    <p>Turning sharing off stops new requests here. Requests already sent may finish. Use deletion help for existing copies.</p>
    {scopes.filter(scope=>scope!=='camera'||!isNativeIPhone()).map(scope=><Choice key={scope} guard={guard} scope={scope}/>)}
  </section>;
}
