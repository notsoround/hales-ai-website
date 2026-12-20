import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';

const { missedCallVoiceIntent, savedMissedCallVoiceIntent } = await importCupcakeSource('missedCallVoiceIntent.ts');
const user = message => ({ role: 'user', message });
const request = user('Please mark all six missed calls as reviewed.');
const review = {kind:'review', count:6};

test('a later retraction supersedes the request, even after a greeting or an assistant echo', () => {
  for (const line of ["No, don't do that.", "No.", "Wait!", "Actually, no.", "Wait, don’t mark those yet.",
    "Nevermind", "Hold off", "Cancel", "Cancel that please.", "Leave those alone", "Just the last two"]) {
    const echo = {role:'assistant', message:request.message};
    assert.deepEqual(savedMissedCallVoiceIntent([request,user(line),echo,user('Thanks.')]), {kind:'cancel'}, line);
    assert.deepEqual(savedMissedCallVoiceIntent([request,user(line),request]), review, line);
  }
});

test('only user commands produce review previews', () => {
  assert.deepEqual(missedCallVoiceIntent(request.message),review);
  assert.equal(savedMissedCallVoiceIntent([{role:'assistant',message:request.message}]),null);
  for (const line of ['Missed calls to review.', 'Show me my missed calls', 'Do I have any missed calls?', 'Yeah.',
    'Mark my sixth missed call as reviewed', 'Mark three of my missed calls as reviewed']) {
    assert.equal(missedCallVoiceIntent(line),null,line);
  }
});
