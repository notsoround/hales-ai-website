// Exercise the real main.tsx entry, including a failed module load and a slow session read.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-launch-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true });
let finishDownload, finishSession;
const slowDownload = new Promise(resolve => { finishDownload = resolve; });
let slowSession = new Promise(resolve => { finishSession = resolve; });

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => localStorage.setItem('cupcake-account-scheme-v1', 'light'));
  let failDownload = true, holdSession = true;
  const loaded = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      loaded.push(url.pathname);
      if (failDownload && url.pathname === '/src/pages/cupcake/sandbox/cupcakegpt/page.tsx') {
        await slowDownload;
        return route.abort();
      }
      return route.continue();
    }
    if (url.href === 'https://automate.hales.ai/api/account/session' && route.request().method() === 'GET') {
      if (holdSession) await slowSession;
      return route.fulfill({ status: 401, json: { ok: false, error: 'unauthorized' } }).catch(() => {});
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(origin + '/cupcake/account?assistant=matthieu&tab=snap', { waitUntil: 'domcontentloaded' });
  const launch = page.locator('[data-account-splash]');
  await launch.getByText('Opening Matthieu…').waitFor();
  assert.equal(await launch.getAttribute('data-scheme'), 'light');
  assert.equal(await launch.locator('img').getAttribute('src'), '/cupcake-setup/matthieu-coach.webp');
  assert.ok(!loaded.includes('/src/App.tsx'), 'Account start fetched the marketing router');
  finishDownload();
  await launch.getByText('Couldn’t open Matthieu').waitFor();
  failDownload = false;
  await launch.getByRole('button', { name: 'Reload app' }).click();
  await launch.getByText('Checking your sign-in…').waitFor();
  const retry = launch.getByRole('button', { name: 'Retry connection' });
  await retry.waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Email' }).count(), 0);
  holdSession = false;
  await retry.click();
  await page.getByRole('heading', { name: 'Sign in to Matthieu' }).waitFor();
  assert.equal(new URL(page.url()).search, '?assistant=matthieu&tab=snap');
  finishSession();
  const mascot = '/cupcake-mascot-v1-192.png';
  for (const [search, expected] of [
    ['?assistant=cupcake&tab=feed', '/cupcake-setup/cupcake-warmup-v1.webp'],
    ['?assistant=cupcake&art=jade&tab=feed', '/cupcake-setup/jade.webp'],
    ['?assistant=cupcake&art=mascot', mascot],
    ['?assistant=cupcake&art=../../bad', mascot],
    ['', mascot],
  ]) {
    // Hold the anonymous session lookup so even a cached build shows the public launch screen.
    const start = loaded.length;
    holdSession = true;
    slowSession = new Promise(resolve => { finishSession = resolve; });
    await page.goto(origin + '/cupcake/account' + search, { waitUntil: 'domcontentloaded' });
    await launch.getByText('Checking your sign-in…').waitFor();
    assert.equal(await launch.getAttribute('data-persona'), 'cupcake');
    const icon = launch.locator('img');
    assert.equal(await icon.getAttribute('src'), expected);
    const dimensions = await icon.evaluate(async image => {
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    });
    if (expected === mascot) assert.deepEqual(dimensions,[192,192]);
    else assert.ok(dimensions.every(d => d > 84));
    if (process.env.COACH_SCREENSHOTS && expected.includes('warmup')) {
      await page.screenshot({path:path.join(process.env.COACH_SCREENSHOTS,'launch-cupcake.png')});
    }
    holdSession = false;
    finishSession();
    await page.getByRole('heading', { name: 'Sign in to Cupcake' }).waitFor();
    assert.equal(await page.getByRole('img', { name: 'Cupcake', exact: true }).getAttribute('src'), mascot);
    const assets = loaded.slice(start);
    assert.ok(assets.includes(mascot));
    assert.ok(!assets.includes('/cupcake-app-192.png') && !assets.includes('/cupcake-avatar.jpg'));
  }
  assert.ok(!loaded.includes('/src/App.tsx'));
  console.log('PASS: direct account entry, both brands, light launch, module failure/reload, pending session retry and preserved destination');
} finally {
  finishDownload();
  finishSession();
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
