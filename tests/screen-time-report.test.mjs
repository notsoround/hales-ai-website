import assert from 'node:assert/strict';
import { formatScreenTimeMinutes, loadScreenTimeReport, screenTimeDayLabel } from '../src/components/cupcake/screenTimeReport.ts';

const now = new Date('2026-04-11T05:01:00Z'); // 12:01 a.m. Saturday in Chicago.
const packages = { 'com.example.reader': 5.25, 'com.google.android.youtube': 0.42, 'com.instagram.android': 0, 'com.snapchat.android': 0, 'com.facebook.katana': 0 };
const statuses = { 'com.example.reader':'reported', 'com.google.android.youtube':'reported', 'com.instagram.android':'reported', 'com.snapchat.android':'not_reported', 'com.facebook.katana':'not_installed' };
function usage(date, changes = {}) {
  const next = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
  return {type:'phone_usage', date, details:{
    date, source:'tasker', measurement_kind:'android_usage_report', window_start:date+'T05:00:00Z', window_end:next+'T05:00:00Z',
    captured_at:next+'T05:00:01Z', received_at:next+'T05:00:02Z', screen_time:packages, app_status:statuses, total_minutes:5.67, ...changes,
  }};
}

const newest = usage('2026-04-10');
const olderCapture = usage('2026-04-10', {captured_at:'2026-04-11T05:00:00Z'});
const conflictingTotal = usage('2026-04-10', {total_minutes:1234, captured_at:'2026-04-11T05:00:04Z'});
const calls = [];
const loaded = await loadScreenTimeReport(async body => {
  calls.push(body);
  return {items:[olderCapture, usage('2026-04-09'), {type:'steps'}, {type:'sleep'}, {type:'phone_activity'}, newest, conflictingTotal]};
}, now);
assert.deepEqual(calls, [{action:'phone_daily_list', start:'2026-04-10', end:'2026-04-11'}]);
assert.equal(loaded.date, '2026-04-10');
assert.equal(loaded.capturedAt, newest.details.captured_at);
assert.equal(loaded.receivedAt, newest.details.received_at);
assert.equal(loaded.windowStart, newest.details.window_start);
assert.equal(loaded.windowEnd, newest.details.window_end);
assert.equal(loaded.totalMinutes, 5.67);
assert.deepEqual(loaded.apps.map(a => [a.name,a.minutes,a.status]), [
  ['com.example.reader',5.25,'reported'], ['YouTube',0.42,'reported'], ['Instagram',0,'reported'],
  ['Facebook',null,'not_installed'], ['Snapchat',null,'not_reported'],
]);
assert.equal(formatScreenTimeMinutes(0.42), '0.42 min');
assert.equal(formatScreenTimeMinutes(31.5), '31.5 min');
assert.equal(formatScreenTimeMinutes(0), '0 min');
assert.equal(screenTimeDayLabel(loaded.date, now), 'Fri, Apr 10');
assert.equal(screenTimeDayLabel('2026-04-10', new Date('2026-04-11T04:57:00Z')), 'Fri, Apr 10');
assert.equal(screenTimeDayLabel('2025-12-31', new Date('2026-01-01T20:00:00Z')), 'Wed, Dec 31, 2025');

async function singleApp(status) {
  const report = usage('2026-04-10', {screen_time:{'com.example.reader':0},app_status:{'com.example.reader':status},total_minutes:0});
  return loadScreenTimeReport(async () => ({items:[report]}), now);
}
assert.equal((await singleApp('reported')).totalMinutes, 0);
assert.equal((await singleApp('not_reported')).totalMinutes, null);
assert.equal((await singleApp('not_installed')).totalMinutes, null);
assert.equal(await singleApp('unknown'), null);

const ranges = [];
const delayed = await loadScreenTimeReport(async body => {
  ranges.push([body.start, body.end]);
  return {items:ranges.length===1 ? [] : [usage('2026-04-06'), usage('2026-04-07'), usage('2026-03-31')]};
}, now);
assert.deepEqual(ranges, [['2026-04-10','2026-04-11'],['2026-04-05','2026-04-09']]);
assert.equal(delayed.date, '2026-04-07');
assert.equal(screenTimeDayLabel(delayed.date, now), 'Tue, Apr 7');
assert.equal(await loadScreenTimeReport(async () => ({items:[]}), now), null);
await assert.rejects(loadScreenTimeReport(async () => ({}), now), /could not be read/);
await assert.rejects(loadScreenTimeReport(async () => {throw new Error('Session expired');}, now), /Session expired/);
console.log('Screen-time report model tests passed.');
