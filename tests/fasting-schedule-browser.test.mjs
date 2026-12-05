import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(),'cupcake-fasting-'));
const server = await createServer({cacheDir, envDir:false, define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  server:{host:'127.0.0.1',port:0,hmr:false}, plugins:[{name:'local-fixture',configureServer(vite){
    vite.middlewares.use((req,_res,next)=>{if(req.url?.split('?')[0]==='/cupcake/account')req.url='/tests/account-browser-preview.html';next();});
  }}]});
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch();
  for (const [width,scheme] of [[360,'dark'],[1280,'light']]) {
    const page = await browser.newPage({viewport:{width,height:900}, colorScheme:scheme, reducedMotion:'reduce',timezoneId:'America/Chicago'});
    page.setDefaultTimeout(10000);
    await page.route('**/*',route => new URL(route.request().url()).origin===base ? route.continue() : route.abort());
    await page.addInitScript(mode=>{
      localStorage.setItem('synthetic-account-server','acc_synthetic_a');
      localStorage.setItem('cupcake-account-scheme-v1',mode);
      window.syntheticReceiptNavigation=(owner,body)=>{
        const key='synthetic-fasting-plan:'+owner;
        const value=JSON.parse(sessionStorage.getItem(key)||'null');
        if(body.action==='coach_plan_get') return {plan:{fasting_schedule:value}};
        if(body.action==='coach_plan_set' && body.kind==='fasting_schedule'){
          if(JSON.stringify(body.expected_value)!==JSON.stringify(value)) throw Error('stale edit');
          sessionStorage.setItem(key,JSON.stringify(body.value));
          return {fasting_schedule:body.value};
        }
      };
    },scheme);
    await page.goto(base+'/cupcake/account?tab=feed');
    await page.locator('.cc-account-identity').filter({hasText:'Synthetic A'}).waitFor();
    const tabs=page.getByRole('tablist',{name:'Reading on the dial'});
    const unavailable=page.locator('.nx-md-unavailable');
    const disclosure=unavailable.locator('summary').first();
    const fasting=unavailable.getByRole('region',{name:'Fasting',exact:true});
    assert.equal(await tabs.getByRole('tab',{name:/Fasting/i}).count(),0);
    await disclosure.press('Enter');
    await fasting.getByText('No meal logged yet',{exact:true}).waitFor();
    const link=fasting.getByRole('button',{name:'Fasting schedule',exact:true});
    assert.equal(await link.count(),0);
    await openAccountSettings(page);
    const panel=page.getByRole('dialog',{name:'Settings',exact:true});
    const labs=panel.locator('.cc-settings-group').filter({has:page.getByText('Labs',{exact:true})});
    await labs.locator('summary').first().click();
    await panel.getByRole('switch',{name:'Weekly fasting schedule',exact:true}).check();
    await panel.getByRole('button',{name:'Close settings'}).click();
    await link.click();
    const editor=page.locator('#fasting-schedule');
    await editor.getByRole('button',{name:'Set a schedule'}).click();
    assert.equal(await editor.getByLabel('Finish eating by').inputValue(),'19:00');
    await editor.getByLabel('Fast length').selectOption('14');
    await editor.locator('.cc-fast-days label').filter({hasText:'sat'}).click();
    await editor.getByRole('button',{name:'Save schedule'}).click();
    const calendar=editor.getByRole('group',{name:'Fasting calendar'});
    await calendar.getByRole('button',{name:/Saturday.*no fast scheduled/}).click();
    await editor.getByText('No fast scheduled to start on Saturday.').waitFor();
    await editor.getByRole('button',{name:'Next fasting week'}).click();
    await calendar.getByRole('button',{name:/Monday.*planned fast/}).click();
    await editor.getByText(/7:00 PM.*9:00 AM CT · 14 hours/i).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.goto(base+'/cupcake/account?tab=feed');
    await disclosure.press('Enter');
    await fasting.getByText(/Current planned fast|Next planned fast/).waitFor();
    await link.click();
    await editor.getByRole('button',{name:'Edit schedule'}).click();
    await editor.getByRole('button',{name:'Turn off schedule'}).click();
    await editor.getByRole('button',{name:'Set a schedule'}).waitFor();
    await page.close();
  }
  console.log('Fasting calendar, unavailable-reading keyboard disclosure, saved preferences, turn off and opt-in passed on mobile dark and desktop light.');
} finally { await browser?.close(); await server.close(); rmSync(cacheDir,{force:true,recursive:true}); }
