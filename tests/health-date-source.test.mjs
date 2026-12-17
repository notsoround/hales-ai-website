// Signed-in Today, Clock and Fitness with conflicting synthetic nights and two different dated commitments.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-health-dates-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  plugins: [{ name: 'synthetic-health-dates', configureServer(s) {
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
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(16000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date('2026-03-18T16:00:00Z'));
  // Allow Vite to compile the signed-in route on a cold cache. Keep UI action timeouts unchanged.
  await page.goto(base + '/cupcake/account?tab=feed', { timeout: 60000 });
  await page.getByLabel('Email', { exact: true }).fill('a@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('Synthetic password 123!');
  await page.evaluate(() => {
    const fallback = window.fetch;
    const answer = props => Promise.resolve(Response.json({
      ok: true, identity: { account_id: 'acc_synthetic_a', email: 'a@example.invalid', name: 'Synthetic A' }, ...props,
    }));
    const nights = {
      '2026-03-18': { status: 'recorded', source: 'health_connect', sessionMinutes: 383, asleepMinutes: null, reportedAt: '2026-03-18T15:15:00Z' },
      '2026-03-17': { status: 'recorded', source: 'ringconn', estimated: true, asleepMinutes: 408, reportedAt: '2026-03-17T13:00:00Z' },
      '2026-03-15': { status: 'recorded', source: 'google_sleep_api_phone', estimated: true, asleepMinutes: 352, reportedAt: '2026-03-15T14:00:00Z' },
    };
    window.fetch = (input, init) => {
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
      if (window.clockMeal && body.action === 'food_history') return answer({
        meals: [{ id: 'meal_' + '1'.repeat(32), description: 'Synthetic lunch', source: 'account-photo-estimate',
          consumedAt: '2026-03-18T15:00:00Z', accountLoggedAt: '2026-03-18T15:15:00Z', logDestination: 'account-local',
          logState: 'logged', countedInTotals: true, imageStored: false, total: { calories: 580, protein_g: 32 } }],
        total: 1, nextCursor: null, pendingCount: 0, undatedLoggedCount: 0,
      });
      if (body.action === 'daily_commitment_get') {
        const goal = { '2026-03-18': 'Walk 12,000 steps today', '2026-03-17': '6,000 steps' }[body.day];
        return answer({ day: body.day, revision: 1, commitment: goal ? {
          day: body.day, text: goal, done: body.day === '2026-03-17', updatedAt: Date.now(),
        } : null });
      }
      if (body.action === 'daily_recap') return answer({ recap: {
        date: body.date, timezone: 'America/Chicago', sleep: nights[body.date] || { status: 'no_record' },
      } });
      if (body.action === 'ringconn_night_list') return answer({ entries: [{
        night_id: '2026-03-17', captured_at: '2026-03-17T13:00:00Z',
        metrics: { sleep: { asleep_minutes: 408 } }, coverage: { all_reads_complete: true },
      }] });
      if (body.action === 'steps_list') return answer({ averageSource: 'galaxy_a55', entries: [
        { date: '2026-03-18', count: 8000 }, { date: '2026-03-17', count: 7000 }, { date: '2026-03-16', count: 4000 },
      ].map(day => ({ ...day, source: 'galaxy_a55', windowBasis: 'calendar_day' })) });
      return fallback(input, init);
    };
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' });
  await button('Sign in').click();
  await page.getByText('8,000 of 12,000 steps today', { exact: true }).waitFor();
  await page.locator('.nx-md-centre').getByText('Last night’s session').waitFor();
  await page.locator('.cc-last-night').getByText(/Health Connect/).waitFor({ state: 'attached' });
  assert.doesNotMatch(await page.locator('body').innerText(), /6 h 48 m|6h48m|Slept last night|8 h target/i);
  assert.doesNotMatch(await page.locator('.nx-steps-mini').getAttribute('aria-label'), /goal reached/i);
  await page.locator('.nx-md-drill').click();
  await button('Open sleep in fitness').click();
  const sync = page.getByRole('region', { name: 'Sleep sync' });
  await sync.getByText(/Health Connect/).waitFor();
  assert.match(await sync.innerText(), /Mar 18, 2026.*6 h 23 m.*session/is);
  const steps = page.getByRole('article', { name: 'Steps', exact: true });
  await steps.getByText(/12,000 goal \(66%\)/).waitFor();
  assert.equal(await steps.getByRole('progressbar').getAttribute('aria-valuemax'), '12000');
  assert.equal(await button(/Today, 8,000 steps/, steps).getAttribute('data-goal-met'), 'false');
  await button(/Tue, Mar 17, 7,000 steps/, steps).click();
  await steps.getByText('6,000 goal reached').waitFor();
  await button(/Mon, Mar 16, 4,000 steps/, steps).click();
  await steps.getByText(/8,000 goal \(50%\)/).waitFor();
  console.log('PASS Session-only stays unscored. Today and Fitness use the dated goal, including a manually completed goal and the default.');
  await page.evaluate(() => { window.clockMeal = true; });
  await page.setViewportSize({ width: 384, height: 752 });
  await page.locator('.cc-account-nav-notice').waitFor();
  const assertHistoryLanding = async history => {
    // Measure before any click or fill can silently scroll a buried control into view.
    const result = await history.evaluate(region => {
      const dock = document.querySelector('.cc-account-nav').getBoundingClientRect().top;
      const header = document.querySelector('.cc-top').getBoundingClientRect().bottom;
      const controls = [...region.querySelectorAll('button,input')].map(el => {
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return { top: box.top, bottom: box.bottom, visible: box.top >= header && box.bottom <= dock && el.contains(hit) };
      });
      return { dock, header, controls, focused: document.activeElement === region };
    });

    assert.equal(result.controls.length, 4);
    assert(result.controls.every(control => control.visible), 'Sleep controls and Fitness should clear the dock ' + JSON.stringify(result));
    assert(result.focused, 'The sleep history shortcut should focus the matching region');
  };
  for (const [day, expected] of [
    ['17', /6 h 48 m.*asleep.*RingConn estimate/is],
    ['16', /No sleep recorded for this date/i],
    ['15', /5 h 52 m.*asleep.*Phone estimate/is],
  ]) {
    if (day === '15') await page.setViewportSize({ width: 320, height: 640 });
    await button('Clock').click();
    const energy = page.getByRole('region', { name: 'Meal energy', exact: true });
    const toggle = energy.locator(':scope > details > summary').filter({ hasText: 'Synthetic lunch' });
    await toggle.click();
    await button(/Synthetic lunch/, energy).waitFor();
    await toggle.click();
    const summary = page.locator('.cc-time-reading-panel').filter({ hasText: 'Sleep' });
    await summary.locator('summary').click();
    assert.match(await summary.innerText(), /session.*6 h 23 m.*Health Connect/is);
    const history = page.getByRole('region', { name: 'Sleep history' });
    if (day === '16') {
      const sources = page.getByText('Sources and history', { exact: true });
      await sources.click();
      await history.waitFor();
      assert(await sources.evaluate(el => el === document.activeElement), 'Opening Sources alone should keep focus on its summary');
      await sources.click();
      await history.waitFor({ state: 'detached' });
    }
    await button('Sleep history').click();
    await history.getByText(/Health Connect/).waitFor();
    await assertHistoryLanding(history);
    if (day === '17') {
      await button('Previous sleep date', history).click();
      await history.getByText('RingConn estimate').waitFor();
      await button('Sleep history').click();
      await assertHistoryLanding(history);
    } else {
      await history.getByLabel('Sleep date', { exact: true }).fill('2026-03-' + day);
    }
    await history.getByText(expected.source.startsWith('No') ? /No sleep/ : /asleep/).waitFor();
    assert.match(await history.innerText(), expected);
    assert.equal(await history.getByLabel('Sleep date', { exact: true }).inputValue(), '2026-03-' + day);
    await button('Fitness', history).click();
    await sync.getByText(day === '16' ? /No sleep/ : /asleep/).first().waitFor();
    const text = await sync.innerText();
    assert.match(text, new RegExp('Mar ' + day + ', 2026', 'i'));
    assert.match(text, expected);
    if (day !== '17') assert.doesNotMatch(text, /RingConn|6 h 48 m/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    console.log('PASS Clock to Fitness preserved Mar ' + day + ' and its selected source or missing status.');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
