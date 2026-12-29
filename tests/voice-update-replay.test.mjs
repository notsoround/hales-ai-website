// Real update card with a fictional signed-in session and in-memory response ledger.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-replay-'));
const stubs = {
  './accountMode': 'export const ACCOUNT_SESSIONS=true,aiSharing={allowed:()=>!!window.allowMeals};',
  './accountSession': 'export const sessionSnapshot=()=>window.session,accountData=async()=>{if(window.local)throw Error();return window.drafts;};',
  './library': 'export const libraryRequest=async body=>window.save(body);',
  './labsFlags': 'export const readLab=()=>false;',
  './dataChanges': 'export const notifyDataChanged=()=>{};',
};
const server = await createServer({
  configFile:false, envDir:false, cacheDir, esbuild:{jsx:'automatic'},
  plugins:[{ name:'simulated-talk', enforce:'pre',
    resolveId(id, importer) {
      if(id==='/test-render.js')return '/test-render.js';
      if (importer?.endsWith('/VoiceUpdatesCard.tsx') && Object.hasOwn(stubs,id)) return '\0fake-'+id;
    },
    load(id){
      if (id==='/test-render.js')return "import {createElement} from 'react'; import {createRoot} from 'react-dom/client'; const root=createRoot(document.querySelector('#app'));export const mount=(component,props)=>root.render(createElement(component,props));";
      if (id.startsWith('\0fake-')) return stubs[id.slice(6)]; },
    configureServer(s) {
      s.middlewares.use((req,res,next)=>{
        if(req.url!=='/demo')return next();
        res.setHeader('Content-Type','text/html');
        res.end('<div id="app"></div>');
      });
    },
  }],
  optimizeDeps:{include:['react','react-dom/client','react/jsx-runtime','lucide-react']},
  server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}}
});
let browser;
try {
  await server.listen();
  const base = new URL(server.resolvedUrls.local[0]);
  for (const engine of [webkit,chromium]) {
    browser=await engine.launch();
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
    page.setDefaultTimeout(5000);
    await page.goto(base.href+'demo');
    const when='2026-05-12T03:00:00.000Z';
    await page.evaluate(async when=>{
      const m = await import('/src/components/cupcake/VoiceUpdatesCard.tsx');
      window.renderCard = await import('/test-render.js');
      window.session={identity:{account_id:'example-member'},generation:1};
      window.drafts={meals:[{description:'a peach'}],weightLb:156,
        outcomes:[{title:'My win is finishing my paper',outcome:'win',note:'My win is finishing my paper.'}]};
      window.writes=[];
      window.save=body=>{
        window.writes.push(body);
        if(window.changeAccount)window.session={identity:{account_id:'different'},generation:2};
        if(window.drop===body.action){window.drop=null;throw Error('Lost reply');}
        if(window.conflict)return {duplicate:true,matchesRequest:false};
        if(body.action==='food_manual_log'){
          const key=body.dedupeKey;
          const prior=window.meals?.get(key);
          if(window.meals&&!prior)window.meals.set(key,body);
          if(window.noReceipt)return {created:true};
          return {created:!prior,duplicate:!!prior,matchesRequest:!prior||JSON.stringify(body)===JSON.stringify(prior),
            meal:{id:'meal_example',countedInTotals:true,nutritionEstimateStatus:body.autoApplyEstimate?'pending':undefined,total:body.total}};
        }
        return {created:true};
      };
      window.mount=(key,sourceId='first',policy={})=>window.renderCard.mount(m.default,{key,sourceId,recordedAt:when,
        transcriptText:'You: I ate a peach. I weigh 156 lb. My win is finishing my paper.\nAssistant: I ate oatmeal.',...policy});
      window.mount(1);
    },when);
    const scan=()=>page.getByRole('button',{name:'Find updates to review'}).click();
    const rescan=()=>page.getByRole('button',{name:'Re-scan'}).click();
    const apply=n=>page.getByRole('button',{name:'Apply checked updates ('+n+')'}).click();
    const writes=()=>page.evaluate(()=>window.writes);
    const key=x=>x.requestId||x.id||x.dedupeKey;
    await scan();
    await page.evaluate(()=>{window.drop='weight_add';});
    await apply(3);
    await page.getByText('Lost reply').waitFor();
    const first=await writes();
    assert.equal(first.length,3);
    await rescan();
    await page.getByRole('button',{name:/^Apply checked/}).waitFor();
    assert.equal(await page.getByRole('checkbox',{disabled:true}).count(),2);
    await apply(1);
    assert.deepEqual((await writes())[3],first.find(x=>x.action==='weight_add'));
    assert.equal(first.find(x=>x.action==='weight_add').observedAt,when);
    assert.equal(first.find(x=>x.action==='food_manual_log').consumedAt,when);
    assert.equal(first.find(x=>x.action==='outcome_record').date,'2026-05-11');
    await page.evaluate(()=>window.mount(2));await scan();await apply(3);
    assert.deepEqual((await writes()).slice(-3),first);
    await page.evaluate(()=>window.mount(3,'other'));await scan();await apply(3);
    const prior=new Set(first.map(key));
    assert.ok((await writes()).slice(-3).every(x=>!prior.has(key(x))));
    await page.evaluate(()=>{window.local=true;window.mount(4);});await scan();await apply(3);
    assert.deepEqual((await writes()).slice(-3).map(key).sort(),[...prior].sort());
    await page.evaluate(()=>{window.local=false;window.conflict=true;window.mount(6,'conflict');});
    await scan();await apply(3);
    await page.getByText(/This meal was saved differently/).waitFor();
    await page.evaluate(()=>{window.conflict=false;window.session={identity:{account_id:'another-member'},generation:2};window.mount(7);});
    await scan();await apply(3);
    assert.ok((await writes()).slice(-3).every(x=>!prior.has(key(x))));
    // The verified worker already saved the meal, win and corrected set.
    // A fresh scan must offer only the remaining weight entry.
    await page.evaluate(()=>{
      window.drafts.exercises=[{description:'I did 12 pushups.'}];
      window.mount(8,'member',{suppressMeals:true,suppressWin:true,settledActivities:['pushups'],
        transcriptText:'You: I did 12 pushups. I ate a peach. I weigh 156 lb. My win is finishing my paper.'});
    });
    await scan();await apply(1);
    assert.deepEqual((await writes()).slice(-1).map(x=>x.action),['weight_add']);
    // A conversation is a draft. Make the portion editable, leave supplements
    // out of the meal and keep one save identity across retries and reopening.
    await page.setViewportSize({width:320,height:640});
    const startMeals=(await writes()).length;
    await page.evaluate(()=>{
      window.meals=new Map();window.allowMeals=true;
      window.drafts={meals:[{description:'a half scoop of plant protein and vitamins',calories:null}]};
      window.mount(10,'food-only',{transcriptText:'You: I had a half scoop of plant protein and vitamins.'});
    });
    const edit=page.getByRole('textbox',{name:'Food and portion'});
    await scan();
    await page.getByText(/Calories unknown · saving requests an estimate/).waitFor();
    await page.getByText('Edit food and portion').click();
    await edit.fill('   ');
    assert.equal(await page.getByRole('button',{name:/^Apply checked/}).isDisabled(),true);
    await edit.fill('a half scoop of plant protein');
    await rescan();
    await page.getByRole('button',{name:/^Apply checked/,disabled:false}).waitFor();
    assert.equal(await edit.inputValue(),'a half scoop of plant protein');
    assert.equal((await writes()).length,startMeals);
    await page.evaluate(()=>{window.noReceipt=true;});
    await apply(1);
    await page.getByText(/Meal save unconfirmed/).waitFor();
    assert.equal(await page.getByText('Logged',{exact:true}).count(),0);
    assert.equal(await page.getByText('Edit food and portion').count(),0);
    const meal=(await writes()).at(-1);
    assert.equal(meal.description,'a half scoop of plant protein');
    assert.deepEqual(meal.total,{});
    assert.equal(meal.consumedAt,when);
    assert.equal(meal.descriptionEstimateId,meal.dedupeKey);
    assert.equal(meal.autoApplyEstimate,true);
    await page.evaluate(()=>{window.noReceipt=false;});
    await apply(1);
    await page.getByText(/Calorie estimate pending/).waitFor();
    assert.deepEqual((await writes()).at(-1),meal);
    assert.equal(await page.evaluate(()=>window.meals.size),1);
    await rescan();
    await page.getByRole('checkbox',{disabled:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:/^Apply checked/}).count(),0);
    await page.evaluate(()=>{window.allowMeals=false;window.mount(11,'food-only',{transcriptText:'You: I had a half scoop of plant protein and vitamins.'});});
    await scan();
    await page.getByText(/Calories unknown · no estimate requested/).waitFor();
    await apply(1);
    await page.getByText(/This meal was saved differently/).waitFor();
    assert.equal((await writes()).at(-1).dedupeKey,meal.dedupeKey);
    assert.equal((await writes()).at(-1).autoApplyEstimate,undefined);
    assert.equal(await page.evaluate(()=>window.meals.size),1);
    await page.evaluate(()=>{window.meals=null;window.drafts={meals:[{description:'a peach'}],weightLb:156,
      outcomes:[{title:'My win is finishing my paper',outcome:'win',note:'My win is finishing my paper.'}]};});
    const before=(await writes()).length;
    await page.evaluate(()=>{delete window.drafts.exercises;window.local=false;window.changeAccount=true;window.mount(5,'switch');});
    await scan();await apply(3);await page.waitForTimeout(80);
    assert.equal((await writes()).length,before+1);
    console.log('PASS',engine.name(),'editable meal, pending estimate, one saved row, rescan, retry, re-open, other call, local fallback and account switch');
    await browser.close(); browser=undefined;
  }
} finally {await browser?.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
