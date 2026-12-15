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

async function clockPage(browser, width, { empty = false, boundary = false, configuredPlan = false, ranges = false } = {}) {
  const page = await browser.newPage({
    viewport: { width, height: 820 }, hasTouch: ranges, colorScheme: width > 700 || (ranges && width === 320) ? 'light' : 'dark', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block', reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(15_000);
  const external = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    external.push(url.origin);
    return route.abort();
  });
  page.clockExternal = external;
  page.clockErrors = [];
  page.on('pageerror', error => page.clockErrors.push(String(error)));
  page.on('console', event => { if(event.type()==='error') page.clockErrors.push(event.text()); });
  await page.clock.install({ time: new Date(boundary ? '2026-12-06T17:14:40Z' : '2026-12-06T02:00:00Z') });
  await page.addInitScript(({ missing, boundary, configuredPlan, ranges }) => {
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
    if (ranges) {
      // Dec 1 dinner is context only. It starts the 12 h gap ending on Dec 2.
      meals.push({...recent,id:'meal_'+'3'.repeat(32),description:'Synthetic dinner',
        consumedAt:'2026-12-02T03:30:00Z',accountLoggedAt:'2026-12-02T03:31:00Z'});
      for (const date of ['2026-11-23','2026-11-24','2026-11-29','2026-12-02','2026-12-03','2026-12-04']) {
        meals.push({...recent, id:'meal_'+date.replaceAll('-','').repeat(4),
          description:'Synthetic oats '+date, consumedAt:date+'T15:30:00Z', accountLoggedAt:date+'T16:00:00Z',
          totalIsPartial:date==='2026-11-29', total:{calories:430,protein_g:18}});
      }
    }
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
      food_history: () => ({ meals, total: meals.length, pendingCount: missing ? 0 : 1, undatedLoggedCount: 0,
        ...(ranges && {pendingByDay:{[day]:1}}) }),
      clock_steps_get: ({day}) => ({day,steps:6001,deviceSteps:4000,revision:1,source:'owner-reported',
        history:[{at:'2026-12-05T10:00:00Z',revision:1,source:'quick-log',steps:6001,previous:4000,reason:'Synthetic daily correction.'}]}),
      clock_period: ({start,end}) => {
        const days = [];
        for (let d = Date.parse(start); d <= Date.parse(end) && days.length < 366; d += 86400000) {
          days.push({date:new Date(d).toISOString().slice(0,10), asleepMinutes:missing?null:420, sessionMinutes:null,
            sleepSource:missing?null:'ringconn', screenMinutes:missing?null:30, screenWindow:'full_day',
            apps:missing?[]:[{name:'Synthetic video',minutes:30}], steps:missing?null:3000,
            exerciseMinutes:missing?null:15, goalDone:missing?null:true, goalText:missing?null:'Walk around the block', weighed:null});
        }
        const review=ranges && start==='2026-12-04' && end===start;
        const week=ranges && start==='2026-11-23' && days.length===7;
        const daysInScope=days.length;
        const budget=daysInScope===30 ? null : review ? 14286 : daysInScope===3 ? 3000 : 10000*daysInScope;
        if (review) Object.assign(days[0],{steps:6001,stepSource:'owner-reported',deviceSteps:4000,stepRevision:1,goalText:'Walk 6,000 steps',goalDone:false});
        const items = [
          {transactionId:'synthetic-linked-'+start,day:start,merchant:'Synthetic market',amountCents:1200,
            reason:'food',dateBasis:'posted',matched:true,receiptId:'receipt_'+'3'.repeat(32)},
          {transactionId:'synthetic-open-'+end,day:end,merchant:'Synthetic diner',amountCents:3478,
            reason:'suspected',dateBasis:'authorized',matched:false,receiptId:null},
        ];
        if (fixture.matchConfirmed) {
          items[1].matched = true;
          items[1].receiptId = 'receipt_'+'4'.repeat(32);
        }
        return {start,end,timeZone:'America/Chicago',
          history:{days,coverage:{goals:true,sleep:true,screen:true,steps:true,exercise:true,weight:true}},
          spending:missing?null:{period:'custom',start,end,currency:'USD',netCents:4678,postedCents:4678,cashCents:0,
            periodBudget:ranges?{start,end,days:daysInScope,coveredDays:budget?daysInScope:22,
              spendCents:4678,budgetCents:budget,remainingCents:budget?budget-4678:null,
              spentPercent:budget?Math.round(4678*1000/budget)/10:null,partial:true,estimated:daysInScope===3}:null,
            weeklyPay:week?{start,end,weekToDate:false,spendCents:4678,payCents:70000,spentPercent:6.7,
              remainingCents:65322,remainingPercent:93.3,partial:true,pendingCents:567,basis:'payroll',sampleWeeks:1,selectedSpendPercent:100}:review?{start:'2026-11-30',end:'2026-12-05',weekToDate:true,spendCents:120000,payCents:100000,spentPercent:120,
              remainingCents:-20000,remainingPercent:-20,partial:true,pendingCents:567,basis:'payroll',sampleWeeks:1,selectedSpendPercent:3.9}:null,
            refundCents:0,pendingCents:567,counts:{pending:1,cash:0,posted:2,refund:0},
            coverage:{status:'complete',bankComplete:true},
            reconciliation:{eligible:2,matched:fixture.matchConfirmed?2:1,open:fixture.matchConfirmed?0:1,suspected:1,items}}};
      },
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
  }, { missing: empty, boundary, configuredPlan, ranges });
  await page.goto(base + '/cupcake/account', { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.getByRole('heading', { name: 'Clock', exact: true }).waitFor();
  return page;
}

async function assertReadOnly(page, hasGuide=false) {
  const stats = await page.evaluate(() => window.clockFixture);
  assert.deepEqual(stats.unexpected, [], 'Clock must use only bound account reads');
  assert.equal(stats.mediaRequests, 0);
  assert(stats.reads.some(row => row.action === 'food_settings_get'));
  assert(stats.reads.some(row => row.action === 'phone_daily_list' && row.kind === 'usage'));
  assert.equal(stats.reads.some(row => row.action === 'spending_summary' && row.period === 'day'), !hasGuide);
}


for (const [engine, width] of [['chromium', 320], ['webkit', 1280]]) {
  test('Compact Clock uses only confirmed readings in ' + engine + ' at ' + width + ' px', async () => {
    const browser = await engines[engine].launch();
    try {
      const page = await clockPage(browser, width, { configuredPlan: true });
      await page.locator('.cc-time-header time[datetime="2026-12-05"]').waitFor();
      const hero = page.getByRole('region', { name: 'Meal energy', exact: true });
      const energy = hero.locator(':scope > details > summary');
      const fasting = page.locator('.cc-time-reading-panel > summary').filter({hasText:/^Fasting/});
      await energy.getByText('~505 kcal left',{exact:true}).waitFor();
      await energy.getByText('Synthetic lentil bowl',{exact:true}).waitFor();
      assert.equal(await hero.locator('details[open]').count(),0);
      assert.equal(await hero.locator('.cc-time-dial').count(),0);
      assert.ok((await energy.boundingBox()).height<=56,'Compact energy matches other readings');
      await fasting.getByText('45 m',{exact:true}).waitFor();
      assert.equal(await page.getByText('45 m',{exact:true}).count(),1,'Only Fasting shows elapsed time');
      await energy.click();
      const dial = hero.locator('[data-meter="depletion"]');
      await dial.getByText('~505', { exact: true }).waitFor();
      await dial.getByText('estimated kcal remaining', { exact: true }).waitFor();
      const ring = dial.locator('.cc-clock-band-fill');
      const originalFill = Number((await ring.getAttribute('stroke-dasharray')).split(' ')[0]);
      await hero.locator('.cc-time-meal-summary').filter({hasText:'32.4 g protein logged'}).waitFor();
      const last = hero.getByRole('button', { name: /Synthetic lentil bowl/ });
      await last.getByText('7:15 PM CST', { exact: true }).waitFor();
      assert.equal(await hero.getByText('Pending synthetic snack').count(), 0);

      const meal = hero.locator('.cc-meal-clock > details');
      assert.equal(await meal.evaluate(details => details.open), true, 'One tap reveals the meal buttons');
      const mealRow = meal.locator('.cc-clock-item').filter({ hasText: 'Synthetic lentil bowl' });
      await mealRow.getByText('Est. 505 kcal left', {exact:true}).waitFor();
      await mealRow.getByText('7:15 PM CST', {exact:true}).waitFor();
      const rowFill = () => mealRow.locator('.cc-meal-clock-track').evaluate(bar =>
        bar.firstElementChild.getBoundingClientRect().width / bar.getBoundingClientRect().width);
      assert(Math.abs((await rowFill()) - originalFill) < .001, 'Clock row and meal ring must agree');
      await meal.getByText('How the clock works').click();
      await meal.getByText(/Your daily expenditure estimate already includes activity/).waitFor();
      await page.clock.runFor(60_000);
      await fasting.getByText('46 m',{exact:true}).waitFor();
      assert.doesNotMatch(await hero.innerText(),/46 m since latest meal entry/);
      assert.notEqual(await energy.locator('strong').innerText(),'~505 kcal left');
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
      await boundary.locator('.cc-time-hero > details > summary').click();
      await boundary.locator('[data-meter="depletion"] .cc-clock-band-fill').waitFor();
      await boundary.clock.runFor(30_000);
      await boundary.getByText('Outside the 16-hour view', { exact: true }).first().waitFor();
      assert.equal(await boundary.locator('.cc-time-dial .cc-clock-band-fill').count(), 0);
      await boundary.locator('.cc-time-reading-panel > summary').filter({hasText:/^Fasting/}).getByText('16 h 0 m', { exact: true }).waitFor();
      await boundary.locator('.cc-time-hero > details > summary').getByText('Outside view').waitFor();
      assert.equal(await boundary.locator('.cc-time-target-reached').count(), 0, 'Elapsed time alone never invents a fasting target');
      await boundary.getByRole('button', { name: /Synthetic lentil bowl/ }).waitFor();
      await assertReadOnly(boundary);

      await page.clock.setSystemTime(new Date('2026-12-06T09:00:00Z'));
      await page.clock.runFor(15_000);
      // A fresh Chicago day snapshot may remount the live disclosure.
      await energy.getByText('0 kcal left',{exact:true}).waitFor();
      if (!await energy.evaluate(el=>el.parentElement.open)) await energy.click();
      await dial.getByText('Estimated balance cleared', { exact: true }).waitFor();
      assert.equal(await hero.getByText('Outside the 16-hour view', { exact: true }).count(), 0);
      await hero.locator('.cc-time-meal-summary').filter({hasText:'32.4 g protein logged'}).waitFor();
      await last.getByText('7:15 PM CST', { exact: true }).waitFor();
      assert.equal(await meal.evaluate(details=>details.open),true);
      await meal.getByText('Estimated balance at zero', { exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  });
}

for (const [engine,width] of [['chromium',384],['webkit',320]]) {
  test('Clock date controls, daily drilldown and charge credit in '+engine+' at '+width+' px', async () => {
    const browser = await engines[engine].launch();
    try {
      const page = await clockPage(browser,width,{ranges:true});
      // Match the full account shell's palette in the standalone Clock preview.
      for (const sheet of ['assistant-appearance','noir/noir-charts']) {
        await page.addStyleTag({url:base+'/src/components/cupcake/'+sheet+'.css?direct'});
      }
      const shots = process.env.CUPCAKE_LAYOUT_SHOTS;
      async function shot(name) {
        assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),'no horizontal page clipping');
        if (shots) await page.screenshot({animations:'disabled',path:join(shots,'clock-'+width+'-'+name+'.png')});
      }
      const button = name => page.getByRole('button',{name,exact:true});
      const periods = () => page.evaluate(()=>window.clockFixture.reads.filter(r=>r.action==='clock_period'));
      const score = page.getByRole('region',{name:'Clock score',exact:true});
      const current = page.locator('.cc-period-nav button[aria-expanded]');
      const next = button('Next period');
      async function read(start,end,points) {
        await page.locator('.cc-period-nav time[datetime="'+start+'"]').waitFor();
        await score.locator('.cc-period-ring').getByText(String(points),{exact:true}).waitFor();
        assert.equal(await page.getByRole('region',{name:'Meal energy',exact:true}).count(),1,'historical meal cards cannot survive a date change');
        const reads = await periods();
        assert.deepEqual(reads.at(-1),{action:'clock_period',start,end});
      }
      async function preset(name) {
        await current.tap();
        await page.getByRole('group',{name:'Choose Clock dates'}).getByRole('button',{name}).tap();
      }
      await read('2026-12-05','2026-12-05',80);
      assert(await next.isDisabled());
      const liveEnergy=page.locator('.cc-time-hero > details > summary');
      await liveEnergy.getByText('~505 kcal left',{exact:true}).waitFor();
      await shot('today');
      await liveEnergy.tap();
      await page.locator('.cc-time-dial .cc-clock-band-fill').waitFor();
      await shot('meal-energy');
      await liveEnergy.tap();
      await preset(/^Yesterday/);
      await read('2026-12-04','2026-12-04',80);
      const past = page.getByRole('region',{name:'Meal energy',exact:true});
      await past.getByText('Synthetic oats 2026-12-04',{exact:true}).waitFor();
      assert.equal(await page.getByText('Synthetic lentil bowl',{exact:true}).count(),0);
      const replay = past.getByRole('slider',{name:'Replay hourly meal energy'});
      await replay.waitFor();
      assert.match(await replay.getAttribute('aria-valuetext'),/430 kcal logged/);
      await shot('yesterday');
      const pay=score.locator('.cc-week-pay');
      await pay.getByText('120% spent · Partial').waitFor();
      const paySummary=pay.locator('summary');
      await paySummary.getByText('32.7%',{exact:true}).waitFor();
      assert.match(await paySummary.innerText(), /Daily spend/);
      assert.match(await paySummary.innerText(), /\$46\.78 of \$142\.86 guide/);
      assert.deepEqual(await paySummary.locator('.cc-pay-bar i').evaluateAll(ns=>ns.map(n=>n.style.width)),['32.7%','100%']);
      await paySummary.tap();
      await pay.getByText('$96.08',{exact:true}).waitFor();
      await pay.getByText('−20%',{exact:false}).waitFor();
      await pay.getByText('$200.00',{exact:true}).waitFor();
      await pay.getByText(/3.9% of this week/).waitFor();
      await shot('weekly-pay');
      await pay.locator('summary').tap();
      await score.locator('.cc-review-primary').tap();
      await score.getByText('Daily goals · 1/1').waitFor();
      const journal=score.locator('.cc-step-journal');
      await journal.locator('summary').tap();
      await journal.getByText('Synthetic daily correction.').waitFor();
      await journal.getByText('4,000 → 6,001').waitFor();
      await button('Use device reading').tap();
      await button('Confirm restore').waitFor();
      await button('Cancel').tap();
      await shot('steps-report');
      await score.locator('.cc-review-primary').tap();
      await replay.press('ArrowLeft');
      assert.match(await replay.getAttribute('aria-valuetext'),/8:59 AM CST · 0 kcal logged/);
      await replay.press('ArrowRight');
      assert.match(await replay.getAttribute('aria-valuetext'),/9:59 AM CST · 430 kcal logged/);
      await past.getByRole('button',{name:/Synthetic oats 2026-12-04/}).tap();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('heading',{name:'Synthetic oats 2026-12-04'}).waitFor();
      await dialog.getByRole('button',{name:'Close meal details'}).tap();
      await next.tap();
      await read('2026-12-05','2026-12-05',80);
      await button('Previous period').tap();
      await read('2026-12-04','2026-12-04',80);

      await preset(/^Last week/);
      await read('2026-11-23','2026-11-29',69);
      await past.getByText('3 of 7 days logged',{exact:true}).waitFor();
      await past.getByText('1,290',{exact:true}).waitFor();
      assert.match(await paySummary.innerText(), /Weekly spend/);
      assert.match(await paySummary.innerText(), /\$46\.78 of \$700\.00 pay/);
      assert.equal(await paySummary.locator('.cc-pay-bar').count(),1,'full week gets just one meter');
      await shot('week');
      const selected = past.getByRole('button',{name:/Nov 29/});
      await selected.tap();
      await read('2026-11-29','2026-11-29',80);
      await replay.waitFor();
      assert.match(await replay.getAttribute('aria-valuetext'),/430 known kcal logged/);
      await past.getByText('Partial log · remaining energy unavailable',{exact:true}).waitFor();
      assert.equal(await past.getByText(/saved daily burn estimate/).count(),0);
      await shot('partial-replay');
      await page.locator('.cc-period-title button').filter({hasText:/Nov 23/}).tap();
      await read('2026-11-23','2026-11-29',69);
      await preset(/^Last month/);
      await read('2026-11-01','2026-11-30',62);
      await past.getByText('3 of 30 days logged',{exact:true}).waitFor();
      assert.equal(await paySummary.locator('.cc-pay-bar').count(),0);
      assert.match(await paySummary.innerText(), /30-day spend/);
      await paySummary.tap();
      await pay.getByText(/Pay covers 22 of 30 days/).waitFor();
      await shot('missing-pay');
      await paySummary.tap();
      const activity = page.locator('.cc-past-readings details').filter({has:page.locator('summary').filter({hasText:/^Activity/})});
      await activity.locator('summary').tap();
      await activity.getByText('90,000',{exact:true}).waitFor();
      await activity.getByRole('button',{name:'More days'}).tap();
      await activity.getByRole('button',{name:/Nov 20/}).waitFor();
      await preset(/^Custom dates/);
      const start = page.getByLabel('Start',{exact:true}), end = page.getByLabel('End',{exact:true});
      const apply = button('Apply dates');
      const before = (await periods()).length;
      await start.fill('2026-12-02');
      assert(await apply.isDisabled());
      await end.fill('2026-12-06');
      assert(await apply.isDisabled());
      await start.fill('2024-01-01');
      await end.fill('2026-12-04');
      assert(await apply.isDisabled());
      await start.fill('2026-12-02');
      assert.equal((await periods()).length,before,'invalid dates never request a report');
      assert(await apply.isEnabled());
      await shot('dates');
      await apply.tap();
      await read('2026-12-02','2026-12-04',81);
      assert.match(await paySummary.innerText(), /3-day spend/);
      assert.match(await paySummary.innerText(), /155.9%/);
      assert.match(await paySummary.innerText(), /est\. \$30\.00 guide/);
      assert.equal(await pay.getAttribute('data-over'),'true');
      await shot('custom-budget');
      await score.locator('.cc-review-primary').tap();
      await score.getByText('Charges matched · 1/2',{exact:true}).waitFor();
      await score.getByText('Days with a meal log · 3/3',{exact:true}).waitFor();
      await score.getByText('Daily goals · 3/3',{exact:true}).waitFor();
      await score.getByText('12 h 0 m between meals',{exact:true}).waitFor();
      await score.getByText('+0.5 pts',{exact:true}).waitFor();
      // The two gaps of exactly 24 h do not imply fasting.
      assert.equal(await score.getByRole('progressbar',{name:'Meal timing credit'}).getAttribute('value'),'0.25');
      await shot('score');
      const reading = name => page.locator('.cc-past-readings details').filter({has:page.locator('summary').filter({hasText:name})});
      const screen = reading(/^Screen time/);
      await screen.locator('summary').tap();
      await screen.getByText('1 h 30 m',{exact:true}).waitFor();
      assert.equal(await screen.getByText(/Synthetic video/).count(),3);
      await reading(/^Sleep/).locator('summary').tap();
      assert.equal(await reading(/^Sleep/).locator('.cc-period-line').count(),3);
      assert.equal(await reading(/^Spending/).count(),0,'No duplicate bank row');
      await paySummary.tap();
      await pay.getByText('Posted charges',{exact:true}).waitFor();
      await pay.getByText('$5.67 pending · excluded',{exact:true}).waitFor();
      await pay.getByRole('button',{name:'Receipts and bank history'}).waitFor();
      await paySummary.tap();
      await score.getByRole('button',{name:/Review 1 charge.*100 pts/}).tap();
      await score.getByText('Dec 4 · Likely food',{exact:true}).waitFor();
      assert.equal(await score.getByText('Synthetic market',{exact:true}).count(),0);
      await button('Include 1 matched').tap();
      await score.getByText('Dec 2 · Receipt matched',{exact:true}).waitFor();
      await shot('charges');
      // A confirmed change to the linked charge should earn the unclaimed points for its own dates.
      await page.evaluate(()=> {
        window.clockFixture.matchConfirmed = true;
        window.dispatchEvent(new CustomEvent('cupcake-account-data-changed',{detail:'purchase'}));
      });
      await read('2026-12-02','2026-12-04',100);
      await score.getByText('2 of 2 matched',{exact:true}).waitFor();
      assert.equal(await score.getByText(/Review 1 charge/).count(),0);
      await page.evaluate(()=> {
        window.clockFixture.matchConfirmed = false;
        window.dispatchEvent(new CustomEvent('cupcake-account-data-changed',{detail:'purchase'}));
      });
      await read('2026-12-02','2026-12-04',81);
      const review = score.getByRole('button',{name:/Review 1 charge/});
      if ((await review.getAttribute('aria-expanded')) !== 'true') await review.tap();
      assert.equal(await score.locator('button.cc-log-mic:not(.cc-period-charges *)').count(),0,'General recorder lives in the header');
      await score.getByRole('button',{name:'Explain Synthetic diner $34.78 on Dec 4'}).waitFor();
      await score.getByRole('button',{name:/^Synthetic diner/}).tap();
      const route = new URL(page.url()).searchParams;
      assert.equal(route.get('view'),'receipts');
      assert.equal(route.get('transaction'),'synthetic-open-2026-12-04');
      assert.equal(route.has('receipt'),false);
      await assertReadOnly(page,true);
      assert.deepEqual(page.clockExternal,[],'no external networking');
      assert.deepEqual(page.clockErrors,[],'no console errors, duplicate keys or browser exceptions');
    } finally {
      await browser.close();
    }
  });
}
