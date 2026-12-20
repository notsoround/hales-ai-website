import { publicPrivacy, privacyWindow } from './pilot-privacy-checks.mjs';
import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir,tmpdir} from 'node:os';
import {mkdtempSync,realpathSync,rmSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import {createServer} from 'vite';
import { interviewJourney } from './interview-journey.mjs';
const guidedInterview=process.argv.includes('--interview');
const require=createRequire(import.meta.url);
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir=mkdtempSync(path.join(tmpdir(),'cupcake-invite-'));
const server=await createServer({cacheDir,plugins:[{name:'synthetic-invite-root',configureServer(server){server.middlewares.use((req,_res,next)=>{if(['/cupcake/account','/cupcake/account/'].includes(req.url?.split('?')[0]))req.url='/tests/account-browser-preview.html';next();});}}],define:{'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY':JSON.stringify(guidedInterview?'true':'false'),'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}}});
await server.listen();const base=`http://127.0.0.1:${server.httpServer.address().port}`;
const engine=process.env.PLAYWRIGHT_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({headless:true});
const A='acc_synthetic_a',B='acc_synthetic_b',TOKEN='ci_'+'a'.repeat(43),NEW='ci_'+'b'.repeat(43),now=Math.floor(Date.now()/1000);
const SELF='ci_'+'s'.repeat(43), selfMembers=new Set();
const invite=(id,email,status='pending',expires_at=now+604800)=>({id,email,status,expires_at,persona:'matthieu',created_at:now});
const invitations=[invite('expired','expired@example.invalid','pending',now-1),invite('revoked','revoked@example.invalid','revoked')];
const relationships=[],requests=[];let pendingToken,createdCount=0,grantCount=0;
const ok=value=>({status:200,value:{ok:true,...value}}),fail=(status,error)=>({status,value:{ok:false,error}});
const relation=()=>({id:'relationship-one',coach_account_id:B,coach_name:'Synthetic B',member_account_id:A,member_name:'Synthetic A',member_email_hint:'a***@example.invalid',status:'active',created_at:now,grants:[]});
const forOwner=owner=>relationships.map(item=>({...item,role:item.coach_account_id===owner?'coach':'client'}));
async function coach(owner,route,body){
  requests.push({owner,route,body});
  if(route==='coach/grants/received')return ok({grants:[]});
  if(route==='coach/grants/list')return ok({grants:[]});
  if(route==='coach/workspace')return ok({coach_enabled:owner===B,invitations_supported:true,relationships:forOwner(owner),disclosure_version:'pilot-2026-11-07',limits:{max_clients:25,max_pending_invitations:10}});
  if(route==='coach/invitations/list')return ok({invitations});
  if(route==='coach/invitations/create'&&body.self_signup===true){
    assert.equal(owner,B);
    assert.deepEqual(Object.keys(body).sort(),['request_id','self_signup']);
    assert.match(body.request_id,/^[a-f0-9-]{36}$/);
    return ok({invite_token:SELF,expires_at:now+604800,token_shown:true});
  }
  if(route==='coach/invitations/create'){createdCount++;const row=invite('created-'+createdCount,body.email);row.persona=body.persona;invitations.push(row);pendingToken=TOKEN;return ok({invitation:row,invite_token:TOKEN});}
  if(route==='coach/invitations/revoke'){invitations.find(item=>item.id===body.invitation_id).status='revoked';return ok({revoked:true});}
  throw Error('Unexpected coach route '+route);
}
async function lifecycle(owner,route,body){
  requests.push({owner,route,body});
  if(body.invite_token===SELF){
    if(selfMembers.size===2)return fail(404,'invitation_unavailable');
    if(route==='invitations/preview'){
      return ok({invitation:{id:'pilot',self_signup:true,coach_name:'Matt',email_hint:'',persona:'cupcake',expires_at:now+604800},
        disclosure:{version:'pilot-2026-11-07',text:'Synthetic adult pilot disclosure for shared signups.'}});
    }
    assert.equal(route,'invitations/redeem');
    assert.equal(owner,null);
    assert.deepEqual(Object.keys(body).sort(),['disclosure_accepted','disclosure_version','email','invite_token','name','password','persona']);
    assert.equal(body.disclosure_accepted,true);
    assert.equal(body.disclosure_version,'pilot-2026-11-07');
    assert.equal(body.persona,'cupcake');
    assert.equal(body.password,'Synthetic password 123!');
    if(body.email==='conflict@example.invalid')return fail(409,'invitation_conflict');
    if(body.email==='interrupted@example.invalid')return {status:504,value:{}};
    assert.ok(['a@example.invalid','b@example.invalid'].includes(body.email));
    assert.equal(body.name,body.email[0].toUpperCase()+' Tester');
    assert.ok(!selfMembers.has(body.email));
    selfMembers.add(body.email);
    return ok({relationship:{id:'group-'+selfMembers.size,status:'active'},sign_in_required:true});
  }
  if(route==='invitations/preview')return [TOKEN,NEW].includes(body.invite_token)?ok({invitation:{id:'private-invite',coach_name:'Synthetic B',email_hint:body.invite_token===NEW?'b***@example.invalid':'a***@example.invalid',persona:'matthieu',expires_at:now+604800},disclosure:{version:'pilot-2026-11-07',text:'Synthetic adult pilot disclosure; wellness estimates and local records only.'}}):fail(404,'invitation_unavailable');
  if(route==='invitations/accept'){
    if(owner!==A)return fail(403,'invitation_account_mismatch');
    assert.equal(body.disclosure_accepted,true);assert.equal(body.persona,'cupcake');assert.equal(body.disclosure_version,'pilot-2026-11-07');
    if(!relationships.length)relationships.push(relation());
    invitations.find(item=>item.id==='created-1').status='accepted';return ok({relationship:relationships[0]});
  }
  if(route==='invitations/redeem'){
    if(body.invite_token===TOKEN)return fail(409,'invitation_sign_in_required');
    assert.equal(body.email,'b@example.invalid');assert.equal(body.name,'My chosen name');assert.equal(body.password,'Synthetic password 123!');assert.equal(body.persona,'matthieu');
    return ok({relationship:relation(),sign_in_required:true});
  }
  if(route==='sharing/relationships')return ok({relationships:forOwner(owner)});
  if(route==='sharing/grant'){
    assert.equal(owner,A);assert.equal(body.relationship_id,'relationship-one');assert.ok(body.expires_at>now&&body.expires_at<=now+30*86400+60);
    const grant={id:body.grant_id,owner_id:owner,subject_id:B,scopes:body.scopes,expires_at:body.expires_at,status:'active'};grantCount++;relationships[0].grants.push(grant);return ok({grant});
  }
  if(route==='sharing/revoke'){relationships[0].grants.find(item=>item.id===body.grant_id).status='revoked';return ok({revoked:true});}
  throw Error('Unexpected invitation route '+route);
}
async function context(viewport={width:390,height:844}){
  const context=await browser.newContext({viewport});await context.exposeFunction('syntheticCoachServer',coach);await context.exposeFunction('syntheticInvitationServer',lifecycle);
  await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await context.addInitScript(() => {
    // Exercise real Web Audio timing and pitches without playing cues on the host.
    // This script runs in every fixture document, including reloads and new tabs.
    const connect = AudioNode.prototype.connect;
    const mutedOutputs = new WeakMap();
    AudioNode.prototype.connect = function(destination, ...ports) {
      if (destination !== this.context.destination) return connect.call(this, destination, ...ports);
      let silent = mutedOutputs.get(destination);
      if (!silent) {
        silent = this.context.createGain();
        silent.gain.value = 0;
        connect.call(silent, destination);
        mutedOutputs.set(destination, silent);
      }
      connect.call(this, silent, ...ports);
      return destination;
    };
  });
  // Playwright's private WebKit context cannot seed the unrelated legacy
  // recorder Blob in IndexedDB. Chromium retains that full isolation check.
  if (engine === webkit) await context.addInitScript(() => sessionStorage.setItem('synthetic-legacy-seeded','1'));
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('dialog',dialog=>dialog.accept());void page.addLocatorHandler(page.locator('dialog.nx-confirm'),async()=>{await page.locator('dialog.nx-confirm [data-answer=yes]').click();});return {context,page};
}
async function openReports(page) {
  const settings = await openAccountSettings(page);
  const group = settings.locator('#settings-sharing');
  if (!await group.evaluate(details => details.open)) await group.locator(':scope > summary').click();
}
async function login(page,who){await page.getByLabel('Email',{exact:true}).fill(who+'@example.invalid');await page.getByLabel('Password',{exact:true}).fill('Synthetic password 123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByText('MyCupcake — Synthetic '+who.toUpperCase(),{exact:true}).first().waitFor();}
async function safe(page){const state=await page.evaluate(()=>({requests:window.accountFixture.requests,blocked:window.accountFixture.blocked,reads:window.accountFixture.legacyReads,stored:[...Object.values(localStorage),...Object.values(sessionStorage)]}));assert.equal(state.reads,0);assert.deepEqual(state.blocked,[]);assert.ok(state.stored.every(value=>!value.includes('ci_'+'a'.repeat(43))&&!value.includes('ci_'+'b'.repeat(43))&&!value.includes(SELF)));for(const request of state.requests){assert.equal(request.headers['x-cupcake-key'],undefined);if(request.route.startsWith('sharing/')||request.route==='invitations/accept')assert.match(request.headers['x-cupcake-account-context'],/^acc_synthetic_[ab]$/);assert.equal(request.body.owner_id,undefined);assert.equal(request.body.account_id,undefined);}}
const setup = page => page.getByRole('form',{name:'Optional personal setup'});
const writes = page => page.evaluate(() => window.accountFixture.requests.filter(item => item.body.action === 'intake_save'));
const choice = (form,name) => form.getByRole('button',{name,exact:true});
const tone = (form,name) => choice(form.getByRole('group',{name:'Coaching tone'}), name);
async function assertFirstVisit(page,coach) {
  const form = setup(page);
  await form.waitFor();
  assert.equal(await choice(form,coach).getAttribute('aria-pressed'),'true');
  assert.equal(await tone(form,'Coach').getAttribute('aria-pressed'),'true');
  assert.equal(await choice(form,'Save and continue').isDisabled(),true);
  assert.equal(await page.getByRole('region',{name:'Optional phone check-ins'}).count(),0);
  assert.equal(await page.getByRole('dialog',{name:'Guided setup'}).count(),0);
  assert.equal(await page.evaluate(()=>window.accountFixture.requests.some(item=>item.body.action?.startsWith('phone_'))),false);
  assert.equal((await writes(page)).length,0);
  return form;
}
async function skipNote(page) {
  const note=page.getByRole('form',{name:'First Quick note'});
  await choice(note,'Skip this note').click();
  await page.getByRole('button',{name:'Go to Today'}).first().waitFor();
  assert.equal(await note.count(),0);
  assert.equal(await page.evaluate(()=>window.accountFixture.requests.some(item=>item.body.action==='outcome_record')),false);
  assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),0);
}
async function mockIntake(page,account) {
  await page.addInitScript(account => {
    const blank = { schemaVersion: 1, revision: 0, status: 'not_started',
      answers: { goal: null, coachingStyle: null, dietaryPreferences: [], foodsToAvoid: [] } };
    let saved, original;
    window.syntheticReceiptNavigation = (owner, body) => {
      if (owner !== account) return;
      if (body.action === 'intake_save') {
        const payload = JSON.stringify(body);
        if (saved) {
          if (payload !== original) throw Error('Duplicate write with different payload');
          return { intake: saved, saved: true, replayed: true };
        }
        original = payload;
        saved = { schemaVersion: 1, revision: 1, status: body.status, answers: body.answers };
        return { intake: saved, saved: true, replayed: false };
      }
      if (body.action === 'intake_get') {
        if (window.badRead && saved) {
          const mismatch = window.badRead === 'tone'
            ? { guided: { avatar: 'roxy', engagement: 'coach' } } : { goal: 'Different goal' };
          window.badRead = false;
          return { intake: { ...saved, answers: { ...saved.answers, ...mismatch } } };
        }
        return { intake: saved || blank };
      }
    };
  },account);
}

async function separateSignup(link){
  mkdirSync('/tmp/cupcake-invitation-evidence',{recursive:true});
  for(const [platform,clipboard] of [['Android','allow'],['iPhone','denied'],['Android','absent']]){
    const {context:ctx,page}=await context({width:320,height:480});
    await page.addInitScript(({platform,clipboard})=>{
      localStorage.setItem('synthetic-account-server','acc_synthetic_b');
      Object.defineProperty(navigator,'userAgent',{value:'Mozilla/5.0 ('+platform+')'});
      window.copies=[];
      Object.defineProperty(navigator,'clipboard',{value:clipboard==='absent'?undefined:{
        writeText:async value=>{
          if(clipboard==='denied')throw Error('Clipboard blocked');
          window.copies.push(value);
        }
      }});
    },{platform,clipboard});
    await page.goto(link);
    const copy=page.getByRole('button',{name:'Copy private invite'});
    await copy.waitFor();
    assert.equal(new URL(page.url()).hash,'');
    assert.equal(await page.locator('input,form').count(),0);
    assert.equal(await page.getByRole('button',{name:'Sign out to create a new account'}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.match(await page.locator('main').innerText(),platform==='Android'?/New Incognito tab/:/new Private tab/);
    if(clipboard==='allow')await page.screenshot({path:'/tmp/cupcake-invitation-evidence/separate-'+engine.name()+'-320.png',fullPage:true,animations:'disabled'});
    assert.deepEqual(await page.evaluate(()=>window.copies),[]);
    await copy.click();
    await page.getByText(clipboard==='allow'?/Invite copied/:/Copy was blocked/).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.copies),clipboard==='allow'?['https://hales.ai/cupcake/account?assistant=cupcake#invite='+SELF]:[]);
    assert.equal((await page.content()).includes(SELF),false);
    await page.getByRole('button',{name:'Open my Cupcake',exact:true}).click();
    await page.getByRole('button',{name:'Go to Today'}).first().waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem('synthetic-account-server')),B);
    assert.deepEqual(await page.evaluate(()=>window.accountFixture.requests.filter(r=>r.route.startsWith('sign-')||r.route.startsWith('invitations/')).map(r=>r.route)),['invitations/preview']);
    await safe(page);
    await ctx.close();
  }
  console.log('PASS: signed-in Android and iPhone users keep their session, copy by choice only and recover from missing or denied clipboard');
}
async function sharedSignup(){
  const link=base+'/cupcake/account?assistant=cupcake#invite='+SELF;
  await separateSignup(link);
  const {context:signedIn,page:member}=await context();
  await member.addInitScript(()=>localStorage.setItem('synthetic-account-server','acc_synthetic_b'));
  await member.goto(link);
  await member.getByRole('button',{name:'Open my Cupcake',exact:true}).waitFor();
  assert.equal(await member.locator('input').count(),0);
  assert.equal(await member.getByRole('button',{name:'Accept invitation'}).count(),0);
  await member.evaluate(()=>{
    window.accountFixture.failLogout=true;
    const fetch=window.fetch;
    window.fetch=async(...args)=>{
      if(String(args[0]).endsWith('/sign-out')&&window.accountFixture.failLogout)
        await new Promise(resolve=>window.releaseLogout=resolve);
      return fetch(...args);
    };
  });
  await member.getByText('Sign out here instead').click();
  await member.getByRole('button',{name:'Sign out to create a new account'}).click();
  await member.getByText('Checking your session…').waitFor();
  assert.equal(await member.locator('input,form').count(),0);
  await member.evaluate(()=>window.releaseLogout());
  await member.getByText(/couldn’t confirm sign-out/).waitFor();
  assert.equal(await member.locator('input,form').count(),0);
  await member.getByRole('button',{name:'Check session'}).click();
  await member.getByRole('button',{name:'Open my Cupcake',exact:true}).waitFor();
  await member.evaluate(()=>{window.accountFixture.failLogout=false;});
  await member.getByText('Sign out here instead').click();
  await member.getByRole('button',{name:'Sign out to create a new account'}).click();
  await member.getByRole('form',{name:'Create a free Cupcake account'}).waitFor();
  assert.equal(await member.getByRole('checkbox').isChecked(),false);
  assert.equal(await member.evaluate(()=>window.accountFixture.requests.filter(r=>r.route==='sign-out').length),2);
  assert.equal(await member.evaluate(()=>localStorage.getItem('synthetic-account-server')),null);
  await member.getByRole('button',{name:'Already have an account? Sign in'}).click();
  await member.getByRole('button',{name:'Sign in',exact:true}).waitFor();
  assert.equal(requests.filter(r=>r.body.invite_token===SELF&&r.route!=='invitations/preview').length,0);
  await privacyWindow(member);
  await safe(member);
  await signedIn.close();
  const interrupted=await context();
  const lost=interrupted.page;
  await lost.goto(link);
  await lost.getByLabel('Your email',{exact:true}).fill('interrupted@example.invalid');
  await lost.getByLabel('Your name',{exact:true}).fill('Interrupted Tester');
  await lost.getByLabel('Password',{exact:true}).fill('Synthetic password 123!');
  await lost.getByRole('checkbox').check();
  await lost.getByRole('button',{name:'Create free account',exact:true}).click();
  const notice=lost.getByRole('heading',{name:'Cupcake couldn’t confirm signup'});
  await notice.waitFor();
  await lost.waitForFunction(()=>document.activeElement?.getAttribute('aria-describedby')==='cc-signup-help');
  assert.equal(await lost.locator('form,input').count(),0);
  assert.equal(await lost.getByRole('button').count(),1);
  await lost.getByRole('button',{name:'Go to Cupcake sign-in'}).click();
  await lost.getByRole('button',{name:'Sign in',exact:true}).waitFor();
  assert.equal(await lost.locator('input[type=password]').first().inputValue(),'');
  assert.deepEqual(await lost.evaluate(()=>window.accountFixture.requests
    .filter(r=>['invitations/redeem','sign-in'].includes(r.route)).map(r=>r.route)),['invitations/redeem']);
  await safe(lost);
  await interrupted.context.close();
  const remaining=await context();
  await remaining.page.goto(link);
  await remaining.page.getByLabel('Your email',{exact:true}).waitFor();
  mkdirSync('/tmp/cupcake-invitation-evidence',{recursive:true});
  for (const id of ['a','b']){
    const {context:ctx,page}=await context();
    const owner=id==='a'?A:B;
    await mockIntake(page,owner);
    if(guidedInterview)await page.exposeFunction('syntheticVoiceServer',(account,route)=>{
      assert.equal(account,owner);
      if(route==='voice/list')return ok({sessions:[]});
      assert.equal(route,'voice/config');
      return ok({available:true,intakeAvailable:true,audioFits:true,maxSeconds:60,reservedMicros:200000,
        intakeQuote:{available:true,intakeAvailable:true,maxSeconds:75,reservedMicros:250000,allowanceLimited:true}});
    });
    await page.exposeFunction('syntheticPhoneServer',(account,body)=>{
      assert.equal(account,owner);
      assert.equal(body.action,'phone_contact_get');
      return ok({contact:{revision:0,maskedPhone:null,approved:false,approvedAt:null,revokedAt:null,
        verifiedAt:null,eligible:false,consentVersion:'cupcake-phone-v1'}});
    });
    await page.goto(link);
    const create=page.getByRole('button',{name:'Create free account',exact:true});
    await create.waitFor();
    assert.equal(new URL(page.url()).hash,'');
    assert.equal(new URL(page.url()).search,'?assistant=cupcake');
    assert.ok(await create.isDisabled());
    assert.equal(await page.getByRole('checkbox').isChecked(),false);
    assert.equal(await page.locator('input[type=tel],select').count(),0);
    assert.doesNotMatch(await page.locator('main').innerText(),/example.invalid|accepted once|a tester/i);
    assert.match(await page.locator('main').innerText(),/name, email and connection status/);
    if(id==='a'){
      for(const width of [320,390,1280]){
        await page.setViewportSize({width,height:width===320?640:844});
        await page.evaluate(()=>document.fonts.ready);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        if(width===390)assert.ok(await create.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
        await page.screenshot({path:'/tmp/cupcake-invitation-evidence/shared-'+engine.name()+'-'+width+'.png',fullPage:true,animations:'disabled'});
      }
      await page.setViewportSize({width:390,height:844});
    }
    await page.getByText('Pilot disclosure',{exact:true}).click();
    await page.getByText('Synthetic adult pilot disclosure for shared signups.').waitFor();
    await page.getByText('Pilot disclosure',{exact:true}).click();
    await privacyWindow(page);
    assert.equal(await page.getByRole('checkbox').isChecked(),false);
    const password=page.getByLabel('Password',{exact:true});
    const email=page.getByLabel('Your email',{exact:true});
    await page.getByLabel('Your name',{exact:true}).fill(id.toUpperCase()+' Tester');
    await email.fill(id+'@example.invalid');
    await password.fill('12345678901');
    await page.getByText(/1 more needed/).waitFor();
    assert.ok(await create.isDisabled());
    await password.fill('Synthetic password 123!');
    await password.press('Enter');
    assert.equal(await page.getByRole('checkbox').evaluate(el=>el===document.activeElement&&!el.checked),true);
    assert.equal(await page.evaluate(()=>window.accountFixture.requests.filter(r=>r.route==='invitations/redeem').length),0);
    await page.getByText(/check the 18\+ box/).waitFor();
    await page.getByRole('button',{name:'Show password'}).click();
    assert.equal(await password.getAttribute('type'),'text');
    await page.getByRole('button',{name:'Hide password'}).click();
    assert.ok(await create.isDisabled());
    await page.getByRole('checkbox').check();
    if(id==='a'){
      await email.fill('conflict@example.invalid');
      await create.click();
      await page.getByText(/Couldn’t create this account/).waitFor();
      await page.waitForFunction(()=>document.activeElement?.getAttribute('role')==='alert');
      assert.match(await page.getByRole('alert').innerText(),/Re-enter your password/);
      assert.equal(await password.inputValue(),'');
      assert.equal(selfMembers.size,0);
      await email.fill(id+'@example.invalid');
      await password.fill('Synthetic password 123!');
    }
    await create.click();
    const form=await assertFirstVisit(page,'Cupcake');
    if(guidedInterview){
      await interviewJourney(page,id,engine,writes,skipNote);
      await safe(page); await ctx.close();
      console.log('PASS interview signup and '+(id==='a'?'confirmed retry':'draft resume'),engine.name());
      continue;
    }
    await choice(form,'Activity').click();
    const save=choice(form,'Save and continue');
    if(id==='b'){
      await tone(form,'Challenge').click();
      assert.equal(await tone(form,'Challenge').getAttribute('aria-pressed'),'true');
      await page.evaluate(()=>{window.badRead='tone';});
      await save.click();
      await form.getByText(/Couldn’t verify/).waitFor();
      assert.equal(await page.getByRole('form',{name:'First Quick note'}).count(),0);
    }
    await save.click();
    await skipNote(page);
    const posts=await writes(page);
    assert.equal(posts.length,id==='a'?1:2);
    assert.equal(posts[0].headers['x-cupcake-account-context'],owner);
    assert.deepEqual(posts[0].body.answers,{goal:'Move more often',coachingStyle:'direct',dietaryPreferences:[],foodsToAvoid:[],
      guided:id==='a'?{avatar:'roxy',engagement:'coach'}:{avatar:'roxy',engagement:'partner',engagementFor:'roxy'}});
    if(id==='b') assert.deepEqual(posts[0].body,posts[1].body);
    assert.deepEqual(await page.evaluate(()=>window.accountFixture.requests.filter(r=>r.route==='sign-in').map(r=>r.body.email)),[id+'@example.invalid']);
    await safe(page);
    await ctx.close();
  }
  assert.equal(selfMembers.size,2);
  const stale=remaining.page;
  await stale.getByLabel('Your email',{exact:true}).fill('late@example.invalid');
  await stale.getByLabel('Your name',{exact:true}).fill('Late Tester');
  await stale.getByLabel('Password',{exact:true}).fill('Synthetic password 123!');
  await stale.getByRole('checkbox').check();
  await stale.getByRole('button',{name:'Create free account',exact:true}).click();
  await stale.getByText(/can’t accept more signups/).waitFor();
  assert.equal(await stale.locator('form').count(),0);
  await stale.getByRole('button',{name:'Go to Cupcake sign-in'}).click();
  await stale.getByRole('button',{name:'Sign in',exact:true}).waitFor();
  assert.equal(await stale.evaluate(()=>window.accountFixture.requests.filter(r=>r.route==='invitations/redeem').length),1);
  await stale.goto('about:blank');
  await stale.goto(link);
  await stale.getByText(/This invitation is unavailable/).waitFor();
  assert.equal(await stale.locator('form').count(),0);
  await stale.getByRole('button',{name:'Go to Cupcake sign-in'}).click();
  await stale.getByRole('button',{name:'Sign in',exact:true}).waitFor();
  assert.equal(await stale.evaluate(()=>window.accountFixture.requests.filter(r=>r.route==='invitations/redeem').length),0);
  await safe(stale);
  await remaining.context.close();
  assert.equal(grantCount,0);
  console.log('PASS: private two-member link uses self-entered identities, independent coach settings, explicit Challenge opt-in, no account linking, explicit disclosure, safe conflicts and exhaustion');
}
try{
  await publicPrivacy(browser, base);
  await sharedSignup();
  const coachBrowser=await context(),coachPage=coachBrowser.page;await coachPage.goto(base+'/cupcake/account');await login(coachPage,'b');await openReports(coachPage);
  assert.equal(await coachPage.getByRole('region',{name:'Account deletion request'}).count(),0);
  await privacyWindow(coachPage,true);
  await coachPage.getByRole('tab',{name:'My sharing & clients',exact:true}).click();
  await coachPage.locator('.cc-pilot-disclosure > summary').click();
  await coachPage.getByRole('button',{name:'My clients & invitations',exact:true}).click();
  await coachPage.getByRole('button',{name:'Create a link for two',exact:true}).click();
  const shared=coachPage.getByLabel('Two-person signup link',{exact:true});
  assert.equal(await shared.inputValue(),base+'/cupcake/account?assistant=cupcake#invite='+SELF);
  assert.equal(requests.filter(r=>r.route==='coach/invitations/create'&&r.body.self_signup===true).length,1);
  await coachPage.getByRole('button',{name:'Hide private link',exact:true}).click();
  assert.equal(await shared.count(),0);
  await safe(coachPage);
  console.log('PASS: coach can copy and hide the shared link without collecting any names or addresses');
  await coachPage.getByLabel('Client email',{exact:true}).fill('a@example.invalid');
  await coachPage.getByLabel('Suggested assistant',{exact:true}).selectOption('cupcake');await coachPage.getByRole('button',{name:'Create private invitation link',exact:true}).click();
  const link=await coachPage.getByLabel('One-time invitation link',{exact:true}).inputValue();assert.equal(link,base+'/cupcake/account#invite='+TOKEN);assert.equal(pendingToken,TOKEN);
  assert.match(await coachPage.locator('.cc-invitation-secret').innerText(),/Copy invitation link/);await coachPage.getByRole('button',{name:'Copy invitation link',exact:true}).click();
  await coachPage.getByRole('button',{name:'Hide private link',exact:true}).click();assert.equal(await coachPage.getByLabel('One-time invitation link',{exact:true}).count(),0);
  assert.match(await coachPage.getByRole('region',{name:'My clients and invitations'}).innerText(),/expired/);assert.match(await coachPage.getByRole('region',{name:'My clients and invitations'}).innerText(),/revoked/);await safe(coachPage);
  console.log('PASS: enabled coach creates email-bound expiring link once, previews preset, copies/hides privately and sees invitation states');

  const clientBrowser=await context({width:320,height:800}),client=clientBrowser.page;await client.goto(link);await client.getByRole('heading',{name:'Your Cupcake invitation',exact:true}).waitFor();await client.getByText('Synthetic B',{exact:true}).waitFor();
  assert.equal(new URL(client.url()).hash,'');assert.equal(new URL(client.url()).search,'');assert.equal(relationships.length,0);assert.equal(grantCount,0);
  await privacyWindow(client);
  await client.getByRole('button',{name:'I already have an account',exact:true}).click();await client.getByLabel('Invited email',{exact:true}).fill('a@example.invalid');await client.getByLabel('Your password',{exact:true}).fill('Synthetic password 123!');await client.getByLabel('Confirm assistant preset',{exact:true}).selectOption('cupcake');await client.getByLabel('I am 18 or older and accept this pilot disclosure.',{exact:true}).check();
  await client.getByRole('button',{name:'Sign in to accept',exact:true}).click();await client.getByRole('button',{name:'Accept invitation',exact:true}).click();await client.getByRole('heading',{name:'You’re connected',exact:true}).waitFor();assert.equal(relationships.length,1);assert.equal(grantCount,0);
  assert.equal(await client.getByRole('form',{name:'Optional personal setup'}).count(),0);
  assert.equal(await client.locator('form form').count(),0);assert.equal(await client.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await client.getByRole('button',{name:'Open my Cupcake',exact:true}).click();await openReports(client);await client.locator('.cc-pilot-disclosure > summary').click();await client.getByRole('button',{name:'Sharing controls',exact:true}).click();
  const recipient=client.getByLabel('Share my data with',{exact:true});await recipient.selectOption('relationship-one');
  const report=client.getByLabel('Share my clean health report',{exact:true}),photos=client.getByLabel('Share original meal photos (separate permission)',{exact:true});assert.equal(await report.isChecked(),false);assert.equal(await photos.isChecked(),false);assert.equal(await client.getByRole('button',{name:'Share selected data',exact:true}).isEnabled(),false);
  await report.check();await client.getByRole('button',{name:'Share my report',exact:true}).click();await client.getByText('Your sharing is active until the chosen expiry. You can revoke it below.',{exact:true}).waitFor();assert.deepEqual(relationships[0].grants[0].scopes,['clean-report']);assert.equal(await photos.isChecked(),false);assert.equal(await report.isChecked(),false);
  await report.check();await photos.check();await client.getByLabel('Sharing expires in',{exact:true}).selectOption('1');await client.getByRole('button',{name:'Share my report',exact:true}).click();await client.waitForFunction(()=>window.accountFixture.requests.filter(item=>item.route==='sharing/grant').length===2);assert.deepEqual(relationships[0].grants[1].scopes,['clean-report','meal-photo']);
  await client.getByRole('button',{name:'Revoke my sharing',exact:true}).first().click();await client.getByText('Your sharing was revoked.',{exact:true}).waitFor();assert.equal(relationships[0].grants[0].status,'revoked');
  await photos.check();await client.getByRole('button',{name:'Share my meal photos',exact:true}).click();await client.waitForFunction(()=>window.accountFixture.requests.filter(item=>item.route==='sharing/grant').length===3);assert.deepEqual(relationships[0].grants[2].scopes,['meal-photo']);
  mkdirSync('/tmp/cupcake-invitation-evidence',{recursive:true});for(const theme of ['caribbean','rose'])for(const width of [320,390,1280]){await client.setViewportSize({width,height:900});await client.evaluate(theme=>document.querySelector('.cc-app').setAttribute('data-appearance',theme),theme);assert.equal(await client.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await client.evaluate(()=>window.scrollTo(0,0));await client.screenshot({path:`/tmp/cupcake-invitation-evidence/sharing-${theme}-${width}.png`,fullPage:true});}
  await safe(client);console.log('PASS: anonymous POST preview strips fragment, existing intended account accepts, membership shares nothing; clean/photo scopes start off, expire and revoke independently');

  const wrongBrowser=await context(),wrong=wrongBrowser.page;await wrong.addInitScript(()=>localStorage.setItem('synthetic-account-server','acc_synthetic_b'));await wrong.goto(link);await wrong.getByText('Synthetic B',{exact:true}).waitFor();await wrong.getByLabel('Confirm assistant preset',{exact:true}).selectOption('cupcake');await wrong.getByLabel('I am 18 or older and accept this pilot disclosure.',{exact:true}).check();await wrong.getByRole('button',{name:'Accept invitation',exact:true}).click();await wrong.getByText('This invitation is for a different account. Sign in with the intended email.',{exact:true}).waitFor();assert.equal(new URL(wrong.url()).hash,'');assert.equal(grantCount,3);await safe(wrong);
  async function register(fresh) {
    await mockIntake(fresh,B);
    await fresh.goto(base+'/cupcake/account?strict=1#invite='+NEW);
    await fresh.getByLabel('Invited email',{exact:true}).fill('b@example.invalid');
    await fresh.getByLabel('Your name',{exact:true}).fill('My chosen name');
    await fresh.getByLabel('Choose your own password',{exact:true}).fill('Synthetic password 123!');
    await fresh.getByLabel('Confirm assistant preset',{exact:true}).selectOption('matthieu');
    await fresh.getByLabel('I am 18 or older and accept this pilot disclosure.',{exact:true}).check();
  }
  const newBrowser=await context(),fresh=newBrowser.page;
  const phoneCalls=[];
  const blankPhone={revision:0,maskedPhone:null,approved:false,approvedAt:null,revokedAt:null,
    verifiedAt:null,eligible:false,consentVersion:'cupcake-phone-v1'};
  let phone=blankPhone, conflict=false;
  await fresh.exposeFunction('syntheticPhoneServer',(owner,body)=>{
    assert.equal(owner,B);
    phoneCalls.push(body);
    if(body.action==='phone_contact_get')return ok({contact:phone});
    if(conflict){conflict=false;return fail(409,'phone_contact_changed');}
    assert.equal(body.expectedRevision,phone.revision);
    const revision=phone.revision+1;
    switch(body.action) {
      case 'phone_contact_save':
        assert.match(body.phone,/^\+1202555012[34]$/);
        phone={...blankPhone,revision,maskedPhone:'•••• '+body.phone.slice(-4)};break;
      case 'phone_call_consent':
        assert.equal(body.consentVersion,blankPhone.consentVersion);
        phone={...phone,revision,approved:body.approved,approvedAt:body.approved?now:null,revokedAt:body.approved?null:now,eligible:false,verifiedAt:null};break;
      case 'phone_contact_remove':phone={...blankPhone,revision};break;
      default:throw Error('Unexpected phone operation');
    }
    return ok({contact:phone});
  });
  await register(fresh);
  await fresh.getByText('Free pilot access. No payment method needed.').waitFor();
  await fresh.evaluate(()=>{window.accountFixture.failSignIn=true;});await fresh.getByRole('button',{name:'Create account and accept',exact:true}).click();
  await fresh.getByRole('button',{name:'Sign in to my Cupcake',exact:true}).waitFor();assert.equal(await fresh.getByRole('heading',{name:'You’re connected',exact:true}).count(),0);assert.equal(await fresh.getByRole('button',{name:'Create account and accept',exact:true}).count(),0);assert.equal(await fresh.getByLabel('Your password',{exact:true}).inputValue(),'');assert.equal(await fresh.getByLabel('Created account email',{exact:true}).inputValue(),'b@example.invalid');await fresh.getByText(/If you need recovery, leave this invitation/).waitFor();
  await fresh.getByLabel('Your password',{exact:true}).fill('Synthetic password 123!');
  await fresh.getByRole('button',{name:'Sign in to my Cupcake',exact:true}).click();
  const interview=await assertFirstVisit(fresh,'Matthieu');
  const signupRequests=await fresh.evaluate(()=>window.accountFixture.requests);assert.equal(signupRequests.filter(item=>item.route==='invitations/redeem').length,1);assert.equal(signupRequests.filter(item=>item.route==='sign-in').length,2);await safe(fresh);
  console.log('PASS: confirmed signup with failed sign-in clears password, offers sign-in/recovery and retries sign-in without redeeming again');
  const save = choice(interview,'Save and continue');
  await tone(interview,'Playful').click();
  assert.equal(await tone(interview,'Playful').getAttribute('aria-pressed'),'true');
  await choice(interview,'Jade').click();
  assert.equal(await choice(interview,'Jade').getAttribute('aria-pressed'),'true');
  assert.equal(await tone(interview,'Coach').getAttribute('aria-pressed'),'true');
  await choice(interview,'Activity').click();
  assert.equal(await save.isEnabled(),true);
  assert.equal(await interview.getByLabel('Your goal',{exact:true}).inputValue(),'Move more often');
  assert.equal((await writes(fresh)).length, 0);
  for (const width of [320,390,1280]) {
    await fresh.setViewportSize({width,height:width===320?640:844});
    await fresh.evaluate(() => document.fonts.ready);
    assert.equal(await fresh.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const undersized = await interview.locator('button').evaluateAll(nodes => nodes
      .filter(n => n.clientWidth < 44 || n.clientHeight < 44)
      .map(n => [n.getAttribute('aria-label') || n.innerText, n.clientWidth, n.clientHeight]));
    assert.deepEqual(undersized,[],`First-visit buttons at ${width}px`);
    await fresh.screenshot({path:'/tmp/cupcake-invitation-evidence/first-visit-'+engine.name()+'-'+width+'.png', animations:'disabled', fullPage:true});
  }
  await interview.getByLabel('Your goal').fill('Walk with my dog');
  await fresh.evaluate(() => {window.badRead = true;});
  await save.click();
  await interview.getByRole('alert').filter({hasText:/Couldn’t verify/}).waitFor();
  assert.equal(await interview.getByLabel('Your goal').inputValue(), 'Walk with my dog');
  await save.click();
  await skipNote(fresh);
  const posts = await writes(fresh);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].body.requestId, posts[1].body.requestId);
  assert.ok(posts.every(({headers,body}) => headers['x-cupcake-account-context'] === B
    && body.schemaVersion === 1 && body.expectedRevision === 0 && body.status === 'complete' && body.confirmed === true && !('voiceSessionId' in body)));
  assert.match(posts[0].body.requestId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.deepEqual(posts[0].body.answers, {goal:'Walk with my dog',coachingStyle:'gentle',dietaryPreferences:[],foodsToAvoid:[],
    guided:{avatar:'jade',engagement:'coach'}});
  assert.equal(await fresh.evaluate(() => window.accountFixture.micRequests), 0);
  assert.equal(grantCount,3);
  const settings = await openAccountSettings(fresh);
  await settings.getByText('Phone check-ins',{exact:true}).click();
  const contact=fresh.getByRole('region',{name:'Optional phone check-ins'});
  const phoneButton=name=>contact.getByRole('button',{name,exact:true});
  await contact.getByText(/Voice history.*Find updates to review/).waitFor();
  await contact.getByText(/won’t start a call or send a text/).waitFor();
  const field=contact.getByLabel('Mobile number',{exact:true});
  await field.waitFor();
  for(const width of [320,390,1280]){
    await fresh.setViewportSize({width,height:width===320?640:844});
    assert.equal(await fresh.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await fresh.screenshot({path:'/tmp/cupcake-invitation-evidence/phone-'+engine.name()+'-'+width+'.png',fullPage:true,animations:'disabled'});
  }
  await fresh.setViewportSize({width:390,height:844});
  await field.fill('123');
  await phoneButton('Save number').click();
  await contact.getByRole('alert').waitFor();
  assert.ok(phoneCalls.every(({action})=>action==='phone_contact_get'));
  await field.fill('+1 (202) 555-0123');
  await phoneButton('Save number').click();
  await contact.getByText('•••• 0123').waitFor();
  const approve=phoneButton('Approve phone check-ins');
  assert.ok(await approve.isDisabled());
  await contact.getByRole('checkbox').check();
  assert.equal(phoneCalls.at(-1).action,'phone_contact_save');
  await approve.click();
  await contact.getByText('Verification pending').waitFor();
  await contact.getByText('Private verification details').click();
  await contact.getByText(B,{exact:true}).waitFor();
  console.log('PASS: phone opt-in lives in Settings with separate number save and approval before independent verification');
  await phoneButton('Change number').click();
  await field.fill('+12025550124');
  conflict=true;
  await phoneButton('Save new number').click();
  await contact.getByText(/phone settings changed elsewhere/).waitFor();
  await phoneButton('Reload phone settings').click();
  await phoneButton('Change number').click();
  await field.fill('+12025550124');
  await phoneButton('Save new number').click();
  await contact.getByText('•••• 0124').waitFor();
  assert.ok(await approve.isDisabled());
  await contact.getByRole('checkbox').check();
  await approve.click();
  await contact.getByText('Verification pending').waitFor();
  // Simulate the separate coordinator's verification. No app action can verify or place a call.
  phone={...phone,verifiedAt:now,eligible:true,revision:phone.revision+1};
  await settings.getByText('Phone check-ins',{exact:true}).click();
  await contact.waitFor({state:'detached'});
  await settings.getByText('Phone check-ins',{exact:true}).click();
  await contact.getByText('Eligible for calls').waitFor();
  await phoneButton('Revoke call permission').click();
  await contact.getByText(/Permission revoked/).waitFor();
  assert.equal(phone.verifiedAt,null);
  await phoneButton('Remove number').click();
  await phoneButton('Keep number').click();
  await phoneButton('Remove number').click();
  await phoneButton('Remove and turn off calls').click();
  await field.waitFor();
  assert.equal(phone.maskedPhone,null);
  assert.ok(await fresh.evaluate(()=>![...Object.values(localStorage),...Object.values(sessionStorage)].join().includes('202555012')));
  const phoneRequests=await fresh.evaluate(()=>window.accountFixture.requests.filter(item=>(item.body.action?.startsWith('phone_contact_')||item.body.action==='phone_call_consent')));
  assert.ok(phoneRequests.length>0 && phoneRequests.every(req=>req.headers['x-cupcake-account-context']===B));
  assert.deepEqual(phoneCalls.filter(c=>c.action==='phone_call_consent').map(c=>c.approved),[true,true,false]);
  console.log('PASS: account-bound phone settings, edit conflict, new number reset, verified status, revoke and confirmed removal');
  const group = settings.locator('.cc-settings-group').filter({has:fresh.getByText('Personal setup',{exact:true})});
  if (!await group.evaluate(details => details.open)) await group.locator('summary').click();
  await group.getByRole('button',{name:'Review my preferences'}).click();
  const review = fresh.getByRole('dialog',{name:'Personal setup'});
  assert.equal(await review.getByLabel('Your goal').inputValue(),'Walk with my dog');
  assert.equal(await review.getByLabel('Coaching style').inputValue(),'gentle');
  await safe(fresh);
  console.log('PASS: opt-in first visit with editable focus, tone preview, owner-confirmed readback and idempotent retry');
  for (const mode of ['skip','interrupted']) {
    const {context:ctx,page}=await context();
    await register(page);
    await page.getByRole('button',{name:'Create account and accept',exact:true}).click();
    await assertFirstVisit(page,'Matthieu');
    await setup(page).getByRole('button',{name:'Meals'}).click();
    if (mode==='skip') await setup(page).getByRole('button',{name:'Skip for now'}).click();
    else await page.reload();
    await page.getByRole('button',{name:'Go to Today'}).first().waitFor();
    assert.equal(await setup(page).count(),0);
    assert.equal(await page.getByRole('form',{name:'First Quick note'}).count(),0);
    assert.ok(await page.evaluate(()=>window.accountFixture.requests.every(item=>!item.body.action?.startsWith('phone_') || item.body.action==='phone_contact_get')));
    assert.equal((await writes(page)).length,0);
    assert.equal(await page.evaluate(() => window.accountFixture.micRequests),0);
    assert.equal(grantCount,3);
    await safe(page);
    await ctx.close();
  }
  console.log('PASS: skipped and interrupted setup opens Today without saving, nagging or sharing');
  const invalidBrowser=await context(),invalid=invalidBrowser.page;await invalid.goto(base+'/cupcake/account#invite=bad');await invalid.getByText('This invitation link is incomplete or invalid. Ask your coach for a new link.',{exact:true}).waitFor();assert.equal(new URL(invalid.url()).hash,'');assert.equal(await invalid.evaluate(()=>window.accountFixture.requests.filter(item=>item.route==='invitations/preview').length),0);await safe(invalid);
  for(const pair of [coachBrowser,clientBrowser,wrongBrowser,newBrowser,invalidBrowser])await pair.context.close();
  console.log('PASS: wrong signed-in account refuses; new account chooses own password and confirmed preset; invalid token clears without preview; both themes at320/390/1280 have no overflow or nested forms');
}finally{await browser.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
