import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { createServer, searchForWorkspaceRoot } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-account-clock-'));
const engines = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
let server;
let base;
before(async () => {
  server = await createServer({
    cacheDir, envDir: false,
    define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
    optimizeDeps: { entries: ['tests/account-time-preview.html'] },
    server: { host: '127.0.0.1', port: 0, hmr: false,
      fs: { allow: [searchForWorkspaceRoot(process.cwd()), realpathSync('node_modules')] },
    },
    plugins: [{ name: 'account-clock-fixture', configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        if (request.url === '/cupcake/account') request.url = '/tests/account-time-preview.html';
        next();
      });
    }}],
  });
  await server.listen();
  base = 'http://127.0.0.1:' + server.httpServer.address().port;
});
after(async () => {
  await server?.close();
  rmSync(cacheDir, { recursive: true, force: true });
});

async function clockPage(browser, width, empty) {
  const page = await browser.newPage({
    viewport: { width, height: 820 }, timezoneId: 'Asia/Tokyo', serviceWorkers: 'block', reducedMotion: 'reduce',
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.install({ time: new Date('2026-12-06T02:00:00Z') });
  await page.addInitScript(missing => {
    const identity = { account_id: 'acc_clock_fixture', email: 'clock@example.invalid', name: 'Clock fixture' };
    const now = '2026-12-06T02:00:00Z';
    const day = '2026-12-05';
    const fixture = window.clockFixture = { reads: [], unexpected: [], mediaRequests: 0, failedSleepRead: false };
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia() { fixture.mediaRequests++; return Promise.reject(Error('Unexpected media request')); },
    }});
    const recent = {
      id: 'meal_' + '1'.repeat(32), description: 'Synthetic lentil bowl', source: 'account-photo-estimate',
      consumedAt: '2026-12-06T01:15:00Z', accountLoggedAt: '2026-12-06T01:15:00Z',
      logDestination: 'account-local', logState: 'logged', countedInTotals: true, imageStored: false, total: { calories: 580 },
    };
    const meals = missing ? [] : [recent, {
      ...recent, id: 'meal_' + '2'.repeat(32), description: 'Pending synthetic snack',
      consumedAt: '2026-12-06T01:45:00Z', accountLoggedAt: null, logState: 'review', countedInTotals: false,
    }];
    const packages = { 'com.google.android.youtube': 28, 'com.instagram.android': 14 };
    const report = { id: 'phone_daily:clock-fixture', type: 'phone_usage', date: day, details: {
      date: day, timezone: 'America/Chicago', source: 'tasker', measurement_kind: 'android_usage_events',
      usage_window: 'day_to_now', window_start: day + 'T06:00:00Z', window_end: now, captured_at: now, received_at: now,
      total_minutes: 42, screen_time: packages,
      app_status: Object.fromEntries(Object.keys(packages).map(name => [name, 'reported'])),
    }};
    const sleep = {
      [day]: { status: 'recorded', source: 'google_sleep_api_phone', estimated: true, asleepMinutes: 455, reportedAt: day + 'T13:10:00Z' },
      '2026-12-04': { status: 'recorded', source: 'ringconn', estimated: true, asleepMinutes: null, sessionMinutes: 440, reportedAt: '2026-12-04T16:45:00Z' },
      '2026-12-02': { status: 'no_record', reason: 'collecting' },
    };
    const handlers = {
      food_history: () => ({ meals, total: meals.length, pendingCount: missing ? 0 : 1, undatedLoggedCount: 0 }),
      food_settings_get: () => ({ settings: { calorieTarget: 2000, expenditureEstimate: 2400, effectiveFrom: '2026-11-01' } }),
      food_get: body => ({ meal: meals.find(meal => meal.id === body.mealId) }),
      weight_list: () => ({ measurements: [] }),
      body_checkin_list: () => ({ checkins: [] }),
      exercise_list: () => ({ entries: [] }),
      steps_list: () => ({ a55Intervals: [] }),
      daily_recap: body => ({ recap: { date: body.date, timezone: 'America/Chicago', sleep: missing ?
        { status: 'no_record' } : sleep[body.date] ?? { status: 'no_record' } } }),
      phone_daily_list: body => body.kind === 'usage' && { items: missing ? [] : [report] },
    };
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (input, options) => {
      const url = new URL(typeof input === 'string' ? input : input.url || input.href, location.href);
      if (url.origin === location.origin) return nativeFetch(input, options);
      const route = url.pathname.split('/api/account/')[1];
      const body = JSON.parse(options?.body ?? '{}');
      if (url.origin === 'https://automate.hales.ai' && route === 'session') return Response.json({ ok: true, identity });
      const bound = new Headers(options?.headers).get('x-cupcake-account-context') === identity.account_id;
      if (url.origin === 'https://automate.hales.ai' && route === 'data' && bound && Object.hasOwn(handlers, body.action)) {
        fixture.reads.push(body);
        if (body.action === 'daily_recap' && body.date === '2026-12-01' && !fixture.failedSleepRead) {
          fixture.failedSleepRead = true;
          return Response.json({ ok: false, error: 'synthetic_sleep_failure' }, { status: 503 });
        }
        const response = handlers[body.action](body);
        if (response) return Response.json({ ok: true, identity, ...response });
      }
      fixture.unexpected.push({ route, action: body.action });
      return Response.json({ ok: false, error: 'unexpected_synthetic_request' }, { status: 400 });
    };
  }, empty);
  await page.goto(base + '/cupcake/account');
  await page.getByRole('heading', { name: 'Clock', exact: true }).waitFor();
  return page;
}

async function assertReadOnly(page) {
  const stats = await page.evaluate(() => window.clockFixture);
  assert.deepEqual(stats.unexpected, [], 'Clock must use only bound account reads');
  assert.equal(stats.mediaRequests, 0);
  assert(stats.reads.some(row => row.action === 'food_settings_get'));
  assert(stats.reads.some(row => row.action === 'phone_daily_list' && row.kind === 'usage'));
}

for (const [engine, width] of [['chromium', 320], ['webkit', 1280]]) {
  test('Clock opens from first-party data in ' + engine + ' at ' + width + ' px', async () => {
    const browser = await engines[engine].launch();
    try {
      const page = await clockPage(browser, width, false);
      await page.locator('.cc-time-header time[datetime="2026-12-05"]').waitFor();
      const meal = page.locator('.cc-meal-clock');
      await meal.getByText('Synthetic lentil bowl', { exact: true }).waitFor();
      assert.equal(await meal.locator(':scope > details').evaluate(details => details.open), true);
      assert.equal(await meal.getByText('Pending synthetic snack').count(), 0);
      await meal.getByText('How the clock works').click();
      await meal.getByText(/Your daily expenditure estimate already includes activity/).waitFor();
      const elapsed = page.getByRole('region', { name: 'Time since last logged meal' });
      await elapsed.getByText('45 m', { exact: true }).waitFor();
      await elapsed.getByText(/7:15 PM CST/).waitFor();
      await page.clock.runFor(60_000);
      await elapsed.getByText('46 m', { exact: true }).waitFor();

      await meal.getByText('Synthetic lentil bowl', { exact: true }).click();
      await meal.getByRole('button', { name: 'View meal details' }).click();
      const detail = page.getByRole('dialog');
      await detail.getByRole('heading', { name: 'Synthetic lentil bowl' }).waitFor();
      await detail.getByRole('button', { name: 'Close meal details' }).click();
      assert.equal(await meal.getByRole('button', { name: 'View meal details' }).evaluate(button => button === document.activeElement), true);

      const sleep = page.getByRole('region', { name: 'Sleep', exact: true });
      const date = sleep.getByLabel('Sleep date', { exact: true });
      assert.equal(await date.inputValue(), '2026-12-05', 'Account date stays in Central time over UTC midnight');
      await sleep.getByText(/7 h 35 m asleep/).waitFor();
      await sleep.getByText('Phone estimate', { exact: true }).waitFor();
      await sleep.getByText(/Phone estimate ended/).waitFor();
      await sleep.getByText('Bedtime and wake time aren’t included in this summary.').waitFor();
      assert.equal(await sleep.getByRole('button', { name: 'Next sleep date' }).isDisabled(), true);
      await sleep.getByRole('button', { name: 'Previous sleep date' }).click();
      await sleep.getByText('RingConn estimate', { exact: true }).waitFor();
      await sleep.getByText(/7 h 20 m session/).waitFor();
      assert.equal(await sleep.getByText(/asleep/).count(), 0);
      await date.fill('2026-12-03');
      await sleep.getByText('No sleep recorded for this date.').waitFor();
      await date.fill('2026-12-02');
      await sleep.getByText('Phone is still collecting sleep.').waitFor();
      await date.fill('2026-12-01');
      await sleep.getByText('Couldn’t load sleep for this date.').waitFor();
      await sleep.getByRole('button', { name: 'Retry sleep' }).click();
      await sleep.getByText('No sleep recorded for this date.').waitFor();
      await sleep.getByRole('button', { name: 'Fitness' }).click();
      assert.equal(await page.locator('html').getAttribute('data-fixture-destination'), 'fitness');
      await elapsed.getByRole('button', { name: 'Food log' }).click();
      assert.equal(await page.locator('html').getAttribute('data-fixture-destination'), 'food');

      const screen = page.locator('.nx-screen-time');
      await screen.getByText('42 m', { exact: true }).waitFor();
      await screen.getByRole('list', { name: 'Screen time by app' }).getByText('YouTube', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      await assertReadOnly(page);

      const empty = await clockPage(browser, width, true);
      await empty.getByText('No meals with a saved eating time yet.').waitFor();
      await empty.getByText('No sleep recorded for this date.').waitFor();
      await empty.getByText('No report in the last 7 days').waitFor();
      await assertReadOnly(empty);
    } finally {
      await browser.close();
    }
  });
}
