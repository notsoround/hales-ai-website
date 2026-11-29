import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-capture-review-'));
const screens = process.env.CUPCAKE_REVIEW_SCREENSHOTS;
if (screens) mkdirSync(screens, { recursive: true });
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"' },
  plugins: [{ name: 'capture-review-preview', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-receipt-navigation-preview.html';
      next();
    });
  } }],
  server: { host:'127.0.0.1', port:0, hmr:false, fs:{ allow:[process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await chromium.launch();
try {
  for (const [name, width, height, scheme] of [['mobile',390,844,'dark'], ['desktop-light',1280,850,'light']]) {
    const page = await browser.newPage({viewport:{width,height},serviceWorkers:'block'});
    page.setDefaultTimeout(12000);
    await page.route('**/*', r => {
      const url = new URL(r.request().url());
      return url.origin === base || ['blob:','data:'].includes(url.protocol) ? r.continue() : r.abort();
    });
    await page.addInitScript(scheme => {
      localStorage.setItem('cupcake-account-scheme-v1', scheme);
      sessionStorage.setItem('synthetic-legacy-seeded','1');
    }, scheme);
    await page.goto(base + '/cupcake/account?tab=feed');
    const camera = page.locator('nav button[data-nav="snap"]');
    await camera.waitFor();
    await page.evaluate(async () => {
      const { receiptDraftStore } = await import('/src/components/cupcake/accountReceiptDraft.ts');
      await receiptDraftStore().save({request_id:'44444444-2222-4333-8444-555555555555',image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0ioAAAAASUVORK5CYII='});
      const saved = window.syntheticReceiptNavigation;
      window.syntheticReceiptNavigation = (owner,body) => body.action === 'food_review_list'
        ? { photos:[{mealId:'meal_'+'8'.repeat(32),description:'Garden vegetable soup',reviewable:true,resolution:null,createdAt:'2026-11-29T18:00:00Z'}] }
        : saved(owner,body);
    });
    await camera.click();
    await page.getByRole('dialog',{name:'Camera',exact:true}).getByRole('button',{name:'Capture review'}).click();
    const review = page.locator('.nx-food-review[open]');
    const receiptLink = review.getByRole('link',{name:/Review receipts.*1 saved receipt without a bank match/});
    await receiptLink.waitFor();
    await review.getByRole('button',{name:/Garden vegetable soup/}).waitFor();
    const resume = review.getByRole('link',{name:/Resume receipt upload.*1 pending on this device/});
    await resume.waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.ccScheme),scheme);
    await page.waitForFunction(() => { const box = document.querySelector('.nx-food-review[open] > summary').getBoundingClientRect(); return box.top >= 48 && box.top < innerHeight/2; });
    if (screens) await page.screenshot({path:path.join(screens,'capture-review-'+name+'.png'), animations:'disabled'});
    await resume.click();
    const pending = page.getByRole('region',{name:'Add a receipt'});
    await pending.getByAltText('Receipt photo waiting to save').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('receiptTab'),'uploads');
    await page.getByRole('button',{name:'Back to capture review'}).click();
    await receiptLink.click();
    const receipts = page.locator('.cc-receipts:visible');
    await receipts.getByRole('heading',{name:'Saved receipts',exact:true}).waitFor();
    await receipts.getByRole('button',{name:/Matched\s*1/i, exact:false}).filter({hasText:/^Matched/}).click();
    await receipts.getByRole('button',{name:/Harbor Bakery/}).click();
    await receipts.getByRole('link',{name:'Open matched bank purchase',exact:true}).click();
    await receipts.getByRole('heading',{name:'Bank purchase',exact:true}).waitFor();
    await receipts.getByRole('link',{name:'Open matched receipt',exact:true}).click();
    await receipts.getByText('Automatically matched to a bank purchase.',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.receiptNavFixture.confirms),[]);
    assert.equal(await page.evaluate(()=>window.accountFixture.requests.filter(r=>r.route==='receipts/photo'||r.route==='food/photo/analyze').length),0);
    console.log('PASS '+name+': Camera → Capture review → pending receipt and back; saved receipt → bank charge → same receipt, with no upload or match write.');
    await page.close();
  }
} finally { await browser.close(); await server.close(); rmSync(cacheDir,{recursive:true,force:true}); }
