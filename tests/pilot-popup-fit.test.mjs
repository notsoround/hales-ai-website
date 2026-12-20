import { openAccountSettings } from './account-menu-navigation.mjs';
// Actual App/root, synthetic local fixtures only; no settings mutations or providers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-settings-usability-'));
const server = await createServer({ cacheDir, plugins: [{ name: 'actual-settings-root', configureServer(server) { server.middlewares.use((req, _res, next) => { const route = req.url?.split('?')[0]; if (route === '/cupcake/account') req.url = '/tests/account-browser-preview.html'; if (route === '/cupcake') req.url = '/tests/assistant-integration-preview.html'; next(); }); } }], define: { 'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY':'"true"', 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen(); const base = `http://127.0.0.1:${server.httpServer.address().port}`;
// Simulate the mobile keyboard and viewport pan without resizing layout.
const issues=[];
try {
  for (const engine of [chromium,webkit]) {
    const browser=await engine.launch();
    try {
      for (const [width,height] of [[384,696],[384,752],[320,568],[390,844]]) {
        const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});
        page.setDefaultTimeout(12000);
        await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
        await page.addInitScript(()=>{
          sessionStorage.setItem('synthetic-legacy-seeded','1');
          localStorage.setItem('synthetic-account-server','acc_synthetic_a');
        });
        await page.goto(base+'/cupcake/account');
        const resize=async (h,top)=> {
          await page.evaluate(([h,top])=>{
            Object.defineProperties(window.visualViewport,{height:{configurable:true,value:h},offsetTop:{configurable:true,value:top}});
            window.visualViewport.dispatchEvent(new Event('resize'));
            window.visualViewport.dispatchEvent(new Event('scroll'));
          },[h,top]);
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        };
        async function check(name,loc) {
          await loc.waitFor({state:'visible'});
          const broken=await loc.evaluate(el=>{
            const v=window.visualViewport, b=el.getBoundingClientRect();
            return b.y < v.offsetTop-1 || b.bottom > v.offsetTop+v.height+1 || b.left < -1 ||
              b.right>v.width+1 || el.scrollWidth>el.clientWidth+1
              ? [b.left,b.y,b.right,b.bottom,el.scrollWidth,el.clientWidth].map(Math.round) : null;
          });
          if(broken)issues.push([engine.name(),width,name,broken]);
        }
        const panel=await openAccountSettings(page);
        await check('settings',panel);
        const input=panel.getByLabel('Assistant name',{exact:true});
        await input.locator('xpath=ancestor::details[1]/summary').click();
        await input.focus();
        await resize(302,76);
        await check('settings with keyboard',panel);
        await check('focused name',input);
        await resize(height,0);
        await panel.locator('.cc-privacy-trigger').first().click();
        const privacy=page.getByRole('dialog',{name:'Cupcake privacy and deletion'});
        await check('privacy',privacy);
        await resize(302,44);
        await check('privacy, smaller viewport',privacy);
        await check('privacy close',privacy.getByRole('button',{name:'Done'}));
        await privacy.getByRole('button',{name:'Done'}).click();
        await resize(height,0);
        await panel.locator('.cc-settings-group > summary').filter({hasText:'AI sharing'}).click();
        await panel.getByRole('button',{name:'Review Talk and voice setup'}).click();
        const voice=page.getByRole('dialog',{name:'Talk and voice setup'});
        await check('talk',voice);
        await resize(302,54);
        await check('talk keyboard',voice);
        await check('talk accept',voice.getByRole('button',{name:'Allow for this tab'}));
        const decline=voice.getByRole('button',{name:'Keep off'});
        await check('talk decline',decline);
        await decline.click();
        await resize(height,0);
        await panel.getByRole('button',{name:'Close settings',exact:true}).click();
        await page.getByRole('button',{name:/^Notifications/}).first().click();
        const bell=page.locator('.nx-notif-panel');
        await check('notifications',bell);
        await resize(302,76);
        await check('notifications, smaller viewport',bell);
        await resize(height,0);
        await bell.getByRole('button',{name:'Close notifications'}).click();
        await page.close();
      }
    } finally {await browser.close();}
  }
  assert.deepEqual(issues,[]);
  console.log('PASS popup geometry');
} finally {await server.close();rmSync(cacheDir,{recursive:true,force:true});}
