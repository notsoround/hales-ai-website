// Only fictional accounts and local fixtures. No external network, messages or calls.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { openAccountSettings } from './account-menu-navigation.mjs';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-phone-proof-'));
const server = await createServer({
  cacheDir,
  plugins:[{ name:'synthetic-phone', configureServer(vite) {
    vite.middlewares.use((req,_res,next)=>{
      if (req.url?.split('?')[0] === '/cupcake/account') req.url='/tests/account-browser-preview.html';
      next();
    });
  }}],
  define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}},
});
await server.listen();
const base = new URL(server.resolvedUrls.local[0]).origin;
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));

async function run(engine) {
  const browser = await engine.launch({headless:true});
  try {
    const ctx = await browser.newContext({viewport:{width:320,height:568},serviceWorkers:'block'});
    await ctx.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    await ctx.addInitScript(()=>sessionStorage.setItem('synthetic-legacy-seeded','1'));
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors=[], requests=[], checks=[];
    page.on('pageerror',error=>errors.push(error.message));
    let mode='disabled';
    const ok=value=>({status:200,value:{ok:true,...value}});
    const fail=status=>({status,value:{ok:false,error:'phone_proof_unavailable'}});
    const challengeId='b'.repeat(32), code='012345';
    let contact={revision:2,maskedPhone:'•••• 0123',approved:true,approvedAt:Date.now()/1000,
      revokedAt:null,verifiedAt:null,eligible:false,consentVersion:'cupcake-phone-v1'};
    await page.exposeFunction('syntheticPhoneServer',(owner,body)=>{
      assert.equal(owner,'acc_synthetic_a');
      if (body.action==='phone_contact_get') return ok({contact});
      assert.deepEqual(body,{action:'phone_call_consent',approved:false,consentVersion:'cupcake-phone-v1',expectedRevision:2});
      contact={...contact,approved:false,approvedAt:null,revokedAt:Date.now()/1000,revision:3};
      return ok({contact});
    });
    await page.exposeFunction('syntheticProofServer',(owner,body)=>{
      requests.push(body);
      assert.equal(owner,'acc_synthetic_a');
      switch(body.action) {
        case 'phone_proof_status':
          assert.deepEqual(body,{action:'phone_proof_status'});
          if (mode==='missing') return fail(503);
          if (mode==='pending') return ok({phoneProof:{available:false,state:'operator_confirmation_required',expiresAt:Date.now()/1000+120}});
          return ok({phoneProof:{available:mode!=='disabled'}});
        case 'phone_proof_start':
          assert.deepEqual(body,{action:'phone_proof_start',expectedRevision:2,sendRequested:true});
          if (mode==='lost') return {status:504,value:{}};
          return ok({phoneProof:{challengeId,expiresAt:Date.now()/1000+(mode==='expired'?1:300)}});
        case 'phone_proof_check':
          checks.push(body.code);
          assert.deepEqual(body,{action:'phone_proof_check',expectedRevision:2,challengeId,code:body.code});
          return body.code===code ? ok({phoneProof:{state:'operator_confirmation_required'}}) : fail(409);
        default: throw Error('Unexpected verification action');
      }
    });
    await page.goto(base+'/cupcake/account',{timeout:30000});
    await page.getByRole('textbox',{name:'Email',exact:true}).fill('a@example.invalid');
    await page.getByLabel('Password',{exact:true}).fill('Synthetic password 123!');
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    const settings=await openAccountSettings(page);
    const toggle=settings.getByText('Phone check-ins',{exact:true});
    const panel=page.getByRole('region',{name:'Optional phone check-ins'});
    const proof=panel.getByRole('region',{name:'Text verification'});
    const button=name=>panel.getByRole('button',{name,exact:true});
    const send=button('Text me a code');
    const field=panel.getByLabel('Six-digit code');
    const starts=()=>requests.filter(row=>row.action==='phone_proof_start').length;
    const open=async next=>{
      if (await panel.isVisible()) { await toggle.click(); await panel.waitFor({state:'detached'}); }
      mode=next;
      await toggle.click();
      await panel.getByText('Verification pending').waitFor();
    };
    const sendOnce=async next=>{
      await open(next);
      await send.waitFor();
      const before=starts();
      assert.ok(await send.isDisabled());
      await proof.getByRole('checkbox').check();
      assert.equal(starts(),before);
      await send.evaluate(el=>{el.click();el.click();});
      if (next==='lost') await proof.getByRole('alert').waitFor();
      else await field.waitFor();
      assert.equal(starts(),before+1);
    };
    assert.equal(requests.length,0);
    for (const next of ['disabled','missing']) {
      await open(next);
      await panel.getByText('Private verification details').click();
      assert.equal(await proof.count(),0);
    }
    await open('enabled');
    await button('Skip text verification').click();
    assert.equal(await proof.count(),0);
    assert.equal(starts(),0);
    await sendOnce('lost');
    assert.equal(await field.count(),0);
    await sendOnce('expired');
    await proof.getByText(/five-minute window has ended/).waitFor();
    assert.equal(await field.count(),0);
    await sendOnce('enabled');
    await field.fill('654321');
    await button('Cancel verification').click();
    assert.equal(await proof.count(),0);
    assert.deepEqual(checks,[]);
    await sendOnce('enabled');
    assert.equal(await field.inputValue(),'');
    await field.fill('12345');
    assert.ok(await button('Check code').isDisabled());
    await field.fill('123456');
    await button('Check code').click();
    await proof.getByRole('alert').waitFor();
    assert.equal(await field.inputValue(),'');
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await field.fill(code);
    await button('Check code').evaluate(el=>{el.click();el.click();});
    await proof.getByText(/Code accepted.*Calls are still off/).waitFor();
    assert.deepEqual(checks,['123456',code]);
    assert.equal(await field.count(),0);
    assert.equal(await panel.getByText('Eligible for calls').count(),0);
    assert.ok(await page.evaluate(([id,otp])=>{
      const serialized=JSON.stringify([localStorage,sessionStorage,location.href,document.body.innerText]);
      return !serialized.includes(id)&&!serialized.includes(otp);
    },[challengeId,code]));
    mode='pending';
    const reads=()=>requests.filter(row=>row.action==='phone_proof_status').length;
    const before=reads();
    const priorDeadline=await proof.getByRole('status').innerText();
    await button('Refresh phone status').click();
    await page.waitForFunction((n)=>window.accountFixture.requests
      .filter(r=>r.body.action==='phone_proof_status').length>n,before);
    await proof.getByText(priorDeadline,{exact:true}).waitFor({state:'detached'});
    await proof.getByText(/Code accepted.*Calls are still off/).waitFor();
    assert.equal(reads(),before+1);
    assert.equal(await send.count(),0);
    await button('Revoke call permission').click();
    await panel.getByText('Calls off').waitFor();
    assert.equal(await proof.count(),0);
    assert.equal(starts(),4);
    const after=reads();
    await toggle.click();
    await panel.waitFor({state:'detached'});
    await toggle.click();
    await panel.getByText('Calls off').waitFor();
    assert.equal(await proof.count(),0);
    assert.equal(reads(),after);
    assert.deepEqual(errors,[]);
    console.log('PASS '+engine.name()+' · phone proof, unavailable service, opt-in, expiry, wrong code, pending coordinator, revoke and 320px fit');
  } finally { await browser.close(); }
}
try { for (const engine of [pw.chromium,pw.webkit]) await run(engine); }
finally { await server.close(); rmSync(cacheDir,{recursive:true,force:true}); }
