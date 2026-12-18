import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Mail, MailCheck, RefreshCw } from 'lucide-react';
import { accountData, assertGeneration, sessionSnapshot, subscribeSession } from './accountSession';
import './pilot-mail.css';

const version = 'cupcake-pilot-mail-v2';
type Status = { verified: boolean; expiresAt?: number; revokeOnly?: boolean; cleared?: boolean };
type Thread = { threadId: string; count: number; lastReceivedAt: number };
type Message = { text: string; position: number; receivedAt: number };
type Result = { available?: boolean; revokeOnly?: boolean; verified?: boolean; consentVersion?: string; expiresAt?: number;
  verificationRequested?: boolean; threadId?: string; messages?: Message[]; threads?: Thread[] };
const stamp = (seconds: number) => new Date(seconds * 1000).toLocaleString(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
const validThread = (id: unknown) => typeof id === 'string' && /^[a-f0-9]{48}$/.test(id);

export function PilotMailSettings() {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  if (!session.identity || session.checking) return null;
  return <MemberMail key={session.generation} generation={session.generation}/>;
}

function MemberMail({generation}:{generation:number}) {
  const [status, setStatus] = useState<Status|null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [requested, setRequested] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selected, setSelected] = useState<{id:string; messages:Message[]}|null>(null);
  const [busy, setBusy] = useState(false);
  const flight = useRef<AbortController|null>(null);

  async function request(action: string, fields: Record<string,unknown> = {}, signal?:AbortSignal) {
    assertGeneration(generation);
    const {pilotMail} = await accountData<{pilotMail:Result}>({action:'pilot_mail_'+action, ...fields}, signal);
    assertGeneration(generation);
    if (signal?.aborted || !pilotMail
        || (action !== 'revoke' && action !== 'status' && pilotMail.available !== true)) throw Error();
    return pilotMail;
  }

  function verifyStatus(row: Result): Status {
    if (row.available === false && row.revokeOnly === true) return {verified:false, revokeOnly:true};
    if (row.available !== true || row.consentVersion !== version || typeof row.verified !== 'boolean'
        || (row.verified && !Number.isSafeInteger(row.expiresAt))) throw Error();
    return {verified: row.verified, expiresAt: row.expiresAt};
  }

  useEffect(() => {
    const controller = new AbortController();
    // Prior participants retain deletion access after delivery is disabled.
    void accountData<{pilotMail:Result}>({action:'pilot_mail_status'}, controller.signal)
      .then(({pilotMail}) => {
        assertGeneration(generation);
        if (!controller.signal.aborted && pilotMail) setStatus(verifyStatus(pilotMail));
      }).catch(() => {});
    return () => {controller.abort(); flight.current?.abort();};
  }, [generation]);

  useEffect(() => {
    if (!status?.verified || status.expiresAt === undefined) return;
    const deadline = status.expiresAt * 1000;
    let timer: number | undefined;
    const check = (foreground = false) => {
      window.clearTimeout(timer);
      const remaining = deadline - Date.now();
      if (remaining <= 0 || foreground) {
        flight.current?.abort();
        setSelected(null); setThreads([]); setError(''); setDeleting(false);
      }
      if (remaining <= 0) {
        setStatus({verified:false}); setConfirmed(false); setRequested(false);
        setNotice('Email verification expired. Verify again to save new replies.');
        return;
      }
      if (foreground) setNotice('Refresh replies to check for updates.');
      // A 30-day approval outlasts the browser’s maximum single timer delay.
      timer = window.setTimeout(() => check(), Math.min(remaining, 86_400_000));
    };
    const resume = () => { if (document.visibilityState === 'visible') check(true); };
    check();
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [status?.verified, status?.expiresAt]);

  async function change(action:'begin'|'refresh'|'issue'|'thread'|'revoke', id?:string) {
    if (flight.current || !status || status.cleared || (status.revokeOnly && action !== 'revoke')) return;
    const controller = new AbortController();
    flight.current = controller;
    const signal = controller.signal;
    setBusy(true); setNotice(''); setError(''); setDeleting(false);
    try {
      if (action === 'begin') {
        if (!confirmed) throw Error();
        const result = await request('begin', {consentVersion:version, confirmed:true}, signal);
        if (result.verificationRequested !== true) throw Error();
        setRequested(true); setConfirmed(false);
        setNotice('Follow the instructions in your verification email within 10 minutes. Then check verification here.');
      } else if (action === 'issue') {
        const result = await request('issue', id ? {threadId:id} : {}, signal);
        if (!validThread(result.threadId) || (id && result.threadId !== id)) throw Error();
        setNotice('Check your email. You have up to 7 days to reply once. Refresh here to see your reply.');
      } else if (action === 'thread' && id) {
        const result = await request('thread', {threadId:id}, signal);
        if (result.threadId !== id || !Array.isArray(result.messages) || result.messages.length > 100 ||
            result.messages.some(m => typeof m.text !== 'string' || !Number.isSafeInteger(m.position)
              || !Number.isSafeInteger(m.receivedAt))) throw Error();
        setSelected({id, messages:result.messages});
      } else if (action === 'revoke') {
        if (!deleting) throw Error();
        const result = await request('revoke', {}, signal);
        if (result.verified !== false) throw Error();
        setThreads([]); setSelected(null); setStatus({verified:false, cleared:status.revokeOnly});
        setConfirmed(false); setRequested(false); setNotice('Email replies are off. Cupcake deleted the saved replies.');
      } else {
        setSelected(null); setThreads([]);
        const next = verifyStatus(await request('status', {}, signal));
        setStatus(next);
        if (next.revokeOnly) {
          setRequested(false); setConfirmed(false);
          return;
        }
        if (!next.verified) {
          setNotice('Verification is still pending. Check your email or request a new link after a minute.');
          return;
        }
        setRequested(false);
        const result = await request('list', {}, signal);
        if (!Array.isArray(result.threads) || result.threads.length > 100 ||
            result.threads.some(t => !validThread(t.threadId) || !Number.isSafeInteger(t.lastReceivedAt)
              || !Number.isSafeInteger(t.count))) throw Error();
        setThreads(result.threads);
      }
    } catch {
      if (!signal.aborted) {
        setSelected(null); setThreads([]);
        setError(action === 'issue' || action === 'begin'
          ? 'Cupcake couldn’t confirm delivery. Check your inbox before trying again in a minute.'
          : 'Cupcake couldn’t confirm the change. Refresh to check your settings.');
      }
    } finally {
      if (flight.current === controller) { flight.current = null; setBusy(false); }
    }
  }

  if (!status) return null;
  if (status.cleared) return <p className="cc-pilot-mail" role="status">{notice}</p>;
  return <details className="cc-settings-group cc-pilot-mail" onToggle={event=>{
    if (event.currentTarget.open && status.verified) void change('refresh');
    if (!event.currentTarget.open) {
      flight.current?.abort(); setSelected(null); setThreads([]); setConfirmed(false); setDeleting(false);
    }
  }}>
    <summary>Email replies</summary>
    <div aria-busy={busy}>
      <strong>{status.verified ? <MailCheck size={19}/> : <Mail size={19}/>}
        {status.revokeOnly ? 'Email replies unavailable' : status.verified ? 'Email verified' : 'Reply by email'}</strong>
      {status.revokeOnly ? <p>You can still delete saved replies and cancel any pending verification.</p> : status.verified ? <>
        <p>Reply to a Cupcake email to save a private note. Replies expire {stamp(status.expiresAt!)}.</p>
        <button type="button" className="primary" disabled={busy} onClick={()=>void change('issue')}>Email me a new thread</button>
        <button type="button" disabled={busy} onClick={()=>void change('refresh')}><RefreshCw size={16}/>Refresh replies</button>
        {!threads.length && !busy && !error && <p>Your first reply will appear here.</p>}
        {threads.map(thread=><section key={thread.threadId}>
          <button type="button" disabled={busy} aria-expanded={selected?.id===thread.threadId}
            onClick={()=>selected?.id===thread.threadId ? setSelected(null) : void change('thread',thread.threadId)}>
            {thread.count} {thread.count===1?'reply':'replies'} · {stamp(thread.lastReceivedAt)}
          </button>
          {selected?.id===thread.threadId && <>
            {selected.messages.map(message=><article key={message.position}>
              <small>{stamp(message.receivedAt)}</small>
              <p dir="auto">{message.text}</p>
            </article>)}
            <button type="button" disabled={busy} onClick={()=>void change('issue',thread.threadId)}>Email me this thread again</button>
          </>}
        </section>)}
      </> : <>
        <p>Use the email on this account. Cupcake only receives replies you send to its single-use address.</p>
        <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>
          Save my plain-text replies in private Cupcake threads for up to 30 days after verification. I can turn this off and delete my replies at any time.</label>
        <button type="button" className="primary" disabled={busy || !confirmed}
          onClick={()=>void change('begin')}>{requested ? 'Resend verification email' : 'Send verification email'}</button>
        <button type="button" disabled={busy} onClick={()=>void change('refresh')}>Check verification</button>
      </>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {deleting ? <>
        <p>Turn off email replies and permanently delete all saved replies in Cupcake?</p>
        <button type="button" disabled={busy} onClick={()=>void change('revoke')}>Turn off and delete replies</button>
        <button type="button" disabled={busy} onClick={()=>setDeleting(false)}>Cancel</button>
      </> : <button type="button" className="quiet" disabled={busy}
        onClick={()=>setDeleting(true)}>{status.verified || status.revokeOnly ? 'Turn off email replies' : 'Cancel any pending verification'}</button>}
    </div>
  </details>;
}
