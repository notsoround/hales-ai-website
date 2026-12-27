// Isolated, account-scoped receipt fixture. No real receipt, AI or bank traffic.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-receipt-scan-'));
const server = await createServer({
  cacheDir, envDir: false, define: {
    'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"',
    'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY': '"true"',
  },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  plugins: [{ name: 'synthetic-receipt-scan', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url === '/cupcake/account') req.url = '/tests/account-receipt-flow-preview.html';
      next();
    });
  } }],
});
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;

async function run(browser, reduce) {
  const viewport = reduce ? { width: 320, height: 568 } : { width: 384, height: 752 };
  const page = await browser.newPage({ viewport, reducedMotion: reduce ? 'reduce' : 'no-preference', serviceWorkers: 'block' });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.goto(base + '/cupcake/account');
  const file = page.getByLabel('Choose receipt image');
  await file.waitFor({ state: 'attached' });
  const image = await page.evaluate(async () => {
    await import('/src/components/cupcake/studio.css');
    await import('/src/components/cupcake/design/tokens.css');
    await import('/src/components/cupcake/design/cupcake-theme.css');
    await import('/src/components/cupcake/pulse.css');
    await import('/src/components/cupcake/assistant-appearance.css');
    const app = document.querySelector('.cc-app');
    app.dataset.entry = 'account';
    const state = window.receiptFlowFixture;
    const request = window.fetch;
    let queued, firstLookup = true;
    const hold = stage => new Promise(resolve => {
      state.held = stage;
      state.release = () => { state.held = ''; resolve(); };
    });
    window.fetch = async (url, init) => {
      const body = JSON.parse(init?.body || '{}');
      if (body.action === 'receipt_read_status' && queued) {
        const row = queued;
        queued = undefined;
        return Response.json({ ...row, request: { ...row.request, status: 'running', dispatched: true } });
      }
      const response = await request(url, init);
      if (String(url).endsWith('/receipts/photo')) await hold('upload');
      if (body.action === 'receipt_read_start') queued = await response.clone().json();
      if (body.action === 'receipt_get' && state.startCount && firstLookup) {
        firstLookup = false;
        await hold('details');
        const row = await response.clone().json();
        return Response.json({ ...row, receipt: { ...row.receipt, id: 'wrong', merchant: 'Wrong merchant' } });
      }
      return response;
    };
    const c = document.createElement('canvas');
    c.width = 280; c.height = 500;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fffaf1'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#19181b'; ctx.font = '20px monospace';
    ctx.fillText('Synthetic Market', 30, 60);
    ctx.fillText('Total   $12.50', 30, 170);
    return c.toDataURL().split(',')[1];
  });
  await file.setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  const scan = page.locator('.cc-receipt-scan');
  async function stage(phase, expected) {
    const current = page.locator('.cc-receipt-scan[data-phase="' + phase + '"]');
    await current.waitFor();
    assert.match(await current.getByRole('status').innerText(), expected);
    assert.equal(await current.locator('[data-state="active"]').count(), 1);
    assert.ok(await current.getByAltText('Selected receipt photo').evaluate(img => img.complete && img.naturalWidth > 0));
    assert.ok(await current.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && box.top >= 0 && el.scrollWidth <= el.clientWidth + 1;
    }), phase + ' scanner fits phone');
    assert.equal(await page.evaluate(() => window.receiptFlowFixture.matchCount), 0);
    assert.equal(await page.locator('.cc-receipt-read-complete').count(), 0);
  }
  const release = () => page.evaluate(() => window.receiptFlowFixture.release());
  await page.waitForFunction(() => window.receiptFlowFixture.held === 'upload');
  await stage('uploading', /Saving/);
  await release();
  const grant = page.getByRole('dialog', { name: 'Read receipts' });
  await grant.waitFor();
  assert.equal(await page.locator('.cc-receipt-scan:visible').count(), 0);
  assert.equal(await page.evaluate(() => window.receiptFlowFixture.startCount), 0);
  await grant.getByRole('button', { name: 'Allow and read' }).click();
  await stage('queued', /Waiting/);
  await stage('running', /Reading your receipt/);
  assert.equal(await scan.evaluate(el => el.getAnimations({ subtree: true }).length > 0), !reduce);
  assert.equal(await scan.locator('.cc-meal-scan-beam').isVisible(), !reduce);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, browser.browserType().name() + '-' + viewport.width + '.png') });
  await page.waitForFunction(() => window.receiptFlowFixture.held === 'details');
  await stage('completed', /Checking the saved receipt/);
  await release();
  const reload = page.getByRole('button', { name: 'Reload details' });
  await reload.waitFor();
  assert.equal(await page.getByText('Wrong merchant').count(), 0);
  assert.equal(await scan.count(), 0);
  assert.equal(await page.evaluate(() => window.receiptFlowFixture.matchCount), 0);
  await reload.click();
  await page.getByRole('status').filter({ hasText: 'Receipt read.' }).waitFor();
  await page.getByRole('heading', { name: 'Synthetic Market' }).waitFor();
  await page.waitForFunction(() => window.receiptFlowFixture.matchCount === 1);
  assert.deepEqual(await page.evaluate(() => {
    const s = window.receiptFlowFixture;
    return [s.uploads, s.startCount, s.matchCount, s.confirmCount, s.actions.includes('receipt_read_retry')];
  }), [1, 1, 1, 0, false]);
  assert.deepEqual(errors, []);
  await page.close();
}

try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      await Promise.all([run(browser, false), run(browser, true)]);
      console.log('PASS', engine.name(), 'receipt upload, approval, queue, reading, failed verification and reload, one job, small screen and reduced motion.');
    } finally { await browser.close(); }
  }
} finally { await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
