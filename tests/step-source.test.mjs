import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { completeA55Count, parseStepsDay, stepsUpdatedLabel, stepsHistory } = await importCupcakeSource('stepsApi.ts');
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

test('a malformed or wrong-day foreground sample cannot replace a known reading', async () => {
  const today = '2026-11-02';
  for (const entries of [null, [ring], [{...ring, date:today, count:-2}], [{...ring,date:today},{...ring,date:today}]]) {
    await assert.rejects(stepsHistory(async () => ({entries}),today,today));
  }
  assert.deepEqual((await stepsHistory(async () => ({entries:[]}),today,today)).days, []);
});
