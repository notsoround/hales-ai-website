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
const server = await createServer({ cacheDir, plugins: [{ name: 'synthetic-deletion-root', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html'; next(); }); } }], define: { 'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY': '"true"', 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen(); const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const engine = process.env.PLAYWRIGHT_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch({ headless: true });
const A = 'acc_synthetic_a', B = 'acc_synthetic_b', scope = 'manual-deletion-v1';
const identities = Object.fromEntries([A, B].map(owner => [owner, { account_id: owner, email: `${owner.at(-1)}@example.invalid`, name: 'Synthetic ' + owner.at(-1).toUpperCase() }]));
let mode='normal', writes=0;
const records=new Map();
async function syntheticDeletionServer(owner,route,body) {
  assert.match(route,/^privacy\/delete\/manual\/(request|status)$/);
  if(mode==='offline') return {status:503,value:{ok:false,error:'manual_deletion_not_ready'}};
  if(route.endsWith('/request')){
    assert.deepEqual(body,{scope_version:'manual-deletion-v1',confirmation:'DELETE MY ACCOUNT',current_password:'Synthetic password 123!'});
    if(mode==='badPassword')return {status:403,value:{ok:false,error:'deletion_password_incorrect'}};
    writes++;
    records.set(owner,'384423fc-4d9f-44f8-b34b-f75c63d1bf80');
  } else assert.deepEqual(body,{});
  const id=records.get(owner);
  return {status:200,dropResponse:mode==='lost', value:{ok:true,identity:identities[mode==='mismatch'?B:owner],manual_deletion:{
    scope_version:'manual-deletion-v1',state:id?'requested':'none',request_id:id||null,requested_at:id?Math.floor(Date.now()/1000)-0.375:null,
    access_closed:false,data_erased:mode==='bogus'}}};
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
    await login(page,deep?'a':'b');
    if (!deep) {
      const settings=await openAccountSettings(page);
      await settings.getByText('Delete account and data',{exact:true}).first().click();
    }
    const region=page.getByRole('region',{name:'Account deletion request'});
    const review=region.getByRole('button',{name:'Review request or check status'});
    const submit=region.getByRole('button',{name:'Request permanent deletion'});
    const retry=region.getByRole('button',{name:'Check request status'});
    mode='offline';await review.click();
    await retry.waitFor();
    assert.equal(await submit.count(),0);
    mode='bogus';await retry.click();
    await retry.waitFor();
    assert.equal(await submit.count(),0);
    mode='normal';await retry.click();
    await region.getByRole('button',{name:'Cancel review'}).click();
    const initial=writes;
    await review.click();
    const pw=region.getByLabel('Current password for deletion');
    const type=region.getByLabel('Type DELETE MY ACCOUNT');
    await pw.fill('Synthetic password 123!');
    assert.ok(await submit.isDisabled());
    await type.fill('DELETE MY ACCOUNT');
    mode='badPassword';await submit.click();
    await region.getByText(/Check your current password/).waitFor();
    assert.equal(await pw.inputValue(),'');
    assert.equal(writes,initial);
    await pw.fill('Synthetic password 123!');
    await type.fill('DELETE MY ACCOUNT');
    mode='lost';await submit.dblclick();
    await retry.waitFor();
    mode='normal';await retry.click();
    await region.getByText(/Deletion requested on/).waitFor();
    assert.equal(writes,initial+1);
    assert.equal(await submit.count(),0);
    assert.equal(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,location.href]).includes('384423fc')),false);
    assert.equal(new URL(page.url()).hash,'');
    assert.deepEqual(errors,[]);
    await context.close();
  }
  const {page,context}=await open(true);
  await login(page);
  mode='mismatch';
  await page.getByRole('button',{name:'Review request or check status'}).click();
  await page.getByRole('heading',{name:'Sign in to Cupcake',exact:true}).waitFor();
  assert.equal(await page.getByText(/384423fc/).count(),0);
  await context.close();
  console.log('PASS',engine.name(),'synthetic deletion review, cancellation, offline, malformed reply, password, single send, lost response recovery and identity mismatch');
} finally {await browser.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
