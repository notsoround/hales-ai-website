import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-receipt-bank-'));
const server=await createServer({cacheDir,define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  plugins:[{name:'receipt-bank-freshness',configureServer(vite) { vite.middlewares.use((req,_res,next)=>{
    if(req.url?.split('?')[0]==='/cupcake/account')req.url='/tests/account-receipt-navigation-preview.html';
    next();
  }); }}],server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}}});
await server.listen();
const base='http://127.0.0.1:'+server.httpServer.address().port;
const {chromium,webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
try {
  for(const [engine,width,height] of [[chromium,384,752],[webkit,320,568]]){
    const browser=await engine.launch();
    try{
      const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block'});
      page.setDefaultTimeout(20000);
      const failures=[];page.on('pageerror',e=>failures.push(e.message));
      // WebKit does not support the unrelated legacy recorder's Blob seed.
      if (engine===webkit) await page.addInitScript(()=>sessionStorage.setItem('synthetic-legacy-seeded','1'));
      await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
      await page.goto(base+'/cupcake/account?tab=library&view=receipts&reconcile=timing');
      const deck=page.getByRole('region',{name:'Match receipts'});
      await deck.getByText('Awaiting bank update').waitFor().catch(async e=>{console.log(failures,(await page.locator('body').innerText()).slice(0,750)); throw e;});
      await deck.getByText(/Last bank import/).waitFor();
      await deck.getByRole('button',{name:'Open receipt'}).click();
      await page.getByText(/Reconcile links this receipt/).waitFor();
      await page.getByRole('button',{name:'Reconcile',exact:true}).click();
      await page.getByText('The charge may still be on its way').waitFor();
      assert.equal(await page.getByText('No matching purchase found').count(),0);
      const notice=page.locator('.cc-bank-timing:visible');
      await notice.getByText(/before this receipt was saved/).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true);
      if(process.env.TIMING_SHOTS)await notice.screenshot({path:path.join(process.env.TIMING_SHOTS,'notice-'+width+'.png')});
      await page.evaluate(()=>sessionStorage.setItem('later-import','1'));
      await page.getByRole('button',{name:'Refresh matches',exact:true}).click();
      await page.getByText('No matching purchase found',{exact:true}).waitFor();
      assert.equal(await notice.getByText(/before this receipt was saved/).count(),0);
      assert.deepEqual(failures,[]);
      console.log('PASS',engine.name(),width,'bank update replaced the delayed state');
    }finally{await browser.close();}
  }
}finally{await server.close();rmSync(cacheDir,{recursive:true,force:true});}
