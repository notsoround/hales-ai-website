// Real Gate and native health components; fictional, isolated browser responses only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir,tmpdir} from 'node:os';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import path from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url),pw=require(process.env.PLAYWRIGHT_MODULE||path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir=mkdtempSync(path.join(tmpdir(),'cupcake-native-health-'));
const server=await createServer({cacheDir,plugins:[{name:'synthetic-native-health',configureServer(s){s.middlewares.use((req,_res,next)=>{if(req.url?.split('?')[0]==='/cupcake/account')req.url=req.url.includes('actual_settings=1')?'/tests/account-browser-preview.html':'/tests/native-health-preview.html';next();});}}],define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}}});
await server.listen();const base=`http://127.0.0.1:${server.httpServer.address().port}`;
const request={client_id:'cupcake-android-health-preview-v1',redirect_uri:'ai.hales.cupcake.health.preview:/health/callback',installation_id:'00000000-0000-4000-8000-000000000123',epoch:'1',state:'S'.repeat(43),code_challenge:'H'.repeat(43),code_challenge_method:'S256',types:'sleep,heart_rate,steps'};
const link=(body=request,query='native_health_connect=1')=>base+'/cupcake/account?'+query+'#'+new URLSearchParams(body);
let checks=0;
async function open(browser,url=link(),signedIn=true){const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());if(signedIn)await context.addInitScript(()=>sessionStorage.setItem('synthetic-native-signed-in','1'));const page=await context.newPage();page.setDefaultTimeout(9000);await page.goto(url);return{context,page};}
const count=(p,route)=>p.evaluate(route=>window.nativeFixture.requests.filter(r=>r.route==='native/health/'+route).length,route);
const allow=p=>p.getByRole('button',{name:'Allow selected health uploads',exact:true});
async function permissions(page){await page.getByText('Mobile app connections',{exact:true}).click();await page.getByText('Health uploads',{exact:true}).click();}
try{for(const engine of ['chromium','webkit']){const browser=await pw[engine].launch({headless:true});try{
  const {context,page:p}=await open(browser,link(),false);
  await p.getByRole('status').filter({hasText:'Sign in to choose which health types'}).waitFor();assert.equal(new URL(p.url()).hash,'');await p.reload();
  await p.getByLabel('Email',{exact:true}).fill('client@example.invalid');await p.getByLabel('Password',{exact:true}).fill('Synthetic password only');await p.getByRole('button',{name:'Sign in',exact:true}).click();
  await p.getByRole('heading',{name:'Allow health uploads',exact:true}).waitFor();assert.equal(await count(p,'authorize'),0);assert.equal(await allow(p).isDisabled(),true);
  for(const box of await p.getByRole('checkbox').all())assert.equal(await box.isChecked(),false);
  for(const width of [320,390,1280]){await p.setViewportSize({width,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
  await p.getByLabel('Sleep sessions',{exact:true}).check();await allow(p).click();await p.getByRole('link',{name:'Return to Android app',exact:true}).waitFor();
  const sent=await p.evaluate(()=>window.nativeFixture.requests.find(r=>r.route==='native/health/authorize'));
  assert.deepEqual(sent.body,{...request,epoch:1,types:['sleep']});assert.equal(sent.headers['x-cupcake-account-context'],'acc_native_test_a');assert.equal(sent.headers['x-cupcake-key'],undefined);
  const target=new URL(await p.getByRole('link',{name:'Return to Android app'}).getAttribute('href'));assert.equal(target.pathname,'/health/callback');assert.equal(target.searchParams.get('code'),'nhc_'+'C'.repeat(43));assert.equal(target.searchParams.get('state'),request.state);assert.equal(target.searchParams.size,2);
  const stored=await p.evaluate(()=>JSON.stringify({...sessionStorage,...localStorage}));for(const secret of ['nhc_','nhw_','code_verifier','native-batch','native-receipt'])assert.equal(stored.includes(secret),false);
  assert.equal(await count(p,'authorize'),1);await p.getByRole('button',{name:'Stay on the web',exact:true}).click();await p.getByRole('heading',{name:'Web account: Synthetic Client'}).waitFor();assert.equal(new URL(p.url()).searchParams.has('native_health_connect'),false);assert.equal(await p.evaluate(()=>sessionStorage.getItem('cupcake-native-health-request-v1')),null);await context.close();checks++;
  for(const mode of ['health-lost','health-wrong-uri']){const item=await open(browser);await item.page.getByLabel('Step records',{exact:true}).check();await item.page.evaluate(mode=>{window.nativeFixture.mode=mode;},mode);await allow(item.page).click();await item.page.getByRole('alert').filter({hasText:'Health upload permission was not confirmed'}).waitFor();assert.equal(await allow(item.page).isDisabled(),true);assert.equal(await item.page.getByRole('link',{name:'Return to Android app'}).count(),0);assert.equal(await count(item.page,'authorize'),1);await item.context.close();checks++;}
  const foreign=await open(browser);await foreign.page.getByLabel('Sleep sessions',{exact:true}).check();await foreign.page.evaluate(()=>{window.nativeFixture.wrongOwner=true;});await allow(foreign.page).click();await foreign.page.getByRole('heading',{name:/^Sign in to /}).waitFor();assert.equal(await foreign.page.getByRole('link',{name:'Return to Android app'}).count(),0);await foreign.context.close();checks++;
  const play = {...request,client_id:'cupcake-android-play-v1',redirect_uri:'ai.hales.cupcake:/health/callback'};
  const profile = {...play,redirect_uri:'ai.hales.cupcake:/oauth/callback'};
  delete profile.types; delete profile.epoch;
  {
    const item=await open(browser,link(profile,'native_connect=1'));
    await item.page.getByRole('button',{name:'Connect Android app'}).click();
    const callback=new URL(await item.page.getByRole('link',{name:'Return to Android app'}).getAttribute('href'));
    assert.equal(callback.protocol+callback.pathname,profile.redirect_uri);
    await item.context.close();checks++;
  }
  for(const payload of [request,play]) {
    const item=await open(browser,link({...payload,types:'steps,weight'})), page=item.page;
    const weight=page.getByLabel('Weight readings',{exact:true});
    assert.equal(await weight.isChecked(),false);
    assert.equal(await page.getByLabel('Step records',{exact:true}).isChecked(),false);
    assert.equal(await page.getByText(/separately turn on automatic steps/).count(),payload === play ? 1 : 0);
    await weight.check();await allow(page).click();
    const target=new URL(await page.getByRole('link',{name:'Return to Android app'}).getAttribute('href'));
    assert.equal(target.protocol+target.pathname,payload.redirect_uri);
    const approved=await page.evaluate(()=>window.nativeFixture.requests.filter(r=>r.route==='native/health/authorize').map(r=>r.body.types));
    assert.deepEqual(approved,[['weight']]);
    await item.context.close();checks++;
  }
  for (const includeSteps of [false,true]) {
    const item=await open(browser,link({...play,types:includeSteps?'steps':'sleep'})), page=item.page;
    await page.setViewportSize({width:320,height:650});
    const option=page.getByLabel(includeSteps?'Step records':'Sleep sessions',{exact:true});
    assert.equal(await option.isChecked(),false);
    assert.equal(await page.getByText(/up to 30 days.*closed.*separately turn on automatic steps.*Other records stay manual/).count(),includeSteps?1:0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await option.check();
    assert.equal(await count(page,'authorize'),0);
    await allow(page).click();
    await page.getByRole('link',{name:'Return to Android app'}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.nativeFixture.requests.filter(r=>r.route==='native/health/authorize').map(r=>r.body.types)),[[includeSteps?'steps':'sleep']]);
    await item.context.close();checks++;
  }
  for(const bad of [{...play,redirect_uri:request.redirect_uri},{...request,redirect_uri:play.redirect_uri}]){
    const item=await open(browser,link(bad));await item.page.getByRole('alert').filter({hasText:'invalid or expired'}).waitFor();
    assert.equal(await count(item.page,'authorize'),0);await item.context.close();checks++;
  }
  for(const mode of ['only','all','malformed']){
    const item=await open(browser,base+'/cupcake/account?weight='+mode), page=item.page;
    await page.getByRole('button',{name:'Load saved original batch'}).click();
    if(mode==='malformed') await page.getByRole('alert').filter({hasText:'original batch is unavailable'}).waitFor();
    else {
      await page.getByText('Saved original batch (JSON)',{exact:true}).click();
      const saved=JSON.parse(await page.getByLabel('Saved original health batch JSON').innerText());
      assert.equal(saved.types.find(r=>r.type==='weight').records[0].weightKg,74.25);
    }
    await item.context.close();checks++;
  }
  for(const body of [{...request,epoch:'0'},{...request,epoch:'1e0'},{...request,types:'steps,sleep'},{...request,types:'sleep,sleep'},{...request,types:'weight,steps'},{...request,types:'weight,weight'},{...request,types:'invalid'},{...request,redirect_uri:'ai.hales.cupcake.health.preview:/oauth/callback'},{...request,owner_id:'different'}]){const item=await open(browser,link(body));await item.page.getByRole('alert').filter({hasText:'invalid or expired'}).waitFor();assert.equal(await count(item.page,'authorize'),0);await item.context.close();checks++;}
  const mixed=await open(browser,link(request,'native_health_connect=1&native_connect=1'));await mixed.page.getByRole('alert').filter({hasText:'invalid or expired'}).waitFor();assert.equal(new URL(mixed.page.url()).hash,'');await mixed.page.getByRole('button',{name:'Cancel health connection'}).click();await mixed.page.getByRole('heading',{name:'Web account: Synthetic Client'}).waitFor();assert.equal(new URL(mixed.page.url()).searchParams.has('native_connect'),false);await mixed.context.close();checks++;
  const expired=await open(browser);await allow(expired.page).waitFor();await expired.page.evaluate(()=>{const key='cupcake-native-health-request-v1',value=JSON.parse(sessionStorage.getItem(key));value.createdAt-=601000;sessionStorage.setItem(key,JSON.stringify(value));});await expired.page.reload();await expired.page.getByRole('alert').filter({hasText:'invalid or expired'}).waitFor();assert.equal(await count(expired.page,'authorize'),0);await expired.context.close();checks++;
  const slow=await open(browser);await slow.page.clock.install();await slow.page.getByLabel('Sleep sessions',{exact:true}).check();await slow.page.evaluate(()=>{window.nativeFixture.mode='health-hold';});await allow(slow.page).click();await slow.page.getByRole('button',{name:'Confirming permission…'}).waitFor();await slow.page.clock.fastForward(121000);await slow.page.evaluate(()=>window.nativeFixture.release());await slow.page.getByRole('alert').filter({hasText:'not confirmed'}).waitFor();assert.equal(await slow.page.getByRole('link',{name:'Return to Android app'}).count(),0);await slow.context.close();checks++;
  const managed=await open(browser,base+'/cupcake/account');await managed.page.getByRole('heading',{name:'Web account: Synthetic Client'}).waitFor();assert.equal(await count(managed.page,'sync'),0);assert.equal(await count(managed.page,'connections/list'),0);assert.equal(await count(managed.page,'batch'),0);
  const detail=managed.page.getByRole('region',{name:'Saved Android health sync'});await detail.getByText('Source-reported sleep estimate',{exact:true}).waitFor();await detail.getByText('Server received',{exact:true}).waitFor();await detail.getByText('Latest source observation',{exact:true}).waitFor();await detail.getByText('0 source records · Android permission required',{exact:true}).waitFor();await detail.getByRole('button',{name:'Load saved original batch'}).click();await detail.getByText('Saved original batch (JSON)',{exact:true}).click();await detail.getByLabel('Saved original health batch JSON').waitFor();assert.equal(await count(managed.page,'batch'),1);assert.match(await detail.getByLabel('Saved original health batch JSON').innerText(),/test.synthetic.ring/);for(const width of [320,390,1280]){await managed.page.setViewportSize({width,height:844});assert.equal(await managed.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}await managed.page.setViewportSize({width:390,height:844});
  await permissions(managed.page);await managed.page.getByRole('button',{name:'Load upload permissions'}).click();await managed.page.getByRole('button',{name:'Stop health uploads for connection 00000456'}).click();await managed.page.getByRole('status').filter({hasText:'Uploads are stopped for this health connection'}).waitFor();assert.equal(await count(managed.page,'connections/list'),2);await managed.context.close();checks++;
  for(const mode of ['health-lost-revoke','health-unconfirmed-revoke']){const item=await open(browser,base+'/cupcake/account');await permissions(item.page);await item.page.getByRole('button',{name:'Load upload permissions'}).click();await item.page.evaluate(mode=>{window.nativeFixture.mode=mode;},mode);await item.page.getByRole('button',{name:'Stop health uploads for connection 00000456'}).click();await item.page.getByRole('status').filter({hasText:'permission change could not be confirmed'}).waitFor();assert.equal(await item.page.getByText('Uploads are stopped for this health connection',{exact:false}).count(),0);assert.equal(await count(item.page,'connections/revoke'),1);await item.context.close();checks++;}
  const parent=await open(browser,base+'/cupcake/account');await permissions(parent.page);await parent.page.getByRole('button',{name:'Load upload permissions'}).click();await parent.page.getByRole('button',{name:'Stop health uploads for connection 00000456'}).waitFor();await parent.page.getByRole('button',{name:'Load connected apps'}).click();await parent.page.getByRole('button',{name:'Disconnect Android app 00000123'}).click();await parent.page.getByRole('status').filter({hasText:'This app connection is disconnected'}).waitFor();assert.equal(await parent.page.getByRole('button',{name:'Stop health uploads for connection 00000456'}).count(),0);assert.equal(await count(parent.page,'connections/revoke'),0);await parent.context.close();checks++;
  const malformed=await open(browser,base+'/cupcake/account');await permissions(malformed.page);await malformed.page.evaluate(()=>{window.nativeFixture.mode='health-malformed';});await malformed.page.getByRole('button',{name:'Load saved health syncs'}).click();await malformed.page.getByRole('status').filter({hasText:'Saved health syncs are unavailable'}).waitFor();assert.equal(await malformed.page.getByRole('region',{name:'Saved health sync receipts'}).count(),0);await malformed.context.close();checks++;
  for (const mode of ['daily-valid', 'daily-invalid']) {
    const result = await open(browser,base+'/cupcake/account');
    await result.page.evaluate(m=>{window.nativeFixture.mode=m;},mode);
    await result.page.getByRole('button',{name:'Load saved original batch'}).click();
    if (mode === 'daily-invalid') {
      await result.page.getByRole('alert').filter({hasText:'original batch is unavailable'}).waitFor();
      assert.equal(await result.page.getByLabel('Saved original health batch JSON').count(),0);
    } else {
      await result.page.getByText('Saved original batch (JSON)',{exact:true}).click();
      const saved=JSON.parse(await result.page.getByLabel('Saved original health batch JSON').innerText());
      assert.deepEqual(saved.dailySteps,{zone:'America/Chicago',phone:432,ring:null});
    }
    await result.context.close(); checks++;
  }
  const changed=await open(browser,base+'/cupcake/account');await changed.page.evaluate(()=>{window.nativeFixture.mode='health-changed-batch';});await changed.page.getByRole('button',{name:'Load saved original batch'}).click();await changed.page.getByRole('alert').filter({hasText:'saved original batch is unavailable or changed'}).waitFor();assert.equal(await changed.page.getByLabel('Saved original health batch JSON').count(),0);await changed.context.close();checks++;
}finally{await browser.close();}}}finally{await server.close();rmSync(cacheDir,{recursive:true,force:true});}
console.log(`PASS: ${checks} Chromium/WebKit native health cases; consent subset/expiry/ambiguity/owner fences, no secret storage, explicit owned receipt and immutable readback, canonical revoke; all data synthetic`);
