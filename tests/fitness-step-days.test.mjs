// Exercise the actual Today → Fitness journey with a local, synthetic account.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-step-days-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  plugins: [{ name: 'synthetic-step-history', configureServer(s) {
    s.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await (process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium).launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  // WebKit cannot seed the legacy IndexedDB audio draft in this fixture.
  if (browser.browserType() === webkit) await page.addInitScript(() => sessionStorage.setItem('synthetic-legacy-seeded', '1'));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date('2026-03-18T16:00:00Z'));
  // Allow Vite to compile the signed-in route on a cold cache. Keep UI action timeouts unchanged.
  await page.goto(base + '/cupcake/account?tab=feed', { timeout: 60000 });
  await page.getByLabel('Email', { exact: true }).fill('a@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('Synthetic password 123!');
  await page.evaluate(() => {
    const fallback = window.fetch;
    let empty = false;
    window.clearSyntheticStepReadings = () => { empty = true; };
    window.stepReads = [];
    window.refreshReads = [];
    // Drive the real one-minute intervals without waiting a minute per check.
    const minuteTimers = new Map();
    const start = window.setInterval.bind(window), stop = window.clearInterval.bind(window);
    window.setInterval = (fn, ms, ...args) => {
      const id = start(fn, ms, ...args);
      if (ms === 60000) minuteTimers.set(id, () => fn(...args));
      return id;
    };
    window.clearInterval = id => { minuteTimers.delete(id); stop(id); };
    window.minute = () => [...minuteTimers.values()].forEach(tick => tick());
    window.syncRing = () => {
      window.stepReport = {row:{date:'2026-03-18', count:8218, source:'ringconn', winningSource:'ringconn', sourcesCount:2,
        windowBasis:'calendar_day', windowEnd:'2026-03-18T15:36:00Z', capturedAt:'2026-03-18T15:58:00Z', updatedAt:'2026-03-18T15:59:00Z',
        sources:[{source:'ringconn',count:8218},{source:'galaxy_a55',count:8000}]}};
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted:true }));
    };
    const identity = { account_id:'acc_synthetic_a', email:'a@example.invalid', name:'Synthetic A' };
    window.fetch = (input, init) => {
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
      if (body.action === 'clock_steps_get') {
        window.stepReads.push({body, owner:new Headers(init.headers).get('x-cupcake-account-context')});
        const result = Response.json({ok:true, identity, ...window.stepReport?.state});
        if (window.stepReport?.hold) return new Promise(resolve => { window.finishReport = () => resolve(result); });
        return Promise.resolve(result);
      }
      if (body.action !== 'steps_list') return fallback(input, init);
      if (!body.includeA55Intervals) window.refreshReads.push([body.start,body.end]);
      if (window.failSteps) return Promise.resolve(Response.json({ ok:true, identity, entries:null }));
      return Promise.resolve(Response.json({ ok:true, identity, averageSource: 'galaxy_a55', entries: empty ? [] : [
        window.stepReport?.row ?? { date: '2026-03-18', count: 8000, source: 'galaxy_a55', windowBasis: 'calendar_day' },
        { date: '2026-03-17', count: 7999, source: 'health_connect', windowBasis: 'trailing_24h_previous_day',
          windowStart: '2026-03-17T12:00:00Z', windowEnd: '2026-03-18T12:00:00Z' },
        { date: '2026-03-15', count: 0, source: 'galaxy_a55', windowBasis: 'calendar_day', windowStart: '2026-03-15T05:00:00Z', windowEnd: '2026-03-16T05:00:00Z' },
        { date: '2026-03-14', count: 1900, source: 'galaxy_a55', windowBasis: 'calendar_day', windowStart: '2026-03-14T05:00:00Z', windowEnd: '2026-03-15T04:45:00Z' },
        { date: '2026-03-12', count: 8000, source: 'native_health:com.ringconn' },
        { date: '2026-03-08', count: 4700, source: 'ringconn', sources:[{source:'ringconn',count:4700},{source:'galaxy_a55',count:3200}], windowBasis: 'calendar_day', windowStart: '2026-03-08T06:00:00Z', windowEnd: '2026-03-09T05:00:00Z' },
        { date: '2026-02-16', count: 2201, source: 'apple_health', windowBasis: 'calendar_day' },
        { date: '2026-02-15', count: 4800, source: 'health_connect', windowBasis: 'calendar_day' },
      ].filter(day => day.date >= body.start && day.date <= body.end) }));
    };
  });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const tile = page.getByRole('button', { name: /Steps today 8,000, Goal reached/ });
  await tile.waitFor();
  await page.clock.setFixedTime(new Date('2026-03-18T16:00:03Z'));
  await page.evaluate(() => { window.refreshReads = []; window.syncRing(); });
  const homeSteps = page.locator('.nx-steps-mini');
  await homeSteps.getByText('8,218', {exact:true}).waitFor();
  assert.match(await homeSteps.innerText(), /RingConn · 24m\sago · Higher\sof\s2/);
  assert.deepEqual(await page.evaluate(() => window.refreshReads), [['2026-03-18','2026-03-18']]);
  await page.clock.setFixedTime(new Date('2026-03-18T16:00:06Z'));
  await page.evaluate(() => { window.failSteps = true; window.dispatchEvent(new Event('focus')); });
  await homeSteps.getByText(/Refresh failed/).waitFor();
  assert.match(await homeSteps.innerText(), /8,218/);
  await page.clock.setFixedTime(new Date('2026-03-18T16:01:06Z'));
  await page.evaluate(() => {
    window.failSteps = false;
    window.stepReport = null;
    window.refreshReads = [];
    window.minute();
  });
  await tile.waitFor();
  assert.deepEqual(await page.evaluate(() => window.refreshReads), [['2026-03-18','2026-03-18']]);
  assert.doesNotMatch(await homeSteps.innerText(), /Refresh failed|RingConn/);
  await page.clock.setFixedTime(new Date('2026-03-18T16:02:06Z'));
  await page.evaluate(() => {
    window.refreshReads = [];
    Object.defineProperty(document, 'visibilityState', {value:'hidden', configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
    window.minute();
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForTimeout(350);
  assert.deepEqual(await page.evaluate(() => window.refreshReads), []);
  await page.evaluate(() => {
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(() => window.refreshReads.length === 1);
  await homeSteps.click();
  const card = page.getByRole('article', { name: 'Steps', exact: true });
  await card.getByText('8,000 goal reached', { exact: true }).waitFor();
  assert.match(await card.getByRole('group', { name: /last seven days/ }).getByRole('button', { pressed: true }).textContent(), /^Today18$/);
  const days = card.getByRole('group', { name: /last seven days/ }).getByRole('button');
  assert.equal(await days.count(), 7);
  // The strip has no dead gaps: every point from the first column to the last lands on a day (the 2 px gaps belong to
  // the neighbours' invisible hit areas). At 390 px that makes each day's tap area about 45 px wide.
  await card.getByRole('group', { name: /last seven days/ }).evaluate(strip => strip.scrollIntoView({ block: 'center', behavior: 'instant' }));
  assert.equal(await days.first().evaluate(first => {
    const cols = [...first.parentElement.querySelectorAll('.nx-steps-col')];
    const y = first.getBoundingClientRect().top + 20, end = cols.at(-1).getBoundingClientRect().right;
    for (let x = Math.ceil(first.getBoundingClientRect().left); x < end; x += 0.5) {
      if (!document.elementFromPoint(x, y)?.closest('.nx-steps-col')) return x;
    }
    return 'covered';
  }), 'covered');
  const yesterday = card.getByRole('button', { name: /Tue, Mar 17, 7,999 steps/ });
  await yesterday.focus();
  await yesterday.press('Enter');
  assert.equal(await card.locator('.nx-steps-big').innerText(), '7,999');
  assert.match(await card.textContent(), /8,000 goal \(99%\)/);
  assert.match(await card.textContent(), /Rolling 24 hours.*7:00 AM.*7:00 AM CT/);
  assert.equal(await card.getAttribute('data-goal-met'), 'false');
  // Updating today's data in the background preserves an active historical selection.
  await page.clock.setFixedTime(new Date('2026-03-18T16:02:10Z'));
  await page.evaluate(() => { window.refreshReads = []; window.syncRing(); });
  await card.getByRole('button', { name: /Today, 8,218 steps/ }).waitFor();
  assert.equal(await card.locator('.nx-steps-big').innerText(), '7,999');
  assert.deepEqual(await page.evaluate(() => window.refreshReads), [['2026-03-18','2026-03-18']]);
  await card.getByRole('button', { name: /Today, 8,218 steps/ }).click();
  assert.equal(await card.locator('.nx-steps-big').innerText(), '8,218');
  const devices = card.getByRole('group',{name:'Synced devices'});
  assert.match(await devices.innerText(), /Galaxy A55 · 8,000/);
  assert.match(await devices.locator('.is-winner').innerText(), /RingConn · 8,218/);
  assert.match(await card.innerText(), /Through 10:36 AM CT · 26m ago/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.evaluate(() => { window.stepReport = null; });
  await card.getByRole('button',{ name:'Refresh steps' }).click();
  await card.getByRole('button', { name: /Today, 8,000 steps/ }).waitFor();
  assert.equal(await devices.count(), 0);
  console.log('Passed: one foreground day read, source age, failed refresh, preserved history, one winner and both sensors.');
  await card.getByRole('button', { name: /Mon, Mar 16, no reading/ }).click();
  await card.getByText('No step reading for Mon, Mar 16.').waitFor();
  assert.equal(await card.getByRole('progressbar').count(), 0);
  await card.getByRole('button', { name: /Sun, Mar 15, 0 steps/ }).click();
  assert.equal(await card.locator('.nx-steps-big').innerText(), '0');
  assert.equal(await card.getByRole('progressbar').getAttribute('aria-valuenow'), '0');
  await card.getByRole('button', { name: /Today, 8,000 steps, goal reached/ }).click();
  assert.match(await card.textContent(), /Galaxy A55/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const history = card.locator('details.nx-step-history');
  const toggle = history.locator('summary');
  assert.match(await toggle.innerText(), /0 avg · 1 of 7 days/);
  await toggle.click();
  // The average names its own window, and every day of that window is a row (plus today's partial count).
  await history.getByText('1 of 7 complete phone days · Wed, Mar 11 – Tue, Mar 17').waitFor();
  assert.equal(await history.locator('[data-date]').count(), 8);
  assert.equal(await history.locator('[data-date]:not([data-date="2026-03-18"])').count(), 7);
  assert.match(await history.innerText(), /Only midnight-to-midnight Galaxy A55 days count/);
  assert.match(await history.innerText(), /Today’s count is still partial, so it isn’t included/);
  const rowText = date => history.locator(`[data-date="${date}"]`).innerText();
  assert.match(await rowText('2026-03-18'), /Today\s+Galaxy A55 · so far, not counted\s+8,000/);
  assert.match(await rowText('2026-03-16'), /Mon, Mar 16\s+No reading · not counted/);
  assert.match(await rowText('2026-03-15'), /Galaxy A55 · reported zero, counted\s+0/);
  assert.match(await rowText('2026-03-14'), /Galaxy A55 · partial day, not counted/);
  assert.match(await rowText('2026-03-12'), /RingConn · not in A55 average/);
  assert.match(await rowText('2026-03-17'), /Health Connect · not in A55 average/);
  // Midnight Chicago boundaries, including the oldest completed day. Today's live 8,000 is excluded.
  await history.getByRole('button', { name: '30 days', exact: true }).click();
  await history.getByText('2 of 30 complete phone days · Mon, Feb 16 – Tue, Mar 17').waitFor();
  assert.equal(await history.locator('.nx-step-history-stat strong').innerText(), '1,600 steps');
  assert.match(await rowText('2026-03-08'), /RingConn · 3,200 from A55 in average\s+4,700/);
  assert.equal(await history.getByRole('listitem').count(), 31);
  await history.getByRole('button', { name: /View Mon, Feb 16/ }).click();
  const heading = card.getByRole('heading', { name: 'Steps · Mon, Feb 16' });
  await heading.waitFor();
  assert.equal(await heading.evaluate(el => el === document.activeElement), true);
  await card.getByText('Apple Health', { exact: true }).waitFor();
  await days.getByText('Today', { exact: true }).click();
  await card.getByRole('heading', { name: 'Steps today' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await history.getByRole('button', { name: 'Earlier days' }).click();
  // Paging brings the new page's date range into view and focus, and the list starts at its top.
  const caption = history.locator('.nx-step-history-caption');
  await history.getByText('Earlier days · Sat, Jan 17 – Sun, Feb 15, 2026').waitFor();
  assert.equal(await caption.evaluate(el => el === document.activeElement), true);
  assert.equal(await history.locator('.nx-step-history-list').evaluate(el => el.scrollTop), 0);
  assert.equal(await history.getByRole('listitem').count(), 30);
  assert.match(await history.locator('[data-date="2026-02-15"]').innerText(), /Health Connect\s+4,800/);
  await history.getByRole('button', { name: /View Sun, Feb 15/ }).click();
  await card.getByRole('heading', { name: 'Steps · Sun, Feb 15' }).waitFor();
  assert.equal(await card.locator('.nx-steps-big').innerText(), '4,800');
  assert.equal(await history.locator('.nx-step-history-stat strong').innerText(), '1,600 steps');
  await history.getByRole('button', { name: 'Earlier days' }).click();
  await history.getByText('No step readings in this period.').waitFor();
  await history.getByRole('button', { name: 'Newer days' }).click();
  await history.getByRole('button', { name: /View Sun, Feb 15/ }).waitFor();
  await history.getByRole('button', { name: 'Newer days' }).click();
  // Jump straight to an older date: its page loads and that row takes focus.
  await history.getByLabel('Go to a date').fill('2026-01-20');
  await history.getByText('Earlier days · Sat, Jan 17 – Sun, Feb 15, 2026').waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-date') === '2026-01-20');
  assert.match(await history.locator('[data-date="2026-01-20"]').innerText(), /Tue, Jan 20\s+No reading/);
  await history.getByLabel('Go to a date').fill('2026-03-15');
  await history.getByText('Today, then the days in this average').waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-date') === '2026-03-15');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // Only the selected day with a report can trigger an authenticated receipt read.
  assert.deepEqual(await page.evaluate(() => window.stepReads), []);
  await days.getByText('Today', { exact:true }).click();
  const details = card.getByRole('group', {name:'Step source details'});
  const date='2026-03-18';
  const report = async (history, deviceSteps, { device=false, hold=false, revision=history[0].revision, untrackedSteps=history[0].untrackedSteps }={}) => {
    const source=device?'galaxy_a55':'owner-reported';
    const count=device?deviceSteps:untrackedSteps===undefined?history[0].steps
      :Math.max(deviceSteps??0,history[0].deviceFloor??0)+untrackedSteps;
    const row={date, count, source, stepRevision:revision, deviceSteps, untrackedSteps,
      sources:[{source,count}, ...(!device && deviceSteps!==null ? [{source:'galaxy_a55',count:deviceSteps}] : [])]};
    const state={day:date, steps:count, deviceSteps, revision:history[0].revision, requestId:'synthetic-private-id',
      source:device?'device':'owner-reported', history};
    await page.evaluate(value => { window.stepReport=value; }, { row, state, hold });
    await card.getByRole('button',{name:'Refresh steps'}).click();
    await card.locator('.nx-steps-big').getByText(count.toLocaleString('en-US'),{exact:true}).waitFor();
  };
  const phone={day:date, revision:1, source:'quick-log', channel:'phone', delta:150, previous:8000, steps:8150,
    at:'2026-03-18T14:12:00+00:00', trackDevice:true, reason:'PRIVATE synthetic reason'};
  await report([phone],8000);
  await details.getByText('Phone call · +150 steps · 9:12 AM CT').waitFor();
  assert.match(await details.innerText(),/Galaxy A55 · 8,000 steps.*until the device catches up/);
  assert.doesNotMatch(await card.innerText(), /PRIVATE|synthetic-private-id/);
  const reads=()=>page.evaluate(() => window.stepReads);
  assert.deepEqual(await reads(), [{owner:'acc_synthetic_a',body:{action:'clock_steps_get',day:date}}]);
  await report([phone],8220,{device:true});
  await details.getByText(/Galaxy A55 · 8,220 steps.*caught up/).waitFor();
  assert.match(await details.innerText(), /Phone call · \+150 steps/);
  assert.equal((await reads()).length, 1, 'device catch-up reuses the same immutable receipt');
  const talk={...phone, revision:2, previous:8220, steps:8400, channel:'talk', delta:180};
  await report([talk,phone],8220);
  await details.getByText(/In-app Talk · \+180 steps/).waitFor();
  assert.doesNotMatch(await details.innerText(), /Phone call/);
  const manual={day:date,revision:3,steps:6000,source:'quick-log',reason:'Added 9,999 steps by phone.',at:phone.at};
  await report([manual,talk,phone],null);
  await details.getByText(/Manual total/).waitFor();
  assert.match(await details.innerText(), /Earlier · In-app Talk · \+180 steps/);
  assert.match(await details.innerText(), /No device reading yet/);
  assert.doesNotMatch(await details.innerText(), /9,999|Phone call/);
  const restore={day:date,revision:4,steps:0,source:'restore',at:phone.at};
  await report([restore,manual,talk,phone],0,{device:true});
  await details.getByText(/Device reading restored/).waitFor();
  assert.match(await details.innerText(), /Galaxy A55 · 0 steps.*Only the device total counts/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // Keep a confirmed untracked manual entry and the preceding phone receipt
  // visible through both increasing and decreasing sensor corrections.
  const byPhone={...phone,revision:5,untrackedSteps:150,deviceFloor:0};
  const added={...byPhone,revision:6,channel:'quick-log',previous:8150,delta:110,steps:8260,untrackedSteps:260};
  await report([added,byPhone],8000);
  await details.getByText(/Manual entry · \+110 steps/).waitFor();
  assert.match(await details.innerText(), /Earlier · Phone call · \+150 steps/);
  assert.match(await details.innerText(), /Galaxy A55 · 8,000 \+ 260 untracked = 8,260 steps/);
  assert.doesNotMatch(await details.innerText(), /until the device|PRIVATE|synthetic-private-id/);
  // The overall winner is the combined total. Mark the verified device used
  // as its base, even when that device is second in the source array.
  await page.evaluate(()=>{
    window.stepReport.row.winningSource='owner-reported';
    window.stepReport.row.sources.splice(1,0,{source:'ringconn',count:7390});
  });
  await card.getByRole('button',{name:'Refresh steps'}).click();
  await devices.getByText('RingConn · 7,390').waitFor();
  assert.match(await devices.locator('.is-winner').innerText(),/Galaxy A55 · 8,000/);
  assert.equal(await card.locator('.nx-steps-big').innerText(),'8,260');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await report([added,byPhone],9200);
  await details.getByText(/9,200 \+ 260 untracked = 9,460/).waitFor();
  await report([added,byPhone],7900);
  await details.getByText(/7,900 \+ 260 untracked = 8,160/).waitFor();
  await report([added,byPhone],null);
  await details.getByText(/No device reading yet.*260 steps/).waitFor();
  await report([added,byPhone],0);
  await details.getByText(/Galaxy A55 · 0 \+ 260 untracked = 260/).waitFor();
  await report([added,byPhone],0,{untrackedSteps:200});
  await card.getByText(/Couldn’t verify this report/).waitFor();
  const mixed={...added,revision:7,deviceFloor:8000};
  await report([mixed,byPhone],7800);
  await details.getByText(/Using 8,000 until the device catches up/).waitFor();
  await details.getByText(/8,000 \+ 260 untracked = 8,260/).waitFor();
  await report([mixed,byPhone],9000);
  await details.getByText(/9,000 \+ 260 untracked = 9,260/).waitFor();
  assert.doesNotMatch(await details.innerText(), /until the device/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log('Passed: manual additions plus phone receipt, device growth and corrections, no device, zero, stale offsets and mixed floors.');
  await report([{...phone,revision:5}],0,{revision:6});
  await card.getByText(/Couldn’t verify this report/).waitFor();
  assert.equal(await details.count(), 0, 'wrong revision must not supply the previous receipt');
  await report([{...phone,revision:7,steps:9250,previous:9100}],9100,{hold:true});
  await page.waitForFunction(() => !!window.finishReport);
  await card.getByRole('button', { name: /Mon, Mar 16, no reading/ }).click();
  await page.evaluate(()=>window.finishReport());
  await card.getByText('No step reading for Mon, Mar 16.').waitFor();
  assert.equal(await details.count(), 0, 'late reports cannot follow a day change');
  console.log('Passed: authenticated phone and Talk receipts, device catch-up, manual and restored totals, missing device, zero, stale day and revision.');
  // Hold a pre-save read across a quick weigh-in. It cannot replace the
  // confirmed refresh, even if the old response is last to arrive.
  await page.evaluate(async()=>{
    const {notifyDataChanged}=await import('/src/components/cupcake/dataChanges.ts');
    const original=window.fetch;
    const identity={account_id:'acc_synthetic_a',email:'a@example.invalid',name:'Synthetic A'};
    const respond=value=>Response.json({ok:true,identity,...value});
    window.weighWrites=0;
    window.weighReads=0;
    window.fetch=(input,init)=>{
      const body=JSON.parse(typeof init?.body==='string'?init.body:'{}');
      if(body.action==='weight_add'){
        window.weighWrites++;
        window.weighIn=body.value;
        return Promise.resolve(respond({entry:{id:'test-weight'}}));
      }
      if(body.action==='weight_list'){
        window.weighReads++;
        const latest={id:'test-weight',weightLb:window.weighIn??177,measuredAt:'2026-03-18T15:59:00Z',source:'owner-reported-weight',basis:'owner_reported'};
        const reply=respond({measurements:[latest,
          {...latest,id:'discarded',measuredAt:'2026-03-17T15:59:00Z',correction:{operation:'exclude'}},
          {...latest,id:'future',measuredAt:'2026-03-20T15:59:00Z'}],latestMeasurement:latest,total:3,nextCursor:null,coverage:{}});
        if(window.weighReads===1)return new Promise(resolve=>{window.releaseWeigh=()=>resolve(reply);});
        return Promise.resolve(reply);
      }
      return original(input,init);
    };
    notifyDataChanged('weight');
  });
  await page.waitForFunction(()=>!!window.releaseWeigh);
  const weight=page.getByRole('article',{name:'Weight',exact:true});
  await weight.getByRole('button',{name:'Quick weigh-in'}).click();
  await weight.getByRole('spinbutton').fill('173.5');
  await weight.getByRole('button',{name:'Save weigh-in'}).click();
  await weight.locator('.nx-fitness-weight-val').filter({hasText:/173\.5/}).waitFor();
  await page.evaluate(async()=>{
    window.releaseWeigh();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.match(await weight.locator('.nx-fitness-weight-val').innerText(),/173.5/);
  assert.equal(await weight.locator('.nx-fitness-spark').count(),0);
  assert.deepEqual(await page.evaluate(()=>[window.weighWrites,window.weighReads]),[1,2]);
  console.log('Passed: a delayed fitness read cannot overwrite a saved weight or graph excluded or future readings.');
  await page.evaluate(() => window.clearSyntheticStepReadings());
  await card.getByRole('button', { name: 'Refresh steps' }).click();
  await history.getByText('0 of 30 complete phone days · Mon, Feb 16 – Tue, Mar 17').waitFor();
  assert.equal(await history.locator('.nx-step-history-stat strong').innerText(), '—');
  assert.equal(await history.getByRole('listitem').count(), 0);
  await page.goBack();
  await page.waitForFunction(() => document.activeElement?.classList.contains('nx-steps-mini'));
  await page.locator('.nx-steps-mini').getByText('Check account & sync').waitFor();
  await page.locator('.nx-steps-mini').click();
  await card.getByText(/No steps have synced to this account/).waitFor();
  await card.getByText('a@example.invalid', {exact:true}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await card.getByRole('button',{name:'Check account',exact:true}).click();
  const account=page.getByRole('dialog',{name:'Settings'}).getByRole('region',{name:'Your account'});
  await account.getByText('a@example.invalid', {exact:true}).waitFor();
  await account.getByRole('button',{name:'Sign out',exact:true}).waitFor();
  console.log('Passed: every day of the averaged window as a row (missing, other source, partial, zero, today), paging focus, date jump, mobile step goals, dated drill-down, 7/30-day logged averages, sparse/zero/absent data, rolling sources and 30-day boundary.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
