import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-daily-recap-'));
const server = await createServer({
  cacheDir, envDir: false, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'synthetic-account', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
});
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
let browser;

async function toggleInSettings(page, enabled) {
  await openAccountSettings(page);
  const panel = page.getByRole('dialog', { name: 'Settings', exact: true });
  const labs = panel.locator('.cc-settings-group').filter({ has: page.getByText('Labs', { exact: true }) });
  if ((await labs.getAttribute('open')) === null) await labs.locator('summary').first().click();
  const toggle = panel.getByRole('switch', { name: 'Daily recap', exact: true });
  assert.equal(await toggle.isChecked(), !enabled);
  await toggle.setChecked(enabled);
  await panel.getByRole('button', { name: 'Close settings' }).click();
}

async function check(base, width, scheme) {
  const page = await browser.newPage({ viewport: { width, height: 860 }, colorScheme: scheme,
    timezoneId: 'Pacific/Auckland', reducedMotion: 'reduce', serviceWorkers: 'block' });
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.install({ time: new Date('2026-11-12T23:00:00Z') });
  await page.addInitScript(scheme => {
    localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
    localStorage.setItem('cupcake-account-scheme-v1', scheme);
    window.recapReads = [];
    window.syntheticReceiptNavigation = (owner, body) => {
      if (body.action !== 'daily_recap') return;
      if (owner !== 'acc_synthetic_a') throw Error('Wrong account');
      window.recapReads.push(body);
      if (window.badDate === body.date) return { recap: { date: '1970-01-01' } };
      const current = body.date === '2026-11-12';
      return { recap: { date: body.date, timezone: 'America/Chicago',
        meals: { status: 'recorded', recordCount: 2, entriesTruncated:false, partial:true, loggedCalories:205,
          entries: [{ description:'Fictional soup', at: body.date + 'T16:00:00Z', calories:205 },
            { description:'Fictional cereal', at: body.date + 'T15:00:00Z', calories:null }] },
        exercise: { status: 'no_record', recordCount:0, entries:[], entriesTruncated:false },
        sleep: current ? { status:'recorded',source:'google_sleep_api_phone',estimated:true,asleepMinutes:428 } :
          { status:'recorded',source:'health_connect',sessionMinutes:408,estimated:null },
        steps: current ? { status:'recorded',source:'galaxy_a55',count:0 } : { status:'unavailable' },
        weight: { status:'no_record' } } };
    };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copiedRecap = text; } } });
  }, scheme);
  try {
    await page.goto(base + '/cupcake/account?tab=feed');
    const chip = page.locator('.nx-recap-chip'), sheet = page.locator('dialog.nx-recap-card');
    await chip.click();
    assert.equal(await sheet.locator('.nx-daily-recap').count(), 0);
    await sheet.getByRole('button',{name:'Close recap'}).click();
    await toggleInSettings(page,true);
    assert.deepEqual(await page.evaluate(() => window.recapReads), [], 'Opening Today and opting in are passive');
    await chip.click();
    const date = sheet.getByLabel('Recap date');
    assert.equal(await date.inputValue(), '2026-11-12','Use the ledger’s Central day');
    const recap=sheet.getByRole('region',{name:'Dated health recap'});
    await recap.getByText('7 h 8 min asleep · Phone estimate').waitFor();
    await recap.getByText('0 · Galaxy A55', { exact:true }).waitFor();
    await recap.getByText('2 meals · 205 est. kcal (partial)').waitFor();
    await recap.getByText('No exercise logged').waitFor();
    await recap.getByText('No reading logged').waitFor();
    await recap.getByText('Meals and workouts').click();
    assert.match(await recap.locator('li').first().innerText(),/Fictional cereal/);
    await recap.getByRole('button',{name:'Copy recap'}).click();
    assert.match(await page.evaluate(() => window.copiedRecap), /Nov 12, 2026.*Central time/);
    assert.match(await page.evaluate(() => window.copiedRecap), /Fictional soup/);
    await sheet.getByText('Current snapshot').click();
    await sheet.getByText('Last meal',{exact:true}).waitFor();
    await date.fill('2026-11-11');
    await recap.getByText('6 h 48 min session · Health Connect').waitFor();
    await recap.getByText('Reading unavailable').waitFor();
    assert.equal(await recap.getByText('0 · Galaxy A55').count(),0);
    await page.evaluate(() => { window.badDate = '2026-11-09'; });
    await date.fill('2026-11-09');
    const retry = recap.getByRole('button',{name:'Retry'});
    await retry.waitFor();
    assert.equal(await recap.getByText('Fictional soup').count(),0);
    await page.evaluate(() => { window.badDate = null; });
    await retry.click();
    await recap.getByText('6 h 48 min session · Health Connect').waitFor();
    assert.deepEqual(await page.evaluate(() => window.recapReads.map(x => x.date)),['2026-11-12','2026-11-11','2026-11-09','2026-11-09']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    await page.keyboard.press('Escape');
    await chip.waitFor();
    assert.equal(await sheet.isVisible(),false);
  } finally {await page.close();}
}

try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch();
  await check(base,390,'dark');
  await check(base,1280,'light');
  console.log('Dated account recap passed on dark mobile and light desktop, including existing recap, source labels, partial totals, copy and retry.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
