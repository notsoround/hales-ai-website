import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { openAccountSettings } from './account-menu-navigation.mjs';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-labs-settings-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{
    name: 'labs-account-fixture',
    configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        if (request.url?.split('?')[0] === '/cupcake/account') request.url = '/tests/account-browser-preview.html';
        next();
      });
    },
  }],
});
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));

async function openLabs(page) {
  await openAccountSettings(page, { keyboard: true });
  const labs = page.getByRole('dialog', { name: 'Settings', exact: true }).locator('.cc-settings-group')
    .filter({ has: page.getByText('Labs', { exact: true }) });
  await labs.locator(':scope > summary').press('Enter');
  await labs.getByRole('heading', { name: 'Camera & food' }).waitFor();
  return labs;
}

async function check(page, base, scheme) {
  const errors = [];
  const external = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === base) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(mode => {
    localStorage.setItem('cupcake-account-scheme-v1', mode);
    // This test does not exercise legacy recording migration.
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    if (!localStorage.getItem('synthetic-account-server')) {
      localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
    }
  }, scheme);
  await page.goto(base + '/cupcake/account?tab=clock');
  await page.locator('.cc-account-identity').filter({ hasText: 'Synthetic A' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-cc-scheme'), scheme);
  let labs = await openLabs(page);
  const switches = labs.getByRole('switch');
  const source = await page.evaluate(async () => (await import('/src/components/cupcake/labsFlags.ts')).LABS);

  assert.deepEqual(await labs.getByRole('heading').allTextContents(),
    ['Camera & food', 'Daily readings', 'Plans & actions', 'Calls & replies']);
  assert.equal(await switches.count(), source.length);
  assert.equal(await labs.getByRole('switch', {name: 'Report AI replies'}).count(), 0);
  assert.deepEqual(await page.evaluate(async () => {
    const { personalStorage } = await import('/src/components/cupcake/personalStorage.ts');
    const { accountReplyReport } = await import('/src/components/cupcake/accountSession.ts');
    const { readLab, writeLab } = await import('/src/components/cupcake/labsFlags.ts');
    const store = personalStorage('localStorage');
    store.setItem('cupcake-labs-reply-reports', '1');
    try {
      const code = await accountReplyReport({ kind:'voice', sessionId:'fixture', lineIndex:0 }, '').then(()=>'sent',e=>e.code);
      return [readLab('reply-reports'), writeLab('reply-reports', true), code];
    } finally { store.removeItem('cupcake-labs-reply-reports'); }
  }), [false, false, 'account_reply_report_not_ready']);
  assert.equal(await labs.getByRole('switch', { checked: true }).count(), 0);
  for (const { key, label, detail } of source) {
    const control = labs.getByRole('switch', { name: label, exact: true });
    assert.equal(await control.getAttribute('aria-describedby'), 'cc-lab-' + key);
    assert.equal(await labs.locator('#cc-lab-' + key).textContent(), detail);
    assert.equal(await labs.locator('#cc-lab-' + key).isVisible(), false);
  }

  const label = 'Generate illustrations for described meals';
  const details = labs.getByRole('button', { name: 'Details for ' + label, exact: true });
  const control = labs.getByRole('switch', { name: label, exact: true });
  const detail = labs.locator('#cc-lab-custom-meal-illustrations');
  await labs.getByText('Sends the food description to the image provider and uses your AI allowance.', { exact: true }).waitFor();
  await details.press('Enter');
  assert.equal(await details.getAttribute('aria-expanded'), 'true');
  await detail.waitFor();
  assert.equal(await control.isChecked(), false);
  await details.press('Enter');
  await detail.waitFor({ state: 'hidden' });

  await control.press('Space');
  assert.equal(await control.isChecked(), true);
  assert.equal(await labs.getByRole('switch', { checked: true }).count(), 1);
  assert.equal(await labs.locator('[data-enabled=true]').count(), 1);
  assert.equal(await labs.locator('.cc-labs').evaluate(element => element.scrollWidth <= element.clientWidth), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  await page.reload();
  labs = await openLabs(page);
  const saved = labs.getByRole('switch', { name: label, exact: true });
  assert.equal(await saved.isChecked(), true);
  await page.evaluate(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function(key) {
      if (key.endsWith('cupcake-labs-custom-meal-illustrations')) throw new Error('Synthetic storage failure');
      return remove.call(this, key);
    };
  });
  await saved.press('Space');
  await labs.getByRole('alert').getByText('This browser could not save the change.').waitFor();
  assert.equal(await saved.isChecked(), true, 'failed save leaves the enabled state intact');
  await page.evaluate(() => window.accountFixture.serverOwner('acc_synthetic_b'));
  await page.reload();
  await page.locator('.cc-account-identity').filter({ hasText: 'Synthetic B' }).waitFor();
  labs = await openLabs(page);
  assert.equal(await labs.getByRole('switch', { checked: true }).count(), 0);
  await page.evaluate(() => window.accountFixture.serverOwner('acc_synthetic_a'));
  await page.reload();
  labs = await openLabs(page);
  const restored = labs.getByRole('switch', { name: label, exact: true });
  assert.equal(await restored.isChecked(), true);
  await restored.uncheck();
  assert.equal(await labs.getByRole('switch', { checked: true }).count(), 0);
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
}

try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  const configured = process.env.PLAYWRIGHT_BROWSER;
  const engines = configured === 'webkit' ? [webkit] : configured === 'chromium' ? [chromium] : [chromium, webkit];
  for (const engine of engines) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const [width, scheme] of [[320, 'dark'], [1280, 'light']]) {
        const page = await browser.newPage({
          viewport: { width, height: 844 }, colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block',
        });
        page.setDefaultTimeout(10000);
        try {
          await check(page, base, scheme);
          console.log(`PASS Labs settings in ${engine.name()} at ${width}px in ${scheme} mode`);
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
