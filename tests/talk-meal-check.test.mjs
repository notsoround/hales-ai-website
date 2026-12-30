// In-process account fixture. No real Talk, media, meal or remote API.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE
  || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-talk-meals-'));
const server = await createServer({
  envDir: false, cacheDir, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'local-talk-meals', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.startsWith('/cupcake/account?')) req.url = req.url.replace('/cupcake/account', '/tests/a55-experience-preview.html');
      next();
    });
  } }],
});
await server.listen();
const base = new URL(server.resolvedUrls.local[0]);

async function run(engine) {
  const browser = await engine.launch();
  const width = engine === webkit ? 320 : 384;
  const scheme = engine === webkit ? 'light' : 'dark';
  const page = await browser.newPage({ viewport: { width, height: 700 }, isMobile: true, hasTouch: true,
    colorScheme: scheme, timezoneId: 'America/Phoenix', serviceWorkers: 'block', reducedMotion: 'reduce', locale: 'en-US' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  const button = name => card.getByRole('button', { name, exact: true });
  const card = page.getByRole('region', { name: 'Meals from Talk' });
  const confirm = button('I had it · Log now');
  const food = button('Open Food');
  const received = [], writes = [];
  const due = '2026-12-30T18:45:00.000+00:00';
  const baseMeal = { id: '1d12af67-a768-4f5c-b38c-08cc9d3e91f6', description: 'One cup of soup', dueAt: due,
    state: 'scheduled', calories: 124, proteinG: 9 };
  let meal = null, reads = 0, mode = 'offline', release;
  await page.addInitScript(value => {
    sessionStorage.setItem('synthetic-legacy-seeded','1');
    localStorage.setItem('synthetic-account-server','acc_synthetic_a');
    localStorage.setItem('cupcake-account-scheme-v1', value);
    window.receipts = [];
    window.addEventListener('cupcake-account-meal-logged', e => window.receipts.push(e.detail));
  }, scheme);
  await page.exposeFunction('syntheticTalkMeal', async (owner, body) => {
    assert.equal(owner, 'acc_synthetic_a');
    if (body.action === 'talk_meal_list') {
      assert.deepEqual(Object.keys(body), ['action']);
      reads++;
      if (mode === 'offline') throw Error('Unavailable');
      if (mode === 'wake' && meal?.state === 'scheduled') {
        const first = {...meal};
        meal.state = 'due';
        return { meals: [first], checkedAt: new Date(Date.parse(due) - 1800).toISOString() };
      }
      return { meals: meal ? [meal] : [], checkedAt: due };
    }
    assert.equal(body.action, 'talk_meal_answer');
    assert.deepEqual(Object.keys(body).sort(), ['action','answer','dueAt','id']);
    assert.equal(body.id, meal.id);
    assert.equal(body.dueAt, meal.dueAt);
    received.push(body.answer);
    if (body.answer === 'snooze') {
      meal = {...meal, state:'scheduled', dueAt: new Date(Date.parse(due) + 1800000).toISOString()};
      return { state: 'scheduled', dueAt: meal.dueAt };
    }
    if (body.answer === 'skip') { meal = null; return { state: 'skipped' }; }
    assert.equal(meal.state,'due');
    if (mode === 'overlap') { meal.state = 'review'; return { state: 'review' }; }
    if (mode === 'uncertain') return { state: 'logged' };
    if (mode === 'hold') await new Promise(resolve => { release = resolve; });
    writes.push(body.id);
    meal = null;
    return { state: 'logged', mealId: 'meal_' + 'b'.repeat(32) };
  });
  const fire = async (type = 'focus') => page.evaluate(name => {
    if (name === 'call-review') window.dispatchEvent(new CustomEvent('cupcake-account-data-changed',{detail:name}));
    else (name === 'visibilitychange' ? document : window).dispatchEvent(new Event(name));
  }, type);
  const fit = async () => {
    const rect = await card.boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= width + 1);
    assert.ok(await card.evaluate(node => [node, ...node.querySelectorAll('*')].every(el => el.scrollWidth <= el.clientWidth+1 || el.clientWidth===0)));
    assert.ok(await card.locator('button').evaluateAll(list => list.every(el=>el.offsetHeight>=44 && el.offsetWidth>=44)));
  };
  const shot = async label => {
    if (process.env.TEST_ARTIFACTS) await page.screenshot({path:path.join(process.env.TEST_ARTIFACTS,engine.name()+'-'+label+'.png')});
  };
  try {
    await page.goto(new URL('cupcake/account?rich=1&strict=1&tab=feed',base).href);
    await page.locator('.nx-day-heading').waitFor();
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    assert.ok(reads>0);
    assert.equal(await card.count(),0); // No modal when the optional route is absent.
    mode = 'wake'; meal = {...baseMeal}; await fire('call-review');
    await card.getByText('Waiting for your confirmation.').waitFor();
    assert.match(await card.locator('time').innerText(),/11:45/);
    assert.equal(await confirm.count(),0);
    await fit(); await shot('plan');
    await confirm.waitFor();
    assert.equal(received.length,0);
    assert.equal(await page.locator('.nx-bell-preview').count(), 0);
    await fit(); await shot('due');
    mode = 'normal';
    await button('Not yet · 30 min').click();
    await card.getByText('Waiting for your confirmation.').waitFor();
    assert.match(await card.locator('time').innerText(),/12:15/);
    await button('Skip').click();
    await card.getByText('Reminder dismissed').waitFor();
    await button('Done').click();
    await card.waitFor({state:'hidden'});
    meal = {...baseMeal,state:'due',description:'A large cup of soup with a long description and a long ingredient name '.repeat(3),calories:null,proteinG:null};
    mode = 'overlap'; await fire('visibilitychange');
    await confirm.waitFor(); await fit();
    assert.equal(await card.getByText(/kcal/).count(),0);
    await confirm.click(); await button('Dismiss').waitFor();
    await fit(); await shot('review'); assert.equal(await confirm.count(),0);
    assert.ok(await food.isVisible());
    await button('Dismiss').click(); await button('Done').click();
    meal = {...baseMeal,state:'due'};
    mode = 'uncertain'; await fire(); await confirm.click();
    await card.getByText(/Couldn’t confirm/).waitFor();
    assert.equal(await card.getByText('Saved to Food').count(),0);
    assert.deepEqual(await page.evaluate(()=>window.receipts),[]);
    assert.equal(writes.length,0);
    await button('Check again').click();
    mode = 'hold';
    await confirm.evaluate(el=>{el.click();el.click();});
    await card.getByText('Checking…').waitFor();
    await fire();
    assert.equal(await confirm.isDisabled(), true);
    await page.waitForFunction(()=>window.accountFixture.requests.filter(r=>r.body.action==='talk_meal_answer').length===6);
    assert.ok(release);
    release();
    await card.getByText('Saved to Food').waitFor();
    await fit(); await shot('saved');
    assert.deepEqual(received,['snooze','skip','confirm','skip','confirm','confirm']);
    assert.deepEqual(writes,['1d12af67-a768-4f5c-b38c-08cc9d3e91f6']);
    assert.deepEqual(await page.evaluate(()=>window.receipts),['meal_'+'b'.repeat(32)]);
    assert.equal(await card.locator('article').count(),0);
    await food.click();
    await page.waitForFunction(()=>new URLSearchParams(location.search).get('tab')==='snap');
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(), width, scheme,'unavailable, Talk completion, due, clock skew, snooze, skip, overlap, unverified receipt, double tap, food listener, Food navigation');
  } catch (error) {
    console.error('Failure',engine.name(),reads,received,errors.slice(0,3),page.url(),(await page.locator('body').innerText()).slice(0,380));
    throw error;
  } finally {
    await browser.close();
  }
}
try {
  await Promise.all([run(chromium), run(webkit)]);
} finally {
  await server.close();
  rmSync(cacheDir, {recursive:true,force:true});
}
