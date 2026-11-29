import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';
const { phoneTranscriptForCards, voiceCardsRequest, voiceClockFor, VOICE_INTRO, wrapMessage, shownMessage, MAX_WRAPPED_INPUT, ACTIONS_MARK, suggestionsFrom } = await importCupcakeSource('assistantActionsModel.ts');
const { LABS } = await importCupcakeSource('labsFlags.ts');

// Synthetic transcript only.
const short = 'You: I had a synthetic turkey sandwich at noon.\nCupcake: Nice, about 500 calories.\nYou: Log that please.';
const request = voiceCardsRequest(short);
assert.ok(request.startsWith(VOICE_INTRO));
assert.ok(request.endsWith(short));
assert.ok(request.length <= MAX_WRAPPED_INPUT);
// Reviewing an old conversation keeps "just now" tied to its source, not today.
const pastDay = voiceCardsRequest('You: I just ate synthetic oats.', '2026-01-04T18:10:00-06:00');
assert.ok(pastDay.includes('Recorded conversation time: 2026-01-05T00:10:00.000Z.'));
assert.ok(pastDay.includes('not the date this recap was opened'));
assert.ok(voiceCardsRequest(short, 'invalid').includes('Recorded conversation time: unknown.'));
assert.ok(VOICE_INTRO.includes('ask me when instead of creating a dated card'));

// Legacy replies copied the UTC minute without Z. The original request was made in Chicago.
const utc = '2026-01-05T00:10:25.115Z';
const originalPrompt = ACTIONS_MARK + '\nNow, my local time: 2026-01-04T18:11 (America/Chicago).\n'
  + '\n\nMy message:\n' + VOICE_INTRO + 'Recorded conversation time: ' + utc + '.\n\nTranscript:\nYou: I had some soup.';
const clock = voiceClockFor(originalPrompt);
const proposal = (when, type='log_meal') => '```cupcake-action\n' + JSON.stringify(type==='log_meal'
  ? {type, description:'Fictional soup', when} : {type:'log_weight', value:180, unit:'lb', when}) + '\n```';
for (const now of [Date.parse(utc)+60000, Date.parse(utc)+86400000]) {
  for (const kind of ['log_meal','log_weight']) {
    const card = suggestionsFrom(proposal('2026-01-05T00:10',kind), now, clock)[0];
    assert.equal(card.proposal,null); assert.equal(card.callTimeProposal.type,kind); assert.equal(card.callTimeProposal.at,Date.parse(utc));
  }
  assert.equal(suggestionsFrom(proposal(utc), now, clock)[0].proposal.at,Date.parse(utc));
  assert.equal(suggestionsFrom(proposal('2026-01-03T18:20'), now, clock)[0].proposal.at,Date.parse('2026-01-03T18:20'));
}
assert.equal(suggestionsFrom(proposal('2026-01-05T00:10'), Date.parse(utc))[0].callTimeProposal,undefined);
assert.equal(voiceClockFor(originalPrompt.replace('America/Chicago','Europe/Paris')),undefined);
assert.equal(voiceClockFor('Transcript: Recorded conversation time: '+utc+'.'),undefined);
assert.ok(pastDay.includes('Local call time:') && pastDay.includes('including its final Z'));

// Too long: assistant lines are dropped first, the owner's lines are kept.
const long = Array.from({ length: 40 }, (_, i) => `You: synthetic line ${i} ${'x'.repeat(20)}\nCupcake: ${'y'.repeat(60)}`).join('\n');
const clipped = voiceCardsRequest(long);
assert.ok(clipped.length <= MAX_WRAPPED_INPUT);
assert.ok(!clipped.includes('Cupcake: '));
assert.ok(clipped.includes('synthetic line 39'));

// Still too long with only the owner's lines: the oldest go first.
const huge = Array.from({ length: 200 }, (_, i) => `You: synthetic ${i} ${'z'.repeat(30)}`).join('\n');
const tail = voiceCardsRequest(huge);
assert.ok(tail.length <= MAX_WRAPPED_INPUT && tail.includes('synthetic 199') && !tail.includes('synthetic 0 '));
// One enormous line is cut from the front.
assert.ok(voiceCardsRequest('You: ' + 'q'.repeat(5000)).length <= MAX_WRAPPED_INPUT);

// It rides the same suggestion wrapper as typed chat, within the server's 8000-character limit.
const wrapped = wrapMessage(request, { recentMeals: [{ mealId: 'meal_synthetic', what: 'Synthetic oats' }] });
assert.ok(wrapped.startsWith(ACTIONS_MARK) && wrapped.length <= 8000);
assert.equal(shownMessage(wrapped), request);

// Replies parse into the same Save cards.
const reply = 'Found one meal.\n```cupcake-action\n{"type":"log_meal","description":"Synthetic turkey sandwich","when":"2026-01-05T12:00","calories":500}\n```';
const found = suggestionsFrom(reply, Date.parse('2026-01-05T13:00:00'));
assert.equal(found.length, 1); assert.equal(found[0].proposal?.type, 'log_meal');

// Behind Labs, off by default.
assert.ok(LABS.some(l => l.key === 'voice-save-cards'));
// Phone transcripts map to the same form; no caller line means no card.
assert.equal(phoneTranscriptForCards('AI: Hi, synthetic.\nUser: I walked 20 minutes.\nCustomer: And weighed 180 pounds.'),
  'Cupcake: Hi, synthetic.\nYou: I walked 20 minutes.\nYou: And weighed 180 pounds.');
const saved = 'Provider-verified call transcript. Synthetic.\nOriginal provider transcript (exact text):\nAI: Hey.\nUser: I had synthetic eggs.\n\nOrdered provider speech turns:\n\nOwner:\nI had synthetic eggs.\n';
assert.equal(phoneTranscriptForCards(saved), 'Cupcake: Hey.\nYou: I had synthetic eggs.');
assert.equal(phoneTranscriptForCards('AI: Voicemail greeting only.'), '');
assert.equal(phoneTranscriptForCards(''), '');
console.log('voice-save-cards: ok');
