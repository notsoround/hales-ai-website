import { useEffect, useRef, useState, type FormEvent } from 'react';
import { accountData, assertGeneration } from './accountSession';

type Step = 'hidden' | 'offer' | 'sending' | 'code' | 'checking' | 'pending' | 'expired' | 'unconfirmed';
type Challenge = { challengeId: string; expiresAt: number };
type Proof<T> = { ok: true; phoneProof: T };
type Availability = {available: boolean; state?: string; expiresAt?: number};
function validDeadline(expiresAt: unknown): expiresAt is number {
  if (typeof expiresAt !== 'number') return false;
  const remaining = expiresAt * 1000 - Date.now();
  return remaining > 0 && remaining <= 360000;
}
type Props = { generation: number; revision: number; maskedPhone: string; reload: () => void };

// Mounted only with active call consent. The server also checks membership, adult
// eligibility, the exact approved contact revision, destination and SMS allowance.
export function PhoneProof({ generation, revision, maskedPhone, reload }: Props) {
  const [step, setStep] = useState<Step>('hidden');
  const [consent, setConsent] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const attempts = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function discover() {
      try {
        assertGeneration(generation);
        const result = await accountData<Proof<Availability>>({ action:'phone_proof_status' }, signal);
        assertGeneration(generation);
        if (signal.aborted || result.ok !== true) return;
        const proof = result.phoneProof;
        if (proof?.available === true && proof.state === undefined) setStep('offer');
        else if (proof?.available === false && proof.state === 'operator_confirmation_required' && validDeadline(proof.expiresAt)) {
          setExpiresAt(proof.expiresAt); setStep('pending');
        }
      } catch { /* No proof service means the existing coordinator path stays unchanged. */ }
    }
    void discover();
    return () => { controller.abort(); request.current?.abort(); };
  }, [generation, revision]);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => {
      request.current?.abort();
      setChallengeId(''); setExpiresAt(null); setCode(''); setError(''); setStep('expired');
    }, Math.max(0, expiresAt * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  async function send() {
    if (request.current || step !== 'offer' || !consent) return;
    const controller = new AbortController();
    request.current = controller;
    setStep('sending'); setConsent(false);
    try {
      assertGeneration(generation);
      const result = await accountData<Proof<Challenge>>({
        action:'phone_proof_start', expectedRevision:revision, sendRequested:true,
      }, controller.signal);
      assertGeneration(generation);
      if (controller.signal.aborted) return;
      const proof = result.phoneProof;
      if (result.ok !== true || typeof proof?.challengeId !== 'string' || !/^[0-9a-f]{32}$/.test(proof.challengeId)
          || !validDeadline(proof.expiresAt)) throw Error();
      setChallengeId(proof.challengeId); setExpiresAt(proof.expiresAt);
      setStep('code');
    } catch {
      if (!controller.signal.aborted) setStep('unconfirmed');
    } finally { request.current = null; }
  }

  async function check(event: FormEvent) {
    event.preventDefault();
    if (request.current || !challengeId || !expiresAt || step !== 'code' || !/^[0-9]{6}$/.test(code)
        || Date.now() >= expiresAt * 1000) return;
    const controller = new AbortController();
    request.current = controller;
    setCode(''); setError(''); setStep('checking');
    attempts.current++;
    try {
      assertGeneration(generation);
      const result = await accountData<Proof<{state: string}>>({
        action:'phone_proof_check', expectedRevision:revision, challengeId, code,
      }, controller.signal);
      assertGeneration(generation);
      if (controller.signal.aborted) return;
      if (result.ok !== true || result.phoneProof?.state !== 'operator_confirmation_required') throw Error();
      setChallengeId(''); setStep('pending');
    } catch {
      if (controller.signal.aborted) return;
      if (attempts.current >= 5) { setChallengeId(''); setExpiresAt(null); setStep('unconfirmed'); }
      else { setError('We couldn’t confirm that code. Check the text or ask your pilot coordinator for help.'); setStep('code'); }
    } finally { request.current = null; }
  }

  if (step === 'hidden') return null;
  return <section className="cc-phone-status" aria-label="Text verification">
    {step === 'offer' && <>
      <p>Start when your pilot coordinator is ready. You both have five minutes to finish.</p>
      <label className="cc-phone-consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>
        <span>I agree to one verification text at {maskedPhone}. Message and data rates may apply.</span>
      </label>
      <button type="button" className={consent ? 'cc-primary' : 'cc-secondary'} disabled={!consent}
        onClick={() => void send()}>Text me a code</button>
      <button type="button" onClick={() => setStep('hidden')}>Skip text verification</button>
    </>}
    {step === 'sending' && <p role="status">Requesting one text…</p>}
    {(step === 'code' || step === 'checking') && <form onSubmit={check}>
      <label>Six-digit code
        <input type="tel" inputMode="numeric" autoComplete="one-time-code" value={code}
          onChange={event => setCode(event.target.value)} pattern="[0-9]{6}" required disabled={step==='checking'}/>
      </label>
      <p>Enter the code sent to {maskedPhone} here. Keep it private, even from your coordinator.</p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="cc-primary" disabled={step==='checking' || !/^[0-9]{6}$/.test(code)}>
        {step === 'checking' ? 'Checking…' : 'Check code'}
      </button>
      <button type="button" disabled={step === 'checking'} onClick={() => {
        setChallengeId(''); setExpiresAt(null); setCode(''); setError(''); setStep('hidden');
      }}>Cancel verification</button>
    </form>}
    {step === 'pending' && expiresAt && <p role="status">Code accepted. Stay signed in. Your coordinator must confirm phone ownership by {new Date(expiresAt * 1000).toLocaleTimeString()}. Calls are still off.</p>}
    {step === 'expired' && <p role="status">The five-minute window has ended. Check your phone settings for the latest status.</p>}
    {step === 'unconfirmed' && <p role="alert">Verification couldn’t be confirmed. Check with your pilot coordinator before trying again.</p>}
    {['pending','expired','unconfirmed'].includes(step) && <button type="button" onClick={reload}>Refresh phone status</button>}
  </section>;
}
