import { useEffect, useReducer, useRef, useState } from 'react';
import { accountData } from '../accountSession';
import { notifyDataChanged, useDataChanged } from '../dataChanges';
import { receiptWorkspaceUrl } from '../receiptNavigation';
import { dateLabel, spendMoney } from '../spendingSummary';

type Decision = 'review' | 'same' | 'separate';
interface Pair {
  receiptId: string;
  originalReceiptId: string;
  amountCents: number;
  merchant: string;
  decision: Decision;
}

export function CashReceiptReview({date}: {date: string}) {
  const [open, setOpen] = useState(false);
  return <details className="cc-spend-cash" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Compare receipt photos <small>· {dateLabel(date)}</small></summary>
    {open && <ReviewList key={date} date={date}/>}
  </details>;
}

function ReviewList({date}: {date: string}) {
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const saving = useRef(false);
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  useDataChanged(['purchase'], refresh);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    accountData<{pairs: Pair[]}>({action:'cash_receipt_review_list', date}, controller.signal)
      .then(result => {
        if (!Array.isArray(result.pairs)) throw Error();
        if (!controller.signal.aborted) setPairs(result.pairs);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [date, revision]);

  async function decide(pair: Pair, decision: 'same' | 'separate' | 'undo') {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setMessage('');
    try {
      await accountData({
        action: 'cash_receipt_review_set', date, receiptId: pair.receiptId, originalReceiptId: pair.originalReceiptId,
        expectedDecision: pair.decision, decision
      });
      setMessage(decision === 'undo' ? 'Decision undone.' :
        decision === 'same' ? 'Both photos kept under one purchase.' : 'Marked as separate purchases.');
      notifyDataChanged('purchase');
    } catch {
      setMessage('Couldn’t confirm that decision. Check the latest status and try again.');
      refresh();
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <section aria-label="Cash receipt comparisons" className="cc-cash-day">
    {failed ? <p>Couldn’t load receipt comparisons. <button type="button" className="cc-text-button" onClick={refresh}>Retry comparisons</button></p> :
      !pairs ? <p>Checking photos…</p> :
      pairs.length === 0 ? <p>No matching cash receipt photos for this day.</p> :
      pairs.map(pair => <div key={pair.receiptId + '/' + pair.originalReceiptId} className="cc-cash-day">
        <b>{pair.merchant} · {spendMoney(pair.amountCents)}</b>
        <div className="cc-cash-actions">
          <a href={receiptWorkspaceUrl({receipt:pair.originalReceiptId})}>Original receipt</a>
          <a href={receiptWorkspaceUrl({receipt:pair.receiptId})}>Compare photo</a>
        </div>
        {pair.decision === 'review' ? <>
          <span>Did you photograph the same purchase twice?</span>
          <div className="cc-cash-actions">
            <button type="button" className="cc-primary" disabled={busy} onClick={() => decide(pair, 'same')}>Same purchase</button>
            <button type="button" className="cc-secondary" disabled={busy} onClick={() => decide(pair, 'separate')}>Two purchases</button>
          </div>
        </> : <div className="cc-cash-actions">
          <span>{pair.decision === 'same' ? 'Same purchase' : 'Separate purchases'}</span>
          <button type="button" className="cc-text-button" disabled={busy} onClick={() => decide(pair, 'undo')}>Undo decision</button>
        </div>}
      </div>)}
    <p role="status">{message}</p>
  </section>;
}
