// Private call recap using an isolated synthetic account. No live traffic.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(),'cupcake-journal-'));
const server = await createServer({cacheDir,envDir:false,define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  plugins:[{name:'synthetic-account',configureServer(s){s.middlewares.use((req,_res,next)=>{
    if(req.url?.split('?')[0]==='/cupcake/account') req.url='/tests/account-browser-preview.html'; next();
  });}}],server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:'+server.httpServer.address().port;
  for (const [engine,width] of [[chromium,320],[webkit,390]]) {
    browser = await engine.launch();
    const page=await browser.newPage({viewport:{width,height:812},serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8500);
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.addInitScript(()=>{
      localStorage.setItem('synthetic-account-server','acc_synthetic_a');
      sessionStorage.setItem('synthetic-legacy-seeded','1');
      const scenario = new URL(location.href).searchParams.get('trial');
      const occurredAt = '2026-04-11T12:58:00Z',sourceVersion='b'.repeat(64);
      const id='doc_'+'c'.repeat(32);
      const call={id,sourceVersion,sourceApp:'Cupcake phone transcript',status:'ready',title:'Synthetic run',
        kind:'transcript',createdAt:occurredAt,providerEndedReason:'customer-ended-call',
        phoneActivity:{version:1,status:'review'},
        provenance:{occurredAt,sourceVersion,sourceObjectId:'00000000-0000-4000-8000-000000000001',
          sourceSystem:'vapi-call-memory',channel:'vapi-phone',eventType:'phone.call_memory.finalized.v3',
          attribution:{participantIdentity:scenario==='coach'?'coach':'owner'}}};
      const review = {version:1,status:'review',revision:'a'.repeat(64),loggedKinds:['loss'],items:[
        {kind:'steps',quantity:112},{kind:'lunges',quantity:7},{kind:'meal',text:'One peach'},{kind:'win'}]};
      if (scenario==='swim') Object.assign(review, {reviewDay:'2026-04-11',
        items:[{kind:'other',text:'Swam 10 laps'},{kind:'meal',text:'One peach'}]});
      if (scenario==='pending') Object.assign(review, {status:'saved',loggedKinds:['meal'],items:[],mealEnergy:{status:'pending'}});
      let waiting = scenario==='checking';
      const get = ()=>JSON.parse(sessionStorage.getItem(scenario)) ||
        (waiting?{...review,status:'checking',items:[],loggedKinds:[]}:
          scenario==='expired'?{...review,status:'expired',items:[]}:
          scenario==='invalid'?{...review,items:[review.items[1],review.items[1]]}:review);
      window.writes=[];
      window.syntheticReceiptNavigation = async (owner,body)=>{
        if (owner!=='acc_synthetic_a') throw Error('Unexpected account');
        if (body.action==='list' && body.sourceFilter==='phone-calls') return {browseTotal:1,documents:[{...call,journalCard:get()}]};
        if (body.action==='fetch' && body.id===id) {
          const journalCard = get();
          waiting = false;
          return {document:{...call,text:'Synthetic call',isCurrentSourceVersion:true,
            sourceState:'current',journalCard}};
        }
        if (body.action==='clock_steps_get') return {day:body.day,steps:129,deviceSteps:129,revision:0,requestId:null,source:'device'};
        if (['clock_steps_add','exercise_log','food_manual_log','outcome_record','journal_card_save'].includes(body.action))
          window.writes.push(body);
        if (body.action==='journal_card_save') {
          if (scenario==='retry' && window.writes.length===1) throw Error('No connection');
          const journalCard={...review,status:body.items.length?'saved':'dismissed',items:body.items};
          if (scenario==='swim') journalCard.mealEnergy={status:'known',calories:body.items[1].calories};
          sessionStorage.setItem(scenario,JSON.stringify(journalCard));
          if(scenario==='lost') throw Error('Reply lost');
          return {journalCard};
        }
      };
    });
    await page.clock.setFixedTime(new Date('2026-04-11T13:16:00Z'));
    const visit = async name=>{
      await page.goto(origin+'/cupcake/account?tab=library&view=calls&trial='+name);
      await page.getByRole('button',{name:/Synthetic run/}).click();
    };
    const writes = ()=>page.evaluate(()=>window.writes);
    const card=page.getByRole('region',{name:'Call updates'});
    await visit('lost');
    await card.getByText('Already logged · Loss').waitFor();
    await card.getByText(/129 recorded/).waitFor();
    assert.deepEqual(await writes(),[]);
    const steps=card.getByRole('checkbox',{name:'Extra steps'});
    assert.equal(await steps.isChecked(),false);
    assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1));
    assert.equal(await page.locator('.cc-activity-review').count(),0);
    await steps.check();
    await card.getByRole('textbox',{name:'Extra steps count'}).fill('167');
    await card.getByRole('checkbox',{name:'Lunges'}).uncheck();
    const save=card.getByRole('button',{name:'Save 3 · skip 1'});
    assert.ok(await save.isDisabled());
    await card.getByRole('textbox',{name:'Win description'}).fill('Finished my paper');
    await card.getByRole('textbox',{name:'Meal description'}).fill('One peach and a kiwi');
    if (process.env.JOURNAL_SCREENSHOTS) {
      await card.evaluate(el=>el.scrollIntoView({block:'center'}));
      await card.screenshot({path:path.join(process.env.JOURNAL_SCREENSHOTS,'card-'+width+'.png')});
    }
    await save.evaluate(el=>{el.click();el.click()});
    await card.getByText('Saved from this call').waitFor();
    const sent=await writes();
    assert.equal(sent.length,1);
    assert.deepEqual(sent[0],{action:'journal_card_save',documentId:'doc_'+'c'.repeat(32),revision:'a'.repeat(64),
      confirmed:true,items:[{kind:'steps',quantity:167},{kind:'meal',text:'One peach and a kiwi'},{kind:'win',text:'Finished my paper'}]});
    await visit('lost');
    await card.getByText(/One peach and a kiwi/).waitFor();
    assert.equal(await card.getByRole('button').count(),0);
    assert.deepEqual(await writes(),[]);
    await visit('retry');
    await card.getByRole('textbox',{name:'Win description'}).fill('Fed the cat');
    await card.getByRole('button',{name:'Save 3 · skip 1'}).click();
    await card.getByRole('alert').waitFor();
    assert.equal((await writes()).length,1);
    await card.getByRole('button',{name:'Save 3 · skip 1'}).click();
    await card.getByText('Saved from this call').waitFor();
    const retry=await writes();
    assert.equal(retry.length,2);
    assert.deepEqual(retry[0],retry[1]);
    await visit('skip');
    await card.waitFor();
    for (const check of await card.getByRole('checkbox').all()) await check.uncheck();
    await card.getByRole('button',{name:'Skip all'}).click();
    assert.deepEqual(await writes(),[]);
    await card.getByRole('button',{name:'Confirm skip'}).click();
    await card.getByText(/You skipped/).waitFor();
    assert.deepEqual((await writes())[0].items,[]);
    await visit('checking');
    await card.getByRole('button',{name:'Check again'}).click();
    await card.getByRole('checkbox',{name:'Extra steps'}).waitFor();
    assert.deepEqual(await writes(),[]);
    await visit('swim');
    await card.getByText('Sat, Apr 11, 2026').waitFor();
    const calories=card.getByRole('textbox',{name:'Meal calories'});
    const approve=card.getByRole('button',{name:'Save 2 items'});
    assert.equal(await card.getByRole('textbox',{name:'Other activity description'}).inputValue(),'Swam 10 laps');
    await calories.fill('20001');
    assert.ok(await approve.isDisabled());
    await calories.fill('65');
    assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1));
    await approve.click();
    await card.getByText('Meal total · 65 kcal').waitFor();
    assert.deepEqual((await writes())[0].items,[{kind:'other',text:'Swam 10 laps'},{kind:'meal',text:'One peach',calories:65}]);
    await visit('pending');
    await card.getByText(/Calories still need an estimate/).waitFor();
    assert.deepEqual(await writes(),[]);
    await visit('expired');
    await card.getByText(/review is closed/).waitFor();
    assert.equal(await card.getByRole('button').count(),0);
    for(const invalid of ['invalid','coach']) {
      await visit(invalid);
      await page.getByText(/Couldn’t verify these updates/).waitFor();
      assert.equal(await card.count(),0);
      assert.deepEqual(await writes(),[]);
    }
    assert.deepEqual(errors,[]);
    console.log('Journal review PASS',engine.name(),width);
    await browser.close();browser=undefined;
  }
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
