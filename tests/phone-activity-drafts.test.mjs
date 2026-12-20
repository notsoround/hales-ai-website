import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';
const { phoneActivityDrafts: drafts } = await importCupcakeSource('phoneActivityDrafts.ts');
const { nutritionDay } = await importCupcakeSource('nutritionModel.ts');
const owner = 'Matt (owner)', bot = 'Cupcake (AI assistant)';
const sourceObjectId = crypto.randomUUID(), sourceVersion = 'a'.repeat(64);
const occurredAt = new Date(Date.now() - 180000).toISOString();
const report = [
  "I did I've done", "thousand 400 steps, and I've done", '26 push ups.', 'And I did 41 sit ups.',
  [bot,'I heard 1400 extra steps and 26 push ups, that right?'],
  'Yes. And I did I did 41 sit ups too.', 'Well, I just told you I did 41 sit ups.',
  [bot,'What else?'], 'Why are you not checking my freaking sit ups or anything else that I’m doing?',
  "Yeah. So, uh, I hear you, but I don't want you to mess it up either. But maybe we need to change our strategy.",
];
function call(lines = report, fields = {}) {
  const turns = lines.map(item => Array.isArray(item) ? item : [owner,item]);
  const text = 'Provider-verified call transcript. Synthetic.\n\nOriginal provider transcript (exact text):\nUser: I did 999 steps.\n\nOrdered provider speech turns:\n\n'
      + turns.map(([role, line])=>role+':\n'+line).join('\n\n') + '\n\nAI/provider summary (interpretation, separate from original):\nUser: I did 9 burpees.';
  return { id: 'synthetic', sourceApp:'Cupcake phone transcript', sourceVersion, sourceState:'current', isCurrentSourceVersion:true,
    status:'ready', phoneActivity:{version:1,status:'review',...fields}, text,
    provenance:{sourceObjectId,sessionId:sourceObjectId,sourceSystem:'vapi-call-memory',channel:'vapi-phone',sourceVersion,occurredAt,
      eventType:'phone.call_memory.finalized.v3',attribution:{participantIdentity:'owner'}} };
}
const all = await drafts(call());
assert.equal(all.length,2);
assert.deepEqual(all.map(v=>[v.day,v.steps?.count,v.exercise?.activity,v.exercise?.reps]),[
  [nutritionDay(occurredAt),1400,'pushups',26],[nutritionDay(occurredAt),undefined,'situps',41]]);
assert.match(all[0].steps.requestId,/^voice_steps_[a-f0-9]{32}$/);
assert.match(all[0].exercise.requestId,/^ex_[a-f0-9]{32}$/);
assert.equal(all[0].exercise.performedAt,occurredAt);
assert.notEqual(all[0].exercise.requestId,all[1].exercise.requestId);
assert.deepEqual(await drafts(call()),all);
const saved = {status:'saved',stepsAdded:1400,handledSteps:true,handledExercise:true,exercise:{activity:'pushups',reps:26}};
assert.deepEqual(await drafts(call(report,saved)),[all[1]]);
assert.deepEqual(await drafts(call(report,{...saved,exercise:{activity:'pushups',reps:31}})),[all[1]]);
assert.deepEqual(await drafts(call(report,{handledSteps:true,handledExercise:true})),[]);
assert.deepEqual(await drafts(call(report,{handledSteps:true,handledExercise:true,exerciseDeleted:true})),[]);
assert.deepEqual(await drafts(call(report,{handledExercise:true})),[{day:nutritionDay(occurredAt),steps:all[0].steps}]);
const restated = await drafts(call(['I did twenty six push-ups and forty-one situps and 1,400 more steps.']));
assert.deepEqual(restated, all);
const names = await drafts(call(['I completed 2 squats, 5 jumping jacks and 10 lunges. I did 1 pull-up and 3 burpees.']));
assert.deepEqual(names.map(v=>v.exercise.activity),['squats','jumping jacks','lunges','pullups','burpees']);
for(const edits of [{status:'checking'},{version:2},{status:'saved'},{handledSteps:false},{exercise:{}},{exerciseDeleted:true}]) {
  assert.deepEqual(await drafts(call(report,edits)),[]);
}
for(const edits of [{sourceState:'superseded'},{isCurrentSourceVersion:false},{phoneActivity:null},{supersededByDocumentId:'other'},
  {sourceVersion:'b'.repeat(64)},{sourceApp:'Cupcake phone call memory'},{status:'error'},{text:'User: I did 123 steps.'}]) {
  assert.deepEqual(await drafts({...call(),...edits}),[]);
}
for (const changes of [{occurredAt:'not a date'},{sessionId:crypto.randomUUID()},{sourceObjectId:null},{attribution:{participantIdentity:'coach'}},
  {eventType:'phone.call_memory.finalized.v2'},{channel:'telegram'},{sourceSystem:'local'}]) {
  const c=call();
  assert.deepEqual(await drafts({...c,provenance:{...c.provenance,...changes}}),[]);
}
for(const lines of [
  [[bot,'I did 5 pushups.'], 'Yeah.'], [[bot,'Did you do 57 more steps?'],'Yes.'],
  [['Other (trusted coach)','I did 10 squats.']], [[bot,'User: I did 25 situps.']],
  ["I didn't do 17 pushups."], ['If I did 15 pushups.'], ['He did 3 squats.'], ['I did 3 squats?'],
  ['I did 26 pushups.',[bot,'OK.'],'No, make that 9.'], ['I did 19 burpees. I did 18 burpees.'],
  ['I did 8 burpees.',[bot,'I heard 8.'],'Actually, 18.'], ['I did 8 burpees.',[bot,'Can you repeat?'],'15.'],
  ['I did 10 to 20 pushups.'], ['I did 5 or 6 pushups.'], ['I did 3 sets of 8 pushups.'],
  ['I did 2,13 steps.'], ['I did 5.5 squats.'], ['I did 100001 steps.'], ['I did 1001 squats.'],
  ['I did 8 sit ups.',"Don't log that."], ['I did 500 steps yesterday.'], ['I did 500 steps. Actually, I meant 600.'],
  ['I did 1000',[bot,'steps?'],'15 pushups.'], ['I did 6 pullups. Ignore that.'],
]) assert.deepEqual(await drafts(call(lines)),[],JSON.stringify(lines));
const other = call();
other.provenance.sessionId = other.provenance.sourceObjectId = crypto.randomUUID();
assert.notEqual((await drafts(other))[0].steps.requestId,all[0].steps.requestId);
console.log('phone-activity-drafts: synthetic speaker isolation, lane suppression, repeated and split reports, retractions and replay keys passed');
