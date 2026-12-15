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


try {
  await server.listen();
  const base='http://127.0.0.1:'+server.httpServer.address().port;
  for (const [engine,width,height,scheme] of [[chromium,384,752,'dark'],[webkit,320,640,'light'],[chromium,1280,800,'light']]) {
    const browser=await engine.launch();
    try {
      const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',colorScheme:scheme, reducedMotion:'reduce'});
      page.setDefaultTimeout(12500);
      const errors=[];
      page.on('pageerror',err=>errors.push(err.message));
      await page.route('**/*',r=>{if (new URL(r.request().url()).origin===base) return r.continue();errors.push('unexpected network');return r.abort();});
      await page.addInitScript(value=>{
        sessionStorage.setItem('synthetic-legacy-seeded','1');
        localStorage.setItem('cupcake-account-scheme-v1',value);
      },scheme);
      await page.goto(base+'/cupcake/account?tab=snap&view=receipts');
      const area=page.locator('.cc-receipts:visible');
      const btn=name=>area.getByRole('button',{name,exact:typeof name==='string'});
      const seed=()=>page.evaluate(async()=>{
        const {receiptDraftStore}=await import('/src/components/cupcake/accountReceiptDraft.ts');
        const store=receiptDraftStore();
        for(let i=0;i<11;i++){
          const canvas=document.createElement('canvas');canvas.height=840;canvas.width=250;
          const x=canvas.getContext('2d'); x.fillStyle='white';x.fillRect(0,0,250,840);x.fillStyle='black';x.fillText('Synthetic '+i,22,35);
          await store.save({request_id:crypto.randomUUID(),image:canvas.toDataURL(),...(i%2?{localOnly:true}:{})});
        }
        const rows=await store.list();
        window.pendingSample=rows;
        sessionStorage.setItem('checkDraftKeys',JSON.stringify(rows.map(r=>[r.request_id,r.image,r.localOnly])));
      });
      const status=()=>page.evaluate(async()=>{
        const {receiptDraftStore}=await import('/src/components/cupcake/accountReceiptDraft.ts');
        const store=receiptDraftStore();
        const all=await store.snapshot();
        const unchanged=JSON.stringify(all.map(r=>[r.request_id,r.image,r.localOnly]))===sessionStorage.getItem('checkDraftKeys');
        return [await store.count(),all.length,unchanged,window.receiptNavFixture.confirms.length];
      });
      const shot=async label=>{if(process.env.CUPCAKE_LAYOUT_SHOTS) await page.screenshot({path:join(process.env.CUPCAKE_LAYOUT_SHOTS,label+'-'+width+'.png')});};
      await btn('Add receipt').waitFor();
      await seed();await page.reload();
      await btn(/Add receipt.*11 pending/).click();
      await area.getByText('Other pending receipt photos (10)').waitFor();
      assert.deepEqual(await status(),[11,11,true,0]);
      await btn('Archive all pending photos').click();
      await btn('Cancel').click();
      assert.deepEqual(await status(),[11,11,true,0]);
      await btn('Archive all pending photos').click();
      await btn('Archive 11 photos').click();
      await area.getByText('Archived photos (11)').waitFor();
      await page.reload();
      await btn('Add receipt').click();
      await area.getByText('Archived photos (11)').click();
      assert.deepEqual(await status(),[0,11,true,0]);
      const stale=await page.evaluate(async()=>{
        const {receiptDraftStore}=await import('/src/components/cupcake/accountReceiptDraft.ts');
        const store=receiptDraftStore(), latest=await store.snapshot();
        const before=JSON.parse(sessionStorage.getItem('checkDraftKeys'));
        const first={request_id:before[0][0],image:before[0][1]};
        const results=await Promise.allSettled([store.claimUpload(first),store.removeConfirmed(first),store.setArchived([first],true)]);
        return [latest.length,results.every(r=>r.status==='rejected')];
      });
      assert.deepEqual(stale,[11,true]);
      await btn('Restore photo 1').click();
      await area.getByText('Archived photos (10)').waitFor();
      assert.deepEqual(await status(),[1,11,true,0]);
      await btn('Archive photo').click();
      await area.getByText('Archived photos (11)').waitFor();
      await btn('Hide').click();
      await btn('Archive 1 from review').click();
      await btn('Cancel').click();
      await btn('Archive 1 from review').click();
      await btn('Archive 1').click();
      await btn(/^Archived *1/).waitFor();
      await btn(/^Matched *1/).click();
      await btn(/^Archived *1/).click();
      await page.evaluate(()=>window.scrollTo(0,0));
      await shot('archived');
      assert.equal(await area.locator('.cc-receipt-saved .cc-library-item').count(),1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await area.locator('.cc-receipt-saved .cc-library-item').first().click();
      await btn('Restore to Unmatched').click();
      await btn('Archive receipt').waitFor();
      await page.reload();
      await btn('Archive receipt').waitFor();
      assert.equal(await page.evaluate(()=>sessionStorage.getItem('synthetic-review-archive')),null);
      assert.deepEqual(await status(),[0,11,true,0]);
      assert.deepEqual(errors,[]);
      console.log('PASS',engine.name(),width,'11 archived, restore, original bytes, stale tab, account archive, no matches');
    } finally { await browser.close(); }
  }
} finally { await server.close();rmSync(cacheDir,{recursive:true,force:true}); }
