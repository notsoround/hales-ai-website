// Local synthetic browser fixtures. Never touch a real account or provider.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-interaction-'));
let manual = false;
const server = await createServer({ cacheDir, envDir:false,
  plugins: [{ name:'synthetic-interactions', configureServer(v) { v.middlewares.use((req, _res, next) => {
    if(req.url?.split('?')[0] === '/cupcake/account') req.url=manual?'/tests/account-manual-meal-preview.html':'/tests/account-browser-preview.html';
    next();
  }); } }],
  define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  server:{ host:'127.0.0.1', port:0, hmr:false, fs:{allow:[process.cwd(), realpathSync('node_modules')]} } });
await server.listen();
const base='http://127.0.0.1:'+server.httpServer.address().port;
const failures=[];
try {
  for (const engine of [chromium,webkit]) {
    const browser=await engine.launch();
    try {
      for (const [width,height] of [[320,568],[384,752],[1280,820]]) {
        const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});
        page.setDefaultTimeout(6500);
        await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
        page.on('pageerror',err=>failures.push(err.message));
        await page.addInitScript(()=>{
          window.webkitSpeechRecognition=undefined; window.SpeechRecognition=undefined;
          sessionStorage.setItem('synthetic-legacy-seeded','1');
          localStorage.setItem('synthetic-account-server','acc_synthetic_a');
        });
        async function keyboard(h,top) {
          await page.evaluate(([h,top])=>{
            Object.defineProperties(window.visualViewport,{height:{configurable:true,value:h},offsetTop:{configurable:true,value:top}});
            window.visualViewport.dispatchEvent(new Event('resize'));
            window.visualViewport.dispatchEvent(new Event('scroll'));
          },[h,top]);
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        }
        async function check(name,panel,field){
          await panel.waitFor({state:'visible'});
          await field.focus();
          for(const [h,top] of [[288,64],[height,0]]) {
            await keyboard(h,top);
            const trouble=await panel.evaluate(el=>{
              const b=el.getBoundingClientRect(),v=window.visualViewport,f=document.activeElement.getBoundingClientRect();
              if (b.top<v.offsetTop-1 || b.bottom>v.offsetTop+v.height+1 || b.left< -1 || b.right>v.width+1 ||
                  el.scrollWidth>el.clientWidth+1 || !el.contains(document.activeElement) || f.top<b.top-1 || f.bottom>b.bottom+1)
                return [b.top,b.bottom,b.left,b.right,f.top,f.bottom,el.clientWidth,el.scrollWidth].map(Math.round);
            });
            if(trouble) failures.push([engine.name(),width,name,h,trouble]);
          }
          await page.keyboard.press('Escape');
          await panel.waitFor({state:'hidden'});
          assert.notEqual(await page.evaluate(()=>document.body.style.overflow),'hidden');
        }
        manual=true;
        await page.goto(base+'/cupcake/account',{timeout:60000});
        await page.getByRole('button',{name:'Manual entry',exact:true}).click();
        const meal=page.getByRole('dialog',{name:'Log a meal manually'});
        await check('manual meal',meal,meal.getByLabel('What did you eat?'));
        manual=false;
        await page.goto(base+'/cupcake/account?tab=feed',{timeout:60000});
        await page.locator('#cupcake-menu-button').click();
        await page.getByRole('button',{name:'Quick log',exact:true}).click();
        const quick=page.getByRole('dialog',{name:'Quick log',exact:true});
        await check('quick log',quick,quick.locator("textarea").first());
        await page.locator('.nx-weightline').first().click();
        const weight=page.getByRole('dialog',{name:'Log a weigh-in'});
        await check('weigh in',weight,weight.locator('input'));
        // Simulate a server commit followed by a lost response. The same tap twice
        // must issue one write, and retry must reach the same logical receipt.
        await page.evaluate(()=>{
          const entries=new Map();
          window.attempts=[];
          window.syntheticWeighIn=async body=>{
            window.attempts.push(body);
            const replayed=entries.has(body.requestId);
            entries.set(body.requestId,body);
            if(window.attempts.length===1)throw new TypeError('simulated lost reply');
            return {entry:{id:body.requestId},replayed};
          };
        });
        await page.locator('.nx-weightline').first().click();
        await weight.locator('input').fill('181.7');
        await weight.locator('form').evaluate(el=>{el.requestSubmit();el.requestSubmit()});
        await weight.getByRole('alert').waitFor();
        assert.equal(await page.evaluate(()=>window.attempts.length),1);
        await weight.getByRole('button',{name:'Save weight'}).click();
        await weight.waitFor({state:'hidden'});
        const attempts=await page.evaluate(()=>window.attempts);
        assert.equal(attempts.length,2);
        assert.deepEqual(attempts[0],attempts[1]);
        assert.equal(attempts[0].value,181.7);
        assert.ok(attempts[0].requestId);
        await page.locator('.nx-weightline').first().click();
        await weight.locator('input').fill('181.7');
        await weight.getByRole('button',{name:'Save weight'}).click();
        await weight.waitFor({state:'hidden'});
        assert.notEqual(await page.evaluate(()=>window.attempts[2].requestId),attempts[0].requestId);
        await page.close();
        console.log(engine.name(),width,'meal, log and weight checked');
      }
    } finally {await browser.close()}
  }
  assert.deepEqual(failures,[]);
  console.log('PASS synthetic sheet fit and dismiss with software keyboard bounds');
} finally {await server.close();rmSync(cacheDir,{recursive:true,force:true})}
