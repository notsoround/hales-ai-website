// The two browser engines receive only a synthetic device. No real speech or mic.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(),'cupcake-interview-reader-'));

function mockDevice() {
  const synth = new EventTarget();
  synth.values = [
    {localService:false,lang:'en-US',default:true},
    {localService:true,lang:'de-DE'},
    {localService:'true',lang:'en-GB'},
  ];
  synth.getVoices = () => synth.values;
  synth.spoken = [];
  synth.cancels = 0;
  synth.speak = u => { synth.spoken.push(u); };
  synth.cancel = () => { synth.cancels++; };
  window.device = synth;
  Object.defineProperty(window,'speechSynthesis',{ value:location.search==='?unsupported'?undefined:synth });
  Object.defineProperty(window,'SpeechSynthesisUtterance',{ value:class {
    constructor(text) { this.text = text; }
  }});
}
const server = await createServer({
  configFile:false,cacheDir,server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}},
  plugins:[{name:'question-fixture',
    configureServer(vite) {
      vite.middlewares.use((req,res,next)=>{
        if (req.url?.split('?')[0]!=='/reader') return next();
        res.setHeader('Content-Type','text/html; charset=utf-8');
        res.end('<div id="demo"></div><script type="module" src="/src/main.tsx"></script>');
      });
    },
    load(id) {
      if (!id.endsWith('/src/main.tsx')) return;
      return [
        'import { createElement, StrictMode } from "react";',
        'import { createRoot } from "react-dom/client";',
        'import { ReadQuestion } from "./components/cupcake/onboarding/ReadQuestion";',
        'import { interviewQuestions } from "./components/cupcake/onboarding/interview";',
        'const root=createRoot(document.getElementById("demo"));',
        'window.draw=field=>root.render(createElement(StrictMode,null,field ? createElement(ReadQuestion,{question:interviewQuestions[field]||field}) : null));',
        'window.draw("goal");',
      ].join('\n');
    },
  }],
});
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch();
    try {
      const page=await browser.newPage({serviceWorkers:'block'});
      page.setDefaultTimeout(5000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin ? route.continue() : route.abort());
      await page.addInitScript(mockDevice);
      const open=async query=>{
        await page.goto(base+'reader'+query);
        await page.waitForFunction(()=>typeof window.draw==='function');
      };
      const start=page.getByRole('button',{name:'Read questions on this device'});
      const stop=page.getByRole('button',{name:'Stop reading questions'});
      const change=async field=>page.evaluate(key=>window.draw(key),field);
      const count=()=>page.evaluate(()=>window.device.spoken.length);
      const cancels=()=>page.evaluate(()=>window.device.cancels);
      const wait=async n=>page.waitForFunction(expected=>window.device.spoken.length===expected,n);
      const addLocal=()=>page.evaluate(()=>{
        window.device.values.push({localService:true,lang:'en-CA'});
        window.device.dispatchEvent(new Event('voiceschanged'));
      });
      await open('?unsupported');
      assert.equal(await page.locator('button').count(),0);
      await open('');
      assert.equal(await page.locator('button').count(),0);
      await addLocal();
      await start.waitFor();
      assert.equal(await count(),0);
      await start.click();
      await wait(1);
      assert.deepEqual(await page.evaluate(()=>window.device.spoken.map(u=>[u.text,u.lang,u.voice.localService])),
        [['What’s one thing you want to make easier?','en-CA',true]]);
      await change('height');
      await wait(2);
      assert.equal(await cancels(),1);
      await page.evaluate(()=>window.device.spoken[0].onerror());
      await stop.click();
      assert.equal(await cancels(),2);
      await change('activity');
      await start.click();await wait(3);
      await page.evaluate(()=>{
        Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await start.waitFor();
      assert.equal(await cancels(),3);
      await page.evaluate(()=>{
        delete document.visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
        window.device.dispatchEvent(new Event('voiceschanged'));
      });
      await change('goal');
      await start.click();await wait(4);
      await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
      await start.waitFor();
      assert.equal(await cancels(),4);
      await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
      await change('diet');
      await start.click();await wait(5);
      await change('Synthetic member answer');
      await stop.waitFor({state:'detached'});
      assert.equal(await cancels(),5);
      await change('age');
      await start.click();await wait(6);
      await page.evaluate(()=>{
        window.device.values.pop();
        window.device.dispatchEvent(new Event('voiceschanged'));
      });
      await stop.waitFor({state:'detached'});
      assert.equal(await cancels(),6);
      await addLocal();
      await start.waitFor();
      assert.equal(await count(),6);
      await start.click();await wait(7);
      await change(null);
      await stop.waitFor({state:'detached'});
      assert.equal(await cancels(),7);
      await change('goal');
      await start.waitFor();
      assert.equal(await count(),7);
      await start.click();await wait(8);
      await page.evaluate(()=>window.device.spoken[7].onend());
      await change('diet');await wait(9);
      assert.equal(await cancels(),7);
      await page.evaluate(()=>window.device.spoken[8].onerror());
      await start.waitFor();
      assert.equal(await cancels(),8);
      await page.evaluate(()=>{window.device.values.pop();});
      await start.click();
      await start.waitFor({state:'detached'});
      assert.equal(await count(),9);
      assert.ok(await page.evaluate(()=>window.device.spoken.every(u=>u.voice.localService===true&&u.lang==='en-CA'&&!u.text.includes('member'))));
      assert.deepEqual(errors,[]);
      console.log(engine.name(),'PASS static device prompts, opt-in and cleanup using synthetic speech');
    } finally {await browser.close();}
  }
} finally {
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
