import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Check, Clock3, ShieldCheck } from 'lucide-react';
import { accountData, AccountRequestError, assertGeneration, sessionSnapshot } from './accountSession';
import { SettingsGroup } from './CupcakeSettings';
import { PhoneProof } from './PhoneProof';
import './phone-contact.css';

const VERSION = 'cupcake-phone-v1';
type Contact = {
  revision: number;
  maskedPhone: string | null;
  verifiedAt: number | null;
  approved: boolean;
  approvedAt: number | null;
  revokedAt: number | null;
  consentVersion: typeof VERSION;
  eligible: boolean;
};
type Change =
  | { action: 'phone_contact_save'; phone: string }
  | { action: 'phone_call_consent'; approved: boolean; consentVersion: typeof VERSION }
  | { action: 'phone_contact_remove' };

function checkedContact(c: Contact, prior?: Contact | null) {
  if (!c || c.consentVersion !== VERSION || !Number.isSafeInteger(c.revision) || c.revision < (prior?.revision ?? 0)
      || (c.maskedPhone !== null && !/^•••• [0-9]{4}$/.test(c.maskedPhone))
      || typeof c.approved !== 'boolean' || (c.approved && !c.maskedPhone)
      || ![c.verifiedAt, c.approvedAt, c.revokedAt].every(v => v === null || (Number.isFinite(v) && v > 0))
      || c.eligible !== !!(c.approved && c.maskedPhone && c.verifiedAt)) throw Error('Unexpected phone status');
  return c;
}

export function PhoneContactSettings({generation,closeRequest}:{generation:number;closeRequest:number}) {
  const [open,setOpen] = useState(false);
  return <SettingsGroup title="Phone check-ins" closeRequest={closeRequest} onToggle={setOpen}>
    {open && <PhoneContact key={generation} generation={generation}/>}
  </SettingsGroup>;
}

const invalidUS = 'Use your invited 10-digit US mobile number.';
const invalid = 'Include + and your country code, followed by your number. Use 8 to 15 digits in all.';
export function PhoneContact({generation, welcomeOnly=false, onQueued, onVerifying}:{
  generation:number; welcomeOnly?:boolean; onQueued?:(value:boolean)=>void; onVerifying?:(value:boolean)=>void;
}) {
  const [contact, setContact] = useState<Contact|null>(null);
  const [phone, setPhone] = useState('');
  const [edit, setEdit] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [consent, setConsent] = useState(false);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [welcomeRevision, setWelcomeRevision] = useState<number | null>(null);
  const busy = useRef(false);
  const hint = useId();
  const reload = () => { setContact(null); setRefresh(n=>n+1); };
  const welcomeRequested = useCallback((revision:number) => {
    setNotice('');
    setWelcomeRevision(revision);
    onQueued?.(true);
  }, [onQueued]);
  const reset = useCallback(() => {
    setPhone(''); setEdit(false); setConsent(false); setRemoving(false);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setContact(null); setError(''); setNotice(''); reset();
    async function load() {
      try {
        assertGeneration(generation);
        const result = await accountData<{contact:Contact}>({action:'phone_contact_get'}, signal);
        assertGeneration(generation);
        if (!signal.aborted) setContact(checkedContact(result.contact));
      } catch {
        if (!signal.aborted) setError('Phone settings are unavailable right now. You can try again later in Settings.');
      }
    }
    void load();
    return () => controller.abort();
  },[generation, refresh, reset]);

  async function change(request: Change) {
    if (!contact || busy.current) return;
    busy.current = true;
    setWriting(true); setNotice(''); setError('');
    try {
      assertGeneration(generation);
      const submit = (expectedRevision:number) => accountData<{contact:Contact}>({...request, expectedRevision});
      let result;
      try {
        result = await submit(contact.revision);
      } catch (reason) {
        // Verification can finish while the member taps Revoke. Only follow
        // the one new verified revision of this same permission. Never replay
        // an ambiguous write or transfer consent to a different contact.
        if (!(reason instanceof AccountRequestError && reason.code === 'phone_contact_changed')
            || request.action !== 'phone_call_consent' || request.approved || !contact.approved || contact.verifiedAt) throw reason;
        assertGeneration(generation);
        const fresh = checkedContact((await accountData<{contact:Contact}>({action:'phone_contact_get'})).contact,contact);
        assertGeneration(generation);
        if (fresh.revision !== contact.revision + 1 || !fresh.eligible || fresh.approvedAt !== contact.approvedAt
            || fresh.maskedPhone !== contact.maskedPhone) throw reason;
        result = await submit(fresh.revision);
      }
      assertGeneration(generation);
      const next = checkedContact(result.contact, contact);
      if (request.action === 'phone_contact_save' && !next.maskedPhone?.endsWith(request.phone.slice(-4))
          || request.action === 'phone_contact_remove' && next.maskedPhone !== null
          || request.action === 'phone_call_consent' && next.approved !== request.approved) throw Error();
      setContact(next);
      setWelcomeRevision(null);
      onQueued?.(false);
      reset();
      setNotice(request.action === 'phone_contact_save' ? 'Number saved.' :
        request.action === 'phone_contact_remove' ? 'Number removed. Phone calls are off.' :
        request.approved ? 'Permission saved.' : 'Permission revoked. Phone verification cleared.');
    } catch (reason) {
      const code = reason instanceof AccountRequestError ? reason.code : '';
      if (code === 'phone_contact_invalid') setError(welcomeOnly ? invalidUS : invalid);
      else {
        reset(); setContact(null);
        setError(code === 'phone_contact_changed' ? 'Your phone settings changed elsewhere. Reload before making another change.'
          : 'We couldn’t confirm the change. Reload to check your saved settings.');
      }
    } finally {
      setWriting(false); busy.current = false;
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const digits = phone.replace(/[ ()\-.]/g, '');
    const number = welcomeOnly && /^(?:1)?[0-9]{10}$/.test(digits) ? '+1'+digits.slice(-10) : digits;
    if (welcomeOnly && !/^\+1[2-9][0-9]{9}$/.test(number)) { setError(invalidUS); return; }
    if (!/^\+[1-9][0-9]{7,14}$/.test(number)) { setError(invalid); return; }
    void change({action:'phone_contact_save',phone:number});
  }
  const hasNumber = !!contact?.maskedPhone;
  const queued = contact?.approved && welcomeRevision === contact.revision;
  const session = sessionSnapshot();
  return <section className="cc-phone" aria-label="Optional phone check-ins">
    {welcomeOnly ? <p>Use your invited US mobile number. You choose when to request a text and a call.</p> : <>
    <p>You can use Talk in the app without a phone number. To save updates after a Talk, open Voice history, choose the conversation and select Find updates to review.</p>
    <p>Phone check-ins are optional. Saving your number and approving check-ins won’t start a call or send a text.</p></>}
    {contact ? <>
      {hasNumber && <div className="cc-phone-number">
        <strong aria-label={'Phone ending in '+contact.maskedPhone!.slice(-4)}>{contact.maskedPhone}</strong>
        <span>{contact.eligible ? 'Eligible for calls' : queued ? 'Welcome requested' : contact.approved ? 'Verification pending' : 'Calls off'}</span>
      </div>}
      {(!hasNumber || edit) && <form onSubmit={save} aria-label="Save a phone number">
        <label>Mobile number
          <input type="tel" inputMode="tel" autoComplete="tel" maxLength={32} placeholder="+1 202 555 0123"
            value={phone} onChange={e=>{setPhone(e.target.value);setError('');setNotice('');}}
            aria-describedby={hint} aria-invalid={error===invalid || error===invalidUS} disabled={writing} required/>
        </label>
        <p id={hint}>{edit ? 'A different number clears your permission and verification.' : welcomeOnly ? 'Enter your 10-digit US number. Saving alone won’t send anything.' : 'Include + and your country code. Saving won’t trigger a call or text.'}</p>
        <button className={phone.trim() ? "cc-primary" : "cc-secondary"} type="submit" disabled={writing || !phone.trim()}>{edit?'Save new number':'Save number'}</button>
        {edit && <button type="button" disabled={writing} onClick={()=>{reset();setError('');}}>Cancel change</button>}
      </form>}
      {hasNumber && !edit && !removing && <>
        <div className="cc-phone-status">
          <div><ShieldCheck size={18} aria-hidden="true"/><span>{contact.approved?'You approved phone check-ins.':'Permission is off.'}</span></div>
          {!queued && <div>{contact.verifiedAt ? <Check size={18} aria-hidden="true"/> : <Clock3 size={18} aria-hidden="true"/>}
            <span>{contact.verifiedAt ? 'Your number has been verified.' : 'We need to verify your number before a call.'}</span>
          </div>}
        </div>
        {welcomeOnly && contact.eligible && !queued && <p role="status">This number is already verified. There’s no new welcome to request. You can use Talk in the app anytime.</p>}
        {contact.approved ? <>
          {queued && <div className="cc-phone-status">
            <p role="status">Your welcome call request is queued. Stay signed in and keep your phone nearby. If the call doesn’t arrive, check with your pilot coordinator.</p>
            <button type="button" disabled={writing} onClick={reload}>Refresh phone status</button>
          </div>}
          {!queued && !writing && !contact.verifiedAt && session.generation===generation && session.identity &&
            <PhoneProof key={generation+':'+contact.revision} generation={generation} revision={contact.revision}
              maskedPhone={contact.maskedPhone!} reload={reload}
              onWelcomeRequested={welcomeRequested}
              welcomeOnly={welcomeOnly} onVerifying={onVerifying}
              coordinatorDetails={welcomeOnly ? null : <details>
                <summary>Private verification details</summary>
                <p>Share these only with your pilot coordinator during a direct ownership check.</p>
                <p>Account ID <code>{session.identity.account_id}</code></p>
                <p>Phone revision <code>{contact.revision}</code></p>
              </details>}/>}
          <p>Revoking permission also clears verification.</p>
          <button type="button" className="cc-secondary" disabled={writing}
            onClick={()=>void change({action:'phone_call_consent',approved:false,consentVersion:VERSION})}>Revoke call permission</button>
        </> : <>
          <label className="cc-phone-consent"><input type="checkbox" checked={consent} disabled={writing} onChange={e=>setConsent(e.target.checked)}/>
            <span>I own this number and agree to receive AI coaching calls from Cupcake. I can revoke permission in Settings.</span>
          </label>
          <button type="button" className={consent ? "cc-primary" : "cc-secondary"} disabled={writing || !consent}
            onClick={()=>void change({action:'phone_call_consent',approved:true,consentVersion:VERSION})}>Approve phone check-ins</button>
        </>}
        <div className="cc-phone-actions">
          <button type="button" disabled={writing} onClick={()=>{setNotice('');setConsent(false);setEdit(true);}}>Change number</button>
          <button type="button" disabled={writing} onClick={()=>{setNotice('');setConsent(false);setRemoving(true);}}>Remove number</button>
        </div>
      </>}
      {removing && <div className="cc-phone-remove">
        <p>Remove the saved number and clear call permission and verification?</p>
        <button type="button" className="cc-secondary" disabled={writing} onClick={()=>void change({action:'phone_contact_remove'})}>Remove and turn off calls</button>
        <button type="button" disabled={writing} onClick={()=>setRemoving(false)}>Keep number</button>
      </div>}
    </> : !error && <p role="status">Checking phone settings…</p>}
    {error && <p role="alert">{error}</p>}
    {error && !contact && <button className="cc-secondary" type="button" onClick={()=>setRefresh(n=>n+1)}>Reload phone settings</button>}
    <div role="status">{writing?'Saving…':notice}</div>
  </section>;
}
