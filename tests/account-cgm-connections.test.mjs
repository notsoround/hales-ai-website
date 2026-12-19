import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-cgm-connections-'));
const server = await createServer({
  cacheDir, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  plugins: [{
    name: 'synthetic-cgm-connections', enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/cupcake/account') req.url = '/tests/account-cgm-preview.html';
        next();
      });
    },
    transform(code, id) {
      if (!id.endsWith('/tests/account-cgm-preview.tsx')) return;
      // Keep Settings mounted across the synthetic account switch, independently of Today.
      return code + `
        import { ConnectionsHub } from '../src/components/cupcake/noir/ConnectionsHub';
        createRoot(document.body.appendChild(document.createElement('div'))).render(
          <ConnectionsHub choice="android" onChoice={()=>{}} openRequest={0} canInstall={false}
            onInstall={()=>{}} appleHealth={null} iphoneInstall={null} />
        );`;
    },
  }],
});
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const status = {
  available: false, reason: 'no_saved_reading', source: 'libre-cgm', basis: 'stored_sensor_observation',
  timestampBasis: 'saved_libre_log', originalProviderTimestampVerified: false, latest: null,
  freshness: 'unknown', ageMinutes: null, checkedAt: '2026-11-08T16:00:00.000Z', providerCheckedAt: null,
  sourceStatus: null, connected: true, manualReadingsIncluded: false, readOnly: true,
  coverage: 'Latest saved Libre observation only; not complete CGM history',
};
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(10000);
      await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      const calls = [];
      let release;
      const held = new Promise(resolve => { release = resolve; });
      await page.exposeFunction('syntheticCGMServer', async (owner, route, body) => {
        calls.push(owner);
        assert.equal(route, 'health/cgm/latest');
        assert.deepEqual(body, {});
        if (owner === 'B') await held;
        const cgm = owner === 'A' ? status : { ...status, reason: 'unsupported_account', connected: null };
        return { status: 200, value: { ok: true, cgm } };
      });
      await page.goto(base + '/cupcake/account');
      const row = page.getByText('Libre glucose sensor', { exact: true });
      await row.waitFor();
      await page.getByText('No saved CGM reading', { exact: true }).waitFor();
      await page.evaluate(() => window.cgmFixture.switchOwner('B'));
      await row.waitFor({ state: 'detached' });
      release();
      await page.waitForFunction(() => window.cgmFixture.completed.some(r => r.owner === 'B' && r.route === 'health/cgm/latest'));
      await page.getByText('Health Connect', { exact: true }).waitFor();
      assert.equal(await row.count(), 0);
      assert.deepEqual(calls, ['A', 'B']);
      assert.deepEqual(errors, []);
      assert.deepEqual(await page.evaluate(() => window.cgmFixture.blocked), []);
      console.log('PASS', engine.name(), 'Libre visibility follows verified support, resets on switch and adds no requests.');
    } finally { await browser.close(); }
  }
} finally { await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
