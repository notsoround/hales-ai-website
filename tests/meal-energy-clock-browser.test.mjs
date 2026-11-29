// Exercise the signed-in Food page through its normal route, with a fictional account only.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-meal-clock-'));
const server = await createServer({
  cacheDir, envDir: false, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'synthetic-food-route', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
});
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.install({ time: new Date('2026-11-12T20:00:00Z') });
  await page.addInitScript(() => {
    const owner = 'acc_synthetic_a';
    localStorage.setItem('synthetic-account-server', owner);
    const now = Date.now(), ago = minutes => new Date(now - minutes * 60000).toISOString();
    const meals = ['Lentil bowl', 'Pear and yogurt'].map((description, i) => ({
      id: 'meal_' + String(i + 1).padStart(32, '0'), description, source: 'account-photo-estimate',
      consumedAt: ago(i ? 30 : 90), accountLoggedAt: ago(i ? 30 : 90), logDestination: 'account-local',
      logState: 'logged', countedInTotals: true, imageStored: true, total: { calories: i ? 210 : 500 },
    }));
    const scale = { id: 'synthetic-weight', kind: 'measurement', weightLb: 176, measuredAt: ago(180), source: 'scale' };
    window.syntheticWalk = { steps: 0, reads: 0 };
    window.syntheticReceiptNavigation = (account, body) => {
      if (account !== owner) return;
      if (body.action === 'food_history') return { meals, total: 2, pendingCount: 0, undatedLoggedCount: 0 };
      if (body.action === 'food_get') return { meal: meals.find(m => m.id === body.mealId) };
      if (body.action === 'food_photo_thumbnail') {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 12;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = body.mealId === meals[0].id ? '#847950' : '#a6a95d';
        ctx.fillRect(0, 0, 12, 12);
        return { photo: { dataUrl: canvas.toDataURL('image/jpeg') } };
      }
      if (body.action === 'weight_list') return { latestMeasurement: scale, measurements: [scale], total: 1 };
      if (body.action === 'steps_list' && body.includeA55Intervals) {
        window.syntheticWalk.reads++;
        return { entries: [], a55Intervals: [{ start: ago(20), end: ago(5), steps: window.syntheticWalk.steps }] };
      }
    };
  });
  await page.goto(base + '/cupcake/account?tab=snap');
  await page.getByRole('region', { name: 'Food calendar' }).waitFor();
  const card = page.getByRole('region', { name: 'Meal energy clock' });
  assert.equal(await card.count(), 0);
  assert.equal(await page.evaluate(() => window.syntheticWalk.reads), 0);
  await page.evaluate(async () => (await import('/src/components/cupcake/labsFlags.ts')).writeLab('meal-energy-clock', true));
  await card.waitFor();
  const older = card.getByRole('button', { name: /Lentil bowl/ });
  const newer = card.getByRole('button', { name: /Pear and yogurt/ });
  await older.waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.cc-meal-clock-list img').length === 2);
  const balance = async row => Number((await row.innerText()).match(/([\d,]+) of [\d,]+ kcal/)[1].replaceAll(',', ''));
  await page.waitForFunction(() => !!document.querySelector('.cc-meal-clock-track') && window.syntheticWalk.reads > 0);
  const before = await balance(older);
  assert.equal(await balance(newer), 210);
  // The phone delivers a new reading. Advancing browser time lets the normal poll retrieve it.
  await page.evaluate(() => { window.syntheticWalk.steps = 1200; });
  await page.clock.fastForward(5 * 60000);
  await page.waitForFunction(() => window.syntheticWalk.reads >= 2);
  await page.waitForFunction(previous => {
    const label = document.querySelector('.cc-meal-clock-caption')?.textContent || '';
    return Number.parseInt(label) < previous - 15;
  }, before);
  assert.equal(await balance(newer), 210);
  await older.click();
  await page.getByRole('dialog').filter({ hasText: 'Lentil bowl' }).waitFor();
  console.log('Meal clock off by default, both thumbnails, automatic walking update, oldest-first balance and original meal drill-down passed.');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
