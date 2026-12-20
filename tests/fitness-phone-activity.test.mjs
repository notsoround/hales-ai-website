// Exercise Fitness day changes, resume, signed call routing and saved reps.
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-call-entry-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  plugins: [{ name: 'synthetic-call-history', configureServer(s) {
    s.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await (process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium).launch();
  const width = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? 375 : 360;
  const page = await browser.newPage({ viewport: { width, height: 800 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const sourceObjectId = randomUUID();
  const hash = text => createHash('sha256').update(text).digest('hex');
  const key = unit => hash('cupcake-assistant-action:'+JSON.stringify(['phone-activity:v1',sourceObjectId,unit])).slice(0,32);
  const pushupId = 'exe_'+hash('cupcake-exercise-v1:ex_'+key('pushups')).slice(0,24);
  await page.addInitScript(({sourceObjectId,pushupId,stepId}) => {
    sessionStorage.setItem('synthetic-legacy-seeded','1');
    localStorage.setItem('synthetic-account-server','acc_synthetic_a');
    const sourceVersion = 'b'.repeat(64), occurredAt = '2026-03-18T15:51:00Z';
    const call = {id:'doc_'+'c'.repeat(32),sourceVersion,sourceApp:'Cupcake phone transcript',status:'ready',
      title:'Private call',kind:'transcript',createdAt:occurredAt,providerEndedReason:'customer-ended-call',
      provenance:{occurredAt,sourceVersion,sourceObjectId,sourceSystem:'vapi-call-memory',
        channel:'vapi-phone',eventType:'phone.call_memory.finalized.v3',attribution:{participantIdentity:'owner'}}};
    const text = "Synthetic.\n\nOrdered provider speech turns:\n\nMatt (owner):\nI've done 14 more push ups. I've done about 25 more sit ups. And I've walked about 2100 more steps.\n\nCupcake (AI assistant):\nI heard 2100 extra steps, 14 more push ups, and 25 more sit ups. Is that right?\n\nMatt (owner):\nYes. That's correct.\n\nAI/provider summary (interpretation, separate from original):\nSynthetic.";
    const mixed = [
      'Synthetic.\n\nOrdered provider speech turns:',
      'Matt (owner):\nI did 12 push ups and I did 19 sit ups. How many steps? 4500. 450 and',
      'Cupcake (AI assistant):\nLet me check.',
      'Matt (owner):\nsteps. I did 8 jumping jacks.',
      'Cupcake (AI assistant):\nAs of 10:46 AM, I see 323 steps. Should I log 450 extra steps on top of that? Plus 12 push ups, 19 sit ups, and 8 jumping jacks?',
      'Matt (owner):\nYes, please.',
      'AI/provider summary (interpretation, separate from original):\nSynthetic.',
    ].join('\n\n');
    const corrected = [
      'Synthetic.\n\nOrdered provider speech turns:',
      'Cupcake (AI assistant):\nAre you free for a moment?',
      'Matt (owner):\nYeah. I have a minute. What’s up?',
      'Cupcake (AI assistant):\nWhat did you do today?',
      'Matt (owner):\nI did 17 jumping jacks. I did 350 and 25 4 what did I do? Let me think.',
      'Cupcake (AI assistant):\nI heard 100 push ups and 17 jumping jacks. Is that correct?',
      'Matt (owner):\nActually, I took 1875 steps. On push ups, I did 18.',
      'Cupcake (AI assistant):\nI heard 1875 steps, 18 push ups, 0 sit ups and 17 jumping jacks. Right?',
      'Matt (owner):\nI also did 29 setups. The rest is correct, but 29 sit ups as well.',
      'Cupcake (AI assistant):\nI heard 1 87 75 steps. 18 push ups, 29 sit ups and 17 jumping jacks. Correct?',
      'Matt (owner):\nYeah. That’s right.',
      'Cupcake (AI assistant):\nYou can check that in Fitness. What else is on your mind, friend?',
      'AI/provider summary (interpretation, separate from original):\nSynthetic.',
    ].join('\n\n');
    const exchange = (report, question, answer) => [
      'Synthetic.\n\nOrdered provider speech turns:',
      'Matt (owner):\n'+report,
      'Cupcake (AI assistant):\n'+question,
      'Matt (owner):\n'+answer,
      'AI/provider summary (interpretation, separate from original):\n500 extra steps and 5 pull-ups.',
    ].join('\n\n');
    const unclear = exchange('I did 8 jumping jacks and some steps. And I did a pull-up.',
      'Should I log 900 steps and 8 jumping jacks?', 'No, I meant 450 steps. You forgot the pull-ups.');
    const unrelated = exchange('I had some toast.', 'How many steps and pull-ups today?', 'Call later.');
    const many = exchange('I did 450 extra steps, 12 push ups, 19 sit ups, 8 jumping jacks, 1 pull-up, 27 squats, 34 lunges and 1000 burpees.',
      '450 extra steps, 12 push-ups, 19 sit-ups, 8 jumping jacks, 1 pull-up, 27 squats, 34 lunges and 1000 burpees?', 'Yes.');
    window.fixture = 'empty';
    window.writes = [];
    window.syntheticReceiptNavigation = (owner,body) => {
      if (owner !== 'acc_synthetic_a') return;
      const partial = window.fixture === 'partial';
      const conflict = window.fixture === 'conflict';
      const repair = window.fixture === 'corrected';
      const four = window.fixture === 'four' || window.fixture === 'removed';
      const removed = window.fixture === 'removed';
      const flexible = window.fixture === 'flexible';
      const sets = [{activity:'pushups',reps:12},{activity:'situps',reps:19},{activity:'jumping jacks',reps:8}];
      if (flexible) sets.push({activity:'pullups',reps:1},{activity:'squats',reps:27},{activity:'lunges',reps:34},{activity:'burpees',reps:1000});
      const active = removed ? sets.filter(item=>item.activity!=='situps') : sets;
      const phoneActivity = four || flexible
        ? {version:1,status:'saved',handledSteps:true,stepsAdded:450,handledExercise:true,
           exercises:flexible ? [...active].reverse() : active,...(removed ? {exerciseDeleted:true} : {})}
        : {version:1,status:partial || conflict || repair || ['unclear','unrelated','many'].includes(window.fixture)?'review':window.fixture};
      if (body.action==='steps_list') return {entries:[{date:'2026-03-18',count:323,source:'galaxy_a55'}]};
      if (body.action==='exercise_list' && (four || flexible)) return {entries:active.map(item=>({
        id:'exe_'+'abcdef0'[sets.indexOf(item)].repeat(24),performedAt:occurredAt,
        description:'Call workout',items:[item],kcal:0,minutes:0,basis:'quick-log-unestimated',
      }))};
      if (body.action==='exercise_list') return {entries:[{id:'exe_'+'d'.repeat(24),performedAt:'2026-03-18T14:51:00Z',
        description:window.fixture==='empty'?'Workout':'Workout refreshed',items:[{activity:'squats',sets:3,reps:8}],kcal:0,minutes:0,basis:'quick-log-unestimated'},
        ...(partial?[{id:pushupId,description:'17 pushups',performedAt:occurredAt,items:[{activity:'pushups',reps:17}],
          kcal:0,minutes:0,basis:'quick-log-unestimated'}]:[])]};
      if (body.action==='list' && body.sourceFilter==='phone-calls') return {browseTotal:1,
        documents:window.fixture==='failed'?null:window.fixture==='empty'?[]:[{...call,phoneActivity}]};
      if (body.action==='fetch' && body.id===call.id) {
        const transcript = {unclear,unrelated,many,flexible:many,corrected,conflict:mixed,four:mixed,removed:mixed}[window.fixture] ?? text;
        return {document:{...call,phoneActivity,text:transcript,isCurrentSourceVersion:true,sourceState:'current'}};
      }
      if (body.action==='clock_steps_get') return partial
        ? {day:body.day,steps:2423,deviceSteps:323,revision:1,requestId:stepId,source:'owner-reported'} : {day:body.day,steps:323,deviceSteps:323,revision:0,requestId:null,source:'device'};
      if (/^(?:exercise_log|clock_steps_add|clock_steps_save|quick_chat_begin|voice_session_start)$/.test(body.action)) window.writes.push(body);
    };
  },{sourceObjectId,pushupId,stepId:'voice_steps_'+key('steps')});
  await page.clock.setFixedTime(new Date('2026-03-18T16:00:00Z'));
  await page.goto(base+'/cupcake/account?tab=fitness');
  const panel = page.getByRole('region',{name:'Workouts and phone activity'});
  await panel.getByText('Squats 3×8').waitFor();
  const refresh = panel.getByRole('button',{name:'Refresh workouts and phone activity'});
  const set = state => page.evaluate(state=>{window.fixture=state;},state);
  await set('checking');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await panel.getByText('Checking phone activity').waitFor();
  await page.locator('#cc-exercise-log .cc-exercise-list').getByText('Workout refreshed',{exact:true}).waitFor();
  assert.doesNotMatch(await panel.innerText(),/2,100|push-ups/);
  await set('failed'); await refresh.click();
  await panel.getByRole('alert').waitFor();
  await set('review'); await panel.getByText('Retry').click();
  const review = panel.getByRole('button',{name:/Review before saving/});
  await review.waitFor();
  assert.match(await review.innerText(),/2,100 steps · 14 push-ups · 25 sit-ups/);
  assert.ok(await panel.evaluate(e=>e.clientWidth+1>=e.scrollWidth && e.getBoundingClientRect().bottom<innerHeight));
  const steps = page.getByRole('article',{name:'Steps',exact:true});
  await steps.getByRole('button',{name:/Tue, Mar 17/}).click();
  await panel.getByText('No workouts saved for this day.').waitFor();
  assert.equal(await review.count(),0);
  await steps.getByRole('button',{name:/Today,/}).click();
  await review.waitFor();
  await set('partial'); await refresh.click();
  await panel.getByText('Push-ups ×17').waitFor();
  await review.getByText('25 sit-ups',{exact:true}).waitFor();
  assert.doesNotMatch(await review.innerText(),/2,100|14 push-ups/);
  await set('review'); await refresh.click();
  await review.getByText(/2,100 steps/).waitFor();
  await review.click();
  const recap=page.getByRole('region',{name:'From this call',exact:true});
  await recap.getByRole('button',{name:'Save 25 situps'}).waitFor();
  assert.deepEqual(await recap.locator('input').evaluateAll(inputs=>inputs.map(i=>i.value)),['2100','14','25']);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  await page.goBack();
  await review.waitFor();
  await set('conflict'); await refresh.click();
  await review.getByText(/Check step count · 12 push-ups · 19 sit-ups · 8 jumping jacks/).waitFor();
  assert.doesNotMatch(await review.innerText(),/450|4,500|323/);
  await review.click();
  await recap.getByRole('button',{name:'Save 8 jumping jacks'}).waitFor();
  assert.deepEqual(await recap.locator('input').evaluateAll(inputs=>inputs.map(i=>i.value)),['','12','19','8']);
  const extra = recap.getByRole('button',{name:/Add extra steps/});
  const replace = recap.getByRole('button',{name:/Set daily total/});
  await extra.waitFor();
  assert.ok(await extra.isDisabled() && await replace.isDisabled());
  assert.ok(await recap.evaluate(e=>e.clientWidth+1>=e.scrollWidth));
  await recap.getByRole('textbox',{name:'Steps',exact:true}).fill('451');
  assert.ok(await extra.isEnabled() && await replace.isEnabled());
  assert.match(await extra.innerText(),/New total 774/);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  await page.goBack();
  await review.waitFor();
  await set('corrected'); await refresh.click();
  await review.getByText(/Check step count · 18 push-ups · 29 sit-ups · 17 jumping jacks/).waitFor();
  assert.doesNotMatch(await review.innerText(),/1,875|100 push/);
  await review.click();
  await recap.getByRole('button',{name:'Save 17 jumping jacks'}).waitFor();
  assert.deepEqual(await recap.locator('input').evaluateAll(inputs=>inputs.map(i=>i.value)),['','18','29','17']);
  await extra.waitFor();
  assert.ok(await extra.isDisabled() && await replace.isDisabled());
  await recap.getByRole('textbox',{name:'Check the reps for situps'}).fill('30');
  await recap.getByRole('button',{name:'Save 30 situps'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  await page.goBack();
  await review.waitFor();
  await set('unclear'); await refresh.click();
  const unresolved = panel.getByRole('button',{name:/Review workout call/});
  await unresolved.waitFor();
  assert.doesNotMatch(await unresolved.innerText(),/900|450|pull-up|jumping jack|saved/i);
  await unresolved.click();
  await recap.getByText(/Workout counts are unverified/).waitFor();
  assert.equal(await recap.locator('input').count(),0);
  assert.equal(await recap.getByText('Saved in Fitness').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  await page.goBack();
  await unresolved.waitFor();
  await set('unrelated'); await refresh.click();
  await unresolved.waitFor({state:'detached'});
  assert.equal(await panel.locator('.nx-workout-call').count(),0);
  assert.equal(await panel.getByRole('alert').count(),0);
  // A verified bundle replaces the pending prompt even if the transcript
  // would have produced drafts. Reopening after deletion stays read-only.
  for (const state of ['four','removed']) {
    await set(state); await refresh.click();
    const link = panel.getByRole('button',{name:/Phone recap/});
    await link.getByText('+450 steps recorded',{exact:true}).waitFor();
    assert.equal(await review.count(),0);
    const lines = panel.locator('.nx-workout-line');
    await lines.filter({hasText:'Jumping jacks ×8'}).waitFor();
    await lines.filter({hasText:'Sit-ups ×19'}).waitFor({state:state==='four'?'visible':'detached'});
    const expected = state === 'four' ? ['Push-ups ×12','Sit-ups ×19','Jumping jacks ×8']
                                     : ['Push-ups ×12','Jumping jacks ×8'];
    assert.deepEqual(await lines.locator('strong').allTextContents(),expected);
    await link.click();
    await recap.getByText('Saved in Fitness',{exact:true}).waitFor();
    const status = await recap.getByRole('status').filter({hasText:'Saved in Fitness'}).innerText();
    assert.ok(status.endsWith(state==='four'
      ? '+450 steps · 12 push-ups · 19 sit-ups · 8 jumping jacks'
      : '+450 steps · 12 push-ups · 8 jumping jacks'));
    if (state==='removed') await recap.getByText('A removed workout stays removed.').waitFor();
    assert.equal(await recap.locator('input').count(),0);
    assert.equal(await recap.getByRole('button',{name:/^(Add extra steps|Set daily total|Save )/}).count(),0);
    assert.ok(await recap.evaluate(e=>e.clientWidth+1>=e.scrollWidth));
    assert.deepEqual(await page.evaluate(()=>window.writes),[]);
    await page.goBack();
    await link.waitFor();
  }
  await set('many'); await refresh.click();
  await review.getByText(/1 pull-up · 27 squats · 34 lunges · 1,000 burpees/).waitFor();
  assert.ok(await panel.evaluate(e=>e.clientWidth+1>=e.scrollWidth));
  await review.click();
  await recap.getByRole('button',{name:'Save 1 pullup'}).waitFor();
  assert.deepEqual(await recap.locator('input').evaluateAll(inputs=>inputs.map(i=>i.value)),['450','12','19','8','1','27','34','1000']);
  assert.ok(await recap.evaluate(e=>e.clientWidth+1>=e.scrollWidth));
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  await page.goBack();
  await review.waitFor();
  await set('flexible'); await refresh.click();
  await panel.getByText('Show 4 more').click();
  await panel.getByText('Pull-ups ×1').waitFor();
  await panel.getByText('Burpees ×1000').waitFor();
  await panel.getByRole('button',{name:/Phone recap/}).click();
  const receipt = recap.getByRole('status').filter({hasText:'Saved in Fitness'});
  await receipt.waitFor();
  await recap.getByText('Handled separately here · Rep counts · Steps').waitFor();
  await recap.getByRole('button',{name:'Review with AI'}).waitFor();
  assert.ok((await receipt.innerText()).endsWith('+450 steps · 12 push-ups · 19 sit-ups · 8 jumping jacks · 1 pull-up · 27 squats · 34 lunges · 1,000 burpees'));
  assert.equal(await recap.locator('input').count(),0);
  assert.equal(await recap.getByRole('button',{name:/^(Add extra steps|Set daily total|Save )/}).count(),0);
  assert.ok(await recap.evaluate(e=>e.clientWidth+1>=e.scrollWidth));
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  await page.goBack();
  await panel.getByText('Show 4 more').waitFor();
  await page.evaluate(()=>{
    window.accountFixture.serverOwner('acc_synthetic_b');
    void window.accountFixture.request({action:'projects'}).catch(()=>{});
  });
  await page.getByRole('heading',{name:'Sign in to Cupcake'}).waitFor();
  assert.equal(await panel.count(),0);
  assert.deepEqual(errors,[]);
  console.log(`Passed Fitness flexible receipts, deletions, private review, unresolved calls, failure recovery, resume and day changes at ${width}px.`);
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
