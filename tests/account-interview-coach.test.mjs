// Real first-visit and coach dialogs with a synthetic account. No external traffic.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),
);
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-interview-coach-'));
const modulePath = '/tests/virtual-interview-coach.tsx';
const fixture = `
  import { createRoot } from 'react-dom/client';
  import { FirstVisitSetup } from '/src/components/cupcake/FirstVisitSetup';
  import { sessionSnapshot, restoreSession } from '/src/components/cupcake/accountSession';
  import '/src/index.css';
  const identity = { account_id:'acc_synthetic_a', email:'a@example.invalid', name:'Synthetic' };
  const native = window.fetch.bind(window);
  let saved;
  window.requests = [];
  window.fetch = async (input, init) => {
    const url = new URL(typeof input==='string'?input:input.url||input, location.href);
    if (url.origin === location.origin) return native(input, init);
    const route = url.pathname.split('/api/account/')[1];
    const response = obj => Response.json({ok:true,identity,...obj});
    if (route==='session') return response({});
    if (new Headers(init?.headers).get('x-cupcake-account-context')!==identity.account_id) throw Error('Wrong account');
    const body=JSON.parse(String(init?.body||'{}'));
    window.requests.push({route,body});
    if (route==='voice/config') return response({available:false,maxSeconds:60,reservedMicros:200000});
    if (route==='voice/list') return response({sessions:[]});
    if (route==='data' && body.action==='intake_save') {
      if (body.expectedRevision!==(saved?.revision||0) || !body.confirmed) throw Error('Stale or unconfirmed save');
      saved={revision:body.expectedRevision+1,schemaVersion:1,status:body.status,answers:body.answers};
      return response({intake:saved});
    }
    if (route==='data' && body.action==='intake_get') return response({intake:saved});
    throw Error('Unexpected request');
  };
  async function mount(){
    await restoreSession();
    createRoot(document.getElementById('root')).render(<FirstVisitSetup generation={sessionSnapshot().generation}
      name="Synthetic" preset="cupcake" onDone={()=>{window.done=true;}}/>);
  }
  void mount();
`;
const server = await createServer({
  cacheDir,
  define: {'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"','import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY':'"true"'},
  plugins: [{
    name: 'interview-coach-fixture',
    resolveId(id) { if (id === modulePath) return join(process.cwd(), id); },
    load(id) { if (id === join(process.cwd(), modulePath)) return fixture; },
  }],
  server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}},
});
try {
  await server.listen();
  const base='http://127.0.0.1:'+server.httpServer.address().port;
  const html=await server.transformIndexHtml('/cupcake/account',
    '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body><div id="root"></div><script type="module" src="'+modulePath+'"></script></body></html>');
  for (const engine of [chromium,webkit]) {
    const browser=await engine.launch({headless:true});
    try {
      const page=await browser.newPage({isMobile:true,hasTouch:true,serviceWorkers:'block',
        viewport:engine===webkit?{width:320,height:640}:{width:390,height:844}});
      page.setDefaultTimeout(9000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',r=>{
        const url=new URL(r.request().url());
        if (url.origin!==base) return r.abort();
        if (url.pathname==='/cupcake/account') return r.fulfill({contentType:'text/html',body:html});
        return r.continue();
      });
      try {
        await page.goto(base+'/cupcake/account');
        const button=(where,name)=>where.getByRole('button',{name,exact:true});
        const writes=()=>page.evaluate(()=>window.requests.filter(r=>r.body.action==='intake_save').map(r=>r.body));
        await page.locator('.fv-interview').click();
        const trial=page.getByRole('dialog',{name:'Cupcake interview'});
        const tap=name=>button(trial,name).click();
        const entry=trial.locator('#iv-input');
        const answer=async value=>{await entry.fill(value);await entry.press('Enter');};
        for(const name of ['Full · Up to 14','Switch to tapping','Log my meals','Higher protein'])await tap(name);
        await answer('Some nuts');
        assert.equal(await entry.inputValue(),'Some nuts');
        assert.match(await trial.locator('#iv-feedback').innerText(),/Which foods exactly/);
        assert.equal(await entry.getAttribute('aria-describedby'),'iv-feedback');
        await answer('Peanuts');
        await tap('Direct');
        for(let i=0;i<3;i++)await tap('Skip this question');
        const units=trial.getByRole('group',{name:'Choose a weight unit'});
        await answer('170');
        assert.equal(await entry.inputValue(),'170');
        assert.equal(await units.getByRole('button').count(),2);
        assert.ok(await units.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1 && el.scrollWidth<=el.clientWidth+1));
        await answer('70 or 80');
        assert.equal(await units.count(),0);
        await answer('My target weight is 160');
        assert.equal(await units.count(),0);
        await answer('my password');
        assert.equal(await entry.inputValue(),'');
        await answer('seventy');
        await tap('70 kg');
        await tap('Lose');
        await answer('65');
        await tap('65 kg');
        await tap('Review or pause');
        const row=label=>trial.locator('.iv-edit').filter({hasText:label});
        assert.match(await row('Foods to avoid').innerText(),/Peanuts/);
        assert.match(await row('Current weight').innerText(),/70 kg/);
        await row('Target weight').click();
        await answer('80 kg');
        assert.equal(await entry.inputValue(),'80 kg');
        await tap('Keep previous answer');
        assert.match(await row('Target weight').innerText(),/65 kg/);
        await tap('Continue by tapping');
        assert.match(await trial.locator('h2').innerText(),/days a week/);
        assert.deepEqual(await writes(),[]);
        await tap('Close interview');
        await tap('Leave without saving');
        await trial.waitFor({state:'detached'});
        console.log(engine.name()+': interview retries, explicit units and backtracking passed');
        await button(page,'Challenge').click();
        await page.locator('.fv-interview').click();
        const interview=page.getByRole('dialog',{name:'Cupcake interview'});
        for (const name of ['Switch to tapping','Log my meals','Higher protein']) await button(interview,name).click();
        await interview.locator('#iv-input').fill('Peanuts');
        await button(interview,'Next').click();
        await button(interview,'Save my preferences').click();
        const note=page.locator('#fv-note'), opener=page.locator('.fv-coach-tone');
        await note.fill('I walked home today');
        const [original]=await writes();
        assert.deepEqual(original.answers.foodsToAvoid,['Peanuts']);
        assert.equal(original.answers.guided.engagementFor,undefined);
        assert.equal(original.answers.guided.engagement??'coach','coach');
        assert.match(await opener.innerText(),/Cupcake · Coach/);
        const chooser=page.getByRole('dialog',{name:'Guided setup'});
        const challenge=button(chooser,'Challenge');
        for (const action of ['Close setup','Save Cupcake as my coach']) {
          await opener.click();
          await chooser.getByText(/side of sass/).waitFor();
          assert.equal(await challenge.getAttribute('aria-pressed'),'false');
          await challenge.click();
          assert.equal((await writes()).length,1);
          await button(chooser,action).click();
          await chooser.waitFor({state:'detached'});
          assert.equal(await note.inputValue(),'I walked home today');
        }
        const saved=await writes();
        assert.equal(saved.length,2);
        assert.equal(saved[1].expectedRevision,1);
        assert.equal(saved[1].voiceSessionId,undefined);
        assert.deepEqual(saved[1].answers,{...original.answers,guided:{...original.answers.guided,engagement:'partner',engagementFor:'roxy'}});
        assert.match(await opener.innerText(),/Challenge/);
        assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1 && !window.done));
        assert.match(await page.locator('.fv-portrait img').getAttribute('src'),/cupcake-warmup-v1/);
        await opener.click();
        assert.equal(await challenge.getAttribute('aria-pressed'),'true');
        await button(chooser,'Back').click();
        await button(chooser,'Miles · Quiet confidence').click();
        await button(chooser,'Continue').click();
        assert.equal(await button(chooser,'Coach').getAttribute('aria-pressed'),'true');
        assert.equal(await button(chooser,'Challenge').getAttribute('aria-pressed'),'false');
        assert.equal(await chooser.getByText(/side of sass/).count(),0);
        await button(chooser,'Close setup').click();
        assert.deepEqual(await writes(),saved);
        assert.equal(await note.inputValue(),'I walked home today');
        assert.ok(await page.evaluate(()=>window.requests.every(({route,body})=>
          ['voice/config','voice/list'].includes(route) || route==='data' && ['intake_save','intake_get'].includes(body.action))));
        assert.deepEqual(errors,[]);
        console.log(engine.name()+': interview coach opt-in, cancel and revision-safe save passed');
      } catch(error) {
        console.error(errors,await page.locator('body').innerText(),await page.evaluate(()=>window.requests));
        throw error;
      }
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  rmSync(cacheDir,{force:true,recursive:true});
}
