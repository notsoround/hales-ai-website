import { useRef, useState } from 'react';
import { Check, ReceiptText } from 'lucide-react';
import { accountData } from './accountSession';
import { notifyDataChanged } from './dataChanges';
import { dayLabel } from './nutritionModel';
import { spendMoney } from './spendingSummary';
import { QuickLogReview, type QuickLogReviewProps } from './QuickLogReview';
import { useClockReport } from './useClockReport';
import { clockChargeLabel, purchaseIntent, suggestCharge } from './clockLog';
import { cue } from './feedback';

type Decision = 'confirm'|'reopen'|'note';
type Result = {transactionId:string;requestId:string;decision:Decision;matched:boolean};

export function ClockLogReview(props:QuickLogReviewProps) {
  const {context,text,onTextChange,onBusy,onClose,onSaved,requestId} = props;
  const {start='',end=''} = context;
  const {report,retry} = useClockReport({start,end,kind:'custom'});
  const [purchase,choose]=useState(!!context.transactionId || purchaseIntent(text));
  const [id,select]=useState<string>();
  const [saved,finish]=useState('');
  const [locked,setLocked]=useState(false);
  const [logged,setLogged]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const lock=useRef(false);
  const items=report?.spending?.reconciliation.items ?? [];
  const row=id===undefined ? suggestCharge(items,context,text) : items.find(x=>x.transactionId===id);
  const pinned=!!context.transactionId;
  const conflict=row?.reason==='date_unverified'||row?.reason==='link_conflict';
  const canSave=!!row?.revision && text.trim() && text.length<=2000 && !busy;
  const save=async(decision:Decision)=>{
    if (!canSave || !row || lock.current) return;
    lock.current=true;
    setBusy(true);
    onBusy?.(true);
    setError(false);
    try {
      const result=await accountData<Result>({action:'clock_purchase_review',transactionId:row.transactionId,
        day:row.day,revision:row.revision,decision,reason:text.trim(),requestId});
      if (result.transactionId!==row.transactionId || result.requestId!==requestId || result.decision!==decision ||
          result.matched!==(decision==='note'?row.matched:decision==='confirm')) throw Error('Review not confirmed');
      finish((decision==='note'?'Explanation saved':decision==='reopen'?'Reopened':'Confirmed')+' · '+(row.merchant||'Bank purchase')+' · '+spendMoney(row.amountCents));
      onSaved?.();
      notifyDataChanged('purchase');
      cue('saved');
    } catch {
      setError(true);
    } finally {
      lock.current=false;
      onBusy?.(false);
      setBusy(false);
    }
  };

  if (saved) return <div className="cc-qlr">
    <strong role="status"><Check size={17}/>{saved}</strong>
    <p>View the reason in the charge’s history.</p>
    <button type="button" className="cc-primary cc-qlr-save" onClick={onClose}>Done</button>
  </div>;
  if (!purchase) return <>
    <QuickLogReview {...props} onBusy={b=>{if(b)setLocked(true);setBusy(b);onBusy?.(b);}} onSaved={()=>{onSaved?.();setLogged(true);}}/>
    {!logged && !busy && !locked && items.length>0 && <button className="cc-log-switch" type="button" onClick={()=>choose(true)}>
      <ReceiptText size={16}/> Explain a charge
    </button>}
  </>;
  const label = (day:string)=>dayLabel(day,{month:'short',day:'numeric'});
  return <div className="cc-qlr">
    {report===undefined ? <p role="status">Checking this period…</p> :
      !report?.spending ? <button type="button" className="cc-secondary" onClick={retry}>Reload charges</button> :
      pinned ? row ? <strong>{row.merchant||'Bank purchase'} · {spendMoney(row.amountCents)}</strong>
        : <p role="alert">This purchase changed. Close this and check it again.</p> :
      !items.length ? <p>No posted food charges in this period.</p> :
      <select className="cc-log-select" aria-label="Choose a charge" disabled={busy} value={row?.transactionId??''} onChange={e=>select(e.currentTarget.value)}>
        <option value="">Choose a charge</option>
        {items.map(c=><option key={c.transactionId} value={c.transactionId}>
          {label(c.day)} · {c.merchant||'Bank purchase'} · {spendMoney(c.amountCents)}{c.matched?' ✓':''}
        </option>)}
      </select>}
    {row && <p>{label(row.day)} · {clockChargeLabel(row)}{conflict?' · Review the receipt before confirming.':''}</p>}
    <textarea aria-label="Why this charge changed" value={text} disabled={busy} maxLength={2000} rows={3}
      placeholder="What was this for?" onChange={e=>onTextChange(e.currentTarget.value)}/>
    {row && <>
      {!conflict && <button className="cc-primary cc-qlr-save" type="button" disabled={!canSave} onClick={()=>void save(row.matched?'note':'confirm')}>
        {row.matched?'Save explanation':'Confirm purchase'}
      </button>}
      <button className="cc-secondary" type="button" disabled={!canSave} onClick={()=>void save(row.matched?'reopen':'note')}>
        {row.matched?'Reopen for review':'Save explanation only'}
      </button>
      <p>Updates Clock only. Bank amounts and receipts stay intact.</p>
    </>}
    {error && <p role="alert">Save wasn’t confirmed. Check the charge history before retrying.</p>}
    <button type="button" className="cc-log-switch" disabled={busy} onClick={()=>choose(false)}>Log food, exercise, a nap or a note</button>
  </div>;
}
