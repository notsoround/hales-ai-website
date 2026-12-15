import { useMemo, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronRight, Footprints, Moon, Smartphone, Wallet, type LucideIcon } from 'lucide-react';
import { openLibraryReceipts } from './library';
import { durationLabel } from './noir/dialReadings';
import { dayLabel, type NutritionHistory } from './nutritionModel';
import { sleepSourceLabel } from './useDailySleep';
import { spendMoney, bankCheckLabel } from './spendingSummary';
import { clockMealDays } from './clockMealHistory.ts';
import { clockScore, type ClockReport, type ClockCharge, type ClockSpending } from './clockPeriod';
import './clock-review.css';

function ChargeList({bank}:{bank:ClockSpending}) {
  const {items,matched,eligible,open} = bank.reconciliation;
  const [showAll,setShowAll] = useState(false);
  const [limit,setLimit] = useState(8);
  const rows = !open || showAll ? items : items.filter(x=>!x.matched);
  const label = (c:ClockCharge) => c.matched ? 'Matched' : c.reason==='date_unverified' ? 'Check receipt date' :
    c.reason==='link_conflict' ? 'Check receipt details' : c.reason==='suspected' ? 'Likely food' : 'Needs a match';
  return <div className="cc-period-charges">
    {open>0 && matched>0 && <button className="cc-period-toggle" aria-pressed={showAll} onClick={()=>{setShowAll(!showAll);setLimit(8);}}>
      {showAll?'Open only':'Include '+matched+' matched'}
    </button>}
    {rows.slice(0,limit).map(c=><button key={c.transactionId} className="cc-period-line" type="button"
      onClick={()=>openLibraryReceipts({transaction:c.transactionId})}>
      <span>{c.merchant || 'Bank purchase'}<small>{date(c.day)} · {label(c)}</small></span>
      <strong>{spendMoney(c.amountCents)}</strong><ChevronRight size={15}/>
    </button>)}
    {rows.length>limit && <button className="cc-secondary" onClick={()=>setLimit(n=>n+16)}>Show more ({rows.length-limit})</button>}
    <p>{matched} of {eligible} matched · Posted food, grocery, likely food and tracked receipt purchases. Each counts once, on the authorization date or the posting date if unavailable.</p>
    <p>Receipt dates can differ by a day, or precede posting by up to five days without an authorization date. Pending charges, transfers and refunds don’t cost points.</p>
  </div>;
}

const date = (d:string)=>dayLabel(d,{month:'short',day:'numeric'});
const creditLabel = (n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
export function ClockReview({report,history,retry}:{report:ClockReport|null|undefined;history:NutritionHistory|null;retry:()=>void}) {
  const meals=useMemo(()=>report && history?.complete && !history.undatedLoggedCount ?
    clockMealDays(history,report.start,report.end) : null,[history,report]);
  const [expanded,setExpanded]=useState<'score'|'charges'|null>(null);
  if (!report) return <div className="cc-period-notice" role="status">
    {report===null?<>Can’t load this period. <button type="button" onClick={retry}>Try again</button></>:'Checking this period…'}
  </div>;
  const {parts,points,goals,rating,weight,available,unmeasured}=clockScore(report,meals);
  const bank=report.spending, r=bank?.reconciliation;
  const partial = !meals || !bank || bank.coverage.status!=='complete' || !report.history.coverage.goals || unmeasured>0;
  const onlyMeals=parts.length===1 && parts[0].label==='Days with a meal log';
  const toggle = (panel:'charges'|'score')=>setExpanded(expanded===panel?null:panel);
  const projected = available!=null && points!=null && available>points ? 'Up to '+available+' pts' : '';
  return <section aria-label="Clock score" className="cc-card cc-review">
    <button type="button" className="cc-review-primary" aria-expanded={expanded==='score'} onClick={()=>toggle('score')}>
      <span className="cc-period-ring">
        <svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="26"/><circle cx="30" cy="30" r="26" pathLength="100" strokeDasharray={(points??0)+' 100'}/></svg>
        <strong>{points??'–'}</strong>
      </span>
      <span><small>{partial?'Provisional score':'Clock score'}{points!==null && ' · out of 100'}</small>
        <b>{points===null?'No score yet':onlyMeals?'Meal log coverage':partial&&points===100?'On track':rating}</b>
        <small>{points===null?'Log a meal or set a goal':parts.length===1 ? parts[0].label : 'See what counted'}</small>
      </span>
      <ChevronDown size={17}/>
    </button>
    {expanded==='score' && <div className="cc-review-detail">
      {parts.map(p=><div key={p.label} className="cc-score-factor">
        <span>{p.label} · {creditLabel(p.earned)}/{p.total}</span><b>{creditLabel(p.weight*p.earned/p.total*100/weight)} pts</b>
        <progress max={p.total} value={p.earned} aria-label={p.label}/>
      </div>)}
      <p>Daily goals count for 40%, matched charges 40% and meal logging 20%. Available categories share the score. Each day with a meal counts once. Eating less earns no extra points.</p>
      <p>Step goals get partial credit. Sleep, activity and screen time are shown for context. Days without a goal and purchases still pending are left out.</p>
      {!meals && <p>Meal history is incomplete. Logging points are on hold.</p>}
      {!report.history.coverage.goals && <p>Some goal records couldn’t be read.</p>}
      {(!bank || bank.coverage.status!=='complete') && <p>Bank coverage is incomplete. Only available charges count.</p>}
      {!!goals.length && <details><summary>Daily goals ({goals.length})</summary>
        {goals.map(g=><div className="cc-period-line" key={g.day}><span>{g.text}<small>{date(g.day)}</small></span>
          <b>{g.credit===null?'Unmeasured':Math.floor(g.credit*100)+'%'}</b></div>)}
      </details>}
    </div>}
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
        detail:d.exerciseMinutes!==null?'Exercise · '+duration(d.exerciseMinutes):undefined}))} onDay={days.length>1?onPickDay:undefined}/>
    {spending && spending.coverage.status!=='unavailable' && <details className="cc-time-reading-panel cc-card">
      <summary><Wallet size={18}/><span>Spending<small>{spending.coverage.status==='complete'?'Net spending':'Recorded subtotal'}</small></span>
        <strong>{spendMoney(spending.netCents)}</strong><ChevronDown size={16}/></summary>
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
