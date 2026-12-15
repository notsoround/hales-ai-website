import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { accountData } from './accountSession';
import { type Purchase } from './bankPurchaseModel';
import { purchaseLinkClick, receiptWorkspaceUrl, type ReceiptRoute } from './receiptNavigation';
import { receiptAmountFact, receiptDateFact } from './receiptFacts';
import { FactText } from './ReceiptFact';
import { savedReceiptChoices, searchReceipts, type SavedReceipt } from './savedReceiptChoices';
import './manual-purchase-picker.css';

const pageSize = 12;
type Filter = 'all' | 'sameTotal' | 'nearby';

export function SavedReceiptPicker({ purchase, cashReceiptIds, returningId, onNavigate }: {
  purchase: Purchase; cashReceiptIds?: ReadonlySet<string>; returningId?: string; onNavigate: (route: ReceiptRoute) => void;
}) {
  const picker = useRef<HTMLDivElement>(null);
  const [receipts, setReceipts] = useState<SavedReceipt[] | null>(null);
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  // A comparison can return here with an archived selection. Keep that list in view.
  const [browseArchive, setBrowseArchive] = useState<boolean | null>(null);
  const [limit, setLimit] = useState(pageSize);
  const [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    accountData<{receipts: SavedReceipt[]}>({action:'receipt_list'}, controller.signal).then(result => {
      if (!Array.isArray(result.receipts)) throw Error('Receipt list unavailable');
      if (!controller.signal.aborted) setReceipts(result.receipts);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [retry]);

  useLayoutEffect(() => {
    // Position the purchase and the first result together above the phone dock.
    if (!receipts || returningId || !window.matchMedia('(max-width: 600px)').matches) return;
    const card = picker.current?.closest('.cc-bank-purchases');
    if (card && !picker.current?.contains(document.activeElement)) card.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [receipts, returningId]);

  const { choices, unavailableCounts } = useMemo(() => savedReceiptChoices(receipts || [], purchase, cashReceiptIds),
    [receipts, purchase, cashReceiptIds]);
  // Explicit searches span both lists. Browsing or previewing never changes a receipt.
  const archived = choices.filter(c => c.receipt.reviewArchivedAt).length;
  const archiveOpen = !!archived && (browseArchive ?? choices.some(c => c.receipt.id === returningId && c.receipt.reviewArchivedAt));
  const results = term.trim() ? searchReceipts(choices, term) :
    choices.filter(c => !!c.receipt.reviewArchivedAt === archiveOpen);
  const filters = { all: results, sameTotal: results.filter(c => c.sameTotal), nearby: results.filter(c => c.nearby) };
  const matches = filters[filter];
  const show = (next: Filter) => { setFilter(next); setLimit(pageSize); };
  const reset = () => { setTerm(''); show('all'); };
  const returning = returningId && !term && filter === 'all' ? matches.findIndex(c => c.receipt.id === returningId) : -1;
  const shown = Math.max(limit, returning + 1);
  return <div ref={picker} className="cc-manual-purchase cc-receipt-finder">
    <form role="search" aria-label="Find a saved receipt" onSubmit={event => event.preventDefault()}>
      <label><Search size={17} aria-hidden="true"/>
        <input type="search" value={term} aria-label="Merchant, date or amount" placeholder="Merchant, date or amount"
          autoComplete="off" maxLength={160} onChange={event => { setTerm(event.target.value); setLimit(pageSize); }}/>
      </label>
    </form>
    {failed ? <p role="alert">Couldn’t load saved receipts. <button type="button" className="cc-text-button" onClick={() => setRetry(value => value+1)}>Try again</button></p> :
      !receipts ? <p role="status">Loading saved receipts…</p> : <>
        {(results.length > 1 || filter !== 'all') && <div className="cc-receipt-find-filters" role="group" aria-label="Filter available receipts">
          {([['all','All'],['sameTotal','Same total'],['nearby','±3 days']] as const).map(([key,label]) =>
            <button type="button" key={key} aria-pressed={filter === key} onClick={() => show(key)}>{label} <span>{filters[key].length}</span></button>)}
        </div>}
        {receipts.length >= 200 && <p className="cc-muted cc-small">Search covers your latest 200 saved receipts.</p>}
        {!matches.length && <div role="status">
          <p>{term.trim() ? 'No available saved receipts match your search.' : filter !== 'all' ? 'No receipts in this filter.' : archived ? 'No open receipts.' : 'No receipts available to match.'}</p>
          {(term || filter !== 'all') && <button type="button" className="cc-text-button" onClick={reset}>Reset search</button>}
        </div>}
        {(!!unavailableCounts.size || !!archived) && <div className="cc-receipt-browse">
          {!!archived && !term.trim() && <button type="button" className="cc-text-button"
            aria-pressed={archiveOpen} onClick={() => { setBrowseArchive(!archiveOpen); show('all'); }}>
            {archiveOpen ? 'Hide archived' : `Show ${archived} archived`}
          </button>}
          <details className="cc-receipt-exclusions">
            <summary>{unavailableCounts.size ? (receipts.length - choices.length) + ' unavailable' : 'About archived receipts'}</summary>
            {!!archived && <p>Search to include archived receipts. Confirming a match brings the receipt back.</p>}
            {!!unavailableCounts.size && <p>{Array.from(unavailableCounts, ([reason,n]) => n + ' ' + reason).join(' · ')}</p>}
            <a href={receiptWorkspaceUrl({})} onClick={event => purchaseLinkClick(event, () => onNavigate({}))}>Review saved receipts</a>
          </details>
        </div>}
        {matches.slice(0, shown).map(({receipt, amount}) => {
          const route = {receipt:receipt.id, transaction:purchase.transactionId, manual:true};
          return <a key={receipt.id} className="cc-bank-purchase-row" href={receiptWorkspaceUrl(route)}
            data-receipt-control={'pick-' + receipt.id} onClick={event => purchaseLinkClick(event, () => onNavigate(route))}>
            <span>
              {receipt.reviewArchivedAt && <small className="cc-receipt-archive-label">Archived</small>}
              <strong>{receipt.merchant || 'Merchant not read'}</strong><small>{receiptDateFact(receipt.date).text}</small>
              {receipt.subtotal != null && receipt.subtotal !== amount && receipt.subtotal !== receipt.total &&
                term.includes(String(receipt.subtotal)) && <small>Subtotal {receiptAmountFact(receipt.subtotal, receipt.currency).text}</small>}
              {receipt.total != null && receipt.total !== amount && <small>Printed {receiptAmountFact(receipt.total, receipt.currency).text}</small>}
            </span>
            <span><FactText fact={receiptAmountFact(amount, receipt.currency)} /> <ChevronRight size={15} aria-hidden="true"/></span>
          </a>;
        })}
        {matches.length > shown && <button type="button" className="cc-secondary" onClick={() => setLimit(shown + pageSize)}>Show more receipts</button>}
      </>}
  </div>;
}
