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

async function clockPage(browser, width, { empty = false, boundary = false, configuredPlan = false } = {}) {
  const page = await browser.newPage({
    viewport: { width, height: 820 }, colorScheme: width > 700 ? 'light' : 'dark', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block', reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(15_000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.install({ time: new Date(boundary ? '2026-12-06T17:14:40Z' : '2026-12-06T02:00:00Z') });
  await page.addInitScript(({ missing, boundary, configuredPlan }) => {
    const identity = { account_id: 'acc_clock_fixture', email: 'clock@example.invalid', name: 'Clock fixture' };
    const now = '2026-12-06T02:00:00Z';
    const day = '2026-12-05';
    const fixture = window.clockFixture = { reads: [], unexpected: [], mediaRequests: 0, failedSleepRead: false, configuredPlan };
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia() { fixture.mediaRequests++; return Promise.reject(Error('Unexpected media request')); },
    }});
    const recent = {
      id: 'meal_' + '1'.repeat(32), description: 'Synthetic lentil bowl', source: 'account-photo-estimate',
      consumedAt: '2026-12-06T01:15:00Z', accountLoggedAt: '2026-12-06T01:55:00Z',
      logDestination: 'account-local', logState: 'logged', countedInTotals: true, imageStored: false, total: { calories: boundary ? 10000 : 580, protein_g: 32.4 },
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
      coach_plan_get: () => ({ plan: { fasting_schedule: { days: ['sat'], cutoff: '19:15', hours: 3 } } }),
      food_history: () => ({ meals, total: meals.length, pendingCount: missing ? 0 : 1, undatedLoggedCount: 0 }),
      food_settings_get: () => ({ settings: { calorieTarget: 2000, expenditureEstimate: 2400, effectiveFrom: '2026-11-01' } }),
      food_get: body => ({ meal: meals.find(meal => meal.id === body.mealId) }),
      weight_list: () => ({ measurements: [] }),
      body_checkin_list: () => ({ checkins: [] }),
      exercise_list: () => ({ entries: [] }),
      steps_list: () => ({ a55Intervals: [] }),
      daily_recap: body => ({ recap: { date: body.date, timezone: 'America/Chicago', sleep: missing ?
        { status: 'no_record' } : sleep[body.date] ?? { status: 'no_record' } } }),
      spending_summary: body => {
        const sameDay = body.date === day;
        const netCents = missing ? null : sameDay ? 1234 : 0;
        return { summary: {
          period: 'day', start: body.date, end: body.date, currency: 'USD', netCents,
          postedCents: netCents, cashCents: null, refundCents: null,
          foodNetCents: null, pendingCents: missing ? null : 567,
          coverage: { status: missing ? 'unavailable' : sameDay ? 'partial' : 'complete', bankComplete: !sameDay,
            unverifiedCurrencyCount: 0, excludedNonUsdCount: 0, unclassifiedCount: 0, unresolvedCount: 0 },
        }};
      },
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
  }, { missing: empty, boundary, configuredPlan });
  await page.goto(base + '/cupcake/account', { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.getByRole('heading', { name: 'Clock', exact: true }).waitFor();
  return page;
}

async function assertReadOnly(page) {
  const stats = await page.evaluate(() => window.clockFixture);
  assert.deepEqual(stats.unexpected, [], 'Clock must use only bound account reads');
  assert.equal(stats.mediaRequests, 0);
  assert(stats.reads.some(row => row.action === 'food_settings_get'));
  assert(stats.reads.some(row => row.action === 'phone_daily_list' && row.kind === 'usage'));
  assert(stats.reads.some(row => row.action === 'spending_summary' && row.period === 'day'));
}


for (const [engine, width] of [['chromium', 320], ['webkit', 1280]]) {
  test('Compact Clock uses only confirmed readings in ' + engine + ' at ' + width + ' px', async () => {
    const browser = await engines[engine].launch();
    try {
      const page = await clockPage(browser, width, { configuredPlan: true });
      await page.locator('.cc-time-header time[datetime="2026-12-05"]').waitFor();
      const hero = page.getByRole('region', { name: 'Meal energy', exact: true });
      const dial = hero.locator('[data-meter="depletion"]');
      await dial.getByText('~505', { exact: true }).waitFor();
      await dial.getByText('estimated kcal remaining', { exact: true }).waitFor();
      const ring = dial.locator('.cc-clock-band-fill');
      const originalFill = Number((await ring.getAttribute('stroke-dasharray')).split(' ')[0]);
      await hero.getByText('32.4 g protein logged', { exact: true }).waitFor();
      const last = hero.getByRole('button', { name: /Synthetic lentil bowl/ });
      await last.getByText('7:15 PM CST', { exact: true }).waitFor();
      assert.equal(await hero.getByText('Pending synthetic snack').count(), 0);

      const meal = hero.locator('.cc-meal-clock > details');
      assert.equal(await meal.evaluate(details => details.open), false);
      await meal.locator(':scope > summary').click();
      const mealRow = meal.locator('.cc-clock-item').filter({ hasText: 'Synthetic lentil bowl' });
      await mealRow.getByText('Est. 505 kcal left', {exact:true}).waitFor();
      await mealRow.getByText('7:15 PM CST', {exact:true}).waitFor();
      const rowFill = () => mealRow.locator('.cc-meal-clock-track').evaluate(bar =>
        bar.firstElementChild.getBoundingClientRect().width / bar.getBoundingClientRect().width);
      assert(Math.abs((await rowFill()) - originalFill) < .001, 'Clock row and meal ring must agree');
      await meal.getByText('How the clock works').click();
      await meal.getByText(/Your daily expenditure estimate already includes activity/).waitFor();
      await page.clock.runFor(60_000);
      await hero.getByText('46 m since latest meal entry', { exact: true }).waitFor();
      assert(Number((await ring.getAttribute('stroke-dasharray')).split(' ')[0]) < originalFill, 'The actual meal ring depletes as time passes');
      assert((await rowFill()) < originalFill, 'The matching bar depletes too');

      await last.click();
      const detail = page.getByRole('dialog');
      await detail.getByRole('heading', { name: 'Synthetic lentil bowl' }).waitFor();
      await detail.getByRole('button', { name: 'Close meal details' }).click();
      assert.equal(await last.evaluate(button => button === document.activeElement), true);

      await page.locator('.cc-time-readings summary').filter({ hasText: /^Sleep/ }).click();
      await page.getByText('Phone estimate', { exact: true }).waitFor();
      await page.getByText(/Phone estimate ended/).waitFor();
      const recapReads = () => page.evaluate(() => window.clockFixture.reads.filter(row => row.action === 'daily_recap').length);
      const beforeHistory = await recapReads();
      await page.getByRole('button', { name: 'Sleep history' }).click();
      const sleep = page.getByRole('region', { name: 'Sleep history', exact: true });
      const date = sleep.getByLabel('Sleep date', { exact: true });
      assert.equal(await date.inputValue(), '2026-12-05', 'Account date stays in Central time over UTC midnight');
      await sleep.getByText('7 h 35 m asleep', { exact: true }).waitFor();
      assert.equal(await recapReads(), beforeHistory, 'Clock already has the current sleep reading');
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
      await page.getByRole('button', { name: 'Food log', exact: true }).click();
      assert.equal(await page.locator('html').getAttribute('data-fixture-destination'), 'food');

      const screen = page.locator('.nx-screen-time');
      await screen.getByText('42 m', { exact: true }).waitFor();
      assert.equal(await screen.evaluate(details => details.open), false);
      await screen.locator(':scope > summary').click();
      await screen.getByRole('list', { name: 'Screen time by app' }).getByText('YouTube', { exact: true }).waitFor();
      const spend = page.locator('.cc-time-reading-panel').filter({ has: page.locator('summary').filter({ hasText: /^Spent today/ }) });
      await spend.locator('summary').getByText('$12.34', { exact: true }).waitFor();
      await spend.locator('summary').getByText('Recorded subtotal', { exact: true }).waitFor();
      await spend.locator(':scope > summary').click();
      await spend.getByText('$5.67 pending · separate from this total').waitFor();
      assert.equal(await spend.getByText('Cash', { exact: true }).count(), 0);
      await spend.getByRole('button', { name: 'Receipts and bank history' }).click();
      assert.equal(await page.locator('html').getAttribute('data-fixture-destination'), 'bank');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      const fast = page.locator('.cc-time-reading-panel').filter({ has: page.locator('summary').filter({ hasText: /^Fasting/ }) });
      assert.equal(await fast.locator('summary').getByText(/^Target reached/).count(), 0);
      const fastSummary = fast.locator('summary');
      assert.equal(await fast.evaluate(details => details.open), false);
      await page.clock.setSystemTime(new Date('2026-12-06T04:15:01Z'));
      await page.clock.runFor(15_000);
      await fastSummary.locator('.cc-time-target-reached').waitFor();
      assert.match(await fastSummary.ariaSnapshot(), /Target reached.*3-hour saved target based on your food log/);
      await page.clock.setSystemTime(new Date('2026-12-06T06:00:01Z'));
      await page.clock.runFor(15_000);
      await page.locator('.cc-time-header time[datetime="2026-12-06"]').waitFor();
      await spend.locator('summary').getByText('$0.00', { exact: true }).waitFor();
      await spend.locator('summary').getByText('Net spending', { exact: true }).waitFor();
      await assertReadOnly(page);

      const empty = await clockPage(browser, width, { empty: true });
      await empty.getByText('Sources and history', { exact: true }).click();
      await empty.getByText('No confirmed meal with a saved eating time.').waitFor();
      await empty.getByText('No spending total is available for today.').waitFor();
      await empty.getByText('No tracked app time is available in the last 7 days.').waitFor();
      await empty.getByText('No sleep recorded for this date.').waitFor();
      assert.equal(await empty.locator('.cc-time-readings > *').count(), 0, 'No unavailable cards or synthetic zeroes in the overview');
      assert.equal(await empty.locator('.cc-time-hero').count(), 0);
      await assertReadOnly(empty);

      const boundary = await clockPage(browser, width, { boundary: true });
      await boundary.locator('[data-meter="depletion"] .cc-clock-band-fill').waitFor();
      await boundary.clock.runFor(30_000);
      await boundary.getByText('Outside the 16-hour view', { exact: true }).first().waitFor();
      assert.equal(await boundary.locator('.cc-time-dial .cc-clock-band-fill').count(), 0);
      await boundary.locator('[data-meter="elapsed"]').getByText('16 h 0 m', { exact: true }).waitFor();
      assert.equal(await boundary.locator('.cc-time-target-reached').count(), 0, 'Elapsed time alone never invents a fasting target');
      await boundary.getByRole('button', { name: /Synthetic lentil bowl/ }).waitFor();
      await assertReadOnly(boundary);

      await page.clock.setSystemTime(new Date('2026-12-06T09:00:00Z'));
      await page.clock.runFor(15_000);
      await hero.locator('[data-meter="elapsed"]').getByText('Estimated balance cleared', { exact: true }).waitFor();
      assert.equal(await hero.getByText('Outside the 16-hour view', { exact: true }).count(), 0);
      await hero.getByText('32.4 g protein logged', { exact: true }).waitFor();
      await last.getByText('7:15 PM CST', { exact: true }).waitFor();
      // The Chicago date changed. A fresh day-scoped snapshot can remount this disclosure.
      if (!await meal.evaluate(details => details.open)) await meal.locator(':scope > summary').click();
      await meal.getByText('Estimated balance at zero', { exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  });
}
