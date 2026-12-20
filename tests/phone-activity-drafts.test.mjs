import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';
const { phoneActivityDrafts: drafts, validPhoneActivity, savedPhoneSets, mentionsUnresolvedWorkout } = await importCupcakeSource('phoneActivityDrafts.ts');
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
const pair = {status:'saved',stepsAdded:1400,handledSteps:true,handledExercise:true,
  exercises:[saved.exercise, {activity:'situps',reps:41}]};
for (const fields of [pair, {...pair,stepsAdded:undefined},
  {...pair,exerciseDeleted:true,exercises:pair.exercises.slice(1)}]) {
  const source = call(report,fields);
  assert.ok(validPhoneActivity(source,source.phoneActivity));
  assert.deepEqual(await drafts(source),[]);
}
for (const corrupt of [{exercise:saved.exercise}, {exercises:[saved.exercise]}, {exercises:[saved.exercise,saved.exercise]},
  {exercises:[null,saved.exercise]}, {exercises:[saved.exercise,{activity:'situps',reps:1001}]},
  {exercises:[saved.exercise,{activity:'rowing',reps:41}]}, {exercises:null}, {exerciseDeleted:true,exercises:[]},
  {handledExercise:false}, {handledSteps:undefined,stepsAdded:undefined}, {status:'review'}]) {
  const source = call(report,{...pair,...corrupt});
  assert.equal(validPhoneActivity(source,source.phoneActivity),false);
  assert.deepEqual(await drafts(source),[]);
}
assert.deepEqual(await drafts({...call(report,pair),sourceVersion:'b'.repeat(64)}),[]);
assert.deepEqual(await drafts(call(['I did 12 push-ups, 42 sit-ups and 2 squats.'],pair)),
  await drafts(call(['I did 2 squats.'])));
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

// Only the owner's completed, unit-labelled restart is eligible for preview.
// Two different finished counts still require clarification.
const restart = [
  "I did a hundred squats I did 21 lunges, and I've taken extra steps.",
  "I took 432 Sorry. 4321 steps.", [bot,'Did I get those right?'], "That's correct. Yes.",
];
const repaired = await drafts(call(restart));
assert.deepEqual(repaired.map(d=>[d.steps?.count,d.exercise?.activity,d.exercise?.reps]),
  [[4321,'squats',100],[undefined,'lunges',21]]);
const plain = await drafts(call(['I completed 100 squats, 21 lunges and 4321 extra steps.']));
assert.deepEqual(repaired, plain);
assert.deepEqual(await drafts(call(restart, {status:'saved',handledSteps:true,stepsAdded:4321,
  handledExercise:true,exercise:{activity:'squats',reps:100}})), [plain[1]]);
const savedLunges = {status:'saved',handledSteps:true,stepsAdded:4321,handledExercise:true,
  exercise:{activity:'lunges',reps:21}};
assert.deepEqual(await drafts(call(restart,savedLunges)), [{day:plain[0].day,exercise:plain[0].exercise}]);
assert.deepEqual(await drafts(call(restart,{handledSteps:true,handledExercise:true})), []);
assert.deepEqual(await drafts(call(restart,{handledSteps:true,handledExercise:true,exerciseDeleted:true})), []);
for (const line of ["Don't save it.", 'Do not save that.', 'Sorry. Five thousand.', 'That was yesterday.']) {
  assert.deepEqual(await drafts(call([...restart, line])), []);
}
assert.deepEqual(await drafts(call(["I did 43, sorry, 4,321 extra steps."])),
  await drafts(call(["I did 4321 extra steps."])));
for (const lines of [
  ["I did extra steps. I did 432 sorry. 9876 steps."],
  ["I did 432 steps. Sorry. 4321 steps."], ["I did 432 sorry. 4321 steps?", 'Yes.'],
  ["I did 432 sorry.", [bot,'How many?'], '4321 steps.'],
  ["I did 432 sorry.", [bot,'4321 steps?'], 'Yes.'],
  ["I did 432 sorry. 4321 steps.", "No, cancel that."],
  ["I did 432 sorry. 4321 steps. I did 432 steps."],
  ["I did extra steps. I did 432 sorry. 4321 steps yesterday."],
  ["I did a hundred or twenty squats."], ["I did 42 sorry. 423 push-ups."],
  ["I did extra steps. I did 42 sorry. 420,000 steps."],
]) assert.deepEqual(await drafts(call(lines)),[],JSON.stringify(lines));
console.log('phone-activity-drafts: spoken hundreds, corrected step prefix, replay and conflict checks passed');

// A confirmed estimate can be offered for editing. Keep the original request
// identities, even on reordered readbacks and provider split turns.
const estimates = "I've done 14 more push ups. I've done about 25 more sit ups. And I've walked about 2100 more steps";
const heard = 'I heard 2100 extra steps, 14 more push ups, and 25 more sit ups. Is that right?';
const confirmed = [estimates,[bot,heard],"Yes. That's correct."];
const full = ["Sure do. What's going on? Hello?",[bot,'How many of each did you do?'], ...confirmed,
  [bot,'Got it, babe. I will check both after the call. Can check fitness then. Talk soon.'],'Hi.'];
const exact = await drafts(call(['I did 14 pushups, 25 situps and 2100 extra steps.']));
assert.equal(exact.length,2);
assert.deepEqual(await drafts(call(full)),exact);
assert.deepEqual(await drafts(call([...confirmed,[bot,"I'll check that after the call. You can check Fitness then."]])),exact);
assert.deepEqual(await drafts(call([estimates,[bot,heard.replace('14 more','about 14 more')],'Yes.'])),[]);
assert.deepEqual(await drafts(call([...estimates.split('. '),[bot,heard.replace('2100','2,100')],'Yes.',"That's correct."])),exact);
assert.deepEqual(await drafts(call(full,saved)),[exact[1]]);
assert.deepEqual(await drafts(call(full,pair)),[]);
assert.deepEqual(await drafts(call(full,{handledSteps:true,handledExercise:true})),[]);
for (const lines of [
  [estimates],confirmed.slice(0,2),[estimates,[bot,heard],'Both.'],[estimates,[bot,heard],'No.'],
  [estimates,[bot,heard],'Yes, wait.'],[estimates,[bot,heard],[bot,'Anything else?'],'Yes.'],
  [estimates,[bot,'Is that right?'],'Yes.'],[estimates,[bot,heard.replace('14','15')],'Yes.'],
  [estimates,[bot,heard.replace('25','14')],'Yes.'],[estimates,[bot,heard.replace('2100','2110')],'Yes.'],
  [estimates,[bot,heard.replace('14 more push ups, ','')],'Yes.'],
  [estimates.replace('2100 more','2100'),[bot,heard],'Yes.'],
  [estimates.replace('25 more','21 more'),[bot,heard],'Yes.'],
  [estimates.replace("I've done 14 more push ups. ",''),[bot,heard],'Yes.'],
  [estimates.replace('about 25','about 21 or 25'),[bot,heard],'Yes.'],
  [estimates.replace("I've walked","I haven't walked"),[bot,heard],'Yes.'],
  [...confirmed,'No, cancel that.'],[...confirmed,[bot,'Great.'],"Don't save it."],
  [...confirmed,[bot,'Got it.'],'I meant 32 sit ups.'],
  ['I did 13 push ups.',[bot,'Okay.'], ...confirmed],
]) assert.deepEqual(await drafts(call(lines)),[],JSON.stringify(lines));
console.log('phone-activity-drafts: confirmed estimates, matching readback, corrections and handled sets passed');

// A step restart can straddle a tool filler. Leave the field empty, even
// after assent. All three sets must come directly from the owner as well.
const mixed = [
  [bot,'How many steps and exercises did you complete?'],
  'I did 12 push ups I did 19 sit ups. How many steps? 4? 4500.',
  '450 and', [bot,'Give me a moment.'], 'steps. I also did 8 jumping jacks.',
];
const offer = 'As of a few minutes ago I see 321 steps. Should I log 450 extra steps on top of that? Plus 12 push ups, 19 sit ups, and 8 jumping jacks?';
const complete = [...mixed,[bot,offer],'Yes. Yes, please.',[bot,'I will check that after the call.'],
  'I said yes, please.',[bot,'Thanks.'],'Alright. Thanks.'];
// Exercise receipts come from the account's verified projection. The owner
// transcript never reopens those lanes, including after individual deletions.
const threeSets = [{activity:'pushups',reps:12},{activity:'situps',reps:19},{activity:'jumping jacks',reps:8}];
const four = {...pair,stepsAdded:450,exercises:threeSets};
const directFour = ['I did 450 extra steps, 12 push ups, 19 sit ups and 8 jumping jacks.'];
for (let mask=0; mask<8; mask++) {
  const survivors = threeSets.filter((_,index)=>mask & (1<<index)).reverse();
  for (const lines of [directFour,complete]) {
    const source = call(lines,{...four, exerciseDeleted:mask===7 ? undefined : true,
      exercises:survivors.length ? survivors : undefined});
    assert.ok(validPhoneActivity(source,source.phoneActivity));
    assert.deepEqual(await drafts(source),[]);
  }
}
for (const corrupt of [
  {exercises:[threeSets[2]]}, {exercises:[threeSets[0],{activity:'pull-ups',reps:1}]},
  {exercises:[...threeSets,threeSets[1]]}, {exercises:[threeSets[0],threeSets[1],threeSets[1]]},
  {exercises:[...threeSets.slice(0,2),{activity:'jumpingjacks',reps:8}]},
  {exercises:[...threeSets.slice(0,2),{activity:'jumping jacks',reps:0}]},
  {exercises:[...threeSets.slice(0,2),null]}, {handledExercise:undefined},
  {handledSteps:undefined,stepsAdded:undefined}, {exercise:threeSets[2]}, {status:'review'},
]) {
  const source = call(directFour,{...four,...corrupt});
  assert.equal(validPhoneActivity(source,source.phoneActivity),false);
  assert.deepEqual(await drafts(source),[]);
}
console.log('phone-activity-drafts: verified three-set bundles and all deletion combinations passed');

const movements = [...threeSets,{activity:'pullups',reps:1},{activity:'squats',reps:27},
  {activity:'lunges',reps:34},{activity:'burpees',reps:1000}];
const allMoves = ['I did 450 extra steps, 12 push ups, 19 sit ups, 8 jumping jacks, 1 pull‑up, 27 squats, 34 lunges and 1000 burpees.'];
assert.equal((await drafts(call(allMoves))).length,7);
for (let mask=0; mask<128; mask++) {
  const subset = movements.filter((_,index)=>mask & (1<<index));
  const exercises = [...subset].reverse();
  const lines = ['I did 450 extra steps, '+subset.map(item=>item.reps+' '+item.activity).join(', ')+'.'];
  if (subset.length >= 2) {
    const source = call(lines,{...four,exercises});
    assert.ok(validPhoneActivity(source,source.phoneActivity));
    assert.deepEqual(savedPhoneSets(source.phoneActivity),subset);
    assert.deepEqual(exercises,[...subset].reverse());
    assert.deepEqual(await drafts(source),[]);
    assert.equal(mentionsUnresolvedWorkout(source),false);
  }
  if (subset.length < 7) {
    const source = call(allMoves,{...four,exerciseDeleted:true,exercises:exercises.length ? exercises : undefined});
    assert.ok(validPhoneActivity(source,source.phoneActivity));
    assert.deepEqual(await drafts(source),[]);
    assert.equal(mentionsUnresolvedWorkout(source),false);
  }
}
for (const corrupt of [
  {exerciseDeleted:true,exercises:movements}, {exercises:[...movements, movements[0]]},
  ...[0,-1,1.5,1001,'13',true,null].map(reps=>({exercises:[...threeSets,{activity:'pullups',reps}]})),
]) {
  const source = call(allMoves,{...four,...corrupt});
  assert.equal(validPhoneActivity(source,source.phoneActivity),false);
  assert.deepEqual(await drafts(source),[]);
}
const unclear = ['I did 12 push-ups, 19 sit-ups and 8 jumping jacks. I took some steps.',
  [bot,'Should I log 900 extra steps and the three sets?'],
  'No, I meant 475 steps. And I did a pull-up too.',
  [bot,'475 more steps, 12 push-ups, 19 sit-ups and 8 jumping jacks?'],
  'Yes, but add my pull-ups too.'];
assert.deepEqual(await drafts(call(unclear)),[]);
assert.equal(mentionsUnresolvedWorkout(call(unclear)),true);
assert.equal(mentionsUnresolvedWorkout(call(['500 extra steps, 12 pull-ups. No, 550.'])),true);
for (const source of [
  call(['What are the next steps?']), call(['We discussed lunch.']),
  call(['How do pull-ups compare to squats?']),call(['My goal is 1500 steps and 10 sit-ups.']),
  call(['Tomorrow I plan to add 15 pull-ups and 2 squats.']), call(["I didn't do push-ups or sit-ups."]),
  call([[bot,'How many steps and pull-ups?'],'Yes.']),
  call(['I took 800 steps.',[bot,'What about push-ups?']]),
  call([['Other (trusted coach)','I did 500 steps and 10 pull-ups.']]),
  call(unclear,{status:'checking'}),call(unclear,{handledExercise:true}),
  call(unclear,{handledSteps:true}), {...call(unclear),isCurrentSourceVersion:false},
  {...call(unclear),text:'User: I did 10 pull-ups and 450 steps.'},
]) assert.equal(mentionsUnresolvedWorkout(source),false);
console.log('phone-activity-drafts: all 120 workout groups, 127 deletion states and caller-only review links passed');
const conflict = await drafts(call(complete));
const aligned = await drafts(call(['I did 450 extra steps, 12 push ups, 19 sit ups and 8 jumping jacks.']));
assert.equal(aligned.length,3);
assert.deepEqual(conflict,[{...aligned[0],steps:{...aligned[0].steps,count:null}},...aligned.slice(1)]);
assert.deepEqual(await drafts(call(complete)),conflict);
assert.deepEqual(await drafts(call(complete,pair)),[aligned[2]]);
assert.deepEqual(await drafts(call(complete,{handledSteps:true,handledExercise:true})),[]);
assert.deepEqual(await drafts(call(complete,{handledSteps:true,handledExercise:true,exerciseDeleted:true})),[]);
assert.deepEqual(await drafts(call(complete,{status:'checking'})),[]);
for (const lines of [
  mixed, [...mixed,[bot,offer]], [...mixed,[bot,offer],'No.'], [...mixed,[bot,offer],'Yes, wait.'],
  [...mixed,[bot,offer],[bot,'What did you say?'],'Yes.'], [...mixed,[bot,offer],'Sure, except for the steps.'],
  [...mixed,[bot,offer],'Yes.',[bot,'Thanks.'],'No, wrong number.'],
  [...complete,'I meant a different amount.'], [...complete,'Never mind.'], [...complete,'Do not save.'],
  [...mixed,[bot,offer.replace('450 extra','321 extra')],'Yes.'],
  [...mixed,[bot,offer.replace('12 push','17 push')],'Yes.'],
  [...mixed,[bot,offer.replace('8 jumping jacks','8 lunges')],'Yes.'],
  [...mixed,[bot,offer.replace(', and 8 jumping jacks','')],'Yes.'],
  [...mixed.slice(0,-1),'steps.',[bot,offer],'Yes.'],
  [...mixed.slice(0,-1),'steps. I did not do 8 jumping jacks.',[bot,offer],'Yes.'],
  [...mixed.slice(0,-1),'steps. I did 8 jumping jacks yesterday.',[bot,offer],'Yes.'],
  [...mixed.slice(0,-1),'steps. I did 8 jumping jacks. I did 5 jumping jacks.',[bot,offer],'Yes.'],
  [...mixed.slice(0,-1),'steps. Maybe I did 8 jumping jacks.',[bot,offer],'Yes.'],
  [...mixed.slice(0,-1),'steps. She said I did 8 jumping jacks.',[bot,offer],'Yes.'],
  [...mixed.slice(0,-1),'steps. I did 8 jumping jacks last week.',[bot,offer],'Yes.'],
]) assert.deepEqual(await drafts(call(lines)),[],JSON.stringify(lines));
console.log('phone-activity-drafts: conflicting step fragments, explicit assent, independent sets and suppression passed');

// Synthetic multi-turn correction. The assistant's first guess and the
// owner's abandoned, unlabelled numbers must not become reps or steps.
const corrected = [
  [bot,'How many steps, push-ups, sit-ups and jumping jacks?'],
  'Well, I did 17 jumping jacks. I did 34 and 25 what did I do? Hold on a moment. Let me think. I did what did you ask me again?',
  [bot,'I heard 17 jumping jacks 3425 push ups, and nothing yet on steps or sit ups. Is that right?'],
  'Actually, I did do, like, 1875 steps. And then on push ups, I did 18.',
  [bot,'I heard 1875 steps. 18 push ups, 0 sit ups, and 17 jumping jacks. Is that right?'],
  'Oh, yeah. I did. I also did 29 setups. Yeah. So the rest is correct, but 29 sit ups as well.',
  [bot,'I heard 1 87 75 steps. 18 push ups, 29 sit ups, and 17 jumping jacks. Is that right?'],
  'Yeah. That’s right.',
  [bot,"Got it. I'll check all four after the call. You can check Fitness then. Talk soon."],
];
const asSpoken = await drafts(call(['I did 18 push ups, 29 sit ups and 17 jumping jacks.']));
assert.equal(asSpoken.length,3);
const correctedExpected = [{...asSpoken[0],steps:{...aligned[0].steps,count:null}},...asSpoken.slice(1)];
assert.deepEqual(await drafts(call(corrected)),correctedExpected);
assert.deepEqual(await drafts(call([[bot,'Hi, are you free?'],'Yeah. I got a minute. What’s up?',
  corrected[0], corrected[1].replace('34 and 25', '350 and 25 4'), ...corrected.slice(2,-1),
  [bot,'I’ll check after the call. Look in Fitness. What else is on your mind, friend?']])),correctedExpected);
assert.deepEqual(await drafts(call(corrected,{handledSteps:true})),asSpoken);
assert.deepEqual(await drafts(call(corrected,saved)),asSpoken.slice(1));
assert.deepEqual(await drafts(call(corrected,pair)),[asSpoken[2]]);
for(const receipt of [four,{...four,exerciseDeleted:true,exercises:threeSets.slice(1)},
  {handledSteps:true,handledExercise:true},{status:'checking'}])
  assert.deepEqual(await drafts(call(corrected,receipt)),[]);
const variant = [
  'I completed 29 situps. I took 1875 steps.',[bot,'I heard only the steps. Is that correct?'],
  'For jumping jacks, I did 17. I also did 18 push-ups.',
  [bot,'You did 187 5 steps, 17 jumping jacks and 29 sit-ups, 18 pushups. Did I get that right?'],
  'Yep!',[bot,'Thanks.'],'Goodbye.',
];
const reordered = await drafts(call(variant));
assert.deepEqual(reordered.map(d=>d.exercise),[asSpoken[2].exercise,asSpoken[1].exercise,asSpoken[0].exercise]);
assert.deepEqual(reordered[0].steps,correctedExpected[0].steps);
const change = (i, line)=>corrected.map((value,index)=>index===i?(i%2?line:[bot,line]):value);
for (const lines of [
  corrected.slice(0,7), change(7,'Yes, except the push ups.'), change(7,'Maybe.'), change(7,'No.'),
  [...corrected,'Wait.'], [...corrected,'Actually, 12.'], [...corrected,"Don't log them."],
  change(1,'I did 19 jumping jacks. I did 17 jumping jacks.'), change(1,'I did 17 jumping jacks yesterday.'),
  change(1,'I did 17 jumping jacks. I did 350 and 25 4 situps what did I do?'),
  change(1,'I did 17 jumping jacks?'), change(1,'I did 17 jumping jacks. I did 11 push-ups.'),
  change(1,'He did 17 jumping jacks.'), change(1,'I did 17 jumping jacks. 22.'),
  change(1,"I didn't do 17 jumping jacks."), change(1,'I did 17 or 18 jumping jacks.'),
  change(3,'Actually, I did 1875 steps. On push ups, I did 17.'),
  change(3,'Actually, I did 1875 steps. I did 18.'), change(3,'I did 1875 steps.'),
  change(3,'I did 1875 steps. I did 1500 steps. I also did 18 push ups.'),
  change(3,'For push ups, I did 18.'), change(5,'I did 29 setups.'),
  change(5,'I did 28 setups. I did 29 sit ups.'), change(5,'I did 29 sit ups, I think.'),
  change(6,corrected[6][1].replace('29 sit','28 sit')),
  change(6,corrected[6][1].replace('29 sit ups','18 push ups')),
  change(6,corrected[6][1].replace('18 push ups, ','')),
  change(6,corrected[6][1].replace('18 push ups','18 push ups and 3 lunges')),
  change(6,corrected[6][1].replace('Is that right?', 'Can we talk again?')),
  change(8,'Sorry, I heard 27 push ups.'),
]) assert.deepEqual(await drafts(call(lines)),[],JSON.stringify(lines));
console.log('phone-activity-drafts: corrected owner reports, split recap, matching assent, exclusions and replay passed');

// A plain step readback resolves the amount, never the choice of total vs extra.
const opener = [[bot,"Hey, Alex. It’s Cupcake. Got a minute for me?"],"Yeah. I got a minute.",
  [bot,"How many steps push ups, sit ups, and jumping jacks did you do today?"]];
const natural = "I’ve done 2468 steps. I’ve done 17 jumping jacks. I’ve done sit ups. I’ve done let’s see. I’ve done 32 sit ups. And then push ups, I’ve done 7.";
const recap = "I heard 2,468 steps. 17 jumping jacks, 32 sit ups and 7 push ups. Is that right?";
const story = (line=natural, read=recap, yes="That’s correct.") =>
  [...opener,line,[bot,read],yes,[bot,"I’ll check that after the call. You can check fitness then."]];
const expectedWorkout = await drafts(call(["I did 2468 steps, 17 jumping jacks, 32 sit ups and 7 push ups."]));
assert.deepEqual(expectedWorkout.map(v=>[v.steps?.count,v.exercise.activity,v.exercise.reps]),
  [[2468,'jumping jacks',17],[undefined,'situps',32],[undefined,'pushups',7]]);
assert.deepEqual(await drafts(call(story())),expectedWorkout);
assert.deepEqual(await drafts(call(story(natural.replaceAll(' ', '  ').replaceAll('sit  ups','sit‑ups'),
  "I heard 7 push-ups, 32 situps, 17 jumping jacks and 2468 steps. Is that right?", "Yes."))),expectedWorkout);
assert.deepEqual(await drafts(call(story().slice(2,-1))),expectedWorkout);
assert.deepEqual(await drafts(call(story(),four)),[]);
assert.deepEqual(await drafts(call(story(),{handledSteps:true,handledExercise:true,exerciseDeleted:true})),[]);
assert.deepEqual(await drafts(call(story(),{handledSteps:true})),expectedWorkout.map(({day,exercise})=>({day,exercise})));
for (const lines of [
  story(natural.replace('sit ups.', 'push ups.')), story(natural.replace('sit ups.', '9 sit ups.')),
  story(natural.replace('32 sit ups', '32 push ups')),story(natural.replace('I’ve done 7.', '7.')),
  story(natural.replace('I’ve done 7.', 'he did 7.')),story(natural.replace('2468', '0')),
  story(natural.replace('2468', '100001')),story(natural.replace('32', '1001')),
  story(natural.replace('17 jumping jacks.', '17 jumping jacks yesterday.')),
  story(natural,recap.replace('2,468','2469')),story(natural,recap.replace('7 push','8 push')),
  story(natural,recap.replace('32 sit ups','32 push ups')), story(natural,recap.replace('17 jumping jacks, ','')),
  story(natural,recap,'Maybe.'),story(natural,recap,'No.'),story().slice(0,5),
  [...story(),'Actually, 10.'], [...story(),'Cancel that.'], [[bot,'I heard 7 push ups.'], ...story()],
  [...opener, natural.split('let’s see')[0],[bot,'Take your time.'],natural.split('let’s see')[1],...story().slice(4)],
]) assert.deepEqual(await drafts(call(lines)),[],JSON.stringify(lines));
console.log('phone-activity-drafts: natural workout restarts, exact independent readback, consent and replay passed');

const shortGreeting = story();
shortGreeting[1] = 'Yes.';
shortGreeting[2] = [bot,'How many extra steps, push-ups, sit-ups, and jumping jacks did you do today?'];
assert.deepEqual(await drafts(call(shortGreeting)),expectedWorkout);
shortGreeting[1] = "No, this is someone else's workout.";
assert.deepEqual(await drafts(call(shortGreeting)),[]);
