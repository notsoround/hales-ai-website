import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { stepReplay } = await importCupcakeSource('stepReplay.ts');
const day = '2026-12-27';
const now = Date.parse(day + 'T10:35:00-06:00');
const at = (time) => day + 'T' + time + ':00-06:00';
const row = (start, end, steps) => ({ start:at(start), end:at(end), steps });
const first = row('00:00','00:10',5);
const second = row('00:10','00:15',5);
const third = row('00:15','00:50',6);
const replay = (rows, phone = 16) => stepReplay(rows,day,phone,now);

test('orders a copy, collapses exact repeats and chooses the most steps in a window, never a pace', () => {
  const data = Object.freeze([third,second,first,{...second},third]);
  const result = replay(data);
  assert.deepEqual(result, { segments: [first,second,third].map(({start,end,steps}) => ({
    start:Date.parse(start),end:Date.parse(end),steps,
  })), peak:2,total:16,complete:true });
  assert.equal(data[0],third);
  assert.equal(replay([second,first],10).peak,0);
  assert.equal(replay([first,second,third],17).complete,false);
});

test('confirmed zero is data; missing windows stay empty without a sum inferred from the phone', () => {
  const zero = row('00:00','00:05',0);
  assert.deepEqual(replay([zero],0), {
    segments:[{start: Date.parse(zero.start), end: Date.parse(zero.end), steps:0}], total:0, peak:0, complete:true,
  });
  const morning = row('09:05','09:10',23);
  const delayed = replay([morning],700);
  assert.equal(delayed.complete,false);
  assert.equal(delayed.total,23);
  assert.equal(delayed.segments[0].start,Date.parse(morning.start));
  const gap = replay([zero,morning],23);
  assert.equal(gap.complete,false);
  assert.equal(gap.segments.length,2);
  assert.equal(gap.peak,1);
});

test('rejects conflicting duplicates, overlapping windows, unsupported counts and excess input', () => {
  for (const data of [[],null,{},[null],[first,{}],[first,{...first,steps:6}],[first,row('00:09','00:11',0)],
    [row('00:00','00:36',1)], [row('00:01','00:01',1)], [row('00:02','00:01',1)], Array(1025).fill(first)]) {
    assert.equal(replay(data),null);
  }
  assert.equal(replay([first,second],9),null);
  for(const bad of [-1,100001,0.5,Infinity,NaN,null,undefined,'5',false]){
    assert.equal(replay([{...first,steps:bad}]),null);
    assert.equal(stepReplay([first],day,bad,now),null);
  }
});

test('checks local Chicago boundaries and refuses a future or malformed clock', () => {
  for (const end of [at('10:36'),day+'T00:05:00',day+'T00:05:00-06:61',day+'T00:05:00+18:00',
    day+'T24:00:00-06:00','2026-12-28T00:01:00-06:00','',null,123]) {
    assert.equal(replay([{...first,end}]),null);
  }
  assert.equal(replay([row('10:31','10:36',1)]),null);
  assert.equal(replay([{...first,start:'2026-12-27T05:59:59Z'}]),null);
  assert.equal(stepReplay([first], day, 5, NaN),null);
  assert.equal(stepReplay([first], '2026-02-30', 5, now),null);
  assert.equal(stepReplay([{start:'2026-02-30T00:00:00-06:00',end:'2026-03-02T00:05:00-06:00',steps:5}], '2026-03-02',5,now),null);
  assert.equal(replay([{...first,start:'2026-12-27T06:00:00.000000Z'}],5).complete,true);
});

test('spring and fall clocks move by real elapsed minutes; next midnight is an inclusive end', () => {
  for (const [date,start,end,midnight] of [
    ['2026-03-08','01:55:00-06:00','03:05:00-05:00','2026-03-09T05:00:00Z'],
    ['2026-11-01','01:55:00-05:00','01:05:00-06:00','2026-11-02T06:00:00Z'],
  ]) {
    const interval = {start:date+'T'+start,end:date+'T'+end,steps:43};
    const result = stepReplay([interval],date,43,now);
    assert.equal(result.segments[0].end-result.segments[0].start,600000);
    const atMidnight = {start:new Date(Date.parse(midnight)-60000).toISOString(),end:midnight,steps:1};
    assert.equal(stepReplay([atMidnight],date,1,now).total,1);
    assert.equal(stepReplay([{...atMidnight,end:new Date(Date.parse(midnight)+1).toISOString()}],date,1,now),null);
  }
});
