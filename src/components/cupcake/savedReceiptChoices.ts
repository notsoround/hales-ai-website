import { dateText, type Purchase } from './bankPurchaseModel';

export type SavedReceipt = {
  id: string; merchant: string | null; date: string | null; total: number | null; subtotal?: number | null;
  expectedTotal?: number | null; grandTotal?: number | null; currency: string | null; status: string;
  matchedTransactionId?: string | null; paidWithCash?: boolean; paymentMethod?: string | null;
  reviewArchivedAt?: string | null; printedPaymentMethod?: string | null; duplicateOf?: string | null; excludeFromTotals?: boolean;
};

function unavailable(receipt: SavedReceipt, cashReceiptIds?: ReadonlySet<string>) {
  if (receipt.matchedTransactionId || receipt.status === 'matched') return 'already matched';
  if (receipt.duplicateOf || receipt.excludeFromTotals) return 'duplicate or excluded';
  if (receipt.paidWithCash || cashReceiptIds?.has(receipt.id) ||
    ['cash','mixed','other'].includes(receipt.paymentMethod || receipt.printedPaymentMethod || '')) return 'cash or other payment';
  if (receipt.status !== 'extracted') return 'awaiting a complete read';
  return null;
}

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase().replace(/,/g,'').trim();
const asDay = (date: string | null) => date ? Date.parse(date.slice(0, 10) + 'T12:00:00Z') / 86400000 : NaN;
const amountTerm = (amount: number) => amount.toFixed(2);

// A broader search is for manual review only. Never promote an amount or date similarity to a match.
export function savedReceiptChoices(receipts: SavedReceipt[], purchase: Purchase, cashReceiptIds?: ReadonlySet<string>) {
  const unavailableCounts = new Map<string, number>();
  const day = asDay(purchase.authorizedDate || purchase.date);
  const choices = receipts.flatMap(receipt => {
    const reason = unavailable(receipt, cashReceiptIds);
    if (reason) {
      unavailableCounts.set(reason, (unavailableCounts.get(reason) || 0) + 1);
      return [];
    }
    const amount = receipt.expectedTotal ?? receipt.grandTotal ?? receipt.total;
    const sameTotal = amount != null && purchase.amount === amount && !!receipt.currency && purchase.currency === receipt.currency;
    const days = Math.abs(day - asDay(receipt.date));
    const nearby = days <= 3;
    const [y,m,d] = (receipt.date || '').slice(0, 10).split('-');
    const dates = d ? [receipt.date, dateText(receipt.date), m+'/'+d+'/'+y, Number(m)+'/'+Number(d)+'/'+y] : [];
    const index = normalize([receipt.merchant, receipt.currency, ...dates].join(' '));
    const amounts = [amount, receipt.total, receipt.subtotal].filter((n): n is number => n != null).map(amountTerm);
    return [{ receipt, amount, sameTotal, nearby, index, amounts, days: Number.isFinite(days) ? days : Infinity }];
  });
  // Preserve the server's newest-first order on equal evidence.
  choices.sort((a,b) => Number(b.sameTotal) - Number(a.sameTotal) || a.days - b.days);
  return { choices, unavailableCounts };
}

export function searchReceipts(choices: ReturnType<typeof savedReceiptChoices>['choices'], term: string) {
  const words = normalize(term).split(/\s+/).filter(Boolean);
  return choices.filter(({index, amounts}) => words.every(word => {
    const money = word.replace(/^\$/, '');
    if (/^\d+(\.\d{0,2})?$/.test(money)) {
      // Decimal and dollar searches refer to money. A bare integer may also be a day or a merchant number.
      if (amounts.some(value => value === Number(money).toFixed(2) || (money.includes('.') && value.startsWith(money)))) return true;
      if (word.includes('.') || word.startsWith('$')) return false;
    }
    return index.includes(word);
  }));
}
