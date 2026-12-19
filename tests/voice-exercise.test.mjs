// Local synthetic transcripts and stubbed exercise responses only.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server=await createServer({
  configFile:false,envDir:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false},
});
try {
  const {readVoicePostCall,callActivityMessage}=await server.ssrLoadModule('/src/components/cupcake/accountVoicePostCall.ts');
  const exercise={state:'saved',id:'exe_'+'a'.repeat(24),activity:'pushups',reps:13};
  const read=(extra={})=>readVoicePostCall({version:1,exercise,...extra});
  assert.deepEqual(read().exercise,exercise);
  const summary=callActivityMessage(read({steps:{state:'added',added:150,total:552,day:'2026-12-18'}}));
  assert.match(summary,/552/);
  assert.match(summary,/Saved 13 pushups in Fitness/);
  for(const changed of [{reps:0},{reps:12.5},{id:'bad'},{activity:'untrusted'}, {reps:1001}]) {
    assert.equal(read({exercise:{...exercise,...changed}}),undefined);
  }
  assert.equal(read({state:'unavailable'}).exercise,undefined);
  assert.doesNotMatch(callActivityMessage(read({exercise:{state:'failed'}})),/Saved/);
  const {voiceUserSpeech,voiceExerciseDrafts,saveVoiceExercise,matchesSavedExercise}=await server.ssrLoadModule('/src/components/cupcake/voiceExercise.ts');
  const when='2026-07-02T08:30:00Z';
  const source='test-call';
  const line='I did 13 push ups';
  const transcript='Assistant: Try push ups. I did 100 squats.\nYou: '+line+'.\nCupcake: I walked 5 minutes.';
  const serverItems=[{description:line,minutes:null,kcal:null,items:[{activity:'pushups',reps:13}]}];
  const scan=(value,items)=>voiceExerciseDrafts(value,source,when,items);
  assert.equal(voiceUserSpeech(transcript),line+'.');
  assert.equal(voiceUserSpeech('Assistant: I did 13 push ups. I had a burger.'),'');
  assert.deepEqual(await scan('Assistant: '+line,serverItems),[]);
  const drafts=await scan(transcript,serverItems);
  assert.equal(drafts.length,1);
  const [draft]=drafts;
  assert.match(draft.requestId,/^ex_[a-f0-9]{32}$/);
  assert.deepEqual(draft.items,[{activity:'pushups',reps:13}]);
  assert.equal(matchesSavedExercise(draft,{activity:'push-ups',reps:13}),true);
  assert.equal(matchesSavedExercise(draft,{activity:'squats',reps:13}),false);
  assert.equal(matchesSavedExercise(draft,{activity:'pushups',reps:14}),false);
  assert.equal(matchesSavedExercise(draft),false);
  const second={id:'exe_'+'b'.repeat(24),activity:'situps',reps:8};
  const multi=read({exercise:{...exercise,additional:[second]}});
  assert.equal(callActivityMessage(multi),'Saved 13 pushups and 8 situps in Fitness.');
  const secondDraft={...draft,items:[{activity:'sit ups',reps:8}]};
  assert.ok(matchesSavedExercise(draft,multi.exercise));
  assert.ok(matchesSavedExercise(secondDraft,multi.exercise));
  assert.ok(matchesSavedExercise({...draft,items:[...draft.items,...secondDraft.items]},multi.exercise));
  assert.ok(!matchesSavedExercise({...draft,items:[{activity:'situps',reps:7}]},multi.exercise));
  assert.match(callActivityMessage(read({exercise:{...exercise,reviewNeeded:true}})),/Check before adding/);
  for (const invalid of [false, [null], [{...second,reps:0}], [{...second,state:'failed'}],
        [{...second,id:exercise.id}], [{...second,activity:exercise.activity}], [second,second]]) {
    assert.equal(read({exercise:{...exercise,additional:invalid}}).exercise.state,'review');
  }
  assert.equal(draft.minutes,0);
  assert.equal(draft.kcal,0);
  assert.deepEqual(await scan(transcript),drafts);
  assert.deepEqual(await scan(line,[{...serverItems[0],minutes:25,kcal:150}]),drafts);
  assert.deepEqual(await scan(line+'. '+line+'.'),drafts);
  assert.deepEqual(await scan(line,[{description:line,items:[{activity:'pushups',reps:3}]}]),[]);
  assert.deepEqual(await scan(line,[{description:'I did 14 push ups'}]),[]);
  assert.notEqual((await voiceExerciseDrafts(line,'second-call',when))[0].requestId,draft.requestId);
  assert.deepEqual(await voiceExerciseDrafts(line,source,null),[]);
  for(const movement of ['pushups','push-ups','pull ups','sit ups','burpees','jumping jacks','lunges','squats']) {
    const [entry]=await scan('I did eleven more '+movement);
    assert.equal(entry?.items[0].reps,11,movement);
  }
  for(const invalid of ['I did 10 to 15 pushups','I did twenty three push ups','I did 3 sets of 10 squats',
    'Did you do 20 squats?','I did not do 12 pushups','I did 1001 squats','I did 120 more steps',
    'I did 22.5 squats','I did 7 or 9 pushups','I am going to do 12 sit ups','I did 5 squats and 12-15 push-ups',
    'I did the dishes','I did the dishes for 40 minutes','I did not walk','I want to do 10 squats']) {
    assert.deepEqual(await scan(invalid),[],invalid);
  }
  const [timed]=await scan('I walked for 35 minutes and burned 210 calories.');
  assert.equal(timed.minutes,35);
  assert.equal(timed.kcal,210);
  const [steps]=await scan('I walked for 20 minutes.');
  assert.equal(steps.minutes,20);
  assert.equal(steps.kcal,0);
  const sent=[];
  const stub=async body=>{
    sent.push(body);
    return {entry:{...body,id:'workout-1'}};
  };
  assert.equal(sent.length,0);
  await saveVoiceExercise(stub,draft);
  await saveVoiceExercise(stub,(await scan(transcript))[0]);
  assert.equal(sent[0].action,'exercise_log');
  assert.equal(sent[0].basis,'quick-log-unestimated');
  assert.equal(sent[0].performedAt,'2026-07-02T08:30:00.000Z');
  assert.deepEqual(sent[0],sent[1]);
  await assert.rejects(saveVoiceExercise(async body=>({entry:{...body,id:'w',items:[]}}),draft),/verified/);
  console.log('PASS voice exercise speaker, rep, metadata, replay and confirmation checks');
} finally {
  await server.close();
}
