import { openAccountSettings, openAccountChat } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const tab = process.env.CUPCAKE_TEST_MEMBER_PRIVACY === '1';
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-ai-sharing-'));
const server = await createServer({ cacheDir, plugins: [{ name: 'synthetic-ai-sharing-root', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html'; next(); }); } }], define: { [tab?'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY':'import.meta.env.VITE_CUPCAKE_ACCOUNT_AI_CONSENT']: '"true"', 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen(); const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const engine = process.env.PLAYWRIGHT_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch({ headless: true });
const A = 'acc_synthetic_a', B = 'acc_synthetic_b', scope = 'cupcake-ai-sharing-2026-12-18-v1';
const identities = Object.fromEntries([A, B].map(owner => [owner, { account_id: owner, email: `${owner.at(-1)}@example.invalid`, name: 'Synthetic ' + owner.at(-1).toUpperCase() }]));
async function login(page, owner = 'a') { await page.getByLabel('Email', { exact: true }).fill(owner + '@example.invalid'); await page.getByLabel('Password', { exact: true }).fill('Synthetic password 123!'); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await page.getByText('MyCupcake — Synthetic ' + owner.toUpperCase(), { exact: true }).first().waitFor(); }

const errors=[];
const context=await browser.newContext({viewport:{width:360,height:800}});
await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
if(engine===webkit) await context.addInitScript(()=>sessionStorage.setItem('synthetic-legacy-seeded','1'));
const page=await context.newPage();
page.setDefaultTimeout(10000);
page.on('pageerror',e=>errors.push(e.message));
try {
  await page.goto(base+'/cupcake/account');
  await page.getByRole('heading',{name:'Sign in to Cupcake'}).waitFor();
  await page.evaluate(identities=>{
    const fallback=window.fetch;
    const state=window.aiFixture={mode:'ok',actions:[],decisions:[]};
    window.fetch=async(input,init)=>{
      const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);
      if (!url.href.startsWith('https://automate.hales.ai/api/account/')) return fallback(input,init);
      const route=url.pathname.split('/api/account/')[1],body=JSON.parse(String(init?.body||'{}'));
      const identity=identities[localStorage.getItem('synthetic-account-server')];
      const headers=new Headers(init.headers), token=headers.get('X-Cupcake-AI-Grant');
      if (body.action?.startsWith('ai_sharing_')) {
        state.decisions.push({body,owner:headers.get('X-Cupcake-Account-Context'),token,redirect:init.redirect,credentials:init.credentials});
        if (state.mode==='offline') return Response.json({ok:false,error:'unsupported'},{status:503});
        const sharing={scope:body.scope,allowed:body.action==='ai_sharing_grant',notice_version:body.notice_version,request_id:body.request_id};
        if (sharing.allowed) Object.assign(sharing,{expires_at:Math.floor(Date.now()/1000)+1800,grant_token:'ai_'+'x'.repeat(43)});
        if (state.mode==='expired') sharing.expires_at=1;
        if (state.mode==='wrong') sharing.scope='meals';
        if (state.mode==='delay') await new Promise(resolve=>{state.resolve=resolve;});
        return Response.json({ok:true,identity,sharing});
      }
      if (token || ['quick_chat_create','quick_chat_begin','food_manual_log','food_description_estimate','reset_start','receipt_read_start','recording_summary_begin'].includes(body.action) ||
          ['voice/start','voice/scene','food/photo/analyze','recordings/transcribe','recordings/transcription-retry'].includes(route)) {
        state.actions.push({action:body.action||route,token,redirect:init.redirect});
        return Response.json({ok:true,identity});
      }
      return fallback(input,init);
    };
  },identities);
  await login(page);
  await openAccountChat(page);
  const composer=page.getByLabel('Message Cupcake',{exact:true}),send=page.getByRole('button',{name:'Send',exact:true});
  const dialog=page.getByRole('dialog',{name:'Chat and plans'});
  const allow=dialog.getByRole('button',{name:'Allow for this tab'});
  const decline=dialog.getByRole('button',{name:'Keep off'});
  const actionCount=()=>page.evaluate(()=>window.aiFixture.actions.length);
  const mode=value=>page.evaluate(value=>{window.aiFixture.mode=value;},value);
  await composer.fill('Synthetic discussion');
  await send.click();
  await dialog.waitFor();
  assert.match(await dialog.textContent(),/OpenRouter, OpenAI and Exa/);
  assert.match(await dialog.textContent(),/health records/);
  assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await decline.click();
  assert.equal(await composer.inputValue(),'Synthetic discussion');
  assert.equal(await actionCount(),0);
  assert.equal(await page.evaluate(()=>window.aiFixture.decisions.length),0);
  await send.click();
  if(tab) {
    await allow.click();await dialog.waitFor({state:'hidden'});
    assert.equal(await actionCount(),0);
    assert.equal(await page.evaluate(()=>window.aiFixture.decisions.length),0);
  } else {
  for(const failure of ['offline','wrong','expired']) {
    await mode(failure);
    await allow.click();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await actionCount(),0);
  }
  // Declining while a response is in flight cancels local acceptance.
  await mode('delay');await allow.click();
  await page.waitForFunction(()=>!!window.aiFixture.resolve);
  await decline.click();await send.click();await dialog.waitFor();
  await page.evaluate(()=>window.aiFixture.resolve());
  await mode('ok');await allow.click();await dialog.waitFor({state:'hidden'});
  assert.equal(await actionCount(),0,'Never replay a previously declined request');
  const decision=await page.evaluate(()=>window.aiFixture.decisions.at(-1));
  assert.equal(decision.body.scope,'chat');
  assert.deepEqual(Object.keys(decision.body).sort(),['action','notice_version','request_id','scope']);
  assert.equal(decision.body.notice_version,scope);assert.equal(decision.owner,A);
  assert.equal(decision.token,null);assert.equal(decision.redirect,'error');assert.equal(decision.credentials,'include');
  }
  const checks=await page.evaluate(async()=>{
    const s=await import('/src/components/cupcake/accountSession.ts');
    const {AccountRecordingClient}=await import('/src/components/cupcake/accountRecording.ts');
    const {aiSharing}=await import('/src/components/cupcake/accountMode.ts');
    await s.accountData({action:'quick_chat_begin'});
    const audio=new AccountRecordingClient();
    const results=[];
    try {
      for(const fn of [
        ()=>s.accountVoice('start',{}),()=>s.accountVoice('scene',{}),()=>s.accountFoodPhoto({}),
        ()=>s.accountData({action:'food_manual_log',autoApplyEstimate:true}),
        ()=>s.accountData({action:'food_manual_log',generateIllustration:true}),
        ()=>s.accountData({action:'food_description_estimate'}),()=>s.accountData({action:'receipt_read_start'}),
        ()=>audio.request('transcribe',{}),()=>audio.request('transcription-retry',{}),
        ()=>s.accountData({action:'recording_summary_begin'}),()=>s.accountData({action:'reset_start'}),
      ]) {
        try { await fn(); results.push('unexpected success'); }
        catch (e) { results.push(e.message); }
        aiSharing.dismiss();
      }
      await s.accountData({action:'food_manual_log'});
    } finally { audio.dispose(); }
    return {results,actions:window.aiFixture.actions,leaked:JSON.stringify([localStorage,sessionStorage,location.href]).includes('ai_'+'x'.repeat(43))};
  });
  for (const msg of checks.results) assert.match(msg,/Sharing is off|Quick Tip sharing is unavailable/);
  assert.deepEqual(checks.actions,[
    {action:'quick_chat_begin',token:tab?null:'ai_'+'x'.repeat(43),redirect:'error'},
    {action:'food_manual_log',token:null,redirect:'error'}]);
  assert.equal(checks.leaked,false);
  await page.getByRole('button',{name:'Minimize assistant'}).click();
  const settings=await openAccountSettings(page);
  await settings.getByText('AI sharing',{exact:true}).click();
  await mode('offline');
  await settings.getByRole('button',{name:'Turn off Chat and plans'}).click();
  if(!tab) await settings.getByText(/couldn’t confirm withdrawal/).waitFor();
  assert.equal(await page.evaluate(async()=>(await import('/src/components/cupcake/accountMode.ts')).aiSharing.allowed('chat')),false);
  await mode('ok');if (!tab) await settings.getByRole('button',{name:'Retry withdrawal for Chat and plans'}).click();
  await settings.getByRole('button',{name:'Review Chat and plans'}).click();
  await allow.click();await dialog.waitFor({state:'hidden'});
  const after=await page.evaluate(async()=>{
    const s=await import('/src/components/cupcake/accountSession.ts');
    const {aiSharing}=await import('/src/components/cupcake/accountMode.ts');
    const before=aiSharing.allowed('chat');
    const queued=aiSharing.authorize('data',{action:'quick_chat_begin'},'acc_synthetic_a');
    await s.signIn('b@example.invalid','Synthetic password 123!',false);
    let stale=false;
    try { queued(); } catch { stale=true; }
    return {before,after:aiSharing.allowed('chat'),stale};
  });
  assert.deepEqual(after,{before:true,after:false,stale:true});
  const race=await page.evaluate(async()=>{
    const {makeAiSharing}=await import('/src/components/cupcake/accountAiSharing.ts');
    // Synthetic isolated state for timer, foreground and transport races.
    const guard=makeAiSharing();
    const account='acc_synthetic_b';
    guard.reset(account);
    const submit=async body=>({sharing:{...body,allowed:body.action==='ai_sharing_grant',
      expires_at:Math.floor(Date.now()/1000)+60,grant_token:'ai_'+'z'.repeat(43)}});
    guard.review('camera');
    const first=guard.prompt();
    await guard.decide('voice',true,submit);
    guard.review('camera');await guard.decide('camera',true,submit);
    const voice=guard.authorize('voice/start',{},account);
    const camera=guard.authorize('voice/scene',{},account);
    let valid=!!voice() && !!camera();
    await guard.decide('voice',false,submit);
    let blocked=0;
    for (const check of [voice,camera]) try { check(); } catch { blocked++; }
    guard.review('voice');await guard.decide('voice',true,submit);
    guard.review('camera');
    let finishCamera;
    const cameraDecision=guard.decide('camera',true,body=>new Promise(resolve=>{finishCamera=()=>resolve(submit(body));})).then(()=>false,()=>true);
    await guard.decide('voice',false,async()=>{throw Error('offline');}).catch(()=>{});
    guard.review('camera');
    const withdrawalBlocked=guard.withdrawalFailed('voice') && guard.prompt()===null;
    await guard.decide('voice',false,submit);
    guard.review('voice');await guard.decide('voice',true,submit);
    finishCamera();
    const delayedCameraBlocked=await cameraDecision && !guard.allowed('camera');
    guard.review('speech');await guard.decide('speech',true,submit);
    const now=Date.now;
    let expired;
    try { Date.now=()=>now()+90000;guard.recheck();expired=!guard.allowed('speech'); }
    finally { Date.now=now; }
    guard.review('meals');
    let finish;
    const pending=guard.decide('meals',true,body=>new Promise(resolve=>{finish=()=>resolve(submit(body));})).then(()=>false,()=>true);
    guard.dismiss();guard.review('meals');finish();
    const dismissed=await pending;
    return {first,valid,blocked,expired,dismissed,withdrawalBlocked,delayedCameraBlocked,meals:guard.allowed('meals')};
  });
  assert.deepEqual(race,{first:'voice',valid:true,blocked:2,expired:true,dismissed:true,withdrawalBlocked:true,delayedCameraBlocked:true,meals:false});
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),'synthetic per-tab disclosure, fail-closed decisions, opt-out, scope separation, manual save, withdrawal and account isolation');
} catch(error) {
  console.error(errors);
  throw error;
} finally {await browser.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
