import type { ClockCharge } from './clockPeriod';
import type { QuickLogContext } from './quickLog';

export function clockChargeLabel(c:ClockCharge) {
  if (c.matched) {
    if (c.matchSource==='alert') return 'Bank + alert';
    if (c.matchSource==='review' || c.matchSource==='confirmed') return 'Confirmed';
    return c.receiptId ? 'Receipt matched' : 'Matched';
  }
  return c.matchSource==='reopened' ? 'Reopened' : c.reason==='date_unverified' ? 'Check receipt date' :
    c.reason==='link_conflict' ? 'Check receipt details' : c.reason==='suspected' ? 'Likely food' : 'Needs a match';
}

const tokens = (s:string) => s.toLowerCase().replace(/[’']/g,'').match(/[a-z0-9]+/g)?.filter(t=>t.length>1 && !['the','and','of','to','for','at','on','in','us'].includes(t)) ?? [];
export const purchaseIntent = (s:string) => /\b(?:reconcil\w+|bank|card|match(?:ed)?|charg\w+|transaction|receipt|purchase|paid|bought|tip|spent|refund|dollars?|mine|reopen)\b|\$/i.test(s);

// A suggestion never commits a decision. In particular a recurring merchant
// requires a selection, and a changed pinned row may not silently retarget.
export function suggestCharge(items:ClockCharge[], context:QuickLogContext, text:string) {
  if (context.transactionId) return items.find(c=>c.transactionId===context.transactionId &&
    c.day===context.day && c.amountCents===context.amountCents && c.merchant===context.merchant);
  const words = new Set(tokens(text));
  const candidates=items.filter(c=>{
    const name = tokens(c.merchant ?? '');
    return name.length>0 && name.every(w=>words.has(w));
  });
  return candidates.length===1 ? candidates[0] : undefined;
}
