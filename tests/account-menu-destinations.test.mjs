import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-menu-destinations-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{
    name: 'menu-account-fixture',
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

const destinations = [
  { label: 'Phone calls', query: { tab: 'library', view: 'calls' }, tab: 'Phone calls', region: 'Saved phone calls' },
  { label: 'Food log', query: { tab: 'snap' }, tab: 'Food log', region: 'Food calendar' },
  { label: 'Spending & receipts', query: { tab: 'library', view: 'receipts', receiptTab: 'bank' }, tab: 'Receipts' },
  { label: 'Saved reviews', query: { tab: 'library', view: 'planning' }, tab: 'Review My Day' },
  { label: 'Library', query: { tab: 'library', view: 'context' }, tab: 'All Content' },
];

async function choose(page, label, keyboard) {
  const menu = page.getByRole('button', { name: 'Open menu', exact: true });
  if (keyboard) await menu.press('Enter');
  else await menu.click();
  const panel = page.getByRole('region', { name: 'Cupcake menu', exact: true });
  const item = panel.getByRole('button', { name: label, exact: true });
  if (keyboard) await item.press('Enter');
  else await item.click();
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await menu.evaluate(element => document.activeElement === element), true, label + ' restores menu focus');
}

async function verifyDestination(page, destination) {
  const params = new URL(page.url()).searchParams;
  assert.deepEqual(Object.fromEntries(params), destination.query);
  const tab = page.getByRole('tab', { name: destination.tab, exact: true, selected: true });
  await tab.waitFor();
  if (destination.region) await page.getByRole('region', { name: destination.region, exact: true }).waitFor();
  if (destination.tab === 'Receipts') await page.getByRole('button', { name: 'Bank purchases', exact: true, pressed: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Talk to Cupcake', exact: true }).getAttribute('aria-expanded'), 'false');
}

async function check(page, base, scheme) {
  const errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === base) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(mode => {
    localStorage.setItem('cupcake-account-scheme-v1', mode);
    localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
    // Legacy IndexedDB seeding is beyond the menu fixture.
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
  }, scheme);
  const home = base + '/cupcake/account?tab=feed';
  const today = page.getByRole('region', { name: 'Today at a glance', exact: true });
  const keyboard = scheme === 'light';
  await page.goto(home);
  await page.locator('.cc-account-identity').filter({ hasText: 'Synthetic A' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-cc-scheme'), scheme);
  for (const destination of destinations) {
    await today.waitFor();
    await choose(page, destination.label, keyboard);
    await verifyDestination(page, destination);
    await page.goBack();
    assert.equal(page.url(), home);
    await today.waitFor();
  }

  const planTab = { name: /^(Meal plan|Plan & groceries)$/ };
  await choose(page, 'Food log', keyboard);
  await page.getByRole('tab', planTab).click();
  await page.getByRole('tab', { ...planTab, selected: true }).waitFor();
  await choose(page, 'Food log', keyboard);
  await verifyDestination(page, destinations[1]);
  await page.goBack();
  await page.getByRole('tab', { ...planTab, selected: true }).waitFor();
  await page.goBack();
  await page.getByRole('tab', { name: 'Food log', exact: true, selected: true }).waitFor();

  await choose(page, 'Phone calls', keyboard);
  await verifyDestination(page, destinations[0]);
  await choose(page, 'Library', keyboard);
  await verifyDestination(page, destinations[4]);
  await page.goBack();
  await verifyDestination(page, destinations[0]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  const trigger = page.getByRole('button', { name: 'Open menu', exact: true });
  await trigger.press('Enter');
  const menu = page.getByRole('region', { name: 'Cupcake menu', exact: true });
  await menu.getByRole('button', { name: 'Library', exact: true }).focus();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  assert.equal(await trigger.evaluate(element => document.activeElement === element), true, 'Escape restores menu focus');

  const activity = await page.evaluate(() => ({
    blocked: window.accountFixture.blocked,
    mic: window.accountFixture.micRequests,
    writes: window.accountFixture.requests.filter(({ route, body }) =>
      route.startsWith('voice/start') || /(_set|_log|_save|_begin|_create|_update)$/.test(body.action || '')),
  }));
  assert.deepEqual(activity, { blocked: [], mic: 0, writes: [] });
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
}

try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const [width, scheme] of [[320, 'dark'], [1280, 'light']]) {
        const page = await browser.newPage({
          viewport: { width, height: 844 }, colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block',
        });
        page.setDefaultTimeout(10000);
        try {
          await check(page, base, scheme);
          console.log(`PASS account menu: ${engine.name()} ${width}px ${scheme}`);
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
