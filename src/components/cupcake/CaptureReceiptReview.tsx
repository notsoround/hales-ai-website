import { useEffect, useState } from 'react';
import { ChevronRight, Receipt } from 'lucide-react';
import { receiptDraftStore, RECEIPT_DRAFTS_CHANGED } from './accountReceiptDraft';
import { useDataChanged } from './dataChanges';
import { libraryRequest } from './library';
import { personalStorage } from './personalStorage';
import { purchaseLinkClick, receiptWorkspaceUrl } from './receiptNavigation';

type ReceiptSummary = { reviewArchivedAt?: string; id: string; status?: string; matchedTransactionId?: string | null; paymentMethod?: string | null; paidWithCash?: boolean | null };
const CASH_RECEIPTS_KEY = 'cupcake-receipt-cash-v1';
function countUnmatchedReceipts(receipts: ReceiptSummary[] | undefined): number {
  if (!Array.isArray(receipts) || !receipts.length) return 0;
  let cashIds = new Set<string>();
  try {
    const raw = personalStorage('localStorage').getItem(CASH_RECEIPTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) cashIds = new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch { /* Ignore unavailable storage. */ }
  let count = 0;
  for (const r of receipts) {
    if (r.reviewArchivedAt || r.status === 'matched' || !!r.matchedTransactionId) continue;
    if (r.paymentMethod === 'cash' || r.paidWithCash === true || cashIds.has(r.id)) continue;
    count++;
  }
  return count;
}

export function CaptureReceiptReview({ count, onOpen }: { count?: number; onOpen?: () => void }) {
  const [revision, refresh] = useState(0);
  const [saved, setSaved] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<number | null>(null);
  useDataChanged(['purchase'], () => refresh(n => n + 1));
  useEffect(() => {
    const abort = new AbortController();
    if (count === undefined) {
      void libraryRequest<{ receipts?: ReceiptSummary[] }>({ action: 'receipt_list' })
        .then(data => { if (!abort.signal.aborted) setSaved(Array.isArray(data.receipts) ? countUnmatchedReceipts(data.receipts) : null); })
        .catch(() => { if (!abort.signal.aborted) setSaved(null); });
    }
    return () => abort.abort();
  }, [count, revision]);
  useEffect(() => {
    let current = true;
    const store = receiptDraftStore();
    const read = () => { void store.count().then(n => { if (current) setDrafts(n); }).catch(() => { if (current) setDrafts(null); }); };
    read();
    window.addEventListener(RECEIPT_DRAFTS_CHANGED, read);
    return () => { current = false; window.removeEventListener(RECEIPT_DRAFTS_CHANGED, read); };
  }, []);
  const savedCount = count ?? saved;
  function link(uploads: boolean, title: string, detail: string) {
    const href = receiptWorkspaceUrl({ uploads });
    return <a href={href} className="cc-snap-recent-item nx-capture-review-receipts" onClick={event => purchaseLinkClick(event, () => {
      if (!uploads && onOpen) { onOpen(); return; }
      const back = new URL(location.href);
      back.searchParams.set('view', 'review');
      history.replaceState({ ...history.state, scroll: window.scrollY }, '', back);
      history.pushState({ scroll: 0, ccCaptureReviewParent: true }, '', href);
      window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    })}><Receipt size={18} aria-hidden="true"/><span><strong>{title}</strong><small>{detail}</small></span><ChevronRight size={16} aria-hidden="true"/></a>;
  }
  return <>
    {drafts !== null && drafts > 0 && link(true, 'Resume receipt upload', `${drafts} pending on this device · open to review their status; nothing is uploaded by opening this list`)}
    {link(false, 'Review receipts', savedCount === null ? 'Open receipts and bank purchases' : savedCount === 0 ? 'Open saved receipts' :
      `${savedCount} saved ${savedCount === 1 ? 'receipt' : 'receipts'} without a bank match`)}
  </>;
}
