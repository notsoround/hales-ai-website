import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-daily-recap-'));
const server = await createServer({
  cacheDir, envDir: false, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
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
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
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
    // Today already reads the same ledger for its sleep meter. Verify the
    // tray adds requests only when the opted-in dated recap is expanded.
    await page.getByRole('tablist', { name: 'Reading on the dial' }).getByRole('tab', { name: /Sleep.*7 h 8 m/ }).waitFor();
    await page.getByRole('navigation').getByRole('button', { name: 'Fitness', exact: true }).click();
    await page.getByRole('heading', { name: 'Fitness', exact: true }).waitFor();
    const baseline = await page.evaluate(() => window.recapReads.map(read => read.date));
    const bell = page.getByRole('button', { name: /^Notifications and recap/ });
    const tray = page.getByRole('dialog', { name: 'Notifications and recap', exact: true });
    const recapToggle = tray.getByRole('button', { name: 'Today’s recap', exact: true });
    const recap = tray.getByRole('region', { name: 'Dated health recap' });
    await bell.click();
    await recapToggle.click();
    assert.equal(await recap.count(), 0);
    await tray.getByRole('button',{name:'Close notifications'}).click();
    await toggleInSettings(page,true);
    assert.deepEqual(await page.evaluate(() => window.recapReads.map(read => read.date)), baseline, 'Opting in adds no dated recap request');
    await bell.click();
    assert.deepEqual(await page.evaluate(() => window.recapReads.map(read => read.date)), baseline, 'The notification tray does not load dated recap until selected');
    await recapToggle.click();
    const date = recap.getByLabel('Recap date');
    assert.equal(await date.inputValue(), '2026-11-12','Use the ledger’s Central day');
    await recap.getByText('7 h 8 min asleep · Phone estimate').waitFor();
    await recap.getByText('0 · Galaxy A55', { exact:true }).waitFor();
    await recap.getByText('2 meals · 205 est. kcal (partial)').waitFor();
    await recap.getByText('No exercise logged').waitFor();
    await recap.getByText('No reading logged').waitFor();
    await recap.getByText('Meals and workouts').click();
    assert.match(await recap.locator('li').first().innerText(),/Fictional cereal/);
    await recap.getByRole('button',{name:'Copy recap'}).click();
    await recap.getByText('Recap copied.', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.copiedRecap), /Nov 12, 2026.*Central time/);
    assert.match(await page.evaluate(() => window.copiedRecap), /Fictional soup/);
    await tray.getByText('Current snapshot', { exact: true }).click();
    await tray.getByText('Meals today', { exact: true }).waitFor();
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
    assert.deepEqual(await page.evaluate(offset => window.recapReads.slice(offset).map(x => x.date), baseline.length),['2026-11-12','2026-11-11','2026-11-09','2026-11-09']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    await page.keyboard.press('Escape');
    await tray.waitFor({ state: 'hidden' });
    assert.equal(await bell.evaluate(element => element === document.activeElement), true);
  } finally {await page.close();}
}

try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch();
  await check(base,390,'dark');
  await check(base,1280,'light');
  console.log('Dated recap in the header tray passed on dark mobile and light desktop, including opt-in, older dates, source labels, partial totals, clipboard, retry and focus return.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
