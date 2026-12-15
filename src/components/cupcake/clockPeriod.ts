import { addDays, dayLabel, nutritionPeriod, validDay } from './nutritionModel';
import { commitmentProgress } from './noir/todayProgress';
import { FAST_GOAL_MIN } from './noir/dialReadings';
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
  stepSource?:string; deviceSteps?:number|null; stepRevision?:number;
  steps:number|null; exerciseMinutes:number|null; goalDone:boolean|null; goalText:string|null; weighed:boolean|null;
};
export type ClockCharge = {transactionId:string;day:string;merchant:string|null;amountCents:number;
  revision?:string;reviewCount?:number;matchSource?:'alert'|'review'|'reopened'|'receipt'|'confirmed'|null;
  reason:'food'|'suspected'|'receipt'|'date_unverified'|'link_conflict';dateBasis:'authorized'|'posted';matched:boolean;receiptId:string|null};
export type WeeklyPay = {
  start:string; end:string; weekToDate:boolean; partial:boolean; pendingCents:number;
  spendCents:number|null; payCents:number|null; spentPercent:number|null; remainingCents:number|null;
  remainingPercent:number|null; selectedSpendPercent:number|null; sampleWeeks:number;
  basis:'payroll'|'recentMedian'|'unavailable';
};
export type PeriodBudget = {
  start:string; end:string; days:number; coveredDays:number; estimated:boolean; partial:boolean;
  spendCents:number|null; budgetCents:number|null; remainingCents:number|null; spentPercent:number|null;
};
export type ClockSpending = Omit<Summary,'period'> & { period:'custom'; weeklyPay?:WeeklyPay|null; periodBudget?:PeriodBudget|null; counts:{pending:number;cash:number;posted:number;refund:number};
  reconciliation:{eligible:number;open:number;matched:number;suspected:number;items:ClockCharge[]} };
export type ClockReport = {start:string;end:string;timeZone:string;
  history:{days:ClockDay[];coverage:Record<string,boolean>};spending:ClockSpending|null};

// Optional pay comparisons must agree with the selected report. A bad comparison
// only hides that meter, leaving the score and verified charge history intact.
function ratioMatches(percent:number|null, cents:number|null, total:number|null) {
  return cents===null || total===null || total<=0 ? percent===null :
    percent!==null && Number.isFinite(percent) && Math.abs(100*cents/total-percent)<=.051;
}
function validComparison(data:WeeklyPay|PeriodBudget, budget:number|null) {
  const {spendCents:spend,remainingCents:left,spentPercent:percent}=data;
  return typeof data.partial==='boolean' && (budget===null || Number.isSafeInteger(budget) && budget>0) &&
    (spend===null || Number.isSafeInteger(spend)) && ratioMatches(percent,spend,budget) &&
    (spend===null || budget===null ? left===null : Number.isSafeInteger(left) && left===budget-spend);
}
export function hasSpendGuide(bank?:ClockSpending|null) {
  return !!(bank?.weeklyPay || bank?.periodBudget?.coveredDays);
}

export function clockNet(bank:ClockSpending) {
  const {posted,refund,cash}=bank.counts;
  return bank.coverage.status==='complete' || posted>0 || refund>0 || cash>0 ? bank.netCents : null;
}
function validWeek(w:WeeklyPay,bank:ClockSpending) {
  const {start,end}=nutritionPeriod(bank.start,'week');
  return w.start===start && validDay(w.end) && bank.end<=w.end && w.end<=end && w.weekToDate===(w.end<end) &&
    (w.basis==='payroll' || w.basis==='recentMedian' && w.sampleWeeks>=3 && w.weekToDate) &&
    w.payCents!==null && validComparison(w,w.payCents) && ratioMatches(w.remainingPercent,w.remainingCents,w.payCents) &&
    ratioMatches(w.selectedSpendPercent,clockNet(bank),w.spendCents);
}
function validBudget(b:PeriodBudget,bank:ClockSpending) {
  return b.start===bank.start && b.end===bank.end && b.days===lengthOf(bank) &&
    Number.isInteger(b.coveredDays) && b.coveredDays>=0 && b.coveredDays<=b.days &&
    (b.budgetCents===null || b.coveredDays===b.days) && typeof b.estimated==='boolean' &&
    (b.partial || bank.coverage.status==='complete') &&
    b.spendCents===clockNet(bank) && validComparison(b,b.budgetCents);
}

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
    const {weeklyPay,periodBudget}=bank;
    const week=weeklyPay && !validWeek(weeklyPay,bank) ? null : weeklyPay;
    const budget=periodBudget && !validBudget(periodBudget,bank) ? null : periodBudget;
    if (week!==weeklyPay || budget!==periodBudget) {
      return {...report,spending:{...bank,weeklyPay:week,periodBudget:budget}};
    }
  }
  return report;
}

type MealDay = {date:string;count:number;complete:boolean;fastingMinutes?:number|null;inProgress?:boolean};
export function clockScore(report:ClockReport, meals:MealDay[]|null, targetMinutes = FAST_GOAL_MIN) {
  const {days} = report.history;
  const {reconciliation:r} = report.spending ?? {};
  const mealDays = new Map(meals?.map(d=>[d.date,d]));
  const logged = days.filter(d=>(mealDays.get(d.date)?.count ?? 0)>0).length;
  // One overnight interval per end date. No extrapolation through missed days,
  // no extra points after the dial milestone, and no penalty for a shorter gap.
  const milestone = Number.isFinite(targetMinutes) && targetMinutes>0 ? Math.min(targetMinutes, FAST_GOAL_MIN) : FAST_GOAL_MIN;
  const intervals = days.flatMap(day => {
    const meal = mealDays.get(day.date);
    const minutes = meal?.fastingMinutes;
    if (minutes == null || !Number.isFinite(minutes) || minutes <= 0 || minutes >= 24*60) return [];
    return [{ date: day.date, minutes, live: !!meal?.inProgress, credit: Math.min(1, minutes / milestone) }];
  });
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
  const fastOnly = !weight && intervals.length > 0;
  const progress = intervals.reduce((sum, row) => sum + row.credit, 0) / days.length;
  // Fill at most a tenth of the remaining points. A missed charge still costs
  // points, even in large periods, and resolving it uses the very same formula.
  const bonus = (base:number) => Math.max(0, 100-base) * progress * 0.1;
  function total(earned:number, complete:boolean) {
    if (!weight) return fastOnly ? Math.min(99,Math.round(100*progress)) : null;
    const base = earned*100/weight;
    return complete ? 100 : Math.min(99,Math.round(base + bonus(base)));
  }
  const points = total(raw, parts.every(p=>p.total===p.earned));
  const otherComplete = parts.every(p=>p.label==='Charges matched' || p.total===p.earned);
  const available = r?.open ? total(raw+40*r.open/r.eligible,otherComplete) : points;
  const rating = points===null ? 'No score yet' : fastOnly ? 'Fasting progress' : points===100 ? 'All caught up' : points>=85 ? 'On track' : points>=60 ? 'Building momentum' : 'Needs attention';
  const fasting = intervals.length ? {
    intervals, progress, only: fastOnly, live: intervals.some(row=>row.live),
    points: weight ? bonus(raw*100/weight) : points!,
  } : null;
  const unmeasured=goals.length-measured.length;
  const provisional = !meals || !report.spending || report.spending.coverage?.status!=='complete'
    || !report.history.coverage.goals || unmeasured>0 || !!fasting?.live;
  // A completed overnight interval adds zero when logging already earned 100.
  // A real timing bonus or any other scored factor makes this a combined score.
  const foodLogOnly = logged > 0 && parts.length === 1 && !fasting?.points
    ? logged + '/' + days.length + (days.length === 1 ? ' day' : ' days') : null;
  return {points, rating, goals, parts, weight, available, unmeasured, fasting, timingLimit:milestone, provisional, foodLogOnly};
}
