import { useRef, useState } from 'react';
import { ChevronDown, Footprints, Wallet } from 'lucide-react';
import type { ClockDay, WeeklyPay } from './clockPeriod';
import { dateLabel, spendMoney } from './spendingSummary';
import { accountData } from './accountSession';
import { notifyDataChanged } from './dataChanges';
import { validDay } from './nutritionModel';

const pct = (n:number) => n.toLocaleString('en-US',{maximumFractionDigits:1})+'%';
const range = (a:string,b:string) => a===b ? dateLabel(a) : dateLabel(a)+' – '+dateLabel(b);

export function WeeklyPayLine({data,start,end}:{data:WeeklyPay;start:string;end:string}) {
  const {spendCents:spend,payCents:pay,spentPercent:spent,remainingCents:left,remainingPercent:margin,selectedSpendPercent:share}=data;
  if (!validDay(data.start) || !validDay(data.end) || data.start>start || data.end<end ||
      Date.parse(data.end)-Date.parse(data.start)>6*86400000 || !Number.isSafeInteger(spend) || spend===null) return null;
  const estimate=data.basis==='recentMedian';
  const known = pay!==null && Number.isSafeInteger(pay) && pay>0 && left!==null && left===pay-spend &&
    margin!==null && spent!==null && Number.isFinite(margin) && Number.isFinite(spent) &&
    Math.abs(100*spend/pay-spent)<=.051 && Math.abs(100*left/pay-margin)<=.051 &&
    (data.basis==='payroll' || (estimate && data.sampleWeeks>0));
  if (!known) return null;
  const over=left<0;
  const status=left===0?'Even':(over?'−':'+')+(margin===0?'<0.1%':pct(Math.abs(margin)));
  const whole=start===data.start && end===data.end;
  const title=estimate?'Est. weekly pay':'Weekly pay';
  const progress=Math.max(0,Math.min(100,spent));
  return <details className="cc-week-pay" data-over={over}>
    <summary>
      <Wallet size={17} aria-hidden="true"/>
      <span>{title}<small>{pct(spent)} spent{data.partial?' · Partial':''}</small></span>
      <b>{status}<small>{over?'over pay':left>0?'left':'on pay'}</small></b>
      <ChevronDown size={15} aria-hidden="true"/>
    </summary>
    <div className="cc-pay-detail">
      <div className="cc-pay-bar" aria-hidden="true"><i style={{width:progress+'%'}}/></div>
      <small>{range(data.start,data.end)}{data.weekToDate?' · Week so far':''}</small>
      <div><span>{estimate?'Est. take-home':'Take-home pay'}</span><strong>{spendMoney(pay)}</strong></div>
      <div><span>Net spending</span><strong>{spendMoney(spend)}</strong></div>
      <div><span>{over?'Over pay':left>0?'Under pay':'Even'}</span><strong>{spendMoney(Math.abs(left))}</strong></div>
      {!whole && share!==null && Number.isFinite(share) && <p>{range(start,end)} accounted for {pct(share)} of this week’s net spending.</p>}
      {estimate && <p>Pay hasn’t posted yet. Using the median of {data.sampleWeeks} prior weeks with payroll.</p>}
      {data.partial && <p>Partial data. {data.pendingCents>0?spendMoney(data.pendingCents)+' pending. ':''}The balance can change as transactions arrive.</p>}
      <p>Posted spending and confirmed cash, less refunds. Transfers and pending charges stay out. This comparison doesn’t change your Clock score.</p>
    </div>
  </details>;
}

type Revision = {revision:number;steps:number|null;previous:number|null;reason:string;at:string;source:string};
type StepState = {day:string;revision:number;steps:number|null;deviceSteps:number|null;requestId:string|null;history:Revision[];source:string|null};
const count=(n:number|null|undefined)=>n==null?'No reading':n.toLocaleString('en-US');

function StepHistory({row}:{row:ClockDay}) {
  const [state,set]=useState<StepState>();
  const [error,fail]=useState('');
  const [busy,working]=useState(false);
  const [confirm,ask]=useState(false);
  const pending=useRef(false);
  const request=useRef('');
  async function read() {
    if (state || pending.current) return;
    pending.current=true;
    fail('');
    try {
      const v=await accountData<StepState>({action:'clock_steps_get',day:row.date});
      if(v.day!==row.date || !Array.isArray(v.history) || v.revision!==row.stepRevision) throw Error();
      set(v);
    } catch { fail('Couldn’t verify this entry. Refresh Clock to try again.'); }
    finally { pending.current=false; }
  }
  async function restore() {
    if(!state || pending.current || !confirm || state.source!=='owner-reported') return;
    pending.current=true;
    working(true);
    fail('');
    try {
      request.current ||= crypto.randomUUID();
      const v=await accountData<StepState>({action:'clock_steps_restore',day:row.date,
        expectedRevision:state.revision,requestId:request.current,reason:'Restored device steps in Clock.'});
      if (v.day!==row.date || v.requestId!==request.current || v.revision!==state.revision+1 ||
          v.source==='owner-reported' || v.steps!==v.deviceSteps) throw Error();
      set(v);
      ask(false);
      notifyDataChanged('exercise');
    } catch { fail('Restore unconfirmed. Check the current count before retrying.'); }
    finally { pending.current=false;working(false); }
  }
  return <details className="cc-step-journal" onToggle={e=>{if(e.currentTarget.open) void read();}}>
    <summary><Footprints size={15} aria-hidden="true"/>{dateLabel(row.date)} · {count(row.steps)} steps · {row.stepSource==='owner-reported'?'Reported':'History'}</summary>
    {error && <p role="alert">{error}</p>}
    {!state && !error && <p role="status">Checking steps…</p>}
    {state && <>
      <p>Device total · {count(state.deviceSteps)}</p>
      {state.history.map(v=><div key={v.revision} className="cc-step-change">
        <b>{count(v.previous)} → {count(v.steps)}</b>
        <small>{new Date(v.at).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'})} CT</small>
        <p>{v.reason}</p>
      </div>)}
      {state.source==='owner-reported' && <div className="cc-step-restore">
        {!confirm ? <button type="button" onClick={()=>ask(true)}>Use device reading</button> : <>
          <p>{state.deviceSteps==null?'Remove this reported total? No device reading is available.':'Use '+count(state.deviceSteps)+' device steps instead?'}</p>
          <button type="button" disabled={busy} onClick={()=>void restore()}>Confirm restore</button>
          <button type="button" disabled={busy} onClick={()=>ask(false)}>Cancel</button>
        </>}
      </div>}
    </>}
  </details>;
}

export function StepReports({days}:{days:ClockDay[]}) {
  const rows=days.filter(d=>d.stepRevision).reverse();
  if(!rows.length)return null;
  const history=rows.map(row=><StepHistory row={row} key={row.date+'-'+row.stepRevision}/>);
  return rows.length===1 ? history : <details><summary>Step history ({rows.length})</summary>{history}</details>;
}
