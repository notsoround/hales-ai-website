import { useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { accountData, AccountRequestError } from '../accountSession';
import { notifyDataChanged, useDataChanged } from '../dataChanges';
import { receiptWorkspaceUrl } from '../receiptNavigation';
import { dateLabel, isCashReceipt, parseCashAmount, spendMoney, type CashPurchase, type CashReceipt } from '../spendingSummary';

export function CashEntries({date}: {date: string}) {
  const [open, setOpen] = useState(false);
  return <details className="cc-spend-cash" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Cash entries <small>· {dateLabel(date)}</small></summary>
    {open && <CashDay date={date}/>}
  </details>;
}

function CashDay({date}: {date: string}) {
  const [purchases, setPurchases] = useState<CashPurchase[] | null>(null);
  const [receipts, setReceipts] = useState<CashReceipt[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [receiptError, setReceiptError] = useState(false);
  const [mode, setMode] = useState<'new' | string | null>(null);
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<'food'|'other'>('other');
  const [receiptId, setReceiptId] = useState('');
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [retryBody, setRetryBody] = useState<Record<string, unknown> | null>(null);
  const retrying = retryBody !== null;
  const [message, setMessage] = useState('');
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const [requestId, setRequestId] = useState('');
  const wantsReceipts = mode !== null;
  useDataChanged(['purchase'], refresh);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false); setPurchases(null);
    accountData<{purchases: CashPurchase[]}>({action:'cash_purchase_list',date}, controller.signal)
      .then(result => {
        if (!Array.isArray(result.purchases)) throw Error('Cash list unavailable');
        if (!controller.signal.aborted) setPurchases(result.purchases.filter(row => row.date === date));
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [date, revision]);
  useEffect(() => {
    if (!wantsReceipts) return;
    const controller = new AbortController();
    setReceiptError(false); setReceipts(null);
    accountData<{receipts: CashReceipt[]}>({action:'receipt_list'}, controller.signal)
      .then(result => {
        if (!Array.isArray(result.receipts)) throw Error('Receipt list unavailable');
        if (!controller.signal.aborted) setReceipts(result.receipts);
      }).catch(() => { if (!controller.signal.aborted) setReceiptError(true); });
    return () => controller.abort();
  }, [wantsReceipts, revision]);
  const attachedIds = new Set(purchases?.flatMap(p => p.receiptId ? [p.receiptId] : []));
  const target = purchases?.find(p => p.id === mode);
  const cents = mode === 'new' ? parseCashAmount(amount) : target?.amountCents ?? null;
  const similar = mode === 'new' && cents !== null ? purchases?.filter(row => row.amountCents === cents) ?? [] : [];
  const existing = mode === 'new' ? similar.find(row => row.id === choice) : target;
  const options = receipts?.filter(r => !attachedIds.has(r.id) && isCashReceipt(r,date,cents)) ?? [];
  const selectedReceipt = options.find(r => r.id === receiptId);
  const newEntry = mode === 'new' && !existing;
  const separateChoice = 'separate:' + similar.map(row => row.id).sort().join(',');
  const duplicateChoiceMade = !similar.length || choice === separateChoice || !!existing;
  const canSave = purchases !== null && !failed && !busy && (newEntry
    ? !!merchant.trim() && cents !== null && duplicateChoiceMade && (!receiptId || !!selectedReceipt)
    : !!existing && !existing.receiptId && !!selectedReceipt);
  const start = (value: string) => {
    setMode(value); setReceiptId(''); setChoice(''); setMerchant(''); setAmount(''); setCategory('other');
    setRequestId(crypto.randomUUID()); setRetryBody(null); setMessage('');
  };
  async function save(event: FormEvent) {
    event.preventDefault();
    if ((!retrying && !canSave) || lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    const body = retryBody ?? (existing
        ? {action:'cash_purchase_attach',purchaseId:existing.id,receiptId}
        : {action:'cash_purchase_save',requestId,date,amountCents:cents,merchant:merchant.trim(),category,...(receiptId ? {receiptId} : {}),
          ...(similar.length && choice === separateChoice ? {separateFromIds:similar.map(row => row.id)} : {})});
    try {
      const result = await accountData<{purchase: CashPurchase}>(body);
      if (!result.purchase?.id) throw Error('Unconfirmed save');
      setMessage(existing ? 'Receipt attached to the existing cash entry.' : 'Cash purchase saved.');
      setMode(null); setRetryBody(null); notifyDataChanged('purchase');
    } catch (error) {
      if (error instanceof AccountRequestError && error.code === 'cash_possible_duplicate') {
        setRetryBody(null); setChoice(''); refresh();
        setMessage('Another cash entry has this amount. Check the entries below before saving.');
        return;
      }
      if (error instanceof AccountRequestError && /^(cash_|receipt_)/.test(error.code)) {
        setRetryBody(null); setReceiptId(''); refresh();
        setMessage('Cupcake couldn’t accept this entry. Check the amount, date and receipt before saving.');
        return;
      }
      setRetryBody(body);
      setMessage('Couldn’t confirm the save. Retry the same request or cancel and check your cash entries.');
    } finally { lock.current = false; setBusy(false); }
  }
  return <div className="cc-cash-day">
    {failed ? <p>Couldn’t check cash entries. <button type="button" className="cc-text-button" onClick={refresh}>Retry cash entries</button></p> : purchases === null ? <p>Checking cash entries…</p> : <>
      {purchases.length === 0 ? <p>No manual cash entries on {dateLabel(date)}.</p> : <ul className="cc-cash-list" aria-label="Saved cash entries">{purchases.map(p =>
        <li key={p.id}><span><b>{p.merchant}</b> · {spendMoney(p.amountCents)}</span>{p.receiptId
          ? <a href={receiptWorkspaceUrl({receipt:p.receiptId})}>View receipt</a>
          : <button type="button" className="cc-text-button" disabled={busy || mode !== null} aria-label={'Attach receipt to ' + p.merchant} onClick={() => start(p.id)}>Attach receipt</button>}</li>)}</ul>}
      {!mode && <button className="cc-secondary" type="button" onClick={() => start('new')}>Log cash</button>}
    </>}
    {mode && <form onSubmit={save}>
      <h3>{mode === 'new' ? 'Log cash' : 'Attach receipt'} · {dateLabel(date)}</h3>
      {mode === 'new' && <fieldset disabled={busy || retrying}>
        <label>Amount (USD)<input required type="text" inputMode="decimal" placeholder="0.00" value={amount} onChange={e => { setAmount(e.target.value); setChoice(''); setReceiptId(''); }}/></label>
        <label>Merchant or description<input type="text" maxLength={160} value={merchant} onChange={e => setMerchant(e.target.value)}/></label>
        <label>Category<select aria-label="Category" value={category} onChange={e => setCategory(e.target.value === 'food' ? 'food' : 'other')}><option value="other">Other</option><option value="food">Food</option></select></label>
        {!!similar.length && <fieldset className="cc-cash-collision"><legend>Already recorded this amount?</legend>
          {similar.map(p => <label key={p.id}><input type="radio" name="spend-cash-choice" checked={choice === p.id} onChange={() => setChoice(p.id)}/>
            <span>{p.merchant} · {spendMoney(p.amountCents)}{p.receiptId ? ' · Receipt attached' : ''}</span></label>)}
          <label><input type="radio" name="spend-cash-choice" checked={choice === separateChoice} onChange={() => setChoice(separateChoice)}/>This is a separate purchase</label>
        </fieldset>}
      </fieldset>}
      {existing?.receiptId ? <p>This entry already has a receipt. <a href={receiptWorkspaceUrl({receipt:existing.receiptId})}>View receipt</a></p> : <>
        <label>{existing ? 'Receipt to attach' : 'Receipt (optional)'}<select aria-label={existing ? 'Receipt to attach' : 'Receipt (optional)'} value={receiptId} disabled={busy || retrying || !options.length} onChange={e => setReceiptId(e.target.value)}>
          <option value="">{existing ? 'Choose receipt' : 'No receipt'}</option>{options.map(r => <option key={r.id} value={r.id}>
            {r.merchant || 'Receipt'} · {spendMoney(Math.round((r.expectedTotal ?? r.grandTotal ?? r.total)! * 100))}{r.printedPaymentMethod === 'mixed' ? ' · Split payment' : ''}
          </option>)}</select></label>
        {receiptError && <p>Couldn’t load receipts. <button type="button" className="cc-text-button" onClick={refresh}>Retry receipts</button></p>}
        {receipts && !options.length && cents !== null && <p>No eligible receipt for this date and amount. <a href={receiptWorkspaceUrl({})}>Open receipts to mark a payment as cash</a>.</p>}
      </>}
      <div className="cc-cash-actions"><button className="cc-secondary" type="button" disabled={busy} onClick={() => { setMode(null); setRetryBody(null); setMessage(''); refresh(); }}>Cancel</button>
        <button className="cc-primary" type="submit" disabled={busy || (!retrying && !canSave)}>{busy ? 'Saving…' : retrying ? 'Retry save' : existing || mode !== 'new' ? 'Attach receipt' : 'Save cash purchase'}</button></div>
    </form>}
    {message && <p role="status">{message}</p>}
  </div>;
}
