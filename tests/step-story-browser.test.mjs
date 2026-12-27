// Synthetic account only. Run with PLAYWRIGHT_BROWSER=webkit to check WebKit in light mode.
// Set STEPS_SCREENSHOTS to capture the simulated screens.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER || 'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-step-story-'));
const server = await createServer({
  cacheDir, envDir:false, define:{ 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"' },
  server:{ host:'127.0.0.1',port:0,hmr:false },
  plugins:[{ name:'synthetic-step-story', configureServer(s) {
    s.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
});

const day = '2026-03-18';
const fmt = n => n.toLocaleString('en-US');
function pair(galaxy, ring, extra = 0) {
  const source = extra ? 'owner-reported' : galaxy >= ring ? 'galaxy_a55' : 'ringconn';
  const deviceSteps = Math.max(galaxy, ring);
  const count = deviceSteps + extra;
  const sources = [{source:'ringconn', count:ring}, {source:'galaxy_a55', count:galaxy}];
  if (extra) sources.unshift({source,count});
  return {
    date:day, count, source, winningSource:source, sources, sourcesCount:sources.length,
    windowBasis:extra ? 'reported_day' : 'calendar_day', windowEnd:day+'T15:36:00Z', updatedAt:day+'T15:59:00Z',
    ...(extra && { untrackedSteps:extra, stepRevision:1, deviceSteps }),
  };
}

function manualTotal(galaxy, ring, count) {
  const row = pair(galaxy,ring);
  return {
    ...row, count, source:'owner-reported', winningSource:'owner-reported', windowBasis:'reported_day',
    deviceSteps:row.count, stepRevision:2, sourcesCount:3, sources:[{source:'owner-reported', count},...row.sources],
  };
}

function fixture(row) {
  const fallback = window.fetch;
  const identity = { account_id:'acc_synthetic_a', email:'a@example.invalid', name:'Synthetic A' };
  window.storyDay = row;
  window.stepRequests = [];
  window.replayRequests = [];
  window.fetch = (input, init) => {
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
    if (!/step|quick_log/.test(body.action ?? '')) return fallback(input, init);
    window.stepRequests.push([body.action, new Headers(init.headers).get('x-cupcake-account-context')]);
    const data = window.storyDay;
    const respond = fields => Promise.resolve(Response.json({ok:true, identity, ...fields}));
    if (body.action === 'steps_list') {
      const yesterday = {date:'2026-03-17', count:7410, source:'galaxy_a55', windowBasis:'calendar_day'};
      const entries = [data, yesterday].filter(row => row.date >= body.start && row.date <= body.end);
      const response = { entries, averageSource:'galaxy_a55' };
      if (body.includeA55Intervals && body.start === body.end) {
        window.replayRequests.push(body.start);
        // From Chicago midnight, a continuous day or a partial series after a source change.
        const midnight = Date.parse(body.start+'T05:00:00Z');
        const iso = n => new Date(midnight + Math.min(n*30,636)*60000).toISOString();
        const activity = [...Array(12).fill(0), 16,48,378,764,1570,1826,1035,380,221,102];
        const intervals = activity.map((steps,i) => ({ steps, start:iso(i), end:iso(i+1) }));
        const partial = data.source === 'galaxy_a55' || body.start === yesterday.date;
        response.a55Intervals = partial ? [] : intervals;
        if (partial) response.a55Replay = intervals.slice(15);
      }
      return respond(response);
    }
    if (body.action === 'clock_steps_get') {
      const { date:day, count:steps, untrackedSteps, deviceSteps, stepRevision:revision } = data;
      const at = day+'T15:59:00Z';
      const report = { day, at, steps, revision, source:'quick-log', reason:'hidden-reason' };
      if (untrackedSteps) Object.assign(report, { deviceFloor:0, previous:deviceSteps, delta:untrackedSteps,
        untrackedSteps, trackDevice:true, channel:'quick-log' });
      return respond({ day, steps, deviceSteps, source:'owner-reported', revision,
        requestId:'hidden-request', history:[report] });
    }
    throw Error('Unexpected step action');
  };
}

async function run(browser, base) {
  const page = await browser.newPage({ viewport:{width:384,height:752}, colorScheme:engine === 'webkit' ? 'light' : 'dark',
    serviceWorkers:'block', reducedMotion:'reduce', timezoneId:'America/Chicago' });
  page.setDefaultTimeout(12000);
  await page.addInitScript(scheme => {
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    localStorage.setItem('cupcake-account-scheme-v1', scheme);
  },engine === 'webkit' ? 'light' : 'dark');
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date(day+'T16:00:00Z'));
  await page.goto(base+'/cupcake/account?tab=feed', { timeout:60000 });
  await page.getByLabel('Email', {exact:true}).fill('a@example.invalid');
  await page.getByLabel('Password', {exact:true}).fill('Synthetic password 123!');
  const first = pair(6340, 8218);
  await page.evaluate(fixture, first);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  const tile = page.getByRole('button',{name:/Steps today 8,218/});
  if (engine === 'webkit') await tile.click();
  else await tile.press('Enter');
  const card = page.getByRole('article',{name:'Steps',exact:true});
  const total = card.locator('.nx-steps-big');
  const story = card.locator('.nx-step-story');
  const summary = story.locator('summary').filter({hasText:/How it counted/i});
  const proof = story.locator('.nx-step-proof');
  const folder = process.env.STEPS_SCREENSHOTS;
  if (folder) mkdirSync(folder,{recursive:true});
  const heading = card.locator('.cc-card-title:focus');
  await heading.waitFor();
  assert.ok(await heading.evaluate(el => {
    const {left,top,width,height} = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(left+width/2,top+height/2)) && top < innerHeight / 2;
  }),'Today should focus the Steps heading below the sticky header');
  if (folder) await page.screenshot({path:join(folder,engine+'-384-arrival.png'),animations:'disabled'});

  async function load(row) {
    await page.evaluate(value => { window.storyDay = value; },row);
    await card.getByRole('button',{name:'Refresh steps'}).click();
    await total.getByText(fmt(row.count),{exact:true}).waitFor();
  }
  async function inspect(row, result) {
    await card.locator('.nx-step-story[data-result="'+result+'"]').waitFor();
    assert.equal(await total.innerText(),fmt(row.count));
    assert.equal(await story.getAttribute('data-total'),String(row.count));
    assert.equal(await story.getAttribute('data-extra'),String(row.untrackedSteps || 0));
    const sensors = row.sources.filter(d => d.source !== 'owner-reported');
    const maximum = Math.max(...sensors.map(d => d.count));
    assert.equal(await story.locator('.nx-step-lane').count(),2);
    for (const {source,count} of sensors) {
      const lane = story.locator('.nx-step-lane[data-source="'+source+'"]');
      const label = source === 'ringconn' ? 'RingConn' : 'Galaxy A55';
      assert.ok((await lane.innerText()).includes(label+' · '+fmt(count)));
      const fraction = await lane.locator('.nx-step-fill').evaluate(el => parseFloat(el.style.width));
      assert.ok(Math.abs(fraction - (maximum ? 100*count/maximum : 0)) <= .51, 'Same scale for both devices');
      if (count === maximum && (result === 'winner' || result === 'addition')) assert.ok((await story.locator('.is-winner').innerText()).includes(label));
    }
    if (['comparison','tie'].includes(result)) assert.equal(await story.locator('.is-winner').count(),0);
    if (!await proof.isVisible()) await summary.press('Enter');
    await proof.waitFor();
    const math = await proof.innerText();
    if (result === 'tie') {
      assert.match(math,/agree/i);
      assert.match(await card.locator('.nx-steps-source').innerText(),/both devices agree/i);
    }
    if (result === 'comparison') assert.match(math,/comparison/i);
    if (result === 'winner') assert.ok(math.includes(fmt(Math.abs(sensors[0].count - sensors[1].count))));
    if (row.untrackedSteps) assert.match(math, /8,140.*260.*8,400/);
    assert.doesNotMatch(await card.innerHTML(), /hidden-request|hidden-reason/);
    assert.equal(await story.evaluate(el => el.getAnimations({subtree:true}).some(a => a.playState === 'running' &&
      Number(a.effect?.getComputedTiming().duration) > 1)),false,'Reduced motion');
  }

  async function layout(width,height,label) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await card.evaluate(el => {
      const panel = el.querySelector('.nx-replay');
      if (panel) return panel.scrollIntoView({block:'center',behavior:'instant'});
      const story = el.querySelector('.nx-step-story');
      const offset = story.getBoundingClientRect().bottom - el.getBoundingClientRect().top;
      const target = offset < innerHeight - 222 ? el : story;
      target.scrollIntoView({block:'start',behavior:'instant'});
      window.scrollBy({top:target.getBoundingClientRect().top - 86, behavior:'instant'});
    });
    const fits = await story.evaluate(root => {
      const box = root.getBoundingClientRect();
      return document.documentElement.scrollWidth <= innerWidth + 1 && box.left >= -1 && box.right <= innerWidth + 1 &&
        root.querySelector('.nx-step-proof').clientWidth >= root.clientWidth - 2 &&
        [...root.querySelectorAll('summary,button,input')].every(el => el.clientHeight >= 44 && el.clientWidth >= 44) &&
        [root,...root.querySelectorAll('.nx-step-lane,summary,.nx-step-proof,.nx-replay,.nx-replay-reading,.nx-replay-controls,button')]
          .every(el => el.scrollWidth <= el.clientWidth + 1 &&
            (getComputedStyle(el).overflowY === 'visible' || el.scrollHeight <= el.clientHeight + 1));
    });
    assert.ok(fits, label+' must fit at '+width+' px');
    if (folder) await page.screenshot({path:join(folder, [engine,width,label].join('-')+'.png'), animations:'disabled'});
  }

  async function replay(partial) {
    const ui = card.locator('.nx-replay');
    const button = name => card.getByRole('button',{name,exact:true});
    await button('Replay steps').click();
    const slider = ui.locator('input[type=range]');
    await slider.waitFor();
    assert.equal(await slider.getAttribute('min'),'0');
    assert.equal(await slider.getAttribute('max'),partial ? '6' : '21');
    assert.equal(await slider.inputValue(),partial ? '2' : '17','Starts at the largest measured change');
    assert.equal(await button('Play').isVisible(),true,'No autoplay');
    const contrast = await button('Play').evaluate(el => {
      const luminance = rgb => {
        const [r,g,b] = rgb.match(/[\d.]+/g).map(value => {
          const v = Number(value)/255;
          return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
        });
        return .2126*r + .7152*g + .0722*b;
      };
      const css = getComputedStyle(el);
      const ink = luminance(css.color);
      const bg = luminance(css.backgroundColor);
      return (Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05);
    });
    assert.ok(contrast >= 4.5,'Play button contrast '+contrast.toFixed(2)+':1');
    const selected = ui.locator('.nx-replay-reading');
    assert.match(await selected.innerText(),/1,826[\s\S]*8:30\sAM.*9:00\sAM CT/);
    assert.equal(/partial/i.test(await ui.innerText()),partial);
    await layout(partial ? 320 : 384,752,partial ? 'partial' : 'continuous');
    await slider.press('ArrowRight');
    assert.match(await selected.innerText(),/1,035/);
    await slider.press('Home');
    await button('Play').click();
    await page.waitForFunction(() => Number(document.querySelector('.nx-replay input[type=range]')?.value) > 0);
    await button('Pause').click();
    await button('Play').waitFor();
    await button('Jump to peak').click();
    assert.match(await slider.getAttribute('aria-valuetext'),/1,826 steps/);
    if (partial) await slider.press('Escape');
    else await button('Close replay').click();
    await ui.waitFor({state:'hidden'});
    assert.equal(await button('Replay steps').evaluate(el => document.activeElement === el),true,'Close returns focus');
    assert.equal(await total.innerText(),partial ? '9,741' : '8,218','Replay never changes the selected daily total');
  }

  await inspect(first,'winner');
  await layout(384,752,'ring');
  assert.deepEqual(await page.evaluate(() => window.replayRequests),[],'Details load only by request');
  await replay(false);
  await summary.press('Space');
  await proof.waitFor({state:'hidden'});
  await card.getByRole('button',{name:/Tue, Mar 17, 7,410 steps/}).press('Enter');
  await total.getByText('7,410',{exact:true}).waitFor();
  assert.equal(await story.count(),0,'Yesterday has only one source');
  await card.locator('.nx-step-solo').getByRole('button',{name:'Replay steps'}).click();
  await card.locator('.nx-replay-reading').waitFor();
  assert.equal(await total.innerText(),'7,410');
  await card.getByRole('button',{name:/Today, 8,218 steps/}).press('Enter');
  await inspect(first,'winner');
  assert.equal(await card.locator('.nx-replay').count(),0,'No replay across day changes');
  // A correction to the lower device may not alter the total or the window end.
  await card.getByRole('button',{name:'Replay steps'}).click();
  await card.locator('.nx-replay-reading').waitFor();
  await load(pair(7122,8218));
  await story.getByText('7,122',{exact:true}).waitFor();
  assert.equal(await card.locator('.nx-replay').count(),0,'No stale replay after a non-winning count changes');
  assert.equal(await total.innerText(),'8,218');
  // Keep the story in sync when the higher device changes in the background.
  const phone = pair(9741,6421);
  await page.clock.setFixedTime(new Date(day+'T16:01:02Z'));
  await page.evaluate(value => {
    window.storyDay = value;
    window.dispatchEvent(new Event('focus'));
  },phone);
  await total.getByText(fmt(phone.count),{exact:true}).waitFor();
  await inspect(phone,'winner');
  await layout(384,752,'phone');
  await replay(true);
  // A newer device reading appeared between viewing the card and opening replay.
  await page.evaluate(row => { window.storyDay = row; },pair(9752,6421));
  await card.getByRole('button',{name:'Replay steps'}).click();
  await story.locator('.nx-replay [role=status]').filter({hasText:/reading changed/i}).waitFor();
  assert.equal(await story.locator('input[type=range]').count(),0,'Do not mix different daily snapshots');
  assert.equal(await total.innerText(),'9,741');
  await card.getByRole('button',{name:'Close replay'}).click();
  for (const [row,result,label] of [
    [pair(7777,7777),'tie','tie'],
    [pair(0,0),'tie','zero'], [pair(8140,7710,260),'addition','extra'],
    [manualTotal(8140,7710,5600),'comparison','manual'],
  ]) {
    await load(row);
    await inspect(row,result);
    if (label === 'extra') await card.getByText(/Manual entry · \+260 steps/).waitFor();
    if (label === 'manual') await card.getByText(/Manual total ·/).waitFor();
    await layout(320,660,label);
    await layout(390,844,label);
  }
  await load({...pair(6950,8240), count:8600});
  assert.equal(await story.count(),0,'Inconsistent totals cannot produce a verified comparison');
  assert.equal(await card.locator('.nx-replay-launch').count(),0,'No replay of contradictory data');
  assert.deepEqual(await page.evaluate(() => window.replayRequests),[day,'2026-03-17',day,day,day]);
  const actions = await page.evaluate(() => window.stepRequests);
  assert.equal(actions.filter(([a]) => a === 'clock_steps_get').length,2,'Only read a receipt when a new revision exists');
  assert.ok(actions.length > 0 && actions.every(([action,owner]) =>
    ['steps_list','clock_steps_get'].includes(action) && owner === 'acc_synthetic_a'));
  console.log('PASS',engine,'Today → Fitness, winners, tie, zero, extra, manual, inconsistent, full/partial/stale replay, read-only, keyboard and narrow screens');
}
let browser;
try {
  await server.listen();
  browser = await (engine === 'webkit' ? webkit : chromium).launch();
  await run(browser, 'http://127.0.0.1:'+server.httpServer.address().port);
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
