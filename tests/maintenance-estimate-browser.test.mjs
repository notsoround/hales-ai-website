import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-maintenance-'));
const server = await createServer({
  cacheDir, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  plugins: [{ name: 'maintenance-preview', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === base || ['blob:', 'data:'].includes(url.protocol) ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    window.syntheticReceiptNavigation = (owner, body) => {
      if (owner !== 'acc_synthetic_a') return;
      switch (body.action) {
        case 'food_history': {
          const stamp = new Date().toISOString();
          return { meals: [{ id: 'meal_' + '0'.repeat(32), description: 'Synthetic oats', source: 'manual-entry', consumedAt: stamp, accountLoggedAt: stamp,
            logDestination: 'account-local', logState: 'logged', countedInTotals: true, total: { calories: 300 } }],
            total: 1, pendingCount: 0, undatedLoggedCount: 0 };
        }
        case 'coach_plan_get': return { plan: { profile: { height_in: 68, age: 37, sex: 'female' } } };
        case 'weight_list': return { measurements: [{ measuredAt: new Date(Date.now() - 3600000).toISOString(), weightLb: 158.5 }] };
        case 'body_checkin_list': return { checkins: [] };
        case 'food_settings_save': return { settings: { calorieTarget: body.calorieTarget, expenditureEstimate: body.expenditureEstimate, effectiveFrom: body.effectiveFrom, versions: [body] } };
      }
    };
  });
  await page.goto(base + '/cupcake/account?tab=snap');
  const settings = page.locator('details.cc-nutrition-settings');
  await page.getByRole('button', { name: 'Set daily burn', exact: true }).click();
  assert.ok(await settings.evaluate(el => el.open && el.querySelector('summary') === document.activeElement));
  await settings.locator('.cc-maintenance-estimator > summary').click();
  await page.waitForFunction(() => document.querySelector('.cc-maintenance-fields input')?.value === '68');
  assert.equal(await settings.getByLabel('Weight (lb)').inputValue(), '158.5');
  assert.equal(await settings.getByLabel('Age (years)').inputValue(), '37');
  assert.equal(await settings.getByLabel('Sex used by equation').inputValue(), 'female');
  assert.equal(await settings.getByRole('button', { name: 'Use this estimate' }).count(), 0);
  await settings.getByLabel('Usual activity').selectOption('lowActive');
  const expected = Math.round(575.77 - 7.01 * 37 + 6.60 * 68 * 2.54 + 12.14 * 158.5 * 0.45359237);
  await settings.getByRole('button', { name: 'Use this estimate' }).click();
  assert.equal(await settings.getByLabel(/Estimated daily expenditure/).inputValue(), String(expected));
  const saves = () => page.evaluate(() => window.accountFixture.requests.filter(request => request.body?.action === 'food_settings_save'));
  assert.equal((await saves()).length, 0);
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await settings.getByText(/Nutrition settings saved/).waitFor();
  assert.deepEqual((await saves()).map(req => req.body.expenditureEstimate), [expected]);
  console.log('Synthetic signed-in Food flow passed: profile and recent weight loaded, activity chosen, one dated settings write after explicit Save.');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
