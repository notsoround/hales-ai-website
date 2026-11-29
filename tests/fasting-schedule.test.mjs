import assert from 'node:assert/strict';
import test from 'node:test';
import { fastingWindow, INITIAL_SCHEDULE, plannedFastOn, readSchedule } from '../src/components/cupcake/fastingScheduleModel.ts';

test('selected evenings start a plan, including the following morning', () => {
  const plan = readSchedule({...INITIAL_SCHEDULE, days:['mon','fri']});
  assert.equal(plannedFastOn(plan, '2026-11-29'), null);
  const time = iso => fastingWindow(plan, Date.parse(iso));
  const start = '2026-12-01T01:00:00.000Z', end = '2026-12-01T17:00:00.000Z';
  assert.equal(time(start).active, true);
  assert.equal(time('2026-12-01T13:00Z').end, Date.parse(end));
  assert.equal(time('2026-11-30T23:59Z').start, Date.parse(start));
  assert.equal(time(end).start, Date.parse('2026-12-05T01:00Z'));
  assert.equal(time(end).active, false);
});
test('Central clock changes preserve elapsed duration and handle missing/repeated cutoff times', () => {
  const on = (date,cutoff) => plannedFastOn({...INITIAL_SCHEDULE,cutoff},date);
  assert.equal(on('2026-10-31','19:00').end, Date.parse('2026-11-01T16:00Z'));
  assert.equal(on('2026-03-07','19:00').end, Date.parse('2026-03-08T17:00Z'));
  assert.equal(on('2026-03-08','02:30').start, Date.parse('2026-03-08T08:30Z'));
  assert.equal(on('2026-11-01','01:30').start, Date.parse('2026-11-01T06:30Z'));
});
test('absent plan and malformed records stay distinguishable', () => {
  assert.equal(readSchedule(null),null);
  for (const diff of [{days:[]},{days:['tue','tue']},{days:['zzz']},{cutoff:'24:00'},{hours:30}]) assert.throws(()=>readSchedule({...INITIAL_SCHEDULE,...diff}));
});
