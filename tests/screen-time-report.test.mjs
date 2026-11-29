import assert from 'node:assert/strict';
import { formatScreenTimeMinutes, loadScreenTimeReports, screenTimeDayLabel } from '../src/components/cupcake/screenTimeReport.ts';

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
const result = await loadScreenTimeReports(async body => {
  calls.push(body);
  return {items:[olderCapture, usage('2026-04-09'), {type:'steps'}, {type:'sleep'}, {type:'phone_activity'}, newest, conflictingTotal]};
}, now);
assert.deepEqual(calls, [{action:'phone_daily_list', kind:'usage', start:'2026-04-05', end:'2026-04-11'}]);
assert.equal(result.usageOnly, true);
const loaded = result.reports[0];
assert.equal(loaded.windowKind, 'legacy');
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
  return (await loadScreenTimeReports(async () => ({items:[report]}), now)).reports[0] ?? null;
}
assert.equal((await singleApp('reported')).totalMinutes, 0);
assert.equal((await singleApp('not_reported')).totalMinutes, null);
assert.equal((await singleApp('not_installed')).totalMinutes, null);
assert.equal(await singleApp('unknown'), null);

const events = (date, start, end, window) => usage(date, {
  measurement_kind:'android_usage_events', usage_window:window, timezone:'America/Chicago',
  window_start:start, window_end:end, captured_at:end, received_at:end,
});
async function selections(items, when) {
  return (await loadScreenTimeReports(async () => ({items}), new Date(when))).reports;
}
const early = events('2026-04-11','2026-04-11T05:00:00Z','2026-04-11T14:00:00Z','day_to_now');
const recent = events('2026-04-11','2026-04-11T05:00:00Z','2026-04-11T15:00:00Z','day_to_now');
const yPartial = events('2026-04-10','2026-04-10T05:00:00Z','2026-04-11T04:30:00Z','day_to_now');
const yFull = events('2026-04-10','2026-04-10T05:00:00Z','2026-04-11T05:00:00Z','full_day');
const reports = await selections([yPartial, early, newest, recent, yFull], '2026-04-11T16:00:00Z');
assert.equal(reports[0].windowEnd,recent.details.window_end);
assert.equal(reports.find(r=>r.date==='2026-04-10').windowKind,'full_day');
const invalid = [
  {...recent, details:{...recent.details, window_start:'2026-04-11T05:03:00Z'}},
  {...recent, details:{...recent.details, usage_window:'full_day'}},
  {...recent, details:{...recent.details, timezone:'Invalid/Synthetic'}},
  {...recent, details:{...recent.details, date:'2026-04-10'}},
  events('2026-04-11','2026-04-11T05:00:00Z','2026-04-11T18:00:00Z','day_to_now')
];
assert.deepEqual(await selections(invalid, '2026-04-11T16:00:00Z'), []);
for (const [date, start, end] of [
  ['2026-03-08','2026-03-08T06:00:00Z','2026-03-09T05:00:00Z'],
  ['2026-11-01','2026-11-01T05:00:00Z','2026-11-02T06:00:00Z'],
]) {
  assert.equal((await selections([events(date,start,end,'full_day')],end))[0].windowKind,'full_day');
}
const ranges = [];
const delayed = await loadScreenTimeReports(async body => {
  ranges.push(body);
  if (body.kind) throw Object.assign(new Error('Earlier receiver'), {code:'usage_filter_unsupported'});
  return {items:ranges.length === 2 ? [] : [usage('2026-04-06'), usage('2026-04-07'), usage('2026-03-31')]};
}, now);
assert.equal(delayed.usageOnly,false);
assert.deepEqual(ranges.map(r=>[r.kind,r.start,r.end]), [
  ['usage','2026-04-05','2026-04-11'],[undefined,'2026-04-10','2026-04-11'],[undefined,'2026-04-05','2026-04-09'],
]);
assert.equal(delayed.reports[0].date, '2026-04-07');
assert.deepEqual((await loadScreenTimeReports(async () => ({items:[]}), now)).reports, []);
await assert.rejects(loadScreenTimeReports(async () => ({}), now), /could not be read/);
let deniedReads = 0;
await assert.rejects(loadScreenTimeReports(async () => {deniedReads++; throw new Error('Session expired');}, now), /Session expired/);
assert.equal(deniedReads,1,'A failed session never falls back to another query');
console.log('Screen-time coverage, window ordering, DST, reporting statuses and legacy receiver fallback passed.');
