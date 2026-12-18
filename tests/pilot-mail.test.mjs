/** Signed-in settings in a local synthetic browser. No provider or external network. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { openAccountSettings } from './account-menu-navigation.mjs';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-pilot-mail-'));
const server = await createServer({
  cacheDir,
  plugins:[{name:'pilot-mail-test',configureServer(server) {
    server.middlewares.use((req,_res,next)=>{
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  }}],
  define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}},
});
await server.listen();
const base = 'http://127.0.0.1:'+server.httpServer.address().port;
const browser = await chromium.launch({headless:true});
try {
  const context = await browser.newContext({viewport:{width:375,height:812}, serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*', route => new URL(route.request().url()).origin===base ? route.continue() : route.abort());
  await context.addInitScript(()=>localStorage.setItem('synthetic-account-server','acc_synthetic_a'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(9000);
  await page.goto(base+'/cupcake/account');
  await page.waitForFunction(()=>!!window.accountFixture);
  await page.evaluate(()=>{
    const calls = [];
    const mail = window.mailFixture = {calls, enabled:false, verified:false, replied:false, revokeOnly:false};
    const threadId = 'b'.repeat(48);
    window.syntheticMailServer = async(owner,body)=>{
      if (owner!=='acc_synthetic_a') throw Error();
      calls.push(body);
      const result = {available:mail.enabled};
      if (mail.revokeOnly && body.action === 'pilot_mail_status') {
        return {status:200,value:{ok:true,pilotMail:{available:false,revokeOnly:true}}};
      }
      if (body.action === 'pilot_mail_status') Object.assign(result,{
        verified:mail.verified,consentVersion:'cupcake-pilot-mail-v2',expiresAt:2000000000,
      });
      if (body.action === 'pilot_mail_begin') result.verificationRequested = true;
      if (body.action === 'pilot_mail_issue') result.threadId = threadId;
      if (body.action === 'pilot_mail_list') result.threads = mail.replied ? [{threadId,count:1,lastReceivedAt:1800000000}]:[];
      if (body.action === 'pilot_mail_thread') Object.assign(result,{threadId,messages:[{
        text:'Synthetic <img src=x onerror=alert(1)>',position:1,receivedAt:1800000000,
      }]});
      if (body.action === 'pilot_mail_revoke') {
        result.verified = mail.verified = false;
        mail.revokeOnly = false;
      }
      return {status:200,value:{ok:true,pilotMail:result}};
    };
  });
  const card = page.locator('.cc-pilot-mail');
  const button = name=>card.getByRole('button',{name,exact:true});
  await openAccountSettings(page);
  await page.waitForFunction(()=>window.mailFixture.calls.length>0);
  assert.equal(await card.count(),0);
  await page.getByRole('button',{name:'Close settings'}).click();
  await page.evaluate(()=>window.mailFixture.enabled=true);
  await openAccountSettings(page);
  await card.locator('summary').click();
  assert.equal(await button('Send verification email').isDisabled(),true);
  await card.getByRole('checkbox').check();
  await button('Send verification email').click();
  await card.getByText(/Follow the instructions/).waitFor();
  await page.evaluate(()=>window.mailFixture.verified=true);
  await button('Check verification').click();
  await button('Email me a new thread').click();
  await card.getByText(/Check your email/).waitFor();
  await page.evaluate(()=>window.mailFixture.replied=true);
  await button('Refresh replies').click();
  await card.getByRole('button',{name:/1 reply/}).click();
  await card.getByText('Synthetic <img src=x onerror=alert(1)>').waitFor();
  assert.equal(await card.locator('img').count(),0);
  assert.equal(await card.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);
  await button('Turn off email replies').click();
  await button('Cancel').click();
  await button('Turn off email replies').click();
  await button('Turn off and delete replies').click();
  await card.getByText(/Cupcake deleted/).waitFor();
  assert.equal(await card.locator('article').count(),0);
  const calls=await page.evaluate(()=>window.mailFixture.calls);
  assert.deepEqual(calls.filter(c=>c.action==='pilot_mail_begin'), [
    {action:'pilot_mail_begin',consentVersion:'cupcake-pilot-mail-v2',confirmed:true},
  ]);
  for (const operation of ['issue','revoke','thread']) assert.equal(calls.filter(c=>c.action==='pilot_mail_'+operation).length,1);
  // A foreground event clears the previously visible thread. Expiry also
  // removes all action controls requiring an active verification.
  await page.evaluate(()=>window.mailFixture.verified=true);
  await button('Check verification').click();
  await card.getByRole('button',{name:/1 reply/}).click();
  await card.locator('article').waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await card.getByText(/Refresh replies to check/).waitFor();
  assert.equal(await card.locator('article').count(),0);
  await button('Refresh replies').click();
  await card.getByRole('button',{name:/1 reply/}).click();
  await card.locator('article').waitFor();
  await page.evaluate(()=>{
    window.originalNow=Date.now;
    Date.now=()=>2000000000001;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await card.getByText(/Email verification expired/).waitFor();
  assert.equal(await card.locator('article').count(),0);
  await page.evaluate(()=>{
    Date.now=window.originalNow;
    Object.assign(window.mailFixture,{enabled:false, revokeOnly:true, callsBeforeRemoval:window.mailFixture.calls.length});
  });
  await page.getByRole('button',{name:'Close settings'}).click();
  await openAccountSettings(page);
  await card.locator('summary').click();
  await card.getByText('Email replies unavailable').waitFor();
  assert.equal(await card.getByRole('checkbox').count(),0);
  assert.equal(await card.getByRole('button').count(),1);
  assert.equal(await card.locator('article').count(),0);
  await button('Turn off email replies').click();
  await button('Turn off and delete replies').click();
  await card.getByText(/Cupcake deleted/).or(card.filter({hasText:/Cupcake deleted/})).first().waitFor();
  assert.equal(await card.getByRole('button').count(),0);
  const removal = await page.evaluate(()=>window.mailFixture.calls.slice(window.mailFixture.callsBeforeRemoval));
  assert.deepEqual(removal.filter(c=>c.action!=='pilot_mail_status'),[{action:'pilot_mail_revoke'}]);
  assert.deepEqual(errors,[]);
  console.log('PASS Cupcake mobile email settings, hidden default, explicit consent, thread safety, revoke and isolation');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
