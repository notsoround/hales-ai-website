// Synthetic answers only. No account session, storage, audio or provider.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  answerInterview, editInterview, interviewChoices, interviewFields, interviewLabels,
  interviewQuestions, interviewQuestionFromText, interviewValue, startInterview,
} from '../src/components/cupcake/onboarding/interview.ts';
import {blank, coachOpening, engagementMode, featured, guides, picture, review} from '../src/components/cupcake/onboarding/model.ts';

const base = () => structuredClone(blank.answers);
const withWeight = () => ({...base(),guided:{weightLb:165,direction:'lose'}});
let seq=0;
const turn = (s,text,data={}) => ({field:s.field,text,sessionId:'synthetic',turnId:'reply-'+(++seq),...data});
const reply = (s,text,data) => answerInterview(s,turn(s,text,data));
const step = (field,text,a=base()) => reply(startInterview(a,field),text);

test('saved coaching tones keep their key and change only coaching, never the coach portrait',()=>{
  for (const guide of guides.filter(([id])=>featured(id))) {
    const avatar=guide[0], openings=new Set();
    for (const [engagement,label] of [['coach','Coach'],['spark','Playful'],['partner','Challenge']]) {
      const guided={avatar,engagement,engagementFor:avatar};
      assert.equal(engagementMode(guided),engagement);
      assert.equal(review({...base(),guided}).find(([key])=>key==='engagement')[2],label);
      assert.equal(picture(avatar,engagement),picture(avatar));
      const opening=coachOpening(guide,guided);
      assert.doesNotMatch(opening,/girlfriend|boyfriend|flirt|roleplay|sweetheart|mon amour|love you|\bbabe\b|\bpartner\b/i);
      openings.add(opening);
      assert.equal(engagementMode({...guided,engagementFor:undefined}),'coach');
    }
    assert.equal(openings.size,3);
  }
});

test('all turns have recognisable questions, labels, and usable examples',()=>{
  assert.equal(interviewFields.length,14);
  for (const field of interviewFields) {
    assert.ok(interviewLabels[field]);
    assert.equal(interviewQuestionFromText(interviewQuestions[field]),field);
    const caption='Got you. '+interviewQuestions[field].replace('’',"'").replace(/\?$/,'');
    assert.equal(interviewQuestionFromText(caption),field);
    for (const choice of interviewChoices[field] || []) {
      const s=step(field,choice.text,withWeight());
      assert.ok(!s.clarify,field+' · '+choice.text+' · '+s.clarify);
      assert.ok(s.completed.includes(field));
    }
  }
  assert.equal(interviewQuestionFromText('What is your main goal right now?'),'goal');
  assert.equal(interviewQuestionFromText('What is your height and your age?'),undefined);
  assert.equal(interviewQuestionFromText('Okay!'),undefined);
});

test('clear natural language fills exactly one field at a time, ending at review',()=>{
  const original=base();
  let s=startInterview(original);
  const replies=['I work right through lunch.', 'Higher protein and keto', 'Dairy, eggs and peanuts',
    'Direct.', 'I’m forty-two years old.', 'Five feet eleven inches.', 'Mostly seated.',
    'I weigh one hundred and seventy point five pounds.', 'Lose weight.', '160 lb', 'Five days a week.',
    'Breakfast, dinner and snacks.', 'Evening.', 'I work nights.'];
  for (const [i,text] of replies.entries()) {
    assert.equal(s.field,interviewFields[i]);
    s=reply(s,text);
    assert.equal(s.clarify,undefined,text);
    assert.ok(interviewValue(s.answers,interviewFields[i]),text);
    assert.equal(s.completed.length,i+1);
  }
  assert.equal(s.field,'review');
  assert.deepEqual(s.answers,{
    goal:replies[0],dietaryPreferences:['Higher protein','Keto'],foodsToAvoid:['Dairy','Eggs','Peanuts'],
    coachingStyle:'direct',guided:{age:42,heightIn:71,units:'imperial',activity:'desk',weightLb:170.5,
      direction:'lose',targetWeightLb:160,days:5,meals:['breakfast','dinner','snack'],reminder:'evening',notes:replies.at(-1)},
  });
  assert.deepEqual(original,base());
  assert.equal(reply(s,'160 lb'),s);
});

test('one finalized attributed turn per question, duplicates, reused words and late replies',()=>{
  const s=startInterview(base());
  const first=turn(s,'Walk more');
  assert.equal(answerInterview(s,{...first,final:false}),s);
  assert.equal(answerInterview(s,{...first,sessionId:''}),s);
  assert.equal(answerInterview(s,{...first,turnId:''}),s);
  assert.equal(answerInterview(s,{...first,text:'  '}),s);
  const d=answerInterview(s,first);
  assert.equal(answerInterview(d,first),d);
  assert.equal(answerInterview(d,{...first,field:'diet'}),d);
  assert.equal(answerInterview(d,turn(s,'stale field')),d);
  const a=reply(d,'no');
  const b=reply(a,'no');
  assert.equal(b.field,'style');
  assert.deepEqual(b.completed,['goal','diet','avoid']);
  assert.deepEqual(b.skipped,[]);
  assert.equal(answerInterview(d,{...first,field:'diet',sessionId:'later',text:'Keto'}).field,'avoid');
});

test('repeated skips, timeouts, review and explicit field edits keep unrelated data',()=>{
  let s=reply(startInterview(base()),'Sleep better');
  s=reply(reply(s,'Skip'),'Skip');
  assert.deepEqual(s.skipped,['diet','avoid']);
  assert.equal(s.field,'style');
  const paused=reply(s,'Please stop.');
  assert.ok(paused.paused);
  assert.equal(reply(paused,'direct'),paused);
  const resumed=startInterview(paused.answers,paused.field,paused.completed);
  s=reply(reply(resumed,'Gentle'),'Done');
  assert.equal(s.field,'review');
  const changed=reply(editInterview(s,'diet'),'Plant forward');
  assert.equal(changed.field,'review');
  assert.deepEqual(changed.answers.dietaryPreferences,['Plant-forward']);
  assert.equal(changed.answers.goal,'Sleep better');
  const held=reply(editInterview(changed,'diet'),'Skip');
  assert.deepEqual(held.answers,changed.answers);
  assert.equal(held.field,'review');
});

test('weights stay optional, branch according to direction, old targets cannot conflict',()=>{
  assert.equal(step('weight','skip').field,'days');
  assert.equal(step('direction','maintain',withWeight()).field,'days');
  assert.equal(step('direction','gain',withWeight()).field,'target');
  const skipped=step('direction','Leave weight out',{...base(),guided:{weightLb:154,targetWeightLb:165,direction:'gain'}});
  assert.deepEqual(skipped.answers.guided,{direction:'skip'});
  assert.equal(skipped.field,'days');
  const a={...base(),guided:{weightLb:180,direction:'lose',targetWeightLb:160}};
  const r=reply(editInterview(startInterview(a,'review'),'weight'),'150 pounds');
  assert.equal(r.answers.guided.targetWeightLb,undefined);
  assert.equal(r.field,'review');
  assert.equal(a.guided.targetWeightLb,160);
  assert.ok(step('target','185 lbs',a).clarify);
  assert.ok(step('target','180 lb',a).clarify);
  assert.ok(step('target','170 lb').clarify);
  assert.equal(step('target','170 lb',a).answers.guided.targetWeightLb,170);
});

test('spoken and typed measures accept units in either system and display consistently',()=>{
  for (const [text,inches] of [
    ['5 feet 11 inches',71],['five foot eleven',71],['5 ft. 11 in.',71],['5’11”',71],
    ['5′ 11″',71],['I’m 5 ft 10.5 in tall',70.5],['I am 6 feet',72],['72 inches',72],
  ]) assert.equal(step('height',text).answers.guided?.heightIn,inches,text);
  assert.equal(interviewValue(step('height','1.8 m').answers,'height'),'180 cm');
  assert.equal(interviewValue(step('height','180 centimeters').answers,'height'),'180 cm');
  for(const [text,label] of [['150 pounds','150 lb'],['130.5 lbs','130.5 lb'],['70 kilos','70 kg'],['74.1kg','74.1 kg']])
    assert.equal(interviewValue(step('weight',text).answers,'weight'),label,text);
  assert.equal(step('days','every day').answers.guided.days,7);
  assert.equal(step('days','twice a week').answers.guided?.days,2);
  assert.equal(step('age','I am thirty-one').answers.guided.age,31);
});

test('clarify ambiguity or contradictions instead of inserting guesses or clearing existing answers',()=>{
  for (const [field,answers] of Object.entries({
    height:['5 11','70','six nine','five feet twelve','6ft 14in','23 inches','10 feet','3 m','5 feet or 6 feet'],
    age:['seventeen','121','30.1','30 or 40','-30','20-21'],
    weight:['70','70 or 80 kg','-65 lbs','1501 lbs','75 kg and 10 pounds','about 150 pounds'],
    days:['0','8','-3','1 or 2','4.5 days'],
    diet:['Maybe keto','mostly','vegetarian or keto','I’m not sure','Yes'],
    avoid:['Nuts… well, some nuts.', 'Nuts', 'Some nuts', 'No dairy except cheese', 'Milk or nuts','Yes, maybe.','No, wait'],
    meals:['lunch but not dinner','lunch, sometimes dinner','no breakfast'],
    direction:['lose or gain','not gain','lose 12 pounds'],style:['gentle or direct','not direct','yes'],
    reminder:['tomorrow at 6','definitely not evening'],goal:['I don’t know','What do you think?'],
  }))for(const text of answers) {
    const a={...base(),goal:'Keep this',dietaryPreferences:['Keto'],foodsToAvoid:['Milk']};
    const s=step(field,text,a);
    assert.ok(s.clarify,field+' · '+text);
    assert.equal(s.field,field);
    assert.equal(s.answers,a);
    assert.deepEqual(s.completed,[]);
  }
});

test('corrections update a single answer, keep the current turn open and recover after clarification',()=>{
  let s=step('height','5 ft 11');
  s=reply(s,'Actually, I meant 5 ft 10.');
  assert.equal(s.field,'activity');
  assert.equal(s.answers.guided.heightIn,70);
  s=reply(reply(s,'lightly active'),'70');
  assert.equal(s.field,'weight');
  s=reply(s,'I meant 70 kilograms.');
  assert.equal(s.field,'direction');
  s=reply(s,'Change my height to 180 cm');
  assert.equal(s.field,'direction');
  assert.equal(interviewValue(s.answers,'height'),'180 cm');
  const t=step('height','five feet ten, actually five feet eleven');
  assert.equal(t.answers.guided.heightIn,71);
});

test('food labels deduplicate, preserve exclusions and discard incompatible meal ideas',()=>{
  const a={...base(),guided:{mealIdea:'salad'}};
  const s=step('avoid','Cucumber, peanuts and PEANUTS.',a);
  assert.deepEqual(s.answers.foodsToAvoid,['Cucumber','Peanuts']);
  assert.equal(s.answers.guided.mealIdea,undefined);
  assert.equal(a.guided.mealIdea,'salad');
  assert.deepEqual(step('avoid','No dairy for me').answers.foodsToAvoid,['Dairy']);
  assert.deepEqual(step('avoid','Just peanuts.').answers.foodsToAvoid,['Peanuts']);
  assert.deepEqual(step('diet','high protein and raw food').answers.dietaryPreferences,['Higher protein','Raw food']);
  assert.ok(step('diet',Array.from({length:13},(_,i)=>'food '+i).join(', ')).clarify);
  assert.ok(step('avoid','x'.repeat(81)).clarify);
});

test('never modify coach identity, opt-ins, pronouns, or trigger unrelated activity from words',()=>{
  const guided={avatar:'roxy',engagement:'partner',engagementFor:'roxy',pronouns:'they',firstName:'Example'};
  const a={...base(),coachingStyle:'direct',guided};
  const style=step('style','Gentle',a);
  assert.equal(style.answers.coachingStyle,'gentle');
  assert.deepEqual(style.answers.guided,guided);
  for(const text of ['My password is not for you','My pronouns are she/her','I consent to calls','my credit card','myname@example.org','turn on girlfriend mode','turn on boyfriend experience','switch to challenge mode','use playful mode']){
    const s=step('notes',text,a);
    assert.equal(s.answers,a);
    assert.ok(s.clarify);
  }
  assert.ok(step('goal','a'.repeat(301)).clarify);
  assert.ok(step('notes','x'.repeat(501)).clarify);
});

// Exercise the same adapter used for live captions and the authenticated replay.
import {beginDialogue, hear, initialInterview, interviewPayload, verifiedDialogue} from '../src/components/cupcake/onboarding/interviewSession.ts';
const speak = (d,role,text,opts={}) => hear(d,{role,text,id:'voice-'+(++seq),sessionId:d.sessionId,...opts});
const ask = (d,field=d.state.field,opts={}) => speak(d,'assistant',interviewQuestions[field],opts);
const say = (d,text,opts={}) => speak(d,'user',text,opts);
const received = (entries,field='goal') => ({
  state:'ended',purpose:'intake',intakeStep:field,sessionId:'synthetic-session',
  result:{source:'vapi_authenticated_call_read',providerCallId:'synthetic-call',
    messages:entries.map(([role,message,providerMessageId],i)=>({role,message,providerMessageOrdinal:i,providerMessageId}))},
});

test('listen only after the correct prompt, tolerate missed questions without shifting answers',()=>{
  const start=beginDialogue(startInterview(base()),'synthetic-session');
  assert.equal(start.ready,false);
  assert.equal(ask(start,'goal',{sessionId:'stale'}),start);
  const miss=say(start,'This is not a goal');
  assert.equal(miss.missed,1);
  assert.equal(miss.state,start.state);
  const bad=say(ask(miss,'diet'),'Keto');
  assert.equal(bad.state,start.state);
  const ready=ask(bad,'goal',{id:'q1'});
  assert.equal(ready.ready,true);
  assert.equal(say(ready,'old answer',{sessionId:'old'}),ready);
  const answered=say(ready,'Make time for lunch',{id:'a1'});
  assert.equal(answered.state.field,'diet');
  assert.equal(answered.ready,false);
  assert.equal(ask(answered,'goal',{id:'q1'}),answered);
  assert.equal(say(answered,'Make time for lunch',{id:'a1'}),answered);
  const late=say(answered,'another fragment');
  assert.equal(late.state,answered.state);
  const d=say(ask(late),'No');
  const a=say(ask(d),'No');
  assert.equal(a.state.field,'style');
  const paused=say(a,'Stop.');
  assert.equal(paused.state.paused,true);
  assert.equal(ask(paused),paused);
  const resumed=beginDialogue(paused.state,'next');
  assert.equal(resumed.ready,false);
  assert.equal(resumed.state.paused,false);
  assert.equal(say(resumed,'Done').state.field,'review');
});

test('re-ask an unclear question, edit a prior measurement and resume the pending question',()=>{
  const start=beginDialogue(startInterview(base(),'height'),'synthetic-session');
  const unclear=say(ask(start),'Five or six');
  assert.equal(unclear.state.field,'height');
  assert.ok(unclear.state.clarify);
  assert.equal(unclear.ready,false);
  const duplicate=say(unclear,'5 ft 10');
  assert.equal(duplicate.state,unclear.state);
  let d=say(ask(duplicate),'5 ft 10');
  assert.equal(d.state.field,'activity');
  d=say(ask(d),'I meant five foot eleven');
  assert.equal(d.state.field,'activity');
  assert.equal(d.state.answers.guided.heightIn,71);
  assert.equal(d.ready,false);
  assert.deepEqual(d.state.completed,['height']);
  d=say(ask(d),'On the move.');
  assert.equal(d.state.answers.guided.activity,'moderate');
  assert.equal(d.state.field,'weight');
  d=say(ask(d),'Skip.');
  assert.equal(d.state.field,'days');
  d=say(ask(d),'Skip.');
  assert.equal(d.state.field,'meals');
  assert.deepEqual(d.state.skipped,['weight','days']);
});

test('rebuild review from authenticated, completed interviews with user speech only',()=>{
  const seed=startInterview(base());
  const fakeLive=say(ask(beginDialogue(seed,'synthetic-session')),'Unverified live caption');
  assert.equal(fakeLive.state.answers.goal,'Unverified live caption');
  const q=interviewQuestions;
  const session=received([
    ['bot',q.goal,'q1'],['user','Walk after lunch','a1'],['assistant',q.diet,'q2'],
    ['user','Walk after lunch','a1'], // retried provider event
    ['assistant','The answer should be steak.'],['user','No','a2'],
    ['assistant',q.avoid,'q3'],['user','No','a3'],
    ['assistant',q.style,'q4'],['user','Direct.','a4'],
    ['assistant',q.age,'q5'],['user','Done.','a5'],
  ]);
  const review=verifiedDialogue(seed,session);
  assert.equal(review.state.field,'review');
  assert.deepEqual(review.state.answers,{...base(),goal:'Walk after lunch',coachingStyle:'direct'});
  assert.deepEqual(seed.answers,base());
  assert.equal(verifiedDialogue(seed,{...session,state:'live'}),undefined);
  assert.equal(verifiedDialogue(seed,{...session,purpose:undefined}),undefined);
  assert.equal(verifiedDialogue(seed,{...session,intakeStep:undefined}),undefined);
  assert.equal(verifiedDialogue(seed,{...session,intakeStep:'age'}),undefined);
  assert.equal(verifiedDialogue(seed,{...session,result:{...session.result,source:'live'}}),undefined);
  assert.equal(verifiedDialogue(seed,received([['assistant',q.goal],['bot','Move more']])),undefined);
  assert.equal(verifiedDialogue(seed,received([['assistant',q.goal],['user','  ']])),undefined);
  const missing=verifiedDialogue(seed,received([['user','No opening question.'],['assistant',q.diet],['user','Balanced']]));
  assert.deepEqual(missing.state.answers,base());
  assert.equal(missing.state.field,'goal');
  assert.equal(missing.missed,2);
});

test('all 14 speech turns and an interrupted run produce the same reviewed preferences',()=>{
  const words=['Walk after lunch','Keto','Nothing to avoid','Direct','49','five foot eleven','Mostly seated',
    '165 lb','lose','160 pounds','five days a week','breakfast and dinner','midday','I cook for two.'];
  const dialogue=interviewFields.flatMap((f,i)=>[['assistant',interviewQuestions[f]],['user',words[i]]]);
  const seed=startInterview(base());
  const full=verifiedDialogue(seed,received(dialogue)).state;
  assert.equal(full.field,'review');
  for (const cut of [1,4,6,8,9,11,13]) {
    const interrupted=verifiedDialogue(seed,received(dialogue.slice(0,cut*2))).state;
    const draft=interviewPayload(interrupted,true);
    assert.ok(draft.guided.step.length<=40);
    assert.match(draft.guided.step,/^[a-z][a-z0-9-]+$/);
    assert.ok(!JSON.stringify(draft).includes('synthetic-session'));
    const checkpoint=initialInterview({...blank,status:'draft',answers:draft});
    assert.equal(checkpoint.field,interviewFields[cut]);
    assert.deepEqual(checkpoint.completed,interrupted.completed);
    const rest=verifiedDialogue(checkpoint,received(dialogue.slice(cut*2),checkpoint.field)).state;
    assert.equal(rest.field,'review');
    assert.deepEqual(interviewPayload(rest,false),interviewPayload(full,false));
  }
  assert.equal(interviewPayload(full,false).guided.step,undefined);
});

test('checkpoint handles skips, final field, old drafts and malformed state without granting permissions',()=>{
  const a={...base(),guided:{avatar:'roxy',engagementFor:'roxy',engagement:'partner',pronouns:'he'}};
  let s=startInterview(a);
  for (const field of interviewFields) {
    if (s.field===field) s=reply(s,field==='goal'?'Better sleep':'Skip');
  }
  assert.equal(s.field,'review');
  const draft=interviewPayload(s,true);
  for (const k of ['engagement','engagementFor','pronouns']) assert.ok(!Object.hasOwn(draft.guided,k));
  assert.equal(a.guided.engagement,'partner');
  const restored=initialInterview({...blank,status:'draft',answers:draft});
  assert.equal(restored.field,'review');
  assert.deepEqual(restored.skipped,s.skipped);
  assert.deepEqual(restored.completed,s.completed);
  assert.equal(initialInterview({...blank,status:'complete',answers:draft}).field,'goal');
  for (const step of ['guide','height','iv-invalid-1-2','iv-height-!!!-0','iv-height-0-0-0-0']) {
    const profile={...blank,status:'draft',answers:{...base(),guided:{step}}};
    assert.equal(initialInterview(profile).field,'goal');
  }
});

test('recognized commands work during prompts and waiting, and never become preferences',()=>{
  const seed=beginDialogue(startInterview(base()),'synthetic-session');
  for(const ready of [seed,ask(seed)]) {
    for(const text of ['Pause','Stop, please.','Please stop recording!','Hold on','Cancel','Stop the interview','Turn off the mic']){
      const s=say(ready,text).state;
      assert.equal(s.paused,true,text);
      assert.equal(s.field,'goal');
      assert.equal(s.answers.goal,null);
    }
    for(const text of ['I’m done.','Review my answers','Finish','Skip the rest.']){
      const s=say(ready,text).state;
      assert.equal(s.field,'review',text);
      assert.equal(s.answers.goal,null);
    }
  }
  assert.equal(say(ask(seed),'Stop skipping lunch').state.answers.goal,'Stop skipping lunch');
});

test('an acknowledgement does not open the next answer window and corrections stay on topic',()=>{
  assert.equal(interviewQuestionFromText('I understand your main goal.'),undefined);
  let d=beginDialogue(startInterview(base()),'synthetic-session');
  d=speak(d,'assistant','Your main goal is up next.');
  assert.equal(d.ready,false);
  d=say(ask(d),'Manage lunch');
  d=say(ask(d),'Actually, keto');
  assert.equal(d.state.answers.goal,'Manage lunch');
  assert.deepEqual(d.state.answers.dietaryPreferences,['Keto']);
  d=say(ask(d),'My height is 175 cm');
  assert.equal(d.state.field,'avoid');
  assert.ok(d.state.clarify);
  assert.deepEqual(d.state.answers.foodsToAvoid,[]);
  d=say(ask(d),'I’m allergic to shellfish and soy.');
  assert.deepEqual(d.state.answers.foodsToAvoid,['Shellfish','Soy']);
  assert.ok(step('avoid','I can eat anything').clarify);
  const s=reply(step('height','six feet'),'Actually, 5 feet, 11 inches');
  assert.equal(s.answers.guided.heightIn,71);
  assert.equal(s.field,'activity');
});

test('editing from partial review preserves the next question and keeps skip semantics',()=>{
  let s=step('goal','Walk more');
  s=reply(s,'skip');
  s=reply(s,'skip');
  assert.equal(s.field,'style');
  let edited=reply(editInterview(s,'diet'),'More protein');
  assert.equal(edited.field,'style');
  assert.deepEqual(edited.skipped,['avoid']);
  edited=reply(editInterview(edited,'goal'),'skip');
  assert.equal(edited.field,'style');
  assert.equal(edited.answers.goal,'Walk more');
  const checkpoint=initialInterview({...blank,status:'draft',answers:interviewPayload(edited,true)});
  assert.equal(checkpoint.field,'style');
  assert.deepEqual(checkpoint.skipped,['avoid']);
  assert.deepEqual(checkpoint.answers.dietaryPreferences,['More protein']);
});

test('verified review follows split lists, ignores stale prompts and keeps tone opt-in separate',()=>{
  const q=interviewQuestions;
  const session=received([
    ['bot',q.goal],['user','Pack lunch'],['bot',q.diet],['user','Probably balanced and, uh, higher protein.'],
    ['bot',q.avoid],['user','Um, dairy, sesame, and, uh,'],['user','Let’s see, uh, walnuts.'],
    ['bot',q.avoid],['user','That is all.'],['bot',q.style],['user','Coach me real direct and a little playful.'],
    ['bot',q.style],['user','Girlfriend experience'],['bot',q.age],['user','34'],
    ['bot',q.height],['user','Five feet seven inches'],['bot',q.activity],['user','Moderately.'],
    ['bot','What’s your current weight?'],['bot','In pounds or kilos?'],['user','148 pounds'],
    ['bot',q.direction],['user','Gain. Weight.'],['bot',q.target],['user','156 lb'],['bot',q.days],
  ]);
  const review=verifiedDialogue(startInterview({...base(),coachingStyle:'gentle'}),session);
  const {answers,completed,field}=review.state;
  assert.deepEqual(completed,interviewFields.slice(0,10));
  assert.equal(field,'days');
  assert.deepEqual(answers.dietaryPreferences,['Balanced','Higher protein']);
  assert.deepEqual(answers.foodsToAvoid,['Dairy','Sesame','Walnuts']);
  assert.equal(answers.coachingStyle,'direct');
  assert.deepEqual(answers.guided,{age:34,heightIn:67,units:'imperial',activity:'moderate',weightLb:148,direction:'gain',targetWeightLb:156});
  assert.equal(interviewPayload(review.state,false).guided.engagement,undefined);
});

test('unfinished food list stays unconfirmed and the next clearly asked question resumes review',()=>{
  const seed=startInterview({...base(),foodsToAvoid:['Eggs']},'avoid');
  const fragment=say(ask(beginDialogue(seed,'s1')),'Um, peanuts and, uh,');
  assert.ok(fragment.state.clarify);
  assert.deepEqual(fragment.state.answers.foodsToAvoid,['Eggs']);
  const wrong=say(ask(fragment,'age'),'45');
  assert.equal(wrong.state.field,'avoid');
  const recovered=say(ask(fragment,'style'),'Practical');
  assert.deepEqual(recovered.state.needsReview,['avoid']);
  assert.equal(recovered.state.field,'age');
  assert.deepEqual(recovered.state.answers.foodsToAvoid,['Eggs']);
  assert.equal(recovered.state.answers.coachingStyle,'practical');
  assert.ok(step('style','Direct and playful, actually gentle instead.').clarify);
});

test('failed optional weight branches can continue at days without guessing measurements',()=>{
  const q=interviewQuestions;
  for(const field of ['weight','direction']) {
    const a=withWeight();
    const result=verifiedDialogue(startInterview(a,field),received([
      ['bot',q[field]],['user','I am not sure.'],['bot',q[field]],['user','Maybe.'],
      ['bot',q.days],['user','Three days'],['bot',q.meals],['user','Breakfast'],
    ],field));
    assert.equal(result.state.field,'reminder');
    assert.deepEqual(result.state.needsReview,[field]);
    assert.deepEqual(result.state.answers.guided,{...a.guided,days:3,meals:['breakfast']});
    assert.deepEqual(result.state.completed,['days','meals']);
    const silent=beginDialogue(startInterview(a,field),'s');
    assert.equal(say(ask(silent,'days'),'3').state,silent.state);
    const unclear=say(ask(silent),'Maybe');
    assert.equal(say(ask(unclear,'meals'),'Lunch').state,unclear.state);
  }
});

test('only attach an explicit unit to an unambiguous quantity for the same weight question',()=>{
  const seed=beginDialogue(startInterview(base(),'weight'),'s');
  const bare=say(ask(seed),'I weigh one hundred seventy.');
  assert.equal(bare.state.answers.guided?.weightLb,undefined);
  assert.equal(say(bare,'Pounds.').state.answers.guided?.weightLb,170);
  assert.equal(say(ask(bare),'Pounds.').state.field,'direction');
  const kg=say(speak(say(ask(seed),'70'),'assistant','Pounds or kilos?'),'Kilograms.');
  assert.equal(kg.state.answers.guided?.weightLb,154.32);
  assert.equal(kg.state.answers.guided?.units,'metric');
  assert.equal(say(ask(bare),'180 lb').state.answers.guided?.weightLb,180);
  const clarify=speak(bare,'assistant','Was that in pounds or kilograms?');
  assert.equal(say(clarify,'In pounds, please.').state.answers.guided?.weightLb,170);
  assert.equal(say(clarify,'Pounds or kilograms?').state.answers.guided?.weightLb,undefined);
  assert.equal(say(clarify,'In pounds and 5 more.').state.answers.guided?.weightLb,undefined);
  assert.equal(say(speak(bare,'assistant','Do you mean pounds or kilos?'),'Kilos, please.').state.answers.guided?.units,'metric');
  const target=beginDialogue(startInterview(withWeight(),'target'),'s');
  assert.equal(say(say(ask(target),'150'),'lb').state.answers.guided?.targetWeightLb,150);
  assert.equal(say(say(ask(target),'I weigh 150'),'lb').state.answers.guided?.targetWeightLb,undefined);
  for(const invalid of ['70 or 80','maybe 70','166 pounds?','about 70','70, no, 80','my target weight is 155','I want to weigh 150']) {
    assert.equal(say(ask(say(ask(seed),invalid)),'Pounds.').state.answers.guided?.weightLb,undefined,invalid);
  }
  assert.equal(say(ask(bare,'days'),'Pounds').state.answers.guided?.weightLb,undefined);
  assert.equal(say(speak(bare,'assistant','Can I ask something else?'),'Pounds').state.answers.guided?.weightLb,undefined);
  assert.equal(say(bare,'Stop').state.paused,true);
});

test('an adjacent explicit food addition belongs to the same answer only, even in Quick replay',()=>{
  const q=interviewQuestions;
  const entries=[
    ['bot',q.goal],['user','Cook more'],['bot',q.diet],['user','Balanced.'],['user','Also high protein.'],
    ['bot',q.avoid],['user','Sesame.'],['user','And shellfish.','tail'],['user','And shellfish.','tail'],
    ['bot',q.style],['user','Gentle.'],
  ];
  for(const quick of [true,false]) {
    const d=verifiedDialogue(startInterview(base()),received(entries),quick);
    assert.deepEqual(d.state.answers.dietaryPreferences,['Balanced','Higher protein']);
    assert.deepEqual(d.state.answers.foodsToAvoid,['Sesame','Shellfish']);
    assert.equal(d.missed,0);
    assert.equal(d.state.field,quick?'style':'age');
    assert.deepEqual(d.state.completed,interviewFields.slice(0,quick?3:4));
  }
  const seed=beginDialogue(startInterview(base(),'avoid'),'s');
  const answer=say(ask(seed),'Sesame');
  for(const other of ['And stop','And I am 30','And maybe shellfish','And everything else','And not dairy','And my password','Gentle','And skip','And no thanks']) {
    assert.equal(say(answer,other).state,answer.state,other);
  }
  assert.equal(say(speak(answer,'assistant','Okay.'),'And soy').state,answer.state);
  assert.deepEqual(say(say(ask(seed),'None'),'And soy').state.answers.foodsToAvoid,[]);
  assert.equal(say(answer,'Stop').state.paused,true);
});
