import { useMemo, useState } from 'react';
import { Mic, ArrowUpRight, ChevronDown, ChevronRight, Footprints, Moon, Smartphone, Wallet, type LucideIcon } from 'lucide-react';
import { openLibraryReceipts } from './library';
import { durationLabel } from './noir/dialReadings';
import { dayLabel, type NutritionHistory } from './nutritionModel';
import { sleepSourceLabel } from './useDailySleep';
import { spendMoney, bankCheckLabel } from './spendingSummary';
import { clockScoreMeals } from './clockScoreMeals';
import { clockNet, clockScore, hasSpendGuide, type ClockReport, type ClockCharge, type ClockSpending } from './clockPeriod';
import { openQuickLog } from './quickLog';
import { accountData } from './accountSession';
import { clockChargeLabel } from './clockLog';
import { SpendGuide, StepReports } from './ClockAccountReadings';
import './clock-review.css';

type ReviewEvent = {decision:string;at:string;reason:string;matched:boolean;before:boolean};
function ReviewHistory({charge}:{charge:ClockCharge}) {
  const [rows,show]=useState<ReviewEvent[]|null>();
  return <details className="cc-log-history" onToggle={e=>{
    if (!e.currentTarget.open || rows) return;
    accountData<{events:ReviewEvent[]}>({action:'clock_review_history',transactionId:charge.transactionId})
      .then(v=>show(v.events)).catch(()=>show(null));
  }}>
    <summary>History · {charge.reviewCount}</summary>
    {rows ? rows.map((v,i)=><div key={i}>
      <small>{new Date(v.at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'})} CT · {v.decision==='receipt'?'Receipt corrected':v.decision==='note'?'Explanation':v.matched?'Confirmed':'Reopened'}</small>
      <p>{v.reason}</p>
    </div>) : <p role="status">{rows===null?'Reopen to retry.':'Loading history…'}</p>}
  </details>;
}

function ChargeList({bank}:{bank:ClockSpending}) {
  const {items,matched,eligible,open} = bank.reconciliation;
  const [showAll,setShowAll] = useState(false);
  const [limit,setLimit] = useState(8);
  const rows = !open || showAll ? items : items.filter(x=>!x.matched);
  return <div className="cc-period-charges">
    {open>0 && matched>0 && <button className="cc-period-toggle" aria-pressed={showAll} onClick={()=>{setShowAll(!showAll);setLimit(8);}}>
      {showAll?'Open only':'Include '+matched+' matched'}
    </button>}
    {rows.slice(0,limit).map(c=><div key={c.transactionId}>
      <div className="cc-log-row">
      <button className="cc-period-line" type="button"
      onClick={()=>openLibraryReceipts({transaction:c.transactionId})}>
      <span>{c.merchant || 'Bank purchase'}<small>{date(c.day)} · {clockChargeLabel(c)}</small></span>
      <strong>{spendMoney(c.amountCents)}</strong><ChevronRight size={15}/>
      </button>
      <button type="button" className="cc-log-mic" aria-label={'Explain '+(c.merchant||'purchase')+' '+spendMoney(c.amountCents)+' on '+date(c.day)}
        onClick={e=>openQuickLog(e.currentTarget,{start:bank.start,end:bank.end,transactionId:c.transactionId,
          merchant:c.merchant,day:c.day,amountCents:c.amountCents})}><Mic size={17}/></button>
      </div>
      {!!c.reviewCount && <ReviewHistory key={c.revision} charge={c}/>}
    </div>)}
    {rows.length>limit && <button className="cc-secondary" onClick={()=>setLimit(n=>n+16)}>Show more ({rows.length-limit})</button>}
    <details className="cc-log-history"><summary>{matched} of {eligible} matched · How this counts</summary>
    <p>Posted food, grocery, likely food and tracked receipt purchases count once, on the authorization date or the posting date if unavailable.</p>
    <p>Exact bank alerts and confirmed purchases also count without a receipt. Receipt dates can differ by a day, or precede posting by up to five days without an authorization date. Pending charges, transfers and refunds don’t cost points.</p></details>
  </div>;
}

const date = (d:string)=>dayLabel(d,{month:'short',day:'numeric'});
const creditLabel = (n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
export function ClockReview({report,history,retry,now,targetMinutes,onOpenSpending}:{onOpenSpending?:()=>void;now:number;targetMinutes?:number;report:ClockReport|null|undefined;history:NutritionHistory|null;retry:()=>void}) {
  const meals=useMemo(()=>report ? clockScoreMeals(history,report.start,report.end,now) : null,[history,report,now]);
  const [expanded,setExpanded]=useState<'score'|'charges'|null>(null);
  if (!report) return <div className="cc-period-notice" role="status">
    {report===null?<>Can’t load this period. <button type="button" onClick={retry}>Try again</button></>:'Checking this period…'}
  </div>;
  const {parts,points,goals,rating,weight,available,fasting,timingLimit,foodLogOnly,provisional:partial}=clockScore(report,meals,targetMinutes);
  const bank=report.spending, r=bank?.reconciliation;
  const timing=fasting && (fasting.intervals.length===1
    ? durationLabel(fasting.intervals[0].minutes)+(fasting.live?' since last meal':' between meals')
    : fasting.intervals.length+' overnight gaps');
  const headline = points===null ? 'No score yet' : fasting?.only ? 'Early score' :
    foodLogOnly ? 'Food log · '+foodLogOnly : partial && points===100 ? 'On track' : rating;
  const subtitle = points===null ? 'Log a meal or set a goal' : fasting?.only ? 'Meal timing only' :
    foodLogOnly ? 'One meal or snack counts for the day.' : parts.length===1 ? parts[0].label : 'See what counted';
  const toggle = (panel:'charges'|'score')=>setExpanded(expanded===panel?null:panel);
  const projected = available!=null && points!=null && available>points ? 'Up to '+available+' pts' : '';
  return <section aria-label="Clock score" className="cc-card cc-review">
    <button type="button" className="cc-review-primary" aria-expanded={expanded==='score'} onClick={()=>toggle('score')}>
      <span className="cc-period-ring">
        <svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="26"/><circle cx="30" cy="30" r="26" pathLength="100" strokeDasharray={(points??0)+' 100'}/></svg>
        <strong>{points??'–'}</strong>
      </span>
      <span><small>Clock score{points!==null && (partial?' · Provisional':' · out of 100')}</small>
        <b>{headline}</b>
        <small>{subtitle}</small>
      </span>
      <ChevronDown size={17}/>
    </button>
    {expanded==='score' && <div className="cc-review-detail">
      {foodLogOnly && <p>Only logging counts here. Extra snacks, calories and sugar don’t change these points.</p>}
      {parts.map(p=><div key={p.label} className="cc-score-factor">
        <span>{p.label} · {creditLabel(p.earned)}/{p.total}</span><b>{creditLabel(p.weight*p.earned/p.total*100/weight)} pts</b>
        <progress max={p.total} value={p.earned} aria-label={p.label}/>
      </div>)}
      {timing && <p>{timing}</p>}
      {fasting && (fasting.only || fasting.points>0) && <div className="cc-score-factor">
        <span>{fasting.only ? 'Time since last meal' : 'Meal timing bonus'}</span>
        <b>{fasting.only ? '' : '+'}{creditLabel(fasting.points)} pts</b>
        <progress max={1} value={fasting.progress} aria-label="Meal timing credit"/>
      </div>}
      {fasting?.only && <p>This is a provisional score based on logged meal times alone. It stops at 99.</p>}
      <details><summary>How points work</summary>
        <p>Daily goals count for 40%, matched charges 40% and meal logging 20%. Available categories share the score. Step goals get partial credit.</p>
        <p>One overnight gap per day can add up to 10% of the remaining points. Timing credit stops at {timingLimit/60} h.
          {' '}Missing times and gaps of a day or more don’t count.</p>
        <p>Each day with a meal or snack counts once. Eating less earns no extra points. Pending purchases and days without a goal are left out.</p>
      </details>
      {!meals && <p>Meal history is incomplete. Logging points are on hold.</p>}
      {!report.history.coverage.goals && <p>Some goal records couldn’t be read.</p>}
      {(!bank || bank.coverage.status!=='complete') && <p>Bank coverage is incomplete. Only available charges count.</p>}
      <StepReports days={report.history.days}/>
      {!!goals.length && <details><summary>Daily goals ({goals.length})</summary>
        {goals.map(g=><div className="cc-period-line" key={g.day}><span>{g.text}<small>{date(g.day)}</small></span>
          <b>{g.credit===null?'Unmeasured':Math.floor(g.credit*100)+'%'}</b></div>)}
      </details>}
    </div>}
    {bank && hasSpendGuide(bank) && <SpendGuide bank={bank} onOpenSpending={onOpenSpending}/>}
    {bank && r && r.eligible>0 && <>
      <button className="cc-review-action" type="button" aria-expanded={expanded==='charges'} onClick={()=>toggle('charges')}>
        <span>{r.open?'Review '+r.open+' charge'+(r.open!==1?'s':''):r.matched+' of '+r.eligible+' matched'}</span>
        {!!projected && <small>{projected}</small>}<ChevronDown size={15}/>
      </button>
      {expanded==='charges' && <ChargeList bank={bank}/>}
    </>}
  </section>;
}

type Entry = {date:string;label:string;detail?:string};
function Metric({title,icon:Icon,value,subtitle,entries,onDay}:{title:string;icon:LucideIcon;value:string;subtitle:string;entries:Entry[];onDay?:(d:string)=>void}) {
  const [limit,more] = useState(7);
  if (!entries.length) return null;
  return <details className="cc-time-reading-panel cc-card">
    <summary><Icon size={18}/><span>{title}<small>{subtitle}</small></span><strong>{value}</strong><ChevronDown size={16}/></summary>
    <div className="cc-time-reading-body">{entries.slice(0,limit).map(row=>{
      const content=<><span>{date(row.date)}<small>{row.detail}</small></span><b>{row.label}</b></>;
      return onDay ? <button type="button" key={row.date} className="cc-period-line" onClick={()=>onDay(row.date)}>{content}<ArrowUpRight size={15}/></button>
        : <div key={row.date} className="cc-period-line">{content}</div>;
    })}
    {limit<entries.length && <button className="cc-secondary" onClick={()=>more(n=>n+14)}>More days</button>}</div>
  </details>;
}

export function ClockReadings({report,onSleep,onPickDay}:{report:ClockReport;onSleep:(d:string)=>void;onPickDay:(d:string)=>void}) {
  const days=[...report.history.days].reverse();
  const sleep=days.filter(d=>d.asleepMinutes!==null);
  const sessions=days.filter(d=>d.sessionMinutes!==null && d.asleepMinutes===null);
  const screen=days.filter(d=>d.screenMinutes!==null);
  const moving=days.filter(d=>d.steps!==null||d.exerciseMinutes!==null);
  const sum=(ns:(number|null)[])=>ns.reduce<number>((s,n)=>s+(n??0),0);
  const duration=(mins:number)=>durationLabel(Math.round(mins));
  const avg=(ns:(number|null)[])=>duration(sum(ns)/Math.max(1,ns.length));
  const n=(count:number,unit:string)=>count+' '+unit+(count===1?'':'s');
  const spending=report.spending;
  const steps=days.filter(d=>d.steps!==null);
  const bankChecked=bankCheckLabel(spending?.coverage.bankCheckedAt);
  const sources:string[]=[];
  const labels:Record<string,string>={sleep:'sleep',screen:'screen time',steps:'steps',exercise:'exercise',goals:'goals',weight:'weight'};
  for (const [key,ok] of Object.entries(report.history.coverage)) if(!ok) sources.push(labels[key]||key);
  return <div className="cc-time-readings cc-past-readings">
    <Metric title="Sleep" icon={Moon} value={avg((sleep.length?sleep:sessions).map(d=>d.asleepMinutes??d.sessionMinutes))}
      subtitle={(sleep.length?'Time asleep':'Session length')+(days.length>1?' · avg of '+n(sleep.length||sessions.length,'night'):'')}
      entries={days.filter(d=>d.asleepMinutes!==null||d.sessionMinutes!==null).map(d=>({date:d.date,label:duration(d.asleepMinutes??d.sessionMinutes??0),
        detail:sleepSourceLabel({status:'recorded',source:d.sleepSource??undefined})+(d.asleepMinutes===null?' · session only':'')}))} onDay={onSleep}/>
    <Metric title="Screen time" icon={Smartphone} value={duration(sum(screen.map(d=>d.screenMinutes)))}
      subtitle={'Selected apps · '+n(screen.length,'day')}
      entries={screen.map(d=>({date:d.date,label:duration(d.screenMinutes!),detail:[d.screenWindow!=='full_day'?'Partial day':'',
        ...d.apps.map(a=>a.name+' '+duration(a.minutes))].filter(Boolean).join(' · ')}))}/>
    <Metric title="Activity" icon={Footprints} subtitle={steps.length?'Steps · '+n(steps.length,'day'):'Exercise'}
      value={steps.length?sum(steps.map(d=>d.steps)).toLocaleString():duration(sum(days.map(d=>d.exerciseMinutes)))}
      entries={moving.map(d=>({date:d.date,label:d.steps!==null?d.steps.toLocaleString()+' steps':duration(d.exerciseMinutes!),
        detail:[d.stepSource==='owner-reported'?'Reported by you':'', d.exerciseMinutes!==null?'Exercise · '+duration(d.exerciseMinutes):''].filter(Boolean).join(' · ')}))} onDay={days.length>1?onPickDay:undefined}/>
    {spending && !hasSpendGuide(spending) && spending.coverage.status!=='unavailable' && <details className="cc-time-reading-panel cc-card">
      <summary><Wallet size={18}/><span>Spending<small>{spending.coverage.status==='complete'?'Net spending':'Recorded subtotal'}</small></span>
        <strong>{spendMoney(clockNet(spending))}</strong><ChevronDown size={16}/></summary>
      <div className="cc-time-reading-body">
        <dl><div><dt>Posted</dt><dd>{spendMoney(spending.postedCents)}</dd></div>
          <div><dt>Cash</dt><dd>{spendMoney(spending.cashCents)}</dd></div><div><dt>Refunds</dt><dd>{spendMoney(spending.refundCents)}</dd></div></dl>
        {!!spending.counts.pending && <p>{spendMoney(spending.pendingCents)} pending · excluded</p>}
        {bankChecked && <p>{bankChecked}</p>}
        <button className="cc-secondary" onClick={()=>openLibraryReceipts({bank:true})}>All bank purchases <ChevronRight size={15}/></button>
      </div>
    </details>}
    <small className="cc-period-footnote">{days.length} {days.length===1?'day':'days'} · Central time · Recorded days only{sources.length?' · Partial data for '+sources.join(', '):''}</small>
  </div>;
}
