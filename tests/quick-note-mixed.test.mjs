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
  plugins: [{ name: 'multi-fixture', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  }}],
});
let browser;
try {
  const now = Date.parse('2026-12-15T17:44:31Z');
  const { savedQuickWorkout, recoverQuickWorkout, reviewRows } = await server.ssrLoadModule('/src/components/cupcake/quickLogBatch.ts');
  const { splitQuickLog } = await server.ssrLoadModule('/src/components/cupcake/quickLogSplit.ts');
  const { createHash, randomUUID } = await import('node:crypto');
  const phrase = 'I ate oatmeal and I did 14 squats';
  const key = randomUUID();
  const source = {source:'manual-entry',id:'meal_test',note:'Confirmed in Quick log · '+key,
    description:phrase,consumedAt:'2026-12-15T17:40:00Z', manualLoggedAt:'2026-12-15T17:44:00Z',
    countedInTotals:true,logState:'logged',dedupeKey:key};
  const candidate = savedQuickWorkout(source);
  assert.equal(candidate.text, 'I did 14 squats');
  for(const patch of [{dedupeKey:randomUUID()},{countedInTotals:false},{note:'Unrelated'},{logState:'ignored'},
      {description:'I did 5 squats and then I drank tea earlier'}]) assert.equal(savedQuickWorkout({...source,...patch}),undefined);
  const previous = 'Yesterday I had a snack and did 12 squats';
  const both = reviewRows(previous,splitQuickLog(previous),{},now,randomUUID());
  assert.notEqual(both[0].requestId,both[1].requestId);
  assert.equal(both.length,2);assert.ok(both.every(r=>r.day==='2026-12-14' && !r.time));
  const twoDates = 'I got 5000 steps and yesterday I ate yogurt at 8 PM';
  const days = reviewRows(twoDates,splitQuickLog(twoDates),{},now,randomUUID());
  assert.deepEqual(days.map(r=>r.day),['2026-12-15','2026-12-14']);
  const rows=[], sent=[];
  let changed=false,complete=true;
  const recover = async body => {
    sent.push(body.action);
    if(body.action==='food_get') return {meal: changed ? {...source,description:'Something else'} : source};
    if(body.action==='exercise_list')return {entries:rows,pageComplete:complete};
    assert.equal(body.action,'exercise_log');
    assert.deepEqual(body.items,[{activity:'squats',reps:14}]);
    assert.equal(body.requestId,'ex_'+key);
    const id='exe_'+createHash('sha256').update('cupcake-exercise-v1:'+body.requestId).digest('hex').slice(0,24);
    rows.push({...body,id});
    throw Error('Dropped response after saving');
  };
  assert.equal(await recoverQuickWorkout(candidate,recover,now),'missing');
  rows.push({id:'different',items:[],description:'Squats'});
  assert.equal(await recoverQuickWorkout(candidate,recover,now,true),'possible');
  rows.pop();
  changed=true;await assert.rejects(recoverQuickWorkout(candidate,recover,now,true));changed=false;
  complete=false;await assert.rejects(recoverQuickWorkout(candidate,recover,now,true));complete=true;
  assert.equal(sent.includes('exercise_log'),false);
  await assert.rejects(recoverQuickWorkout(candidate,recover,now,true));
  assert.equal(await recoverQuickWorkout(candidate,recover,now,true),'saved');
  assert.equal(sent.filter(v=>v==='exercise_log').length,1);
  assert.equal(rows.length,1);
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await engine.launch();
  const page = await browser.newPage({ viewport:{width:320,height:680}, serviceWorkers:'block' });
  const errors = [];
  page.on('console', msg=>{ if(msg.text().includes('two children with the same key'))errors.push('Duplicate key'); });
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
    window.writes = [];
    window.fetch = async (url, init) => {
      if (!String(url).endsWith('/api/account/data')) return prior(url, init);
      const body = JSON.parse(init.body);
      if (new Headers(init.headers).get('X-Cupcake-Account-Context') !== identity.account_id) throw Error('Missing account guard');
      const ok = data => Response.json({ok:true, identity, ...data});
      if (body.action === 'clock_steps_get') return ok({day:body.day, source:'device', steps:1200, deviceSteps:1200, revision:4});
      if(body.action==='food_get'){
        if(window.dropLabel) {
          window.dropLabel=false;
          return ok({meal:{...window.savedFood,mealKind:undefined}});
        }
        return ok({meal:window.savedFood});
      }
      if(body.action==='food_manual_log'){
        window.writes.push(body);
        window.savedFood={...body,id:'sample_meal',manualLoggedAt:body.consumedAt,countedInTotals:true,logState:'logged'};
        return ok({meal:window.savedFood,matchesRequest:true});
      }
      if(body.action==='exercise_log'&&!window.dropped) {
        window.dropped=true;
        window.writes.push(body);
        return ok({entry:{}});
      }
      if (['exercise_log','clock_steps_save','food_manual_log','outcome_record','clock_purchase_review'].includes(body.action)) {
        window.writes.push(body);
        return ok({entry:{...body, id:'exercise_demo'}});
      }
      return prior(url, init);
    };
  });
  const sheet = page.locator('dialog:has(.cc-quick-capture)');
  const button = name => sheet.getByRole('button',{name,exact:true});
  async function open(text, context={}) {
    await trigger.evaluate(async (el,ctx)=>{
      const {openQuickLog}=await import('/src/components/cupcake/quickLog.ts');
      openQuickLog(el,ctx);
    }, context);
    await sheet.getByText('Listening').waitFor();
    await page.evaluate(s=>window.mic.speak(s),text);
    await sheet.locator('.cc-qlr').first().waitFor();
  }
  const dismiss=async name=>{await button(name).click();await sheet.waitFor({state:'hidden'});};
  const foodType = sheet.getByRole('group',{name:'Food type'});
  const mealChoice = foodType.getByRole('button',{name:'Meal',exact:true});
  const snackChoice = foodType.getByRole('button',{name:'Snack',exact:true});
  await open(phrase);
  assert.equal(await mealChoice.getAttribute('aria-pressed'),'true');
  await snackChoice.click();
  assert.equal(await snackChoice.getAttribute('aria-pressed'),'true');
  assert.equal(await sheet.locator('input:checked').count(),2);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  assert.equal(await button('Add more').count(),0);
  for(const width of [320,384,1050]){
    await page.setViewportSize({width,height:740});
    assert.ok(await sheet.evaluate(d=>d.scrollWidth<=d.clientWidth));
    if(process.env.CUPCAKE_LAYOUT_SHOTS)await sheet.screenshot({path:join(process.env.CUPCAKE_LAYOUT_SHOTS,'mixed-'+width+'.png')});
  }
  await sheet.getByLabel('Include Food').uncheck();
  await button('Save exercise').waitFor();
  assert.equal(await foodType.count(),0);
  await sheet.getByLabel('Include Food').check();
  assert.equal(await snackChoice.getAttribute('aria-pressed'),'true');
  await button('Edit Exercise').click();
  await sheet.getByLabel('Exercise description').fill('I did 16 more squats');
  await button('Finish editing Exercise').click();
  await button('Save both').click();
  await button('Retry 1 entry').waitFor();
  assert.equal(await button('Keep together').count(),0);
  await sheet.getByText('Snack saved to Food',{exact:true}).waitFor();
  assert.equal(await foodType.count(),0);
  assert.equal(await sheet.getByRole('checkbox').count(),0);
  await button('Retry 1 entry').click();
  await sheet.getByText('2 entries saved').waitFor();
  const requests=await page.evaluate(()=>window.writes);
  assert.deepEqual(requests.map(r=>r.action),['food_manual_log','exercise_log','exercise_log']);
  assert.equal(requests[0].description,'I ate oatmeal');
  assert.equal(requests[0].mealKind,'snack');
  assert.equal('mealKind' in requests[1],false);
  assert.deepEqual(requests[1],requests[2]);
  assert.equal(requests[1].items[0].reps,16);
  assert.equal(requests[1].description.includes('oatmeal'),false);
  await dismiss('Done');
  await open(phrase);
  await button('Keep together').click();
  assert.equal(await sheet.getByLabel('Quick log text').inputValue(),phrase);
  await dismiss('Cancel quick log');
  await open('I had soup yesterday and did 9 squats');
  assert.equal(await button('Save both').isDisabled(),true);
  await dismiss('Cancel quick log');
  await open('I had an apple');
  await sheet.getByLabel('Quick log text').fill(phrase);
  await button('Review 2 entries').click();
  await sheet.getByLabel('Include Food').uncheck();
  await button('Save exercise').click();
  await sheet.getByText('Entry saved').waitFor();
  assert.equal(await page.evaluate(()=>window.writes.length),4);
  await dismiss('Done');
  await open('Log the sandwich');
  await button('Split note').click();
  assert.equal(await button('Save both').isDisabled(),true);
  await sheet.getByLabel('Category',{exact:true}).selectOption('meal');
  await sheet.locator('.cc-multi-row').last().getByRole('button',{name:'Edit Note'}).click();
  await sheet.getByLabel('Category',{exact:true}).selectOption('exercise');
  await sheet.getByLabel('Exercise description').fill('5 push-ups');
  assert.equal(await button('Save both').isEnabled(),true);
  await dismiss('Cancel quick log');
  assert.equal(await page.evaluate(()=>window.writes.length),4);
  await open('I got 6500 steps and I did 12 squats');
  await button('Save both').click();
  await sheet.getByText(/Steps unconfirmed/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.writes.slice(-2).map(r=>r.action)),['exercise_log','clock_steps_save']);
  await dismiss('Close review');

  // A missing tag on read-back cannot confirm the snack, even if the write was accepted.
  await open('I ate two crackers');
  assert.equal(await mealChoice.getAttribute('aria-pressed'),'true');
  await snackChoice.click();
  await page.evaluate(()=>{ window.dropLabel=true; });
  await button('Log snack').click();
  await button('Retry same entry').waitFor();
  assert.equal(await sheet.getByText('Snack saved to Food',{exact:true}).count(),0);
  assert.ok(await mealChoice.isDisabled());
  await button('Retry same entry').click();
  await sheet.getByText('Snack saved to Food',{exact:true}).waitFor();
  const saves=await page.evaluate(()=>window.writes.filter(w=>w.description==='I ate two crackers'));
  assert.equal(saves.length,2);
  assert.deepEqual(saves[1],saves[0]);
  assert.equal(saves[0].mealKind,'snack');
  assert.notEqual(saves[0].dedupeKey,requests[0].dedupeKey);
  await dismiss('Done');

  await open('I ate yogurt as a snack');
  assert.equal(await snackChoice.getAttribute('aria-pressed'),'true');
  await mealChoice.click();
  await button('Log food').click();
  await sheet.getByText('Saved to Food',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>'mealKind' in window.writes.at(-1)),false);
  await dismiss('Done');
  assert.deepEqual(errors,[]);
  console.log('Passed single and mixed Snack selection, tagged retry, split dictation and typed review, selections, edit, partial failure, exact retry, cancellation, recovery, existing meal, duplicate prevention, time and layout checks.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, {force:true,recursive:true});
}
