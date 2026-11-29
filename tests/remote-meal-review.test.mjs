// Open the real Food route with synthetic connector drafts and an isolated account.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(),'cupcake-remote-meal-'));
const server = await createServer({cacheDir,envDir:false,define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  plugins:[{name:'synthetic-account',configureServer(s){s.middlewares.use((req,_res,next)=>{
    if(req.url?.split('?')[0]==='/cupcake/account') req.url='/tests/account-browser-preview.html'; next();
  });}}],server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try {
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const ids={known:'00000000-0000-4000-8000-000000000001', missing:'00000000-0000-4000-8000-000000000002', expired:'00000000-0000-4000-8000-000000000003', reported:'00000000-0000-4000-8000-000000000004'};
  await page.addInitScript(ids=>{
    localStorage.setItem('synthetic-account-server','acc_synthetic_a');
    window.requests=[];
    window.syntheticReceiptNavigation=(owner,body)=>{
      if(!body.action.startsWith('recap_meal_') && !body.action.startsWith('food_description_')) return;
      window.requests.push(body);
      const id=body.requestId;
      const when='2026-09-22T12:30:00Z';
      const draft={requestId:id,consumedAt:when,description:'Half a synthetic plum with yogurt',total:[ids.known,ids.reported].includes(id)?{calories:123,protein_g:17}:{},status:'pending'};
      const key='synthetic-draft:'+id, already=JSON.parse(sessionStorage.getItem(key)||'null');
      if(body.action==='recap_meal_draft_get'){
        if (owner!=='acc_synthetic_a' || !Object.values(ids).includes(id)) throw Error('not found');
        return {draft:already || {...draft,status:id===ids.expired?'expired':'pending'}};
      }
      if(body.action==='food_description_estimate') return {request:{request_id:body.request_id,status:'completed'},estimate:{total:{calories:190,protein_g:9}}};
      if(body.action==='recap_meal_draft_save'){
        const saved=already||{...draft,mealId:'meal_synthetic_'+id,description:body.description,status:'saved'};
        sessionStorage.setItem(key,JSON.stringify(saved));
        if(id===ids.missing && !already) throw Error('synthetic lost acknowledgement');
        return {draft:saved,mealId:saved.mealId};
      }
    };
  },ids);
  const open=id=>page.goto(origin+'/cupcake/account?tab=snap&mealDraft='+id);
  const dialog=page.getByRole('dialog',{name:'Review meal'});
  const calls=action=>page.evaluate(a=>window.requests.filter(x=>x.action===a),action);
  await open(ids.missing);
  await dialog.getByText('Half a synthetic plum with yogurt').waitFor();
  assert.equal((await calls('food_description_estimate')).length,0);
  assert.equal(await dialog.getByRole('button',{name:'Save meal',exact:true}).count(),1);
  await dialog.getByRole('button',{name:'Save meal'}).click();
  await dialog.getByRole('button',{name:'Check meal save'}).click();
  await dialog.getByText('This meal is saved in Food.').waitFor();
  const attempts=await calls('recap_meal_draft_save');
  assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);
  assert.equal(attempts[0].requestId,ids.missing);
  assert.equal(attempts[0].autoApplyEstimate,true);assert.equal((await calls('food_description_estimate')).length,0);
  assert.ok(attempts[0].descriptionEstimateId);assert.ok(!('generateIllustration' in attempts[0]));
  assert.deepEqual([...new URL(page.url()).searchParams.keys()],['tab','mealDraft']);
  await page.reload();await dialog.getByText('This meal is saved in Food.').waitFor();
  assert.equal((await calls('recap_meal_draft_save')).length,0);

  await open(ids.known);
  await dialog.getByText('123 kcal · Provided').waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Save meal'}).count(),1);
  await dialog.getByRole('button',{name:'Edit description'}).click();
  await dialog.getByRole('textbox',{name:'Food and portion'}).fill('One synthetic peach with oats');
  await dialog.getByRole('button',{name:'Estimate again'}).click();
  await dialog.getByText('190 kcal · Estimated').waitFor();
  await dialog.getByText('9 g protein').waitFor();
  await dialog.getByRole('button',{name:'Save meal'}).click();
  await dialog.getByText('This meal is saved in Food.').waitFor();
  const [edited]=await calls('recap_meal_draft_save');assert.equal(edited.description,'One synthetic peach with oats');
  assert.ok(edited.descriptionEstimateId);assert.ok(!('total' in edited));
  await open(ids.expired);await dialog.getByText('This meal draft has expired.').waitFor();
  assert.equal(await dialog.getByRole('button',{name:/Save/}).count(),0);
  await dialog.getByRole('button',{name:'Close meal review'}).click();assert.ok(!new URL(page.url()).searchParams.has('mealDraft'));
  await open(ids.reported);await dialog.getByText('123 kcal · Provided').waitFor();
  await dialog.getByRole('button',{name:'Save meal'}).click();await dialog.getByText('This meal is saved in Food.').waitFor();
  const [reported]=await calls('recap_meal_draft_save');assert.ok(!('descriptionEstimateId' in reported));assert.equal((await calls('food_description_estimate')).length,0);
  await open('00000000-0000-4000-8000-000000000005');await dialog.getByText(/couldn’t be opened in this account/).waitFor();
  assert.equal(await dialog.getByRole('button',{name:/Save/}).count(),0);assert.equal((await calls('recap_meal_draft_save')).length,0);
  await open('bad-id');await page.getByRole('tab',{name:'Food log'}).waitFor();assert.equal((await calls('recap_meal_draft_get')).length,0);
  console.log('PASS: signed-in Food review, zero-cost open, reported amounts, edits, one-tap estimate binding, idempotent Save recovery, saved/expired reopen, opaque URL, close and invalid link.');
} finally {await browser?.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
