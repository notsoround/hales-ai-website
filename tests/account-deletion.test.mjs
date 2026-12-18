import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-deletion-'));
const server = await createServer({ cacheDir, plugins: [{ name: 'synthetic-deletion-root', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html'; next(); }); } }], define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_DELETION': '"true"', 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen(); const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const engine = process.env.PLAYWRIGHT_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch({ headless: true });
const A = 'acc_synthetic_a', B = 'acc_synthetic_b', scope = 'account-delete-request-2026-11-07-v1';
const identities = Object.fromEntries([A, B].map(owner => [owner, { account_id: owner, email: `${owner.at(-1)}@example.invalid`, name: 'Synthetic ' + owner.at(-1).toUpperCase() }]));
const disclosure = {version:scope, effect:'Access closes on confirmation.', progress:'Deletion is a request.',
  retention:'Simulated retention terms.', before:'Download originals.', irreversible:'Deletion cannot be undone.',
  receipt:'Check on this device.', availability:'Synthetic pilot',timeline:'Synthetic review in 3 days.',completion_notice:'Synthetic confirmation by email.'};
let mode='normal';
const records = new Map(), requests = [];
async function syntheticDeletionServer(owner, route, body) {
  const verb = route.split('/').at(-1), now = Math.floor(Date.now()/1000);
  requests.push({owner,verb});
  assert.match(body.request_id,/^[a-f0-9-]{36}$/);
  assert.match(body.receipt_token,/^cd_[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(Object.keys(body).sort(),['request_id','receipt_token',...(verb==='status'?[]:['scope_version']),
    ...(verb==='confirm'?['confirmation','current_password']:[])].sort());
  if (verb !== 'status') assert.equal(body.scope_version,scope);
  let record = records.get(body.request_id);
  if (verb === 'prepare' && mode==='offline') return {status:503,value:{ok:false,error:'account_deletion_not_ready'}};
  if (verb === 'prepare') {
    record ||= {owner,token:body.receipt_token,deletion:{scope_version:scope,request_id:body.request_id,state:'prepared',access_closed:false,
      confirmed_at:null,deletion_completed:false,data_erased:false,prepare_expires_at:now+900,receipt_expires_at:now+604800}};
    records.set(body.request_id,record);
  }
  if (!record || record.token !== body.receipt_token || (owner && record.owner !== owner))
    return {status:404,value:{ok:false,error:'deletion_receipt_not_found'}};
  if (verb === 'status') return {status:200,value:{ok:true,deletion:{...record.deletion,...(mode==='erasure'?{data_erased:true}:{})},
    ...(mode==='leak'?{identity:identities[A]}:{})}};
  if (verb === 'prepare') return {status:200,value:{ok:true,identity:identities[mode==='mismatch'?B:owner],deletion:record.deletion,
    disclosure:{...disclosure,...(mode==='unavailable'?{availability:'Source only'}:{})}}};
  assert.equal(verb,'confirm');
  assert.equal(body.confirmation,'DELETE MY ACCOUNT AND DATA');
  assert.equal(body.current_password,'Synthetic password 123!');
  Object.assign(record.deletion,{state:'requested',access_closed:true,confirmed_at:now});
  return {status:200,value:{ok:true,identity:identities[owner],deletion:record.deletion},dropResponse:mode==='lost',closeOwner:true};
}
async function open(deep) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } }); await context.exposeFunction('syntheticDeletionServer', syntheticDeletionServer);
  if (engine === webkit) await context.addInitScript(() => sessionStorage.setItem('synthetic-legacy-seeded','1'));
  const page = await context.newPage(); page.setDefaultTimeout(10000); page.on('dialog', dialog => dialog.accept());void page.addLocatorHandler(page.locator('dialog.nx-confirm'),async()=>{await page.locator('dialog.nx-confirm [data-answer=yes]').click();});
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.goto(base + "/cupcake/account" + (deep ? "#delete-account" : "")); await page.getByRole('heading', { name: 'Sign in to Cupcake', exact: true }).waitFor();
  return { context, page, errors };
}
async function login(page, owner = 'a') { await page.getByLabel('Email', { exact: true }).fill(owner + '@example.invalid'); await page.getByLabel('Password', { exact: true }).fill('Synthetic password 123!'); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await page.getByText('MyCupcake — Synthetic ' + owner.toUpperCase(), { exact: true }).first().waitFor(); }
try {
  for (const deep of [true,false]) {
    const {page,context,errors}=await open(deep);
    await login(page);
    if (!deep) {
      const settings=await openAccountSettings(page);
      await settings.getByText('Delete account and data',{exact:true}).first().click();
    }
    const region=page.getByRole('region',{name:'Account deletion request'});
    const review=region.getByRole('button',{name:'Review deletion request'});
    await review.waitFor();
    assert.equal(new URL(page.url()).hash,'');
    const check=region.getByRole('button',{name:'Check deletion receipt'});
    const submit=region.getByRole('button',{name:'Close access and request deletion'});
    mode='offline';
    await review.click();
    await region.getByText(/Deletion requests are unavailable/).waitFor();
    assert.equal(await submit.count(),0);
    const savedId=await page.evaluate(()=>window.accountFixture.requests.find(r=>r.route==='privacy/delete/prepare').body.request_id);
    mode='normal';
    await check.click();
    await region.getByText(/receipt is unavailable/).waitFor();
    for (const bad of ['mismatch','unavailable']) {
      mode=bad;
      await review.click();
      await region.getByRole('alert').waitFor();
      assert.equal(await submit.count(),0);
      mode='normal';
      await check.click();
      await region.getByText(/Review prepared/).waitFor();
    }
    await review.click();
    await region.getByText(/Synthetic review/).waitFor();
    assert.ok(records.has(savedId),'reuses the same receipt after an outage');
    await region.getByLabel('Current password for deletion').fill('Synthetic password 123!');
    assert.ok(await submit.isDisabled());
    await region.getByLabel('Type DELETE MY ACCOUNT AND DATA').fill('DELETE MY ACCOUNT AND DATA');
    assert.ok(await submit.isEnabled());
    assert.equal(requests.filter(x=>x.verb==='confirm').length,deep?0:1);
    mode=deep?'normal':'lost';
    await submit.click();
    if (!deep) {
      await region.getByRole('alert').waitFor();
      await page.reload();
    }
    await page.getByRole('heading',{name:'Saved deletion receipt'}).waitFor();
    for (const malformed of ['leak','erasure']) {
      mode=malformed;
      await check.click();
      await region.getByRole('alert').waitFor();
      assert.equal(await region.getByText(/Deletion requested/).count(),0);
    }
    mode='normal';await check.click();
    await region.getByText(/This receipt cannot verify/).waitFor();
    assert.equal(requests.at(-1).owner,null);
    await login(page,'b');
    const settings=await openAccountSettings(page);
    await settings.getByText('Delete account and data',{exact:true}).first().click();
    await review.waitFor();
    assert.equal(await check.count(),0);
    assert.equal(await page.evaluate(()=>window.accountFixture.legacyReads),0);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  assert.equal(records.size,2);
  assert.equal(requests.filter(x=>x.verb==='confirm').length,2);
  console.log('PASS • simulated account deletion review, request, signed-out status, lost reply, invalid claims, second-account isolation');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
