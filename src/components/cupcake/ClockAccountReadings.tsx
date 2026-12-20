import { useRef, useState } from 'react';
import { ChevronDown, Footprints, Wallet } from 'lucide-react';
import type { ClockDay, ClockSpending, PeriodBudget, WeeklyPay } from './clockPeriod';
import { openLibraryReceipts } from './library';
import { bankCheckLabel, dateLabel, pendingActivity, spendMoney } from './spendingSummary';
import { accountData } from './accountSession';
import { notifyDataChanged } from './dataChanges';

const pct = (n:number) => n.toLocaleString('en-US',{maximumFractionDigits:1})+'%';
const range = (a:string,b:string) => a===b ? dateLabel(a) : dateLabel(a)+' – '+dateLabel(b);

function SpendBar({percent}:{percent:number}) {
  return <span className="cc-pay-bar" aria-hidden="true">
    <i style={{width:Math.min(100,Math.max(0,percent))+'%'}}/>
  </span>;
}

function used(data:WeeklyPay|PeriodBudget, suffix='') {
  const {spendCents:spend,spentPercent:percent,remainingCents:left}=data;
  if (spend===null) return 'Awaiting data';
  if (percent===null) return 'No guide';
  if (spend<0) return 'Net refund';
  if (spend>0 && percent===0) return '<0.1%'+suffix;
  if (percent===100 && left!==null && left!==0) return (left<0?'>':'<')+'100%'+suffix;
  return pct(percent)+suffix;
}

function WeekDetail({week:w,bank}:{week:WeeklyPay;bank:ClockSpending}) {
  const {payCents:pay,spendCents:spend,remainingCents:left,remainingPercent:margin,selectedSpendPercent:share}=w;
  const estimate=w.basis==='recentMedian';
  return <>
    <small>{range(w.start,w.end)} · {w.weekToDate?'Week so far':'Full week'}</small>
    <div><span>{estimate?'Est. take-home':'Take-home pay'}</span><strong>{spendMoney(pay)}</strong></div>
    <div><span>Net spending</span><strong>{spendMoney(spend)}</strong></div>
    {left!==null && margin!==null && <div>
      <span>{left<0?'Over pay':left>0?'Under pay':'Even'}{left!==0 && ' · '+(left<0?'−':'+')+(margin===0?'<0.1%':pct(Math.abs(margin)))}</span>
      <strong>{spendMoney(Math.abs(left))}</strong>
    </div>}
    {(bank.start!==w.start || bank.end!==w.end) && share!==null && share>0 &&
      <p>{range(bank.start,bank.end)} accounted for {pct(share)} of this week’s net spending.</p>}
    {estimate && <p>Estimated from the median take-home pay for the last {w.sampleWeeks} weeks.</p>}
    {w.partial && <p>Partial week data. {w.pendingCents>0 && w.pendingCents!==bank.pendingCents && spendMoney(w.pendingCents)+' pending.'}</p>}
  </>;
}

export function SpendGuide({bank,onOpenSpending}:{bank:ClockSpending;onOpenSpending?:()=>void}) {
  const bankChecked=bankCheckLabel(bank.coverage.bankCheckedAt);
  const {preview:pending,alertLabel}=pendingActivity({...bank,period:'day'});
  const {periodBudget:b,weeklyPay:w}=bank;
  const fullWeek=!!w && !w.weekToDate && w.start===bank.start && w.end===bank.end;
  const selected=b && !fullWeek ? b : null;
  const main=selected ?? w;
  if (!main) return null;
  const {spendCents:spend,spentPercent:percent,remainingCents:left}=main;
  const budget='budgetCents' in main ? main.budgetCents : main.payCents;
  const estimate='estimated' in main ? main.estimated : main.basis==='recentMedian';
  const over=left!==null && left<0;
  const title=selected ? (selected.days===1?'Daily spend':selected.days+'-day spend') : 'Weekly spend';
  const status=used(main);
  return <details className="cc-week-pay" data-over={over}>
    <summary>
      <span className="cc-spend-heading">
        <Wallet size={16} aria-hidden="true"/>
        <span>{title}{main.partial && <small> · Partial</small>}</span>
        <b>{status}</b>
        <ChevronDown size={15} aria-hidden="true"/>
      </span>
      <span className="cc-pace-amount">
        {spend!==null && <strong>{spendMoney(spend)}</strong>}
        {budget!==null && <span>{spend!==null?' of ':''}{estimate?'est. ':''}{spendMoney(budget)} {selected?'guide':'pay'}</span>}
      </span>
      {percent!==null && <SpendBar percent={percent}/>}
      {selected && w && w.spentPercent!==null && <span className="cc-spend-week" data-over={(w.remainingCents??0)<0}>
        <span>{w.basis==='recentMedian'?'Est. weekly pay':'Weekly pay'}</span>
        <SpendBar percent={w.spentPercent}/>
        <span>{used(w,' spent')}{w.partial?' · Partial':''}</span>
      </span>}
    </summary>
    <div className="cc-pay-detail">
      {selected && <>
        <small>{range(bank.start,bank.end)} · {selected.days===1?'Daily guide':'Period guide'}</small>
        {left!==null && <div><span>{over?'Over guide':left>0?'Under guide':'On guide'}</span><strong>{spendMoney(Math.abs(left))}</strong></div>}
        {budget===null ? <p>Pay covers {selected.coveredDays} of {selected.days} days. There’s no guide for the full range.</p> :
          <p>{selected.days===1 ? 'The daily guide is weekly take-home pay divided by seven.' : 'Each day adds one-seventh of its week’s take-home pay.'}
            {estimate && !w && ' This week uses estimated pay.'}</p>}
        {selected.partial && <p>{spend===null?'No settled total yet.':'The recorded total may change.'} </p>}
      </>}
      <small>Bank breakdown · {range(bank.start,bank.end)}</small>
      {([['Posted charges',bank.postedCents],['Cash',bank.cashCents],['Refunds',bank.refundCents]] as const)
        .map(([label,cents])=>cents!=null && <div key={label}><span>{label}</span><strong>{spendMoney(cents)}</strong></div>)}
      {pending && <p>{pending}{!alertLabel && ' · excluded'}</p>}
      {bankChecked && <p>{bankChecked}</p>}
      <button type="button" className="cc-secondary" onClick={onOpenSpending ?? (()=>openLibraryReceipts({bank:true}))}>Receipts and bank history</button>
      {w && <WeekDetail bank={bank} week={w}/>}
      <p>Posted spending and confirmed cash, less refunds. Pending charges and transfers stay out. This comparison doesn’t change your Clock score.</p>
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
