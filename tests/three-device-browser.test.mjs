// Local synthetic account only. PLAYWRIGHT_BROWSER=webkit selects WebKit.
// Set STEPS_SCREENSHOTS to save simulated mobile views in both color schemes.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER || 'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const folder = process.env.STEPS_SCREENSHOTS;
if (folder) mkdirSync(folder,{recursive:true});
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-three-devices-'));
const server = await createServer({
  cacheDir, envDir:false, define:{ 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"' },
  server:{ host:'127.0.0.1',port:0,hmr:false }, optimizeDeps:{entries:['tests/account-browser-preview.tsx']},
  plugins:[{ name:'synthetic-three-device', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
});

const today = '2026-03-18';
const fmt = n => n.toLocaleString('en-US');
const labels = { galaxy_a55:'Galaxy A55', ringconn:'RingConn', iphone:'iPhone' };
function reading(galaxy, ring, iphone, {status = iphone === null ? 'missing' : 'verified', extra = 0, date = today} = {}) {
  const deviceReadings = Object.keys(labels).map((source, i) => {
    const count = [galaxy,ring,iphone][i];
    return {source, count, status:i === 2 ? status : count === null ? 'missing' : 'verified',
      observedAt:count === null ? null : date+(i === 2 ? 'T15:20:00Z' : 'T15:36:00Z')};
  });
  const verified = deviceReadings.filter(d => d.status === 'verified');
  const winner = verified.reduce((a,b) => b.count > a.count ? b : a);
  const sources = verified.map(({source,count}) => ({source,count})).reverse();
  const count = winner.count + extra;
  const source = extra ? 'owner-reported' : winner.source;
  if (extra) sources.unshift({source,count});
  return {
    date, count, source, winningSource:source, sources, sourcesCount:sources.length, deviceReadings,
    windowBasis:extra ? 'reported_day' : 'calendar_day', windowStart:date+'T05:00:00Z',
    windowEnd:winner.observedAt, updatedAt:date+'T15:59:00Z',
    ...(extra && { untrackedSteps:extra, stepRevision:1, deviceSteps:winner.count }),
  };
}

// Use the account preview's request handler so account context and every action are recorded.
function fixture({scheme, initial}) {
  sessionStorage.setItem('synthetic-legacy-seeded','1');
  localStorage.setItem('synthetic-account-server','acc_synthetic_a');
  localStorage.setItem('cupcake-account-scheme-v1',scheme);
  window.deviceDay = initial;
  window.syntheticReceiptNavigation = (_owner, body) => {
    const row = window.deviceDay;
    if (body.action === 'steps_list') {
      const entries = row.date >= body.start && row.date <= body.end ? [row] : [];
      for (const item of window.deviceWeek ?? []) if (item.date >= body.start && item.date <= body.end) entries.push(item);
      const result = {entries, averageSource:'galaxy_a55'};
      if (body.includeA55Intervals) {
        // Timed changes belong only to Galaxy, even on days when iPhone wins.
        result.a55Replay = [
          {steps:184, start:row.date+'T14:30:00Z',end:row.date+'T15:00:00Z'},
          {steps:753, start:row.date+'T15:00:00Z',end:row.date+'T15:30:00Z'},
        ];
      }
      return result;
    }
    if (body.action === 'clock_steps_get') {
      const {date:day, count:steps, untrackedSteps:delta, deviceSteps, stepRevision:revision} = row;
      return {day, steps, deviceSteps, source:'owner-reported', revision, requestId:'hidden-request',
        history:[{day, at:row.updatedAt, steps, revision, source:'quick-log', reason:'hidden-reason',
          deviceFloor:0, previous:deviceSteps, delta, untrackedSteps:delta, trackDevice:true, channel:'quick-log'}]};
    }
  };
}

async function run(browser, base, scheme) {
  // Simulate the native display hint in WebKit. The signed app owns navigation and consent.
  const native = engine === 'webkit';
  const userAgent = native ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CupcakeNative/0.6.0' : undefined;
  const page = await browser.newPage({userAgent,viewport:{width:384,height:752}, colorScheme:scheme,
    reducedMotion:'reduce', serviceWorkers:'block', timezoneId:'America/Chicago'});
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  let now = Date.parse(today+'T16:00:00Z');
  await page.clock.setFixedTime(new Date(now));
  const stale = reading(6120,7471,9075,{date:'2026-03-15'});
  await page.addInitScript(fixture, {scheme, initial:stale});
  await page.goto(base+'/cupcake/account?tab=feed&rich=1', {timeout:60000});
  const signals = page.getByRole('group',{name:'Daily signals'});
  const tile = signals.locator('button.nx-steps-mini');
  const card = page.getByRole('article',{name:'Steps',exact:true});
  const total = card.locator('.nx-steps-big');
  const story = card.locator('.nx-step-story');
  const proof = story.locator('.nx-step-proof');
  const replay = card.locator('.nx-replay');
  const button = name => card.getByRole('button',{name,exact:true});

  async function layout(root, width, label) {
    await page.setViewportSize({width, height:width === 320 ? 680 : width === 384 ? 752 : 844});
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const dismiss = page.getByRole('button',{name:'Dismiss message'});
    if (await dismiss.isVisible()) await dismiss.click();
    const errors = await root.evaluate(el => {
      if (el.matches('.nx-step-story')) {
        const top = el.closest('.nx-steps-card').getBoundingClientRect().top;
        const bottom = el.getBoundingClientRect().bottom;
        window.scrollBy({top:Math.max(top-82,bottom-innerHeight+125),behavior:'instant'});
      } else el.scrollIntoView({block:'center',behavior:'instant'});
      const problems = [];
      if (document.documentElement.scrollWidth > innerWidth + 1) problems.push('page scrolls horizontally');
      for (const item of [el,...el.querySelectorAll('[data-source],.nx-steps-mini-copy,.nx-today-devices,.nx-step-proof,button,summary')]) {
        const box = item.getBoundingClientRect();
        if (box.left < -1 || box.right > innerWidth + 1 || item.scrollWidth > item.clientWidth + 1)
          problems.push(item.className + ' clipped');
        if (item.matches('button, summary')) {
          const spend = item.matches('.nx-spend-main,.nx-spend-refresh');
          if (box.height < (spend ? 40 : 44) || box.width < (spend ? 36 : 44))
            problems.push(item.className + ' small tap target');
          if (el.matches('.nx-day-signals') &&
              !item.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)))
            problems.push(item.className + ' obscured');
        }
      }
      return problems;
    });
    assert.deepEqual(errors,[],label+' at '+width);
    if (folder) await page.screenshot({path:join(folder,[engine,scheme,width,label].join('-')+'.png'),animations:'disabled'});
  }

  await tile.filter({hasText:fmt(stale.count)}).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-cc-scheme'),scheme);
  assert.match(await tile.innerText(),/Last synced Mar 15/);
  assert.doesNotMatch(await tile.innerText(),/Steps today|Goal reached/i);
  await signals.getByRole('button',{name:/^Weight .*pounds/}).waitFor();
  await signals.getByRole('button',{name:/^Spent today .*Open bank purchases/}).waitFor();
  await layout(signals,384,'stale');

  const cases = [
    ['pending',reading(6812,7422,null),320],
    ['partial',reading(7132,7207,35355,{status:'partial'}),384],
    ['review',reading(7153,6924,23614,{status:'review'}),320],
    ['galaxy',reading(12217,8126,11788),390],
    ['ring',reading(6811,9280,7821),384],
    ['zero',reading(0,0,0),320],
    ['tie',reading(7190,7956,7956),384],
    ['all-tied',reading(7876,7876,7876),320],
    ['extra',reading(6917,7710,8140,{extra:260}),320],
    ['only-iphone',reading(null,null,7814),390],
    ['iphone',reading(6781,7420,8679),384],
  ];
  const update = row => page.evaluate(value => {window.deviceDay = value;}, row);
  const todayTotal = tile.locator('.nx-steps-mini-copy > b');
  const devices = tile.locator('.nx-today-devices');
  for (const [name,row,width] of cases) {
    // Simulate returning from a short absence with a different latest reading.
    await update(row);
    now += 2000;
    await page.clock.setFixedTime(new Date(now));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await todayTotal.filter({hasText:new RegExp('^'+fmt(row.count)+'$')}).waitFor();
    assert.equal(await todayTotal.innerText(),fmt(row.count));
    assert.equal(await tile.getAttribute('data-goal-met'),String(row.count >= 8000));
    const accessible = await tile.getAttribute('aria-label');
    assert.ok(accessible.includes('Steps today '+fmt(row.count)) && accessible.includes('Open Fitness'),accessible);
    await devices.waitFor();
    assert.equal(await devices.locator('[data-source]').count(),3);
    for (const {source,count,status} of row.deviceReadings) {
      const item = devices.locator('[data-source="'+source+'"]');
      assert.ok(await item.isVisible());
      const text = await item.innerText();
      assert.ok(text.includes(labels[source]),text);
      const expected = status === 'verified' ? fmt(count) : {missing:'No data',partial:'Partial',review:'Check'}[status];
      assert.ok(accessible.includes(labels[source]+' '+expected),accessible);
      assert.ok(text.includes(expected),text);
      const max = row.deviceSteps ?? row.count;
      const best = status === 'verified' && count === max;
      assert.equal(await item.getAttribute('data-best') === 'true',best);
      const pct = await item.locator('i > span').evaluate(el => parseFloat(el.style.width));
      const expectedWidth = status === 'verified' && max ? 100*count/max : 0;
      assert.ok(Math.abs(pct-expectedWidth) <= .51,'Today compares verified device counts on one scale');
      if (status === 'verified') assert.match(text,source === 'iphone' ? /10:20\sAM CT/ : /10:36\sAM CT/);
      else assert.equal(await item.locator('b').count(),0);
      if (status === 'missing') assert.match(text,/Awaiting sync/i);
      if (status === 'partial') assert.match(text,/Incomplete/i);
      if (status === 'review') assert.match(text,/Excluded/i);
    }
    if (name === 'iphone' || name === 'extra') assert.match(await tile.innerText(),/40m\s+ago/);
    await layout(signals,width,'today-'+name);
  }
  if (engine === 'webkit') await tile.click();
  else await tile.press('Enter');
  await card.locator('.cc-card-title:focus').waitFor();

  async function inspect(name,row,width) {
    const verified = row.deviceReadings.filter(d => d.status === 'verified');
    const max = Math.max(...verified.map(d => d.count));
    const top = verified.filter(d => d.count === max);
    const tie = top.length > 1;
    const result = row.untrackedSteps ? 'addition' : tie ? 'tie' : 'winner';
    await card.locator('.nx-step-story[data-result="'+result+'"][data-total="'+row.count+'"]').waitFor();
    assert.equal(await total.innerText(),fmt(row.count));
    assert.equal(await story.getAttribute('data-extra'),String(row.untrackedSteps || 0));
    const progress = card.getByRole('progressbar',{name:'Daily step progress'});
    assert.ok((await progress.getAttribute('aria-valuetext')).startsWith(fmt(row.count)+' of '));
    assert.equal(await story.locator('.nx-step-lane').count(),3);
    const sourceCaption = await card.locator('.nx-steps-source').innerText();
    if (tie) assert.match(sourceCaption,/tied|agree/i);
    else assert.ok(sourceCaption.includes(labels[top[0].source]),sourceCaption);
    for (const {source,count,status,observedAt} of row.deviceReadings) {
      const lane = story.locator('.nx-step-lane[data-source="'+source+'"]');
      const text = await lane.innerText();
      assert.equal(await lane.getAttribute('data-status'),status);
      assert.ok(text.includes(labels[source]),text);
      if (count !== null) assert.ok(text.includes(fmt(count)),text);
      const highest = status === 'verified' && count === max;
      assert.equal(await lane.evaluate(el => el.classList.contains('is-winner')),highest && !tie);
      assert.equal(await lane.getAttribute('data-tied') === 'true',highest && tie);
      if (status !== 'missing') assert.equal(await lane.locator('time').getAttribute('datetime'),observedAt);
      if (status === 'missing') assert.match(text,/No reading/i);
      else if (status !== 'verified') assert.match(text,/excluded/i);
      else {
        const pct = await lane.locator('.nx-step-fill').evaluate(el => parseFloat(el.style.width));
        assert.ok(Math.abs(pct-(max ? 100*count/max : 0)) <= .51,'Only verified readings set the scale');
      }
    }
    if (!await proof.isVisible()) await story.locator('summary').filter({hasText:/How it counted/i}).press('Enter');
    await proof.waitFor();
    const explanation = await proof.innerText();
    const needsUpload = row.deviceReadings.some(r => r.source === 'iphone' && r.status === 'missing');
    const link = story.getByRole('link', {name:'Open Health in Cupcake'});
    assert.equal(await link.count(),native && needsUpload ? 1 : 0);
    assert.equal(explanation.includes('Upload this preview'),needsUpload);
    if (native && needsUpload) {
      assert.equal(await link.getAttribute('href'),'ai.hales.cupcake.health.preview.ios:/connect');
      assert.equal(await link.getAttribute('referrerpolicy'),'no-referrer');
      assert.ok((await link.boundingBox()).height >= 44);
    }
    if (verified.length > 1) assert.match(explanation,/once/i);
    if (name === 'iphone') assert.match(explanation,/1,259/,'Lead over next highest device');
    if (name === 'extra') {
      assert.match(explanation,/8,140.*260.*8,400/);
      await card.getByText(/Manual entry · \+260 steps/).waitFor();
      assert.doesNotMatch(await card.innerHTML(),/hidden-request|hidden-reason/);
    }
    assert.equal(await button('Replay steps').count(),name === 'only-iphone' ? 0 : 1);
    await layout(story,width,'fitness-'+name);
  }

  await inspect(...cases.at(-1));
  const replayReads = () => page.evaluate(() => window.accountFixture.requests
    .filter(r => r.body.includeA55Intervals).map(r => [r.body.start,r.body.end]));
  assert.deepEqual(await replayReads(),[],'Replay reads only on request');
  await button('Replay steps').click();
  const slider = replay.getByRole('slider',{name:'Galaxy step interval'});
  await slider.waitFor();
  assert.match(await replay.innerText(),/Galaxy A55/);
  assert.match(await slider.getAttribute('aria-valuetext'),/753 steps/);
  await slider.press('Home');
  assert.match(await slider.getAttribute('aria-valuetext'),/184 steps/);
  assert.equal(await total.innerText(),'8,679','Galaxy intervals never change the winning iPhone count');
  await layout(replay,390,'galaxy-replay');

  // A nonwinning iPhone correction changes the comparison while the total and winning window stay put.
  const refresh = async row => {
    await update(row);
    await button('Refresh steps').click();
  };
  for (const [key,row,w] of cases.slice(0,-1)) {
    await refresh(row);
    await inspect(key,row,w);
    if (key !== 'ring') continue;
    assert.equal(await replay.count(),0);
    const correction = reading(6811,9280,7874);
    await update(correction);
    await button('Replay steps').click();
    await replay.getByRole('status').filter({hasText:/reading changed/i}).waitFor();
    assert.equal(await slider.count(),0,'No mixed snapshots');
    await button('Close replay').click();
    await refresh(correction);
    await story.locator('[data-source="iphone"]').filter({hasText:'7,874'}).waitFor();
    assert.equal(await total.innerText(),'9,280');
  }
  assert.deepEqual(await replayReads(),[[today,today],[today,today]]);
  await page.evaluate(value => {window.deviceWeek=value;}, [
    reading(4000,null,4500,{date:'2026-03-17'}),
    reading(5567,8270,9000,{date:'2026-03-16',status:'partial'}),
    reading(9123,9123,8908,{date:'2026-03-15'}),
    reading(0,null,null,{date:'2026-03-14'}),
    reading(10100,10200,10090,{date:'2026-03-13',extra:250}),
  ]);
  await refresh(reading(7800,7900,8001));
  await total.filter({hasText:'8,001'}).waitFor();
  const history=card.locator('.nx-step-history');
  await history.locator('summary').click();
  await history.getByRole('button',{name:'Devices',exact:true}).click();
  const week=history.locator('.nx-device-week');
  const dayRow=d => week.locator('button[data-date="2026-03-'+d+'"]');
  await week.waitFor();
  assert.equal(await week.locator('li').count(),7);
  assert.equal(await dayRow(17).locator('[data-best]').getAttribute('data-device'),'iphone');
  assert.equal(await dayRow(17).locator('[data-device=ringconn]').innerText(),'—');
  assert.equal(await dayRow(16).locator('[data-best]').getAttribute('data-device'),'ringconn');
  assert.equal(await dayRow(16).locator('[data-device=iphone]').innerText(),'Partial');
  assert.equal(await dayRow(15).locator('[data-best]').count(),2);
  assert.equal(await dayRow(14).locator('[data-best]').innerText(),'0');
  assert.match(await dayRow(13).locator('small').innerText(),/10,450 total.*250 extra/);
  assert.equal(await week.locator('li').last().locator('button').count(),0);
  await layout(week,320,'week');
  await dayRow(17).click();
  await total.filter({hasText:'4,500'}).waitFor();
  const audit = await page.evaluate(() => {
    const {requests,blocked,legacyReads} = window.accountFixture;
    const steps = requests.filter(r => /steps?|quick_log/.test(r.body.action));
    return {
      actions:[...new Set(requests.map(r => r.route === 'data' ? r.body.action : r.route))],
      wrongAccount:steps.some(r => r.headers['x-cupcake-account-context'] !== 'acc_synthetic_a'),
      syncPayload:requests.some(r => ['health/sync','session/refresh'].includes(r.route) && Object.keys(r.body).length > 0),
      blocked,legacyReads,
    };
  });
  const reads = new Set(['session','session/refresh','voice/config','intake_get','daily_commitment_get','steps_list','weight_list',
    'body_headline_get','glucose_manual_list','persona_get','ringconn_night_list','daily_recap','feed_get',
    'health/sync','health/cgm/latest','body_assessment_get','food_history','food_settings_get','exercise_list',
    'clock_period','food_photo_thumbnail','notifications_summary','list','clock_steps_get','coach_plan_get','talk_meal_list']);
  assert.deepEqual(audit.actions.filter(a => !reads.has(a)),[],'Unexpected request outside the read-only account fixture');
  assert.ok(audit.actions.includes('clock_steps_get') && !audit.wrongAccount && !audit.syncPayload);
  assert.equal(audit.legacyReads,0);
  assert.deepEqual(audit.blocked,[]);
  await page.close();
  console.log('PASS',engine,scheme,'Today → Fitness, three sources, ties, zero, missing, partial, review, extra, stale, updates and Galaxy replay at 320/384/390px');
}
let browser;
try {
  await server.listen();
  browser = await playwright[engine].launch();
  for (const scheme of ['dark','light']) await run(browser,'http://127.0.0.1:'+server.httpServer.address().port,scheme);
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
