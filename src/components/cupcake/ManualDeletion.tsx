import { useRef, useState } from 'react';
import { AccountRequestError, memberDeletion, sessionSnapshot } from './accountSession';

const PHRASE = 'DELETE MY ACCOUNT';
const VERSION = 'manual-deletion-v1';

export function ManualDeletion({owner}:{owner:string}) {
  const [mode, setMode] = useState<'start'|'review'|'unknown'>('start');
  const [receipt, setReceipt] = useState<{id:string; date:string}>();
  const [password,setPassword] = useState('');
  const [phrase,setPhrase] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const ready = mode==='review' && !!password && phrase===PHRASE && !busy && !receipt;
  const clear = () => { setPassword(''); setPhrase(''); setError(''); };
  async function check(confirm:boolean) {
    const start=sessionSnapshot();
    if (lock.current || start.identity?.account_id!==owner || (confirm && !ready)) return;
    lock.current=true;
    clear(); setBusy(true);
    try {
      const result=await memberDeletion(confirm ? {current_password:password,confirmation:phrase,scope_version:VERSION}:undefined);
      if (start.generation!==sessionSnapshot().generation) return;
      const r=result.manual_deletion;
      if (result.ok!==true || r?.scope_version!==VERSION || r.access_closed!==false || r.data_erased!==false) throw Error();
      if (r.state==='none' && !confirm && r.request_id===null && r.requested_at===null) {
        setReceipt(undefined);
        setMode('review');
      } else if (r.state==='requested' && typeof r.request_id==='string' &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(r.request_id) &&
        typeof r.requested_at==='number' && Number.isSafeInteger(r.requested_at) && r.requested_at>0 && r.requested_at<=Date.now()/1000+600) {
        setReceipt({id:r.request_id,date:new Date(r.requested_at*1000).toLocaleDateString()});
        setMode('start');
      } else throw Error();
    } catch (e) {
      if (start.generation!==sessionSnapshot().generation) return;
      if (e instanceof AccountRequestError && e.code==='deletion_password_incorrect') {
        setError('Check your current password and re-enter the confirmation.');
      } else {
        setMode('unknown');
        setError('We couldn’t confirm the request status. Check again before resubmitting. For help, contact matt@hales.ai.');
      }
    } finally { lock.current=false; setBusy(false); }
  }
  return <section className="cc-account-controls cc-closure-controls" aria-label="Account deletion request">
    {receipt ? <div role="status">
      <strong>Deletion requested on {receipt.date}</strong>
      <p>Your request is waiting for manual processing. Access stays open until processing begins.</p>
      <p>Save this private reference before closing your account. Keep it for confirmation if your email is unavailable.</p>
      <code style={{overflowWrap:'anywhere',userSelect:'all'}}>{receipt.id}</code>
      <p>We’ll confirm completion by email. Contact matt@hales.ai with this reference to arrange another verified contact.</p>
    </div> : <>
      <p>Request permanent deletion of your account and associated data. Download any records and original files you want to keep first.</p>
      <p>Our team handles requests within 30 calendar days. Access ends during processing. Limited backup or legally required copies may remain as described in the privacy policy.</p>
      {mode==='review' && !busy ? <div className="cc-closure-review">
        <strong>Once deleted, your account cannot be restored.</strong>
        <label className="cc-label">Type {PHRASE}
          <input autoComplete="off" spellCheck={false} autoCapitalize="characters" value={phrase} onChange={e=>setPhrase(e.target.value)}/>
        </label>
        <label className="cc-label">Current password for deletion
          <input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
        </label>
        <button type="button" className="cc-secondary" disabled={!ready} onClick={()=>void check(true)}>Request permanent deletion</button>
        <button type="button" className="cc-text-button" onClick={()=>{clear();setMode('start');}}>Cancel review</button>
      </div> : <button type="button" disabled={busy} className="cc-secondary" onClick={()=>void check(false)}>
        {busy?'Checking request…':mode==='unknown'?'Check request status':'Review request or check status'}
      </button>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
