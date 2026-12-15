// Real account shell with synthetic sign-in, no provider traffic, speaker output or hardware vibration.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { openAccountSettings } from './account-menu-navigation.mjs';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-snacks-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{
    name: 'feedback-account-fixture',
    configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        if (request.url?.split('?')[0] === '/cupcake/account') request.url = '/tests/account-browser-preview.html';
        next();
      });
    },
  }],
});

function installFixture({ scheme, haptics }) {
  localStorage.setItem('cupcake-account-scheme-v1', scheme);
  localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
  sessionStorage.setItem('synthetic-legacy-seeded', '1');
  const events = window.feedbackEvents = { tones: 0, pulses: 0, ticks: 0 };
  // Ignore generic tap ticks when checking for the preview's patterned vibration.
  delete Navigator.prototype.vibrate;
  if (haptics) Object.defineProperty(navigator, 'vibrate', { value(pattern) {
    if (Array.isArray(pattern) && pattern.some(duration => duration > 0)) events.pulses++;
    else if (pattern > 0) events.ticks++;
    return true;
  } });
  // Observe native Web Audio scheduling, leaving only the final speaker connection unplugged.
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (target, ...args) {
    if (target === this.context.destination) return target;
    return connect.call(this, target, ...args);
  };
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...args) {
    events.tones++;
    return start.apply(this, args);
  };
}

async function openAppearance(page) {
  const dialog = await openAccountSettings(page);
  await dialog.locator('.cc-settings-group > summary').filter({ hasText: /^Appearance$/ }).click();
  const settings = dialog.locator('.cc-feedback-settings');
  await settings.waitFor();
  const button = name => settings.getByRole('button', { name, exact: true });
  const touch = settings.getByRole('switch', { name: 'Touch feedback', exact: true });
  return { settings, button, touch };
}

const { snackSignal } = await server.ssrLoadModule('/src/components/cupcake/snackPace.ts');
const now = Date.parse('2026-12-15T20:20:00Z');
const row = (id,minutes,grams,description='Chocolate cookie') => ({
  id, description, source:'account-photo-estimate', consumedAt:new Date(now-minutes*60000).toISOString(),
  sheetLoggedAt:new Date(now-minutes*60000).toISOString(), countedInTotals:true, logState:'logged', total:{sugar_g:grams},
});
const sweet = row('b',0,5,'Peppermint bark');
const prev=row('a',20,8), prior=row('c',70,10);
for (const x of [row('b',0,0),row('b',0,2,'Sugar-free candy'),row('b',0,2,'Chocolate whey protein'),row('b',0,2,'Hey Cupcake I ate rice'),
   row('b',16,30),row('b',-1,5),{...sweet,countedInTotals:false},{...sweet,consumedAt:null}])assert.equal(snackSignal([x],'b',now),null);
assert.equal(snackSignal([prev],'b',now),null);
assert.equal(snackSignal([sweet,sweet,row('before',91,42)],'b',now).level,1);
assert.equal(snackSignal([row('b',0,25,'Blended drink')],'b',now).level,2);
assert.equal(snackSignal([prev,row('b',0,32)],'b',now).level,3);
const pair=snackSignal([prev,{...sweet,sameMealAs:'a'}],'b',now);
assert.equal(pair.count,2);assert.equal(pair.level,2);assert.equal(pair.grams,13);assert.equal(pair.gapMinutes,20);
assert.equal(snackSignal([prev,prior,sweet],'b',now).level,3);
assert.equal(snackSignal([prev,row('b',0,null)],'b',now).incomplete,true);
assert.equal(snackSignal([row('b',0,null)],'b',now).grams,null);
assert.equal(snackSignal([row('b',0,null,'Potato chips')],'b',now),null);

async function check(page,base,options) {
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await page.addInitScript(installFixture,options);
  await page.goto(base+'/cupcake/account');
  await page.locator('.cc-account-identity').filter({hasText:'Synthetic A'}).waitFor();
  const {button,settings}=await openAppearance(page);
  const dialog=page.locator('dialog.cc-snack-check[open]');
  const shot=async(label)=>{
    assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth && d.getBoundingClientRect().right<=innerWidth));
    if(process.env.CUPCAKE_LAYOUT_SHOTS && page.context().browser().browserType().name()==='chromium') {
      await page.screenshot({path:join(process.env.CUPCAKE_LAYOUT_SHOTS,'snack-'+options.width+'-'+label+'.png')});
    }
  };
  for(const [i,label] of ['Nudge','Heads-up','Siren'].entries()) {
    await button('Preview snack check-in '+(i+1)+' · '+label).tap();
    await dialog.waitFor();assert.equal(await dialog.getAttribute('data-level'),String(i+1));
    await dialog.getByText(/Sample food log/).waitFor();
    assert.equal(await dialog.getByText('Check portion').count(),0);
    await shot('preview'+(i+1));
    await dialog.getByText('Close preview').tap();await dialog.waitFor({state:'hidden'});
  }
  assert.equal((await page.evaluate(()=>window.feedbackEvents)).tones,0);
  await button('Playful').tap();
  await page.waitForTimeout(500);
  await page.getByRole('button',{name:'Close settings',exact:true}).tap();
  await settings.waitFor({state:'hidden'});
  await page.evaluate(()=>{
    const prior=window.fetch;
    window.snackEntries=[];
    window.snackWrites=[];
    window.fetch=async(url,init)=>{
      if(!String(url).endsWith('/api/account/data'))return prior(url,init);
      const body=JSON.parse(init.body);
      const ok=data=>Response.json({ok:true,identity:{account_id:'acc_synthetic_a',email:'a@example.invalid',name:'Synthetic A'},...data});
      if(body.action==='food_history')return ok({meals:window.snackEntries,total:window.snackEntries.length,hasMore:false,pendingCount:0,undatedLoggedCount:0});
      if(body.action==='food_get')return ok({meal:window.snackEntries.find(x=>x.id===body.mealId)});
      if(/_(?:set|log|save|apply)$/.test(body.action))window.snackWrites.push(body.action);
      return prior(url,init);
    };
  });
  const log=async(i)=>page.evaluate(async index=>{
    const {notifyMealLogged}=await import('/src/components/cupcake/dataChanges.ts');
    const id='meal_'+String(index).padStart(32,'0');
    const time=new Date().toISOString();
    if(!window.snackEntries.some(x=>x.id===id))window.snackEntries.unshift({
      id,source:'account-photo-estimate',status:'ready',description:'Caramel candy',mealKind:'snack',total:{sugar_g:6,calories:50},
      countedInTotals:true,logState:'logged',sheetLoggedAt:time,accountLoggedAt:time,logDestination:'account-local',consumedAt:time,createdAt:time,
      items:[],imageStored:false,
    });
    notifyMealLogged(id);
  },i);
  const tones=await page.evaluate(()=>window.feedbackEvents.tones);
  for(const i of [1,2,3]){
    if(i===2)await page.evaluate(()=>{const e=document.createElement('dialog');e.id='fixture-modal';document.body.appendChild(e);e.showModal()});
    await log(i);
    if(i===2){
      await page.waitForTimeout(1000);
      assert.equal(await dialog.count(),0);
      await page.evaluate(()=>document.querySelector('#fixture-modal').remove());
    }
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute('data-level'),String(i));
    await dialog.getByText(/No glucose reading/).waitFor();
    await shot('level'+i);
    await dialog.getByText(i===3?'Pause for 1 hour':i===2?'Check portion':'Got it',{exact:true}).tap();
    await dialog.waitFor({state:'hidden'});
    if(i===1){await log(i);await page.waitForTimeout(950);assert.equal(await dialog.count(),0);}
    if(i===2){
      const meal=page.getByRole('dialog').filter({hasText:'Caramel candy'});
      await meal.waitFor();
      await page.keyboard.press('Escape');await meal.waitFor({state:'hidden'});
    }
  }
  await log(4);await page.waitForTimeout(1200);
  assert.equal(await dialog.count(),0);
  assert.deepEqual(await page.evaluate(()=>window.snackWrites),[]);
  assert.ok((await page.evaluate(()=>window.feedbackEvents.tones))>tones);
  assert.deepEqual(errors,[]);
}
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  const engines = [chromium, webkit].filter(engine => !process.env.PLAYWRIGHT_BROWSER || process.env.PLAYWRIGHT_BROWSER === engine.name());
  assert.ok(engines.length, 'Use chromium or webkit');
  for (const engine of engines) {
    const browser = await engine.launch();
    try {
      for (const options of [{ width: 320, scheme: 'dark', haptics: true }, { width: 384, scheme: 'light', haptics: false }]) {
        const page = await browser.newPage({
          viewport: { width: options.width, height: 752 }, colorScheme: options.scheme,
          hasTouch: true, isMobile: true, reducedMotion: 'reduce', serviceWorkers: 'block',
        });
        page.setDefaultTimeout(10000);
        try {
          await check(page, base, options);
          console.log(`PASS snack previews, live-event simulation and pause in ${engine.name()} at ${options.width}px, ${options.scheme}, vibration supported ${options.haptics}`);
        } finally { await page.close(); }
      }
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
