// Full app roots with local synthetic transports. Never starts voice or recording.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-talk-fit-'));
const server = await createServer({ cacheDir, optimizeDeps: { include: ['lucide-react', 'tesseract.js', '@mediapipe/tasks-vision'] }, plugins: [{ name: 'local-voice-root', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html'; if (req.url?.split('?')[0] === '/cupcake') req.url = '/tests/assistant-integration-preview.html'; next(); }); } }], define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen();
const base = server.resolvedUrls.local[0], browser = await (process.env.PLAYWRIGHT_BROWSER==='webkit'?webkit:chromium).launch({ headless: true });
try {

  for(const mode of ['too-small','changed','unknown','retry','full','invalid']) {
    const context = await browser.newContext({viewport:{width:320,height:740}, serviceWorkers:'block'});
    await context.route('**/*', route=>new URL(route.request().url()).origin===new URL(base).origin ? route.continue() : route.abort());
    await context.addInitScript(mode=>{
      sessionStorage.setItem('synthetic-legacy-seeded','1');
      localStorage.setItem('synthetic-account-server','acc_synthetic_b');
      window.reads=0;
      window.syntheticVoiceServer=async (_owner,route)=>{
        if(route==='voice/list')return {status:200,value:{ok:true,sessions:[]}};
        if(route!=='voice/config')throw Error('Unexpected voice dispatch '+route);
        window.reads++;
        const fits=(mode==='changed' && window.reads===1)||(mode==='retry'&&window.retryNow===true);
        return {status:200,value:{ok:true,available:true,maxSeconds:60,reservedMicros:200000,
          audioFits:mode==='invalid'?'yes':fits,...(fits?{}:{audioError:mode==='unknown'?'account_budget_unavailable':'account_budget_exceeded'})}};
      };
    },mode);
    const page=await context.newPage();
    page.setDefaultTimeout(20000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    try {
      await page.goto(base+'cupcake/account'+(mode==='full'?'?tab=talk':''));
      const panel=page.locator(mode==='full'?'#cupcake-assistant':'#cupcake-live-call');
      if(mode!=='full'){
        const terms=page.locator('#cupcake-voice-terms');
        await terms.filter({hasText:mode==='changed'?/60s fits/:/Voice unavailable/}).waitFor({state:'attached'});
        await page.locator('.cc-account-nav [data-nav="talk"]').click();
      }
      if(mode!=='invalid')await panel.getByText(mode==='unknown'?/couldn’t confirm your voice allowance/:/won’t cover a 60-second call/).first().waitFor();
      if(mode==='retry'){
        await page.evaluate(()=>{window.retryNow=true;});
        await panel.getByRole('button',{name:'Check allowance',exact:true}).click();
        await panel.getByRole('button',{name:'Start conversation',exact:true}).waitFor();
      }
      if(mode==='too-small' && process.env.CUPCAKE_IPHONE_EVIDENCE)
        await page.screenshot({path:path.join(process.env.CUPCAKE_IPHONE_EVIDENCE,'talk-fallback.png'),animations:'disabled'});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true);
      await panel.getByRole('button',{name:'Type instead',exact:true}).click();
      await page.locator('#cupcake-assistant').getByRole('textbox',{name:/Message /}).first().waitFor();
      const state=await page.evaluate(()=>({mic:window.accountFixture.micRequests,
        voice:window.accountFixture.requests.filter(r=>r.route.startsWith('voice/')).map(r=>r.route),reads:window.reads}));
      assert.deepEqual(errors,[]);
      assert.equal(state.mic,0);
      assert.ok(state.voice.every(route=>['voice/config','voice/list'].includes(route)));
      if(mode==='changed'||mode==='retry')assert.ok(state.reads>=2);
      console.log('PASS Talk '+mode+' uses no microphone and can switch to typing');
    } catch(error) {
      console.error(mode,(await page.locator('body').innerText()).slice(-610));
      throw error;
    } finally {await context.close();}
  }
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
