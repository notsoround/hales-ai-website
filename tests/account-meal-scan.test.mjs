// Drive the account photo component with a synthetic upload, worker and readback only.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-meal-scan-'));
const server = await createServer({
  cacheDir, envDir: false, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  plugins: [{ name: 'synthetic-meal-scan', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-photo-meal-preview.html';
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
  await page.goto(base + '/cupcake/account?count=0&detail' + (reduce ? '&light' : ''));
  const file = page.getByLabel('Choose meal photo file');
  await file.waitFor({ state: 'attached' });
  const image = await page.evaluate(() => {
    const fixture = window.photoFixture;
    fixture.mode = 'holdUpload';
    // The shared fixture ordinarily completes on the first poll. Insert a single running poll.
    const request = window.fetch;
    let queued;
    window.fetch = async (input, init) => {
      if (queued && init?.body && JSON.parse(init.body).action === 'food_photo_status') {
        const row = queued;
        queued = undefined;
        return Response.json({ ...row, request: { ...row.request, status: 'running' } });
      }
      const response = await request(input, init);
      if (String(input).endsWith('/food/photo/analyze')) queued = await response.clone().json();
      return response;
    };
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 320;
    const c = canvas.getContext('2d');
    c.fillStyle = '#613847'; c.fillRect(0, 0, 480, 320);
    c.fillStyle = '#ead9b8'; c.beginPath(); c.arc(240, 160, 145, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ec7556'; c.fillRect(160, 110, 160, 90);
    return canvas.toDataURL().split(',')[1];
  });
  await file.setInputFiles({ name: 'plate.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  const scan = page.locator('.cc-meal-scan');
  const stage = async (phase, text) => {
    const current = page.locator('.cc-meal-scan[data-phase="' + phase + '"]');
    await current.waitFor();
    assert.match(await current.getByRole('status').innerText(), text);
    assert.equal(await current.locator('[data-state=active]').count(), 1);
    assert.equal(await current.getByAltText('Selected meal photo').count(), 1);
    assert.ok(await current.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1;
    }));
    assert.doesNotMatch(await current.innerText(), /%|kcal|meal saved/i);
    assert.equal(await page.evaluate(() => window.photoFixture.savedCallbacks), 0);
  };
  await page.waitForFunction(() => window.photoFixture.held === 'upload');
  await stage('uploading', /Sending/);
  await page.evaluate(() => { window.photoFixture.mode = 'holdGet'; window.photoFixture.release(); });
  await stage('queued', /Waiting to estimate/);
  await stage('running', /Estimating your meal/);
  assert.equal(await scan.evaluate(el => el.getAnimations({ subtree: true }).length > 0), !reduce);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, browser.browserType().name() + '-' + viewport.width + '.png') });
  await page.waitForFunction(() => window.photoFixture.held === 'get');
  await stage('completed', /Checking your food log/);
  await page.evaluate(() => window.photoFixture.release());
  await page.waitForFunction(() => window.photoFixture.savedCallbacks === 1);
  assert.equal(await scan.count(), 0);
  assert.equal(await page.evaluate(() => window.photoFixture.requests.filter(row => row.route.endsWith('/food/photo/analyze')).length), 1);
  // Terminal outcomes must hand control to the existing recovery UI.
  await page.goto(base + '/cupcake/account?count=0');
  await file.waitFor({ state: 'attached' });
  await page.evaluate(mode => { window.photoFixture.mode = mode; }, reduce ? 'uncertain' : 'failed');
  await file.setInputFiles({ name: 'next.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  await page.getByRole('status').filter({ hasText: reduce ? /outcome is uncertain/ : /No calories added/ }).waitFor();
  assert.equal(await scan.count(), 0);
  assert.equal(await page.evaluate(() => window.photoFixture.savedCallbacks), 0);
  assert.deepEqual(errors, []);
  await page.close();
}

try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      await Promise.all([run(browser, false), run(browser, true)]);
      console.log('PASS', engine.name(), 'one upload, real request states, gated readback, narrow screens and reduced motion.');
    } finally { await browser.close(); }
  }
} finally { await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
