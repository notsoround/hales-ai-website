// Actual ordinary account page and local AccountHTTP/QuickChat/ManualMeal.
// Fake provider response and saved spoken transcript; zero external networking.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir,homedir} from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import {createServer} from 'vite';
import {openAccountSettings} from './account-menu-navigation.mjs';
const out=process.env.VOICE_SAVE_OUT||mkdtempSync(path.join(tmpdir(),'voice-save-local-'));
const backend=process.env.CUPCAKE_BACKEND_SOURCE||path.join(homedir(),'voice-vault-assistant-meal-readback','build');
const child=spawn('python3',['-B','tests/assistant-save-local.py','--backend-source',backend,'--output',out],{stdio:['pipe','pipe','pipe']});
let diagnostics='';child.stderr.on('data',data=>{diagnostics+=data;});
const ready=new Promise((resolve,reject)=>{readline.createInterface({input:child.stdout}).once('line',line=>resolve(JSON.parse(line)));child.once('exit',code=>{if(code)reject(Error('Local fixture failed: '+diagnostics.slice(-500)));});});
const {fixtureFile}=await ready,fixture=JSON.parse(readFileSync(fixtureFile,'utf8'));
const server=await createServer({cacheDir:path.join(out,'vite-cache'),define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},server:{host:'127.0.0.1',port:0,hmr:false,watch:null,fs:{allow:[process.cwd(),realpathSync('node_modules')]}}});
await server.listen();const local=`http://127.0.0.1:${server.httpServer.address().port}`;
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
const requests=[],blocked=[],errors=[];let loseBegin=true,closing=false;
// Vite's client can open a socket on the simulated public origin even with
// HMR disabled. Keep the fixture local through both page loads.
await context.routeWebSocket('**/*',()=>{});
await context.route('**/*',async route=>{
 const request=route.request(),url=new URL(request.url());try{
 if(url.origin==='https://hales.ai'&&request.method()==='GET'){
  // Retry ECONNRESET only for static modules on the loopback Vite server.
  // Never retry the intentionally interrupted account request.
  const response=await route.fetch({url:local+url.pathname+url.search,maxRetries:2,maxRedirects:0});
  if(response.status()>=400)errors.push('Static response '+response.status()+': '+url.pathname);
  return route.fulfill({response});
 }
 if(url.origin==='https://automate.hales.ai'&&url.pathname.startsWith('/api/account/')){
  const body=request.postData()?JSON.parse(request.postData()):null;
  requests.push({route:url.pathname,body});
  const response=await route.fetch({url:fixture.baseUrl+url.pathname+url.search});
  if(body?.action==='quick_chat_begin'&&loseBegin){loseBegin=false;return route.abort('failed');}
  return route.fulfill({response});
 }
 blocked.push(url.origin);return route.abort();
 }catch(error){if(!closing)errors.push('Local proxy failed: '+url.pathname);await route.abort().catch(()=>{});}
});
const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',error=>errors.push(error.message));
const count=action=>requests.filter(item=>item.body?.action===action).length;
try{
 await page.goto('https://hales.ai/cupcake/account?tab=feed');
 await page.getByLabel('Email',{exact:true}).fill(fixture.email);await page.getByLabel('Password',{exact:true}).fill(fixture.password);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 const settings=await openAccountSettings(page);
 const labs=settings.locator('.cc-settings-group').filter({has:page.getByText('Labs',{exact:true})});
 if(await labs.getAttribute('open')===null)await labs.locator('summary').first().click();
 await settings.getByRole('switch',{name:'Save cards from voice and phone calls',exact:true}).check();
 await settings.getByRole('button',{name:'Close settings',exact:true}).click();
 async function chooseMenu(name){
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  await page.getByRole('region',{name:'Cupcake menu',exact:true}).getByRole('button',{name,exact:true}).click();
 }
 await chooseMenu('Voice history');
 const panel=page.getByRole('region',{name:'Saved voice conversations',exact:true});
 await panel.getByRole('button',{name:'Open saved conversation',exact:true}).click();
 await panel.getByText(/I ate synthetic oats/).waitFor();
 assert.equal(count('food_manual_log'),0,'speech and opening a saved talk do not log anything');
 await panel.getByRole('button',{name:'Review with AI',exact:true}).click();
 await panel.getByText(/saved cards request could not be confirmed/).waitFor();
 assert.equal(count('quick_chat_begin'),1);
 await page.reload();
 await panel.getByRole('button',{name:'Open saved conversation',exact:true}).click();
 const suggestions=panel.getByRole('region',{name:'Suggested changes',exact:true});
 await suggestions.waitFor();
 assert.equal(count('quick_chat_begin'),1,'reload recovers the same saved reply without another paid begin');
 assert.equal(count('food_manual_log'),0,'cards still require a Save tap');
 const save=suggestions.getByRole('button',{name:'Save meal',exact:true});
 await save.click();await suggestions.getByRole('status').getByText(/food log/).waitFor();
 assert.equal(count('food_manual_log'),1);
 await page.screenshot({path:path.join(out,'voice-confirmed.png'),fullPage:true});
 // Use the normal Food route, avoiding the camera shortcut on the center tab.
 await chooseMenu('Food log');
 const food=page.getByRole('region',{name:'Food calendar',exact:true});
 await food.getByText('Synthetic oats',{exact:true}).first().waitFor();
 await page.screenshot({path:path.join(out,'food-one-meal.png'),fullPage:true});
 assert.equal(count('food_manual_log'),1);
 assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
 const recoveryChecks=await page.evaluate(async()=>{
  const {VoiceCardRecovery}=await import('/src/components/cupcake/voiceCardRecovery.ts');
  const sent=[];let thread=null,lose=true,factoryCalls=0;
  const request=async body=>{
   sent.push(structuredClone(body));
   if(body.action==='quick_chat_create')thread??={id:body.threadId,turns:[]};
   if(body.action==='quick_chat_begin'){
    if(lose){lose=false;throw Error('Synthetic request lost before server acknowledgement');}
    thread.turns=[{id:body.turnId,text:body.text,status:'queued'}];
   }return {thread:structuredClone(thread)};
  };
  const first=new VoiceCardRecovery('synthetic-recovery-only',request);
  let rejected=false;try{await first.ask(async()=>{factoryCalls++;return 'Exact synthetic snapshot and spoken request';});}catch{rejected=true;}
  const reopened=new VoiceCardRecovery('synthetic-recovery-only',request);
  const empty=await reopened.load();
  await reopened.ask(async()=>{throw Error('A recovered request must not reread changed app data');});
  await reopened.ask(async()=>{throw Error('Queued requests must not dispatch again');});
  const begins=sent.filter(body=>body.action==='quick_chat_begin');
  const stable=begins.length===2&&JSON.stringify(begins[0])===JSON.stringify(begins[1]);
  const original=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('Synthetic full storage');};
  let denied=false,requests=0;
  try{await new VoiceCardRecovery('synthetic-storage-denied',async()=>{requests++;throw Error('Unexpected dispatch');}).ask(async()=> 'text');}catch{denied=true;}
  finally{Storage.prototype.setItem=original;}
  let release,scopeRequests=0;
  const scoped=new VoiceCardRecovery('synthetic-account-switch',async body=>{scopeRequests++;return {thread:{id:body.threadId,turns:[]}};});
  const pending=scoped.ask(()=>new Promise(resolve=>{release=resolve;}));
  await new Promise(resolve=>setTimeout(resolve,0));
  const {invalidateSession}=await import('/src/components/cupcake/accountSession.ts');
  invalidateSession('Synthetic account boundary test',false);release('Discarded synthetic request');
  let accountSwitchDenied=false;try{await pending;}catch{accountSwitchDenied=true;}
  return {rejected,emptyThreadRecovered:empty.turns.length===0,stable,factoryCalls,denied,noDispatchWithoutDurableIds:requests===0,
   accountSwitchDenied,noBeginAfterAccountSwitch:scopeRequests===1};
 });
 assert.deepEqual(recoveryChecks,{rejected:true,emptyThreadRecovered:true,stable:true,factoryCalls:1,denied:true,noDispatchWithoutDurableIds:true,
  accountSwitchDenied:true,noBeginAfterAccountSwitch:true});
 writeFileSync(path.join(out,'browser-receipt.json'),JSON.stringify({synthetic:true,normalEntry:true,
  beginRequests:count('quick_chat_begin'),manualLogRequests:1,visibleInFood:true,recoveryChecks,externalRequests:blocked,errors},null,2));
}catch(error){
 await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});
 writeFileSync(path.join(out,'failure.txt'),[String(error),...errors,await page.locator('body').innerText()].join('\n'));
 console.error('Synthetic test evidence:',out,diagnostics.slice(-2000));throw error;
}finally{
 closing=true;
 await browser.close();await server.close();child.stdin.write('stop\n');
 await new Promise(resolve=>child.once('exit',resolve));
}
const final=JSON.parse(readFileSync(path.join(out,'backend-final.json'),'utf8'));
assert.equal(final.providerCalls,1);assert.equal(final.completedAttempts,1);assert.equal(final.meals.length,1);
assert.equal(final.meals[0].body.total.calories,321);
console.log(JSON.stringify({pass:true,synthetic:true,normalAccountToFood:true,providerCalls:1,savedMeals:1,output:out}));
