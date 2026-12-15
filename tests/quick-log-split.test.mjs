// Synthetic local speech, no microphone or account requests.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false, envDir: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false },
});
try {
  const { splitQuickLog } = await server.ssrLoadModule('/src/components/cupcake/quickLogSplit.ts');
  const { quickLogItems, quickLogKind, quickLogRequest, stepTotal } = await server.ssrLoadModule('/src/components/cupcake/quickLogActions.ts');
  const food = 'Okay I’m just recording a quick note I want to say that I had a cup of yogurt just now this is vanilla yogurt I just literally ate a cup so add that to my meal';
  const activity = 'I just did 14 more push-ups';
  const original = food + ' and also ' + activity;
  assert.equal(quickLogKind(original), 'note', 'single-entry fallback stays conservative');
  const rows = splitQuickLog(original);
  assert.deepEqual(rows, [{kind:'meal', text:food}, {kind:'exercise', text:activity}]);
  const [meal,exercise] = rows.map((row,i) => quickLogRequest({
    ...row, requestId:'synthetic-'+i, day:'2026-04-02', time:'15:15',
  }, Date.parse('2026-04-02T20:15:41Z')));
  assert.equal(meal.action, 'food_manual_log');
  assert.equal(meal.description, food);
  assert.equal(exercise.action, 'exercise_log');
  assert.equal(exercise.description, activity);
  assert.deepEqual(exercise.items, [{activity:'push-ups',reps:14}]);
  assert.deepEqual(quickLogItems('eleven more push ups'), [{activity:'push ups',reps:11}]);
  assert.deepEqual(quickLogItems('two sets of 5 more push-ups'), []);
  for (const compound of ['twenty three more push-ups', 'I just did seventy five more push-ups',
    'seventy-two more squats', 'eighty one sit-ups', 'ninety-five pull-ups']) {
    assert.deepEqual(quickLogItems(compound), [], compound);
  }
  for (const repeated of ['five squats and seventy five squats', 'seventy five squats and five squats']) {
    assert.deepEqual(quickLogItems(repeated), [{activity:'squats', reps:5}], repeated);
  }
  assert.deepEqual(splitQuickLog('I ate rice and beans, and did 10 squats and 2 burpees.'), [
    {kind:'meal',text:'I ate rice and beans'}, {kind:'exercise',text:'did 10 squats and 2 burpees.'},
  ]);
  assert.deepEqual(splitQuickLog('I got 6,300 steps. Then I napped for 20 minutes and ate 1.5 apples'), [
    {kind:'steps',text:'I got 6,300 steps'}, {kind:'nap',text:'I napped for 20 minutes'}, {kind:'meal',text:'ate 1.5 apples'},
  ]);
  assert.deepEqual(splitQuickLog('I did 10 lunges I drank tea'), [
    {kind:'exercise',text:'I did 10 lunges'}, {kind:'meal',text:'I drank tea'},
  ]);
  assert.deepEqual(splitQuickLog('I took a nap and save a note that the umbrella is upstairs'), [
    {kind:'nap',text:'I took a nap'}, {kind:'note',text:'save a note that the umbrella is upstairs'},
  ]);
  const walk = splitQuickLog('Yesterday I walked six thousand three hundred and ten steps and I ate rice');
  assert.deepEqual(walk.map(row => row.kind), ['steps', 'meal']);
  assert.equal(stepTotal(walk[0].text), '6310');
  assert.deepEqual(splitQuickLog('I ate soup and did 9 squats, can you log that?').map(row => row.kind), ['meal', 'exercise']);
  for (const text of [
    '', 'A plain note', 'I had coffee and toast', 'I ate a sandwich and drank milk',
    'I did 20 squats and 15 lunges', 'I walked 6,500 steps', 'I did 10 push-ups after dinner',
    'I didn’t eat soup and did 12 squats', 'I ate lunch and might do 8 squats',
    'I had coffee and did 10 push-ups and Mary did 20 push-ups',
    'I did 8 lunges and ate soup and he ate pizza',
    'I had soup and my brother did 12 push-ups', 'I paid for breakfast and did 3 lunges',
    'I ate and I want to do push-ups', 'I ate soup and skipped my nap',
    'I ate soup and saw someone do 8 push-ups', 'I ate soup and I have to do 10 squats',
    'I ate rice and I have 20 push-ups left', 'I drank water and I used to do 4 squats',
    'I took a nap and walked six thousand, three hundred and ten steps',
    'I ate a taco and did 12 squats?', 'I did 12 squats and ate soup and did 5 more squats',
    'I took a nap and walked 500 more steps', 'I ate fruit and I got about 5000 steps',
    'I got 5,100 steps and 5,200 steps and had a nap', 'I ate soup and did 10 lunges' + 'x'.repeat(2000),
  ]) assert.deepEqual(splitQuickLog(text), [], text);
  console.log('Mixed Quick note suggestions passed local separation, safety, repeated foods, rep counts and request isolation.');
} finally {
  await server.close();
}
