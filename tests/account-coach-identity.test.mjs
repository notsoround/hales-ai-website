// Disposable account data, no microphone, no provider, no external requests.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE
  || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-coach-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: {host:'127.0.0.1', port:0, hmr:false, fs:{allow:[process.cwd(), realpathSync('node_modules')]}},
  plugins: [{
    name:'coach-account-fixture',
    configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        if (request.url?.split('?')[0] === '/cupcake/account') {
          request.url = request.url.replace('/cupcake/account', '/tests/account-intake-preview.html');
        }
        next();
      });
    },
  }],
});
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await engine.launch();
try {
  const context = await browser.newContext({viewport:{width:390, height:844}, serviceWorkers:'block', reducedMotion:'reduce'});
  await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
  const initial = {
    goal:'Log my meals', coachingStyle:'direct', foodsToAvoid:['Dairy'], dietaryPreferences:['Quick to cook'],
    guided:{firstName:'Case',reasons:['meals','movement'],avatar:'knox',days:4,notes:'Write this down.'},
  };
  await context.addInitScript(answers=>{
    sessionStorage.setItem('synthetic-legacy-seeded','1');
    const key='synthetic-intake-server:acc_synthetic_a';
    if(!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({schemaVersion:1,revision:1,status:'complete',answers}));
    localStorage.setItem('synthetic-persona-server:acc_synthetic_a',JSON.stringify({
      preferences:{appearance:'rose',persona:'matthieu',name:'Matthieu'},revision:1,updated:1,saved:true}));
    window.syntheticVoiceServer=async (_owner,route)=>{
      if(route==='voice/config')return {status:200,value:{ok:true,available:true,intakeAvailable:true,maxSeconds:60,reservedMicros:200000}};
      if(route==='voice/list')return {status:200,value:{ok:true,sessions:[]}};
      throw Error('Unexpected voice dispatch '+route);
    };
  },initial);
  const page = await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(9000);
  const panel=page.locator('#cupcake-assistant');
  const modal=page.getByRole('dialog',{name:'Guided setup'});
  const pick=name=>modal.getByRole('button',{name}).click();
  const change=()=>panel.getByRole('button',{name:'Change coach'}).click();
  const writes=()=>page.evaluate(()=>window.accountFixture.requests.filter(r=>r.body.action==='intake_save'));
  const screen=async key=>{
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if (process.env.COACH_SCREENSHOTS) await page.screenshot({path:path.join(process.env.COACH_SCREENSHOTS,engine.name()+'-'+key+'.png')});
  };
  await page.goto(base+'cupcake/account?tab=chat');
  await panel.getByRole('heading',{name:'Knox',exact:true}).waitFor();
  await panel.getByText('You said you’d show up.').waitFor();
  await panel.getByLabel('Message Knox').fill('Unsent draft');
  await page.getByRole('button',{name:'Talk to Knox',exact:true}).waitFor();
  await panel.locator('.cc-coach-avatar').evaluate(img=>img.decode());
  await screen('chat');
  await change();
  await pick(/^Roxy/);
  await modal.getByText('What does my coach see?').click();
  await modal.getByText(/separate opt-in for each call/).waitFor();
  await pick('Close setup');
  assert.equal((await writes()).length,0);
  await change();
  await pick(/^Roxy/);
  await screen('switch');
  await pick('Save Roxy as my coach');
  await modal.waitFor({state:'detached'});
  assert.equal(await panel.getByLabel('Message Roxy').inputValue(),'Unsent draft');
  const saved=await writes();
  assert.equal(saved.length,1);
  assert.equal(saved[0].headers['x-cupcake-account-context'],'acc_synthetic_a');
  assert.equal(saved[0].body.expectedRevision,1);
  assert.equal(saved[0].body.confirmed,true);
  assert.deepEqual(saved[0].body.answers,{...initial,guided:{...initial.guided,avatar:'roxy'}});
  await panel.getByText('Chat & Talk',{exact:true}).waitFor();
  // Simulate an authenticated save on another device. The browser event
  // carries no account fields, so the app must re-read its own session.
  const changedElsewhere=(avatar,revision,event)=>page.evaluate(({avatar,revision,event})=>{
    const key='synthetic-intake-server:acc_synthetic_a';
    const saved=JSON.parse(localStorage.getItem(key));
    saved.revision=revision;
    saved.answers.guided.avatar=avatar;
    localStorage.setItem(key,JSON.stringify(saved));
    (event==='focus'?window:document).dispatchEvent(new Event(event));
  },{avatar,revision,event});
  const reads=()=>page.evaluate(()=>window.accountFixture.requests.filter(r=>r.body.action==='intake_get').length);
  await change();
  await pick(/^Jade/);
  const before=await reads();
  await changedElsewhere('knox',3,'focus');
  await page.waitForTimeout(120);
  assert.equal(await reads(),before);
  await modal.getByRole('button',{name:'Save Jade as my coach'}).waitFor();
  await pick('Close setup');
  await panel.getByLabel('Message Knox').waitFor();
  await changedElsewhere('roxy',4,'focus');
  await panel.getByLabel('Message Roxy').waitFor();
  assert.equal(await panel.getByLabel('Message Roxy').inputValue(),'Unsent draft');
  assert.equal((await writes()).length,1);
  await page.evaluate(()=>localStorage.setItem('cupcake-account-scheme-v1','light'));
  await page.setViewportSize({width:320,height:568});
  await page.goto(base+'cupcake/account?tab=talk');
  await panel.getByRole('heading',{name:'Live voice with Roxy'}).waitFor();
  assert.equal(await panel.getByRole('checkbox',{name:/Include my saved goal/}).isChecked(),false);
  await screen('talk');
  await panel.getByRole('checkbox',{name:/Include my saved goal/}).check();
  await changedElsewhere('knox',5,'visibilitychange');
  await panel.getByRole('heading',{name:'Live voice with Knox'}).waitFor();
  assert.equal(await panel.getByRole('checkbox',{name:/Include my saved goal/}).isChecked(),false);
  await changedElsewhere('roxy',6,'visibilitychange');
  await panel.getByRole('heading',{name:'Live voice with Roxy'}).waitFor();
  await panel.getByRole('checkbox',{name:/Include my saved goal/}).check();
  await change();
  await pick(/^Roxy/);
  await pick('Use my usual assistant');
  await modal.waitFor({state:'detached'});
  await panel.getByRole('heading',{name:'Live voice with Matthieu'}).waitFor();
  assert.equal(await panel.getByRole('checkbox',{name:/Include my saved goal/}).isChecked(),false);
  const cleared=(await writes())[0].body.answers;
  assert.equal(cleared.coachingStyle,null);
  assert.equal(cleared.guided.avatar,undefined);
  assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),0);
  for(const [status,style] of [['draft','direct'],['complete','gentle']]){
    await page.evaluate(({answers,status,style})=>localStorage.setItem('synthetic-intake-server:acc_synthetic_a',
      JSON.stringify({schemaVersion:1,revision:3,status,answers:{...answers,coachingStyle:style}})),{answers:initial,status,style});
    await page.goto(base+'cupcake/account?tab=chat');
    await panel.getByRole('button',{name:'Choose a coach'}).waitFor();
    await panel.getByLabel('Message Matthieu').waitFor();
  }
  await page.goto(base+'cupcake/account?tab=chat&syntheticOwner=B');
  await panel.getByRole('button',{name:'Choose a coach'}).waitFor();
  await panel.getByLabel('Message Cupcake').waitFor();
  assert.equal(await panel.locator('.cc-coach-avatar').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS '+engine.name()+' account coach selection, verified change, safe foreground refresh, clearing, custom fallback, opt-in goal and isolation');
}finally{await browser.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
