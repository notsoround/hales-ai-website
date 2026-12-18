// Real Cupcake account shell. The injected fixture handles disposable profiles and fake billing only.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { openAccountSettings } from './account-menu-navigation.mjs';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE
  || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-guided-account-'));

// Extend the existing intake fixture rather than mocking React or the session client.
function installGuidedFixture() {
  const intake = window.syntheticReceiptNavigation;
  const receipts = new Map();
  window.syntheticReceiptNavigation = (owner, body) => {
    if (body.action.startsWith('billing_')) {
      const {headers, credentials} = window.accountFixture.requests.at(-1);
      return window.mockBilling({owner, body, headers, credentials});
    }
    if (body.action === 'intake_save') {
      const key = owner + ':' + body.requestId;
      const past = receipts.get(key);
      if (past) {
        if (JSON.stringify(body) !== past.payload) throw Error('Changed request replay');
        return {...past.result, replayed: true};
      }
      const result = intake(owner, body);
      receipts.set(key, {payload: JSON.stringify(body), result});
      return result;
    }
    const read = intake(owner, body);
    if (body.action === 'intake_get' && window.failFirstReadback && read.intake.status === 'complete') {
      window.failFirstReadback = false;
      // Everything else matches, but the server response binds the mode to a different guide.
      read.intake.answers.guided.engagementFor = 'roxy';
    }
    return read;
  };
}

const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: {host:'127.0.0.1', port:0, hmr:false, fs:{ allow:[process.cwd(), realpathSync('node_modules')] }},
  plugins: [{
    name:'guided-account-fixture',
    configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        // Exercise the public preview through the real entry, without a signed-in fixture.
        if (request.url?.split('?')[0] === '/cupcake/account' && request.url !== '/cupcake/account?setup=preview') {
          request.url = request.url.replace('/cupcake/account', '/tests/account-intake-preview.html');
        }
        next();
      });
    },
    transform(code, id) {
      if (id.endsWith('/tests/account-intake-preview.ts')) return code + '\n;(' + installGuidedFixture.toString() + ')();';
    },
  }],
});
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await engine.launch();
const context = await browser.newContext({viewport:{width:390, height:844}, serviceWorkers:'block', reducedMotion:'no-preference'});
const checkout = 'https://checkout.stripe.com/c/pay/cs_test_Synthetic';
const portal = 'https://billing.stripe.com/p/session?secret=synthetic';
const navigations = [];
await context.route('**/*', route => {
  const request = route.request();
  const url = request.url();
  if (new URL(url).origin === new URL(base).origin) return route.continue();
  if (request.isNavigationRequest()) navigations.push(url);
  if (url === checkout || url === portal) return route.fulfill({contentType:'text/html', body:'Simulated Stripe destination'});
  return route.abort();
});
await context.addInitScript(() => {
  // Exercise real Web Audio timing and pitches without playing cues on the host.
  // This script runs in every fixture document, including reloads and new tabs.
  const connect = AudioNode.prototype.connect;
  const mutedOutputs = new WeakMap();
  window.mutedSetupCues = 0;
  AudioNode.prototype.connect = function(destination, ...ports) {
    if (destination !== this.context.destination) return connect.call(this, destination, ...ports);
    let silent = mutedOutputs.get(destination);
    if (!silent) {
      silent = this.context.createGain();
      silent.gain.value = 0;
      connect.call(silent, destination);
      mutedOutputs.set(destination, silent);
    }
    connect.call(this, silent, ...ports);
    window.mutedSetupCues++;
    return destination;
  };
  sessionStorage.setItem('synthetic-legacy-seeded', '1');
  localStorage.setItem('synthetic-account-server', new URL(location.href).searchParams.get('syntheticOwner') === 'B'
    ? 'acc_synthetic_b' : 'acc_synthetic_a');
});
const page = await context.newPage();
page.setDefaultTimeout(10000);
const errors = [], billingRequests = [];
page.on('pageerror', error => errors.push(error.message));
let status = 'off', destination = checkout;
await page.exposeFunction('mockBilling', request => {
  billingRequests.push(request);
  return {
    billing:{mode:status === 'off' ? 'off' : 'test', status, canManage:status === 'active',
      plan:status === 'off' ? null : {amount:12.34, currency:'USD', interval:'month'}},
    ...(request.body.action === 'billing_status' ? {} : {url:destination}),
  };
});

const open = (params = '') => page.goto(base + 'cupcake/account?tab=feed&rich=1&' + params);
const dialog = page.getByRole('dialog', {name:'Guided setup', exact:true});
const button = name => dialog.getByRole('button', {name, exact:typeof name === 'string'});
const click = name => button(name).click();
const step = value => dialog.locator('[data-step="' + value + '"]').waitFor();
const next = async value => { await dialog.locator('footer .gs-next').click(); await step(value); };
const writes = () => page.evaluate(() => window.accountFixture.requests.filter(r => r.body.action === 'intake_save'));
const outfit = async (selector, filename) => {
  const portrait=dialog.locator(selector);
  assert.equal(await portrait.getAttribute('src'),'/cupcake-setup/'+filename+'.webp');
  await portrait.evaluate(img=>img.decode());
};
const assertBound = request => {
  assert.equal(request.credentials, 'include');
  assert.equal(request.headers['x-cupcake-account-context'], 'acc_synthetic_a');
  assert.equal(request.headers['x-cupcake-request'], 'account');
  for (const key of ['ownerId','owner_id','accountId','account_id']) assert.ok(!Object.hasOwn(request.body, key));
};
async function enterMeasure(value) {
  await click('Type instead');
  const entry = page.locator('dialog.cmp-entry');
  await entry.getByRole('textbox').fill(value);
  await entry.getByRole('button', {name:'Use value'}).click();
  await entry.waitFor({state:'hidden'});
}

try {
  const previewRequests=[];
  const observe=request=>{
    if (request.method()!=='GET' || new URL(request.url()).pathname.includes('/api/')) previewRequests.push(request.method());
  };
  page.on('request',observe);
  await page.addInitScript(() => {
    window.setupPulses = [];
    Object.defineProperty(navigator, 'vibrate', {configurable:true, value:p => {
      window.setupPulses.push(p);
      return true;
    }});
    window.setupNotes = [];
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function(...args) {
      const osc = original.apply(this, args);
      window.setupNotes.push(osc);
      return osc;
    };
  });
  await page.goto(base+'cupcake/account?setup=preview');
  await step('welcome');
  assert.equal(await button('Cupcake').getAttribute('aria-pressed'),'true');
  await outfit('.gs-lead img','cupcake-lilac-v2');
  assert.deepEqual(await page.evaluate(()=>[window.setupNotes.length,window.setupPulses.length]), [0,0]);
  await click('Turn sound off');
  await click('Meal scan');
  assert.deepEqual(await page.evaluate(()=>[window.setupNotes.length,window.setupPulses.length]), [0,0]);
  await click('Turn vibration on');
  await click('Turn sound on');
  await page.waitForFunction(()=>window.setupNotes.length===2 && window.setupPulses.length===1);

  await click('Avocado');
  assert.equal(await button('Avocado').getAttribute('aria-pressed'),'true');
  await click('Matthieu');
  assert.equal(await button('Matthieu').getAttribute('aria-pressed'),'true');
  await outfit('.gs-lead img','matthieu');
  await click('Get started');
  await dialog.getByLabel('First name').fill('Preview only');
  await click('They/them');
  await next('guide');
  assert.equal(await button(/^Matthieu/).getAttribute('aria-pressed'),'false','welcome samples do not select a coach');
  await click(/^Cupcake/);
  await next('engagement');
  assert.equal(await button('Coach').getAttribute('aria-pressed'),'true');
  await click('Girlfriend experience');
  assert.equal(await button('Girlfriend experience').getAttribute('aria-pressed'),'true');
  await next('goal');
  await click(/Log my meals/);
  await next('age');
  await page.waitForFunction(()=>window.setupPulses.some(p=>String(p)==='9,55,14'));
  assert.deepEqual(await page.evaluate(()=>window.setupNotes.slice(-6).map(n=>Math.round(n.frequency.value))),
    [523,2093,659,2637,784,3136]);
  assert.ok(await page.evaluate(()=>window.mutedSetupCues >= 6), 'milestone audio routed through muted output');
  await click('Turn vibration off');
  const stopped = await page.evaluate(()=>window.setupPulses.length);
  await next('height');
  await outfit('.cmp-portrait img','cupcake-morning-v2');
  assert.equal(await page.evaluate(()=>window.setupPulses.length),stopped);
  await page.reload();
  await click('Get started');
  assert.equal(await dialog.getByLabel('First name').inputValue(),'');
  assert.equal(await button('They/them').getAttribute('aria-pressed'),'false');
  await next('guide');
  await click(/^Cupcake/);
  await next('engagement');
  assert.equal(await button('Coach').getAttribute('aria-pressed'),'true');
  await outfit('.gs-outfit img[data-active=true]','cupcake-tennis-v2');
  assert.deepEqual(previewRequests,[]);
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('synthetic-intake-server:'))),[]);
  page.off('request',observe);

  await open();
  const settings = await openAccountSettings(page);
  const group = settings.locator('.cc-settings-group').filter({has:page.getByText('Personal setup',{exact:true})});
  if (await group.getAttribute('open') === null) await group.locator('summary').click();
  await group.getByRole('button',{name:'Guided setup', exact:true}).click();
  await step('welcome');
  await click('Get started');
  await dialog.getByLabel('First name').fill('Casey');
  await click('He/him');
  assert.equal(await button('He/him').getAttribute('aria-pressed'),'true');
  await click('He/him');
  assert.equal(await button('He/him').getAttribute('aria-pressed'),'false');
  await click('She/her');
  await next('guide');
  assert.doesNotMatch(await dialog.innerText(),/\b(Knox|Roxy)\b/);
  assert.equal(await dialog.locator('.gs-portraits [aria-pressed="true"]').count(),0);
  await click(/^Matthieu/);
  await dialog.locator('.gs-quote').filter({hasText:/There you are/}).waitFor();
  await click(/^Cupcake/);
  await dialog.locator('.gs-quote').filter({hasText:/Hey, you/}).waitFor();
  await next('engagement');
  assert.equal(await button('Coach').getAttribute('aria-pressed'),'true');
  await click('Girlfriend experience');
  await click('Back');
  await click(/Sunny/);
  await next('goal');
  assert.equal(await button('Continue').isDisabled(), true);
  await click(/Log my meals/);
  await click(/Move more often/);
  await click(/Track my weight/);
  await click(/Track my weight/);
  assert.equal(await button(/Log my meals/).getAttribute('aria-pressed'), 'true');
  assert.equal(await button(/Move more often/).getAttribute('aria-pressed'), 'true');
  assert.equal(await button(/Track my weight/).getAttribute('aria-pressed'), 'false');
  const customGoal = dialog.getByPlaceholder('Write your own goal');
  await customGoal.pressSequentially('Log my meals at work');
  assert.equal(await customGoal.inputValue(), 'Log my meals at work');
  await customGoal.fill(' ');
  await button(/Log my meals.*Main focus/).waitFor();
  await next('age');
  assert.equal((await writes()).length, 0);
  await click('Close setup');
  await click('Save draft and exit');
  await page.getByText('Your setup draft is saved.').waitFor();
  const [draft] = await writes();
  assertBound(draft);
  assert.equal(draft.body.expectedRevision, 0);
  assert.equal(draft.body.status, 'draft');
  assert.equal(draft.body.answers.guided.step, 'age');
  assert.equal(draft.body.answers.coachingStyle, 'practical');
  assert.equal(draft.body.answers.guided.pronouns, 'she');
  assert.equal(draft.body.answers.guided.engagement,undefined);
  assert.equal(draft.body.answers.guided.engagementFor,undefined);

  await open('syntheticOwner=B&setup=personal');
  await click('Get started');
  assert.equal(await dialog.getByLabel('First name').inputValue(), '');
  assert.equal(await button('She/her').getAttribute('aria-pressed'),'false');
  assert.equal((await writes()).length, 0);
  await open('setup=personal');
  await click('Resume setup');
  await step('age');
  assert.ok(!new URL(page.url()).searchParams.has('setup'));
  await enterMeasure('36');
  await next('height');
  await outfit('.cmp-portrait img','sunny');
  await click('cm');
  await enterMeasure('175');
  await next('activity');
  await click(/Lightly active/);
  await next('weight');
  await click('lb');
  await enterMeasure('177.4');
  await next('direction');
  await click('Lose weight');
  await next('target');
  await enterMeasure('182');
  assert.equal(await button('Continue').isDisabled(), true);
  await enterMeasure('170.3');
  await next('difference');
  await dialog.getByText('7.1 lb', {exact:true}).waitFor();
  await next('days');
  await click('Set 5 days');
  await next('week');
  await next('meals');
  await click('Lunch');
  await click('Dinner');
  await next('avoid');
  await click('About Peanuts');
  await click('Peanuts');
  await click('Nothing to avoid');
  assert.equal(await button('Peanuts').getAttribute('aria-pressed'), 'false');
  await click('Dairy');
  await next('diet');
  await click('Quick to cook');
  await click('Intermittent fasting');
  await click('Raw food');
  await click('Keto');
  await next('fridge');
  await click('Cucumber');
  assert.equal(await button('Cucumber').getAttribute('aria-pressed'), 'false');
  await next('ideas');
  assert.equal(await button(/Tomato & basil salad/).count(),0);
  assert.equal(await button(/Lemon rice bowl/).count(),0);
  assert.equal(await button(/Crispy chickpea/).count(),0);
  await click('Restore all ingredients');
  assert.equal(await button(/Lemon rice bowl/).count(),0);
  assert.equal(await button(/Crispy chickpea/).count(),0);
  await click(/Tomato & basil salad/);
  await next('reminder');
  await click(/Evening/);
  await next('details');
  await click('Add a personal note');
  await next('notes');
  await click('Use leftovers.');
  await next('chat');
  await outfit('.gs-chat .gs-face img','sunny');
  await click('What if I miss a day?');
  await next('action');
  await click('Explore my day');
  await next('review');
  await button(/Also here for.*Move more often/).waitFor();
  await click(/First name/);
  assert.equal(await button('She/her').getAttribute('aria-pressed'),'true');
  await dialog.getByLabel('First name').fill('Case');
  await click('Back to review');
  await click(/Guide.*Sunny/);
  await click(/^Matthieu/);
  await next('engagement');
  assert.equal(await button('Coach').getAttribute('aria-pressed'),'true');
  await click('Boyfriend experience');
  await next('review');
  await click(/Boyfriend experience/);
  await step('engagement');
  assert.equal(await button('Boyfriend experience').getAttribute('aria-pressed'),'true');
  await outfit('.gs-outfit img[data-active=true]','matthieu');
  await click('Flirt a little');
  await next('review');
  await button(/Flirt a little/).waitFor();
  await click(/^Height/);
  await step('height');
  await outfit('.cmp-portrait img','matthieu-spark');
  await next('review');
  assert.equal((await writes()).length, 0);

  await page.evaluate(() => { window.failFirstReadback = true; });
  await click('Save my setup');
  await dialog.getByRole('alert').filter({hasText:/confirm your save/}).waitFor();
  await step('review');
  assert.equal(billingRequests.length, 0);
  assert.equal(await dialog.locator('.gs-burst').count(), 0);
  await click('Save my setup');
  await step('access');
  await dialog.getByText('Checking account access…').waitFor({state:'hidden'});
  assert.equal(await dialog.getByText(/Stripe test mode/).count(), 0);
  assert.ok(billingRequests.length > 0);
  assert.ok(billingRequests.every(r => r.body.action === 'billing_status'));
  const attempts = await writes();
  assert.equal(attempts.length, 2);
  attempts.forEach(assertBound);
  assert.deepEqual(attempts[0].body, attempts[1].body);
  const completed = attempts[0].body;
  assert.equal(completed.expectedRevision, 1);
  assert.equal(completed.confirmed, true);
  assert.equal(completed.status, 'complete');
  assert.deepEqual(completed.answers, {goal:'Log my meals', coachingStyle:'direct', foodsToAvoid:['Dairy'],
    dietaryPreferences:['Quick to cook','Intermittent fasting','Raw food','Keto'], guided:{reasons:['meals','movement'],firstName:'Case', pronouns:'she',
      avatar:'knox', engagement:'spark', engagementFor:'knox', age:36, heightIn:68.9,
      activity:'light', units:'imperial', weightLb:177.4, direction:'lose', targetWeightLb:170.3, days:5,
      meals:['lunch','dinner'], mealIdea:'salad', reminder:'evening', notes:'Use leftovers.', firstAction:'today'}});
  await next('finish');
  await dialog.getByRole('heading', {name:/all set, Case/}).waitFor();
  await outfit('.gs-hero','matthieu-spark');
  await dialog.locator('.gs-burst svg').waitFor();
  const tick = dialog.locator('.gs-burst path');
  const confetti = dialog.locator('.gs-burst i').first();
  const animation = element => getComputedStyle(element).animationName;
  assert.notEqual(await tick.evaluate(animation), 'none');
  assert.notEqual(await confetti.evaluate(animation), 'none');
  await page.emulateMedia({reducedMotion:'reduce'});
  await confetti.waitFor({state:'hidden'});
  assert.equal(await tick.evaluate(animation), 'none');
  assert.ok(await tick.isVisible());
  await click('Open Today');
  await dialog.waitFor({state:'detached'});
  await page.getByRole('button', {name:'Go to Today'}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'feed');
  assert.equal(await page.evaluate(() => window.accountFixture.micRequests), 0);
  await open('setup=personal');
  await click('Get started');
  assert.equal(await dialog.getByLabel('First name').inputValue(), 'Case');
  await next('guide');
  await next('engagement');
  assert.equal(await button('Flirt a little').getAttribute('aria-pressed'),'true');
  await outfit('.gs-outfit img[data-active=true]','matthieu-spark');
  assert.equal((await writes()).length, 0);

  // A return marker opens the status view. It cannot grant access or initiate checkout.
  await open('billing=return&status=active');
  await step('access');
  await dialog.getByText('Checking account access…').waitFor({state:'hidden'});
  assert.equal(await dialog.getByText(/Stripe test mode|Test subscription active/).count(), 0);
  await click('Done');
  await dialog.waitFor({state:'detached'});
  status = 'available';
  destination = 'https://checkout.stripe.com.invalid/unsafe';
  await open('billing=return');
  await step('access');
  await button(/Test checkout.*12\.34/).waitFor();
  assert.ok(!new URL(page.url()).searchParams.has('billing'));
  assert.ok(billingRequests.every(r => r.body.action === 'billing_status'));
  await click(/Test checkout.*12\.34/);
  await dialog.getByRole('alert').waitFor();
  assert.deepEqual(navigations, []);
  assert.equal((await writes()).length, 0);
  status = 'pending';
  destination = checkout;
  await click('Try again');
  await click(/Resume test checkout/);
  await page.getByText('Simulated Stripe destination').waitFor();

  status = 'active';
  destination = portal;
  await open('billing=return');
  await dialog.getByText('Test subscription active').waitFor();
  assert.equal(await button(/Test checkout/).count(), 0);
  await click('Manage in Stripe');
  await page.getByText('Simulated Stripe destination').waitFor();
  assert.deepEqual(navigations, [checkout, portal]);
  for (const r of billingRequests) {
    assertBound(r);
    assert.equal(r.owner, 'acc_synthetic_a');
    const action = r.body.action;
    assert.deepEqual(r.body, action === 'billing_status' ? {action} : {action, confirmed:true});
  }
  assert.deepEqual(errors, []);
  console.log('PASS ' + engine.name() + ' preview, guided account setup, optional pronouns, isolated draft, mode review, failed verification, replay and simulated billing');
} catch (error) {
  console.error('Synthetic page:', errors, (await page.locator('body').innerText()).slice(-740));
  throw error;
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, {recursive:true, force:true});
}
