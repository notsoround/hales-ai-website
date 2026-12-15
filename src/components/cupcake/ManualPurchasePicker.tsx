import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { accountData } from './accountSession';
import { dateText, purchaseMoney, type Purchase } from './bankPurchaseModel';
import { agreement, dayText, lookAlikes, LOOK_ALIKE_NOTE, receiptAmountFact, receiptDateFact } from './receiptFacts';
import { FactText } from './ReceiptFact';
import './manual-purchase-picker.css';

type ReceiptSummary = {
  id: string; merchant: string | null; date: string | null; total: number | null; currency: string | null;
  expectedTotal?: number | null; grandTotal?: number | null; matchRevision?: number;
};

function unavailable(purchase: Purchase) {
  if (purchase.removed) return 'Removed by bank';
  if (purchase.matchConflict) return 'Link needs review';
  if (purchase.matchedReceiptId) return 'Already linked';
  if (purchase.pending) return 'Pending';
  if (!Number.isFinite(purchase.amount)) return 'Amount unavailable';
  return '';
}

export function ManualPurchasePicker({ receipt, initialTransaction, onMatched }: { receipt: ReceiptSummary; initialTransaction?: string; onMatched: () => void }) {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<Purchase[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Purchase | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const savingNow = useRef(false);
  const review = useRef<HTMLElement>(null);
  const lastPurchase = useRef<string | null>(null);
  const returnTo = useRef<HTMLButtonElement>(null);

  // An empty query returns the owner's latest saved purchases, with the same cursor as bank history.
  const search = useCallback(async (term: string, next?: string) => {
    if (savingNow.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError(''); setLoading(true); setSelected(null); setInput(term); setQuery(term);
    if (!next) { setRows(null); setCursor(null); }
    try {
      const page = await accountData<{ purchases: Purchase[]; nextCursor?: string | null }>({
        action: 'bank_purchase_list', ...(term && { query: term }), limit: 12, ...(next && { cursor: next }),
      }, controller.signal);
      if (controller.signal.aborted) return;
      setRows(prev => next ? [...new Map([...(prev || []), ...page.purchases].map(row => [row.transactionId, row])).values()] : page.purchases);
      setCursor(page.nextCursor || null);
    } catch {
      if (!controller.signal.aborted) setError('Couldn’t search your saved bank purchases. Try again.');
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    if (!initialTransaction) {
      void search('');
      return () => request.current?.abort();
    }
    const controller = new AbortController();
    request.current = controller;
    setSelected(null); setLoading(true); setError('');
    accountData<{purchase: Purchase}>({ action: 'bank_purchase_get', transactionId: initialTransaction }, controller.signal)
      .then(({purchase}) => {
        if (controller.signal.aborted) return;
        if (purchase.transactionId !== initialTransaction || unavailable(purchase)) throw Error('Purchase unavailable');
        setSelected(purchase);
      })
      .catch(() => { if (!controller.signal.aborted) setError('This bank purchase is unavailable to match. Choose another.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => request.current?.abort();
  }, [initialTransaction, search]);

  useEffect(() => {
    const target = selected ? review.current : returnTo.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    // Keep the receipt and Back control in view with the confirmation when the whole comparison fits.
    const nav = selected && target.closest('.cc-receipt-selected')?.querySelector('.cc-receipt-nav');
    const dock = document.querySelector('.cc-account-nav')?.getBoundingClientRect().top || innerHeight;
    const top = nav?.getBoundingClientRect().top;
    const bottom = target.getBoundingClientRect().bottom;
    if (nav && top != null && bottom - top <= dock - 106 && (top < 80 || bottom > dock)) {
      nav.scrollIntoView({ block: 'start' });
    } else {
      target.scrollIntoView({ block: 'nearest' });
    }
    if (!selected) lastPurchase.current = null;
  }, [selected]);

  async function confirm() {
    if (!selected || savingNow.current || unavailable(selected)) return;
    savingNow.current = true; setSaving(true); setError('');
    try {
      const { merchant, date, authorizedDate, amount, currency, transactionId } = selected;
      const response = await accountData<{receipt: {id: string; matchedTransactionId: string | null}}>({
        action: 'receipt_manual_match', receiptId: receipt.id, transactionId,
        expectedRevision: receipt.matchRevision ?? 0, acknowledgeDifferences: true,
        expectedPurchase: { merchant, date, authorizedDate: authorizedDate ?? null, amount, currency },
      });
      if (response.receipt?.id !== receipt.id || response.receipt.matchedTransactionId !== transactionId)
        throw Error('Unconfirmed link');
      onMatched();
    } catch {
      setSelected(null); setRows(null); setCursor(null);
      setError('Couldn’t confirm this link. Reopen the receipt and search again to see its latest status.');
    } finally { savingNow.current = false; setSaving(false); }
  }

  function submit(event: FormEvent) { event.preventDefault(); void search(input.trim()); }
  const amount = receipt.expectedTotal ?? receipt.grandTotal ?? receipt.total;
  const shortcuts = [
    { label: 'Recent', term: '' },
    { label: 'Amount', term: amount?.toFixed(2) },
    { label: 'Merchant', term: receipt.merchant?.trim().slice(0,160) || undefined },
    { label: 'Date', term: dayText(receipt.date) ? receipt.date : undefined },
  ];
  const twins = lookAlikes(rows || []);
  const differences = selected ? agreement(receipt, selected).filter(check => check.state !== 'yes') : [];
  return <div className="cc-manual-purchase">
    {!selected && <form role="search" aria-label="Find a bank purchase" onSubmit={submit}>
      <div role="group" aria-label="Search by receipt detail" className="cc-purchase-shortcuts">
        {shortcuts.map(({ label, term }) => term != null && <button type="button" key={label}
          aria-pressed={query === term && input.trim() === term && !!rows} title={term || 'Recent bank purchases'}
          onClick={() => void search(term)}>{label}</button>)}
      </div>
      <div className="cc-purchase-query">
        <input type="search" aria-label="Merchant, amount, date or bank reference" placeholder="Search purchases" maxLength={160}
          value={input} onChange={event => {
            request.current?.abort();
            setLoading(false); setError(''); setRows(null); setCursor(null); setInput(event.target.value);
          }}/>
        <button type="submit" className="cc-secondary" aria-label="Search purchases" disabled={loading || saving}>
          <Search size={18} aria-hidden="true"/>
        </button>
      </div>
    </form>}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Searching saved purchases…</p>}
    {rows && !loading && !rows.length && !cursor && <p role="status">{query
      ? 'No saved purchase matches “' + query + '”. Try another detail.'
      : 'No saved purchases yet. Check again after your bank syncs.'}</p>}
    {rows && !selected && <div role="group" aria-label="Matching bank purchases">
      {rows.map(p => <button type="button" key={p.transactionId} className="cc-bank-purchase-row"
        disabled={!!unavailable(p) || loading || saving}
        ref={p.transactionId === lastPurchase.current ? returnTo : undefined}
        onClick={() => { lastPurchase.current = p.transactionId; setSelected(p); }}>
        <span><strong>{p.merchant || 'Merchant unavailable'}</strong>
          <small>{dateText(p.date)} · {unavailable(p) || 'Posted'}</small>
          <small>Ref {p.transactionId.slice(-8)}{twins.has(p.transactionId) && ' · Similar purchase'}</small>
        </span>
        <strong>{purchaseMoney(p.amount, p.currency)}</strong>
      </button>)}
      {twins.size > 0 && <p className="cc-receipt-hint cc-receipt-twins">{LOOK_ALIKE_NOTE}</p>}
      {cursor && <button type="button" className="cc-text-button" disabled={loading || saving} onClick={() => void search(query, cursor)}>Show more results</button>}
    </div>}
    {selected && <section ref={review} tabIndex={-1} aria-label="Confirm a manual match">
      <dl>
        <div className="cc-receipt-sr-only"><dt>Receipt</dt><dd>{receipt.merchant || 'Merchant not read'} · {receiptDateFact(receipt.date).text} · <FactText fact={receiptAmountFact(amount, receipt.currency)} /></dd></div>
        <div className="cc-manual-selected"><dt>Bank purchase</dt><dd>
          <strong>{selected.merchant || 'Merchant unavailable'}</strong>
          <span className="cc-receipt-nowrap">{purchaseMoney(selected.amount, selected.currency)}</span>
          <small>{selected.authorizedDate && selected.authorizedDate !== selected.date && <>Bought {dateText(selected.authorizedDate)} · </>}Posted {dateText(selected.date)} · <span className="cc-receipt-nowrap">Ref {selected.transactionId.slice(-8)}</span></small>
        </dd></div>
      </dl>
      {differences.length > 0 && <p className="cc-receipt-caution">{differences.map(check => check.text).join(' · ')}</p>}
      <p>Check the total, including any tip.</p>
      <div className="cc-action-row">
        <button type="button" className="cc-primary" disabled={saving} onClick={() => void confirm()}>{saving ? 'Linking…' : 'Confirm this match'}</button>
        <button type="button" className="cc-text-button" disabled={saving} onClick={() => rows ? setSelected(null) : void search('')}>{rows ? 'Back to results' : 'Choose another purchase'}</button>
      </div>
    </section>}
  </div>;
}
