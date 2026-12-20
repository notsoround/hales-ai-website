import { validDay } from './nutritionModel';
import type { Receipt } from './receiptMatching';

export type Period = 'day' | 'week';
type PendingSources = {
  bankPendingCents: number; bankPendingCount: number;
  alertPendingCents: number; alertPendingCount: number;
  receiptBackedAlertPendingCents: number; receiptBackedAlertPendingCount: number;
  unverifiedPendingAlertCount: number;
};
export type Summary = Partial<PendingSources> & {
  period: Period; start: string; end: string; currency: 'USD';
  uccuAlertPreview?: { reportedHundredths: number; count: number };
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
const bankCheckTime = new Intl.DateTimeFormat('en-US', {timeZone:'America/Chicago', month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short'});
export function bankCheckLabel(checkedAt?: string | null) {
  const time = checkedAt ? Date.parse(checkedAt) : NaN;
  return Number.isFinite(time) ? 'Cupcake checked bank data ' + bankCheckTime.format(time) + '.' : '';
}
function hasPendingSources(summary: Summary): summary is Summary & PendingSources {
  const fields = [summary.bankPendingCents,summary.bankPendingCount,summary.alertPendingCents,summary.alertPendingCount,
    summary.receiptBackedAlertPendingCents,summary.receiptBackedAlertPendingCount,summary.unverifiedPendingAlertCount];
  return fields.every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0);
}

export const alertExclusion = 'Currency unconfirmed · excluded from totals';

// Display only. The signed summary holds a number without a verified currency.
// Never infer a subtotal from individual alerts or combine it with USD amounts.
function uccuAlertLabel(summary: Summary) {
  const p = summary.uccuAlertPreview;
  if (!p || typeof p !== 'object' || Array.isArray(p) || summary.period !== 'day' ||
      summary.start !== summary.end || !validDay(summary.start) || summary.currency !== 'USD' ||
      summary.coverage.status !== 'partial' || summary.pendingCents === null ||
      !Number.isSafeInteger(summary.pendingCents) || summary.pendingCents < 0 ||
      !Number.isSafeInteger(p.count) || p.count <= 0 || p.count !== summary.unverifiedPendingAlertCount ||
      !Number.isSafeInteger(p.reportedHundredths) || p.reportedHundredths <= 0) return '';
  const whole = Math.floor(p.reportedHundredths / 100).toLocaleString('en-US');
  const amount = whole + '.' + String(p.reportedHundredths % 100).padStart(2, '0');
  return amount + (p.count === 1 ? ' in 1 UCCU alert' : ' across ' + p.count + ' UCCU alerts');
}

export function pendingActivity(summary: Summary) {
  const lines: {label: string; value: string}[] = [];
  if (summary.pendingCents === null || summary.coverage.status === 'unavailable') return {lines, note:'', preview:'', verified:'', alertLabel:''};
  lines.push({label:'Pending in verified USD',value:spendMoney(summary.pendingCents)});
  const split = hasPendingSources(summary);
  if (split) {
    lines.push({label:`Bank holds (${summary.bankPendingCount})`,value:spendMoney(summary.bankPendingCents)},
      {label:`Card alerts in USD (${summary.alertPendingCount})`,value:spendMoney(summary.alertPendingCents)});
    if (summary.receiptBackedAlertPendingCount > 0)
      lines.push({label:`Of those, backed by receipts (${summary.receiptBackedAlertPendingCount})`,value:spendMoney(summary.receiptBackedAlertPendingCents)});
  }
  const count = split ? summary.unverifiedPendingAlertCount : summary.coverage.unverifiedCurrencyCount;
  const noun = split ? 'card alert' : 'record';
  const alertLabel = uccuAlertLabel(summary);
  const note = alertLabel ? alertLabel + ' · ' + alertExclusion : count > 0 ? `${count} ${noun}${count === 1 ? '' : 's'} awaiting currency confirmation` : '';
  const verified = summary.pendingCents > 0 ? spendMoney(summary.pendingCents) + ' pending' : '';
  const preview = [verified,note].filter(Boolean).join(' · ');
  return {lines,note,preview,verified,alertLabel};
}

// A zero subtotal can hide activity whose currency is still unknown.
export function waitingOnAlerts(value: Summary | null) {
  return !!value && value.coverage.status === 'partial' && value.netCents === 0 &&
    !value.postedCents && !value.cashCents && !value.refundCents &&
    ((value.unverifiedPendingAlertCount || 0) > 0 || (value.alertPendingCount || 0) > 0);
}

export function checkedSummary(value: Summary | undefined, period: Period, date: string) {
  if (!value || value.currency !== 'USD' || value.period !== period || value.end !== date ||
      !validDay(value.start) || value.start > date || (period === 'day' && value.start !== date) || !['complete','partial','unavailable'].includes(value.coverage?.status)) throw Error('Spending summary unavailable');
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
