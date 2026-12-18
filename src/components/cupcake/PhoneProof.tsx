import { useEffect, useId, useRef, useState } from 'react';
import { accountData, assertGeneration } from './accountSession';

type Proof = { available?: boolean; challengeId?: string; expiresAt?: number; state?: string };
type Challenge = { id: string; expires: number };

export function PhoneProof({generation, revision, maskedPhone}: {generation:number; revision:number; maskedPhone:string}) {
  const [ready, setReady] = useState(false);
  const [challenge, setChallenge] = useState<Challenge|null>(null);
  const [code, setCode] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [cooldown, setCooldown] = useState(false);
  const flight = useRef<AbortController|null>(null);
  const hint = useId();

  useEffect(() => {
    const request = new AbortController();
    async function status() {
      try {
        assertGeneration(generation);
        const result = await accountData<{phoneProof:Proof}>({action:'phone_proof_status'},request.signal);
        assertGeneration(generation);
        if (!request.signal.aborted) setReady(result.phoneProof?.available === true);
      } catch { /* Manual verification remains available when SMS is off. */ }
    }
    void status();
    return () => { request.abort(); flight.current?.abort(); };
  }, [generation,revision]);

  useEffect(() => {
    if (!cooldown) return;
    const timeout = setTimeout(()=>setCooldown(false),60000);
    return ()=>clearTimeout(timeout);
  },[cooldown]);

  useEffect(() => {
    if (!challenge || done) return;
    const timeout = setTimeout(()=>{
      setChallenge(null); setCode(''); setMessage('This code expired. Request a new one.');
    },Math.max(0,challenge.expires*1000-Date.now()));
    return ()=>clearTimeout(timeout);
  },[challenge,done]);

  async function submit(start:boolean) {
    if (flight.current || !ready || done || (start && cooldown)) return;
    if (!start && (!challenge || !/^[0-9]{6}$/.test(code) || challenge.expires*1000<=Date.now())) return;
    const controller = new AbortController();
    flight.current = controller;
    setBusy(true); setCode(''); setMessage('');
    if (start) { setCooldown(true); setChallenge(null); }
    try {
      assertGeneration(generation);
      const request = start
        ? {action:'phone_proof_start', expectedRevision:revision, sendRequested:true}
        : {action:'phone_proof_check', expectedRevision:revision, challengeId:challenge?.id, code};
      const {phoneProof:result} = await accountData<{phoneProof:Proof}>(request,controller.signal);
      assertGeneration(generation);
      if (controller.signal.aborted) return;
      if (start) {
        if (!result.challengeId || !/^[0-9a-f]{32}$/.test(result.challengeId) || !result.expiresAt ||
            !Number.isFinite(result.expiresAt) || result.expiresAt*1000<=Date.now()) throw Error();
        setChallenge({id:result.challengeId,expires:result.expiresAt});
      } else {
        if (result.state!=='operator_confirmation_required') throw Error();
        setDone(true); setChallenge(null);
      }
    } catch {
      if (!controller.signal.aborted) setMessage(start
        ? 'We couldn’t confirm the text. Wait a minute before trying again.'
        : 'We couldn’t confirm that code. Check the digits or request a new code.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      flight.current = null;
    }
  }

  if (!ready) return null;
  if (done) return <p role="status">Code confirmed. Your pilot coordinator still needs to verify the number before calls can start.</p>;
  return <form aria-label="Verify phone number" onSubmit={e=>{e.preventDefault();void submit(false);}}>
    <p id={hint}>{challenge ? 'Enter the six-digit code we sent to '+maskedPhone+'. It expires in five minutes.' :
      'Request one verification text at '+maskedPhone+'. Message and data rates may apply.'}</p>
    {challenge && <>
      <label>Verification code
        <input type="tel" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
          onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,''))} disabled={busy} aria-describedby={hint}/>
      </label>
      <button type="submit" className="cc-primary" disabled={busy||code.length!==6}>Confirm code</button>
    </>}
    <button type="button" className="cc-secondary" disabled={busy||cooldown} onClick={()=>void submit(true)}>
      {challenge?'Send a new code':'Text me a code'}
    </button>
    {message && <p role="alert">{message}</p>}
  </form>;
}
