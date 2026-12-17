// Synthetic signed-in writes only. No mic, account traffic, camera, live call, or inference.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const engine = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))[process.env.PLAYWRIGHT_BROWSER || 'chromium'];
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-quick-actions-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  resolve: { alias: { '@daily-co/daily-js': resolve('tests/account-voice-daily.ts') } },
  optimizeDeps: { entries: ['tests/account-browser-preview.html'] },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  plugins: [{ name: 'quick-actions-fixture', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  }}],
});
let browser;
try {
  const { quickLogKind, quickLogWhen, quickLogRequest, saveQuickLog, pastMealTime, stepTotal, stepIncrement } =
    await server.ssrLoadModule('/src/components/cupcake/quickLogActions.ts');
  const now = Date.parse('2026-12-15T17:44:31Z');
  const id = '6e778497-693e-4459-a91f-e3088ca673a7';
  const prepare = (text, overrides = {}) => quickLogRequest({ text, requestId: id, kind: quickLogKind(text),
    ...quickLogWhen(text, {}, now), ...overrides }, now);
  const past = { start: '2026-12-13', end: '2026-12-13' };
  const weekly = { start: '2026-12-07', end: '2026-12-13' };
  const spoken = 'Okay on December 13th I actually walked 6,300 steps so please update that for December 13th';
  const steps = prepare(spoken, {expectedRevision:0});
  assert.deepEqual(steps,{action:'clock_steps_save',requestId:id,day:past.start,steps:6300,expectedRevision:0,reason:spoken});
  assert.equal(quickLogWhen('I just walked 6320 steps',past,now).day, past.start);
  assert.equal(quickLogWhen('I just walked 6320 steps',weekly,now).day, '');
  assert.equal(quickLogWhen('On Sunday I walked 6320 steps',weekly,now).day, past.start);
  assert.equal(quickLogWhen('12/13/26 I walked 6320 steps',{},now).day, past.start);
  assert.equal(quickLogWhen('December 13 6300 steps',weekly,now).day, past.start);
  assert.equal(quickLogWhen('I walked 6320 steps on February 30th',past,now).day, '');
  for (const [text,total] of [['I walked 6000 steps',6000],['I got six thousand steps today',6000],
    ['December 13 6,300 steps',6300],['My step count was six thousand',6000],['6.3k steps',6300],['My step total was 6,732',6732],['zero steps',0],['I had six thousand three hundred and twenty-eight steps',6328]]) {
    assert.equal(quickLogKind(text),'steps');
    assert.equal(prepare(text,{expectedRevision:3}).steps,total,text);
  }
  for (const phrase of ['6000 something steps','6,000 to 7,000 steps','I got 10 steps and 20 steps',
    'six thousand or seven thousand steps','about six thousand steps','6.1 steps','1,5 steps','6 000 steps','December 13 steps','200 extra steps']) {
    assert.equal(stepTotal(phrase),'',phrase);
  }
  for (const phrase of ['I might walk 6,000 steps','I have 200 steps left','I didn’t walk 2,000 steps',
    'I walked 200 steps and ate a pizza','My goal is 8,000 steps']) assert.equal(quickLogKind(phrase),'note');
  assert.throws(()=>prepare('100001 steps',{expectedRevision:0}), /total/);
  assert.throws(()=>prepare('I walked 6000 steps'), /Checking/);
  const readback = { day:past.start, steps:6300, deviceSteps:1250, source:'owner-reported', revision:1, requestId:id };
  assert.equal((await saveQuickLog(steps, async()=>readback)).title,'Steps saved');
  const dropped = [];
  await saveQuickLog(steps, async body => {
    dropped.push(body.action);
    if (body.action === 'clock_steps_save') throw Error('Simulated response loss');
    return readback;
  });
  assert.deepEqual(dropped, ['clock_steps_save','clock_steps_get']);
  for (const bad of [{day:'2026-12-12'},{requestId:'someone-else'},{steps:1000},{revision:0},{source:'device'}]) {
    await assert.rejects(saveQuickLog(steps, async()=>({...readback,...bad})));
  }
  // Review an increment against the exact displayed daily reading. It must
  // never prefill a daily replacement or create a second workout entry.
  const baseReading={day:past.start,expectedRevision:3,expectedSteps:1250};
  for (const phrase of ['I did 150 more steps.', 'Add 150 steps', 'I took another 150 steps',
    'I walked one hundred and fifty extra steps','Plus 150 steps','I added 150 steps']) {
    assert.equal(quickLogKind(phrase),'steps',phrase);
    assert.equal(stepIncrement(phrase),'150',phrase);
    assert.equal(stepTotal(phrase),'',phrase);
    assert.deepEqual(prepare(phrase,baseReading),{action:'clock_steps_add',requestId:id,
      ...baseReading,delta:150,reason:phrase});
  }
  for (const phrase of ['I did 150 steps','I will do 150 more steps','My goal is 150 extra steps',
    'I did 150 more steps and 80 steps','Log 3000 steps as exercise','I have 150 steps left']) {
    assert.equal(stepIncrement(phrase),'',phrase);
  }
  assert.equal(quickLogKind('Log 3000 steps as exercise'),'exercise');
  assert.equal(stepTotal('Log 3000 steps as exercise'),'');
  assert.equal(prepare('Log 3000 steps as exercise').action,'exercise_log');
  const extra='I did 150 more steps.';
  assert.throws(()=>prepare(extra,{expectedRevision:0}), /Checking/);
  assert.throws(()=>prepare(extra,{...baseReading,expectedSteps:99900}), /100,000/);
  assert.throws(()=>prepare(extra,{...baseReading,stepCount:'0'}));
  assert.equal(prepare(extra,{...baseReading,expectedSteps:null}).delta,150);
  assert.equal(prepare(extra,{...baseReading,stepCount:'160'}).delta,160);
  const add=prepare(extra,baseReading);
  const added={...readback,steps:1400,revision:4,added:150,duplicate:false,recordedTotal:1400};
  assert.equal((await saveQuickLog(add,async()=>added)).title,'Steps added');
  const duplicate={...added,steps:1450,revision:5,added:0,duplicate:true,requestId:'prior-call'};
  assert.equal((await saveQuickLog(add,async()=>duplicate)).title,'Already counted');
  for (const bad of [{day:'2026-12-12'},{requestId:'unrelated'},{steps:1499},{revision:3},
    {added:151},{duplicate:true},{recordedTotal:150},{recordedTotal:null}]) {
    await assert.rejects(saveQuickLog(add,async()=>({...added,...bad})));
  }
  assert.equal(pastMealTime('Dinner was soup',past.start,now),'18:00');
  assert.equal(pastMealTime('I ate breakfast',past.start,now),'08:00');
  assert.equal(pastMealTime('I walked after lunch',past.start,now),'');
  assert.equal(pastMealTime('I ate a snack',past.start,now),'');
  assert.equal(pastMealTime('Lunch and dinner',past.start,now),'');
  assert.equal(pastMealTime('Dinner was soup','2026-12-15',now),'');
  const workoutRequest = 'I just did 10 push ups. Can you log it under exercise?';
  const foodRequest = 'I just ate one scoop of whey, can you log that?';
  assert.equal(prepare(workoutRequest).items[0].reps, 10);
  assert.equal(prepare(workoutRequest).description, workoutRequest);
  assert.equal(prepare(foodRequest).action, 'food_manual_log');
  assert.equal(prepare(foodRequest).description, foodRequest);
  assert.equal(quickLogKind('I had a banana'), 'meal');
  assert.equal(quickLogKind('Did ten push ups after lunch'), 'exercise');
  const { exerciseTimelineItems, exerciseRowParts } = await server.ssrLoadModule('/src/components/cupcake/exerciseTimeline.ts');
  const [timeline] = exerciseTimelineItems([{...prepare(workoutRequest),id:'synthetic',at:now}]);
  assert.equal(timeline.details.kcal, null);
  assert.equal(exerciseRowParts(timeline).value, '');
  assert.doesNotMatch(timeline.body,/burned/i);
  for (const value of ['If I did 10 push ups, could you log it under exercise?', 'Will you log a nap if I take one?',
    'I might eat whey, can you log that?', 'I took a nap, can you log it under exercise?',
    'Did I eat lunch', 'I skipped my snack', 'Should I eat a snack, can you log that?', 'I didn’t eat that dinner', 'I ate whey and did a workout', 'Should I take a nap?', 'I bought lunch',
    'I want to do pushups', 'Remember the umbrella', 'I paid for lunch', 'Tomorrow I’ll take a nap', 'Edit my last snack']) {
    assert.equal(quickLogKind(value), 'note', value);
  }
  const food = prepare('I just ate one scoop of whey');
  assert.equal(food.action, 'food_manual_log');
  assert.equal(food.dedupeKey, id);
  assert.equal(food.descriptionEstimateId, id);
  assert.equal(food.autoApplyEstimate, true);
  assert.equal(food.consumedAt, '2026-12-15T17:44:00.000Z');
  assert.deepEqual(food.total, {});
  assert.equal(prepare('I ate lunch yesterday at 1:15 p.m.').consumedAt, '2026-12-14T19:15:00.000Z');
  assert.equal(prepare('I ate a snack 20 minutes ago').consumedAt, '2026-12-15T17:24:00.000Z');
  assert.throws(() => prepare('Ate lunch yesterday'), /time/i);
  assert.throws(() => prepare('I ate a taco', { day:'2026-03-08', time:'02:30' }), /time/i);
  assert.throws(() => prepare('I ate bread', { day:'2026-12-16' }), /date/i);
  assert.throws(() => prepare('I just did 10 push-ups', { day:'2026-11-11' }), /31 days/);
  assert.throws(() => prepare('I ate ' + 'food '.repeat(100)), /300 characters/);
  assert.deepEqual(quickLogWhen('I ate a pear', { start:'2026-12-01', end:'2026-12-12' }, now), {day:'',time:''});
  assert.deepEqual(quickLogWhen('I ate a pear', { start:'2026-12-01', end:'2026-12-01' }, now), {day:'2026-12-01',time:''});
  for (const text of ['I just did 10 push-ups', 'ten pushups', 'I did 10 push ups.']) {
    const exercise = prepare(text);
    assert.equal(exercise.action, 'exercise_log');
    assert.equal(exercise.description, text);
    assert.equal(exercise.requestId, 'ex_' + id);
    assert.equal(exercise.basis, 'quick-log-unestimated');
    assert.equal(exercise.minutes, 0);
    assert.equal(exercise.kcal, 0);
    assert.equal(exercise.items[0].reps, 10);
  }
  assert.equal(prepare('I walked for 37 minutes').minutes, 37);
  assert.deepEqual(prepare('I did 3 sets of 10 pushups').items, []);
  assert.equal(prepare('I took a 20 minute nap').title, 'Nap · 20 min');
  assert.equal(prepare('I took a nap').title, 'Nap');
  const note = prepare('Note to self. ' + 'A longer account of that event. '.repeat(28));
  assert.equal(note.action, 'outcome_record');
  assert.equal(note.outcome, 'unscored');
  assert.ok(note.note.length > 800);
  assert.equal(note.id, id);
  await assert.rejects(saveQuickLog(food, async () => ({ matchesRequest:false, meal:{id:'wrong'} })));
  await assert.rejects(saveQuickLog(note, async () => ({ entry:{...note, id:'wrong'} })));
  await assert.rejects(saveQuickLog(prepare('ten pushups'), async () => ({ entry:{} })));
  console.log('Quick log routing, Chicago dates, provider shapes and fail-closed receipts passed.');
  if (process.env.QUICK_LOG_UNIT_ONLY === '1') process.exitCode = 0;
  else {
    await server.listen();
    const base = 'http://127.0.0.1:' + server.httpServer.address().port;
    browser = await engine.launch();
    const page = await browser.newPage({ viewport:{ width:320, height:740 }, serviceWorkers:'block' });
    const errors = [];
    page.setDefaultTimeout(12000);
    page.on('pageerror', err => errors.push(err.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await page.addInitScript(() => {
      window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
      localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
      sessionStorage.setItem('synthetic-legacy-seeded', '1');
    });
    await page.goto(base + '/cupcake/account');
    const talk = page.getByRole('button', {name:'Talk to Cupcake', exact:true});
    await talk.waitFor();
    await page.evaluate(() => {
      const prior = window.fetch;
      const identity = { account_id:'acc_synthetic_a', email:'a@example.invalid', name:'Synthetic A' };
      window.changes = [];
      addEventListener('cupcake-account-data-changed', event => window.changes.push(event.detail));
      window.actions = [];
      let meal;
      window.pin = { start:'2026-12-14', end:'2026-12-14', day:'2026-12-14', transactionId:'txn_test_1', merchant:'Synthetic Cafe', amountCents:512 };
      let matched = false, revision = 0;
      const history = [];
      window.badEcho = true;
      let daySteps = { source:'device', steps:1250, deviceSteps:1250, revision:0, requestId:null };
      const clock = body => {
        const { start, end } = body;
        const target = { transactionId:window.pin.transactionId, merchant:window.pin.merchant, day:start,
          amountCents:window.pin.amountCents, matched, reviewCount:history.length, reason:'food', dateBasis:'posted', receiptId:null, revision:'review-' + revision };
        const items = [{...target, transactionId:'txn_test_2', reviewCount:0, matched:false}, target];
        return {start, end, timeZone:'America/Chicago',
          history:{days:[{date:start,apps:[],steps:null,exerciseMinutes:null,screenMinutes:null,asleepMinutes:null,sessionMinutes:null}],coverage:{goals:true}},
          spending:{start,end,period:'custom',currency:'USD',coverage:{status:'complete'},counts:{posted:2},
            reconciliation:{items,eligible:2,matched:Number(matched),open:2 - Number(matched),suspected:0}}};
      };
      window.fetch = async (url, init) => {
        if (!String(url).endsWith('/api/account/data')) return prior(url, init);
        const body = JSON.parse(init.body);
        if (!['clock_steps_get','clock_steps_save','clock_steps_add','clock_review_history','clock_period','clock_purchase_review','exercise_log', 'food_get', 'food_manual_log', 'outcome_record'].includes(body.action)) return prior(url, init);
        if (new Headers(init.headers).get('X-Cupcake-Account-Context') !== identity.account_id) throw Error('Missing account guard');
        const ok = data => Response.json({ok:true,identity,...data});
        if (body.action === 'clock_period') return ok(clock(body));
        if (body.action === 'clock_review_history') return ok({ events: body.transactionId === window.pin.transactionId ? history : [] });
        if (body.action === 'clock_steps_get') return ok({day:body.day,...daySteps});
        window.actions.push(body);
        if (body.action === 'clock_steps_add') {
          if (body.expectedRevision !== daySteps.revision || body.expectedSteps !== daySteps.steps)
            throw Error('Stale increment');
          const duplicate = daySteps.revision > 2;
          if (!duplicate) daySteps = {...daySteps,steps:daySteps.steps+body.delta,
            revision:daySteps.revision+1,requestId:body.requestId};
          return ok({day:body.day,...daySteps,recordedTotal:daySteps.steps,
            added:duplicate ? 0 : body.delta,duplicate});
        }
        if (body.action === 'clock_steps_save') {
          if (body.expectedRevision !== daySteps.revision) throw Error('Stale step write');
          if (daySteps.revision === 0) {
            daySteps = {...daySteps,source:'owner-reported',steps:3500,revision:1,requestId:'different-synthetic-request'};
            return Response.json({ok:false},{status:400});
          }
          daySteps = {...daySteps,steps:body.steps,revision:2,requestId:body.requestId};
          return ok({day:body.day,...daySteps});
        }
        if (body.action === 'clock_purchase_review') {
          const {transactionId,requestId,decision} = body;
          if (window.badEcho) {
            window.badEcho = false;
            return ok({transactionId:'txn_test_2',requestId,decision,matched:true});
          }
          if (transactionId !== window.pin.transactionId || body.revision !== 'review-' + revision || !body.reason) throw Error('Wrong review target');
          const before = matched;
          if (decision !== 'note') matched = decision === 'confirm';
          history.push({decision,at:new Date().toISOString(),reason:body.reason,matched,before});
          revision++;
          return ok({transactionId,requestId,decision,matched});
        }
        if (body.action === 'food_manual_log') {
          meal = { ...body, id:'meal_demo', logState:'logged', countedInTotals:true, manualLoggedAt:body.consumedAt, nutritionEstimateStatus:'pending' };
          return ok({meal,matchesRequest:true});
        }
        if (body.action === 'food_get') return ok({meal});
        if (body.action === 'outcome_record') return ok({entry:body,libraryIndexed:body.title.startsWith('Nap')});
        if (window.actions.filter(a => a.action === 'exercise_log').length === 1) return ok({ entry:{} });
        return ok({entry:{...body,id:'exercise_demo'}});
      };
    });
    const sheet = page.getByRole('dialog', {name:'Quick log'});
    const button = name => sheet.getByRole('button', {name,exact:true});
    const actions = () => page.evaluate(() => window.actions);
    for (const [text, save, success] of [
      [workoutRequest,'Log exercise','Exercise logged'],
      [foodRequest,'Log food','Saved to Food'],
      ['I took a 20 minute nap','Save nap note','Saved to Library'],
      ['The umbrella is outside','Save note','Saved to your account'],
    ]) {
      const before = await actions();
      await talk.press('Shift+Enter');
      await sheet.getByRole('textbox', {name:'Quick log text'}).fill(text);
      assert.equal(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth), true, 'fits narrow phone');
      assert.deepEqual(await actions(), before);
      await button(save).click();
      if (save === 'Log exercise') {
        await sheet.getByRole('alert').waitFor();
        assert.equal(await sheet.getByRole('textbox', {name:'Quick log text'}).isDisabled(),true);
        await button('Retry same entry').click();
        const [first, retry] = await actions();
        assert.deepEqual(first, retry);
      }
      await sheet.getByText(success, {exact:true}).waitFor();
      await button('Done').click();
      await sheet.waitFor({state:'hidden'});
    }
    assert.deepEqual((await actions()).map(r => r.action),
      ['exercise_log','exercise_log','food_manual_log','food_get','outcome_record','outcome_record']);
    assert.deepEqual(await page.evaluate(() => window.changes.filter(k => ['outcome','food','exercise'].includes(k))),
      ['exercise','food','outcome','outcome']);
    const charge = page.getByRole('dialog', { name:'Explain charge' });
    const launch = async (overrides = {}) => {
      await talk.evaluate(async (trigger, extra) => {
        const { openQuickLog } = await import('/src/components/cupcake/quickLog.ts');
        openQuickLog(trigger, {...window.pin,...extra}, 'type');
      }, overrides);
      await charge.waitFor();
    };
    const chargeButton = name => charge.getByRole('button', {name,exact:true});
    await launch({amountCents:513});
    await charge.getByRole('alert').waitFor();
    assert.equal(await chargeButton('Confirm purchase').count(),0);
    await chargeButton('Cancel quick log').click();
    await charge.waitFor({state:'hidden'});
    for (const [action, message, decision] of [
      ['Confirm purchase','Confirmed','confirm'],
      ['Save explanation','Explanation saved','note'],
      ['Reopen for review','Reopened','reopen'],
    ]) {
      await launch();
      await charge.getByText('Synthetic Cafe · $5.12', {exact:true}).waitFor();
      assert.equal(await charge.getByRole('combobox').count(), 0);
      assert.equal(await chargeButton(action).isDisabled(), true);
      const reason = 'Synthetic event ' + decision;
      await charge.getByRole('textbox', {name:'Why this charge changed'}).fill(reason);
      assert.equal(await chargeButton(action === 'Confirm purchase' ? 'Save explanation only' : 'Reopen for review').count(), 1);
      await chargeButton(action).click();
      if (decision === 'confirm') {
        await charge.getByRole('alert').waitFor();
        assert.equal(await chargeButton('Done').count(), 0);
        await chargeButton(action).click();
      }
      await charge.getByRole('status').filter({hasText: message + ' · Synthetic Cafe'}).waitFor();
      const posted = (await actions()).at(-1);
      assert.equal(posted.action,'clock_purchase_review');
      assert.equal(posted.transactionId,'txn_test_1');
      assert.equal(posted.day,'2026-12-14');
      assert.equal(posted.decision,decision);
      assert.equal(posted.reason,reason);
      await chargeButton('Done').click();
      await charge.waitFor({state:'hidden'});
    }
    const reviews = (await actions()).filter(body => body.action === 'clock_purchase_review');
    assert.deepEqual(reviews[0],reviews[1]);
    assert.deepEqual(reviews.map(r => r.decision), ['confirm','confirm','note','reopen']);
    assert.equal((await page.evaluate(() => window.changes.filter(k => k === 'purchase'))).length, 3);
    // Real Clock navigation and row control. The same merchant and amount occur
    // twice, so a title-only match would credit the wrong transaction.
    await page.getByRole('button', {name:'Clock', exact:true}).click();
    await page.getByRole('button', {name:'Previous period'}).click();
    const selectedDay = await page.locator('.cc-period-nav time').getAttribute('datetime');
    const period = page.getByRole('dialog', {name:'Clock update'});
    await page.getByRole('button',{name:'Quick note',exact:true}).click();
    await period.getByRole('textbox',{name:'Quick log text'}).fill('I walked 4500 steps');
    assert.equal(await period.locator('input[type=date]').inputValue(),selectedDay,'Header retains the day in Clock');
    await period.getByRole('button',{name:'Cancel quick log'}).click();
    await period.waitFor({state:'hidden'});
    await talk.press('Shift+Enter');
    const transcript = period.getByRole('textbox',{name:'Quick log text'});
    await transcript.fill('I just ate soup for dinner');
    assert.equal(await period.locator('input[type=date]').inputValue(),selectedDay);
    assert.equal(await period.getByLabel('Approx. time').inputValue(),'18:00');
    await transcript.fill('I just walked six thousand three hundred steps');
    await period.getByText(/Currently 1,250 from your device/).waitFor();
    assert.equal(await period.locator('input[type=date]').inputValue(),selectedDay);
    assert.equal(await period.locator('input[type=time]').count(),0);
    assert.equal(await period.getByLabel('Daily total').inputValue(),'6300');
    assert.equal(await period.evaluate(el => el.scrollWidth <= el.clientWidth),true);
    const setTotal = period.getByRole('button',{name:'Set day total'});
    await setTotal.click();
    await period.getByRole('alert').waitFor();
    await period.getByRole('button',{name:'Check latest total'}).click();
    await period.getByText(/Currently 3,500 from your log/).waitFor();
    assert.equal(await period.getByLabel('Daily total').inputValue(),'6300');
    await setTotal.click();
    await period.getByText('Steps saved').waitFor();
    await period.getByRole('button',{name:'Done'}).click();
    const updated = (await actions()).at(-1);
    assert.equal(updated.action,'clock_steps_save');
    assert.equal(updated.expectedRevision,1);
    assert.equal(updated.steps,6300);
    assert.equal(updated.day,selectedDay);
    for (const duplicate of [false,true]) {
      await talk.press('Shift+Enter');
      await transcript.fill('I did 150 more steps.');
      const count = period.getByLabel('Extra steps');
      await count.waitFor();
      assert.equal(await count.inputValue(),'150');
      assert.equal(await period.getByLabel('Daily total').count(),0);
      assert.equal(await period.getByRole('button',{name:'Set day total'}).count(),0);
      await period.getByText(duplicate ? '6,600 steps' : '6,450 steps',{exact:true}).waitFor();
      assert.equal(await period.locator('input[type=date]').inputValue(),selectedDay);
      if (!duplicate) {
        await count.fill('160');
        await period.getByText('6,460 steps',{exact:true}).waitFor();
        await count.fill('150');
      }
      assert.equal(await period.evaluate(el => el.scrollWidth <= el.clientWidth),true);
      await period.getByRole('button',{name:'Add steps',exact:true}).click();
      await period.getByText(duplicate ? 'Already counted' : 'Steps added',{exact:true}).waitFor();
      await period.getByText(/Recorded total 6,450/).waitFor();
      await period.getByRole('button',{name:'Done'}).click();
      const entry=(await actions()).at(-1);
      assert.equal(entry.action,'clock_steps_add');
      assert.equal(entry.delta,150);
      assert.equal(entry.expectedSteps,duplicate ? 6450 : 6300);
      assert.equal(entry.expectedRevision,duplicate ? 3 : 2);
      assert.equal(entry.day,selectedDay);
    }
    assert.equal((await actions()).filter(x=>x.action==='exercise_log').length,2);
    await page.getByRole('button', {name:/Review 2 charges/}).click();
    await page.locator('.cc-log-history summary').filter({hasText:/^History/}).click();
    await page.locator('.cc-log-history').getByText('Synthetic event reopen').waitFor();
    await page.getByRole('button',{name:/Explain Synthetic Cafe/}).last().click();
    await chargeButton('Confirm purchase').waitFor();
    await charge.getByRole('textbox', {name:'Why this charge changed'}).fill('Synthetic lunch');
    await chargeButton('Confirm purchase').click();
    await charge.getByRole('status').filter({hasText:'Confirmed · Synthetic Cafe'}).waitFor();
    await chargeButton('Done').click();
    await page.getByRole('button', {name:/Review 1 charge/}).waitFor();
    const commit = (await actions()).at(-1);
    assert.equal(commit.transactionId,'txn_test_1');
    assert.equal(commit.reason,'Synthetic lunch');
    assert.equal(await page.evaluate(() => window.accountFixture.requests.some(r => r.route === 'voice/start')), false);
    assert.deepEqual(errors, []);
    console.log('Signed-in synthetic Quick log UI passed daily step replacement, stale retry, four other saves, immutable retry, pinned charge confirmation, note, reopening, 320px layout and no call.');
  }
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, {force:true,recursive:true});
}
