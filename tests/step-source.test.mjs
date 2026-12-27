import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { completeA55Count, parseStepsDay, stepReadingTime, stepsSourceLabel, stepsUpdatedLabel, stepsHistory, stepsDaySource, stepsSourceSummary, stepsTodayCaption } = await importCupcakeSource('stepsApi.ts');
const ring = {
  date: '2026-11-01', source: 'ringconn', winningSource: 'ringconn', count: 5100, windowBasis: 'calendar_day',
  windowStart: '2026-11-01T05:00:00Z', windowEnd: '2026-11-02T06:00:00Z',
  sources: [{ source: 'ringconn', count: 5100 }, { source: 'galaxy_a55', count: 3350 }],
};
test('only the phone sample counts toward the A55 average across a shared full 25-hour Chicago day', () => {
  assert.equal(completeA55Count(parseStepsDay(ring)), 3350);
  assert.equal(completeA55Count(parseStepsDay({ ...ring, sources:[{source:'galaxy_a55', count:0}] })), 0);
  for (const change of [
    { sources:[] }, { sources:[...ring.sources, ring.sources[1]] }, { source:'owner-reported' },
    { sources:[{ source:'galaxy_a55', count:3.4 }] }, { sources:[{source:'galaxy_a55', count:5200}] },
    { windowBasis:'trailing_24h_previous_day' }, { windowEnd:'2026-11-02T05:00:00Z' },
  ]) assert.equal(completeA55Count(parseStepsDay({ ...ring, ...change })), null);
});

test('the step card shows the measurement window, not a later capture or upload', () => {
  const now = Date.parse('2026-11-01T19:00:00Z');
  const sample = { ...ring, windowEnd:'2026-11-01T18:27:00Z', capturedAt:'2026-11-01T18:54:00Z',
    updatedAt:'2026-11-01T19:00:00Z' };
  assert.equal(stepsUpdatedLabel(parseStepsDay(sample), now, true), 'Through 12:27 PM CT · 33m ago');
  assert.equal(stepsUpdatedLabel(parseStepsDay(sample), now), '33m ago');
  assert.equal(stepsUpdatedLabel(parseStepsDay({ ...sample, windowEnd:ring.windowEnd }), now, true), 'Through 12:54 PM CT · 6m ago');
  assert.equal(stepsUpdatedLabel(parseStepsDay({ ...sample, source:'owner-reported' }), now, true), 'Updated just now');
  assert.equal(stepsUpdatedLabel(parseStepsDay(ring), now, true), 'Time unavailable');
});

test('Today explains overlapping Galaxy and RingConn counts only when the server winner is supported', () => {
  const now = Date.parse('2026-11-01T19:00:00Z');
  const day = { ...ring, sourcesCount:2, windowEnd:'2026-11-01T18:36:00Z', updatedAt:'2026-11-01T19:00:00Z' };
  const caption = changes => stepsTodayCaption(parseStepsDay({ ...day, ...changes }), now);
  const phone = { source:'galaxy_a55', winningSource:'galaxy_a55' };
  assert.equal(caption({}), 'RingConn · 24m ago · Higher of 2');
  assert.equal(caption({ ...phone, count:5400, sources:[{source:'galaxy_a55',count:5400},ring.sources[0]] }),
    'Galaxy A55 · 24m ago · Higher of 2');
  assert.equal(caption({ ...phone, sources:[ring.sources[0],{source:'galaxy_a55',count:5100}] }),
    'Galaxy A55 · 24m ago · Both match');
  for (const change of [
    { sourcesCount:3 }, { windowBasis:'reported_day' }, { sources:[ring.sources[0]] }, { count:8450 },
    { sources:[ring.sources[0],{source:'apple_health', count:4200}] },
    { sources:[ring.sources[0],{source:'galaxy_a55', count:5400}] },
  ]) assert.equal(caption(change), 'RingConn · 24m ago');
  assert.equal(caption({ windowEnd:undefined }), 'RingConn · Synced just now · Higher of 2');
  assert.equal(caption({ windowEnd:undefined, updatedAt:'2026-11-01T19:01:00Z' }),
    'RingConn · Time unavailable · Higher of 2');
  assert.equal(stepsTodayCaption(parseStepsDay(day), Date.parse('2026-11-02T06:15:00Z')), 'RingConn · Sun, Nov 1');
});

test('Today keeps a recent manual addition separate from the age of the sensor count', () => {
  const now = Date.parse('2026-11-01T19:00:00Z');
  const mixed = { ...ring, count:5500, source:'owner-reported', winningSource:'owner-reported',
    deviceSteps:5100, untrackedSteps:400, stepRevision:3, updatedAt:'2026-11-01T19:00:00Z',
    sources:[{source:'owner-reported',count:5500},...ring.sources], windowEnd:'2026-11-01T16:30:00Z' };
  const day = parseStepsDay(mixed);
  assert.equal(stepsTodayCaption(day, now), 'RingConn + entries · Device 2h ago');
  assert.equal(day.count, 5500);
  assert.equal(stepsTodayCaption({ ...day, windowEnd:undefined }, now), 'RingConn + entries · Device time unknown');
  assert.equal(stepsTodayCaption({ ...day, deviceSteps:null, count:400 }, now), 'Your entries · just now');
});

test('a malformed or wrong-day foreground sample cannot replace a known reading', async () => {
  const today = '2026-11-02';
  for (const entries of [null, [ring], [{...ring, date:today, count:-2}], [{...ring,date:today},{...ring,date:today}]]) {
    await assert.rejects(stepsHistory(async () => ({entries}),today,today));
  }
  assert.deepEqual((await stepsHistory(async () => ({entries:[]}),today,today)).days, []);
});

test('untracked steps are included once in the server total and stay separate from device counts', () => {
  const reported = { ...ring, count:5500, source:'owner-reported', winningSource:'owner-reported',
    deviceSteps:5100, untrackedSteps:400, stepRevision:3,
    sources:[{source:'owner-reported',count:5500},...ring.sources] };
  const day = parseStepsDay(reported);
  assert.equal(day.count, 5500);
  assert.equal(day.untrackedSteps, 400);
  assert.equal(stepsDaySource(day), 'RingConn + entries');
  assert.equal(stepsSourceSummary(day), 'RingConn + entries');
  assert.equal(completeA55Count(day), null);
  assert.equal(stepsDaySource(parseStepsDay({...reported,count:5600})), 'Your entries');
  assert.equal(stepsDaySource(parseStepsDay({...reported,sources:[]})), 'Device + entries');
  for (const count of [5100,5400]) {
    const conflict={...reported,sources:[...reported.sources,{source:'apple_health',count}]};
    assert.equal(stepsDaySource(parseStepsDay(conflict)), 'Device + entries','do not invent a winner for tied or inconsistent sensors');
  }
  assert.equal(stepsDaySource(parseStepsDay({...reported,count:400,deviceSteps:null,sources:[]})), 'Your entries');
  for (const change of [
    {stepRevision:0}, {source:'ringconn'}, {deviceSteps:undefined}, {count:5499},
    ...[0, -1, 401, 1.5, '100', true, null].map(untrackedSteps => ({untrackedSteps})),
  ]) assert.equal(parseStepsDay({...reported,...change}), null);
  assert.equal(stepsDaySource(parseStepsDay(ring)), 'RingConn');
});

test('iPhone leads on its own clock and the A55 average keeps the Galaxy window across DST', async () => {
  const now = Date.parse('2026-11-01T19:00:00Z');
  const apple = {source:'iphone',count:7500};
  const sources = [apple, ...ring.sources];
  const row = { ...ring, ...apple, winningSource:'iphone', sources, sourcesCount:3,
    windowEnd:'2026-11-01T18:20:00Z',updatedAt:'2026-11-01T18:59:00Z',
    deviceReadings:sources.map(s => ({...s,status:'verified',
      observedAt:s.source === 'iphone' ? '2026-11-01T18:20:00Z' : '2026-11-01T18:36:00Z'})) };
  const day = parseStepsDay(row);
  assert.equal(stepsSourceLabel('iphone'),'iPhone');
  assert.equal(stepsSourceSummary(day),'iPhone · highest of 3');
  assert.equal(stepsTodayCaption(day,now),'iPhone · 40m ago · Highest of 3');
  assert.equal(stepsUpdatedLabel(day,now,true),'Through 12:20 PM CT · 40m ago');
  assert.deepEqual(day.deviceReadings.map(r => stepReadingTime(r,now)),['12:36 PM CT','12:36 PM CT','12:20 PM CT']);
  const history = await stepsHistory(async () => ({entries:[row]}),day.date,day.date);
  assert.equal(history.phoneAverage,true);
  assert.equal(completeA55Count({...day,windowEnd:ring.windowEnd}),null);
  const complete = parseStepsDay({...row,deviceReadings:row.deviceReadings.map(r =>
    r.source === 'galaxy_a55' ? {...r,observedAt:ring.windowEnd} : r)});
  assert.equal(completeA55Count(complete),3350);
  const extra = parseStepsDay({...row, source:'owner-reported',winningSource:'owner-reported',
    count:7900, sourcesCount:4, sources:[...sources,{source:'owner-reported',count:7900}],
    stepRevision:1, deviceSteps:7500, untrackedSteps:400, windowBasis:'reported_day',windowEnd:'2026-11-01T18:59:00Z'});
  assert.equal(stepsTodayCaption(extra,now),'iPhone + entries · Device 40m ago');
  assert.equal(stepsSourceSummary(extra),'iPhone + entries');
  for (const observedAt of [null,'bad','2026-11-01T18:20:00','2026-10-31T18:20:00Z','2026-11-01T19:02:00Z']) {
    const sample = parseStepsDay({...row,deviceReadings:row.deviceReadings.map(r => r.source === 'iphone' ? {...r,observedAt} : r)});
    assert.equal(stepReadingTime(sample.deviceReadings[2],now),null);
    assert.equal(stepsUpdatedLabel(sample,now,true),'Time unavailable');
  }
});

test('ties are credited once and a different observation time stays attached to each device', () => {
  const now = Date.parse('2026-11-01T19:00:00Z');
  function tie(phone, sameTime) {
    const sources = [ring.sources[0],{source:'iphone',count:5100},{source:'galaxy_a55',count:phone}];
    return parseStepsDay({ ...ring,sources,sourcesCount:3,windowEnd:'2026-11-01T18:36:00Z',
      deviceReadings:sources.map(s => ({...s,status:'verified',observedAt:
        sameTime || s.source !== 'iphone' ? '2026-11-01T18:36:00Z' : '2026-11-01T18:20:00Z'})) });
  }
  assert.equal(stepsSourceSummary(tie(5100,true)),'All 3 devices agree');
  assert.equal(stepsTodayCaption(tie(5100,true),now),'All 3 match · 24m ago');
  assert.equal(stepsTodayCaption(tie(3400,true),now),'2 tied for highest · 24m ago');
  assert.equal(stepsTodayCaption(tie(3400,false),now),'2 tied for highest');
  assert.equal(stepsUpdatedLabel(tie(3400,false),now,true),'Different times');
});
