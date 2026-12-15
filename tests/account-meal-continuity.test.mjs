// Real route changes and account transport. Only synthetic records on loopback.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-meal-continuity-'));
const server = await createServer({
  cacheDir, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  optimizeDeps: { entries: ['tests/a55-experience-preview.html'] },
  plugins: [{ name: 'meal-continuity', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/a55-experience-preview.html';
      next();
    });
  } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 384, height: 752 }, serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || ['data:', 'blob:'].includes(url.protocol) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(18000);
  await page.clock.setFixedTime(new Date('2026-12-05T21:30:00Z'));
  await page.goto(origin + '/cupcake/account?tab=feed&breakfast');
  const dial = page.locator('.nx-md').getByRole('tab', { name: /Calories/ });
  const meal = page.locator('.nx-last-meal');
  const warning = page.locator('.nx-food-retry');
  const retry = warning.getByRole('button', { name: 'Retry food log' });
  const nav = page.getByRole('navigation');
  const mode = value => page.evaluate(v => { window.foodMode = v; }, value);
  const signal = area => page.evaluate(async a => {
    const { notifyDataChanged } = await import('/src/components/cupcake/dataChanges.ts');
    notifyDataChanged(a);
  }, area);
  const confirmed = async () => {
    await dial.getByText('540', { exact: true }).waitFor();
    await meal.waitFor();
    await warning.waitFor({ state: 'detached' });
  };
  const unavailable = async () => {
    await warning.getByText('Retry food log').waitFor();
    assert.match(await warning.innerText(), /unavailable/i);
    assert.equal(await meal.count(), 0);
    assert.equal(await dial.count(), 0);
  };
  await confirmed();
  await page.evaluate(() => {
    const mock = window.fetch;
    window.foodMode = 'ok';
    window.foodAttempts = [];
    window.fetch = async (input, init) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      if (body.action === 'food_history') {
        window.foodAttempts.push(window.foodMode);
        switch (window.foodMode) {
          case 'offline': throw TypeError('Failed to fetch');
          case 'throttle': return Response.json({ ok: false, error: 'try_later' }, { status: 429 });
          case 'gateway': return new Response(null, { status: 503 });
          case 'denied': return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
        }
      }
      return mock(input, init);
    };
  });

  // Unmount Today. The previous hook-local state is gone by the time the rate limit hits.
  await nav.getByRole('button', { name: 'Clock', exact: true }).click();
  await page.locator('.cc-time-hero > details > summary').waitFor();
  await mode('throttle');
  await nav.getByRole('button', { name: 'Today', exact: true }).click();
  await page.waitForFunction(() => window.foodAttempts.includes('throttle'));
  await dial.getByText('540', { exact: true }).waitFor();
  await retry.waitFor();
  await meal.waitFor();
  assert.match(await warning.innerText(), /showing saved/i);
  assert.equal(await page.evaluate(() => window.foodAttempts.filter(x => x === 'throttle').length), 3);
  await mode('ok');
  await page.getByRole('button', { name: /^Notifications and recap/ }).click();
  const panel = page.locator('.nx-notif-panel');
  await panel.getByRole('button', { name: 'Review breakfast' }).waitFor();
  await panel.getByRole('button', { name: 'Retry food log' }).click();
  await confirmed();
  console.log('PASS Clock → Today retains confirmed totals through a rate limit, then recovers via the bell.');

  for (const failure of ['gateway', 'offline']) {
    await mode(failure);
    await signal('food-refresh');
    await retry.waitFor();
    await dial.getByText('540', { exact: true }).waitFor();
    assert.equal(await page.evaluate(f => window.foodAttempts.filter(x => x === f).length, failure), 2);
    await mode('ok');
    await retry.click();
    await confirmed();
  }
  console.log('PASS Offline and gateway reads retain totals with bounded retries. Manual recovery restores the fresh view.');

  for (const area of ['food', 'plan', 'food-refresh']) {
    await mode(area === 'food-refresh' ? 'denied' : 'offline');
    await signal(area);
    await unavailable();
    await mode('ok');
    await retry.click();
    await confirmed();
  }
  console.log('PASS No stale meal after a confirmed edit, plan change, or forbidden read.');

  await mode('offline');
  await page.evaluate(async () => {
    const session = await import('/src/components/cupcake/accountSession.ts');
    await session.signIn('b@example.invalid', 'Synthetic password 123!', false);
  });
  await unavailable();
  await mode('ok');
  await retry.click();
  await confirmed();
  await mode('offline');
  await page.clock.setFixedTime(new Date('2026-12-06T06:05:00Z'));
  await signal('food-refresh');
  await unavailable();
  assert.deepEqual(errors, []);
  assert.equal(await page.evaluate(() => window.accountFixture.requests.some(r => /^(food_manual_log|food_adjustment_apply|food_portion_set|food_calories_correct|food_settings_save|food_photo_clarification_set)$/.test(r.body.action))), false);
  console.log('PASS No retained meals across users or Chicago dates and no write retries. Simulated accounts only.');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
