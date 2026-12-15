// Real account UI with an isolated fixture. Never access bank, account or photo services.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-bank-layout-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'bank-layout-fixture', configureServer(vite) {
    vite.middlewares.use((request, _response, next) => {
      if (request.url?.split('?')[0] === '/cupcake/account') request.url = '/tests/account-receipt-navigation-preview.html';
      next();
    });
  } }],
});

async function visibleBeforeScrolling(control) {
  await control.waitFor();
  const stats = await control.evaluate(e => {
    const b = e.getBoundingClientRect();
    const dock = document.querySelector('.cc-account-nav')?.getBoundingClientRect().top || innerHeight;
    return {
      top: b.top, bottom: b.bottom, dock,
      fits: b.width > 0 && b.height >= 43 && b.left >= 0 && b.right <= innerWidth && b.bottom <= dock + 1 &&
        [b.top+3, b.top+b.height/2, b.bottom-3].every(y => e.contains(document.elementFromPoint(b.left + b.width/2,y))),
    };
  });
  assert.ok(stats.fits, JSON.stringify([await control.innerText(), stats]));
  return Math.round(stats.bottom);
}

try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const [engine, width, height, scheme] of [
    [chromium, 384, 752, 'dark'], [webkit, 320, 640, 'light'], [chromium, 1280, 800, 'light'],
  ]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width,height }, isMobile: width < 600,
        hasTouch: width < 600, serviceWorkers:'block', colorScheme:scheme, reducedMotion:'reduce' });
      page.setDefaultTimeout(8500);
      const errors = [], external = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.origin === base || ['data:', 'blob:'].includes(u.protocol)) return route.continue();
        external.push(u.origin);
        return route.abort();
      });
      await page.addInitScript(value => {
        localStorage.setItem('cupcake-account-scheme-v1',value);
        // Skip the unrelated audio draft import in the synthetic account.
        sessionStorage.setItem('synthetic-legacy-seeded','1');
      },scheme);
      const start = base + '/cupcake/account?tab=snap&view=receipts&reconcile=empty';
      const shot = async label => {
        if (process.env.CUPCAKE_LAYOUT_SHOTS) await page.screenshot({path:join(process.env.CUPCAKE_LAYOUT_SHOTS, label+'-'+width+'.png')});
      };
      await page.goto(start + '&receiptTab=bank');
      const bank = page.locator('.cc-bank-purchases:visible');
      const button = name => bank.getByRole('button', { name,exact:true });
      const row = bank.locator('.cc-bank-ledger-row').filter({hasText:'Marina Market'});
      await row.nth(1).waitFor({timeout:18000});
      assert.equal(await row.count(),2);
      assert.match(await row.first().innerText(),/Similar purchase/);
      assert.match(await row.nth(1).innerText(),/1042/);
      await shot('bank');
      await row.first().click();
      await button('Reconcile').waitFor();
      const dockY = await visibleBeforeScrolling(button('Reconcile'));
      await button('Reconcile').click();
      const search = button('Find a saved receipt');
      const add = bank.getByRole('link',{name:'Add a receipt'});
      await bank.getByText('No matching saved receipt found for this purchase.').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await shot('empty');
      const searchY = await visibleBeforeScrolling(search);
      const addY = await visibleBeforeScrolling(add);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
      await search.click();
      await bank.getByRole('searchbox').and(page.locator(':focus')).waitFor();
      await button('Back to purchase').click();
      await button('Reconcile').and(page.locator(':focus')).waitFor();
      await button('Reconcile').click();
      await add.click();
      await page.getByRole('button',{name:'Take receipt photo'}).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('receiptTab'),'uploads');
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms),[]);
      await page.goto(base + '/cupcake/account?tab=snap&view=receipts&transaction=synthetic-b-1042');
      await button('Reconcile').click();
      const suggestion = bank.getByRole('link',{name:/Marina Market/});
      await suggestion.waitFor();
      await shot('suggestion');
      await visibleBeforeScrolling(suggestion);
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms),[]);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log('PASS',engine.name(),width,scheme,{dockY,searchY,addY});
    } finally { await browser.close(); }
  }
} finally { await server.close(); rmSync(cacheDir,{recursive:true,force:true}); }
