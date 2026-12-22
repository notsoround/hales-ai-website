import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { PhoneCall } from 'lucide-react';
import { PhoneContact } from './PhoneContact';
import { assertGeneration } from './accountSession';
import { saveVerifiedIntake, type Intake } from './useAccountIntake';
import { usePopupViewport } from './usePopupViewport';
import { picture, selectedCoach } from './onboarding/model';
import './meet-cupcake.css';

type Props = { generation: number; profile: Intake; onSaved: (receipt: Intake) => void };

export function MeetCupcake(props: Props) {
  const [open, setOpen] = useState(false);
  const [queued, setQueued] = useState(false);
  const age = props.profile.answers.guided?.age;
  if (props.profile.status !== 'complete' || (age != null && (!Number.isInteger(age) || age < 18 || age > 120))) return null;
  return <section className="cc-meet-card">
    <div className="cc-meet-intro">
      <img alt="" src={picture('roxy')} width={62} height={62}/>
      <div>
        <strong>{queued ? 'Welcome requested' : 'Meet Cupcake'}</strong>
        <span>{queued ? 'Stay signed in and keep your phone nearby. You can check Phone check-ins in Settings.' :
          'Got a minute? I’ll bring the pep talk. You bring one tiny win.'}</span>
      </div>
    </div>
    {!queued && <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <PhoneCall size={18} aria-hidden/>Call me now
      </button>
      <small>Pilot AI call · Verify first</small>
    </>}
    {open && <WelcomeDialog key={props.generation} {...props} queued={queued} onQueued={setQueued} close={() => setOpen(false)}/>}
  </section>;
}

function WelcomeDialog({generation, profile, onSaved, close, queued, onQueued}: Props & {
  close: () => void; queued: boolean; onQueued: (value: boolean) => void;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [age, setAge] = useState('');
  const [changeCoach, setChangeCoach] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const confirmExit = leaving && verifying && !queued;
  const needsAge = profile.answers.guided?.age == null;
  const needsCoach = selectedCoach(profile)?.[0] !== 'roxy';
  const validAge = /^\d{2,3}$/.test(age) && Number(age) >= 18 && Number(age) <= 120;
  const ready = (!needsAge || validAge) && (!needsCoach || changeCoach);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      pending.current?.abort();
      el.close();
    };
  }, []);

  usePopupViewport(dialog, true);
  function dismiss() {
    if (busy) return;
    if (verifying && !queued) setLeaving(!leaving);
    else close();
  }

  async function complete(event: FormEvent) {
    event.preventDefault();
    if (!ready || error || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      assertGeneration(generation);
      const receipt = await saveVerifiedIntake({
        expectedRevision:profile.revision, requestId:crypto.randomUUID(), status:'complete',
        answers:{
          ...profile.answers,
          coachingStyle:needsCoach ? 'direct' : profile.answers.coachingStyle,
          guided:{
            ...profile.answers.guided,
            ...(needsAge ? {age:Number(age)} : {}),
            ...(needsCoach ? {avatar:'roxy', engagement:'coach', engagementFor:undefined} : {}),
          },
        },
      }, generation, controller.signal);
      if (!controller.signal.aborted) onSaved(receipt);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return createPortal(<dialog className="cc-meet" ref={dialog} aria-labelledby={title}
    onCancel={event => {event.preventDefault(); dismiss();}}>
    <div className="cc-meet-heading">
      <h2 id={title}>Meet Cupcake</h2>
      {!confirmExit && <button type="button" disabled={busy} onClick={dismiss}>{queued?'Done':'Not now'}</button>}
    </div>
    {confirmExit && <div className="cc-meet-body cc-meet-details" role="alert">
      <p>Leaving closes this verification. You may need help to get another code.</p>
      <button type="button" className="cc-primary" onClick={()=>setLeaving(false)}>Keep entering code</button>
      <button type="button" className="cc-secondary" onClick={close}>Leave verification</button>
    </div>}
    <div className="cc-meet-body" hidden={confirmExit}>
      {needsAge || needsCoach ? <form className="cc-meet-details" onSubmit={complete}>
        <p>The one-minute welcome is available to invited adults who choose Cupcake as their coach.</p>
        {needsAge && <>
          <label>Age in years
            <input type="text" inputMode="numeric" autoComplete="off" maxLength={3} required
              value={age} onChange={e=>setAge(e.target.value)} disabled={busy}/>
          </label>
          <small>{age && !validAge ? 'Enter an age from 18 to 120.' : 'Your age will be saved in Personal setup.'}</small>
        </>}
        {needsCoach && <label className="cc-meet-switch">
          <input type="checkbox" checked={changeCoach} onChange={e=>setChangeCoach(e.target.checked)} disabled={busy}/>
          <span>Switch my coach to Cupcake<small>This changes your saved coach and sets the tone to Coach. You can change it again in Guided setup.</small></span>
        </label>}
        {error && <p role="alert">We couldn’t confirm your setup. Reopen the app to check your saved details before continuing.</p>}
        <button className="cc-primary" type="submit" disabled={busy || !ready || error}>{busy?'Saving…':'Save and continue'}</button>
      </form> : <PhoneContact generation={generation} welcomeOnly onQueued={onQueued} onVerifying={setVerifying}/>}
    </div>
  </dialog>,document.body);
}
