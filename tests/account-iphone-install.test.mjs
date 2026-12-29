import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const require=createRequire(import.meta.url);
const {chromium,webkit,devices:profiles}=require(process.env.PLAYWRIGHT_MODULE||path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir=mkdtempSync(path.join(tmpdir(),'cupcake-iphone-vite-'));
const server=await createServer({cacheDir,plugins:[{name:'synthetic-iphone-account-root',configureServer(server){server.middlewares.use((req,_res,next)=>{if(['/cupcake/account','/cupcake/account/'].includes(req.url?.split('?')[0]))req.url='/tests/account-browser-preview.html';next();});}}],
  define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}}});
await server.listen();
const base=`http://127.0.0.1:${server.httpServer.address().port}`;
const browser=await (process.env.PLAYWRIGHT_BROWSER==='webkit'?webkit:chromium).launch({headless:true});
const requests=[],outside=[],logs=[],issued=[],devices=[],attempts=new Map();
const UPLOAD='https://automate.hales.ai/api/health-auto-export';
const COVERAGE='Synthetic uploads cover only the selected Apple Health source; missing data is unknown.';
let failCreate=false,uncertainCreate=false,serial=0,uploaded=false;
const clone=value=>structuredClone(value);
const ok=value=>({status:200,value:{ok:true,...value}});
function device(body){const now=Date.now()/1000;return {id:randomUUID(),label:body.label,timezone:body.timezone,preferred_source:body.preferred_source,created_at:now,expires_at:now+Number(body.expires_in_days)*86400,revoked_at:null,status:'active',last_received_at:null,last_observed_at:null,metrics:[]};}
async function syntheticHealthServer(owner,route,body){
  requests.push({owner,route,body:clone(body)});
  if(route==='native/health/sync'){
    assert.deepEqual(body,{});
    return ok({receipts:[],coverage:{available:true,scope:'owned_native_health'}});
  }
  if(route==='health/cgm/latest'){assert.deepEqual(body,{});return {status:503,value:{ok:false,error:'cgm_unavailable'}};}
  if(route==='health/devices/list')return ok({devices:devices.filter(row=>row.owner===owner).map(({owner:_owner,...row})=>clone(row))});
  if(route==='health/sync')return ok({devices:devices.filter(row=>row.owner===owner).map(({owner:_owner,...row})=>clone(row)),last_received_at:uploaded?1794052800:null,last_observed_at:uploaded?'2026-11-07T12:00:00Z':null,metrics:uploaded?['step_count']:[],coverage_note:COVERAGE});
  if(route==='health/devices/create'){
    assert.deepEqual(Object.keys(body).sort(),['expires_in_days','label','preferred_source','request_id','timezone']);
    assert.match(body.request_id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    if(failCreate){failCreate=false;return {status:503,value:{ok:false,error:'health_connector_unavailable'}};}
    const prior=attempts.get(owner+':'+body.request_id);
    if(prior){assert.deepEqual(body,prior.body);return ok({device:clone(prior.device),credential_shown:false,upload_url:UPLOAD});}
    const created=device(body),credential='ah_'+String(++serial).padStart(43,'s');
    attempts.set(owner+':'+body.request_id,{body:clone(body),device:created});devices.push({...created,owner});issued.push(credential);
    if(uncertainCreate){uncertainCreate=false;throw Error('Synthetic response lost after creation');}
    return ok({device:created,upload_credential:credential,credential_shown:true,upload_url:UPLOAD});
  }
  if(route==='health/devices/revoke'){
    assert.deepEqual(Object.keys(body),['device_id']);const row=devices.find(row=>row.owner===owner&&row.id===body.device_id);assert.ok(row);row.status='revoked';row.revoked_at=Date.now()/1000;return ok({revoked:true});
  }
  throw Error('Unexpected synthetic health route '+route);
}
async function open(entry='/cupcake/account?assistant=matthieu',options={}){
  const context=await browser.newContext({viewport:{width:390,height:844},...options});
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===base)return route.continue();outside.push(url.href);return route.abort();});
  await context.exposeFunction('syntheticHealthServer',syntheticHealthServer);
  // The unrelated legacy recorder Blob seed stalls WebKit's test IndexedDB. Chromium still exercises that fixture.
  if(browser.browserType()===webkit)await context.addInitScript(()=>sessionStorage.setItem('synthetic-legacy-seeded','1'));
  await context.addInitScript(()=>{window.installRegistrations=[];if('serviceWorker'in navigator){const register=navigator.serviceWorker.register.bind(navigator.serviceWorker);navigator.serviceWorker.register=(...args)=>{window.installRegistrations.push(args[0]);return register(...args);};}});
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('console',message=>logs.push(message.text()));page.on('dialog',dialog=>dialog.accept());void page.addLocatorHandler(page.locator('dialog.nx-confirm'),async()=>{await page.locator('dialog.nx-confirm [data-answer=yes]').click();});
  await page.goto(base+entry);await page.getByRole('heading',{name:entry.includes('assistant=matthieu')?'Sign in to Matthieu':'Sign in to Cupcake',exact:true}).waitFor();return {context,page};
}
async function login(page){await page.getByLabel('Email',{exact:true}).fill('a@example.invalid');await page.getByLabel('Password',{exact:true}).fill('Synthetic password 123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByText('MyCupcake — Synthetic A',{exact:true}).first().waitFor();}
async function settings(page){await openAccountSettings(page);await page.locator('.cc-settings-group > summary').filter({hasText:'Connections'}).click();await page.getByRole('button',{name:'Create Apple Health connection',exact:true}).waitFor();await page.getByRole('region',{name:'Add to iPhone Home Screen',exact:true}).getByText('then choose Save audio to account',{exact:false}).waitFor();}
async function fillConnection(page,label){await page.getByLabel('Device label',{exact:true}).fill(label);await page.getByLabel('IANA Timezone',{exact:true}).fill('America/Chicago');await page.getByLabel('Apple Health source name',{exact:true}).fill('Synthetic Watch');await page.getByLabel('Connection expiry (days)',{exact:true}).fill('30');}
async function metadata(page){
  assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'),'/matthieu-account.webmanifest');
  assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'),'Matthieu');
  assert.equal(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute('content'),'yes');
  assert.equal(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'),'/matthieu-avatar.png');
  assert.deepEqual(await page.evaluate(()=>window.installRegistrations),[]);
  assert.equal(new URL(page.url()).pathname,'/cupcake/account');
}
async function mockClipboard(page, unavailable = false) {
  await page.evaluate(blocked => {
    window.exportClipboard = null;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { async writeText(value) {
      if (blocked) throw Error('Clipboard unavailable');
      window.exportClipboard = value;
    } } });
  }, unavailable);
}
async function noCredentialSaved(page){
  const saved=await page.evaluate(()=>({local:Object.entries(localStorage),session:Object.entries(sessionStorage)}));
  for(const credential of issued){assert.ok(!JSON.stringify(saved).includes(credential));assert.ok(!logs.some(line=>line.includes(credential)));}
}
async function safe(page){
  const state=await page.evaluate(()=>({requests:window.accountFixture.requests,blocked:window.accountFixture.blocked,reads:window.accountFixture.legacyReads}));
  assert.equal(state.reads,0);assert.deepEqual(state.blocked,[]);
  for(const request of state.requests){assert.equal(request.credentials,'include');assert.equal(request.headers['x-cupcake-key'],undefined);assert.equal(request.headers.authorization,undefined);if(request.route.startsWith('health/')){assert.equal(request.headers['x-cupcake-request'],'account');assert.equal(request.headers['x-cupcake-account-context'],'acc_synthetic_a');assert.equal(request.body.owner_id,undefined);assert.equal(request.body.account_id,undefined);}}
  await noCredentialSaved(page);
}
const nativeUA=profiles['iPhone 13'].userAgent.replace(/Version\/.*/,'Mobile/15E148 CupcakeNative/0.6.0');
async function firstVisitOnMobile(mode) {
  const ua = profiles['iPhone 13'].userAgent;
  const context=await browser.newContext({
    viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
    userAgent:mode==='android' ? profiles['Pixel 7'].userAgent : mode==='native' ? nativeUA : mode==='embedded' ? ua.replace(/Version\/.*/,'Mobile/15E148') : ua,
  });
  try {
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===base)return route.continue();
      outside.push(url.href);return route.abort();
    });
    const shared=mode!=='installed';
    const token='ci_'+'x'.repeat(43);
    await context.exposeFunction('syntheticInvitationServer', (owner,route,body)=>{
      assert.equal(owner,null);
      assert.equal(body.invite_token,token);
      if(route==='invitations/preview')return ok({
        invitation:{id:'sample',coach_name:'Other tester',email_hint:shared?'':'b***@example.invalid',self_signup:shared,expires_at:Date.now()/1000+120,persona:'cupcake'},
        disclosure:{version:'pilot-2026-11-07',text:'Synthetic disclosure.'},
      });
      assert.equal(route,'invitations/redeem');
      return ok({relationship:{id:'example',status:'active'},sign_in_required:true});
    });
    let profile, entry, reads=0, writes=0, phoneCalls=0;
    await context.exposeFunction('syntheticFirstVisit', (owner,body)=>{
      assert.equal(owner,'acc_synthetic_b');
      if(body.action==='intake_save') {
        assert.equal(body.expectedRevision,0);
        assert.equal(body.answers.guided.avatar,'roxy');
        assert.equal(body.answers.guided.engagement,'coach');
        profile={schemaVersion:1,revision:1,status:body.status,answers:body.answers};
        return ok({intake:profile});
      }
      if(body.action==='intake_get')return ok({intake:profile});
      if(body.action==='outcome_record') {
        writes++;
        if(entry)assert.deepEqual(body,entry);
        entry=body;
        if(mode==='native')return {status:503,value:{ok:false,error:'uncertain'}};
        return ok({entry,replayed:writes>1,libraryIndexed:false});
      }
      assert.equal(body.action,'outcome_get');
      assert.equal(body.id,entry.id);
      reads++;
      if(mode==='android'&&reads===1)return ok({found:true,entry:{...entry,note:'Different entry'}});
      return ok({found:true,entry});
    });
    await context.exposeFunction('syntheticPhoneServer', (owner,body)=>{
      phoneCalls++;
      assert.equal(owner,'acc_synthetic_b');
      assert.equal(body.action,'phone_contact_get');
      return ok({contact:{revision:0,maskedPhone:null,approved:false,approvedAt:null,revokedAt:null,
        verifiedAt:null,eligible:false,consentVersion:'cupcake-phone-v1'}});
    });
    await context.addInitScript(mode=>{
      window.syntheticDisplayName='Sam Example';
      // Exercise feedback without routing the test sounds to the computer.
      if(window.AudioNode){
        const connect=AudioNode.prototype.connect;
        AudioNode.prototype.connect=function(destination,...ports){
          if(destination===this.context.destination)return destination;
          return connect.call(this,destination,...ports);
        };
      }
      sessionStorage.setItem('synthetic-legacy-seeded','1');
      Object.defineProperty(navigator,'standalone',{value:mode==='installed'});
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
        if(mode==='extra')throw Error('Clipboard disabled');
        window.copiedLink=text;
      }}});
    },mode);
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    const clean=base+'/cupcake/account?assistant=cupcake';
    await page.goto(clean+(mode==='extra'?'&tracking=ignore':'')+'#invite='+token);
    // The approved TestFlight handoff now precedes shared signup in Safari.
    // Exercise the actual fallback without opening Apple or spending a seat.
    if(mode==='safari'){
      await page.getByRole('region',{name:'Install Cupcake on iPhone'}).waitFor();
      assert.equal(await page.getByLabel('Your email',{exact:true}).count(),0);
      await page.getByRole('button',{name:'Continue in Safari',exact:true}).click();
    }
    if(['native','android'].includes(mode)){
      await page.getByText(/Big fan of you/).waitFor();
      if(process.env.CUPCAKE_IPHONE_EVIDENCE){
        await page.locator('.cc-join-portrait img').evaluate(img=>img.decode());
        await page.screenshot({path:path.join(process.env.CUPCAKE_IPHONE_EVIDENCE,mode+'-invite.png'),animations:'disabled',fullPage:true});
      }
    }
    await page.getByLabel(shared?'Your email':'Invited email',{exact:true}).fill('b@example.invalid');
    assert.equal(await page.getByRole('region',{name:'Install Cupcake on iPhone'}).count(),0);
    assert.equal(new URL(page.url()).hash,'');
    await page.getByLabel('Your name',{exact:true}).fill('Sam');
    await page.getByLabel(shared?'Password':'Choose your own password',{exact:true}).fill('Synthetic password 123!');
    if(!shared)await page.getByLabel('Confirm assistant preset',{exact:true}).selectOption('cupcake');
    await page.getByLabel('I am 18 or older and accept this pilot disclosure.',{exact:true}).check();
    await page.getByRole('button',{name:shared?'Create free account':'Create account and accept',exact:true}).click();
    const shot=async phase=>{
      if (!process.env.CUPCAKE_IPHONE_EVIDENCE||!['native','android'].includes(mode))return;
      await page.evaluate(()=>Promise.all(Array.from(document.images,i=>i.decode().catch(()=>{}))));
      await page.screenshot({path:path.join(process.env.CUPCAKE_IPHONE_EVIDENCE,mode+'-'+phase+'.png'),animations:'disabled',fullPage:true});
    };
    await page.getByRole('form',{name:'Optional personal setup'}).waitFor();
    await page.getByRole('heading',{name:'Hey, Sam.',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Cupcake',exact:true}).getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'Activity',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Skip for now'}).evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),true);
    await shot('coach');
    await page.getByRole('button',{name:'Save and continue'}).click();
    await page.getByLabel('Your Quick note').fill('Walked my dog after dinner.');
    assert.equal(await page.locator('.fv-extras').count(),0);
    await shot('note');
    await page.getByRole('button',{name:'Save my first note'}).click();
    if(mode==='android'){
      await page.getByRole('alert').filter({hasText:'Couldn’t verify this note'}).waitFor();
      assert.equal(await page.locator('.fv-receipt, .fv-extras').count(),0);
      assert.equal(await page.getByLabel('Your Quick note').isEditable(),false);
      await page.getByRole('button',{name:'Retry same note'}).click();
    }
    await page.getByRole('heading',{name:'First note saved.',exact:true}).waitFor();
    assert.equal(writes,mode==='android'?2:1);
    assert.equal(reads,writes);
    assert.equal(entry.note,'Walked my dog after dinner.');
    assert.equal(entry.outcome,'unscored');
    assert.equal(phoneCalls,0);
    assert.equal(await page.getByLabel('Mobile number',{exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>window.accountFixture.requests.some(r=>r.route.startsWith('health/')||r.route.startsWith('native/health/'))),false);
    await shot('saved');
    await page.locator('.fv-extras summary').filter({hasText:'Phone check-ins'}).click();
    await page.getByText(/Calls require separate permission.*you choose when to request it/).waitFor();
    await page.locator('.fv-extras summary').filter({hasText:'Phone check-ins'}).click();
    if(mode==='android'){
      const panel=page.locator('.fv-extras details').filter({hasText:'Android steps · Google Play'});
      await panel.locator(':scope > summary').click();
      assert.match(await panel.innerText(),/Account & Health Connect/);
      assert.equal(await panel.getByRole('link',{name:'Join the test on Google Play'}).getAttribute('href'),'https://play.google.com/apps/internaltest/4700293362169694661');
      assert.equal(await page.getByText('Apple Health',{exact:true}).count(),0);
      assert.equal(phoneCalls,0);
      await page.getByRole('button',{name:'Open Today',exact:true}).click();
      await page.getByRole('navigation',{name:'Cupcake',exact:true}).waitFor();
      return;
    }
    assert.equal(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'),'/cupcake-mascot-v1-touch-180.png');
    assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'),'/cupcake-account.webmanifest');
    assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'),'Cupcake');
    const panel=page.locator('.cc-iphone-first').first();
    await panel.locator('summary').waitFor();
    if (mode==='safari') {
      assert.equal(page.url(),clean);
      if(process.env.CUPCAKE_IPHONE_EVIDENCE)await page.screenshot({path:path.join(process.env.CUPCAKE_IPHONE_EVIDENCE,'iphone-first.png'),animations:'disabled',fullPage:true});
    }
    const count=await page.evaluate(()=>window.accountFixture.requests.length);
    await panel.locator('summary').click();
    assert.match(await panel.innerText(),/Apple Health is optional/);
    assert.equal(await panel.locator('a').count(),0);
    assert.equal(await panel.locator('ol').count(),mode==='installed'||mode==='native'?0:1);
    if (mode==='native') {
      assert.match(await panel.innerText(),/tap Health in Cupcake/);
      assert.doesNotMatch(await panel.innerText(),/Safari|Add to Home Screen|separate Cupcake Health/);
    }
    if (mode==='embedded'||mode==='extra') {
      await panel.getByRole('button',{name:'Copy app link'}).click();
      if(mode==='extra') assert.equal(await panel.getByRole('textbox').inputValue(),clean);
      else assert.equal(await page.evaluate(()=>window.copiedLink),clean);
    } else assert.equal(await panel.getByRole('button').count(),0);
    if (mode==='safari') {
      assert.match(await panel.innerText(),/Share[\s\S]*Add to Home Screen[\s\S]*Open as Web App/);
      if(process.env.CUPCAKE_IPHONE_EVIDENCE)await page.screenshot({path:path.join(process.env.CUPCAKE_IPHONE_EVIDENCE,'iphone-guide.png'),animations:'disabled',fullPage:true});
    }
    await page.setViewportSize({width:320,height:640});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await page.evaluate(()=>window.accountFixture.requests.length),count);
    await panel.locator('summary').click();
    await page.getByRole('button',{name:'Personalize my full plan',exact:true}).click();
    await page.getByRole('dialog',{name:'Guided setup'}).waitFor();
  } finally { await context.close(); }
}

try{
  for (const mode of ['native','android','safari','embedded','installed','extra']) await firstVisitOnMobile(mode);
  console.log('PASS: five iPhone signup contexts and Android verify coach, diary readback, retry safety and optional setup');
  const native=await open('/cupcake/account?assistant=cupcake',{userAgent:nativeUA,viewport:{width:320,height:700}});
  await login(native.page);
  await openAccountSettings(native.page);
  await native.page.locator('.cc-settings-group > summary').filter({hasText:'Connections'}).click();
  const nativeHealth=native.page.getByRole('region',{name:'Apple Health connection',exact:true});
  const nativeLink=nativeHealth.getByRole('link',{name:'Open Health in Cupcake',exact:true});
  await nativeLink.waitFor();
  assert.equal(await nativeLink.getAttribute('href'),'ai.hales.cupcake.health.preview.ios:/connect');
  assert.equal(await nativeLink.getAttribute('referrerpolicy'),'no-referrer');
  assert.ok((await nativeLink.boundingBox()).height>=44);
  assert.match(await nativeHealth.innerText(),/same Cupcake email/);
  assert.doesNotMatch(await native.page.locator('.nx-connect').innerText(),/Safari|Home Screen|public download|I have the iPhone app|Health Auto Export/i);
  assert.equal(await nativeHealth.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  assert.equal(await native.page.evaluate(()=>window.accountFixture.requests.some(r=>r.route.startsWith('native/')||r.route.startsWith('health/devices/'))),false);
  await nativeHealth.getByText('Other export options',{exact:true}).click();
  await nativeHealth.getByRole('region',{name:'Health Auto Export'}).waitFor();
  await safe(native.page);
  await native.context.close();
  console.log('PASS: native Cupcake offers Health directly without install prompts or automatic connection requests');
  const matt=await open('/cupcake/account');
  const defaultAccountMetadata=async()=>{
    assert.equal(await matt.page.locator('link[rel="manifest"]').count(),0);
    assert.equal(await matt.page.locator('meta[name="apple-mobile-web-app-title"]').count(),0);
    assert.equal(await matt.page.locator('meta[name="apple-mobile-web-app-capable"]').count(),0);
    assert.equal(await matt.page.locator('link[rel="apple-touch-icon"]').getAttribute('href'),'/cupcake-mascot-v1-touch-180.png');
    assert.equal(await matt.page.title(),'Cupcake — Your private companion');
    assert.deepEqual(await matt.page.evaluate(()=>window.installRegistrations),[]);
  };
  await defaultAccountMetadata();await login(matt.page);await defaultAccountMetadata();
  await matt.page.reload();await matt.page.getByText('MyCupcake — Synthetic A',{exact:true}).first().waitFor();await defaultAccountMetadata();
  await settings(matt.page);assert.equal(await matt.page.getByRole('link',{name:'Add Cupcake to iPhone',exact:true}).getAttribute('href'),'/cupcake/account?assistant=cupcake');
  assert.equal(await matt.page.locator('a[href^="ai.hales.cupcake."]').count(),0,'desktop never presents the native app launch link');
  await defaultAccountMetadata();await safe(matt.page);await matt.context.close();
  console.log('PASS: default Matt/Cupcake account keeps its existing title/icon and no Matthieu install metadata before sign-in, after sign-in and after reload');

  const cupcake=await open('/cupcake/account?assistant=cupcake',{userAgent:profiles['iPhone 13'].userAgent,viewport:{width:320,height:700}});
  assert.equal(await cupcake.page.locator('link[rel="apple-touch-icon"]').getAttribute('href'),'/cupcake-mascot-v1-touch-180.png');
  assert.equal(await cupcake.page.locator('link[rel="manifest"]').getAttribute('href'),'/cupcake-account.webmanifest');
  const urls=await cupcake.page.evaluate(async()=>{
    const manifests=await Promise.all(['/cupcake-account.webmanifest','/cupcake.webmanifest'].map(path=>fetch(path).then(r=>r.json())));
    return manifests.map(m=>[...m.icons,...(m.shortcuts||[]).flatMap(item=>item.icons)].map(icon=>icon.src));
  });
  for(const paths of urls){
    assert.ok(paths.includes('/cupcake-mascot-v1-192.png') && paths.includes('/cupcake-mascot-v1-512.png'));
    assert.ok(paths.includes('/cupcake-mascot-v1-maskable-512.png') && paths.every(path=>path.startsWith('/cupcake-mascot-v1-')));
  }
  await login(cupcake.page);
  await settings(cupcake.page);
  const health=cupcake.page.getByRole('region',{name:'Apple Health connection',exact:true});
  const healthCopy=await health.innerText();
  assert.match(healthCopy,/Cupcake Health[\s\S]*iOS 17\+[\s\S]*No public download[\s\S]*No paid exporter needed[\s\S]*Health Auto Export/);
  const launch=health.getByRole('link',{name:'Open Cupcake Health',exact:true});
  assert.equal(await launch.isVisible(),false);
  await health.getByText('I have the iPhone app',{exact:true}).click();
  await launch.waitFor();
  assert.equal(await launch.getAttribute('href'),'ai.hales.cupcake.health.preview.ios:/connect');
  assert.equal(await launch.getAttribute('referrerpolicy'),'no-referrer');
  assert.ok((await launch.boundingBox()).height>=44);
  for(const step of ['Choose access & read','Connect account in secure browser','Set up selected health uploads','Review upload','Upload this preview']){
    await health.getByText(step,{exact:true}).waitFor();
  }
  await health.getByText('Set up Health Auto Export',{exact:true}).click();
  const exporter=health.getByRole('region',{name:'Health Auto Export',exact:true});
  assert.match(await exporter.innerText(),/Yesterday[\s\S]*Summarize Data[\s\S]*Daily[\s\S]*HTTP Headers[\s\S]*Authorization[\s\S]*Bearer[\s\S]*a space and your upload credential[\s\S]*Manual Upload/);
  assert.equal(await exporter.getByLabel('REST API URL',{exact:true}).inputValue(),'https://automate.hales.ai/api/health-auto-export');
  assert.match(await exporter.innerText(),/Timeout Interval[\s\S]*60 seconds/);
  assert.match(await exporter.innerText(),/Weight \(lb or kg\)[\s\S]*Preferred Sources[\s\S]*Excluded Sources[\s\S]*Enabled/);
  await mockClipboard(cupcake.page);
  const copyUrl=exporter.getByRole('button',{name:'Copy URL',exact:true});
  await copyUrl.click();
  assert.equal(await cupcake.page.evaluate(()=>window.exportClipboard),UPLOAD);
  assert.ok((await copyUrl.boundingBox()).height>=44);
  await mockClipboard(cupcake.page,true);
  await copyUrl.click();
  await exporter.getByText('Select Copy to copy the URL.').waitFor();
  assert.equal(await exporter.getByLabel('REST API URL').evaluate(el=>el===document.activeElement && el.selectionEnd===el.value.length),true);
  assert.equal(await exporter.getByLabel('Upload credential',{exact:true}).count(),0);
  const store=health.getByRole('link',{name:'View on the App Store',exact:true});
  assert.equal(await store.getAttribute('href'),'https://apps.apple.com/us/app/health-auto-export-json-csv/id1115567069');
  assert.equal(await store.getAttribute('rel'),'noopener noreferrer');
  assert.equal(await health.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'both setup paths fit 320px');
  assert.equal(await cupcake.page.evaluate(()=>window.accountFixture.requests.some(r=>r.route.startsWith('native/')||r.route.startsWith('health/devices/'))),false);
  await health.getByRole('button',{name:'Check last iPhone app upload'}).click();
  await health.getByText(/No saved iPhone upload found/).waitFor();
  assert.deepEqual(requests.filter(row=>row.route.startsWith('native/')).map(row=>row.route),['native/health/sync']);
  await safe(cupcake.page);
  await cupcake.context.close();
  console.log('PASS: 320px iPhone, explicit payload-free native handoff, separate exporter and read-only upload check');
  const beforeGuest=requests.length;const {context,page}=await open();await metadata(page);
  const manifest=await page.evaluate(async()=>{const response=await fetch('/matthieu-account.webmanifest');return {status:response.status,value:await response.json()};});
  assert.equal(manifest.status,200);assert.equal(manifest.value.id,'/cupcake/account?assistant=matthieu');assert.equal(manifest.value.start_url,'/cupcake/account?assistant=matthieu');assert.equal(manifest.value.scope,'/cupcake/account');assert.equal(manifest.value.name,'Matthieu');assert.equal(manifest.value.short_name,'Matthieu');assert.equal(manifest.value.display,'standalone');assert.equal(manifest.value.share_target,undefined);assert.ok(manifest.value.icons.some(icon=>icon.src==='/matthieu-avatar.png'&&icon.type==='image/png'));
  const icon=await page.evaluate(async()=>{const response=await fetch('/matthieu-avatar.png');return {status:response.status,type:response.headers.get('content-type'),signature:Array.from(new Uint8Array(await response.arrayBuffer()).slice(0,8))};});assert.equal(icon.status,200);assert.match(icon.type,/image\/png/);assert.deepEqual(icon.signature,[137,80,78,71,13,10,26,10]);
  const legacyManifest=await page.evaluate(async()=>fetch('/cupcake.webmanifest').then(response=>response.json()));assert.equal(legacyManifest.start_url,'/cupcake');assert.equal(legacyManifest.scope,'/cupcake');assert.equal(legacyManifest.share_target.action,'/cupcake/share');
  assert.equal(requests.length,beforeGuest);await login(page);await metadata(page);await page.reload();await page.getByText('MyCupcake — Synthetic A',{exact:true}).first().waitFor();await metadata(page);await safe(page);
  console.log('PASS: guest and cookie-restored iPhone launch uses the Matthieu manifest/icon/meta, stays in account and registers no worker');

  await settings(page);assert.equal(requests.filter(row=>['health/devices/create','health/devices/revoke'].includes(row.route)).length,0);assert.equal(await page.getByLabel('Upload credential',{exact:true}).count(),0);assert.equal(await page.getByLabel('Upload endpoint',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Check connection',exact:true}).click();await page.getByText('About saved readings',{exact:true}).click();await page.getByText(COVERAGE,{exact:false}).waitFor();await page.getByText('No upload received',{exact:false}).first().waitFor();
  assert.ok(requests.some(row=>row.route==='health/devices/list'));assert.ok(requests.some(row=>row.route==='health/sync'));
  for(const row of requests.filter(row=>['health/devices/list','health/sync'].includes(row.route)))assert.deepEqual(row.body,{});
  await fillConnection(page,'Synthetic iPhone');await page.getByRole('button',{name:'Create Apple Health connection',exact:true}).click();
  const credential=page.getByLabel('Upload credential',{exact:true});
  const copyHeader=page.getByRole('button',{name:'Copy header value',exact:true});
  await copyHeader.waitFor(); assert.equal(await credential.isVisible(),false);
  await mockClipboard(page);
  await copyHeader.click();
  assert.ok(await page.evaluate(test=>window.exportClipboard==='Bearer '+test,issued.at(-1)));
  assert.equal(await credential.isVisible(),false);
  assert.ok((await copyHeader.boundingBox()).height>=44);
  await mockClipboard(page,true);
  await copyHeader.click();
  await page.getByText(/Clipboard unavailable. In private/).waitFor();
  assert.equal(await credential.isVisible(),false);
  assert.ok(await page.getByText('Show upload credential',{exact:true}).evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Enter');
  await credential.waitFor();
  await credential.focus();
  assert.ok(await credential.evaluate(el=>el===document.activeElement && el.selectionStart===0 && el.selectionEnd===el.value.length));
  assert.equal(await credential.inputValue(),issued.at(-1));assert.equal(await credential.getAttribute('readonly'),'');assert.equal(await page.getByLabel('Upload endpoint',{exact:true}).inputValue(),UPLOAD);
  assert.deepEqual(requests.find(row=>row.route==='health/devices/create').body,{request_id:requests.find(row=>row.route==='health/devices/create').body.request_id,label:'Synthetic iPhone',timezone:'America/Chicago',preferred_source:'Synthetic Watch',expires_in_days:30});
  await page.getByRole('button',{name:'Revoke Synthetic iPhone',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole('button',{name:'Hide credential',exact:true}).click();
  assert.equal(await credential.count(),0); assert.equal(await copyHeader.count(),0);
  const watch=devices.find(row=>row.label==='Synthetic iPhone');
  const checkReceipt=async()=>page.getByRole('button',{name:'Check connection',exact:true}).click();
  const list=page.getByRole('list',{name:'Apple Health devices',exact:true});
  uploaded=true;
  Object.assign(watch,{last_received_at:1794052800,last_observed_at:'2026-11-07T12:00:00Z',metrics:['step_count']});
  await checkReceipt();
  await page.getByText('Saved across uploads · Steps').waitFor();
  await list.getByText('No result available for this upload.').waitFor();
  watch.last_upload={accepted_points:0,metrics:[],ignored:{step_count:'missing_or_nonpreferred_source'}};
  await checkReceipt();
  await list.getByText('No readings saved from this upload').waitFor();
  await list.getByText(/Synthetic Watch.*Excluded Sources/).waitFor();
  assert.equal(await list.getByText(/readings? saved · Steps/).count(),0);
  watch.last_upload={accepted_points:1,metrics:['step_count'],ignored:{step_count:'daily_past_day_required'}};
  await checkReceipt();
  await list.getByText('1 reading saved · Steps').waitFor();
  await list.getByText('Some readings skipped').click();
  await list.getByText(/For daily totals/).waitFor();
  devices.push({...watch,id:randomUUID(),label:'Synthetic scale',preferred_source:'Hume',metrics:['weight_body_mass'],
    last_upload:{accepted_points:1,metrics:['weight_body_mass'],ignored:{weight_body_mass:'older_weight'}}});
  await checkReceipt();
  await list.getByText('1 reading saved · Weight').waitFor();
  await list.getByText('Some readings skipped').last().click();
  await list.getByText(/A newer weight/).waitFor();
  await page.setViewportSize({width:320,height:680});
  assert.equal(await list.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await safe(page);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log('PASS: explicit copy and fallback, empty/partial and per-source upload receipts at 320px');
  await page.reload();await page.getByText('MyCupcake — Synthetic A',{exact:true}).first().waitFor();await settings(page);assert.equal(await credential.count(),0);assert.equal(await page.getByLabel('Upload endpoint',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Check connection',exact:true}).click();await page.getByRole('button',{name:'Revoke Synthetic iPhone',exact:true}).waitFor();await page.getByRole('button',{name:'Revoke Synthetic iPhone',exact:true}).click();await page.getByRole('button',{name:'Revoke Synthetic iPhone',exact:true}).waitFor({state:'hidden'});
  assert.equal(devices.find(row=>row.label==='Synthetic iPhone').status,'revoked');await safe(page);await context.close();
  console.log('PASS: explicit status/list, bounded device creation, one-time credential, reload removal and owner-bound revoke without uploads');

  const retry=await open();await login(retry.page);await settings(retry.page);await fillConnection(retry.page,'Retry iPhone');failCreate=true;
  const before=requests.filter(row=>row.route==='health/devices/create').length;await retry.page.getByRole('button',{name:'Create Apple Health connection',exact:true}).click();await retry.page.getByText(/This feature is not available for account sign-in yet/).waitFor();assert.equal(await retry.page.getByLabel('Upload credential',{exact:true}).count(),0);
  await retry.page.getByRole('button',{name:'Retry same connection request',exact:true}).click();await retry.page.getByText('Show upload credential',{exact:true}).click();await retry.page.getByLabel('Upload credential',{exact:true}).waitFor();const repeated=requests.filter(row=>row.route==='health/devices/create').slice(before);assert.equal(repeated.length,2);assert.deepEqual(repeated[0].body,repeated[1].body);
  await retry.page.getByRole('button',{name:'Sign out of Cupcake',exact:true}).click();await retry.page.getByRole('heading',{name:/^Sign in to /}).waitFor();assert.equal(await retry.page.getByLabel('Upload credential',{exact:true}).count(),0);await login(retry.page);await settings(retry.page);assert.equal(await retry.page.getByLabel('Upload credential',{exact:true}).count(),0);await safe(retry.page);await retry.context.close();
  console.log('PASS: 503 stays unavailable, retry retains its UUID and body, and credential is absent from storage/logs and after logout');

  const uncertain=await open();await login(uncertain.page);await settings(uncertain.page);await fillConnection(uncertain.page,'Uncertain iPhone');uncertainCreate=true;const beforeUncertain=requests.filter(row=>row.route==='health/devices/create').length;
  await uncertain.page.getByRole('button',{name:'Create Apple Health connection',exact:true}).click();await uncertain.page.getByText(/Synthetic response lost after creation/).waitFor();await uncertain.page.getByRole('button',{name:'Retry same connection request',exact:true}).click();await uncertain.page.getByRole('button',{name:'Revoke Uncertain iPhone',exact:true}).waitFor();assert.equal(await uncertain.page.getByLabel('Upload credential',{exact:true}).count(),0);const uncertainRetries=requests.filter(row=>row.route==='health/devices/create').slice(beforeUncertain);assert.equal(uncertainRetries.length,2);assert.deepEqual(uncertainRetries[0].body,uncertainRetries[1].body);assert.equal(devices.filter(row=>row.label==='Uncertain iPhone').length,1);await safe(uncertain.page);await uncertain.context.close();
  console.log('PASS: lost create response reuses its request and never recreates or re-exposes the upload credential');

  const wrong=await open();await login(wrong.page);await settings(wrong.page);await fillConnection(wrong.page,'Wrong echo iPhone');await wrong.page.evaluate(()=>{window.accountFixture.wrongEcho=true;});await wrong.page.getByRole('button',{name:'Create Apple Health connection',exact:true}).click();await wrong.page.getByRole('heading',{name:/^Sign in to /}).waitFor();assert.equal(await wrong.page.getByLabel('Upload credential',{exact:true}).count(),0);assert.ok(!await wrong.page.locator('body').innerText().then(text=>text.includes(issued.at(-1))));await safe(wrong.page);await wrong.context.close();
  assert.deepEqual(outside,[]);assert.ok(requests.every(row=>['health/devices/create','health/devices/list','health/devices/revoke','health/sync','health/cgm/latest','native/health/sync'].includes(row.route)));
  console.log('PASS: wrong account echo locks before exposing a credential; all traffic is synthetic and no upload route is called');
}finally{await browser.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
console.log('PASS: synthetic iPhone installation and Apple Health Settings scenarios');
