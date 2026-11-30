import { validDay } from './nutritionModel';
import type { Receipt } from './receiptMatching';

export type Period = 'day' | 'week';
export type Summary = {
  period: Period; start: string; end: string; currency: 'USD';
  postedCents: number | null; cashCents: number | null; refundCents: number | null; pendingCents: number | null;
  netCents: number | null; foodNetCents: number | null; provisionalCashCents?: number | null;
  coverage: { status: 'complete' | 'partial' | 'unavailable'; bankComplete: boolean; bankCheckedAt?: string | null;
    unverifiedCurrencyCount: number; excludedNonUsdCount: number; unclassifiedCount: number; unresolvedCount: number; possibleDuplicateCashCount?: number };
};
export type CashPurchase = { id: string; date: string; merchant: string; amountCents: number; category: 'food' | 'other'; receiptId: string | null };
export type CashReceipt = Pick<Receipt, 'id'|'merchant'|'date'|'currency'|'total'|'grandTotal'|'expectedTotal'|'amountWarning'|'status'|'matchedTransactionId'|'paymentMethod'|'printedPaymentMethod'|'paidWithCash'> &
  { duplicateOf?: string | null; excludeFromTotals?: boolean; cashPurchaseId?: string | null };

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const spendMoney = (value: number | null | undefined) => typeof value === 'number' && Number.isSafeInteger(value) ? dollars.format(value / 100) : '—';
export const dateLabel = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(date + 'T12:00:00Z'));
export function checkedSummary(value: Summary | undefined, period: Period, date: string) {
  if (!value || value.currency !== 'USD' || value.period !== period || value.end !== date ||
      !validDay(value.start) || value.start > date || !['complete','partial','unavailable'].includes(value.coverage?.status)) throw Error('Spending summary unavailable');
  for (const amount of [value.postedCents,value.cashCents,value.refundCents,value.pendingCents,value.netCents,value.foodNetCents]) {
    if (amount !== null && !Number.isSafeInteger(amount)) throw Error('Missing spending amount');
  }
  if (value.coverage.status === 'unavailable') {
    return {...value, netCents:null, foodNetCents:null, postedCents:null, cashCents:null, refundCents:null, pendingCents:null};
  }
  return value;
}

export function parseCashAmount(value: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2,'0'));
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 999999999 ? cents : null;
}

export function isCashReceipt(receipt: CashReceipt, date: string, cents: number | null) {
  if (receipt.date !== date || receipt.currency !== 'USD' || receipt.duplicateOf || receipt.excludeFromTotals ||
      receipt.amountWarning || receipt.status !== 'extracted' || receipt.matchedTransactionId || receipt.cashPurchaseId || cents === null) return false;
  const total = receipt.expectedTotal ?? receipt.grandTotal ?? receipt.total;
  if (typeof total !== 'number' || !Number.isFinite(total)) return false;
  const receiptCents = Math.round(total * 100);
  const tender = receipt.paymentMethod || receipt.printedPaymentMethod || (receipt.paidWithCash ? 'cash' : null);
  if (tender === 'mixed') return cents < receiptCents;
  return tender === 'cash' && cents === receiptCents;
}
