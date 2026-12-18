// Synthetic, local-only speech events and account fixtures. No microphone or paid service.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const engine = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))[process.env.PLAYWRIGHT_BROWSER || 'chromium'];
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-triage-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  resolve: { alias: { '@daily-co/daily-js': resolve('tests/account-voice-daily.ts') } },
  optimizeDeps: { entries: ['tests/account-browser-preview.html'] },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  plugins: [{ name: 'triage-fixture', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  }}],
});
let browser;
try {
  const now = Date.parse('2026-12-15T17:44:31Z');
  const { quickLogKind, quickLogWhen, quickLogQuestion, quickLogReply, quickLogRequest, stepTotal } =
    await server.ssrLoadModule('/src/components/cupcake/quickLogActions.ts');
  const draft = (text, context = {}) => ({ text, requestId:'synthetic', kind:quickLogKind(text), ...quickLogWhen(text, context, now) });
  const week = { start:'2026-12-07', end:'2026-12-13' };
  const ask = (text, context = {}) => quickLogQuestion(draft(text, context), context, now);
  for (const text of ['I ate', 'I had lunch.', 'I just ate yesterday at 3:30 PM.', 'Log my food',
    'I ate, can you log that?', 'I drank', 'I worked out', 'I did a workout', 'Log my exercise']) {
    assert.equal(ask(text)?.field, 'detail', text);
  }
  for (const text of ['', 'Remember the blue umbrella', 'I did 10 push-ups', 'I had a 15 minute nap',
    'I had a banana', 'I drank water', 'I ate two-thirds of my enchiladas', 'I ate a scoop of whey',
    'I skipped breakfast', 'I bought lunch', 'I might do a workout', 'I ate and did a workout',
    'Remember to log my steps', 'My goal is 7,000 steps', 'I walked 6,301 steps', 'Should I eat?']) {
    assert.equal(ask(text), null, text);
  }
  assert.equal(ask('log my steps')?.field, 'steps');
  assert.equal(ask('I got about six thousand steps')?.field, 'steps');
  assert.equal(stepTotal('Log my steps. 6,321.'), '6321');
  assert.equal(stepTotal('Log my steps. Six thousand three hundred.'), '6300');
  for (const text of ['Log my steps. 12/13/26', 'Log steps at 3:14', 'Log my steps. 6 PM', '6,000 steps. 6,345']) {
    assert.equal(stepTotal(text), '', text);
  }
  assert.equal(ask('I ate yogurt', week)?.field, 'day');
  assert.equal(ask('I ate yogurt yesterday')?.field, 'time');
  assert.equal(ask('I ate yogurt yesterday at 3 PM'), null);
  assert.equal(ask('I ate earlier').field, 'detail');
  assert.deepEqual(ask('I ate soup earlier').choices.map(c => c.value), ['08:00']);
  const reply = quickLogReply('I ate, can you log that?', '2/3 of my enchiladas');
  assert.equal(quickLogRequest(draft(reply), now).description, 'I ate 2/3 of my enchiladas, can you log that?');
  assert.equal(quickLogKind(quickLogReply('I ate', 'no, I skipped that meal')), 'note');

  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await engine.launch();
  const page = await browser.newPage({ viewport:{width:320,height:680}, serviceWorkers:'block' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    window.SpeechRecognition = class extends EventTarget {
      start() { window.mic = this; this.dispatchEvent(new Event('start')); }
      abort() {}
      stop() { this.dispatchEvent(new Event('end')); }
      speak(transcript) {
        const results = [Object.assign([{ transcript }], { isFinal:true })];
        this.dispatchEvent(Object.assign(new Event('result'), { results, resultIndex:0 }));
        this.stop();
      }
    };
  });
  await page.goto(base + '/cupcake/account');
  const trigger = page.getByRole('button', {name:'Talk to Cupcake', exact:true});
  await trigger.waitFor();
  await page.evaluate(() => {
    const prior = window.fetch;
    const identity = {account_id:'acc_synthetic_a', email:'a@example.invalid', name:'Synthetic A'};
    let savedMeal;
    window.writes = [];
    window.fetch = async (url, init) => {
      if (!String(url).endsWith('/api/account/data')) return prior(url, init);
      const body = JSON.parse(init.body);
      if (new Headers(init.headers).get('X-Cupcake-Account-Context') !== identity.account_id) throw Error('Missing account guard');
      const ok = data => Response.json({ok:true, identity, ...data});
      if (body.action === 'clock_steps_get') return ok({day:body.day, source:'device', steps:1200, deviceSteps:1200, revision:4});
      if (window.repeatReads && body.action === 'receipt_list') {
        window.repeatReads.push(body.action);
        return ok({receipts:[{
          id:'receipt_' + 'b'.repeat(32), status:'matched', merchant:'Clover Tacos',
          createdAt:'2026-12-11T18:37:00Z', date:'2026-12-11', matchedTransactionId:'synthetic_payment_73',
          lineItems:[{description:'Lime taco', quantity:2, amount:17.25}],
          total:19.75, currency:'USD', tax:2.50, tip:null,
        }]});
      }
      if (window.repeatReads && body.action === 'food_history') {
        window.repeatReads.push(body.action);
        return ok({meals:[], total:0, nextCursor:null, pendingCount:0, undatedLoggedCount:0});
      }
      if (window.repeatReads && body.action === 'food_manual_log') {
        window.writes.push(body);
        savedMeal = {...body, id:'meal_' + 'c'.repeat(32), manualLoggedAt:new Date().toISOString(),
          logState:'logged', countedInTotals:true, nutritionEstimateStatus:'pending'};
        return ok({meal:savedMeal, matchesRequest:true});
      }
      if (savedMeal && body.action === 'food_get' && body.mealId === savedMeal.id) {
        window.repeatReads.push(body.action);
        return ok({meal:savedMeal});
      }
      if (['exercise_log','clock_steps_save','food_manual_log','outcome_record','clock_purchase_review'].includes(body.action)) {
        window.writes.push(body);
        return ok({entry:{...body, id:'exercise_demo'}});
      }
      return prior(url, init);
    };
  });
  const sheet = page.locator('dialog:has(.cc-quick-capture)');
  const transcript = sheet.getByRole('textbox', { name:'Quick log text' });
  const question = sheet.locator('.cc-qlr-question');
  const button = name => sheet.getByRole('button', { name, exact:true });
  const open = async (text, context = {}, mode = 'record') => {
    await trigger.evaluate(async (el, args) => {
      const { openQuickLog } = await import('/src/components/cupcake/quickLog.ts');
      openQuickLog(el, args.context, args.mode);
    }, {context, mode});
    await sheet.getByText('Listening').waitFor();
    await page.evaluate(phrase => window.mic.speak(phrase), text);
    await transcript.waitFor();
  };
  const close = async () => {
    await button('Cancel quick log').click();
    await sheet.waitFor({state:'hidden'});
  };
  await open('I ate');
  await question.getByText('What did you eat?').waitFor();
  assert.equal(await question.count(), 1);
  assert.ok(await button('Log food').isDisabled());
  assert.ok(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1));
  if (process.env.CUPCAKE_LAYOUT_SHOTS) await sheet.screenshot({ path:join(process.env.CUPCAKE_LAYOUT_SHOTS,'quick-note-320.png') });
  await button('Eggs').click();
  assert.equal(await transcript.inputValue(),'I ate eggs');
  assert.equal(await question.count(), 0);
  assert.ok(await button('Log food').isEnabled());
  await close();
  await open('I had a nap');
  assert.equal(await question.count(), 0);
  assert.ok(await button('Save nap note').isEnabled());
  await close();
  await open('Remember the blue umbrella');
  assert.equal(await question.count(), 0);
  assert.ok(await button('Save note').isEnabled());
  await close();
  await open('Log my steps');
  await question.getByText('How many steps in total?').waitFor();
  assert.ok(await button('Set day total').isDisabled());
  await sheet.getByLabel('Daily total').fill('6,33');
  assert.ok(await button('Set day total').isDisabled());
  await sheet.getByLabel('Daily total').fill('6,338');
  await sheet.getByText(/Currently 1,200/).waitFor();
  assert.equal(await question.count(), 0);
  assert.ok(await button('Set day total').isEnabled());
  await close();
  await open('I ate soup', week);
  await question.getByText('Which day was that?').waitFor();
  await button('Dec 13').click();
  await question.getByText('What time was that?').waitFor();
  await button('Noon').click();
  assert.equal(await sheet.locator('input[type=date]').inputValue(),week.end);
  assert.equal(await sheet.locator('input[type=time]').inputValue(),'12:00');
  assert.equal(await question.count(), 0);
  await close();
  await open('I did a workout at 3:45 PM', week);
  await question.getByText('What kind of workout?').waitFor();
  await question.getByLabel('Your answer').fill('12 push-ups');
  await button('Add answer').click();
  await question.getByText('Which day was that?').waitFor();
  await button('Dec 7').click();
  assert.equal(await sheet.locator('input[type=time]').inputValue(),'15:45');
  assert.equal(await question.count(), 0);
  assert.deepEqual(await page.evaluate(() => window.writes), []);
  await button('Log exercise').click();
  await sheet.getByText('Exercise logged').waitFor();
  const writes = await page.evaluate(() => window.writes);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].description, 'I did a workout at 3:45 PM 12 push-ups');
  assert.equal(writes[0].items[0].reps, 12);
  assert.equal(writes[0].performedAt, '2026-12-07T21:45:00.000Z');
  await button('Done').click();
  await sheet.waitFor({state:'hidden'});

  // A previous purchase can supply a description. Only Log food confirms consumption.
  await page.evaluate(() => { window.repeatReads = []; window.writes = []; });
  await open('I got the exact same tacos from Clover Tacos as last time via DoorDash');
  await sheet.getByRole('group',{name:'Past orders'}).getByText(/Lime taco/).waitFor();
  assert.ok(await button('Log food').isDisabled());
  if (process.env.CUPCAKE_LAYOUT_SHOTS) await page.screenshot({path:join(process.env.CUPCAKE_LAYOUT_SHOTS,'repeat.png')});
  await button('Note').click();
  assert.ok(await button('Save note').isEnabled());
  assert.equal(await sheet.getByRole('group',{name:'Past orders'}).count(),0);
  await close();
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  await page.evaluate(()=>{window.repeatReads=[];});
  await open('I had the same order from Clover Tacos this morning at 8:00 a.m.', {}, 'note');
  const order = sheet.getByRole('button', {name: /(?=.*Clover Tacos)(?=.*Lime taco)/i});
  await order.waitFor();
  const reads = await page.evaluate(() => window.repeatReads);
  assert.ok(reads.includes('receipt_list') && reads.includes('food_history'));
  assert.deepEqual(await page.evaluate(() => window.writes), []);
  await order.click();
  await button('Log food').waitFor();
  assert.equal(await sheet.locator('input[type=time]').inputValue(), '08:00');
  assert.deepEqual(await page.evaluate(() => window.writes), []);
  await button('Log food').click();
  await sheet.getByText('Saved to Food', {exact:true}).waitFor();
  const mealWrites = await page.evaluate(() => window.writes);
  assert.equal(mealWrites.length, 1);
  const [meal] = mealWrites;
  assert.equal(meal.action, 'food_manual_log');
  assert.equal(meal.confirmConsumed, true);
  assert.match(meal.description, /Clover Tacos/i);
  assert.match(meal.description, /Lime taco/i);
  assert.equal(meal.consumedAt, '2026-12-15T14:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(meal), /receipt_|synthetic_payment_73|transactionId|receiptId|amount|price|currency|USD|\$|17\.25|19\.75/i);
  assert.ok(await page.evaluate(() => window.repeatReads.includes('food_get')));
  assert.equal(await page.evaluate(() => window.accountFixture.requests.some(r => r.route === 'voice/start')), false);
  assert.deepEqual(errors, []);
  console.log('Quick note passed one-question triage, repeat order review, typed + chip replies, clear notes, steps, dates, no implicit writes and 320px fit.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, {force:true,recursive:true});
}
