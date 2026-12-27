// Synthetic Today step provenance at narrow mobile widths. Set STEPS_SCREENSHOTS to retain screenshots.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-step-caption-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  plugins: [{ name: 'synthetic-step-caption', configureServer(s) {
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
  browser = await (process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium).launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  // WebKit cannot seed the legacy IndexedDB audio draft in this fixture.
  if (browser.browserType() === webkit) await page.addInitScript(() => sessionStorage.setItem('synthetic-legacy-seeded', '1'));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date('2026-03-18T16:00:00Z'));
  // Allow Vite to compile the signed-in route on a cold cache. Keep UI action timeouts unchanged.
  await page.goto(base + '/cupcake/account?tab=feed', { timeout: 60000 });
  await page.getByLabel('Email', { exact: true }).fill('a@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('Synthetic password 123!');
  const devices = {
    date: '2026-03-18', count: 8218, source: 'ringconn', winningSource: 'ringconn', sourcesCount: 2,
    windowBasis: 'calendar_day', windowEnd: '2026-03-18T15:36:00Z', updatedAt: '2026-03-18T15:59:00Z',
    sources: [{source:'ringconn',count:8218}, {source:'galaxy_a55',count:8000}],
  };
  await page.evaluate(row => {
    const fallback = window.fetch;
    const identity = { account_id:'acc_synthetic_a', email:'a@example.invalid', name:'Synthetic A' };
    window.captionReading = row;
    window.fetch = (input, init) => {
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
      if (body.action !== 'steps_list') return fallback(input, init);
      const entries = body.start <= row.date && body.end >= row.date ? [window.captionReading] : [];
      return Promise.resolve(Response.json({ ok:true, identity, averageSource:'galaxy_a55', entries }));
    };
  }, devices);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const folder = process.env.STEPS_SCREENSHOTS;
  if (folder) mkdirSync(folder, { recursive:true });
  const tile = page.locator('.nx-steps-mini');
  const caption = tile.locator('.nx-steps-mini-copy > span');
  async function verify(kind, count, text) {
    await tile.getByText(count, {exact:true}).waitFor();
    assert.equal((await caption.innerText()).replaceAll('\u00a0', ' '), 'Goal reached · ' + text);
    assert.ok((await tile.getAttribute('aria-label')).includes(text));
    await page.evaluate(() => document.fonts.ready.then(() => true));
    for (const width of [320, 360, 384, 390]) {
      await page.setViewportSize({ width, height:752 });
      await tile.scrollIntoViewIfNeeded();
      const check = await caption.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = [...range.getClientRects()];
        const tile = el.closest('button').getBoundingClientRect();
        const clipped = lines.some(line => line.left < tile.left - 1 || line.right > tile.right + 1 ||
          line.top < tile.top - 1 || line.bottom > tile.bottom + 1);
        return { clipped, overflow:el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
          offscreen:tile.left < -1 || tile.right > window.innerWidth + 1, lines:lines.length };
      });
      const key = [browser.browserType().name(), width, kind].join('-');
      console.log(key, check);
      if (folder) {
        const opts = { animations:'disabled' };
        await page.locator('.nx-day-signals').screenshot({ ...opts, path:path.join(folder, key + '.png') });
        if (width === 320 || width === 384) await page.screenshot({ ...opts, path:path.join(folder, key + '-page.png') });
      }
      assert.equal(check.clipped || check.overflow || check.offscreen, false, key);
    }
  }
  await verify('pair', '8,218', 'RingConn · 24m ago · Higher of 2');
  await page.clock.setFixedTime(new Date('2026-03-18T16:00:05Z'));
  await page.evaluate(row => {
    window.captionReading = row;
    window.dispatchEvent(new Event('focus'));
  }, {
    ...devices, source:'owner-reported', winningSource:'owner-reported', windowBasis:'reported_day',
    updatedAt:'2026-03-18T16:00:05Z', count:8478, deviceSteps:8218, untrackedSteps:260, stepRevision:1,
    sourcesCount:3, sources:[{ source:'owner-reported',count:8478 }, ...devices.sources],
  });
  await verify('extra', '8,478', 'RingConn + entries · Device 24m ago');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
