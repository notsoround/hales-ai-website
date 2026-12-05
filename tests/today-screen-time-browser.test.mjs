import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-screen-time-'));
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
  const toggle = panel.getByRole('switch', { name: 'Screen time on Today', exact: true });
  assert.equal(await toggle.isChecked(), !enabled);
  await toggle.setChecked(enabled);
  await panel.getByRole('button', { name: 'Close settings' }).click();
}

async function check(base, width, scheme) {
  const page = await browser.newPage({ viewport: { width, height: 850 }, colorScheme: scheme,
    reducedMotion: 'reduce', timezoneId: 'America/Chicago', serviceWorkers: 'block' });
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.install({ time: new Date('2026-11-12T16:00:00Z') });
  await page.addInitScript(mode => {
    const owner = 'acc_synthetic_a';
    localStorage.setItem('synthetic-account-server', owner);
    localStorage.setItem('cupcake-account-scheme-v1', mode);
    const days = ['2026-11-10', '2026-11-11'];
    const reports = days.map((date, i) => {
      const screen_time = { 'com.instagram.android': 16, 'com.snapchat.android': 0, 'com.google.android.youtube': i ? 75 : 20,
        'com.facebook.katana': 0, 'com.zhiliaoapp.musically': 0 };
      const app_status = { 'com.instagram.android': 'reported', 'com.snapchat.android': 'not_reported',
        'com.google.android.youtube': 'reported', 'com.facebook.katana': 'reported', 'com.zhiliaoapp.musically': 'not_installed' };
      const captured_at = i ? '2026-11-12T06:02:00Z' : '2026-11-11T06:02:00Z';
      return { id: 'phone_daily:synthetic-' + date, type: 'phone_usage', date, time: '00:02', ts: Date.parse(captured_at),
        title: 'Selected app screen time', details: { date, timezone: 'America/Chicago', source: 'tasker',
          window_start: date+'T06:00:00Z', window_end: captured_at.replace(':02:', ':00:'), captured_at, received_at: captured_at,
          measurement_kind: 'android_usage_report', total_minutes: i ? 91 : 36, screen_time, app_status } };
    });
    const empty = new URLSearchParams(location.search).has('emptyUsage');
    window.syntheticUsageReads = 0;
    window.syntheticUsageMinutes = 10;
    const legacyOnly = new URLSearchParams(location.search).has('legacy');
    window.syntheticReceiptNavigation = (account, body) => {
      if (account !== owner || body.action !== 'phone_daily_list') return;
      window.syntheticUsageReads++;
      if (body.kind !== 'usage') throw Error('This fixture accepts only the usage-specific read');
      if (empty || legacyOnly) return {items:empty ? [] : reports};
      const cutoff = window.syntheticUsageMinutes === 10 ? '2026-11-12T15:45:00Z' : new Date().toISOString();
      const yesterday = { ...reports[1], details:{...reports[1].details,
        measurement_kind:'android_usage_events', usage_window:'full_day'} };
      const current = { date:'2026-11-12', type:'phone_usage', details:{ ...yesterday.details,
        date:'2026-11-12', window_start:'2026-11-12T06:00:00Z', window_end:cutoff, captured_at:cutoff,
        received_at:cutoff, usage_window:'day_to_now',
        screen_time:{...yesterday.details.screen_time, 'com.google.android.youtube':window.syntheticUsageMinutes,'com.instagram.android':6},
        total_minutes:window.syntheticUsageMinutes + 6}};
      return {items:[...reports, yesterday, current]};
    };
  }, scheme);
  try {
    await page.goto(base + '/cupcake/account?tab=feed');
    await page.locator('.cc-top .cc-account-identity').filter({hasText: 'Synthetic A'}).waitFor();
    const row = page.locator('.nx-screen-time');
    assert.equal(await row.count(), 0);
    assert.equal(await page.evaluate(() => window.syntheticUsageReads), 0, 'Labs off makes no phone usage request');
    await toggleInSettings(page, true);
    await row.waitFor();
    assert.equal(await page.locator('html').getAttribute('data-cc-scheme'), scheme);
    await verifyRow(page, row, width);
    if (width === 390 && scheme === 'dark') await verifyRefresh(page, row);
    await toggleInSettings(page, false);
    await row.waitFor({ state: 'detached' });
    if (width === 390 && scheme === 'dark') {
      await page.goto(base + '/cupcake/account?tab=feed&emptyUsage=1');
      await toggleInSettings(page, true);
      await verifyEmpty(row);
      await page.goto(base + '/cupcake/account?tab=feed&legacy=1');
      const saved = row.locator(':scope > summary');
      await saved.filter({hasText:'Saved report'}).waitFor();
      assert.equal(await saved.locator('time').getAttribute('datetime'), '2026-11-11', 'The upload date must not replace the measured day');
      await saved.click();
      await row.getByText('No midnight-to-now report for today yet.').waitFor();
      await row.getByText(/Reported window/).waitFor();
      await page.evaluate(async () => {
        window.accountFixture.serverOwner('acc_synthetic_b');
        const { restoreSession } = await import('/src/components/cupcake/accountSession.ts');
        await restoreSession();
      });
      await row.waitFor({state:'detached'});
      assert.equal(await page.getByText('YouTube', {exact:true}).count(), 0);
    }
  } finally { await page.close(); }
}

async function verifyRow(page, row, width) {
  const summary = row.locator(':scope > summary');
  await summary.filter({hasText:'16 m'}).waitFor();
  assert.equal(await summary.locator('time').getAttribute('datetime'), '2026-11-12');
  assert.match(await summary.innerText(), /Today · as of 9:45 AM/); // The browser clock is already 10 AM.
  assert.equal(await row.getAttribute('open'), null);
  assert.equal(await row.getByText('YouTube', {exact:true}).filter({visible:true}).count(), 0);
  const bounds = await summary.boundingBox();
  assert.ok(bounds.height >= 44, 'Disclosure is a full-height tap target');
  if (width >= 360) assert.ok(bounds.height <= 60, 'The title and dated caption should each fit on one line');
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
  await summary.focus();
  await page.keyboard.press('Enter');
  const measured = row.locator(':scope > .nx-screen-time-breakdown > ul');
  await measured.getByText('YouTube', {exact:true}).waitFor();
  const list = await row.innerText();
  const appOrder = ['YouTube', 'Instagram', 'Facebook'].map(name => list.indexOf(name));
  assert.ok(appOrder[0] < appOrder[1] && appOrder[1] < appOrder[2], 'Largest reported time leads, reported zero follows.');
  const reportedZero = measured.locator('li').filter({hasText:'Facebook'});
  assert.match(await reportedZero.innerText(), /\b0\s*m/i);
  const missing = row.locator(':scope > .nx-screen-time-breakdown > p').filter({hasText:'Snapchat'});
  const absent = row.locator(':scope > .nx-screen-time-breakdown > p').filter({hasText:'TikTok'});
  assert.match(await missing.innerText(), /no report/i);
  assert.match(await absent.innerText(), /not installed/i);
  assert.doesNotMatch(await missing.innerText(), /\b0\s*m/i);
  assert.doesNotMatch(await absent.innerText(), /\b0\s*m/i);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const yesterday = row.locator('.nx-screen-time-yesterday');
  const prior = yesterday.locator('summary');
  assert.match(await prior.innerText(), /Yesterday/);
  assert.match(await prior.innerText(), /1 h 31 m/);
  await prior.press('Enter');
  await yesterday.getByText('75 min').waitFor();
  assert.match(await measured.innerText(), /10 min/);
  await prior.press('Space');
  await summary.focus();
  await page.keyboard.press('Space');
  assert.equal(await row.getAttribute('open'), null);
  assert.equal(await summary.evaluate(node => node === document.activeElement), true);
}

async function verifyRefresh(page, row) {
  const summary = row.locator(':scope > summary');
  await page.evaluate(() => { window.syntheticUsageMinutes = 20; });
  await page.clock.fastForward(5 * 60_000);
  await summary.filter({hasText:'26 m'}).waitFor();
  const reads = await page.evaluate(() => {
    Object.defineProperty(document,'visibilityState',{value:'hidden', configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
    window.syntheticUsageMinutes = 30;
    return window.syntheticUsageReads;
  });
  await page.clock.fastForward(10 * 60_000);
  assert.equal(await page.evaluate(() => window.syntheticUsageReads),reads);
  await page.evaluate(() => {
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await summary.filter({hasText:'36 m'}).waitFor();
}

async function verifyEmpty(row) {
  await row.getByText(/no (screen time |usage |phone )?report|no .*reported|awaiting|waiting for|unavailable|no .*synced/i).first().waitFor();
  assert.doesNotMatch(await row.innerText(), /\b0\s*min/i);
}

try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch();
  for (const width of [360, 390, 1440]) {
    for (const scheme of ['dark', 'light']) await check(base, width, scheme);
  }
  console.log('Screen time on Today passed in mobile and desktop, light and dark, including the Labs switch, reporting date, app order, reporting status, keyboard and empty state.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
