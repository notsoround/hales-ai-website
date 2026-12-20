// Exercise missed-call and saved-phone-result entry points with a local, synthetic account.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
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
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.addInitScript(() => {
    sessionStorage.setItem('synthetic-legacy-seeded','1');
    localStorage.setItem('synthetic-account-server','acc_synthetic_a');
    window.fixtureCallReads = [];
    window.syntheticReceiptNavigation = (_owner, body) => {
      window.fixtureCallReads.push([body.action, body.sourceFilter]);
      if (body.action === 'notifications_summary') return {
        missedCalls7d:9, unreadCount:9,
        ...(localStorage.getItem('fixture-cleared') ? {unreviewedMissedCalls7d:0} : {}),
        items:[{id:'old-missed',kind:'missed_calls',title:'Missed 9 calls',detail:'Catch up by voice',targetTab:'talk',count:9}],
      };
      if (body.action === 'list' && body.sourceFilter?.endsWith('phone-calls')) return {
        documents:[], browseTotal:0, nextCursor:null,
      };
    };
  });
  await page.goto(base + '/cupcake/account?tab=feed');
  const entry = page.getByRole('link',{ name:'Missed calls · Read or listen →' });
  const verifyArchive = async () => {
    await page.getByRole('tab',{name:'Phone calls',exact:true}).waitFor();
    await page.getByRole('button',{name:'Missed calls', pressed:true, exact:true}).waitFor();
    await page.getByText('No confirmed missed calls have a saved recap or transcript here.').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'),'calls');
    assert.equal(new URL(page.url()).searchParams.get('callFilter'),'missed');
  };
  await entry.click();
  await verifyArchive();
  await page.getByRole('button',{name:'All calls',exact:true}).click();
  await page.getByText('No saved phone calls in your account.').waitFor();
  await page.goBack(); await verifyArchive();
  await page.goBack(); await entry.waitFor();
  await page.locator('.nx-notif-btn').click();
  await page.getByRole('button',{name:/Missed call recaps/}).click();
  await verifyArchive();
  const reads = await page.evaluate(()=>window.fixtureCallReads);
  assert.ok(reads.some(([a, f])=>a==='list' && f==='missed-phone-calls'));
  assert.ok(reads.every(([a])=>!['voice_start','voice_session_start','voice_extract_updates','ask','outcome_record'].includes(a)));
  // A result for an answered call should leave the missed filter, expand only
  // the matching recap, and never invoke voice, extraction or a save on open.
  const documentId = 'doc_' + 'ab'.repeat(16);
  const sourceObjectId = randomUUID();
  const occurredAt = new Date(Date.now() - 6*60*1000).toISOString();
  await page.evaluate(({id,sourceObjectId,occurredAt}) => {
    window.fixtureCallReads = [];
    const result = {id:'phone-' + id, kind:'phone_result', targetTab:'calls', action:'open_phone_result',
      title:'PRIVATE TRANSCRIPT',detail:'PRIVATE MEASUREMENT'};
    const sourceVersion = 'a'.repeat(64);
    const text = 'Provider-verified call transcript. Synthetic.\n\nOriginal provider transcript (exact text):\n'
      + 'User: I did 999 steps.\n\nOrdered provider speech turns:\n\n'
      + ["I did I've done", "thousand 400 steps, and I've done", '26 push ups.', 'And I did 41 sit ups.']
        .map(line=>'Matt (owner):\n'+line).join('\n\n')
      + '\n\nCupcake (AI assistant):\nI heard 1400 extra steps and 26 push ups, that right?'
      + '\n\nMatt (owner):\nYes. And I did I did 41 sit ups too.'
      + '\n\nAI/provider summary (interpretation, separate from original):\nUser: I did 9 burpees.';
    const call = {id, title:'Requested call', kind:'transcript', status:'ready', sourceVersion, text,
      sourceState:'current', isCurrentSourceVersion:true, sourceApp:'Cupcake phone transcript',
      providerEndedReason:'customer-ended-call', durationSeconds:74, createdAt:occurredAt,
      provenance:{sourceObjectId,sessionId:sourceObjectId,sourceSystem:'vapi-call-memory',channel:'vapi-phone',
        sourceVersion,occurredAt,eventType:'phone.call_memory.finalized.v3',attribution:{participantIdentity:'owner'}},
      summary:'Synthetic selected recap'};
    const other = {id:'doc_'+'cd'.repeat(16), title:'Other call', kind:'transcript',status:'ready',
      sourceApp:'Cupcake phone transcript',providerEndedReason:'customer-ended-call',createdAt:occurredAt,summary:'Other recap'};
    let reading = {steps:307,deviceSteps:307,source:'device',requestId:null,revision:0};
    const entries = [];
    window.phoneWrites = [];
    window.phoneState = 'review';
    window.syntheticReceiptNavigation = async (owner, body) => {
      window.fixtureCallReads.push([body.action, body.id, owner]);
      if (owner !== 'acc_synthetic_a') {
        if (body.action === 'notifications_summary') return {unreadCount:0,items:[]};
        if (body.action === 'list' && body.sourceFilter === 'phone-calls') return {documents:[],browseTotal:0};
        return;
      }
      if (body.action === 'notifications_summary') return {
        unreadCount:1,items:[result, result, {...result,id:'phone-' + other.id, kind:'general'},
          {...result,id:'phone-' + other.id, action:'voice_start'},
          {...result,id:'phone-' + other.id,targetTab:'talk'}, {...result,id:'phone-' + id + '?tab=talk'}],
      };
      if (body.action === 'list' && body.sourceFilter === 'phone-calls') return {documents:[other],browseTotal:2,nextCursor:'older'};
      if (body.action === 'fetch' && body.id === id) {
        const credit = {version:1,status:'saved',handledSteps:true,stepsAdded:1400,handledExercise:true};
        const exercises = [{activity:'pushups',reps:26},{activity:'situps',reps:41}];
        const phoneActivity = {
          saved: {...credit,exercise:exercises[0]},
          pair: {...credit,exercises},
          removed: {...credit,exerciseDeleted:true,exercises:exercises.slice(1)},
          partial: credit,
        }[window.phoneState] || {version:1,status:'review'};
        return {document:{...call,phoneActivity,sourceVersion:window.phoneState==='changed'?'b'.repeat(64):sourceVersion}};
      }
      if (body.action === 'clock_steps_get') return {day:body.day,...reading};
      if (body.action === 'exercise_list') return {entries};
      if (!['exercise_log','clock_steps_add','clock_steps_save'].includes(body.action)) return;
      window.phoneWrites.push(body);
      if (body.action === 'clock_steps_add') {
        if (reading.revision !== body.expectedRevision || reading.steps !== body.expectedSteps) throw Error('Stale steps');
        reading = {...reading, source:'owner-reported',steps:reading.steps+body.delta,requestId:body.requestId,revision:1};
        return {...reading,day:body.day,duplicate:false,recordedTotal:reading.steps,added:body.delta};
      }
      if (body.action === 'exercise_log') {
        const bytes = new TextEncoder().encode('cupcake-exercise-v1:' + body.requestId);
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const id = 'exe_' + [...digest.slice(0,12)].map(n=>n.toString(16).padStart(2,'0')).join('');
        const prior = entries.find(entry=>entry.id===id);
        if (prior) return {created:false,entry:prior};
        const entry = {id,...body};
        entries.push(entry);
        return {created:true,entry};
      }
      throw Error('Unexpected daily total replacement');
    };
  }, {id:documentId,sourceObjectId,occurredAt});
  // A normal phone call is shorter than the general ten-minute reconnect threshold.
  await page.evaluate(() => {
    const now = Date.now;
    try {
      Date.now = () => now() - 45_000;
      Object.defineProperty(document,'visibilityState',{value:'hidden', configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      Date.now = now;
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  await page.locator('.nx-notif-badge').filter({hasText:/^1$/}).waitFor();
  await page.locator('.nx-notif-btn').click();
  const resultButton = page.getByRole('button',{name:/Your phone recap is ready/});
  await resultButton.waitFor();
  assert.equal(await page.locator('.nx-notif-list button').count(),1);
  assert.doesNotMatch(await page.locator('.nx-notif-list').innerText(), /PRIVATE/);
  assert.doesNotMatch(await page.evaluate(()=>localStorage.getItem('cupcake-account-v1:acc_synthetic_a:cc-notif-seen-v1')), /PRIVATE/);
  await resultButton.click();
  await page.getByRole('button',{name:'All calls', pressed:true, exact:true}).waitFor();
  assert.equal(new URL(page.url()).search, '?tab=library&view=calls');
  assert.ok(!JSON.stringify(await page.evaluate(()=>history.state)).includes(documentId), 'No document ID in browser history');
  await page.getByRole('region',{name:'Call recap'}).getByText('Synthetic selected recap').waitFor();
  const rows = page.locator('.cc-call-row');
  await page.getByRole('button',{name:/Other call/}).waitFor();
  assert.match(await rows.first().innerText(),/Requested call/);
  assert.equal(await rows.count(), 2, 'Pinned call appears once even if absent from the first page');
  assert.equal(await page.getByText(/Original provider transcript/).count(),0);
  const recap = page.getByRole('region',{name:'From this call',exact:true});
  const add = recap.getByRole('button',{name:/Add extra steps/});
  const pushups = recap.getByRole('button',{name:'Save 26 pushups'});
  const situps = recap.getByRole('button',{name:'Save 41 situps'});
  await add.waitFor(); await pushups.waitFor(); await situps.waitFor();
  assert.deepEqual(await recap.locator('input').evaluateAll(inputs=>inputs.map(s=>s.value)), ['1400','26','41']);
  assert.match(await add.innerText(), /1,707/);
  assert.ok(await recap.evaluate(el=>el.scrollWidth<=el.clientWidth+1), 'Review fits the mobile width');
  const calls = await page.evaluate(()=>window.fixtureCallReads);
  assert.deepEqual(calls.filter(([a])=>a==='fetch'), [['fetch',documentId,'acc_synthetic_a']]);
  assert.ok(!calls.some(([a])=> /^(voice_|phone_call_|missed_call_review_|ask|outcome_record|exercise_log|health_intake|food_log)/.test(a)));
  assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),0);
  const writes = () => page.evaluate(()=>window.phoneWrites);
  const doubleTap = button => button.evaluate(el=>{el.click();el.click();});
  assert.deepEqual(await writes(),[]);
  // A newer document seen at confirmation must prevent even a valid suggestion from saving.
  await page.evaluate(()=>{window.phoneState='changed';});
  await doubleTap(pushups);
  await recap.getByText(/Workout unconfirmed/).waitFor();
  assert.deepEqual(await writes(),[]);
  await page.evaluate(()=>{window.phoneState='review';});
  await doubleTap(add);
  await recap.getByText(/Steps added.*1,400 steps.*1,707/).waitFor();
  await doubleTap(pushups);
  await recap.getByText('Saved 26 pushups in Fitness.').waitFor();
  assert.equal((await writes()).length,2);
  // When the post-call writer has two receipts, the third movement is still reviewable.
  const reopen = async () => {
    await rows.first().click();
    await recap.waitFor({state:'hidden'});
    await page.locator('.nx-notif-btn').click();
    await resultButton.click();
    await recap.getByText('Saved in Fitness').waitFor();
  };
  await page.evaluate(()=>{window.phoneState='saved';});
  await reopen();
  await situps.waitFor();
  assert.match(await recap.innerText(),/1,400 steps.*26 push-ups/);
  assert.equal(await recap.locator('input').count(),1);
  assert.equal((await writes()).length,2);
  await doubleTap(situps);
  await recap.getByText('Saved 41 situps in Fitness.').waitFor();
  await reopen();
  await recap.getByText(/41 sit-ups/).waitFor();
  assert.equal(await recap.locator('input').count(),0);
  const saved = await writes();
  assert.deepEqual(saved.map(w=>w.action),['clock_steps_add','exercise_log','exercise_log']);
  assert.deepEqual([saved[0].expectedRevision,saved[0].expectedSteps,saved[0].delta],[0,307,1400]);
  assert.deepEqual(saved.slice(1).map(w=>w.items),[[{activity:'pushups',reps:26}],[{activity:'situps',reps:41}]]);
  const expectedId = kind => (kind==='steps' ? 'voice_steps_' : 'ex_') + createHash('sha256')
    .update('cupcake-assistant-action:' + JSON.stringify(['phone-activity:v1', sourceObjectId, kind])).digest('hex').slice(0,32);
  assert.deepEqual(saved.map(w=>w.requestId), ['steps','pushups','situps'].map(expectedId));
  assert.ok(saved.slice(1).every(w=>w.performedAt===occurredAt && w.minutes===0 && w.kcal===0));
  // The automatic pair must stand on its own, without lookup of manually saved
  // entries. A removal or incomplete pair must not reopen a proposal.
  const manualChecks = () => page.evaluate(()=>window.fixtureCallReads.filter(([a])=>a==='exercise_list').length);
  const checks = await manualChecks();
  for (const state of ['pair','removed','partial']) {
    await page.evaluate(value=>{window.phoneState=value;},state);
    await reopen();
    await recap.getByText(/Handled separately here · Rep counts · Steps/).waitFor();
    const text = await recap.innerText();
    const expected = ['+1,400 steps',state === 'pair' && '26 push-ups',state !== 'partial' && '41 sit-ups'].filter(Boolean);
    assert.deepEqual(text.match(/\+1,400 steps|26 push-ups|41 sit-ups/g),expected);
    assert.equal(text.includes('A removed workout stays removed.'),state === 'removed');
    assert.equal(await recap.locator('input').count(),0);
    assert.equal(await manualChecks(),checks);
    assert.deepEqual(await writes(),saved);
    assert.ok(await recap.evaluate(el=>el.scrollWidth<=el.clientWidth+1), 'Saved recap fits the mobile width');
  }
  // The same tab and history entry must lose the selected document on account switch.
  await page.evaluate(() => {
    window.accountFixture.serverOwner('acc_synthetic_b');
    void window.accountFixture.request({action:'projects'}).catch(()=>{});
  });
  await page.getByRole('heading',{name:'Sign in to Cupcake'}).waitFor();
  await page.getByLabel('Email',{exact:true}).fill('b@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('Synthetic password 123!');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByText('No saved phone calls in your account.').waitFor();
  assert.equal(await page.getByText('Synthetic selected recap').count(),0);
  assert.ok(!(await page.evaluate(()=>window.fixtureCallReads)).some(([a,,owner])=>owner==='acc_synthetic_b' && a==='fetch'));
  await page.reload();
  await page.getByText('No saved phone calls in your account.').waitFor();
  assert.ok(!(await page.evaluate(()=>window.fixtureCallReads)).some(([a])=>a==='fetch'), 'Reload cannot replay the selection');
  // A confirmed Talk batch is authoritative even with the optional review UI off.
  await page.evaluate(() => localStorage.setItem('fixture-cleared', '1'));
  await page.goto(base+'/cupcake/account?tab=feed');
  await page.locator('.nx-notif-btn').click();
  await page.getByText(/You’re all caught up/).waitFor();
  assert.equal(await page.getByRole('button', {name:/Missed call recaps/}).count(),0);
  await page.getByRole('button',{name:'Close notifications'}).click();
  assert.equal(await entry.count(),0);
  assert.ok((await page.evaluate(()=>window.fixtureCallReads)).every(([a])=>!a.startsWith('missed_call_review_')));
  // Same Today route with review enabled. The fallback record has no transcript.
  await page.addInitScript(()=>{
    const ns = 'cupcake-account-v1:acc_synthetic_a:';
    localStorage.setItem(ns+'cupcake-labs-missed-call-review','1');
    window.fixtureCallReads=[];
    window.syntheticReceiptNavigation=(_owner, body)=>{
      window.fixtureCallReads.push([body.action]);
      const reviewed=localStorage.getItem('synthetic-due')==='1';
      const older=localStorage.getItem('synthetic-older')==='1';
      if(body.action==='notifications_summary')return {missedCalls7d:2,unreviewedMissedCalls7d:Number(!reviewed)+Number(!older), unreadCount:2,items:[{kind:'missed_calls',count:1,title:'Missed call',targetTab:'talk'}]};
      if(body.action==='missed_call_review_list')return {canReview:true,calls:[{id:'synthetic-due',reviewed,reason:'Bank purchase review',documentId:null,disposition:'customer-did-not-answer',occurredAt:'2026-11-28T16:00:00Z'},
        {id:'synthetic-older',reviewed:older,reason:null,documentId:null,disposition:'customer-busy',occurredAt:'2026-11-28T12:00:00Z'}]};
      if(body.action==='missed_call_review_set'){
        assertFixture(['synthetic-due','synthetic-older'].includes(body.id)&&typeof body.reviewed==='boolean');
        localStorage.setItem(body.id,body.reviewed?'1':'0'); return {id:body.id,reviewed:body.reviewed};
      }
      if(body.action==='list'&&body.sourceFilter?.endsWith('phone-calls'))return {documents:[],browseTotal:0};
    };
    function assertFixture(ok){if(!ok)throw Error('Unexpected synthetic review');}
  });
  await page.goto(base+'/cupcake/account?tab=feed');
  const missed = page.getByRole('link',{name:'Review 2 missed calls →'});
  await missed.waitFor();
  assert.ok(await missed.evaluate(link => {
    const steps = document.querySelector('button.nx-steps-mini');
    return steps && steps.getBoundingClientRect().bottom <= link.getBoundingClientRect().top;
  }), 'Steps stays above the missed-call link on mobile');
  await missed.click();
  const review=page.getByRole('region',{name:'Missed call review'});
  await review.getByText('Bank purchase review').waitFor();
  const olderReason=review.getByText('Reason wasn’t saved');
  assert.equal(await olderReason.isVisible(), false);
  await review.getByText('1 more to review').click();
  await olderReason.waitFor();
  await olderReason.locator('..').getByRole('button',{name:'Mark reviewed'}).click();
  await review.getByText('Reviewed (1)').waitFor();
  const newest=review.getByRole('article').filter({hasText:'Bank purchase review'});
  await newest.getByText('No saved transcript.').waitFor();
  await review.getByRole('button',{name:'Discuss in chat'}).click();
  const draft=page.getByRole('textbox',{name:/Message /});
  await draft.waitFor();
  await page.waitForFunction(()=>document.querySelector('textarea[aria-label^="Message "]')?.value.includes('Bank purchase review'));
  for (const label of ['Dictate', 'Live voice']) {
    const control = page.locator('.cc-chat-pill').getByRole('button', { name: label, exact: true });
    assert.equal(await control.innerText(), label);
    const rect = await control.boundingBox();
    assert.ok(rect && rect.width >= 44 && rect.height >= 44, label + ' has a visible label and tap area');
  }
  assert.ok(!(await page.evaluate(()=>window.fixtureCallReads)).some(([a])=>['quick_chat_begin','voice_session_start'].includes(a)));
  await page.goBack();
  await review.getByRole('button',{name:'Mark reviewed'}).click();
  await review.getByText('You’re caught up.').waitFor();
  await page.goto(base+'/cupcake/account?tab=feed');
  await page.waitForFunction(()=>window.fixtureCallReads.some(([a])=>a==='notifications_summary'));
  assert.equal(await page.getByRole('link',{name:/Review .*missed call/}).count(),0);
  await page.goBack();
  // Let WebKit finish importing the account page before testing a full reload.
  await review.getByText('You’re caught up.').waitFor();
  await page.reload();
  await review.getByText('You’re caught up.').waitFor();
  await review.getByText('Reviewed (2)').click();
  await newest.getByRole('button',{name:'Reopen',exact:true}).click();
  await review.getByRole('button',{name:'Mark reviewed'}).waitFor();
  assert.deepEqual(errors, []);
  console.log('Passed synthetic phone recap selection, three activity receipts, stale document, duplicate tap and account isolation.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive:true, force:true });
}
