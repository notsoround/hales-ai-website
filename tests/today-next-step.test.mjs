// Exercise the signed-in Today route using the shared A55 fixture and no real accounts or devices.
import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { checkDailyGoalDevices } from './daily-goal-devices.mjs';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const fixture = '/tests/a55-experience-preview.html';
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-today-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  optimizeDeps: { include: ['lucide-react', 'tesseract.js', '@mediapipe/tasks-vision'] },
  plugins: [{
    name: 'today-next-step-fixture',
    configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        const [path, query] = request.url?.split('?') ?? [];
        if (path === '/cupcake/account') request.url = query ? fixture + '?' + query : fixture;
        next();
      });
    },
  }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const { chromium, webkit } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),
);
const browser = await (process.env.TODAY_BROWSER === 'webkit' ? webkit : chromium).launch({ headless: true });
const nextStep = page => page.getByRole('region', { name: 'Next right step' });
const meter = page => page.getByRole('tablist', { name: 'Reading on the dial' });
const camera = page => page.getByRole('navigation').getByRole('button', { name: 'Camera and food log' });
const goalPrompt = scope => scope.getByRole('button', { name: 'Ready to pick a goal for today?' });
const goalPicker = page => page.getByRole('region', { name: 'Pick today’s goal' });
const score = page => page.getByRole('group', { name: 'Today’s commitment score' });
const reminder = page => page.getByRole('group', { name: 'Morning weigh-in reminder' });
async function showAppearance(page) {
  const dialog = await openAccountSettings(page);
  const group = dialog.locator('.cc-settings-group > summary').filter({ hasText: /^Appearance$/ });
  if (!await group.evaluate(element => element.parentElement.open)) await group.click();
  return dialog;
}
async function chooseCommitment(page, text) {
  await page.getByRole('button', { name: 'Pick a goal for today', exact:true }).click();
  await page.getByRole('textbox', { name: 'Custom commitment for today' }).fill(text);
  await page.locator('.nx-commit-form').getByRole('button', { name: 'Save', exact: true }).click();
}
async function openRecap(page) {
  await page.getByRole('button', { name: /^Notifications and recap/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Notifications and recap' });
  await dialog.getByRole('button', { name: 'Today’s recap' }).click();
  return dialog.getByRole('region', { name: 'Today’s recap', exact: true });
}
function assertFocus(element) { return element === document.activeElement; }

async function open({ width = 390, height = 800, scheme = 'dark', tab = 'feed', query = '', hour = 10, guidance = true, weighReminder = false, simplified = false, goalServer, goalSeed } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', colorScheme: scheme });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:' ? route.continue() : route.abort();
  });
  if (goalServer) await context.exposeBinding('syntheticGoalServer', (_source, owner, body) => goalServer(owner, body));
  if (goalSeed) await context.addInitScript(entries => {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, goalSeed);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date(`2026-12-05T${String(hour + 6).padStart(2, '0')}:30:00Z`));
  await page.addInitScript(({ scheme, guidance, weighReminder, simplified }) => {
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    localStorage.setItem('cupcake-account-scheme-v1', scheme);
    if (weighReminder) localStorage.setItem('cupcake-account-v1:acc_synthetic_a:cupcake-morning-weigh-reminder', 'on');
    if (simplified !== null) localStorage.setItem('cupcake-account-v1:acc_synthetic_a:cupcake-simple-today', simplified ? 'on' : 'off');
    if (!guidance) localStorage.setItem('cupcake-account-v1:acc_synthetic_a:cupcake-today-guidance', 'off');
    window.syntheticVoiceServer = async (_owner, route) => {
      if (route === 'voice/config') return { status: 200, value: { ok: true, available: true, maxSeconds: 60, reservedMicros: 200000 } };
      if (route === 'voice/list') return { status: 200, value: { ok: true, sessions: [] } };
      throw Error('Unexpected voice dispatch ' + route);
    };
  }, { scheme, guidance, weighReminder, simplified });
  await page.goto(origin + '/cupcake/account?tab=' + tab + '&breakfast' + query);
  return { context, page, errors };
}

try {
  // Real defaults, without a pre-seeded layout. Check position before any
  // auto-scrolling browser interaction can mask a hidden control.
  for (const [width, height, clock = false, pending = false] of [
    [320,640], [390,844], [320,640,true], [320,640,true,true], [384,751,true], [384,752,true], [384,752,true,true],
    [390,844,true], [1280,900],
  ]) {
    const {page, context, errors} = await open({width, height, simplified:null, query:pending ? '&calorieCase=known-pending' : ''});
    await page.locator('.nx-last-meal').waitFor({ timeout: 15000 });
    if (clock) {
      await page.locator('.cc-account-nav-notice').waitFor();
      // Exercise the opt-in clock with an actual timed balance. The basic
      // fixture has no expenditure estimate, so its summary is shorter.
      await page.evaluate(async () => {
        const feed = window.syntheticReceiptNavigation;
        window.syntheticReceiptNavigation = (owner, body) => body.action === 'food_settings_get'
          ? { settings: { calorieTarget: 2000, expenditureEstimate: 2200, effectiveFrom: '2026-01-01', versions: [] } }
          : feed(owner, body);
        (await import('/src/components/cupcake/labsFlags.ts')).writeLab('meal-energy-clock', true);
        (await import('/src/components/cupcake/dataChanges.ts')).notifyDataChanged('food');
      });
      await page.locator('.cc-dial-clock-disclosure summary').filter({hasText:/kcal/}).waitFor({timeout:7000});
      if (pending) await page.locator('.nx-photo-review').waitFor();
    } else {
      await page.locator('.nx-bell-preview').waitFor({timeout:15000});
    }
    await page.evaluate(() => document.fonts.ready);
    const goal = page.getByRole('button', {name:'Pick a goal for today', exact:true});
    await goal.waitFor();
    const assertTouchable = async (target, initial) => {
      const point = await target.evaluate(el => {
        const r = el.getBoundingClientRect();
        const nav = document.querySelector('.cc-account-nav').getBoundingClientRect();
        const limit = nav.width > nav.height && !el.closest('.cc-account-nav') ? nav.top : innerHeight;
        const x = r.x + r.width / 2;
        const reachable = [r.top + 2, r.y + r.height / 2, r.bottom - 2].every(y => el.contains(document.elementFromPoint(x, y)));
        return {name:el.className,scrollY,top:r.y,bottom:r.bottom,limit,reachable};
      });
      assert.ok((!initial || point.scrollY === 0) && point.top >= 0 && point.bottom <= point.limit + 0.5 && point.reachable,
        'unreachable control at ' + width + '×' + height + ' ' + JSON.stringify(point));
    };
    if (process.env.TODAY_SCREENSHOTS) await page.screenshot({path:join(process.env.TODAY_SCREENSHOTS, 'tap-' + width + (clock ? '-' + height : '') + (pending ? '-pending' : '') + '.png')});
    for (const target of [goal, page.locator('.nx-last-meal'), camera(page)]) await assertTouchable(target, true);
    if (clock) {
      const detail = await page.locator('.nx-md-detail').boundingBox();
      const drill = await page.locator('.nx-md-drill').boundingBox();
      assert.ok(detail.y + detail.height <= drill.y, 'meal status overlaps Details at ' + width + '×' + height);
      // Tap by coordinates, so a Playwright scroll cannot rescue clipped content.
      const box = await goal.boundingBox();
      await page.mouse.click(box.x + box.width/2, box.y + box.height/2);
      await page.locator('.nx-commit-tray').waitFor();
      const chips = await page.locator('.nx-commit-chip').all();
      assert.ok(chips.length);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      for (const chip of chips) await assertTouchable(chip, false);
      await assertTouchable(page.locator('.nx-commit-form input'), false);
      if (process.env.TODAY_SCREENSHOTS) await page.screenshot({path:join(process.env.TODAY_SCREENSHOTS, 'open-' + width + '-' + height + '.png')});
    } else {
      assert.equal(await page.getByRole('button', {name:'Try it'}).count(), 0);
      await page.getByRole('button', {name:'Dismiss message'}).click();
      await page.getByRole('button', {name:'More on Today'}).click();
      await nextStep(page).waitFor();
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { page, context, errors } = await open({width:320, height:640, guidance:false, hour:3, query:'&overnightScore'});
    page.setDefaultTimeout(9000);
    const shortcut = page.getByRole('button',{name:'Fasting progress, 50 out of 100. Open Clock'});
    await shortcut.waitFor();
    const bounds = await shortcut.boundingBox();
    assert.ok(bounds.y < 200 && bounds.height >= 44, 'Clock score is a tap target above the dial');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),320);
    if (process.env.TODAY_SCREENSHOTS) await page.screenshot({path:join(process.env.TODAY_SCREENSHOTS,'overnight-score.png')});
    await shortcut.click();
    const review = page.getByRole('region',{name:'Clock score',exact:true});
    await review.locator('.cc-period-ring').getByText('50',{exact:true}).waitFor();
    await review.getByText('Meal timing only',{exact:true}).waitFor();
    assert.equal(await review.getByText('8 h 0 m since last meal',{exact:true}).count(),0);
    const fasting=page.locator('.cc-time-reading-panel > summary').filter({hasText:/^Fasting/});
    await fasting.getByText('8 h 0 m',{exact:true}).waitFor();
    await review.locator('.cc-review-primary').click();
    await review.getByText('8 h 0 m since last meal',{exact:true}).waitFor();
    await review.getByRole('progressbar',{name:'Meal timing credit'}).waitFor();
    assert.equal(await review.getByText('All caught up').count(),0);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  await checkDailyGoalDevices(open);
  {
    const { page, context, errors } = await open({width: 320, guidance: false, query: '&mixedMacros'});
    page.setDefaultTimeout(9000);
    const layout = page.getByRole('dialog', { name: 'Customize Today' });
    const customize = page.getByRole('button', { name: 'Customize Today' });
    const mealCard = page.locator('.nx-last-meal');
    await mealCard.waitFor();
    assert.equal(await page.locator('.nx-md').getAttribute('data-tone'), 'cal');
    assert.deepEqual(await page.locator('.nx-nutrient b').allTextContents(), ['23 g', '—', '0 g']);
    assert.match(await page.locator('.nx-macro-heading').innerText(), /Partial/i);
    await mealCard.click();
    await page.getByRole('dialog', {name: 'Meal details'}).waitFor();
    await page.keyboard.press('Escape');
    await customize.click();
    assert.equal(await layout.getByRole('switch').count(), 6);
    for (const name of ['Latest meal & macros','Steps & weight','Spending','Trend charts']) {
      await layout.getByRole('switch', {name}).click();
    }
    await layout.getByRole('button', {name: 'Done'}).click();
    await page.reload();
    await meter(page).waitFor();
    assert.equal(await page.locator('.nx-nutrition,.nx-steps-mini,.nx-spend,.nx-charts').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('cupcake-account-v1:acc_synthetic_a:cupcake-today-meals')), 'off');
    assert.equal(await page.evaluate(() => localStorage.getItem('cupcake-today-meals')), null);
    await customize.click();
    await layout.getByRole('switch', { name: 'Latest meal & macros' }).click();
    await page.keyboard.press('Escape');
    await page.locator('.nx-day-totals').click();
    await page.getByRole('group', { name: 'Calendar scale' }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const {page, context, errors} = await open({query: '&twoCourses', guidance: false});
    const course = page.locator('.nx-last-meal');
    await course.getByText('Lime sorbet').waitFor({timeout: 9000});
    assert.match(await course.textContent(), /Latest course · 90 kcal/);
    await course.getByText('Meal · 2 courses · ≈630 kcal', { exact:true }).waitFor();
    assert.deepEqual(await page.locator('.nx-nutrient b').allTextContents(), ['23 g', '89 g', '17 g']);
    assert.match(await page.locator('.nx-macro-heading').innerText(), /Partial/i);
    await page.locator('.nx-md').getByText('1 meal logged', {exact:true}).waitFor({timeout: 5000});
    assert.deepEqual(errors, []);
    await context.close();
  }
  for (const [style, text, done] of [
    ['gentle', 'If it feels good', 'Nice work. That moment was yours.'],
    ['practical', 'Pick a two-minute route', 'Step complete for today.'],
    ['direct', 'Pick a walk or a stretch', 'Hell yes. You followed through.'],
  ]) {
    const {page, context, errors} = await open({query: '&coach=' + style, guidance: false});
    page.setDefaultTimeout(9000);
    const step = nextStep(page);
    await step.getByRole('button', { name: 'Try it' }).click();
    await step.getByText(text, {exact: false}).waitFor();
    await step.getByRole('button', {name: 'Mark done'}).click();
    await step.getByText(done, {exact: true}).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  for (const width of [320, 390, 1280]) {
    for (const scheme of ['dark', 'light']) {
      const { context, page, errors } = await open({ width, scheme, simplified: true });
      await page.getByRole('heading', { name: 'Breakfast logged.' }).waitFor({ timeout: 12000 }).catch(async error => {
        const view = await page.locator('body').innerText();
        throw new Error(`Today fixture did not load at ${width}px in ${scheme}: ${errors.join(', ')} ${view.slice(0, 500)}`, { cause: error });
      });
      assert.equal(await page.getByRole('group', { name: 'Today actions', exact: true }).count(), 0);
      assert.equal(await page.getByRole('region', { name: 'Set up your phone', exact: true }).count(), 0);
      await page.locator('#today-dashboard-details').waitFor({ state: 'hidden' });
      assert.equal(await nextStep(page).count(), 0, 'quick reset waits behind More instead of competing with the goal');
      await page.getByRole('button', {name:'Pick a goal for today', exact:true}).waitFor();
      assert.ok(await page.locator('.nx-last-meal').isVisible(), 'saved meal is immediately available');
      await page.evaluate(() => document.fonts.ready);
      await meter(page).getByRole('tab', {name:/^Calories/}).waitFor();
      const missing = page.locator('.nx-md-unavailable');
      for (const label of ['Calories', 'Fasting', 'Glucose', 'Sleep']) {
        const tab = meter(page).getByRole('tab', {name:new RegExp('^' + label)});
        if (await tab.count()) assert.equal(await tab.isVisible(), true);
        else {
          assert.equal(await missing.locator('section[aria-label="' + label + '"]').count(), 1, label + ' details remain accessible');
          assert.equal(await missing.getAttribute('open'), null);
        }
      }
      assert.ok((await meter(page).boundingBox()).y < 650, 'recorded readings appear near the top of Today');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      if (process.env.TODAY_SCREENSHOTS && width === 390) await page.screenshot({ path: join(process.env.TODAY_SCREENSHOTS, `today-${scheme}.png`) });
      const preview = page.locator('.nx-bell-preview');
      await preview.waitFor();
      const box = await preview.boundingBox(), bell = await page.locator('.nx-notif-btn').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, 'message fits viewport');
      assert.ok(box.x < bell.x + bell.width / 2 && box.x + box.width > bell.x + bell.width / 2, 'message points to bell');
      assert.ok(box.y >= bell.y + bell.height - 1, 'message is below bell');
      if (width === 390) {
        await preview.getByRole('button', { name: 'Dismiss message' }).click();
        await preview.waitFor({ state: 'detached' });
        await page.reload();
        await meter(page).waitFor();
        await page.waitForTimeout(850);
        assert.equal(await preview.count(), 0, 'dismissal survives a reload');
        await page.getByRole('button', { name: /^Notifications and recap/ }).click();
      }
      if (scheme === 'dark') {
        await goalPrompt(page).click();
        const picker = goalPicker(page);
        await picker.waitFor();
        assert.equal(await picker.getByRole('heading').evaluate(assertFocus), true);
        const ownerGoal = 'Walk 6,000 steps';
        await picker.getByRole('button', { name: ownerGoal, exact: true }).click();
        await page.locator('.nx-notif-panel').getByText('Today’s goal · ' + ownerGoal, { exact: true }).waitFor();
        assert.equal(await page.locator('.nx-commit-label').innerText(), ownerGoal);
        assert.equal(await goalPrompt(page).count(), 0);
        await page.reload();
        await meter(page).waitFor();
        await page.getByRole('button', { name: /^Notifications and recap/ }).click();
        await page.locator('.nx-notif-panel').getByText('Today’s goal · ' + ownerGoal, { exact: true }).waitFor();
      }
      await page.getByRole('button', { name: 'Review breakfast' }).click();
      const meal = page.getByRole('dialog', { name: 'Meal details' });
      await meal.getByText('Fiber', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await meal.waitFor({ state: 'hidden' });
      if (width === 390 && scheme === 'dark') {
        await camera(page).press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Camera', exact: true });
        await dialog.getByRole('button', { name: 'Choose from library' }).waitFor();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await camera(page).evaluate(assertFocus), true);
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  {
    const { context, page, errors } = await open({ tab: 'library' });
    const bell = page.getByRole('button', { name: /^Notifications and recap/ });
    await bell.waitFor();
    assert.equal(await page.locator('.nx-bell-preview').count(), 0, 'other pages stay quiet');
    await bell.click();
    await goalPrompt(page).press('Enter');
    const picker = goalPicker(page);
    await picker.getByRole('textbox').fill('Take a lunch break outside');
    await picker.getByRole('button', { name: 'Save', exact: true }).click();
    await page.locator('.nx-notif-panel').getByText('Today’s goal · Take a lunch break outside', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('tab'), 'library');
    await page.locator('.nx-notif-panel').getByRole('button', { name: 'Review breakfast' }).click();
    const details = page.getByRole('dialog', { name: 'Meal details' });
    await details.getByText('Fiber', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await details.waitFor({ state: 'hidden' });
    assert.equal(await bell.evaluate(assertFocus), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open({ query: '&emptyLog' });
    const preview = page.locator('.nx-bell-preview');
    await preview.getByRole('button', { name: 'Log breakfast' }).click();
    const cameraSheet = page.getByRole('dialog', { name: 'Camera', exact: true });
    await cameraSheet.waitFor();
    await page.evaluate(() => {
      window.a55Fixture.hasMeal = true;
      window.dispatchEvent(new CustomEvent('cupcake-account-data-changed', {detail:'food'}));
    });
    await page.waitForTimeout(850);
    assert.equal(await preview.count(), 0, 'the goal invitation waits until the camera closes');
    await page.keyboard.press('Escape');
    await cameraSheet.waitFor({ state: 'hidden' });
    await goalPrompt(preview).waitFor();
    await preview.getByRole('button', { name: 'Review breakfast' }).waitFor();
    await page.mouse.move(0, 0);
    await preview.waitFor({ state: 'detached', timeout: 16000 });
    await page.getByRole('button', { name: /^Notifications and recap/ }).click();
    await page.locator('.nx-notif-panel').getByRole('button', { name: 'Review breakfast' }).click();
    await page.getByRole('dialog', { name: 'Meal details' }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open({ tab: 'snap', query: '&emptyLog' });
    await page.getByText('No meals logged yet today', { exact: true }).waitFor();
    const preview = page.locator('.nx-bell-preview');
    await page.evaluate(async () => {
      window.a55Fixture.hasMeal = true;
      const { notifyMealLogged } = await import('/src/components/cupcake/dataChanges.ts');
      notifyMealLogged('another-meal');
    });
    await page.waitForTimeout(850);
    assert.equal(await preview.count(), 0, 'opening Food or updating another item does not prompt');
    await page.evaluate(async () => {
      const { notifyMealLogged } = await import('/src/components/cupcake/dataChanges.ts');
      notifyMealLogged('meal_' + '7'.repeat(32));
    });
    await goalPrompt(preview).click();
    await goalPicker(page).getByRole('button', {name: '10-minute reset', exact: true}).click();
    await page.locator('.nx-notif-panel').getByText('Today’s goal · 10-minute reset', {exact: true}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('tab'), 'snap');
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open({ query: '&shortSleep' });
    const step = nextStep(page);
    await step.getByText('Take a quiet minute').waitFor();
    await step.getByRole('button', { name: 'Try it' }).press('Enter');
    await step.getByText(/Your sleep log suggests a short night/).waitFor();
    await step.getByRole('button', { name: 'Try another' }).click();
    await step.getByText('Move for two minutes').waitFor();
    await step.getByText(/take an easy walk/).waitFor();
    await step.getByRole('button', { name: 'Mark done' }).click();
    await step.getByText(/Nice work/).waitFor();
    assert.equal(await step.getByRole('button', { name: 'Undo' }).evaluate(assertFocus), true);
    const saved = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.endsWith('cupcake-today-next-step')));
    assert.deepEqual(saved, [['cupcake-account-v1:acc_synthetic_a:cupcake-today-next-step', '2026-12-05:done']]);
    await page.reload();
    await step.getByText(/Nice work/).waitFor();
    await step.getByRole('button', { name: 'Undo' }).click();
    await step.getByRole('button', { name: 'Try it' }).click();
    await step.getByRole('button', { name: 'Skip today' }).click();
    await step.getByText('Skipped for today.').waitFor();
    await page.reload();
    await step.getByText('Skipped for today.').waitFor();
    await step.getByRole('button', { name: 'Show step' }).click();
    await step.getByRole('button', { name: 'Try it' }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open({ hour: 17, guidance: false });
    await nextStep(page).getByText('Move for two minutes').waitFor();
    await page.clock.setFixedTime(new Date('2026-12-06T02:30:00Z'));
    await page.reload();
    await nextStep(page).getByText('Notice one thing you did today').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Review breakfast' }).count(), 0);
    await camera(page).click();
    const dialog = page.getByRole('dialog', { name: 'Camera', exact: true });
    await dialog.getByRole('button', { name: 'Food log', exact: true }).click();
    assert.match(page.url(), /[?&]tab=snap(?:&|$)/);
    await page.getByRole('button', { name: 'Manual entry', exact: true }).click();
    await page.getByRole('dialog', { name: 'Log a meal manually' }).getByRole('textbox', { name: /What did you eat/ }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open();
    await nextStep(page).waitFor();
    await showAppearance(page);
    const stepSwitch = page.getByRole('switch', { name: 'Next right step', exact: true });
    const mealSwitch = page.getByRole('switch', { name: 'Today meal feedback', exact: true });
    const scoreSwitch = page.getByRole('switch', { name: 'Today scores', exact: true });
    await scoreSwitch.uncheck();
    assert.equal(await page.locator('.nx-today-score').count(),0);
    await scoreSwitch.check();
    await page.locator('.nx-today-score').waitFor({state:'attached'});
    await stepSwitch.uncheck();
    await nextStep(page).waitFor({ state: 'hidden' });
    assert.equal(await mealSwitch.isChecked(), true);
    assert.equal(await page.locator('.nx-today-head').getByRole('heading', { name: 'Breakfast logged.' }).count(), 0);
    await page.reload();
    await meter(page).waitFor();
    assert.equal(await nextStep(page).count(), 0);
    await page.getByRole('button', { name: /^Notifications and recap/ }).click();
    await page.locator('.nx-notif-panel').getByRole('button', { name: 'Review breakfast' }).waitFor();
    assert.equal(await goalPrompt(page).count(), 0, 'the next-step preference also controls bell suggestions');
    await page.keyboard.press('Escape');
    await showAppearance(page);
    assert.equal(await stepSwitch.isChecked(), false);
    assert.equal(await mealSwitch.isChecked(), true);
    await stepSwitch.check();
    assert.equal(await nextStep(page).count(), 1);
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open({ query: '&testedSteps' });
    await meter(page).waitFor();
    assert.equal(await score(page).count(), 0, 'The separate commitment score requires a measurable commitment');
    await chooseCommitment(page, 'Walk 1,000 steps');
    await score(page).getByText('500 of 1,000 steps today', { exact: true }).waitFor();
    await score(page).getByText('50%', { exact: true }).waitFor();
    const progress = score(page).getByRole('progressbar', { name: 'Step commitment progress' });
    assert.equal(await progress.getAttribute('value'), '500');
    assert.equal(await progress.getAttribute('max'), '1000');
    const ratio = await page.locator('.nx-steps-mini-arc').evaluate(arc =>
      1 - Number(arc.getAttribute('stroke-dashoffset')) / Number(arc.getAttribute('stroke-dasharray')));
    assert.equal(ratio, 0.5, 'steps ring follows today’s chosen step target');
    assert.equal(await reminder(page).count(), 0, 'morning reminder requires opt-in');

    const settings = await showAppearance(page);
    await settings.getByRole('switch', { name: 'Morning weigh-in reminder', exact: true }).check();
    await settings.getByRole('button', { name: 'Close settings', exact: true }).click();
    await reminder(page).getByRole('button', { name: 'Log weight', exact: true }).click();
    const weigh = page.getByRole('dialog', { name: 'Log a weigh-in', exact: true });
    await weigh.getByRole('button', { name: 'Close weigh-in', exact: true }).click();
    await reminder(page).getByRole('button', { name: 'Dismiss weigh-in reminder for today', exact: true }).click();
    await page.reload();
    await score(page).getByText('50%', { exact: true }).waitFor();
    assert.equal(await reminder(page).count(), 0, 'dismissal survives reload');
    assert.deepEqual(errors, []);
    await context.close();
  }

  for (const weight of [
    { query: '', expected: '0 of 1 point', wantsReminder: true, source: 'From weigh-ins logged today' },
    { query: '&weightReadFailure', expected: 'Pending', wantsReminder: false, source: 'Weigh-in history unavailable' },
    { query: '&appleWeighIn', expected: '1 of 1 point', wantsReminder: false, source: 'From weigh-ins logged today' },
    { query: '&appleWeighIn&futureWeight', expected: '0 of 1 point', wantsReminder: true, source: 'From weigh-ins logged today' },
    { query: '&weighedToday', expected: '1 of 1 point', wantsReminder: false, source: 'From weigh-ins logged today' },
  ]) {
    const { context, page, errors } = await open({ query: weight.query, weighReminder: true });
    await meter(page).waitFor();
    await chooseCommitment(page, 'Quick weigh-in');
    await score(page).getByText(weight.expected, { exact: true }).waitFor();
    await score(page).getByText(weight.source, { exact: true }).waitFor();
    assert.equal(await reminder(page).isVisible(), weight.wantsReminder);
    if (weight.query === '&appleWeighIn') {
      await page.getByRole('button',{name:/Weight 165.5 pounds, Apple Health/}).click();
      const sheet = page.getByRole('dialog',{name:'Log a weigh-in'});
      await sheet.getByText(/0.5 lb since Dec 4/).waitFor();
      await sheet.getByRole('button',{name:/history/i}).click();
      const history = page.locator('.cc-weight-history');
      await history.getByText('Apple Health · read-only').first().waitFor();
      assert.equal(await history.locator('svg circle').count(),1);
      await history.getByRole('button',{name:/Details/}).click();
      await page.getByText(/Update the original reading in its source app/).waitFor();
    }
    assert.deepEqual(errors, []);
    await context.close();
  }

  {
    const { context, page, errors } = await open({ hour: 14, weighReminder: true });
    await meter(page).waitFor();
    await chooseCommitment(page, 'Quick weigh-in');
    await score(page).getByText('0 of 1 point', { exact: true }).waitFor();
    assert.equal(await reminder(page).count(), 0, 'no reminder after noon Central');
    await page.getByRole('navigation').getByRole('button', { name: 'Clock', exact: true }).click();
    const recap = await openRecap(page);
    await recap.getByText('1 logged · 540 est. kcal', { exact: true }).waitFor();
    let dialog = page.getByRole('dialog', { name: 'Notifications and recap' });
    await dialog.getByText('Weight needs a check', { exact: true }).waitFor();
    await page.clock.setFixedTime(new Date('2026-12-06T16:30:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    dialog = page.getByRole('dialog', { name: 'Notifications and recap' });
    await dialog.getByRole('button', { name: 'Open Today', exact: true }).waitFor();
    assert.equal(await dialog.getByText('1 logged · 540 est. kcal', { exact: true }).count(), 0, 'yesterday’s snapshot cannot appear');
    await dialog.getByRole('button', { name: 'Log a weigh-in', exact: true }).click();
    const weigh = page.getByRole('dialog', { name: 'Log a weigh-in', exact: true });
    await weigh.waitFor();
    assert.match(page.url(), /tab=feed/);
    await weigh.getByRole('button', { name: 'Close weigh-in', exact: true }).click();
    assert.equal(await page.evaluate(() => window.accountFixture.micRequests), 0);
    assert.equal(await page.evaluate(() => window.accountFixture.requests.filter(call => call.route === 'voice/start').length), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log('PASS direct bell goal choices, goal persistence and preferences, bell preview, dismissal, expiry, saved meal and camera actions, Today readings and next step, 320–1280px light/dark layout, private meal details, known/unknown/completed score, 50% measured steps, morning reminder behavior, shared recap, and manual meal access.');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
