import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-photo-meal-'));
const server = await createServer({ cacheDir, plugins: [{ name: 'synthetic-photo-account', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-photo-meal-preview.html'; next(); }); } }], define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await engine.launch({ headless: true });
const screenshots = process.env.CUPCAKE_FOLLOWUP_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });
async function open(search = '') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base || route.request().url().startsWith('data:') ? route.continue() : route.abort());
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/cupcake/account' + search, {waitUntil:'domcontentloaded',timeout:30000}); await page.getByRole('button', { name: 'Take meal photo', exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('button')?.disabled);
  return { page, context, errors };
}
const mode = (page, value) => page.evaluate(value => { window.photoFixture.mode = value; }, value);
const uploads = page => page.evaluate(() => window.photoFixture.requests.filter(row => row.route.endsWith('/food/photo/analyze')));
async function choose(page, picker = page.getByLabel('Choose meal photo file')) { const data = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16; const context = canvas.getContext('2d'); context.fillStyle = '#4db6ac'; context.fillRect(0, 0, 16, 16); return canvas.toDataURL('image/png').split(',')[1]; }); await picker.setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }); }
async function resume(page) {
  const disclosure = page.getByText('Resume saved photo requests (1)', { exact: true });
  await disclosure.waitFor();
  assert.equal(await page.getByAltText('Selected meal photo').count(), 0, 'saved originals stay off the Food screen until opened');
  await disclosure.click();
  await page.getByRole('button', { name: /^Check meal photo ·/ }).click();
}
async function saved(page) { await page.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).waitFor(); }
const followup = page => page.getByRole('dialog', { name: 'What’s inside?', exact: true });
const answers = page => page.evaluate(() => window.photoFixture.requests.filter(row => row.body.action === 'food_photo_clarification_set'));
const answerMode = (page, value) => page.evaluate(value => { window.photoFixture.answerMode = value; }, value);
// Simulate another surface loading the previous meal. Verification must
// finish independently of that older request.
async function holdOldRead(page, mealId) {
  await mode(page,'holdGet');
  await page.evaluate(async id=>{
    const {accountData}=await import('/src/components/cupcake/accountSession.ts');
    window.photoFixture.background=accountData({action:'food_get',mealId:id});
  },mealId);
  await page.waitForFunction(()=>window.photoFixture.held==='get');
}
const releaseOldRead = page => page.evaluate(async ()=>{
  window.photoFixture.release();
  await window.photoFixture.background;
});
// Reproduce an accepted answer followed by a terminal invalid AI reply,
// then a lost acknowledgement on the user-requested replacement.
async function clarificationRecovery(nested=false) {
  const { page, context, errors } = await open('?layout&detail&count=0&theme=caribbean');
  await page.setViewportSize({width:320,height:580});
  await page.evaluate(bundled=>{
    const request=window.fetch;
    const jobs=new Map();
    window.adjustments=[];
    let previews=0, reads=0;
    window.fetch=async(input,init)=>{
      const body=typeof init?.body==='string'?JSON.parse(init.body):{};
      if(body.action?.startsWith('food_adjustment')) window.adjustments.push(body);
      if(body.action==='food_adjustment_status'){
        const job=jobs.get(body.request_id);
        if(!job)throw Error('Unexpected lookup');
        if(job.request.status==='uncertain')return Response.json(job);
        if(++reads===1)throw new TypeError('Synthetic network interruption');
        if(reads===2)return Response.json({...job,proposal:undefined,request:{...job.request,status:'running'}});
        return Response.json(job);
      }
      if(body.action==='food_photo_status'){
        for(const meal of window.photoFixture.meals()){
          meal.description='Empanadas';
          meal.clarification='What filling was in the empanadas?';
        }
      }
      const response=await request(input,init);
      if(body.action!=='food_adjustment_preview')return response;
      const job=await response.json();
      if(++previews===1){
        delete job.proposal;
        job.request={request_id:body.request_id,status:'uncertain',error:'invalid_reply'};
        jobs.set(body.request_id,job);
        return Response.json({...job,request:{request_id:body.request_id,status:'queued'}});
      }
      job.proposal.changes=[
        {id:'dip',name:'Green chutney',fraction:0,includedInBundle:bundled},
        {id:'bread',name:'Bread',fraction:0},
        {id:'drink',name:'Drink',fraction:0.5},
      ];
      job.proposal.items=[...job.proposal.changes,{id:'estimate',name:bundled?'Empanadas with chutney':'Empanadas'}];
      jobs.set(body.request_id,job);
      throw new TypeError('Synthetic lost preview response');
    };
  },nested);
  await choose(page);
  const sheet=page.getByRole('dialog',{name:'What filling was in the empanadas?',exact:true});
  const details=page.getByRole('dialog',{name:'Meal details',exact:true});
  if(nested){
    await sheet.getByRole('button',{name:'Not now'}).click();
    await page.getByRole('button',{name:'View saved meal',exact:true}).click();
    await details.getByRole('button',{name:'Quick question',exact:true}).click();
  }
  let current=sheet;
  const tap=name=>current.getByRole('button',{name,exact:true}).click();
  const rows=()=>page.evaluate(()=>window.adjustments);
  const checkWidth=async()=>assert.ok(await current.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await tap('Add details');
  await current.getByRole('textbox',{name:'Your answer'}).fill('Potato empanadas.');
  await tap('Recalculate meal');
  await current.getByText(/Answer received.*recalculating/).waitFor();
  await checkWidth();
  assert.equal(await current.getByRole('button',{name:'Check estimate'}).count(),0);
  await tap('Review later');
  await sheet.waitFor({state:'hidden'});
  if(nested){
    current=details;
    await current.getByRole('button',{name:'Review pending estimate'}).waitFor();
    assert.ok(await current.getByRole('button',{name:'Quick question'}).isDisabled());
    await tap('Review pending estimate');
  }else{
    await page.getByRole('button',{name:'Quick question',exact:true}).click();
    await tap('Add details');
  }
  await current.getByText(/Answer received.*couldn’t use the estimate/).waitFor();
  await current.getByText(/Potato empanadas/).waitFor();
  await checkWidth();
  if(screenshots&&!nested) await page.screenshot({path:path.join(screenshots,engine.name()+'-new-estimate.png')});
  assert.deepEqual((await rows()).map(r=>r.action),['food_adjustment_preview','food_adjustment_status']);
  assert.equal(await current.getByRole('button',{name:'Save revised meal'}).count(),0);
  await tap('Try a new estimate');
  await current.getByText(/Checking whether Cupcake received/).waitFor();
  await current.getByText(/Answer received.*recalculating/).waitFor();
  await current.getByText('Review your revised meal').waitFor();
  const labels=await current.locator('.cc-meal-explanation-items li strong').allTextContents();
  assert.deepEqual(labels,[nested?'Included in plate':'Skipped','Skipped','50% of original',nested?'Plate estimate':'Added · estimate']);
  console.log('PASS: meal preview labels',labels.join(', '));
  await checkWidth();
  const [first,lookup,next,...reads]=await rows();
  assert.equal(lookup.request_id,first.request_id);
  assert.notEqual(next.request_id,first.request_id);
  assert.deepEqual(next,{...first,request_id:next.request_id});
  assert.equal(next.note,'Potato empanadas.');
  assert.equal(reads.length,3);
  assert.ok(reads.every(r=>r.request_id===next.request_id&&r.action==='food_adjustment_status'));
  assert.equal(await page.evaluate(()=>window.photoFixture.meals()[0].total.calories),null);
  await tap('Save revised meal');
  if(nested)await details.getByText(/Meal updated. Food and Today/).waitFor();
  else {
    await sheet.waitFor({state:'hidden'});
    await page.getByText('415 kcal (estimate)',{exact:true}).waitFor();
  }
  assert.deepEqual((await rows()).filter(r=>r.action==='food_adjustment_apply'),
    [{action:'food_adjustment_apply',mealId:next.mealId,request_id:next.request_id}]);
  const meals=await page.evaluate(()=>window.photoFixture.meals());
  assert.equal(meals.length,1);
  assert.equal(meals[0].adjustment.note,next.note);
  assert.equal(meals[0].id,next.mealId);
  assert.equal((await uploads(page)).length,1);
  assert.deepEqual(errors,[]); await context.close();
  console.log(nested?'Saved meal':'Photo question', 'PASS: queued answer, resume, unusable reply, explicit new ID, lost acknowledgement, interrupted poll and one confirmed save');
}

// This photo already counts. A held estimate can be resolved by selecting
// existing portions without uploading another image or creating a new job.
async function portionReviewCases() {
  for (const scenario of ['expired','lostSave','wrongItems','allEaten','stale','cancel','race']) {
    const narrow=scenario==='wrongItems';
    const allEaten=scenario==='allEaten';
    const race=scenario==='race';
    const chipFraction=allEaten ? 1 : race ? 0.75 : 0.5;
    const expectedKcal=740+160*chipFraction;
    const {page,context,errors}=await open('?layout&detail=portions&count=0&theme=caribbean'+(narrow?'&ambiguous&light':''));
    await page.setViewportSize(narrow ? {width:320,height:580} : {width:384,height:752});
    const reads=()=>page.evaluate(()=>window.photoFixture.requests.map(x=>x.body).filter(x=>x.action==='food_get'||x.action?.startsWith('food_adjustment')));
    const meals=()=>page.evaluate(()=>window.photoFixture.meals());
    let sheet=page.getByRole('dialog',{name:'What was inside both dishes?',exact:true});
    const button=(name,scope=sheet)=>scope.getByRole('button',{name,exact:true});
    const heading=()=>sheet.getByRole('heading',{name:'Check your portions'});
    const row=name=>sheet.getByRole('group',{name,exact:true});
    const save=()=>button('Save revised meal');
    const ready=async kcal=>{
      await heading().waitFor();
      await save().and(sheet.locator(':enabled')).waitFor();
      await sheet.getByRole('status').getByText(kcal+' kcal',{exact:true}).waitFor();
      assert.equal(await button('Review portions').count()+await button('Change portions').count(),0);
    };
    const collapsed=async (name,value)=>{
      await button(value,row(name)).waitFor();
      assert.equal(await row(name).getByRole('button').count(),1);
    };
    const choosePortion=async (name,current,next)=>{
      await collapsed(name,current);
      await button(current,row(name)).click();
      for (const option of ['None','Quarter','Half','Three quarters','All'])
        assert.equal(await button(option,row(name)).and(row(name).locator('[aria-pressed]')).count(),1);
      await fits();
      if (scenario==='lostSave' && current==='Half') await capture('open-384');
      await button(next,row(name)).click();
      await collapsed(name,next);
    };
    const fits=async()=>assert.ok(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().width<=innerWidth+1 &&
      el.getBoundingClientRect().height<=innerHeight+1),'dialog must fit the phone');
    const inView=async name=>assert.ok(await button(name).evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return rect.top>=0 && rect.bottom<=innerHeight && el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
    }),name+' must be reachable without scrolling');
    const capture=async key=>{
      if (screenshots) await page.screenshot({path:path.join(screenshots,engine.name()+'-'+key+'.png')});
    };
    await choose(page);
    await sheet.getByRole('textbox').waitFor();
    assert.equal(await button('Add details').count(),0,'known photo totals allow an immediate answer');
    if (scenario==='lostSave') await capture('answer-384');
    const [before]=await meals();
    assert.equal(before.total.calories,900);
    const note=allEaten?'Both had beans. I ate everything.':narrow?'Both had beans.':'Both had beans. I ate everything but half of the chips.';
    await sheet.getByRole('textbox').fill(note);
    await button('Recalculate meal').click();
    await heading().waitFor();
    await fits();
    await sheet.getByText('Tacos × 3',{exact:true}).waitFor();
    await sheet.getByText('Chips · 1 bowl',{exact:true}).waitFor();
    const job=(await reads()).find(body=>body.action==='food_adjustment_preview');
    assert.equal(job.note,note);
    assert.equal(job.mealId,before.id);
    assert.equal(await button('Edit explanation').count(),0);
    if (!narrow) await ready(allEaten?900:820);
    if (scenario==='cancel') {
      await sheet.getByText('More options',{exact:true}).click();
      await button('Edit explanation').click();
      assert.equal(await sheet.getByRole('textbox').inputValue(),note);
      await button('Cancel').click();
      await sheet.waitFor({state:'hidden'});
      assert.deepEqual(await meals(),[before]);
      assert.deepEqual((await reads()).filter(body=>body.action==='food_adjustment_preview'||body.action==='food_adjustment_apply'),[job]);
      assert.deepEqual(errors,[]); await context.close();
      console.log('PASS: edit or cancel after overlap without another AI request or an accidental save');
      continue;
    }
    const foods=['Tacos','Empanadas','Chips','Salsa'];
    if (narrow) {
      assert.ok(await save().isDisabled());
      await capture('unanswered-320');
      for (const name of foods) await choosePortion(name,'Choose','None');
      assert.ok(await save().isDisabled());
      assert.equal((await reads()).filter(req=>req.portions).length,0);
      await button('All listed items').click();
      await ready(900);
      await choosePortion('Chips','All','Half');
    }
    if (allEaten) {
      // A different browser can recover the same estimate from food_get
      // after losing the local draft. Only an explicit tap re-checks it.
      assert.deepEqual((await reads()).filter(req=>req.action==='food_adjustment_preview'||req.action==='food_adjustment_apply'),[job]);
      const removed=await page.evaluate(id=>{
        const key=Object.keys(sessionStorage).find(k=>k.endsWith('meal-explanation-'+id));
        if (!key) return false;
        sessionStorage.removeItem(key);
        return true;
      },before.id);
      assert.ok(removed);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'View saved meal',exact:true}).click();
      sheet=page.getByRole('dialog',{name:'Meal details',exact:true});
      await button('Review pending estimate').waitFor();
      assert.equal((await reads()).filter(row=>row.action.startsWith('food_adjustment')).length,0);
      await button('Review pending estimate').click();
      await ready(900);
      assert.deepEqual((await reads()).find(body=>body.action==='food_adjustment_status'),{action:'food_adjustment_status',request_id:job.request_id});
    }
    for (const name of foods)
      await collapsed(name,!allEaten && name==='Chips'?'Half':'All');
    if (scenario==='lostSave' || narrow) {
      await ready(820);
      await inView('Save revised meal');
      await capture(narrow?'choices-320':'choices-384');
    }
    if (scenario==='lostSave') {
      await mode(page,'wrongPortions');
      await choosePortion('Chips','Half','Quarter');
      await button('Check total again').waitFor();
      assert.ok(await save().isDisabled(),'a total for different portions must not be saved');
      await mode(page,'normal');
      await button('Check total again').click();
      await ready(780);
      assert.deepEqual(await meals(),[before]);
      await choosePortion('Chips','Quarter','Half');
    }
    if (race) {
      await mode(page,'holdPortions');
      await choosePortion('Chips','Half','Quarter');
      await page.waitForFunction(()=>window.photoFixture.held==='portions');
      assert.ok(await save().isDisabled(),'no stale save during a portion change');
      await choosePortion('Chips','Quarter','Three quarters');
      await ready(860);
      await page.evaluate(()=>window.photoFixture.release());
      await page.waitForFunction(()=>!window.photoFixture.held);
      await collapsed('Chips','Three quarters');
      assert.equal(await sheet.getByText('780 kcal',{exact:true}).count(),0);
    }
    const parts=[1,1,chipFraction,1].map((fraction,i)=>({id:'p'+(i+1),fraction}));
    const status={action:'food_adjustment_status',request_id:job.request_id,portions:parts};
    await ready(expectedKcal);
    await fits();
    assert.deepEqual((await reads()).at(-1),status);
    assert.deepEqual(await meals(),[before]);
    assert.equal((await uploads(page)).length,allEaten?0:1);
    assert.equal((await reads()).filter(body=>body.action==='food_adjustment_preview').length,allEaten?0:1);
    if (narrow) {
      await page.reload({waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'View saved meal',exact:true}).click();
      sheet=page.getByRole('dialog',{name:'Meal details',exact:true});
      await ready(820);
      await collapsed('Chips','Half');
      await capture('resumed-320');
      assert.deepEqual((await reads()).filter(body=>body.portions),[status]);
      assert.equal((await uploads(page)).length,0);
      await fits();
    }
    const expired=scenario==='expired';
    await answerMode(page,expired?'wrongItems':scenario);
    await save().click();
    let priorCalls=[];
    if (scenario==='stale') {
      await sheet.getByRole('alert').waitFor();
      assert.deepEqual(await meals(),[before]);
    } else {
      if (expired) {
        // The original write landed but its readback didn't match. After a
        // reload the quote has expired. Only a fresh read can close it.
        await sheet.getByRole('alert').waitFor();
        priorCalls=await reads();
        await page.reload({waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'View saved meal',exact:true}).waitFor();
        await page.evaluate(()=>{
          const request=window.fetch;
          window.fetch=async(input,init)=>{
            const reply=await request(input,init);
            return typeof init?.body==='string' && JSON.parse(init.body).action==='food_adjustment_status'
              ? Response.json({ok:false,error:'meal_adjustment_not_found'},{status:404}) : reply;
          };
        });
        await page.getByRole('button',{name:'View saved meal',exact:true}).click();
        sheet=page.getByRole('dialog',{name:'Meal details',exact:true});
        await button('Show saved meal').waitFor();
        assert.deepEqual((await reads()).filter(req=>req.action==='food_adjustment_status'),[status]);
        await mode(page,'holdGet');
        await button('Show saved meal').click();
        await page.waitForFunction(()=>window.photoFixture.held==='get');
        assert.equal(await button('Update meal note').count(),0);
        assert.equal(await sheet.getByText(/Meal updated. Food and Today/).count(),0);
        await page.evaluate(()=>window.photoFixture.release());
        await button('Update meal note').waitFor();
        assert.equal(await button('Show saved meal').count(),0);
        assert.equal(await sheet.getByText(/Meal updated. Food and Today/).count(),0);
      } else if (narrow) {
        await sheet.getByRole('alert').waitFor();
        assert.equal(await sheet.getByText(/Meal updated. Food and Today/).count(),0);
        await answerMode(page,'normal');
        await button('Check saved meal').click();
      }
      if (narrow||allEaten) {
        await sheet.getByText(/Meal updated. Food and Today/).waitFor();
      } else if (!expired) {
        await sheet.waitFor({state:'hidden'});
        await page.getByText(expectedKcal+' kcal (estimate)',{exact:true}).waitFor();
      }
      const savedMeals=await meals();
      assert.equal(savedMeals.length,1);
      const [after]=savedMeals;
      assert.equal(after.id,before.id);
      assert.equal(after.consumedAt,before.consumedAt);
      assert.equal(after.adjustment.note,note);
      assert.equal(after.needsClarification,false);
      assert.equal(after.total.calories,expectedKcal);
      assert.deepEqual(after.items.map(item=>item.nutrition.calories),[420,260,160*chipFraction,60]);
      assert.equal(await page.getByRole('button',{name:'Quick question',exact:true}).count(),0);
    }
    const calls=[...priorCalls,...await reads()];
    assert.deepEqual(calls.filter(req=>req.action==='food_adjustment_apply'),
      [{action:'food_adjustment_apply',request_id:job.request_id,mealId:before.id,portions:parts}]);
    assert.equal(calls.filter(req=>req.action==='food_adjustment_preview').length,narrow||allEaten?0:1);
    if (scenario!=='stale')
      assert.ok(calls.slice(calls.findIndex(req=>req.action==='food_adjustment_apply')+1)
        .some(req=>req.action==='food_get'&&req.mealId===before.id),'read back the original meal after applying portions');
    assert.deepEqual(errors,[]); await context.close();
    console.log('PASS: one photo, four portions, one explicit write and no repeat AI call · '+scenario);
  }
}

async function followupCases() {
  await portionReviewCases();
  await clarificationRecovery();
  await clarificationRecovery(true);
  for (const failure of ['lostSave','wrongSaveTotals','beforeSave']) {
    const {page,context,errors}=await open('?layout&detail=askSize&count=0&theme=caribbean');
    await page.setViewportSize({width:320,height:580});
    await choose(page);
    const sheet=page.getByRole('dialog',{name:'What filling was in the calzone?',exact:true});
    const tap=async name=>sheet.getByRole('button',{name,exact:true}).click();
    await tap('Add details');
    const field=sheet.getByRole('textbox');
    const input='Cheese, spinach and mushrooms with dipping sauce.';
    await field.fill(input+' I ate half.');
    assert.equal(await sheet.getByRole('button',{name:'All of it',exact:true}).count(),0);
    await field.fill(input);
    await tap('Half'); await tap('All of it');
    assert.equal(await field.inputValue(),input+'\nI ate all of it.');
    const requests=()=>page.evaluate(()=>window.photoFixture.requests.map(x=>x.body).filter(r=>r.action?.startsWith('food_adjustment')));
    assert.deepEqual(await requests(),[]);
    await tap('Recalculate meal');
    await sheet.getByText('How large was the dish?').waitFor();
    await tap('Answer question');
    await sheet.getByRole('textbox',{name:'How large was the dish?'}).waitFor();
    assert.ok(await sheet.getByRole('button',{name:'Recalculate meal'}).isDisabled());
    await tap('Small'); await tap('Medium');
    const draft=input+'\nI ate all of it.\nThe dish was medium.';
    assert.equal(await field.inputValue(),draft);
    assert.ok(await sheet.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    if (screenshots && failure==='lostSave') await page.screenshot({path:path.join(screenshots,engine.name()+'-portion-details.png')});
    await tap('Recalculate meal');
    await sheet.getByText('Mushroom filling',{exact:true}).waitFor();
    const [first,second]=await requests();
    assert.equal(second.note,draft);
    assert.notEqual(first.request_id,second.request_id);
    assert.equal(first.mealId,second.mealId);
    assert.equal(await page.evaluate(()=>window.photoFixture.meals()[0].total.calories),null);
    if(failure==='lostSave') await holdOldRead(page,second.mealId);
    await answerMode(page,failure);
    await tap('Save revised meal');
    if (failure==='wrongSaveTotals') {
      await sheet.getByRole('alert').waitFor();
      assert.equal(await page.getByText('Estimate updated.',{exact:true}).count(),0);
      await answerMode(page,'normal');
      await holdOldRead(page,second.mealId);
      await tap('Check saved meal');
    } else if (failure==='beforeSave') {
      await sheet.getByText(/still has its original totals/).waitFor();
      assert.equal(await page.evaluate(()=>window.photoFixture.meals()[0].total.calories),null);
      await tap('Save revised meal');
    }
    await sheet.waitFor({state:'hidden'});
    await page.getByText('415 kcal (estimate)',{exact:true}).waitFor();
    if(failure!=='beforeSave') await releaseOldRead(page);
    const rows=await requests();
    assert.equal(rows.length,failure==='beforeSave'?4:3);
    for (const save of rows.slice(2))
      assert.deepEqual(save,{action:'food_adjustment_apply',mealId:second.mealId,request_id:second.request_id});
    assert.equal((await uploads(page)).length,1);
    assert.equal(await page.evaluate(()=>window.photoFixture.meals().length),1);
    assert.deepEqual(errors,[]); await context.close();
    console.log('PASS: single photo, whole-plate draft, retained question and verified save after '+failure);
  }
  {
    const { page, context, errors } = await open('?layout&detail&count=0&theme=caribbean');
    await page.setViewportSize({ width:320, height:640 });
    await mode(page,'failed');
    await choose(page);
    const notice = page.getByRole('status').filter({hasText:'Photo saved. No calories added.'});
    await notice.getByText(/allowance resets/).waitFor();
    assert.equal(await page.getByRole('dialog').count(),0);
    const original=(await uploads(page))[0].body;
    if (screenshots) await page.screenshot({path:path.join(screenshots,engine.name()+'-retained-meal.png')});
    await page.getByRole('button',{name:'Keep for later',exact:true}).click();
    await page.reload({waitUntil:'domcontentloaded'});
    await resume(page);
    await notice.waitFor();
    assert.equal(await page.evaluate(()=>window.photoFixture.requests.some(x=>x.body.action==='food_photo_retry')),false);
    await page.getByRole('button',{name:'Retry unsent estimate'}).click();
    const sheet=page.getByRole('dialog',{name:'What filling was in the calzone?',exact:true});
    await sheet.waitFor();
    await sheet.getByText(/Meal saved. Calories still unknown/).waitFor();
    if (screenshots) await page.screenshot({path:path.join(screenshots,engine.name()+'-open-question.png')});
    await sheet.getByRole('button',{name:'Not now'}).click();
    await sheet.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.photoFixture.requests.some(x=>x.body.action?.startsWith('food_adjustment'))),false);
    await page.getByRole('button',{name:'Quick question',exact:true}).click();
    await sheet.getByRole('button',{name:'Add details'}).click();
    await sheet.getByRole('textbox').fill('Mushrooms and cheese. I ate half of it.');
    await sheet.getByRole('button',{name:'Recalculate meal'}).click();
    await sheet.getByText('Mushroom filling',{exact:true}).waitFor();
    assert.ok(await sheet.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    const [before]=await page.evaluate(()=>window.photoFixture.meals());
    assert.equal(before.total.calories,null);
    await sheet.getByRole('button',{name:'Save revised meal'}).click();
    await sheet.waitFor({state:'hidden'});
    await page.getByText('415 kcal (estimate)',{exact:true}).waitFor();
    const meals=await page.evaluate(()=>window.photoFixture.meals());
    assert.equal(meals.length,1);
    assert.equal(meals[0].id,before.id);
    assert.equal(meals[0].consumedAt,original.consumed_at);
    assert.equal((await uploads(page)).length,0,'retry never uploads the photo again after reload');
    const retries=await page.evaluate(()=>window.photoFixture.requests.filter(x=>x.body.action==='food_photo_retry'));
    assert.deepEqual(retries.map(x=>x.body.request_id),[original.request_id]);
    assert.equal((await answers(page)).length,0);
    assert.equal(await page.getByRole('button',{name:'Quick question',exact:true}).count(),0);
    assert.deepEqual(errors,[]); await context.close();
    console.log('PASS: allowance stop, explicit retry after reload, verified text follow-up and same-meal revision');
  }
  {
    const {page,context,errors}=await open('?layout&count=0&detail=unsafe');
    await choose(page);
    const sheet=page.getByRole('dialog',{name:'What was in it, and how much did you eat?'});
    await sheet.waitFor();
    await page.keyboard.press('Escape');
    await sheet.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'View saved meal',exact:true}).click();
    const details=page.getByRole('dialog',{name:'Meal details'});
    await details.getByRole('button',{name:'Quick question',exact:true}).click();
    await sheet.waitFor();
    assert.equal(await page.getByText(/example\.invalid/).count(),0);
    await sheet.getByRole('button',{name:'Not now'}).click();
    assert.equal((await answers(page)).length,0);
    assert.deepEqual(errors,[]); await context.close();
    console.log('PASS: invalid free-text question falls back safely, deferral preserves the saved-meal action');
  }

  {
    const test = await open('?followup&theme=caribbean'), page = test.page;
    await page.evaluate(() => {
      const devices = navigator.mediaDevices;
      Object.defineProperty(navigator, 'mediaDevices', {value:devices});
      Object.defineProperty(devices, 'getUserMedia', { value: () => Promise.reject(new DOMException('Synthetic permission denial', 'NotAllowedError')) });
    });
    await mode(page, 'course');
    await page.getByRole('button',{name:'Camera and food log',exact:true}).click();
    const camera = page.getByRole('dialog',{name:'Camera',exact:true});
    await camera.waitFor();
    await choose(page, camera.getByLabel('Choose photo from library'));
    const review = page.getByRole('dialog',{name:'Review capture'});
    await review.getByRole('radio',{name:'Meal',exact:true}).check();
    await review.getByRole('button',{name:'Log meal',exact:true}).click();
    await page.getByRole('button',{name:'Add as another course'}).click();
    await followup(page).waitFor();
    assert.equal(await followup(page).getByRole('textbox').count(),0);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'What’s inside?');
    if (screenshots) {
      await page.mouse.move(0,0);
      await page.screenshot({path:path.join(screenshots,`${engine.name()}-camera-followup.png`)});
    }
    assert.ok(await followup(page).evaluate(node => node.getBoundingClientRect().width <= innerWidth && node.scrollWidth === node.clientWidth));
    await followup(page).getByRole('button',{name:'Other',exact:true}).click();
    const other = followup(page).getByRole('textbox',{name:'Tell Cupcake what changed'});
    await other.fill('Mushrooms and peppers');
    if (screenshots) await page.screenshot({path:path.join(screenshots,`${engine.name()}-other-filling.png`)});
    await followup(page).getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal((await answers(page)).length,0,'a canceled filling must not discard the pending question');
    const original = (await page.evaluate(() => window.photoFixture.meals()))[0];
    await answerMode(page,'holdAnswer');
    await followup(page).getByRole('button',{name:'Black beans',exact:true}).dblclick({force:true});
    await page.waitForFunction(() => window.photoFixture.held === 'answer');
    assert.equal((await answers(page)).length,1);
    assert.deepEqual((await answers(page))[0].body,{action:'food_photo_clarification_set',mealId:original.id,expectedRevision:0,optionId:'choice_2'});
    await page.evaluate(() => { window.photoFixture.answerMode='holdAnswerReadback'; window.photoFixture.release(); });
    await page.waitForFunction(() => window.photoFixture.held === 'get');
    assert.equal(await page.getByText('Estimate updated.',{exact:true}).count(),0);
    await page.evaluate(() => window.photoFixture.release());
    await followup(page).waitFor({state:'hidden'});
    await page.getByText('Estimate updated.',{exact:true}).waitFor();
    await page.getByText('This course · 520 kcal (estimate)',{exact:true}).waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent === 'Course added to the same meal');
    const revised = (await page.evaluate(() => window.photoFixture.meals()))[0];
    assert.equal(revised.id,original.id);
    assert.equal(revised.mealGroupId,original.mealGroupId);
    assert.equal(revised.sameMealAs,original.sameMealAs);
    assert.equal((await uploads(page)).length,1);
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: center camera path, same meal/course, one apply, verified readback, accessible controls and restored focus');
  }
  for (const decline of ['Other','Skip']) {
    const test = await open('?followup&layout&count=0&light'), page = test.page;
    await choose(page);
    await followup(page).waitFor();
    await page.keyboard.press('Escape');
    await followup(page).waitFor({state:'hidden'});
    await page.waitForFunction(() => document.activeElement?.textContent === 'Quick question');
    assert.equal((await answers(page)).length,0);
    await page.reload();
    await page.getByRole('button',{name:'View saved meal',exact:true}).click();
    const details = page.getByRole('dialog',{name:'Meal details',exact:true});
    assert.equal(await followup(page).count(),0);
    await details.getByRole('button',{name:'Quick question',exact:true}).click();
    await followup(page).waitFor();
    await page.keyboard.press('Escape');
    await followup(page).waitFor({state:'hidden'});
    assert.equal(await details.isVisible(),true);
    await details.getByRole('button',{name:'Quick question',exact:true}).click();
    if (screenshots && decline === 'Other') {
      await page.setViewportSize({width:1280,height:900});
      await page.screenshot({path:path.join(screenshots,`${engine.name()}-saved-followup-light.png`)});
    }
    const sheet = followup(page);
    await sheet.getByRole('button',{name:decline,exact:true}).click();
    if (decline === 'Other') {
      const entry = sheet.getByRole('textbox',{name:'Tell Cupcake what changed'});
      await entry.waitFor();
      assert.equal((await answers(page)).length,0,'Other is not a decline');
      await sheet.getByRole('button',{name:'Cancel',exact:true}).click();
      await sheet.getByRole('button',{name:'Other',exact:true}).click();
      await entry.fill('It was filled with mushrooms.');
      await sheet.getByRole('button',{name:'Recalculate meal'}).click();
      await sheet.getByText('Mushroom filling',{exact:true}).waitFor();
      const [before] = await page.evaluate(() => window.photoFixture.meals());
      assert.equal(before.photoClarification.status, 'pending');
      assert.equal(before.total.calories, null, 'a preview must not change totals');
      await sheet.getByRole('button',{name:'Save revised meal'}).click();
      await sheet.waitFor({state:'hidden'});
      const [after] = await page.evaluate(() => window.photoFixture.meals());
      assert.equal(after.id,before.id);
      assert.equal(after.total.calories,415);
      assert.equal(after.adjustment.note,'It was filled with mushrooms.');
      assert.equal((await answers(page)).length,0);
      assert.equal((await uploads(page)).length,0);
      await details.getByText('Estimate updated.',{exact:true}).waitFor();
    } else {
      await sheet.waitFor({state:'hidden'});
      assert.equal((await answers(page)).length,1);
      assert.equal((await answers(page))[0].body.optionId,null);
      const [meal] = await page.evaluate(() => window.photoFixture.meals());
      assert.deepEqual(meal.photoClarification, {status:'skipped',revision:1,selectedOptionId:null,declineReason:'skip'});
      assert.equal(meal.total.calories,null);
      await details.getByText('Question skipped. Estimate unchanged.',{exact:true}).waitFor();
    }
    assert.equal(await details.getByRole('button',{name:'Quick question',exact:true}).count(),0);
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: saved meal resumes on selection and '+decline+' respects the saved estimate until confirmed');
  }
  for (const recovery of ['lostAnswer','beforeAnswer','conflict','unavailable']) {
    const test = await open('?followup'), page = test.page;
    await choose(page);
    await followup(page).waitFor();
    await answerMode(page,recovery);
    await followup(page).getByRole('button',{name:'Chicken',exact:true}).click();
    if (recovery === 'unavailable') {
      await followup(page).getByText('This question is no longer available.').waitFor();
      assert.equal(await followup(page).getByRole('button',{name:'Chicken',exact:true}).count(),0);
      await followup(page).getByRole('button',{name:'Close photo question'}).click();
    } else if (recovery === 'conflict') {
      await page.getByText('Showing the latest saved estimate.').waitFor();
    } else {
      await followup(page).getByRole('button',{name:'Check again'}).click();
      if (recovery === 'beforeAnswer') {
        await followup(page).getByRole('button',{name:'Retry answer',exact:true}).click();
      }
      await page.getByText('Estimate updated.',{exact:true}).waitFor();
    }
    await followup(page).waitFor({state:'hidden'});
    assert.equal((await answers(page)).length,recovery === 'beforeAnswer' ? 2 : 1);
    assert.equal((await uploads(page)).length,1);
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: '+recovery+' keeps the exact owned meal and does not trigger a second analysis');
  }
  {
    const test = await open('?followup&layout&count=0'), page = test.page;
    await choose(page);
    await page.getByRole('button',{name:'Keep this request and log another photo'}).click();
    await page.waitForFunction(() => window.photoFixture.savedCallbacks === 1);
    assert.equal(await followup(page).count(),0);
    assert.equal((await answers(page)).length,0);
    await page.getByRole('button',{name:'View saved meal',exact:true}).click();
    assert.equal(await followup(page).count(),0);
    await page.getByRole('button',{name:'Quick question',exact:true}).waitFor();
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: a background estimate can expose a saved question without opening a sheet');
  }
  {
    const test = await open('?followup'), page = test.page;
    await mode(page,'holdGet');
    await choose(page);
    await page.waitForFunction(() => window.photoFixture.held === 'get');
    await page.getByRole('button',{name:'Open chat over Food',exact:true}).click();
    await page.evaluate(() => window.photoFixture.release());
    await saved(page);
    assert.equal(await followup(page).count(),0);
    assert.equal(await page.getByRole('button',{name:'Quick question',exact:true}).count(),0);
    await page.getByRole('button',{name:'Return to Food',exact:true}).click();
    await page.getByRole('button',{name:'Quick question',exact:true}).waitFor();
    assert.equal(await followup(page).count(),0);
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: a photo completing while another assistant screen covers Food stays quiet until explicitly reopened');
  }
}
async function snackCases() {
  {
    const { page, context, errors } = await open('?layout&count=0&serving');
    await page.setViewportSize({width:320,height:568});
    await page.evaluate(() => {
      window.TextDetector = class { async detect(){return [{rawValue:'Nutrition Facts Serving size Calories 200'}];} };
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {value:() => { throw Error('The gallery must not start a camera'); }});
    });
    await page.locator('.cc-account-photo-adjustments summary').first().click();
    await page.getByLabel('Portion or meal note (optional)').fill('Sea salt flavor');
    await choose(page);
    const gallery = page.getByRole('dialog',{name:'Review food photo'});
    await gallery.waitFor();
    assert.ok(await gallery.locator('.cc-capture-preview').evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight));
    await gallery.getByRole('button',{name:'Cancel'}).click();
    assert.equal((await uploads(page)).length,0);
    assert.deepEqual(await page.evaluate(() => window.photoFixture.drafts()),[]);
    await choose(page);
    await gallery.getByRole('button',{name:'1 serving',exact:true}).click();
    await page.getByRole('heading',{name:'Snack saved to your food log'}).waitFor();
    const submitted=await uploads(page);
    assert.equal(submitted.length,1);
    assert.equal(submitted[0].body.note,'Packaged food. I ate 1 labeled serving. Use Nutrition Facts per serving. Sea salt flavor');
    assert.equal(submitted[0].body.meal_kind,'snack');
    await page.getByText('How many servings did you eat?',{exact:true}).waitFor();
    await page.getByRole('button',{name:'View saved meal'}).click();
    await page.getByRole('dialog',{name:'Meal details'}).getByText('How many servings did you eat?',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Quick question'}).count(),0);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log('PASS synthetic gallery label, cancel, note preservation, saved serving question and readback');
  }
  for (const route of ['countdown', 'radio', 'previous', 'attachment', 'retry', 'missingTag']) {
    const { page, context, errors } = await open('?layout&count=0');
    await page.setViewportSize({width:320,height:700});
    await page.evaluate(() => {
      window.confirmedMealIds = [];
      window.addEventListener('cupcake-account-meal-logged', event => window.confirmedMealIds.push(event.detail));
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: () => Promise.reject(new DOMException('Synthetic camera denial', 'NotAllowedError')),
      });
    });
    await mode(page, route === 'attachment' ? 'existing' : 'course');
    const receipt = page.getByRole('heading', {name:'Snack saved to your food log', exact:true});
    if (route === 'countdown' || route === 'radio') {
      await page.getByRole('button', {name:'Take meal photo', exact:true}).click();
      const camera = page.getByRole('dialog', {name:'Meal camera'});
      await choose(page, camera.getByLabel('Take meal photo file'));
      const review = page.getByRole('dialog', {name:'Review capture'});
      if (route === 'countdown') {
        await review.getByRole('button',{name:'Log as a snack',exact:true}).click();
      } else {
        await review.getByRole('button',{name:'Let me choose'}).click();
        await review.getByRole('radio',{name:'Snack',exact:true}).check();
        assert.equal(await review.getByRole('radio',{name:'Meal',exact:true}).isChecked(),false);
        await review.getByRole('button',{name:'Retake',exact:true}).click();
        await camera.getByRole('button',{name:'Back to original photo'}).click();
        assert.equal(await review.getByRole('radio',{name:'Snack',exact:true}).isChecked(),true);
        assert.equal((await uploads(page)).length,0);
        assert.ok(await review.evaluate(d => d.scrollWidth <= d.clientWidth));
        await review.getByRole('button',{name:'Log snack',exact:true}).click();
      }
      await review.waitFor({state:'detached'});
    } else {
      await choose(page);
      const sheet = page.getByRole('dialog', {name:route === 'attachment' ? /already logged/ : /Part of the same meal/});
      await sheet.waitFor();
      assert.ok(await sheet.evaluate(d => d.scrollWidth <= d.clientWidth));
      assert.equal((await uploads(page)).length,0);
      const [original] = await page.evaluate(() => window.photoFixture.choices());
      if (route === 'retry') await mode(page, 'beforeUpload');
      if (route === 'missingTag') await mode(page, 'missingSnackTag');
      await sheet.getByRole('button',{name:'Log as a snack',exact:true}).click();
      await sheet.waitFor({state:'detached'});
      await page.waitForFunction(() => window.photoFixture.requests.some(r => r.route.endsWith('/food/photo/analyze')));
      assert.deepEqual((await uploads(page)).map(r => r.body),[{...original,meal_kind:'snack'}]);
      if (route === 'retry' || route === 'missingTag') {
        await page.getByRole('alert').waitFor();
        assert.equal(await receipt.count(),0);
        assert.deepEqual(await page.evaluate(() => window.confirmedMealIds),[]);
        assert.equal(await page.evaluate(() => window.photoFixture.savedCallbacks),0);
        assert.deepEqual(await page.evaluate(() => window.photoFixture.drafts()),[{...original,meal_kind:'snack'}]);
        if (route === 'retry') {
          await page.reload();
          await page.evaluate(() => {
            window.confirmedMealIds = [];
            window.addEventListener('cupcake-account-meal-logged', event => window.confirmedMealIds.push(event.detail));
          });
          await resume(page);
          await page.getByRole('button',{name:'Retry same upload'}).click();
          await page.waitForFunction(() => window.photoFixture.requests.some(r => r.route.endsWith('/food/photo/analyze')));
          assert.deepEqual((await uploads(page)).map(r => r.body),[{...original,meal_kind:'snack'}]);
        } else {
          await mode(page,'normal');
          await page.getByRole('button',{name:'Check saved photo'}).click();
        }
      }
    }
    await receipt.waitFor();
    await page.waitForFunction(() => window.photoFixture.savedCallbacks === 1);
    const requests = await uploads(page);
    assert.equal(requests.length,1);
    const {body} = requests[0];
    assert.equal(body.meal_kind,'snack');
    assert.equal(body.same_meal_as,undefined);
    assert.equal(body.attach_to_meal_id,undefined);
    assert.equal(await page.evaluate(() => window.photoFixture.persistedBeforeUpload),true);
    const meals = await page.evaluate(() => window.photoFixture.meals());
    assert.equal(meals.length,1);
    assert.equal(meals[0].mealKind,'snack');
    assert.equal(meals[0].countedInTotals,true);
    assert.deepEqual(await page.evaluate(() => window.confirmedMealIds),[meals[0].id]);
    assert.deepEqual(await page.evaluate(() => window.photoFixture.drafts()),[]);
    await page.getByRole('button',{name:'View saved meal'}).click();
    await page.getByText(/^Snack · Eaten /).waitFor();
    assert.deepEqual(errors,[]);
    await context.close();
    console.log('PASS synthetic snack photo',route);
  }
}
async function dinnerCases() {
  const reconnect = p => p.evaluate(() => window.dispatchEvent(new Event('online')));
  for (const scenario of ['course', 'snack', 'gateway', 'truncated', 'readback', 'missing', 'switch']) {
    const {page:p, context, errors} = await open('?count=0');
    await mode(p,'course'); await choose(p);
    const sheet = p.getByRole('dialog',{name:'Part of the same meal?'});
    await sheet.waitFor();
    const modes = { gateway:'gateway', truncated:'truncated', readback:'offlineGet', missing:'beforeUpload' };
    await mode(p,modes[scenario] || 'lost');
    const snack = scenario === 'snack';
    await sheet.getByRole('button',{name:snack ? 'Log as a snack' : 'Add as another course'}).click();
    await p.getByRole('alert').filter({hasText:'Rechecking your food log'}).waitFor();
    assert.equal(await p.evaluate(() => window.photoFixture.savedCallbacks),0);
    const [original] = await p.evaluate(() => window.photoFixture.drafts());
    assert.deepEqual((await uploads(p)).map(r => r.body),[original]);
    assert.ok(snack ? original.meal_kind === 'snack' : original.same_meal_as);
    if (scenario === 'switch') {
      await p.evaluate(() => window.photoFixture.switchOwner('B'));
      await reconnect(p);
      await p.waitForTimeout(2050);
      assert.equal(await p.evaluate(() => window.photoFixture.requests.filter(r => r.body.action === 'food_photo_status').length),0);
      assert.equal(await p.getByRole('alert').count(),0);
      assert.equal(await p.evaluate(() => window.photoFixture.savedCallbacks),0);
    } else if (scenario === 'missing') {
      await reconnect(p);
      await p.getByRole('button',{ name:'Retry same upload' }).waitFor();
      assert.deepEqual((await uploads(p)).map(r => r.body),[original],'a missing server request requires manual upload');
      assert.deepEqual(await p.evaluate(() => window.photoFixture.drafts()),[original]);
    } else {
      if (scenario === 'readback') await mode(p,'normal');
      // Snack recovers on its timer even if the browser never signaled offline.
      if (!snack) await reconnect(p);
      await p.getByRole('heading',{name:snack ? 'Snack saved to your food log' : 'Course added to the same meal'}).waitFor();
      await p.waitForFunction(() => window.photoFixture.savedCallbacks === 1);
      const requests = await p.evaluate(() => window.photoFixture.requests);
      assert.deepEqual((await uploads(p)).map(r => r.body),[original]);
      assert.equal(requests.filter(r => r.body.action === 'food_photo_retry').length,0);
      assert.ok(requests.some(r => r.body.action === 'food_photo_status' && r.body.request_id === original.request_id));
      assert.equal((await p.evaluate(() => window.photoFixture.drafts())).length,0);
      assert.equal((await p.evaluate(() => window.photoFixture.meals())).length,1);
    }
    assert.deepEqual(errors,[]); await context.close();
    console.log('PASS synthetic reconnect',scenario);
  }
  {
    const {page:p, context, errors} = await open('?count=0');
    await mode(p,'offlineStatus'); await choose(p);
    // Exhaust a sustained outage with explicit online events. Each read can
    // make one extra network attempt in the account transport.
    for (let i=0;i<3;i++) {
      await p.getByRole('alert').filter({hasText:'Rechecking your food log'}).waitFor();
      await reconnect(p);
      await p.waitForFunction(n => window.photoFixture.requests.filter(r => r.body.action === 'food_photo_status').length >= n, 3 + i*2);
    }
    await p.getByRole('alert').filter({hasText:'Check it again when'}).waitFor();
    await mode(p,'normal'); await reconnect(p);
    await p.waitForTimeout(450);
    assert.equal(await p.evaluate(() => window.photoFixture.requests.filter(r => r.body.action === 'food_photo_status').length),8);
    assert.equal(await p.evaluate(() => window.photoFixture.savedCallbacks),0);
    await p.getByRole('button',{name:'Check saved photo'}).click();
    await saved(p);
    assert.equal((await uploads(p)).length,1);
    assert.deepEqual(errors,[]); await context.close();
    console.log('PASS synthetic outage stops after three status rechecks and leaves the manual check available');
  }
  {
    const {page:p, context, errors} = await open('?count=0');
    await p.getByText('Portions, meal time & how it works').click();
    await p.getByLabel('Portion or meal note (optional)').fill('Half the rice');
    await p.getByLabel('Use photo file time for when I ate').uncheck();
    await p.getByRole('button',{name:'Ate just now'}).click();
    await choose(p); await saved(p);
    await mode(p,'course');
    // The center camera can hand off another shot without using "Log another photo".
    await p.evaluate(async () => {
      const {queueAccountMealPhoto} = await import('/src/components/cupcake/accountMealPhotoHandoff.ts');
      const canvas = document.createElement('canvas'); canvas.width=16; canvas.height=16;
      const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
      queueAccountMealPhoto(new File([blob],'course.png',{type:'image/png',lastModified:Date.now()}));
    });
    const add = p.getByRole('button',{name:'Add as another course'});
    await add.waitFor();
    assert.equal(await p.locator('.cc-account-photo-progress').count(),0,'the previous receipt must not become a pending request');
    await add.click();
    await p.waitForFunction(() => window.photoFixture.savedCallbacks === 2);
    const [first, second] = (await uploads(p)).map(r => r.body);
    assert.equal(first.note,'Half the rice');
    assert.equal(second.note,undefined);
    assert.notEqual(second.consumed_at,first.consumed_at);
    assert.equal(second.consumed_at,second.photo_taken_at);
    assert.ok(second.same_meal_as);
    assert.deepEqual(errors,[]); await context.close();
    console.log('PASS second course resets the first meal’s note and time on a direct camera handoff');
  }
}
try {
  if(process.argv.includes('--portions-only')) await portionReviewCases();
  else if(process.argv.includes('--adjustment-only')) { await clarificationRecovery(true); await clarificationRecovery(); }
  else {
  const dinnerOnly = process.argv.includes('--dinner-only');
  const full = !dinnerOnly && !process.argv.includes('--followup-only') && !process.argv.includes('--snack-only');
  if (!process.argv.includes('--upload-only')) {
    if (dinnerOnly || full) await dinnerCases();
    if (!dinnerOnly && !process.argv.includes('--snack-only')) await followupCases();
    if (!dinnerOnly && !process.argv.includes('--followup-only')) await snackCases();
  }
  if (full) {
  const normal = await open(), page = normal.page;
  await page.evaluate(() => {
    window.confirmedMealIds = [];
    window.addEventListener('cupcake-account-meal-logged', event => window.confirmedMealIds.push(event.detail));
  });
  await page.getByText('Portions, meal time & how it works', { exact: true }).click();
  await page.getByLabel('Portion or meal note (optional)').fill('Half the rice');
  await mode(page, 'holdGet'); await choose(page);
  await page.waitForFunction(() => window.photoFixture.held === 'get');
  assert.equal(await page.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => window.photoFixture.savedCallbacks), 0);
  assert.deepEqual(await page.evaluate(() => window.confirmedMealIds), [], 'wait for the saved photo readback');
  await page.evaluate(() => {
    // A verified photo must update Food even when enumerating other drafts fails.
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function(...args) {
      if (this.transaction.db.name.endsWith('cupcake-food-photos-v1')) throw new Error('unavailable draft list');
      return getAll.apply(this, args);
    };
    window.restorePhotoList = () => { IDBObjectStore.prototype.getAll = getAll; };
    window.photoFixture.release();
  });
  await saved(page);
  assert.equal(await page.evaluate(() => window.photoFixture.savedCallbacks), 1);
  assert.equal(await page.evaluate(() => window.confirmedMealIds.length), 1);
  await page.evaluate(() => window.restorePhotoList());
  const confirmedId = await page.evaluate(() => window.confirmedMealIds[0]);
  const savedRead = await page.evaluate(() => window.photoFixture.requests.find(row => row.body.action === 'food_get'));
  assert.equal(confirmedId, savedRead.body.mealId);
  const first = (await uploads(page))[0].body;
  assert.equal(first.confirm_consumed, true); assert.equal(first.estimate_visible_portion, true); assert.equal(first.note, 'Half the rice');
  assert.equal(first.photo_time_basis, 'file_last_modified'); assert.equal(first.consumed_at, first.photo_taken_at);
  assert.equal(await page.evaluate(() => window.photoFixture.persistedBeforeUpload), true);
  assert.equal((await page.evaluate(() => window.photoFixture.drafts())).length, 0);
  await page.getByText('Calories unknown', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1280, height: 900 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(normal.errors, []); await normal.context.close();
  console.log('PASS: auto full-portion logging, immutable durable request before upload, true file-time basis, note, readback-before-success and unknown nutrition at phone/desktop widths');

  {
    const test = await open('?receipt'), p=test.page;
    await mode(p,'receipt'); await choose(p);
    await p.getByText('This photo shows a receipt. No calories added.').waitFor();
    assert.equal(await p.getByRole('button',{name:'Retry unsent estimate'}).count(),0);
    await p.getByRole('button',{name:'Send to Receipts'}).click();
    await p.getByText('Receipt photo saved to your account.').waitFor();
    const calls=await p.evaluate(()=>window.photoFixture.requests);
    const original=calls.find(row=>row.route.endsWith('/food/photo/analyze')).body;
    const receiptWrites=calls.filter(row=>row.route.endsWith('/receipts/photo'));
    assert.equal(receiptWrites.length,1);
    assert.deepEqual(receiptWrites[0].body,{request_id:original.request_id,image:original.image});
    assert.equal(await p.evaluate(()=>window.photoFixture.savedCallbacks),0);
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: receipt-only decision preserves exact photo bytes and key in Receipts, with no retry or meal save.');
  }

  {
    const test=await open(), p=test.page;
    await mode(p,'corrected'); await choose(p);
    await p.getByText('Filed as a receipt. No meal counted.',{exact:false}).waitFor();
    assert.match(await p.getByRole('link',{name:'Open receipt'}).getAttribute('href'),/receipt=receipt_d{32}/);
    assert.equal(await p.evaluate(()=>window.photoFixture.drafts().then(rows=>rows.length)),0);
    assert.equal(await p.evaluate(()=>window.photoFixture.savedCallbacks),0);
    assert.equal(await p.evaluate(()=>window.photoFixture.requests.filter(r=>r.body.action==='receipt_get').length),1);
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: historical corrected meal validates the owned receipt before clearing the pending meal draft.');
  }

  for (const failure of ['lost', 'beforeUpload']) {
    const test = await open(), p = test.page; await mode(p, failure); await choose(p); await p.getByRole('alert').waitFor();
    const original = (await uploads(p))[0].body;
    await p.reload(); await resume(p);
    if (failure === 'beforeUpload') { await p.getByRole('button', { name: 'Retry same upload', exact: true }).click(); }
    await saved(p);
    const requests = await uploads(p); // Reload clears mock history, but IndexedDB retains immutable intent.
    if (failure === 'beforeUpload') { assert.deepEqual(requests[0].body, original); }
    else assert.equal(requests.length, 0);
    assert.deepEqual(test.errors, []); await test.context.close();
  }
  console.log('PASS: reload keeps originals behind explicit resume; lost accepted upload is not resubmitted; absent request retries the exact durable payload');

  for (const separate of [false,true]) {
    const test = await open(), p=test.page;
    await mode(p,'existing'); await choose(p);
    await p.getByText('Photo of a meal you already logged?').waitFor();
    assert.equal((await uploads(p)).length,0);
    if (separate) {
      await p.getByRole('button',{name:'Log as a new meal'}).click();
      await saved(p);
      assert.equal((await uploads(p))[0].body.attach_to_meal_id,undefined);
      assert.equal((await uploads(p))[0].body.meal_kind,undefined);
    } else {
      await holdOldRead(p,'meal_'+'1'.repeat(32));
      await p.getByRole('button',{name:/Attach to Two slices/}).click();
      await p.getByRole('heading',{name:'Photo attached to your logged meal'}).waitFor();
      await releaseOldRead(p);
      assert.equal((await uploads(p)).length,1);
      assert.equal((await uploads(p))[0].body.attach_to_meal_id,'meal_'+'1'.repeat(32));
      assert.equal((await uploads(p))[0].body.meal_kind,undefined);
      assert.equal(await p.evaluate(()=>window.photoFixture.savedCallbacks),1);
      assert.equal((await p.evaluate(()=>window.photoFixture.drafts())).length,0);
    }
    assert.deepEqual(test.errors,[]); await test.context.close();
  }
  console.log('PASS: a photo after a described meal only attaches or logs another meal after the owner chooses.');

  for (const decision of ['course', 'new', 'stale', 'lost']) {
    const test = await open(), p = test.page;
    await mode(p, decision === 'stale' ? 'courseStale' : 'course');
    await choose(p);
    await p.getByText('Part of the same meal?', { exact: true }).waitFor();
    assert.equal((await uploads(p)).length, 0, 'no upload before the choice');
    const [draft] = await p.evaluate(() => window.photoFixture.choices());
    if (decision === 'course') {
      await p.keyboard.press('Escape');
      const resumePhoto = p.getByRole('button',{name:/Review unsent meal photo/});
      await resumePhoto.waitFor();
      assert.ok(await resumePhoto.evaluate(el => el === document.activeElement));
      assert.equal((await uploads(p)).length,0);
      await resumePhoto.click();
      await p.getByText('Part of the same meal?', { exact: true }).waitFor();
      assert.equal((await uploads(p)).length,0);
    }
    if (decision === 'new') {
      await p.evaluate(() => window.photoFixture.switchOwner('B'));
      assert.equal((await p.evaluate(() => window.photoFixture.choices())).length, 0);
      assert.equal(await p.getByText('Part of the same meal?', { exact: true }).count(), 0);
      await p.evaluate(() => window.photoFixture.switchOwner('A'));
      await p.getByRole('button', { name: /Review unsent meal photo/ }).click();
      await p.getByRole('button', { name: 'Log as a new meal', exact: true }).click();
      await saved(p);
      assert.deepEqual((await uploads(p)).map(row => row.body), [draft]);
    } else {
      if (decision === 'lost') await mode(p, 'lost');
      await p.getByRole('button', { name: 'Add as another course', exact: true }).click();
      const selected = { ...draft, same_meal_as: 'meal_' + '7'.repeat(32) };
      if (decision === 'stale') {
        await p.getByText('The previous photo changed. Choose where to log your saved photo.').waitFor();
        await p.getByRole('button', { name: 'Log as a new meal', exact: true }).click();
        await saved(p);
        assert.deepEqual((await uploads(p)).map(row => row.body), [selected, draft]);
      } else {
        if (decision === 'lost') {
          await p.getByRole('alert').waitFor();
          assert.deepEqual((await uploads(p)).map(row => row.body), [selected]);
          await p.reload();
          await resume(p);
          assert.equal((await uploads(p)).length, 0, 'an accepted course is recovered by status alone');
        }
        await p.getByRole('heading', { name: 'Course added to the same meal', exact: true }).waitFor();
        if (decision !== 'lost') assert.deepEqual((await uploads(p)).map(row => row.body), [selected]);
      }
    }
    assert.equal(await p.evaluate(() => window.photoFixture.savedCallbacks), 1);
    assert.deepEqual(test.errors, []);
    await test.context.close();
  }
  console.log('PASS: another course versus new meal, account-switched draft recovery, stale choice recovery and no replay of a committed course.');

  // Shutter/picker -> confirmation -> nearby-meal lookup. Leaving between these
  // steps must preserve one account-owned capture without starting an estimate.
  for (const interrupted of ['during lookup', 'at choice', 'discard']) {
    const test = await open(), p = test.page;
    await mode(p, interrupted === 'during lookup' ? 'holdHistory' : 'existing');
    await p.getByRole('button',{name:'Take meal photo',exact:true}).click();
    await choose(p, p.getByLabel('Choose meal photo from library'));
    await p.getByRole('button',{name:'Continue now'}).click();
    if (interrupted === 'during lookup') await p.waitForFunction(() => window.photoFixture.held === 'history');
    else await p.getByText('Photo of a meal you already logged?').waitFor();
    const [original] = await p.evaluate(() => window.photoFixture.choices());
    assert.ok(original?.image && original.request_id);
    assert.equal((await uploads(p)).length,0);
    await p.reload();
    const review = p.getByRole('button',{name:/Review unsent meal photo/});
    await review.waitFor();
    await p.evaluate(() => window.photoFixture.switchOwner('B'));
    await p.getByRole('button',{name:'Take meal photo',exact:true}).waitFor();
    assert.equal((await p.evaluate(() => window.photoFixture.choices())).length,0);
    assert.equal(await review.count(),0);
    await p.evaluate(() => window.photoFixture.switchOwner('A'));
    await review.waitFor();
    if (interrupted === 'during lookup') await mode(p,'existing');
    await review.click();
    assert.equal((await uploads(p)).length,0,'reviewing the draft must not post a meal');
    if (interrupted === 'during lookup') {
      await p.getByRole('button',{name:/Attach to Two slices/}).click();
      await p.getByRole('heading',{name:'Photo attached to your logged meal'}).waitFor();
      assert.deepEqual((await uploads(p)).map(row=>row.body),[{...original,attach_to_meal_id:'meal_'+'1'.repeat(32)}]);
    } else if (interrupted === 'discard') {
      await p.getByRole('button',{name:'Discard this draft'}).click();
      await p.waitForFunction(async () => (await window.photoFixture.choices()).length === 0);
      assert.equal((await uploads(p)).length, 0);
    } else {
      await p.getByText('Ready to log this saved photo?').waitFor();
      await p.getByRole('button',{name:'Log as a new meal'}).click();
      await saved(p);
      assert.deepEqual((await uploads(p)).map(row=>row.body),[original]);
    }
    assert.equal((await p.evaluate(() => window.photoFixture.choices())).length,0);
    assert.deepEqual(test.errors,[]); await test.context.close();
  }
  console.log('PASS: camera capture recovers across reload during lookup and before decision; owner-only, original bytes/time/key, one explicit save.');

  const uncertain = await open(), u = uncertain.page; await mode(u, 'uncertain'); await choose(u);
  await u.getByText('The estimate outcome is uncertain.', { exact: false }).waitFor();
  await u.getByRole('button', { name: 'Check saved photo', exact: true }).click();
  assert.equal((await uploads(u)).length, 1); assert.equal(await u.getByRole('button', { name: 'Retry unsent estimate', exact: true }).count(), 0);
  await u.evaluate(() => window.photoFixture.switchOwner('B'));
  await u.getByRole('button', { name: 'Take meal photo', exact: true }).waitFor();
  assert.equal(await u.getByAltText('Selected meal photo').count(), 0);
  assert.equal((await u.evaluate(() => window.photoFixture.drafts())).length, 0);
  await u.evaluate(() => window.photoFixture.switchOwner('A')); await resume(u);
  await u.getByText('The estimate outcome is uncertain.', { exact: false }).waitFor();
  assert.equal((await uploads(u)).length, 1); assert.deepEqual(uncertain.errors, []); await uncertain.context.close();
  console.log('PASS: uncertain attempts are poll-only and account switches isolate local originals and recovery');

  const retry = await open(), r = retry.page; await mode(r, 'failed'); await choose(r);
  await r.getByRole('button', { name: 'Retry unsent estimate', exact: true }).click(); await saved(r);
  assert.equal((await uploads(r)).length, 1);
  const state = await r.evaluate(() => window.photoFixture.requests);
  assert.equal(state.find(row => row.body.action === 'food_photo_retry').body.request_id, state.find(row => row.route.endsWith('/food/photo/analyze')).body.request_id);
  assert.deepEqual(retry.errors, []); await retry.context.close();
  console.log('PASS: explicit retry uses the same existing request and never uploads a fresh paid intent');

  const wrong = await open(), w = wrong.page; await mode(w, 'wrongReceipt'); await choose(w); await w.getByRole('alert').waitFor();
  assert.equal(await w.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).count(), 0);
  assert.equal(await w.evaluate(() => window.photoFixture.savedCallbacks), 0);
  await w.getByRole('button', { name: 'Check saved photo', exact: true }).click(); await saved(w);
  assert.equal((await uploads(w)).length, 1); assert.deepEqual(wrong.errors, []); await wrong.context.close();

  const late = await open(), l = late.page; await mode(l, 'holdUpload'); await choose(l);
  // The recorded HTTP request can appear before the mock server's durable commit.
  await l.waitForFunction(() => window.photoFixture.held === 'upload');
  await l.evaluate(() => window.photoFixture.switchOwner('B'));
  await l.getByRole('button', { name: 'Take meal photo', exact: true }).waitFor();
  await l.evaluate(() => window.photoFixture.release());
  await l.waitForFunction(() => window.photoFixture.held === null);
  assert.equal(await l.getByAltText('Selected meal photo').count(), 0);
  assert.equal(await l.evaluate(() => window.photoFixture.savedCallbacks), 0);
  await l.evaluate(() => window.photoFixture.switchOwner('A')); await resume(l); await saved(l);
  assert.equal((await uploads(l)).length, 1); assert.deepEqual(late.errors, []); await late.context.close();
  console.log('PASS: mismatched receipts never confirm a meal; late upload responses are discarded after an account switch');

  const background = await open(), b = background.page; await choose(b);
  await b.getByRole('button', { name: 'Keep this request and log another photo', exact: true }).click();
  await b.waitForFunction(() => window.photoFixture.savedCallbacks === 1);
  assert.equal((await b.evaluate(() => window.photoFixture.drafts())).length, 0);
  assert.equal((await uploads(b)).length, 1);
  assert.equal(await b.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).count(), 0);
  assert.deepEqual(background.errors, []); await background.context.close();
  console.log('PASS: starting the next photo does not strand earlier completed saves or trigger another estimate');


  }
  }
} catch (error) {
  const page = browser.contexts().at(-1)?.pages().at(-1);
  if (page && !page.isClosed()) console.error('Synthetic fixture:', (await page.locator('body').innerText()).slice(-4000));
  throw error;
} finally { await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
