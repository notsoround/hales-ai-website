import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { replaySnapshot, singleGalaxy, stepStory } = await importCupcakeSource('stepStory.ts');
const { parseStepsDay } = await importCupcakeSource('stepsApi.ts');

function pair(phone, ring) {
  const source = phone >= ring ? 'galaxy_a55' : 'ringconn';
  return {
    date:'2026-03-08', count:Math.max(phone, ring), source, winningSource:source,
    windowBasis:'calendar_day', windowStart:'2026-03-08T06:00:00Z', windowEnd:'2026-03-09T05:00:00Z',
    sourcesCount:2, sources:[{source:'ringconn', count:ring}, {source:'galaxy_a55', count:phone}],
  };
}

function report(devices, count, untrackedSteps) {
  return {
    ...devices, windowBasis:'reported_day', source:'owner-reported', winningSource:'owner-reported',
    stepRevision:3, deviceSteps:devices.count, count, untrackedSteps,
    sourcesCount:devices.sources.length + 1, sources:[...devices.sources, {source:'owner-reported', count}],
  };
}

test('one higher reading or tie, including zero, whichever order the two devices arrive', () => {
  for (const [phone, ring, winner] of [[0,0,null],[500,500,null],[0,5,'ringconn'],[100000,75000,'galaxy_a55']]) {
    const day = pair(phone, ring);
    const expected = {result:winner ? 'winner' : 'tie', phone, ring, winner, total:day.count, extra:0, gap:Math.abs(phone-ring)};
    assert.deepEqual(stepStory(parseStepsDay(day)),expected);
    assert.deepEqual(stepStory(parseStepsDay({...day,sources:[...day.sources].reverse()})),expected);
    assert.deepEqual(stepStory({...day,stepRevision:2,deviceSteps:day.count}),expected, 'restored device reading');
    assert.deepEqual(stepStory({...day,sourcesCount:undefined,winningSource:undefined}),expected);
  }
});

test('the reported row repeats the server total, only explicit extras can be displayed as an addition', () => {
  const plus = report(pair(4500,4900),5050,150);
  const expected = {result:'addition', phone:4500, ring:4900, winner:'ringconn', total:5050, extra:150, gap:400};
  assert.deepEqual(stepStory(parseStepsDay(plus)),expected);
  assert.deepEqual(stepStory(report(pair(4900,4900),5050,150)), {...expected,phone:4900,winner:null,gap:0});
  assert.deepEqual(stepStory(report(pair(0,0),150,150)), {...expected,phone:0,ring:0,total:150,winner:null,gap:0});
  // A daily replacement can be lower, identical or higher. Never infer an addition.
  for (const saved of [report(pair(4500,4900),5100,150), ...[300,4900,5050].map(n => report(pair(4500,4900),n))]) {
    assert.deepEqual(stepStory(parseStepsDay(saved)),{...expected, result:'comparison', winner:null, total:saved.count, extra:0});
  }
});

test('a comparison requires a unique pair, a coherent winner and matching calendar window', () => {
  const day = pair(4500,4900);
  const [ring, phone] = day.sources;
  for (const change of [
    {date:'2026-02-30'}, {date:'invalid'}, {windowBasis:'trailing_24h_previous_day'}, {windowBasis:'reported_day'},
    {windowStart:'2026-03-08T07:00:00Z'}, {windowEnd:'2026-03-09T06:00:00Z'},
    {windowEnd:day.windowStart}, {windowEnd:'2026-03-08T16:00:00'}, {windowEnd:'broken'},
    {count:9400}, {source:'galaxy_a55'}, {winningSource:'galaxy_a55'}, {source:'galaxy_a55',winningSource:'galaxy_a55'},
    {source:'health_connect',winningSource:undefined}, {deviceSteps:null}, {deviceSteps:4500}, {untrackedSteps:1},
    {sourcesCount:3}, {sources:undefined}, {sources:[ring]}, {sources:[ring,ring]}, {sources:[phone,phone]},
    {sources:[phone,ring,{source:'apple_health',count:1}]}, {sources:[ring,{source:'apple_health',count:4500}]},
    ...[undefined,null,true,'1',1.2,-1,100001,NaN,Infinity].map(count => ({sources:[ring,{...phone,count}]})),
  ]) assert.equal(stepStory({...day,...change}),null,JSON.stringify(change));
  const dst = {...day, date:'2026-11-01', windowStart:'2026-11-01T00:00:00-05:00', windowEnd:'2026-11-02T06:00:00Z'};
  assert.equal(stepStory(dst)?.winner,'ringconn');
  assert.equal(stepStory({...dst,windowEnd:'2026-11-02T06:00:01Z'}),null);
  assert.equal(stepStory({...day,windowStart:undefined,windowEnd:'2026-03-08T08:23:20Z'})?.winner,'ringconn');
});

test('a contradictory manual breakdown cannot supply device labels or extra steps', () => {
  const day = report(pair(4500,4900),5050,150);
  for (const change of [
    {deviceSteps:4500}, {deviceSteps:null}, {deviceSteps:undefined}, {stepRevision:0}, {stepRevision:undefined},
    {windowBasis:'calendar_day'}, {winningSource:'ringconn'}, {sourcesCount:2}, {sources:day.sources.slice(0,2)},
    {sources:[...day.sources.slice(0,2),{source:'owner-reported',count:150}]},
    {sources:[...day.sources.slice(0,2),{source:'native_health',count:5050}]},
    ...[0,151,-2,0.2,'150',null].map(untrackedSteps => ({untrackedSteps})),
  ]) assert.equal(stepStory({...day,...change}),null,JSON.stringify(change));
});

test('only a verified daily Galaxy sample gets the solo replay', () => {
  const phone = { ...pair(621, 500), sourcesCount:1, sources:[{source:'galaxy_a55',count:621}] };
  assert.equal(singleGalaxy(phone),true);
  assert.equal(singleGalaxy({ ...phone, sources:undefined, sourcesCount:undefined }),true);
  for (const invalid of [{source:'ringconn'}, {count:711}, {winningSource:'other'}, {windowBasis:'unknown'},
      {sourcesCount:2}, {windowEnd:'2026-03-09T06:00:00Z'}, {untrackedSteps:32}]) {
    assert.equal(singleGalaxy({ ...phone, ...invalid }),false);
  }
  assert.equal(singleGalaxy(pair(620, 619)),false);
});

function triple(phone, ring, iphone, status = 'verified') {
  const day = pair(phone,ring);
  const deviceReadings = [
    {source:'iphone', count:iphone, status, observedAt:status === 'missing' ? null : '2026-03-08T17:40:00Z'},
    ...day.sources.map(sample => ({...sample, status:'verified', observedAt:day.windowEnd})),
  ];
  const sources = deviceReadings.filter(r => r.status === 'verified').map(({source,count}) => ({source,count}));
  const winner = status === 'verified' && iphone > day.count ? 'iphone' : day.source;
  return { ...day, deviceReadings, sources, sourcesCount:sources.length, source:winner, winningSource:winner,
    count:winner === 'iphone' ? iphone : day.count };
}

test('all three sources share one maximum, a lead over second place, and no artificial tie breaker', () => {
  for (const [phone,ring,iphone,winner,gap] of [
    [567,234,560,'galaxy_a55',7], [250,500,0,'ringconn',250], [100,500,850,'iphone',350],
    [560,260,560,null,0], [100,750,750,null,0], [0,0,0,null,0],
  ]) {
    const raw = triple(phone,ring,iphone);
    const day = parseStepsDay(raw);
    assert.deepEqual(stepStory(day),{result:winner ? 'winner' : 'tie', phone, ring, iphone, winner, total:day.count, extra:0, gap});
    const reordered = parseStepsDay({...raw, deviceReadings:[...raw.deviceReadings].reverse(), sources:[...raw.sources].reverse()});
    assert.deepEqual(day.deviceReadings.map(d => d.source), ['galaxy_a55','ringconn','iphone']);
    assert.equal(replaySnapshot(day), replaySnapshot(reordered));
    assert.equal(stepStory(parseStepsDay({...raw,deviceReadings:undefined})).winner,winner);
    const extra = parseStepsDay(report(raw,day.count+42,42));
    assert.deepEqual(stepStory(extra),{result:'addition',phone,ring,iphone,winner,total:day.count+42,extra:42,gap});
    const manual = parseStepsDay(report(raw,800));
    assert.equal(stepStory(manual).result,'comparison');
    assert.equal(stepStory(manual).winner,null);
    assert.equal(stepStory(manual).extra,0);
  }
});

test('missing, partial and review values never compete, even when larger or equal', () => {
  for (const [count,status] of [[null,'missing'], [null,'partial'], [8400,'partial'], [4200,'review'], [0,'review']]) {
    const raw = triple(4100,4200,count,status);
    const day = parseStepsDay(raw);
    assert.deepEqual(stepStory(day),{phone:4100,ring:4200,winner:'ringconn',extra:0,total:4200,gap:100,result:'winner'});
    assert.equal(day.deviceReadings[2].count,count);
    assert.equal(day.deviceReadings[2].status,status);
    assert.equal(parseStepsDay({...raw, source:'iphone', winningSource:'iphone', count:count ?? 0}),null);
    assert.equal(parseStepsDay({...raw,sources:[...raw.sources,{source:'iphone',count:count ?? 0}],sourcesCount:3}),null);
  }
  const raw = triple(340,230,400);
  const lone = parseStepsDay({...raw,sources:raw.sources.slice(0,1),sourcesCount:1,
    deviceReadings:raw.deviceReadings.map(d => d.source === 'iphone' ? d : {...d,count:null,status:'missing',observedAt:null})});
  assert.equal(stepStory(lone).winner,'iphone');
  assert.equal(stepStory(lone).phone,undefined);
  assert.equal(singleGalaxy(lone),false);
});

test('a changed iPhone reading invalidates Replay and a contradictory comparison fails closed', () => {
  const raw = triple(8400,5100,1800);
  const day = parseStepsDay(raw);
  const [apple, ring, phone] = raw.deviceReadings;
  assert.notEqual(replaySnapshot(day),replaySnapshot(parseStepsDay(triple(8400,5100,1850))));
  const later = parseStepsDay({...raw,deviceReadings:[{...apple,observedAt:'2026-03-08T19:30:00Z'},ring,phone]});
  assert.notEqual(replaySnapshot(day),replaySnapshot(later));
  for (const deviceReadings of [[apple,ring], [apple,ring,ring], [apple,phone,ring,phone],
    ...[{status:'missing'},{status:'current'},{source:'apple_health'},{count:-1},{count:0},{count:1.5},
       {count:null},{count:'1800'}].map(change => [{ ...apple, ...change },ring,phone])]) {
    assert.equal(parseStepsDay({...raw,deviceReadings}),null);
  }
  for (const change of [{count:15300},{sourcesCount:2},{source:'iphone',winningSource:'iphone'},
       {sources:[...raw.sources,{source:'other',count:-1}]}]) {
    assert.equal(parseStepsDay({...raw,...change}),null);
  }
});
