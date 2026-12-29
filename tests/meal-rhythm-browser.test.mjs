// Today → Food in the synthetic account shell. Run once normally, then with CUPCAKE_TEST_BROWSER=webkit.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.CUPCAKE_TEST_BROWSER || 'chromium';
assert.ok(['chromium', 'webkit'].includes(engine));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-meal-rhythm-'));
const server = await createServer({
  optimizeDeps: { entries: ['tests/account-browser-preview.tsx'], include: ['lucide-react', 'tesseract.js', '@mediapipe/tasks-vision'] },
  cacheDir, envDir: false, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'synthetic-meal-rhythm', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
});

function prepareAccount({ scheme, withBurn }) {
  const owner = 'acc_synthetic_a';
  localStorage.setItem('synthetic-account-server', owner);
  localStorage.setItem('cupcake-account-scheme-v1', scheme);
  sessionStorage.setItem('synthetic-legacy-seeded', '1');
  const meal = (key, description, time, calories) => ({
    id: 'meal_' + key.repeat(32), description, source: 'manual-entry', consumedAt: time,
    accountLoggedAt: time, logDestination: 'account-local', logState: 'logged',
    countedInTotals: true, imageStored: false, total: { calories },
  });
  const meals = [meal('a', 'Rice and lentils', '2026-12-08T18:36:00-06:00', 610)];
  // Model new data on the next server read, leaving actual UI preferences untouched.
  const scenario = sessionStorage.getItem('synthetic-meal-scenario');
  if (scenario === 'snack' || scenario === 'pending') meals.unshift(meal('b', 'Pear', '2026-12-09T10:28:00-06:00', 95));
  if (scenario === 'stale') meals[0] = meal('c', 'Oatmeal', '2026-12-08T07:00:00-06:00', 310);
  window.syntheticReceiptNavigation = (account, body) => {
    if (account !== owner) return;
    if (body.action === 'food_history' && window.holdGoal) {
      window.goalReads++;
      return new Promise(resolve => {
        window.releaseGoal = () => {
          window.holdGoal = false;
          if (window.crossDeviceSnack) meals.unshift(meal('d', 'Pear', '2026-12-09T10:28:00-06:00', 95));
          resolve({ meals, total: meals.length, pendingCount:0, pendingByDay:{}, undatedLoggedCount:0 });
        };
      });
    }
    if (body.action === 'food_history') return {
      meals, total: meals.length, pendingCount: scenario === 'pending' ? 1 : 0, undatedLoggedCount: 0,
      pendingByDay: scenario === 'pending' ? { '2026-12-09':1 } : {},
    };
    if (body.action === 'food_settings_get') return { settings: {
      calorieTarget: 2200, expenditureEstimate: withBurn ? 2600 : null, effectiveFrom: '2026-12-01',
    } };
    const focusKey='synthetic-meal-focus-'+owner;
    const timing=JSON.parse(sessionStorage.getItem(focusKey)||'null');
    if (body.action === 'coach_plan_get') return { plan: { fasting_schedule: JSON.parse(sessionStorage.getItem('synthetic-remote-plan')||'null'), meal_timing:timing } };
    if (body.action === 'coach_plan_set' && body.kind==='meal_timing') {
      if (JSON.stringify(body.expected_value)!==JSON.stringify(timing)) throw Error('Stale meal focus');
      sessionStorage.setItem(focusKey,JSON.stringify(body.value));
      return {meal_timing:body.value};
    }
  };
}

async function run(browser, base, width, height, scheme, withBurn) {
  const page = await browser.newPage({
    viewport: { width, height }, colorScheme: scheme, timezoneId: 'America/Chicago',
    reducedMotion: width === 320 ? 'reduce' : 'no-preference', serviceWorkers: 'block',
  });
  page.setDefaultTimeout(15000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.install({ time: new Date('2026-12-09T10:35:17-06:00') });
  await page.addInitScript(prepareAccount, { scheme, withBurn });
  const rhythm = page.locator('.nx-rhythm');
  const arc = page.locator('.nx-rhythm-arc');
  const face = page.locator('.nx-md-face');
  const detail = face.locator('.nx-md-detail');
  const summary = rhythm.locator('summary').first();
  const mode = name => rhythm.getByRole('button', { name, exact: true });
  const fasting = mode('Fasting'), steady = mode('Steady meals');
  const phase = value => page.locator(`.nx-rhythm[data-phase="${value}"]`).waitFor();
  const dial = name => page.locator(`.nx-md[data-tone="${name}"] .nx-md-ring.is-${name}.is-primary`);
  async function openDetails() {
    if (!await summary.evaluate(el => el.closest('details').open)) await summary.click();
  }
  async function verifyLayout(state) {
    const fits = await rhythm.evaluate(root => {
      const controls = [root, ...root.querySelectorAll('summary,button')].filter(el => el.getClientRects().length);
      return document.documentElement.scrollWidth <= innerWidth + 1 && controls.every(el => {
        const box = el.getBoundingClientRect();
        return box.left >= -1 && box.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
      });
    });
    assert.ok(fits, `${width}×${height} ${scheme} ${state} must fit without horizontal clipping`);
    if (process.env.RHYTHM_SHOTS) {
      if (['reached','near','elapsed'].includes(state)) await page.locator('.nx-md').evaluate(el => el.scrollIntoView({ block:'center', behavior:'instant' }));
      else await rhythm.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.screenshot({ path: join(process.env.RHYTHM_SHOTS, `${engine}-${width}-${scheme}-${state}.png`), animations: 'disabled' });
    }
  }
  async function scenario(value) {
    await page.evaluate(name => sessionStorage.setItem('synthetic-meal-scenario', name), value);
    await page.reload();
  }
  try {
    await page.goto(base + '/cupcake/account?tab=feed');
    await page.locator('.nx-md-face').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-cc-scheme'), scheme);
    await fasting.click();
    await phase('near');
    await dial('fast').waitFor();
    assert.equal(await fasting.getAttribute('aria-pressed'), 'true');
    assert.equal(await steady.getAttribute('aria-pressed'), 'false');
    assert.match(await summary.innerText(), /10:36\s*AM\s*CT/i);
    assert.deepEqual(await page.locator('.nx-md-scale text').allTextContents().then(labels => labels.filter(Boolean)),
      ['0','4h','8h','12h','16h']);
    assert.equal(await page.locator('.nx-md .nx-tick.is-major').count(), 5);
    assert.equal(await page.locator('.nx-md-keys[data-count="1"]').count(), 0, 'No duplicate single-metric tab in fasting focus');
    assert.equal(await arc.count(),0);
    await verifyLayout('near');

    // Model a fresh webview without the previous device's meal preference.
    await page.evaluate(() => { for (const key of Object.keys(localStorage)) {
      if (key.endsWith('cupcake-steady-meals')) localStorage.removeItem(key);
    } });
    await page.reload();
    await phase('near');
    await dial('fast').waitFor();
    assert.equal(await fasting.getAttribute('aria-pressed'), 'true', 'Fasting must survive a reload');
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('synthetic-meal-focus-acc_synthetic_a')).mode),'fasting');
    assert.notEqual(await dial('fast').getAttribute('data-state'), 'milestone');
    // Cross the threshold using the actual goal timer, without navigation or another click.
    await page.evaluate(() => { window.goalReads = 0; window.holdGoal = true; });
    await page.clock.fastForward(44000);
    await summary.filter({ hasText: /Checking food log/i }).waitFor();
    await page.waitForFunction(() => typeof window.releaseGoal === 'function');
    assert.equal(await page.locator('.nx-rhythm-stars,.nx-rhythm-arc').count(), 0, 'Unverified timer must stay neutral');
    assert.notEqual(await dial('fast').getAttribute('data-state'), 'milestone');
    assert.equal(await page.evaluate(() => window.goalReads), 1);
    await page.evaluate(() => window.releaseGoal());
    await phase('reached');
    assert.match(await summary.innerText(), /10:36\s*AM\s*CT/i);
    assert.equal(await dial('fast').getAttribute('data-state'), 'milestone');
    assert.equal(await page.locator('.nx-rhythm-stars').count(),1);
    assert.equal(await page.getByText(/Ready for breakfast/).filter({visible:true}).count(),0);
    if (width === 320) assert.equal(await page.locator('.nx-rhythm-stars path').first().evaluate(el => getComputedStyle(el).animationName),'none');
    assert.match(await detail.innerText(), /Goal reached!/);
    assert.match(await face.getAttribute('aria-label'), /Goal reached!/);
    const sparkle = await arc.evaluate(group => {
      const stars = [...group.querySelectorAll('path:not(.nx-rhythm-sheen)')];
      const points = stars.map(p => {
        const box = p.getBoundingClientRect();
        return [box.x + box.width / 2, box.y + box.height / 2];
      });
      const svg = group.ownerSVGElement.getBoundingClientRect();
      return {
        left:points.some(([x,y]) => x < svg.left + .33 * svg.width && y > svg.top + .65 * svg.height),
        top:points.some(([,y]) => y < svg.top + .18 * svg.height),
        right:points.some(([x,y]) => x > svg.left + .67 * svg.width && y > svg.top + .65 * svg.height),
        glint:getComputedStyle(stars[0]).animationName,
        sweep:getComputedStyle(group.querySelector('.nx-rhythm-sheen')).animationName,
      };
    });
    assert.deepEqual(sparkle,{left:true,top:true,right:true,
      glint:width === 320 ? 'none' : 'nx-rhythm-glint',
      sweep:width === 320 ? 'none' : 'nx-rhythm-sweep'});
    await verifyLayout('reached');
    const checkIn = rhythm.getByText('How do you feel?');
    assert.equal(await checkIn.isVisible(), false);
    await openDetails();
    await rhythm.getByText(/change the duration/i).waitFor();
    await checkIn.waitFor();
    await summary.click();
    await page.clock.fastForward(63*60_000);
    await detail.filter({hasText:/1 h 3 m past goal/}).waitFor();
    assert.match(await face.getAttribute('aria-label'), /1 h 3 m past goal/);
    assert.equal(await arc.count(),1);
    assert.equal(await detail.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    await verifyLayout('elapsed');
    await steady.click();
    await phase('steady');
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('synthetic-meal-focus-acc_synthetic_a')).mode),'steady');
    assert.equal(await arc.count(),0);
    assert.equal(await checkIn.count(),0);
    await fasting.click();
    await phase('reached');
    await page.clock.setSystemTime(new Date('2026-12-09T10:36:15-06:00'));

    // A different device can log a snack shortly before the goal. Hold the
    // actual read across another minute to prove there is no loop or flash.
    if (width === 384) {
      await page.clock.setSystemTime(new Date('2026-12-09T10:35:17-06:00'));
      await page.reload();
      await phase('near');
      await page.evaluate(() => {
        window.goalReads = 0; window.holdGoal = true; window.crossDeviceSnack = true;
        window.falseMilestone = false;
        new MutationObserver(() => {
          if (document.querySelector('.nx-rhythm-stars,.nx-rhythm-arc,.nx-rhythm[data-phase=reached],.nx-md-ring.is-fast[data-state=milestone]')) window.falseMilestone = true;
        }).observe(document.body, { childList:true, attributes:true, subtree:true });
      });
      await page.clock.fastForward(44000);
      await summary.filter({ hasText: /Checking food log/i }).waitFor();
      await page.clock.fastForward(61000);
      await page.waitForFunction(() => typeof window.releaseGoal === 'function');
      assert.equal(await page.evaluate(() => window.goalReads), 1);
      await page.evaluate(() => window.releaseGoal());
      await phase('tracking');
      assert.equal(await page.evaluate(() => window.falseMilestone), false, 'No false celebration after another device logs food');
      assert.match(await summary.innerText(), /2:28\s*AM\s*CT.*tomorrow/i);
    }
    await scenario('snack');
    await phase('tracking');
    assert.equal(await arc.count(),0);
    assert.equal(await checkIn.count(),0);
    await dial('fast').waitFor();
    assert.equal(await fasting.getAttribute('aria-pressed'), 'true');
    assert.notEqual(await dial('fast').getAttribute('data-state'), 'milestone');
    assert.match(await summary.innerText(), /2:28\s*AM\s*CT.*tomorrow/i, 'The next target follows the new meal across midnight');
    await steady.click();
    await dial('cal').waitFor();
    assert.equal(await steady.getAttribute('aria-pressed'), 'true');
    assert.equal(await fasting.getAttribute('aria-pressed'), 'false');
    assert.match(await page.locator('.nx-md-face .nx-big').innerText(), /95/);
    await openDetails();
    await verifyLayout('steady');
    if (withBurn) {
      await rhythm.getByText(/estimated deficit/i).first().waitFor();
      await fasting.click();
      await phase('tracking');
      await scenario('pending');
      await summary.filter({ hasText: /review the food log/i }).waitFor();
      await phase('paused');
      assert.doesNotMatch(await summary.innerText(), /estimated deficit|goal reached/i);
      assert.equal(await page.locator('.nx-rhythm-stars').count(), 0);
      await scenario('stale');
      await summary.filter({ hasText: /paused after 24/i }).waitFor();
      await phase('paused');
      assert.equal(await page.locator('.nx-md-ring.is-fast[data-state="milestone"]').count(), 0);
      assert.equal(await arc.count(),0);
      assert.equal(await checkIn.count(),0);
      await verifyLayout('paused');
      if (width===390) {
        // A saved 18h target should be visible without enabling the editor on this phone.
        await page.evaluate(()=>sessionStorage.setItem('synthetic-remote-plan',JSON.stringify({days:['mon'],cutoff:'19:00',hours:18})));
        await scenario('snack');
        await phase('tracking');
        await dial('fast').waitFor();
        await summary.filter({hasText:/4:28\s*AM/}).waitFor();
        await steady.click();
        await phase('steady');
        await page.reload();
        await dial('cal').waitFor();
        assert.equal(await steady.getAttribute('aria-pressed'),'true');
      }
    } else {
      assert.doesNotMatch(await rhythm.innerText(), /estimated deficit/i);
      await mode('Estimate daily burn').click();
      const settings = page.locator('.cc-nutrition-settings[open]');
      await settings.locator('summary').filter({ hasText: 'Targets & estimates' }).waitFor();
      await settings.getByLabel(/Estimated daily expenditure/).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('tab'), 'snap');
    }
    console.log(`PASS ${engine} ${width}×${height} ${scheme} · fasting milestone, snack reset, ${withBurn ? 'estimated deficit and stale log' : 'daily burn setup'}`);
  } finally {
    await page.close();
  }
}

let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await (engine === 'webkit' ? webkit : chromium).launch();
  await run(browser, base, 384, 752, 'dark', false);
  await run(browser, base, 390, 844, 'light', true);
  await run(browser, base, 320, 668, 'dark', true);
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
