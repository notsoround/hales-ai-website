// Real account transport, shared snapshot and React hook. All requests use synthetic data.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const engine = process.env.CUPCAKE_TEST_BROWSER || 'chromium';
assert.ok(['chromium', 'webkit'].includes(engine));
const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'nutrition-foreground-'));
const probe = `
  import { createElement } from 'react';
  import { createRoot } from 'react-dom/client';
  import { restoreSession, invalidateSession, invalidateNutritionReads } from '/src/components/cupcake/accountSession.ts';
  import { notifyAllDataChanged, notifyDataChanged } from '/src/components/cupcake/dataChanges.ts';
  import { useNutritionData } from '/src/components/cupcake/nutritionApi.ts';
  const root = createRoot(document.getElementById('root'));
  function Probe() {
    window.nutrition = useNutritionData();
    return null;
  }
  window.reloadAll = notifyAllDataChanged;
  window.edit = () => notifyDataChanged('food');
  window.revise = invalidateNutritionReads;
  window.enter = async (owner) => {
    invalidateSession('', false);
    window.owner = owner;
    await restoreSession();
    root.render(createElement(Probe, {key: owner}));
  };
  window.enter('a');
`;
const server = await createServer({
  configFile:false, cacheDir, envDir:false, define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  server:{ host:'127.0.0.1',port:0,hmr:false }, optimizeDeps:{ entries:[],include:['react','react-dom/client'] },
  plugins:[{ name:'nutrition-probe',
    configureServer(vite) {
      vite.middlewares.use('/cupcake/account', (_req,res) => {
        res.setHeader('Content-Type','text/html');
        res.end('<div id="root"></div><script type="module" src="/probe.js"></script>');
      });
    },
    resolveId(id) { if (id === '/probe.js') return id; },
    load(id) { if (id === '/probe.js') return probe; },
  }],
});
function fixture() {
  const nativeFetch = window.fetch.bind(window);
  window.calls = [];
  window.held = [];
  window.block = new Set();
  window.kcal = 100;
  window.target = 2100;
  window.fetch = async (url, init) => {
    if (new URL(url,location.href).origin === location.origin) return nativeFetch(url,init);
    if (!String(url).startsWith('https://automate.hales.ai/api/account/')) throw Error('Blocked');
    const identity = { account_id:'acc_synthetic_'+window.owner, email:window.owner+'@example.invalid', name:'Synthetic' };
    const data = JSON.parse(init?.body || '{}');
    const action = data.action || 'session';
    window.calls.push(action);
    const ok = result => Response.json({ ok:true, identity,...result });
    if (action === 'session') return ok({});
    if (action === 'food_settings_save') window.target = data.calorieTarget;
    const settings = { calorieTarget:window.target, expenditureEstimate:2600, effectiveFrom:'2026-12-01' };
    const meal = { id:'meal_'+window.owner.repeat(32), description:'Test', consumedAt:'2026-12-09T10:00:00-06:00', total:{ calories:window.kcal } };
    if (window.block.delete(action)) await new Promise(resolve => window.held.push(resolve));
    if (action === 'food_settings_save' || action === 'food_settings_get') return ok({ settings });
    if (action === 'food_history') return window.fail
      ? Response.json({}, { status:503 })
      : ok({ meals:[meal], total:1, pendingCount:0, undatedLoggedCount:0 });
    throw Error('Unexpected request');
  };
  window.visible = visible => {
    Object.defineProperty(document,'visibilityState',{ configurable:true,value:visible ? 'visible' : 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  window.reads = () => window.calls.filter(action => action === 'food_history').length;
  window.current = () => window.nutrition?.history?.meals[0]?.total.calories;
}
let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:'+server.httpServer.address().port;
  browser = await playwright[engine].launch();
  const page = await browser.newPage({ timezoneId:'America/Chicago',serviceWorkers:'block' });
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => console.error(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.addInitScript(fixture);
  await page.clock.install({ time:new Date('2026-12-09T23:59:36-06:00') });
  await page.goto(base+'/cupcake/account');
  try {
    await page.waitForFunction(() => window.current() === 100);
    assert.equal(await page.evaluate(() => window.reads()), 1);
    await page.evaluate(() => {
      window.firstRefresh = window.nutrition.refreshSince;
      window.kcal = 200;
      window.block.add('food_history');
      void window.nutrition.reload();
    });
    await page.waitForFunction(() => window.held.length === 1);
    await page.evaluate(() => {
      window.visible(false);
      window.kcal = 300;
      window.goal = Date.now();
      window.firstRefresh(window.goal);
      if (window.reads() !== 2) throw Error('Read while hidden');
      window.visible(true);
      window.reloadAll();
      window.dispatchEvent(new Event('pageshow'));
      window.dispatchEvent(new Event('focus'));
      window.visible(true);
      window.firstRefresh(window.goal);
    });
    await page.waitForFunction(() => window.current() === 300);
    await page.evaluate(() => window.held.shift()());
    await page.waitForTimeout(80);
    assert.deepEqual(await page.evaluate(() => [window.current(),window.reads(),window.nutrition.historyCheckedAt >= window.goal,
      window.firstRefresh === window.nutrition.refreshSince]), [300,3,true,true], 'the late response cannot replace a foreground read');
    await page.evaluate(() => {
      window.block.add('food_settings_get');
      window.goal = Date.now();
      window.firstRefresh(window.goal);
      window.firstRefresh(window.goal);
    });
    await page.waitForFunction(() => window.held.length === 1);
    await page.evaluate(async () => {
      await window.nutrition.saveSettings({calorieTarget:2300,expenditureEstimate:2700,effectiveFrom:'2026-12-01'});
      window.held.shift()();
    });
    await page.waitForFunction(() => !window.nutrition.refreshing);
    assert.deepEqual(await page.evaluate(() => [window.nutrition.settings.calorieTarget,window.reads()]),[2300,4]);
    await page.evaluate(() => { window.fail = true; window.visible(false); window.visible(true); });
    await page.waitForFunction(() => window.nutrition.stale);
    assert.deepEqual(await page.evaluate(() => {
      window.firstRefresh(window.goal);
      return [window.nutrition.historyCheckedAt,window.current(),window.reads()];
    }), [null,300,6], 'failed recheck keeps prior data but cannot confirm a milestone or loop');
    await page.evaluate(() => {
      window.fail = false;
      window.block.add('food_history');
      void window.nutrition.reload();
    });
    await page.waitForFunction(() => window.held.length === 1);
    await page.evaluate(async () => { window.kcal = 400; await window.enter('b'); });
    await page.waitForFunction(() => window.current() === 400);
    await page.evaluate(() => { window.held.shift()(); window.firstRefresh(Date.now()); });
    await page.waitForTimeout(80);
    assert.deepEqual(await page.evaluate(() => [window.current(),window.reads(),window.calls.filter(a => a.endsWith('_save')).length]),
      [400,8,1], 'account switch discards stale work and does not repeat the synthetic save');
    // The two edits can have an identical timestamp. The revision, not the clock, decides which wins.
    await page.evaluate(() => { window.block.add('food_history'); window.kcal = 500; window.edit(); });
    await page.waitForFunction(() => window.held.length === 1);
    await page.evaluate(() => { window.kcal = 600; window.edit(); });
    await page.waitForFunction(() => window.current() === 600);
    await page.evaluate(() => { window.held.shift()(); });
    await page.waitForTimeout(60);
    assert.deepEqual(await page.evaluate(() => [window.current(),window.reads()]), [600,10]);

    // Failed edit verification can bump the revision without its usual food event.
    const holdRead = () => page.evaluate(() => { window.block.add('food_history'); void window.nutrition.reload(); });
    await holdRead();
    await page.waitForFunction(() => window.held.length === 1);
    await page.evaluate(() => { window.kcal = 700; window.revise(); window.held.shift()(); });
    await page.waitForFunction(() => window.current() === 700);
    assert.deepEqual(await page.evaluate(() => [window.nutrition.refreshing,window.reads()]), [false,12]);
    await holdRead();
    await page.waitForFunction(() => window.held.length === 1);
    await page.evaluate(() => { window.block.add('food_history'); window.revise(); window.held.shift()(); });
    await page.waitForFunction(() => window.held.length === 1);
    await page.evaluate(() => { window.revise(); window.held.shift()(); });
    await page.waitForFunction(() => window.nutrition.error && !window.nutrition.loading);
    assert.deepEqual(await page.evaluate(() => [window.nutrition.history,window.reads()]), [null,14], 'second invalidation offers retry without a loop');

    // Cross Chicago midnight during an outstanding read. The new day fetches exactly once.
    await holdRead();
    await page.waitForFunction(() => window.held.length === 1);
    await page.evaluate(() => { window.kcal = 800; });
    await page.clock.fastForward(26000);
    await page.waitForFunction(() => window.current() === 800);
    await page.evaluate(() => { window.held.shift()(); });
    await page.waitForTimeout(60);
    assert.deepEqual(await page.evaluate(() => [window.current(),window.reads()]), [800,16]);
    await page.evaluate(() => { window.visible(false); window.kcal = 900; });
    await page.clock.fastForward(86400000);
    assert.equal(await page.evaluate(() => window.reads()), 16, 'no midnight poll while hidden');
    await page.evaluate(() => { window.visible(true); });
    await page.waitForFunction(() => window.current() === 900);
    assert.equal(await page.evaluate(() => window.reads()), 17);
    console.log('PASS '+engine+' · simulated foreground, coalescing, late responses, settings, failed recheck, account isolation, invalidation recovery and midnight');
  } catch (error) {
    console.error(await page.evaluate(() => ({ calls:window.calls, error:window.nutrition?.error })));
    throw error;
  }
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
