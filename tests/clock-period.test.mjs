import { strict as assert } from 'node:assert';
import test from 'node:test';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { calendarRange, clockRangeValid, shiftPeriod, singleDay, lengthOf, clockScore, checkedPeriod } = await importCupcakeSource('clockPeriod.ts');
const today='2026-12-15';
test('Prior calendar week and month, including a clipped return to the current window',()=>{
  const week = calendarRange('2026-12-13','week',today);
  assert.deepEqual(week,{start:'2026-12-07',end:'2026-12-13',kind:'week'});
  assert.deepEqual(shiftPeriod(week,1,today),{start:'2026-12-14',end:today,kind:'week'});
  const month=calendarRange('2026-11-30','month',today);
  assert.equal(lengthOf(month),30);
  const current=shiftPeriod(month,1,today);
  assert.equal(current.end,today);
  assert.deepEqual(shiftPeriod(current,-1,today),month);
  assert.equal(shiftPeriod(current,1,today),null);
  assert.equal(shiftPeriod(singleDay(today),1,today),null);
  assert.equal(shiftPeriod(singleDay('2026-01-01'),-1,today).start,'2025-12-31');
  assert.equal(shiftPeriod(singleDay('1970-01-01'),-1,today),null);
  assert.equal(lengthOf(calendarRange('2024-02-20','month',today)),29);
});
test('Inclusive custom dates survive DST and a shortened forward step without drifting',()=>{
  for(const start of ['2026-03-08','2026-11-01']) assert.equal(lengthOf(singleDay(start)),1);
  const range={start:'2026-12-01',end:'2026-12-11',kind:'custom'};
  const last=shiftPeriod(range,1,today);
  assert.equal(last.end,today);
  assert.equal(last.start,'2026-12-12');
  assert.equal(shiftPeriod(last,-1,today).start,range.start);
  assert.equal(clockRangeValid({start:'2024-01-01',end:'2024-12-31',kind:'custom'},today),true);
  for (const [start,end] of [['2023-12-31','2024-12-31'],['2026-02-29',today],[today,'2026-12-16'],[today,'2026-11-10']])
    assert.equal(clockRangeValid({start,end,kind:'custom'},today),false);
});
const d={date:today,goalText:null,goalDone:null,asleepMinutes:null,sessionMinutes:null,screenMinutes:null,steps:null,exerciseMinutes:null,apps:[]};
const report=(days,eligible=0,matched=0)=>({history:{days,coverage:{}},spending:{reconciliation:{eligible,matched,open:eligible-matched}}});
test('Score ignores absent categories, does not grade targetless health readings and caps non-perfect scores',()=>{
  assert.equal(clockScore(report([d]),null).points,null);
  assert.equal(clockScore(report([{...d,screenMinutes:100,steps:1,asleepMinutes:100}]),null).points,null);
  assert.equal(clockScore(report([d],4,3),null).points,75);
  assert.equal(clockScore(report([d],500,499),null).points,99);
  assert.equal(clockScore(report([d],500,500),null).points,100);
});
test('Goal evidence agrees with Today. A second course does not add a logging day',()=>{
  const goal = {...d,goalText:'Walk 5,000 steps',goalDone:false,steps:2500};
  const meals=[{date:today,count:2,complete:false}];
  const score=clockScore(report([goal],2,1),meals);
  assert.equal(score.points,60);
  assert.equal(score.available,80);
  assert.equal(clockScore(report([goal],2,2),meals).points,80);
  assert.equal(clockScore(report([{...goal,goalDone:true}],2,2),meals).points,100);
  assert.equal(clockScore(report([{...goal,steps:null}]),null).points,null);
  assert.equal(clockScore(report([{...goal,goalText:'Log one meal'}]),meals).points,100);
  assert.equal(clockScore(report([{...goal,goalText:'Weigh in',weighed:null}]),null).points,null);
});
test('Do not reuse a stale response, count duplicate charges or accept an incomplete date series',()=>{
  const item={day:today,amountCents:900,matched:false,transactionId:'txn-123456'};
  const one={...singleDay(today),timeZone:'America/Chicago',history:{days:[d],coverage:{}},
    spending:{...singleDay(today),coverage:{},period:'custom',counts:{},currency:'USD',reconciliation:{eligible:1,matched:0,open:1,items:[item]}}};
  assert.equal(checkedPeriod(one,singleDay(today)),one);
  assert.throws(()=>checkedPeriod(one,singleDay('2026-12-14')));
  assert.throws(()=>checkedPeriod({...one,history:{days:[],coverage:{}}},singleDay(today)));
  one.spending.reconciliation={eligible:2,open:2,matched:0,items:[item,item]};
  assert.throws(()=>checkedPeriod(one,singleDay(today)));
});

test('Clock and Today accept only pay comparisons belonging to the displayed dates and net spending',()=>{
  const period=singleDay(today);
  const base={start:today,end:today,days:1,coveredDays:1,estimated:true,partial:false,
    spendCents:5000,budgetCents:10000,remainingCents:5000,spentPercent:50};
  const week={start:'2026-12-14',end:today,sampleWeeks:4,basis:'recentMedian',weekToDate:true,
    partial:false,spendCents:20000,payCents:70000,remainingCents:50000,spentPercent:28.6,
    remainingPercent:71.4,selectedSpendPercent:25,pendingCents:0};
  function read({budget={},pay={},bank={}}={}) {
    const result=checkedPeriod({...period,timeZone:'America/Chicago',history:{days:[d],coverage:{}},
      spending:{...period,coverage:{status:'complete'},period:'custom',counts:{posted:1,cash:0,refund:0},
        currency:'USD',netCents:5000,weeklyPay:{...week,...pay},periodBudget:{...base,...budget},
        reconciliation:{eligible:0,open:0,matched:0,items:[]},...bank}},period);
    assert.equal(result.history.days.length,1);
    return result.spending;
  }
  assert.deepEqual(read().periodBudget,base);
  assert.deepEqual(read().weeklyPay,week);
  for (const budget of [{start:'2026-12-14'},{days:2},{coveredDays:0},{spendCents:4500},{budgetCents:0},
    {remainingCents:-5000},{spentPercent:Infinity},{spentPercent:51}]) {
    const result=read({budget});
    assert.equal(result.periodBudget,null);
    assert.deepEqual(result.weeklyPay,week);
  }
  for (const pay of [{start:'2026-12-13'},{end:'2026-12-14'},{weekToDate:false},{sampleWeeks:2},
    {remainingCents:0},{payCents:0},{spentPercent:0},{selectedSpendPercent:100}]) {
    const result=read({pay});
    assert.equal(result.weeklyPay,null);
    assert.deepEqual(result.periodBudget,base);
  }
  const partial={netCents:0,counts:{pending:1,cash:0,posted:0,refund:0},coverage:{status:'partial'}};
  const unknown={partial:true,spendCents:null,spentPercent:null,remainingCents:null};
  const result=read({budget:unknown,bank:partial,pay:{selectedSpendPercent:null}});
  assert.equal(result.periodBudget.spendCents,null);
  assert.equal(result.periodBudget.budgetCents,10000);
  assert.equal(result.weeklyPay.selectedSpendPercent,null);
  assert.equal(read({bank:partial,budget:{...unknown,spendCents:0,spentPercent:0,remainingCents:10000}}).periodBudget,null);
  assert.equal(read({bank:{netCents:-5000},budget:{spendCents:-5000,spentPercent:-50,remainingCents:15000},
    pay:{selectedSpendPercent:-25}}).periodBudget.spentPercent,-50);
});

test('UCCU alert amounts are a day-only preview and never become verified money', async () => {
  const { checkedSummary, pendingActivity, waitingOnAlerts } = await importCupcakeSource('spendingSummary.ts');
  const summary = {start:today,end:today,period:'day',currency:'USD',coverage:{status:'partial',unverifiedCurrencyCount:3},
    netCents:0,postedCents:0,cashCents:0,refundCents:0,foodNetCents:0,pendingCents:0,unverifiedPendingAlertCount:3,
    uccuAlertPreview:{reportedHundredths:32109,count:3}};
  const bank = checkedSummary(summary, 'day', today);
  const clock = checkedPeriod({...singleDay(today),timeZone:'America/Chicago',history:{days:[d],coverage:{}},
    spending:{...bank,period:'custom',counts:{posted:0,cash:0,pending:0,refund:0},
      reconciliation:{eligible:0,matched:0,open:0,items:[]}}}, singleDay(today));
  for (const value of [bank, {...clock.spending,period:'day'}]) {
    assert.equal(waitingOnAlerts(value),true);
    const activity = pendingActivity(value);
    assert.equal(activity.preview,'321.09 across 3 UCCU alerts · Currency unconfirmed · excluded from totals');
    assert.deepEqual(activity.lines,[{label:'Pending in verified USD',value:'$0.00'}]);
    assert.equal(value.netCents,0);
    assert.equal(value.pendingCents,0);
  }
  assert.equal(pendingActivity({...bank,unverifiedPendingAlertCount:1,
    uccuAlertPreview:{reportedHundredths:100020,count:1}}).alertLabel,'1,000.20 in 1 UCCU alert');
  const generic = pendingActivity({...bank,uccuAlertPreview:undefined});
  for (const invalid of [null, [], {}, {count:2,reportedHundredths:32109}, {count:'3',reportedHundredths:32109},
    ...[0,-5,0.5,NaN,Number.MAX_SAFE_INTEGER+1,'1234'].map(reportedHundredths=>({count:3,reportedHundredths}))]) {
    assert.deepEqual(pendingActivity({...bank,uccuAlertPreview:invalid}),generic);
  }
  for (const invalid of [{period:'week'}, {start:'2026-12-01'}, {currency:'EUR'},
    {coverage:{status:'complete'}}, {coverage:{status:'unavailable'}}, {unverifiedPendingAlertCount:undefined},
    {pendingCents:null}, {pendingCents:-5}, {pendingCents:0.15}]) {
    assert.equal(pendingActivity({...bank,...invalid}).alertLabel,'');
  }
});
