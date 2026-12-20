import { PilotPrivacy } from './PilotPrivacy';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Copy, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { detectPlatform } from './accountDeviceChoice';
import { CUPCAKE_ACCOUNT_INSTALL_URL } from './accountInstall';
import './pilot-join.css';
import { accountControl, accountInvitation, acceptAccountInvitation, AccountRequestError, restoreSession, sessionSnapshot, signIn, type AccountIdentity } from './accountSession';
import { FirstVisitSetup } from './FirstVisitSetup';
import { TestFlightHandoff } from './TestFlightHandoff';

type Persona = 'cupcake'|'matthieu';
type Preview = {invitation:{id:string;coach_name:string;email_hint:string;expires_at:number;persona:Persona;self_signup?:boolean};disclosure:{version:string;text:string}};
const validToken = /^ci_[A-Za-z0-9_-]{43}$/;
const message = (reason:unknown) => reason instanceof Error ? reason.message : 'The invitation could not be confirmed.';

function SeparateSignup({token,expires,signOut}:{token:string;expires:number;signOut:()=>void}) {
  const [status,setStatus]=useState<'idle'|'copying'|'copied'|'blocked'|'expired'>('idle');
  const platform=detectPlatform();
  async function copyInvite() {
    if(Date.now()>=expires*1000){setStatus('expired');return;}
    setStatus('copying');
    try {
      // Only this gesture can reproduce the private URL. Never display or persist it.
      await navigator.clipboard.writeText('https://hales.ai'+CUPCAKE_ACCOUNT_INSTALL_URL+'#invite='+token);
      setStatus('copied');
    } catch {setStatus('blocked');}
  }
  return <section className="cc-join-separate" aria-label="Create a separate account">
    <h2>Create a separate account</h2>
    <p>Keep this account open. Copy the invite and use a different email in a private tab.</p>
    <button type="button" className="cc-secondary" onClick={()=>void copyInvite()}
      disabled={status==='copying'||status==='expired'}><Copy size={17} aria-hidden/>Copy private invite</button>
    <div role="status">
      {status==='expired'&&'This invite expired. Ask your coach for a new one.'}
      {status==='blocked'&&'Copy was blocked. Press and hold the original invite in your message and choose Copy link.'}
      {status==='copied'&&'Invite copied. Keep it private.'}
    </div>
    {status!=='expired'&&<p>{platform==='ios'?'In Safari, open a new Private tab.':
      platform==='android'?'In Chrome, tap ⋮ → New Incognito tab.':'Open a new private or Incognito window.'} Paste the link in the address bar.</p>}
    <details>
      <summary>Sign out here instead</summary>
      <p>This signs you out across this browser’s tabs. You’ll need to sign in again to reopen this account.</p>
      <button type="button" className="cc-text-button" onClick={signOut}>Sign out to create a new account</button>
    </details>
  </section>;
}

export function AccountInvitationEntry({token,identity,checking,onClose}:{token:string;identity:AccountIdentity|null;checking:boolean;onClose:()=>void}) {
  const [verified,setVerified]=useState<{token:string;preview:Preview}|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const preview=verified?.token===token?verified.preview:null;
  const [existing,setExisting]=useState(false),[email,setEmail]=useState(''),[name,setName]=useState(''),[password,setPassword]=useState('');
  const [persona,setPersona]=useState<Persona|''>(''),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[complete,setComplete]=useState(false);
  const [createdEmail,setCreatedEmail]=useState<string|null>(null);
  const [recovery,setRecovery]=useState<'unconfirmed'|'full'|'unavailable'|null>(null);
  const [newSession,setNewSession]=useState<number|null>(null);
  const [reveal,setReveal]=useState(false);
  const [switching,setSwitching]=useState<'idle'|'pending'|'unconfirmed'>('idle');
  const [previewAttempt,retryPreview]=useState(0);
  const sessionUnknown=sessionSnapshot().transient;
  const signupError=useRef<HTMLParagraphElement>(null);
  const consentBox=useRef<HTMLInputElement>(null);
  const selfSignup=preview?.invitation.self_signup===true;
  const firstVisit=complete && newSession!==null && newSession===sessionSnapshot().generation
    && !!identity && !!createdEmail && identity.email.trim().toLowerCase()===createdEmail.trim().toLowerCase();
  const finishSignup=async(address:string)=>{
    await signIn(address,password,false);
    setNewSession(sessionSnapshot().generation);
    setComplete(true);
  };
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();},[complete,recovery]);
  useEffect(()=>{
    if(error&&!busy)signupError.current?.focus();
  },[error,busy]);
  useEffect(()=>{
    // A reconnect must not revive a form that may have consumed the invite.
    if(checking||sessionUnknown||switching!=='idle'||createdEmail||complete||recovery)return;
    let alive=true;setLoading(true);setError('');
    if(!validToken.test(token)){setLoading(false);setError('This invitation link is incomplete or invalid. Ask your coach for a new link.');return;}
    void accountInvitation<Preview>('preview',{invite_token:token}).then(value=>{
      if(!value.invitation||typeof value.invitation.coach_name!=='string'||typeof value.invitation.email_hint!=='string'
        ||(value.invitation.self_signup!==undefined && typeof value.invitation.self_signup!=='boolean')
        ||(value.invitation.self_signup===true ? value.invitation.email_hint!=='' : !value.invitation.email_hint)
        ||!Number.isFinite(value.invitation.expires_at)||value.invitation.expires_at<=Date.now()/1000
        ||!['cupcake','matthieu'].includes(value.invitation.persona)||!value.disclosure?.version||!value.disclosure.text)throw Error('The invitation details were not confirmed.');
      if(alive)setVerified({token,preview:value});
    }).catch(reason=>{
      if(!alive)return;
      setVerified(null);
      if(reason instanceof AccountRequestError && ['invitation_unavailable','invitation_limit'].includes(reason.code)){
        setRecovery('unavailable');
      }else setError(message(reason));
    }).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[token,checking,sessionUnknown,switching,createdEmail,complete,recovery,previewAttempt]);
  const submit=async(event:React.FormEvent)=>{
    event.preventDefault();
    if(busy||checking||sessionSnapshot().transient||loading||!preview||!consent)return;
    // Shared links only create new accounts. Never connect the current session.
    if(selfSignup&&(identity||existing||sessionSnapshot().identity))return;
    const preset=selfSignup?preview.invitation.persona:persona;
    if(!preset)return;
    setBusy(true);setError('');
    const confirmation={invite_token:token,persona:preset,disclosure_version:preview.disclosure.version,disclosure_accepted:true};
    try {
      if(identity){await acceptAccountInvitation(confirmation);setComplete(true);}
      else if(existing){await signIn(email,password,false);}
      else {
        const result=await accountInvitation<{relationship:{id:string;status:string}}>('redeem',{...confirmation,email,name,password});
        if(!result.relationship?.id||result.relationship.status!=='active')throw Error('The account connection was not confirmed.');
        // Redemption has succeeded even if the following sign-in fails. Never
        // offer to consume this one-time invitation again on a sign-in retry.
        setCreatedEmail(email);
        await finishSignup(email);
      }
    }catch(reason){
      const code=reason instanceof AccountRequestError?reason.code:'';
      if(code==='invitation_redeem_unconfirmed'){
        setVerified(null);
        setRecovery('unconfirmed');
      }else if(selfSignup&&(code==='invitation_conflict'||code==='invitation_sign_in_required')){
        setError('Couldn’t create this account. If you already use Cupcake, sign in separately.');
      }else if(selfSignup&&(code==='invitation_unavailable'||code==='invitation_limit')){
        setVerified(null);
        setRecovery('full');
      }else{
        if(code==='invitation_sign_in_required')setExisting(true);
        setError(message(reason));
      }
    }finally{setBusy(false);setPassword('');setReveal(false);}
  };
  const retryCreatedSignIn=async(event:React.FormEvent)=>{
    event.preventDefault();if(busy||!createdEmail)return;setBusy(true);setError('');
    try{await finishSignup(createdEmail);}
    catch(reason){setError(message(reason));}
    finally{setBusy(false);setPassword('');}
  };
  const signOut=async()=>{
    if(!identity||sessionSnapshot().identity!==identity||checking||busy)return;
    // Local identity disappears before the server answers. Do not show a fresh
    // signup form until the previous browser session is confirmed closed.
    setSwitching('pending');setError('');setVerified(null);
    setPassword('');setEmail('');setName('');setConsent(false);setReveal(false);setExisting(false);setPersona('');
    try{await accountControl('sign-out',{});setSwitching('idle');}
    catch{setSwitching('unconfirmed');}
  };
  const checkSession=async()=>{
    setSwitching('pending');
    await restoreSession();
    setSwitching(sessionSnapshot().transient?'unconfirmed':'idle');
  };
  if(switching!=='idle')return <main className="cc-app cc-account-gate" data-appearance="caribbean">
    <section className="cc-unlock cc-invitation-entry">
      {switching==='pending'?<p role="status">Checking your session…</p>:<>
        <p role="alert">Cupcake couldn’t confirm sign-out. Check your session before creating another account.</p>
        <button type="button" className="cc-primary" onClick={()=>void checkSession()}>Check session</button>
        <button type="button" className="cc-text-button" onClick={onClose}>Leave invitation</button>
      </>}
    </section>
  </main>;
  // A failed session read cannot tell us whether this is a shared browser.
  // Keep the invite in memory while checking again, without asking for a password.
  if(sessionUnknown&&!recovery&&!complete&&!createdEmail)return <main className="cc-app cc-account-gate" data-appearance="caribbean">
    <section className="cc-unlock cc-invitation-entry">
      <p role="alert">Cupcake couldn’t check whether you’re already signed in. Your invitation is still here.</p>
      <button type="button" className="cc-primary" onClick={()=>void restoreSession()}>Check session again</button>
      <button type="button" className="cc-text-button" onClick={onClose}>Leave invitation</button>
    </section>
  </main>;
  if(recovery){
    const title=recovery==='unconfirmed'?'Cupcake couldn’t confirm signup':
      recovery==='full'?'This link can’t accept more signups':'This invitation is unavailable';
    return <main className="cc-app cc-account-gate" data-appearance="caribbean">
      <section className="cc-unlock cc-invitation-entry" aria-label="Cupcake signup">
        <h1 ref={heading} tabIndex={-1} aria-describedby="cc-signup-help">{title}</h1>
        <p id="cc-signup-help">{identity?'You’re signed in. You can return to your account.':
          recovery==='unconfirmed'?'Your account may already exist. Sign in with the email and password you just chose.':
          'If you submitted your details, try signing in with the email and password you chose. Otherwise, ask your coach for a new invitation.'}</p>
        <button type="button" className="cc-primary" disabled={busy||checking} onClick={onClose}>
          {identity?'Open my Cupcake':'Go to Cupcake sign-in'}
        </button>
      </section>
    </main>;
  }
  if(firstVisit){
    return <FirstVisitSetup key={newSession} generation={newSession} name={identity.name}
      preset={persona || preview?.invitation.persona || 'cupcake'} onDone={onClose}/>;
  }
  if(preview&&selfSignup&&!complete&&!createdEmail){
    const {coach_name:coach,persona:preset,expires_at:expires}=preview.invitation;
    const guide=preset==='cupcake'?'Cupcake':'Matthieu';
    const portrait=preset==='cupcake'?'cupcake-warmup-v1':'matthieu-coach';
    const remaining=Math.max(0,12-password.length);
    const missing=!name.trim()?'Enter your name.':!email?'Enter your email.':
      remaining?'Use a password with at least 12 characters.':!consent?'Review the pilot disclosure and check the 18+ box to continue.':'';
    return <main className="cc-app cc-account-gate" data-appearance={preset==='cupcake'?'caribbean':'rose'}>
      <section className="cc-unlock cc-invitation-entry cc-join" aria-label="Free Cupcake invitation">
        <header>
          <div>
            <span className="cc-eyebrow">Private invite · 18+</span>
            <h1 ref={heading} tabIndex={-1}>Join Cupcake</h1>
            <p>Free pilot. No card needed.</p>
          </div>
          <div className="cc-join-portrait"><img src={'/cupcake-setup/'+portrait+'.webp'} alt="" /></div>
        </header>
        {!checking&&!identity && <p className="cc-join-line">{preset==='cupcake'
          ? '“I’m Cupcake. Big fan of you. Deeply suspicious of ‘I’ll start Monday.’”'
          : '“I’m Matthieu. Give me one honest minute. We’ll make it count.”'}</p>}
        {checking||loading?<p role="status">Checking invitation…</p>:identity ? <>
          <p className="cc-join-line">You’re already signed in. This invite is for new accounts. Your account hasn’t changed.</p>
          <button type="button" className="cc-primary" disabled={busy} onClick={onClose}>Open my Cupcake</button>
          <SeparateSignup key={identity.account_id} token={token} expires={expires} signOut={()=>void signOut()}/>
        </> : <TestFlightHandoff token={token} expiresAt={expires}
          eligible={!checking && !loading && !busy && !error && !existing && !sessionSnapshot().identity && !sessionSnapshot().transient}>
          <form onSubmit={event=>void submit(event)} aria-label="Create a free Cupcake account">
          <label className="cc-label">Your name
            <input autoComplete="name" enterKeyHint="next" required maxLength={100} value={name} onChange={event=>setName(event.target.value)} disabled={busy} />
          </label>
          <label className="cc-label">Your email
            <input type="email" autoComplete="username" enterKeyHint="next" autoCapitalize="none" spellCheck={false} required maxLength={254} value={email}
              onChange={event=>setEmail(event.target.value)} disabled={busy} />
          </label>
          <div className="cc-join-password">
            <label className="cc-label" htmlFor="cc-join-password">Password</label>
            <input id="cc-join-password" type={reveal?'text':'password'} autoComplete="new-password" autoCapitalize="none" spellCheck={false}
              required minLength={12} aria-describedby="cc-password-rule" enterKeyHint="done" value={password}
              onChange={event=>{setPassword(event.target.value);setError('');}} disabled={busy}
              onKeyDown={event=>{
                if(event.key==='Enter'&&!event.nativeEvent.isComposing&&!consent&&!remaining){
                  event.preventDefault();consentBox.current?.focus();
                }
              }}/>
            <button type="button" aria-label={reveal?'Hide password':'Show password'} disabled={busy} onClick={()=>setReveal(!reveal)}>
              {reveal?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}
            </button>
          </div>
          <p className="cc-join-rule" id="cc-password-rule">At least 12 characters{remaining&&password?' · '+remaining+' more needed':''}</p>
          <div className="cc-join-info">
            <ShieldCheck aria-hidden="true" size={20}/>
            <div>
              <p><strong>{coach}</strong> can see your name, email and connection status. Your health reports and meal photos stay private unless you share them.</p>
              <details><summary>Pilot disclosure</summary>
                <p>You’ll start with {guide} as your AI coach. You can change coaches during setup.</p>
                <p>{preview.disclosure.text}</p>
                <p>This private link expires {new Date(expires*1000).toLocaleString()} or when all spots are taken.</p>
              </details>
            </div>
          </div>
          <PilotPrivacy/>
          <label className="cc-account-check">
            <input ref={consentBox} type="checkbox" required checked={consent} onChange={event=>setConsent(event.target.checked)} disabled={busy}/>
            <span>I am 18 or older and accept this pilot disclosure.</span>
          </label>
          {error?<p ref={signupError} tabIndex={-1} role="alert">{error} Re-enter your password to try again.</p>:
            missing&&<p className="cc-join-hint" role="status">{missing}</p>}
          <button className="cc-primary" disabled={busy||!!missing}>
            {busy?'Creating your account…':'Create free account'} <ArrowRight size={19} aria-hidden="true"/>
          </button>
          <button type="button" className="cc-text-button" disabled={busy} onClick={onClose}>Already have an account? Sign in</button>
          </form>
        </TestFlightHandoff>}
      </section>
    </main>;
  }
  return <main className="cc-app cc-account-gate" data-appearance={(persona||preview?.invitation.persona)==='matthieu'?'rose':'caribbean'}><section className="cc-unlock cc-invitation-entry" aria-label="Pilot invitation">
    <span className="cc-eyebrow">INVITATION ONLY · ADULT PILOT</span>
    <h1 ref={heading} tabIndex={-1}>{complete?'You’re connected':'Your Cupcake invitation'}</h1>
    {complete?<><p>Your personal Cupcake is yours. Accepting this invitation did not share any health report or meal photos.</p><p>Open Reports → Sharing controls whenever you want to authorize a specific report, choose an expiry or revoke access.</p><button className="cc-primary" onClick={onClose}>Open my Cupcake</button></>:
      <>{(checking||loading)&&<p role="status">Checking invitation…</p>}{preview&&<>
        <p>Free pilot access. No payment method needed.</p>
        {!selfSignup&&<>
          <p><strong>{preview.invitation.coach_name}</strong> invited <strong>{preview.invitation.email_hint}</strong>.</p>
          <p className="cc-muted">Expires {new Date(preview.invitation.expires_at*1000).toLocaleString()}. The link is private and can be accepted once.</p>
          <p>Suggested assistant: {preview.invitation.persona==='cupcake'?'Cupcake · Caribbean':'Matthieu · Violet'}. Your assistant’s presentation does not change access.</p>
        </>}
        {createdEmail?<form onSubmit={event=>void retryCreatedSignIn(event)}>
          <p>Your account and invitation acceptance were confirmed. Sign in to open your Cupcake; the invitation will not be redeemed again.</p>
          <label className="cc-label">Created account email<input type="email" autoComplete="username" readOnly value={createdEmail}/></label>
          <label className="cc-label">Your password<input type="password" autoComplete="current-password" required value={password} onChange={event=>setPassword(event.target.value)} disabled={busy}/></label>
          <button className="cc-primary" disabled={busy||checking}>{busy?'Please wait…':'Sign in to my Cupcake'}</button>
          <p className="cc-muted cc-small">If you need recovery, leave this invitation and choose “Use a recovery code” on the sign-in screen for {createdEmail}.</p>
        </form>:<form onSubmit={event=>void submit(event)}>
          {identity?<><p>Signed in as <strong>{identity.email}</strong>. Your password and saved assistant preferences will not change.</p><button type="button" className="cc-text-button" disabled={busy} onClick={()=>void signOut()}>Use a different account</button></>:
            <><div className="cc-invitation-actions" role="group" aria-label="Account choice"><button type="button" className="cc-secondary" aria-pressed={!existing} onClick={()=>{setExisting(false);setError('');}} disabled={busy}>Create my account</button><button type="button" className="cc-secondary" aria-pressed={existing} onClick={()=>{setExisting(true);setError('');}} disabled={busy}>I already have an account</button></div>
              <label className="cc-label">Invited email<input type="email" autoComplete="username" required value={email} onChange={event=>setEmail(event.target.value)} disabled={busy}/></label>
              {!existing&&<label className="cc-label">Your name<input autoComplete="name" required maxLength={100} value={name} onChange={event=>setName(event.target.value)} disabled={busy}/></label>}
              <label className="cc-label">{existing?'Your password':'Choose your own password'}<input type="password" autoComplete={existing?'current-password':'new-password'} required minLength={existing?undefined:12} value={password} onChange={event=>setPassword(event.target.value)} disabled={busy}/></label>
              {!existing&&<p className="cc-muted cc-small">Use at least 12 characters. No password is supplied by your coach.</p>}
            </>}
          <label className="cc-label">Confirm assistant preset<select aria-label="Confirm assistant preset" required value={persona} onChange={event=>setPersona(event.target.value as Persona|'')} disabled={busy}><option value="">Choose a preset</option><option value="cupcake">Cupcake · Caribbean</option><option value="matthieu">Matthieu · Violet</option></select></label>
          <div className="cc-invitation-disclosure"><h2>Pilot disclosure</h2><p>{preview.disclosure.text}</p><p>This adult pilot provides personal wellness and accountability tools. It is not an emergency service. Joining does not share your data: report and optional photo access are off until you explicitly authorize them.</p></div>
          <PilotPrivacy/>
          <label className="cc-account-check"><input type="checkbox" required checked={consent} onChange={event=>setConsent(event.target.checked)} disabled={busy}/>I am 18 or older and accept this pilot disclosure.</label>
          <button className="cc-primary" disabled={busy||checking||loading||!consent||!persona}>{busy?'Please wait…':identity?'Accept invitation':existing?'Sign in to accept':'Create account and accept'}</button>
          {!identity&&existing&&<p className="cc-muted cc-small">After sign-in, confirm the invitation for the intended account.</p>}
        </form>}
      </>}{error&&<p role="alert">{error}</p>}
      {error&&!preview&&!loading&&!checking&&validToken.test(token)&&
        <button type="button" className="cc-primary" onClick={()=>retryPreview(n=>n+1)}>Check invitation again</button>}
      <button type="button" className="cc-text-button" disabled={busy} onClick={onClose}>Leave invitation</button></>}
  </section></main>;
}
