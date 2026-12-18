import { useEffect, useRef, useState } from 'react';
import { invalidateSession, sessionSnapshot } from './accountSession';
import { DELETE_PHRASE, DELETION_ENABLED, MissingDeletionReceipt, deletionRequest, newDeletion, readDeletion, type Review } from './accountDeletion';

import { MEMBER_PRIVACY } from './accountMode';
import { ManualDeletion } from './ManualDeletion';

export function AccountDeletionControls({owner}:{owner?:string}) {
  if (MEMBER_PRIVACY) return owner ? <ManualDeletion owner={owner}/> : null;
  return <ReceiptDeletion owner={owner}/>;
}

function ReceiptDeletion({ owner }: { owner?: string }) {
  const [intent, setIntent] = useState(() => readDeletion(owner));
  const [retryPrepare, setRetryPrepare] = useState(false);
  const [review, setReview] = useState<Review>();
  const [password, setPassword] = useState(''), [phrase, setPhrase] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const active = useRef(false);
  const preparation = review?.receipt.state === 'prepared';
  const expired = preparation && review.receipt.prepare_expires_at * 1000 <= Date.now();
  const ready = !busy && !!review?.disclosure && preparation && !expired && phrase === DELETE_PHRASE && !!password;
  useEffect(() => {
    if (!intent) return;
    const deadline = review?.disclosure ? review.receipt.prepare_expires_at : intent.expires;
    const check = () => {
      if (Date.now() < deadline * 1000) return;
      setPassword(''); setPhrase(''); setReview(undefined);
      setIntent(readDeletion(owner));
      setError(review?.disclosure ? 'The review expired. Check the receipt before starting again.' :
        'The private receipt expired. Contact privacy help for an update.');
    };
    const timer = window.setTimeout(check,Math.max(0,deadline * 1000 - Date.now() + 10));
    window.addEventListener('pageshow',check);
    document.addEventListener('visibilitychange',check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow',check);
      document.removeEventListener('visibilitychange',check);
    };
  },[owner,intent,review]);

  if (!DELETION_ENABLED || (!owner && !intent)) return null;
  const act = async (route: 'prepare'|'confirm'|'status') => {
    const snapshot = sessionSnapshot();
    if (active.current || snapshot.identity?.account_id !== owner || (route === 'confirm' && !ready)) return;
    active.current = true;
    setRetryPrepare(false);
    setError(''); setBusy(true); setPassword(''); setPhrase(''); setReview(undefined);
    try {
      const target = route === 'prepare' && owner && (!intent || expired) ? newDeletion(owner) : intent;
      if (!target) return;
      setIntent(target);
      const result = await deletionRequest(route, target, route === 'confirm' ?
        { current_password:password, confirmation:phrase } : undefined);
      if (sessionSnapshot().generation !== snapshot.generation) return;
      if (owner && result.receipt.access_closed) {
        invalidateSession(result.receipt.state === 'prepared' ? 'Account access closed. Check your saved deletion receipt.' :
          'Deletion requested. Account access closed. Check your saved receipt here for updates.');
        return;
      }
      setReview(result);
      setIntent(readDeletion(owner));
    } catch (reason) {
      if (snapshot.generation === sessionSnapshot().generation) {
        // A setup outage may have left a saved intent with no server record.
        // A confirmed 404 allows re-preparing that same ID, never replaying confirmation.
        setRetryPrepare(route === 'status' && reason instanceof MissingDeletionReceipt);
        setError(reason instanceof Error && !['TypeError','AbortError'].includes(reason.name) ? reason.message :
          'The response was interrupted. Check the receipt to see whether the request arrived.');
      }
    } finally { active.current = false; setBusy(false); }
  };
  return <section className="cc-account-controls cc-closure-controls" aria-label="Account deletion request">
    <h3>{owner ? 'Delete account and data' : 'Saved deletion receipt'}</h3>
    {owner && <p>Download any data and original files first. Confirming ends access immediately and requests deletion of your account and associated data.</p>}
    {intent && <button type="button" disabled={busy} className="cc-secondary" onClick={()=>void act('status')}>Check deletion receipt</button>}
    {review && <div role="status">
      <p>{preparation ? 'Review prepared. No deletion has been requested with this receipt.' :
        review.receipt.state==='needs_attention' ? 'Deletion requested. Contact privacy help for an update.' :
        'Deletion requested. This receipt cannot verify that all data has been erased.'}</p>
      <p>Receipt access ends {new Date(review.receipt.receipt_expires_at*1000).toLocaleString()}.</p>
    </div>}
    {owner && !review?.disclosure && (!intent || preparation || retryPrepare) &&
      <button type="button" disabled={busy} className="cc-secondary" onClick={()=>void act('prepare')}>Review deletion request</button>}
    {busy && <p role="status">Checking request…</p>}
    {error && <p role="alert">{error}</p>}
    {owner && review?.disclosure && <div className="cc-closure-review">
      <ul>{review.disclosure.map((text,i)=><li key={i}>{text}</li>)}</ul>
      <p>Review expires {new Date(review.receipt.prepare_expires_at*1000).toLocaleTimeString()}. This device keeps a private receipt for up to seven days.</p>
      <label className="cc-label">Type {DELETE_PHRASE}
        <input autoComplete="off" spellCheck={false} value={phrase} onChange={e=>setPhrase(e.target.value)}/>
      </label>
      <label className="cc-label">Current password for deletion
        <input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
      </label>
      <button type="button" className="cc-secondary" disabled={!ready} onClick={()=>void act('confirm')}>Close access and request deletion</button>
      <button type="button" className="cc-text-button" onClick={()=>{setReview(undefined);setPhrase('');setPassword('');}}>Cancel review</button>
    </div>}
  </section>;
}
