// Exercise the real account Today dial and Food summary with synthetic account records.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-calorie-coverage-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  optimizeDeps: { entries: ['tests/a55-experience-preview.html'] },
  plugins: [{ name: 'synthetic-calories', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/a55-experience-preview.html';
      next();
    });
  } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const browser = await chromium.launch();
try {
  for (const [scenario, value, todayDetail, foodDetail] of [
    ['empty', null, 'No calorie total yet', 'No meals logged yet today'],
    ['photo', null, '1 saved photo hasn’t been counted', '1 saved photo hasn’t been counted'],
    ['missing', null, 'Calories unavailable for logged meals', 'Calories unavailable for logged meals'],
    ['zero', '0', '2,000 left', '2,000 left'],
    ['mixed', '320', 'Partial calorie total', 'Partial calorie total'],
    ['known-pending', '320', '1 saved photo hasn’t been counted', '1 saved photo hasn’t been counted'],
  ]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
    await context.route('**/*', r => r.request().url().startsWith(origin) || r.request().url().startsWith('data:') ||
      r.request().url().startsWith('blob:') ? r.continue() : r.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.clock.setFixedTime(new Date('2026-12-05T21:30:00Z'));
    const open = tab => page.goto(origin + '/cupcake/account?tab=' + tab + '&calorieCase=' + scenario, {timeout:60000});
    await open('feed');
    const dial = page.locator('.nx-md');
    const cal = dial.getByRole('tab', { name: /Calories/ });
    if (value === null) {
      const missing = page.locator('.nx-md-unavailable');
      await missing.locator('summary').click();
      await missing.getByRole('region', { name: 'Calories', exact: true }).getByText(todayDetail, { exact: false }).waitFor();
      assert.equal(await cal.count(), 0, scenario);
    } else {
      await cal.getByText(value, { exact: true }).waitFor();
      await cal.click();
      await dial.locator('.nx-md-detail').filter({ hasText: todayDetail }).waitFor();
    }
    if (scenario !== 'zero') assert.doesNotMatch(await dial.innerText(), /[\d,]+ (left|over) ·|Left today|Over today/, scenario);
    if (scenario === 'missing') assert.equal(await page.getByRole('heading', { name: 'Intake', exact: true }).count(), 0);
    if (scenario === 'zero') {
      await page.evaluate(() => {
        window.a55Fixture.failFood = true;
        window.dispatchEvent(new CustomEvent('cupcake-account-data-changed', {detail:'food'}));
      });
      await page.locator('.nx-food-retry').getByText('Retry food log').waitFor();
      await dial.locator('.nx-md-detail').filter({hasText:'Partial calorie total'}).waitFor();
      assert.doesNotMatch(await dial.innerText(), /[\d,]+ left/);
      assert.match(await dial.locator('.nx-md-face').getAttribute('aria-label'), /partial total/i);
      await page.evaluate(() => { window.a55Fixture.failFood = false; });
      const retry = page.getByRole('button', {name: 'Retry food log'});
      assert.ok(await retry.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
      }), 'A saved-meal preview must not cover the food retry button');
      await retry.click();
      await dial.locator('.nx-md-detail').filter({hasText:todayDetail}).waitFor();
    }
    await open('snap');
    const hero = page.getByRole('region', { name: 'Food summary', exact: true });
    await hero.locator('.nx-food-hero-sub').filter({ hasText: foodDetail }).waitFor();
    assert.equal(await hero.locator('.nx-food-hero-num').textContent(), value === null ? '—' : value + 'kcal', scenario);
    if (scenario !== 'zero') assert.doesNotMatch(await hero.innerText(), /[\d,]+ (left|over) ·|Est\. [\d,]+ kcal (deficit|surplus)/, scenario);
    await context.close();
  }
  console.log('PASS Today and Food distinguish an empty day, uncounted photo, unknown estimate, measured zero, and mixed or pending totals.');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
