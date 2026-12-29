import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { openCustomizeToday } from './account-menu-navigation.mjs';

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

async function checkCustomization(page, today, keyboard) {
  const start = page.url();
  const trigger = page.locator('#cupcake-menu-button');
  const menu = page.getByRole('region', { name: 'Cupcake menu', exact: true });
  const button = menu.getByRole('button', { name: 'Customize Today', exact: true });
  const focused = el => el === document.activeElement;
  const viewport = page.viewportSize();
  if (viewport.width === 320) await page.setViewportSize({ width: 320, height: 480 });

  await today.waitFor();
  assert.equal(await today.getByRole('button', { name: /Customize/ }).count(), 0, 'no Today header shortcut');
  await trigger.click();
  assert.equal(await page.getByRole('button', { name: 'Customize Today', exact: true }).count(), 1);
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.equal(await menu.getByRole('switch').count(), 0);
  assert.match(await button.innerText(), /Customize Today/);
  const group = await openCustomizeToday(page);
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  assert.equal(await button.getAttribute('aria-controls'), await group.getAttribute('id'));
  assert.ok(await group.evaluate(el => el.closest('#cupcake-menu') && !el.closest('dialog')));
  assert.ok(await menu.evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
      el.scrollWidth <= el.clientWidth + 1 && [...el.querySelectorAll('label')].every(row => row.getBoundingClientRect().height >= 44);
  }), 'dropdown fits a short screen with full-size touch rows');
  assert.deepEqual(await group.getByRole('switch').evaluateAll(items => items.map(item => item.labels[0].textContent)),
    ['Next right step','Latest meal & macros','Steps & weight','Spending','Trend charts','Simplified Today']);

  const next = group.getByRole('switch', { name: 'Next right step', exact: true });
  const previous = await next.isChecked();
  await next.click();
  assert.equal(await next.isChecked(), !previous);
  await group.getByRole('button', { name: 'Done', exact: true }).click();
  await menu.waitFor({ state: 'hidden' });
  assert.ok(await trigger.evaluate(focused));
  assert.equal(page.url(), start);
  await page.reload();
  await today.waitFor();
  await trigger.press('Enter');
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  await button.press('Space');
  await group.waitFor();
  assert.equal(await next.isChecked(), !previous, 'choice survived reload');
  await next.press('Space');
  assert.equal(await next.isChecked(), previous);
  await page.keyboard.press('Escape');
  await group.waitFor({ state: 'hidden' });
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.ok(await button.evaluate(focused));
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  assert.ok(await trigger.evaluate(focused));

  await openCustomizeToday(page);
  await button.click();
  await group.waitFor({ state: 'hidden' });
  await button.click();
  await group.waitFor();
  await page.mouse.click(2, 2);
  await menu.waitFor({ state: 'hidden' });
  await trigger.click();
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  await trigger.click();
  await page.setViewportSize(viewport);
  assert.equal(page.url(), start);

  await choose(page, 'Phone calls', keyboard);
  await verifyDestination(page, destinations[0]);
  const away = page.url();
  await openCustomizeToday(page);
  assert.equal(await next.isChecked(), previous);
  await group.getByRole('button', { name: 'Done', exact: true }).click();
  assert.equal(page.url(), away, 'opening preferences does not change the current page');
  await page.goBack();
  await today.waitFor();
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
  await checkCustomization(page, today, keyboard);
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
