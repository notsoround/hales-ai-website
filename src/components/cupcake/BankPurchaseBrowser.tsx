import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronRight, FilePlus2, Search, X } from 'lucide-react';
import { accountData } from './accountSession';
import { useDataChanged } from './dataChanges';
import { purchaseLinkClick, receiptWorkspaceUrl, type ReceiptRoute } from './receiptNavigation';
import { purchaseMoney, dateText, type Purchase } from './bankPurchaseModel';
import { SavedReceiptPicker } from './SavedReceiptPicker';
import { linkedTo, lookAlikes, LOOK_ALIKE_NOTE, receiptAmountFact, receiptDateFact } from './receiptFacts';
import { CardActivity, type AlertHistory } from './CardActivity';
import { FactText } from './ReceiptFact';
import './bank-browser.css';

type PossibleReceipt = { receiptId: string; manualOnly?: boolean; merchant: string | null; date: string | null; total: number | null; currency: string | null; exactAmount: boolean; exactCurrency: boolean };
type PurchaseDetail = { purchase: Purchase; receiptCandidates: PossibleReceipt[]; candidatesComplete?: boolean };
type LinkedReceipt = { id: string; merchant: string | null; date: string | null; currency: string | null; total: number | null; grandTotal?: number | null; expectedTotal?: number | null; matchedTransactionId: string | null };
type PurchasePage = { cardActivity?: AlertHistory; purchases: Purchase[]; hasMore: boolean; nextCursor?: string | null };

export function BankPurchaseBrowser({ transaction, returnTarget, cashReceiptIds, onNavigate, onBack }: { transaction?: string; returnTarget?: string | null; cashReceiptIds?: ReadonlySet<string>; onNavigate: (route: ReceiptRoute) => void; onBack: () => void }) {
  const [detail, setDetail] = useState<PurchaseDetail | null>(null), [list, setList] = useState<Purchase[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null), [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState(''), [retry, setRetry] = useState(0), [loading, setLoading] = useState(true);
  // On Back, rebuild the picker from current eligibility without storing a financial search.
  const returningId = returnTarget?.startsWith('pick-') ? returnTarget.slice(5) : undefined;
  const [reconciling, setReconciling] = useState(!!returningId || !!returnTarget?.startsWith('suggest-'));
  const [finding, setFinding] = useState(!!returningId);
  const focusSearch = useRef(false);
  const [receipt, setReceipt] = useState<LinkedReceipt | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const reconcile = useRef<HTMLButtonElement>(null);
  const listHeader = useRef<HTMLDivElement>(null);
  const [activity, setActivity] = useState<AlertHistory>();
  const refresh = () => { setCursor(null); setRetry(value => value + 1); };
  useDataChanged(['purchase'], refresh);
  // Refresh the visible first page only. Never collapse a paged list or disrupt receipt matching.
  useEffect(() => {
    if (transaction || cursor || loading || error) return;
    const timer = window.setInterval(() => {
      const rect = listHeader.current?.getBoundingClientRect();
      if (document.visibilityState === 'visible' && rect && rect.bottom > 0 && rect.top < window.innerHeight) refresh();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [transaction, cursor, loading, error]);
  useEffect(() => {
    const abort = new AbortController(); setError(''); setLoading(true); setDetail(null);
    const load = async () => {
      if (transaction) {
        const data = await accountData<PurchaseDetail>({ action: 'bank_purchase_get', transactionId: transaction }, abort.signal);
        if (data.purchase?.transactionId !== transaction || !Array.isArray(data.receiptCandidates)) throw Error('This saved purchase could not be verified.');
        if (!abort.signal.aborted) setDetail(data);
      } else {
        const data = await accountData<PurchasePage>({ action: 'bank_purchase_list', limit: 30, ...(cursor ? { cursor } : {}) }, abort.signal);
        if (!Array.isArray(data.purchases)) throw Error('The saved purchases could not be loaded.');
        if (data.hasMore && (!data.nextCursor || data.nextCursor === cursor)) throw Error('The purchase list could not load its next page.');
        if (!abort.signal.aborted) {
          if (!cursor) setActivity(data.cardActivity);
          setList(previous => cursor ? [...new Map([...(previous || []), ...data.purchases].map(p => [p.transactionId, p])).values()] : data.purchases);
          setNextCursor(data.hasMore ? data.nextCursor! : null);
        }
      }
    };
    void load().catch(cause => { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'Saved purchases are unavailable.'); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [transaction, cursor, retry]);
  useEffect(() => { if (transaction) heading.current?.focus(); }, [transaction]);
  useEffect(() => {
    if (finding && focusSearch.current) choices.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus();
    else if (reconciling) choices.current?.focus({ preventScroll: true });
  }, [reconciling, finding]);
  // Show what the linked receipt says, so the link reads the same from the bank side as from the receipt side.
  const linkedReceiptId = detail?.purchase.matchConflict ? null : detail?.purchase.matchedReceiptId || null;
  useEffect(() => {
    setReceipt(null);
    if (!transaction || !linkedReceiptId) return;
    const abort = new AbortController();
    accountData<{ receipt: LinkedReceipt }>({ action: 'receipt_get', receiptId: linkedReceiptId }, abort.signal)
      .then(data => { if (!abort.signal.aborted && data.receipt?.id === linkedReceiptId && data.receipt.matchedTransactionId === transaction) setReceipt(data.receipt); })
      .catch(() => undefined);
    return () => abort.abort();
  }, [transaction, linkedReceiptId]);
  const linked = (route: ReceiptRoute, text: string, cls = 'cc-secondary') =>
    <a className={cls} href={receiptWorkspaceUrl(route)} onClick={event => purchaseLinkClick(event, () => onNavigate(route))}>{text}</a>;
  const purchase = detail?.purchase;
  const reviewing = reconciling && purchase && !purchase.matchConflict && !purchase.matchedReceiptId && !purchase.removed && !purchase.pending;
  const twins = list ? lookAlikes(list) : new Set<string>();
  const back = () => {
    if (!reviewing) { onBack(); return; }
    setReconciling(false);
    setFinding(false);
    requestAnimationFrame(() => reconcile.current?.focus({ preventScroll: true }));
  };

  return <section className="cc-card cc-bank-purchases" data-purchase-detail={transaction ? 'true' : undefined}
    aria-label={transaction ? 'Bank purchase' : 'Bank purchases'}>
    {transaction ? <div className="cc-bank-top">
      <button type="button" className="cc-text-button cc-receipt-back" onClick={back}>
        <ArrowLeft size={16} aria-hidden="true" />{reviewing ? 'Back to purchase' : 'Back'}
      </button>
      <h3 ref={heading} tabIndex={-1}>{reviewing ? 'Reconcile' : 'Bank purchase'}</h3>
    </div> :
      <div ref={listHeader} className="cc-bank-activity">
        <CardActivity activity={error ? undefined : activity} revision={retry} loading={loading} refresh={refresh} />
      </div>}
    {loading && (transaction || !list || cursor) && <p role="status">Loading saved {transaction ? 'purchase' : 'purchases'}…</p>}
    {error && <p role="alert">{error} <button type="button" className="cc-text-button" onClick={() => setRetry(value => value + 1)}>Try again</button></p>}
    {!transaction && !error && list && <>
      {list.length === 0 && !loading && <p>No saved bank purchases yet.</p>}
      {list.map(p => {
        const status = p.matchConflict ? 'Receipt link needs review' : p.removed ? 'Removed by bank'
          : p.pending ? 'Pending' : p.matchedReceiptId ? 'Receipt matched' : 'No receipt matched';
        const twin = twins.has(p.transactionId);
        return <a key={p.transactionId} className="cc-bank-purchase-row cc-bank-ledger-row"
          href={receiptWorkspaceUrl({ transaction: p.transactionId })}
          onClick={e => purchaseLinkClick(e, () => onNavigate({ transaction: p.transactionId }))}>
          <span>
            <strong>{p.merchant || 'Merchant unavailable'}</strong>
            <small>{dateText(p.date)} · <span className="cc-receipt-nowrap">Ref {p.transactionId.slice(-8)}</span></small>
            <small className="cc-bank-state" data-linked={status === 'Receipt matched' || undefined}>
              {status === 'Receipt matched' && <CheckCircle2 size={13} aria-hidden="true"/>}{status}
              {twin && <span> · Similar purchase</span>}
            </small>
          </span>
          <span>{purchaseMoney(p.amount,p.currency)} <ChevronRight size={15} aria-hidden="true" /></span>
        </a>;
      })}
      {twins.size > 0 && <p className="cc-receipt-hint cc-receipt-twins">{LOOK_ALIKE_NOTE}</p>}
      {nextCursor && <button className="cc-secondary" type="button" disabled={loading} onClick={() => setCursor(nextCursor)}>Show more purchases</button>}
    </>}
    {transaction && purchase && <>
      <div className="cc-receipt-heading cc-bank-summary"><div><h4>{purchase.merchant || 'Merchant unavailable'}</h4><p>{purchase.removed ? 'Removed by bank' : purchase.pending ? 'Pending' : 'Posted'} · {dateText(purchase.date)}</p></div><strong className="cc-receipt-nowrap">{purchaseMoney(purchase.amount,purchase.currency)}</strong></div>
      {purchase.authorizedDate && purchase.authorizedDate !== purchase.date && <p>Authorized {dateText(purchase.authorizedDate)}</p>}
      <details className="cc-receipt-evidence">
        <summary>Bank reference <span className="cc-bank-ref">…{purchase.transactionId.slice(-8)}</span></summary>
        <code>{purchase.transactionId}</code>
      </details>
      {purchase.matchConflict ? <p role="status">The saved receipt links disagree. Review the original receipts before changing a match.</p> : purchase.matchedReceiptId ? <>{receipt && <p className="cc-receipt-bank-line">Matched receipt: {receipt.merchant || 'Merchant not read'} · <FactText fact={receiptDateFact(receipt.date, linkedTo(receipt.id, transaction, purchase))} /> · <FactText fact={receiptAmountFact(receipt.expectedTotal ?? receipt.grandTotal ?? receipt.total, receipt.currency, linkedTo(receipt.id, transaction, purchase))} /></p>}{linked({ receipt: purchase.matchedReceiptId, transaction }, 'Open matched receipt')}</> : purchase.removed ? <p>The bank removed this purchase. It is unavailable for new matches.</p> : purchase.pending ? <p>Match a receipt once this purchase posts.</p> : <>
        {!reconciling && <button ref={reconcile} type="button" className="cc-primary" aria-expanded={false}
          onClick={() => { setReconciling(true); setFinding(false); }}>Reconcile</button>}
        {reconciling && <div className="cc-bank-choices" role="region" aria-label="Receipt options" tabIndex={-1} ref={choices}>
          <div className="cc-bank-search-tools">
            <button type="button" className={finding || detail.receiptCandidates.length ? 'cc-secondary' : 'cc-primary'}
              aria-expanded={finding} aria-label={finding ? 'Close receipt search' : 'Find a saved receipt'} onClick={event => {
                // Keep choices visible on touch screens until someone taps the search box.
                focusSearch.current = event.detail === 0 || !window.matchMedia('(pointer: coarse)').matches;
                setFinding(value => !value);
              }}>
              {finding ? <><X size={16} aria-hidden="true"/>Close search</> : <><Search size={16} aria-hidden="true"/>Find receipt</>}
            </button>
            <a className="cc-text-button" aria-label="Add a receipt" href={receiptWorkspaceUrl({uploads:true})}
              onClick={event => purchaseLinkClick(event, () => onNavigate({uploads:true}))}>
              <FilePlus2 size={17} aria-hidden="true"/>Add receipt
            </a>
          </div>
          {finding ? <SavedReceiptPicker purchase={purchase} cashReceiptIds={cashReceiptIds} returningId={returningId} onNavigate={onNavigate}/> : <>
            {detail.receiptCandidates.length === 0 ? <p role="status">{detail.candidatesComplete === false ? 'No match found among the receipts checked.' : 'No matching saved receipt found for this purchase.'}</p> : <h4>Suggested receipts</h4>}
            {detail.candidatesComplete === false && !!detail.receiptCandidates.length && <p className="cc-muted">Suggestions cover part of your receipt history.</p>}
            {detail.receiptCandidates.map(r => <a key={r.receiptId} data-receipt-control={'suggest-' + r.receiptId} className="cc-bank-purchase-row" href={receiptWorkspaceUrl({receipt:r.receiptId,transaction,manual:r.manualOnly})} onClick={e => purchaseLinkClick(e, () => onNavigate({receipt:r.receiptId,transaction,manual:r.manualOnly}))}>
              <span><strong>{r.merchant || 'Merchant unavailable'}</strong><small>{dateText(r.date)} · {r.manualOnly ? 'Check receipt details' : r.exactCurrency && r.exactAmount ? 'Exact amount' : 'Check amount and currency'}</small></span>
              <span>{purchaseMoney(r.total,r.currency)} <ChevronRight size={15} aria-hidden="true" /></span>
            </a>)}
          </>}
        </div>}
      </>}
    </>}
  </section>;
}
