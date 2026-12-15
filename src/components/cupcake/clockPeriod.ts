import { addDays, dayLabel, nutritionPeriod, validDay } from './nutritionModel';
import { commitmentProgress } from './noir/todayProgress';
import type { Summary } from './spendingSummary';

export type ClockPeriod = { start:string; end:string; kind:'day'|'week'|'month'|'custom'; span?:number };
export const firstClockDate = '1970-01-01';
export const lengthOf = (p: Pick<ClockPeriod, 'start'|'end'>) => 1 + (Date.parse(p.end) - Date.parse(p.start))/86400000;
export const singleDay = (date:string): ClockPeriod => ({ start:date, end:date, kind:'day' });
export function clockRangeValid(p: ClockPeriod, today:string) {
  return validDay(p?.start) && validDay(p.end) && p.start >= firstClockDate && p.start <= p.end && p.end <= today &&
    lengthOf(p) <= 366 && ['day','week','month','custom'].includes(p.kind) &&
    (p.span === undefined || (Number.isInteger(p.span) && p.span >= lengthOf(p) && p.span <= 366));
}
export function calendarRange(anchor:string, kind:'week'|'month', today:string):ClockPeriod {
  const {start,end} = nutritionPeriod(anchor,kind);
  return {start, end: end > today ? today : end, kind};
}
export function shiftPeriod(p:ClockPeriod, direction:-1|1, today:string):ClockPeriod|null {
  if (direction > 0 && p.end >= today || direction < 0 && p.start <= firstClockDate) return null;
  const next = direction > 0 ? addDays(p.end,1) : addDays(p.start,-1);
  if (p.kind === 'day') return singleDay(next);
  if (p.kind !== 'custom') {
    const range = calendarRange(next,p.kind,today);
    return range.start >= firstClockDate ? range : null;
  }
  const span = p.span ?? lengthOf(p);
  const start = direction > 0 ? next : addDays(next,1-span);
  const end = direction < 0 ? next : addDays(next,span-1);
  return start < firstClockDate ? null : {start,end:end > today ? today : end,kind:'custom',span};
}
export function rangeLabel(p:ClockPeriod, today:string) {
  const {start,end} = p;
  const label = (day:string, year:boolean) => dayLabel(day,{month:'short',day:'numeric',...year && {year:'numeric'}});
  const priorYear = end.slice(0,4) !== today.slice(0,4);
  if (p.kind === 'month' && nutritionPeriod(start,'month').end === end) return dayLabel(start,{month:'long',year:'numeric'});
  if (start === end) return (end === today ? 'Today · ' : end === addDays(today,-1) ? 'Yesterday · ' : '') + label(start,priorYear);
  return label(start,start.slice(0,4)!==end.slice(0,4))+' – '+label(end,priorYear);
}

export type ClockDay = {
  date:string; asleepMinutes:number|null; sessionMinutes:number|null; sleepSource:string|null;
  screenMinutes:number|null; screenWindow:string|null; apps:{name:string;minutes:number}[];
  steps:number|null; exerciseMinutes:number|null; goalDone:boolean|null; goalText:string|null; weighed:boolean|null;
};
export type ClockCharge = {transactionId:string;day:string;merchant:string|null;amountCents:number;
  reason:'food'|'suspected'|'receipt'|'date_unverified'|'link_conflict';dateBasis:'authorized'|'posted';matched:boolean;receiptId:string|null};
export type ClockSpending = Omit<Summary,'period'> & { period:'custom'; counts:{pending:number;cash:number;posted:number;refund:number};
  reconciliation:{eligible:number;open:number;matched:number;suspected:number;items:ClockCharge[]} };
export type ClockReport = {start:string;end:string;timeZone:string;
  history:{days:ClockDay[];coverage:Record<string,boolean>};spending:ClockSpending|null};

// Reject a stale period, duplicate day, missing page or inconsistent link count before assigning points.
export function checkedPeriod(report:ClockReport, p:ClockPeriod) {
  const days = report.history.days;
  if (!report.history.coverage || report.start !== p.start || report.end !== p.end || report.timeZone !== 'America/Chicago' ||
      days.length !== lengthOf(p) || days.some((d,i)=>d.date !== addDays(p.start,i) || !Array.isArray(d.apps) ||
        [d.steps,d.exerciseMinutes,d.screenMinutes,d.asleepMinutes,d.sessionMinutes].some(n=>n !== null && (!Number.isFinite(n) || n<0)))) {
    throw Error('Incomplete clock period');
  }
  const bank = report.spending;
  if (bank) {
    const r = bank.reconciliation;
    if (!bank.coverage || !bank.counts || bank.start !== p.start || bank.end !== p.end || bank.currency !== 'USD' || bank.period !== 'custom' ||
        r.eligible !== r.items.length || r.eligible !== r.matched+r.open ||
        r.matched !== r.items.filter(x=>x.matched).length || new Set(r.items.map(x=>x.transactionId)).size !== r.eligible ||
        r.items.some(x=>!validDay(x.day) || x.day<p.start || x.day>p.end || !x.transactionId || typeof x.matched!=='boolean' ||
          !Number.isSafeInteger(x.amountCents) || x.amountCents<=0)) throw Error('Incomplete charge detail');
  }
  return report;
}

type MealDay = {date:string;count:number;complete:boolean};
export function clockScore(report:ClockReport, meals:MealDay[]|null) {
  const {days} = report.history;
  const {reconciliation:r} = report.spending ?? {};
  const mealDays = new Map(meals?.map(d=>[d.date,d]));
  const logged = meals?.filter(d=>d.count>0).length ?? 0;
  const goals = days.flatMap(d=>{
    if (d.goalDone == null || !d.goalText) return [];
    const commitment = {day:d.date,text:d.goalText,done:d.goalDone,updatedAt:0};
    const status = commitmentProgress(commitment,{steps:d.steps,meals:mealDays.get(d.date)?.count ?? null,weighed:d.weighed});
    const credit = status?.steps ? Math.min(1,status.steps.recorded/status.steps.target) : status ? status.points : Number(d.goalDone);
    return [{day:d.date,text:d.goalText,credit}];
  });
  const measured = goals.filter(g=>g.credit!==null);
  const achieved = measured.reduce((sum,g)=>sum+(g.credit??0),0);
  const parts = [
    {label:'Daily goals',weight:40,earned:achieved,total:measured.length},
    {label:'Charges matched',weight:40,earned:r?.matched??0,total:r?.eligible??0},
    {label:'Days with a meal log',weight:20,earned:logged,total:logged ? days.length : 0},
  ].filter(p=>p.total>0);
  const weight = parts.reduce((s,p)=>s+p.weight,0);
  const raw = parts.reduce((s,p)=>s+p.weight*p.earned/p.total,0);
  // Perfect is reserved for a fully earned score, even with hundreds of purchases.
  const points = weight ? parts.every(p=>p.total===p.earned) ? 100 : Math.min(99,Math.round(raw*100/weight)) : null;
  const otherComplete = parts.every(p=>p.label==='Charges matched' || p.total===p.earned);
  const available = r?.open && weight ? Math.min(otherComplete?100:99,Math.round((raw+40*r.open/r.eligible)*100/weight)) : points;
  const rating = points===null ? 'No score yet' : points===100 ? 'All caught up' : points>=85 ? 'On track' : points>=60 ? 'Building momentum' : 'Needs attention';
  return {points, rating, goals, parts, weight, available, unmeasured:goals.length-measured.length};
}
