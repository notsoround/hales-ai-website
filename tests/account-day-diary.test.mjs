// The actual signed-in Today route, simulated private account, no external traffic.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),
);
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-diary-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  optimizeDeps: { include: ['lucide-react', 'tesseract.js', '@mediapipe/tasks-vision'] },
  plugins: [{
    name: 'day-diary-fixture',
    configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        request.url = request.url?.replace(/^\/cupcake\/account(?=\?|$)/, '/tests/a55-experience-preview.html');
        next();
      });
    },
  }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const browser = await (process.env.TODAY_BROWSER === 'webkit' ? webkit : chromium).launch();
const today = '2026-12-05', yesterday = '2026-12-04';
const note = 'doc_' + '1'.repeat(32), prior = 'doc_' + '2'.repeat(32);
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function check(width, height, scheme, drink = false) {
  const context = await browser.newContext({
    viewport: { width, height }, colorScheme: scheme, timezoneId: 'America/Chicago', serviceWorkers: 'block',
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || ['data:', 'blob:'].includes(url.protocol) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  await page.clock.setFixedTime(new Date('2026-12-05T16:30:00Z'));
  await page.addInitScript(scheme => {
    Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:undefined});
    Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:undefined});
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    localStorage.setItem('cupcake-account-scheme-v1', scheme);
    localStorage.setItem('cupcake-account-v1:acc_synthetic_a:cupcake-today-guidance', 'off');
    window.syntheticVoiceServer = async (_owner, route) => {
      if (route === 'voice/config') return { status: 200, value: { ok: true, available: true, maxSeconds: 60, reservedMicros: 200000 } };
      if (route === 'voice/list') return { status: 200, value: { ok: true, sessions: [] } };
      throw Error('Unexpected voice dispatch ' + route);
    };
  }, scheme);
  await page.goto(origin + '/cupcake/account?tab=feed&breakfast' + (drink ? '&spokenDrink' : ''));
  await page.locator('.nx-last-meal').waitFor();
  if (drink) {
    const card = page.locator('.nx-last-meal');
    assert.equal(await card.locator('strong').innerText(), 'Lime sparkling water · 12 oz');
    assert.match(await card.textContent(), /0 kcal est/);
    assert.doesNotMatch(await card.textContent(), /quick note testing/i);
    assert.equal(await card.count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS extracted drink title and zero-calorie estimate at', width);
    return;
  }
  const diary = page.getByRole('region', { name: 'Daily diary', exact: true });
  assert.equal(await diary.isVisible(), false);
  assert.equal(await page.evaluate(() => window.a55Fixture.actions.includes('diary_day')), false, 'diary is lazy');
  await page.evaluate(({ today, yesterday, note, prior }) => {
    const original = window.syntheticReceiptNavigation;
    const mock = window.diaryFixture = { days: [], exercise: [], fail: false, posted: false };
    window.syntheticReceiptNavigation = (owner, body) => {
      if (body.action === 'outcome_list') {
        const quick = {id:'test-note', date:today, title:'Nap · 20 min', note:'I rested after lunch.', outcome:'unscored',
          source:{type:'owner-request',reference:'cupcake-quick-log:test-note'}};
        return {entries: mock.posted ? [quick,quick,{...quick,date:yesterday,title:'Other day'}] : []};
      }
      if (body.action === 'exercise_list') {
        mock.exercise.push([body.start, body.end]);
        const workout = {
          id: 'workout-synthetic', performedAt: today + 'T16:15:00Z', description: 'Short walk', minutes: 12, kcal: 20,
        };
        const outside = { ...workout, id: 'previous', performedAt: today + 'T05:59:00Z', description: 'Other day' };
        return { entries: mock.posted ? [workout, outside] : [] };
      }
      if (body.action !== 'diary_day') return original(owner, body);
      if (owner !== 'acc_synthetic_a') throw Error('Unexpected diary owner');
      mock.days.push(body.day);
      if (mock.fail) throw TypeError('Simulated inaccessible notes');
      const day = body.day;
      const entry = {
        id: day === today ? note : prior,
        title: day === today ? 'Call note · Pack a snack' : 'Call note · Pick up apples',
        createdAt: day + 'T15:45:00Z', sourceIds: ['doc_' + '3'.repeat(32)],
      };
      const followup = { ...entry, id: 'doc_' + '4'.repeat(32), title: 'Call note · 540 kcal confirmed', createdAt: today + 'T16:05:00Z' };
      return { day, notes: mock.posted ? [entry, followup] : [entry, { ...entry }], more: false };
    };
  }, { today, yesterday, note, prior });

  const link = id => diary.locator('a[href*="document=' + id + '"]');
  const meal = diary.getByText(/A saved meal with vegetables/i);
  const verifyRows = async () => {
    await link(note).waitFor();
    assert.equal(await link(note).count(), 1, 'repeated note ID appears once');
    assert.equal(await diary.getByText(/Pack a snack/).count(), 1);
    assert.equal(await meal.count(), 1, 'the meal is shown exactly once');
    assert.equal(await diary.getByText(/^540 kcal logged/).count(), 1, 'only logged food contributes calories');
    const url = new URL(await link(note).getAttribute('href'), origin);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, '/cupcake/account');
    assert.equal(url.searchParams.get('tab'), 'library');
    assert.equal(url.searchParams.get('document'), note);
    assert.ok(await diary.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'diary fits at ' + width);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  };

  const shot = async key => {
    if (process.env.TODAY_SCREENSHOTS) await page.screenshot({
      path: join(process.env.TODAY_SCREENSHOTS, 'diary-' + key + '-' + width + '.png'), animations: 'disabled',
    });
  };
  await page.evaluate(() => document.fonts.ready);
  await shot('closed');
  await button(page, 'Open diary').click();
  await diary.waitFor();
  await verifyRows();
  assert.deepEqual(await page.evaluate(() => window.diaryFixture.exercise.at(-1)),
    ['2026-12-05T06:00:00.000Z', '2026-12-06T06:00:00.000Z']);
  assert.equal(await diary.getByRole('listitem').count(), 2, 'one unique note and one meal');
  assert.ok(await button(diary, 'Next day').isDisabled(), 'no future days');
  await shot('open');

  await button(diary, 'Previous day').click();
  await link(prior).waitFor();
  assert.equal(await link(note).count(), 0);
  assert.equal(await meal.count(), 0, 'today’s breakfast is absent yesterday');
  assert.equal(await page.evaluate(() => window.diaryFixture.days.at(-1)), yesterday);
  await button(diary, 'Quick note').click();
  const editor = page.getByRole('dialog', {name:'Quick note',exact:true});
  await editor.getByLabel('Quick log text').fill('I had one scoop of whey for breakfast');
  assert.equal(await editor.locator('input[type="date"]').inputValue(), yesterday);
  await button(editor,'Cancel quick log').click();
  await editor.waitFor({state:'hidden'});
  await button(diary, 'Next day').click();
  await verifyRows();

  await page.evaluate(() => { window.diaryFixture.fail = true; });
  await button(diary, 'Refresh diary').click();
  await diary.getByText(/notes.*(unavailable|couldn.t|failed)|couldn.t.*notes/i).waitFor();
  assert.equal(await meal.count(), 1, 'meal remains visible if notes fail');
  await page.evaluate(() => { window.diaryFixture.fail = false; });
  await button(diary, 'Refresh diary').click();
  await verifyRows();
  assert.equal(await page.evaluate(() => window.diaryFixture.days.at(-1)), today);
  // A newly saved call note updates the open diary. Even a calorie figure in a note must never become additional food.
  await page.evaluate(async () => {
    window.diaryFixture.posted = true;
    (await import('/src/components/cupcake/dataChanges.ts')).notifyDataChanged('diary');
  });
  await diary.getByText('540 kcal confirmed').waitFor();
  await diary.getByText('Short walk').waitFor();
  await verifyRows();
  const rows = diary.getByRole('listitem');
  await diary.getByText('Nap · 20 min').click();
  await diary.getByText('I rested after lunch.').waitFor();
  assert.equal(await rows.count(), 5, 'two call notes, one quick note, one relevant workout and one meal');
  assert.match(await rows.first().innerText(), /Short walk/);
  assert.match(await rows.nth(3).innerText(), /saved meal/);
  assert.equal(await diary.getByText('Other day').count(), 0);
  await button(page, 'Close diary').click();
  await diary.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS diary with synthetic breakfast and call note, deduplication, date changes, account link and partial recovery at', width, scheme);
}

try {
  await check(320, 640, 'dark', true);
  await check(320, 640, 'dark');
  await check(390, 844, 'light');
} catch (error) {
  const page = browser.contexts().at(-1)?.pages().at(-1);
  if (page && !page.isClosed()) console.error((await page.locator('body').innerText()).slice(0, 1700));
  throw error;
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
