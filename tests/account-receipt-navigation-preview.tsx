// Load the regular account app against an isolated synthetic bank and receipt ledger.
if (!import.meta.env.DEV) throw Error('Development fixture only');
const today = new Date().toISOString().slice(0, 10);
const receiptId = 'receipt_' + 'c'.repeat(32);
const matchedAtStart = 'receipt_' + 'd'.repeat(32);
const transactions = ['synthetic-a-1041', 'synthetic-b-1042', 'synthetic-c-1043'];
const original = { id: receiptId, merchant: 'Marina Market', date: today, createdAt: today + 'T11:00:00Z', subtotal: 21, tax: 1, total: 22, tip: 2, totalIncludesTip: false, grandTotal: 24, currency: 'USD', lineItems: [{ description:'Lunch',quantity:1,amount:24 }], status: 'extracted' };
const standard = { id: matchedAtStart, merchant: 'Harbor Bakery', date: today, createdAt: today + 'T08:00:00Z', total: 8, currency:'USD',tax:null,tip:null,lineItems:[{description:'Feta croissant',quantity:1,amount:8}],status:'matched',matchedTransactionId:transactions[2],matchMethod:'automatic' };
const partial = new URLSearchParams(location.search).get('reconcile') === 'partial';
const picker = new URLSearchParams(location.search).get('reconcile') === 'picker';
const weak = new URLSearchParams(location.search).get('reconcile') === 'weak';
const oldDay = new Date(Date.parse(today + 'T12:00:00Z') - 13 * 86400000).toISOString().slice(0, 10);
const chosen = () => sessionStorage.getItem('synthetic-receipt-match');
const receipts = () => [{ ...original, reviewArchivedAt: sessionStorage.getItem('synthetic-review-archive') || undefined, ...(partial && {date:null, currency:null}), status: chosen() ? 'matched' : 'extracted', matchedTransactionId: chosen(), matchMethod: chosen() ? 'confirmed' : null },standard];
const purchases = () => transactions.map((transactionId, index) => ({ transactionId, merchant: index < 2 ? 'Marina Market' : 'Harbor Bakery', date: weak && index < 2 ? oldDay : today, amount:index < 2 ? weak ? 31 : 24 : 8,currency:'USD',pending:false,matchedReceiptId:index === 2 ? matchedAtStart : chosen() === transactionId ? receiptId : null }));
const confirms: string[] = [];
const timingFixture = new URLSearchParams(location.search).get('reconcile') === 'timing';
const noSuggestedMatch = ['empty','weak'].includes(new URLSearchParams(location.search).get('reconcile') || '');
const scope = new URLSearchParams(location.search).get('syntheticOwner') === 'B' ? 'acc_synthetic_b' : 'acc_synthetic_a';
function respond(owner: string, body: Record<string, unknown>): object | undefined {
  if (owner !== scope) return;
  if (timingFixture && body.action === 'receipt_match_candidates') {
    const checkedAt=today+(sessionStorage.getItem('later-import') ? 'T22:00:00Z' : 'T08:00:00Z');
    return {receipt:receipts()[0], candidates:[], coverage:{complete:true,checkedAt,evaluatedAt:today+'T23:00:00Z',newestPurchaseDate:null,startDate:today,endDate:today}};
  }
  if (timingFixture && body.action === 'bank_purchase_list') return {purchases:[],nextCursor:null};
  if (body.action === 'bank_connection_status') return { configured:true,connections:[] };
  if (body.action === 'receipt_review_archive') {
    if (JSON.stringify(body.receiptIds) !== JSON.stringify([receiptId]) || typeof body.archived !== 'boolean' || chosen()) throw Error('Unexpected review change');
    if (body.archived) sessionStorage.setItem('synthetic-review-archive',new Date().toISOString());
    else sessionStorage.removeItem('synthetic-review-archive');
    return { receipts:[receipts()[0]] };
  }
  if (body.action === 'receipt_list') {
    const list = receipts();
    if (!noSuggestedMatch) return {receipts:list};
    const cash = {...original, id:'receipt_'+'e'.repeat(32), merchant:'Cash only fixture', printedPaymentMethod:'cash'};
    const unread = {...original, id:'receipt_'+'f'.repeat(32), merchant:'Unread fixture', status:'saved_unread'};
    return {receipts:[...list,cash,unread]};
  }
  if (body.action === 'spending_summary') {
    return {summary:{period:'day', currency:'USD', start:body.date, end:body.date,
      netCents:0, foodNetCents:0, postedCents:0, refundCents:0, cashCents:0, pendingCents:0,
      alertPendingCount:0, alertPendingCents:0, bankPendingCount:0, bankPendingCents:0,
      receiptBackedAlertPendingCents:0,receiptBackedAlertPendingCount:0, unverifiedPendingAlertCount:2,
      coverage:{status:'partial',bankComplete:true,bankCheckedAt:'2026-11-11T14:00:00Z'}}};
  }
  if (body.action === 'bank_purchase_list') {
    const term = String(body.query || '').trim().toLowerCase();
    if (picker) {
      const [a,b,linked] = purchases();
      const pending = {...a,transactionId:'pending-005',merchant:'Not yet posted',pending:true};
      const removed = {...a,transactionId:'removed-006',merchant:'Previous card charge',removed:true};
      const conflict = {...a,transactionId:'conflict-007',merchant:'Conflicting receipt',matchConflict:true};
      if (body.cursor) {
        if (term || body.cursor !== 'saved-page-2') throw Error('Unexpected synthetic page');
        return { purchases:[a,b], nextCursor:null };
      }
      if (!term) return { purchases:[a,linked,pending,removed,conflict], nextCursor:'saved-page-2' };
      return {purchases:[a,b,linked].filter(p=>[p.merchant,p.date,p.transactionId,p.amount.toFixed(2)].some(value=>value.toLowerCase().includes(term))),nextCursor:null};
    }
    const latest = sessionStorage.getItem('simulateAlertRefresh') ? [{receivedAt:new Date().toISOString(),merchant:'Blue Sky Cafe'}] : [];
    return {cardActivity:{alerts:[...latest,{receivedAt:new Date(Date.now()-120000).toISOString(),merchant:null},
      {receivedAt:new Date(Date.now()-180000).toISOString(),merchant:'Silver Cafe'}],more:false},
      purchases:purchases().filter(p=>[p.merchant,p.amount,p.transactionId,p.date].some(value=>String(value).toLowerCase().includes(term))),hasMore:false,nextCursor:null};
  }
  if (body.action === 'receipt_manual_match') {
    const row=purchases().find(p=>p.transactionId===body.transactionId);
    const expected=body.expectedPurchase as Record<string,unknown> | null;
    if (!row || row.matchedReceiptId || body.receiptId!==receiptId || body.acknowledgeDifferences!==true || body.expectedRevision!==0 ||
        !expected || expected.merchant!==row.merchant || expected.amount!==row.amount || expected.currency!==row.currency || expected.date!==row.date || expected.authorizedDate!==null)
      throw Error('Unexpected synthetic manual match');
    confirms.push(row.transactionId);sessionStorage.setItem('synthetic-receipt-match',row.transactionId);return {receipt:receipts()[0]};
  }
  if (body.action === 'bank_purchase_get') {
    const purchase=purchases().find(p=>p.transactionId===body.transactionId);
    if (!purchase) throw Error('Unknown synthetic purchase');
    return {purchase,receiptCandidates: noSuggestedMatch || purchase.matchedReceiptId || chosen() ? [] : [{receiptId,merchant:original.merchant,date:today,total:24,currency:'USD',exactAmount:true,exactCurrency:true,dateDifferenceDays:0}]};
  }
  if(body.action==='receipt_get') return {receipt:receipts().find(r=>r.id===body.receiptId)};
  // The match deck asks about each unmatched receipt in turn; only the Marina receipt has purchases to offer.
  if(body.action==='receipt_match_candidates' && body.receiptId!==receiptId) {
    const other={...original, id:String(body.receiptId), merchant:'Cash only fixture', printedPaymentMethod:'cash'};
    if(!noSuggestedMatch || body.receiptId!=='receipt_'+'e'.repeat(32)) throw Error('Unknown synthetic receipt');
    return {receipt:other,candidates:[],coverage:{complete:true}};
  }
  if(body.action==='receipt_match_candidates' && picker)
    return {receipt:receipts()[0],candidates:purchases().slice(0,2).map(p=>({...p,exactAmount:true,exactCurrency:true,requiresAcknowledgment:true})),coverage:{complete:true}};
  if(body.action==='receipt_match_candidates' && partial) return {receipt:receipts()[0], candidates:[], suggestedPurchases:[purchases()[0]],coverage:{complete:false}};
  if(body.action==='receipt_match_candidates') return {receipt:receipts()[0], candidates:noSuggestedMatch ? [] : purchases().slice(0,2).map(p=>({...p,exactAmount:true,exactCurrency:true})),coverage:{complete:true,startDate:today,endDate:today}};
  if(body.action==='receipt_confirm_match') {
    if(body.receiptId!==receiptId||!transactions.slice(0,2).includes(String(body.transactionId))) throw Error('Unexpected synthetic match');
    confirms.push(String(body.transactionId));sessionStorage.setItem('synthetic-receipt-match',String(body.transactionId));return {receipt:receipts()[0]};
  }
  if(body.action==='receipt_unlink_match') {
    if(body.receiptId!==receiptId||body.transactionId!==chosen()) throw Error('Wrong synthetic link');
    sessionStorage.removeItem('synthetic-receipt-match');
    return {receipt:receipts()[0]};
  }
  if (body.action === 'receipt_meal_choices' || body.action === 'receipt_meal_set') {
    const mealId = 'meal_' + 'a'.repeat(32);
    if (body.receiptId !== matchedAtStart) return { linkedMealId:null, meals:[], truncated:false };
    let linked = sessionStorage.getItem('synthetic-bakery-meal');
    if (body.action === 'receipt_meal_set') {
      if (body.previousMealId !== linked || (body.mealId !== mealId && body.mealId !== null)) throw Error('Unexpected meal change');
      linked = body.mealId as string | null;
      if (linked) sessionStorage.setItem('synthetic-bakery-meal',linked);
      else sessionStorage.removeItem('synthetic-bakery-meal');
    }
    return {linkedMealId:linked,suggestedMealId:linked ? null : mealId,truncated:false,
      meals:[{id:mealId,description:'Feta croissant',consumedAt:today + 'T13:00:00Z'}]};
  }
}
localStorage.setItem('synthetic-account-server',scope);
Object.assign(window,{syntheticReceiptNavigation:respond,receiptNavFixture:{receiptId,matchedAtStart,transactions,confirms}});
await import('./account-browser-preview');
export {};
