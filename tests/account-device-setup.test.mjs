// Run the normal signed-in routes against browser-generated audio and a fictional account.
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-device-setup-'));
const server = await createServer({
  cacheDir,
  optimizeDeps: { include: ['lucide-react', 'tesseract.js', '@mediapipe/tasks-vision'] },
  plugins: [{ name: 'fake-first-run', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      const [path, search] = req.url?.split('?') || [];
      if (path === '/cupcake/account') req.url = '/tests/account-browser-preview.html' + (search ? '?' + search : '');
      next();
    });
  } }],
  resolve: { alias: { '@daily-co/daily-js': resolve('tests/account-voice-daily.ts') } },
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const base = origin + '/cupcake/account';
const { chromium, webkit } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),
);
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const memberPrivacy = process.env.VITE_CUPCAKE_MEMBER_PRIVACY === 'true';
const browser = await engine.launch({ headless: true });
const pageErrors = new Map();
const userAgents = {
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
};

async function checkNativeMedia() {
  for (const [marker, supported] of [['',false], [' CupcakeTalkMedia/10',false], [' CupcakeTalkMedia/1',true]]) {
    userAgents.native = userAgents.ios + ' CupcakeNative/0.6.0' + marker;
    const {context,page,errors}=await open('native');
    await signIn(page,'a');
    await openSettings(page);
    const menu=settings(page);
    await menu.getByText('AI sharing',{exact:true}).click();
    await menu.getByRole('button',{name:'Review Talk and voice setup',exact:true}).waitFor();
    assert.equal(await menu.getByRole('button',{name:'Review Camera during Talk',exact:true}).count(), Number(supported));
    assert.equal(await menu.getByText(/Reuse approved access in Cupcake/).count(),Number(supported));
    assert.equal(await menu.getByText(/Camera during Talk is unavailable/).count(),Number(!supported));
    assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),0);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log('PASS native iPhone version-specific media controls, no automatic capture');
}

async function open(platform) {
  const context = await browser.newContext({ viewport: { width: platform === 'desktop' ? 1280 : 320, height: 844 }, serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || /^(data|blob):$/.test(url.protocol) ? route.continue() : route.abort();
  });
  await context.addInitScript(userAgent => {
    if (userAgent) Object.defineProperty(navigator, 'userAgent', { value: userAgent });
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    window.voiceFixture = { calls: [], joins: [], leaves: 0, destroys: 0, voiceAppMessages: [] };
    const live = new Map(), meals = new Map(), uploads = [];
    const sessionId = '20000000-0000-4000-8000-000000000001';
    const callId = '20000000-0000-4000-8000-000000000002';
    const startedAt = new Date().toISOString();
    const messages = [{ role: 'user', message: 'I want to try meal capture.' }, { role: 'assistant', message: 'Try the meal camera on Today.' }];
    window.syntheticVoiceServer = async (owner, route, body) => {
      const reply = value => ({ status: 200, value: { ok: true, ...value } });
      if (route === 'voice/config') return reply({ available: true, audioFits: true, maxSeconds: 60, reservedMicros: 200000 });
      if (route === 'voice/list') return reply({ sessions: live.get(owner)?.state === 'ended' ? [live.get(owner)] : [] });
      if (route === 'voice/start' && !live.has(owner) && body.request_id) {
        const session = { sessionId, callId, state: 'live', maxSeconds: 60, expiresAt: Date.now() / 1000 + 90, webCallUrl: 'https://vapi.daily.co/synthetic-room' };
        live.set(owner, session);
        return reply(session);
      }
      const session = live.get(owner);
      if (session?.sessionId === body.session_id && route === 'voice/end') {
        const ended = { sessionId, maxSeconds: 60, expiresAt: session.expiresAt, state: 'ended', result: {
          source: 'vapi_authenticated_call_read', evidenceType: 'speech-to-text estimate', providerCallId: callId,
          startedAt, endedAt: new Date().toISOString(), transcript: null, messages, billing: 'provider-reported', billingReport: { cost: 0.01 },
        } };
        live.set(owner, ended); return reply(ended);
      }
      if (session?.sessionId === body.session_id && route === 'voice/status') {
        const { callId: _callId, webCallUrl: _url, ...status } = session;
        return reply(status);
      }
      throw Error('Unexpected synthetic voice action ' + route);
    };
    const mealId = 'meal_' + '7'.repeat(32);
    window.syntheticMealUpload = input => {
      uploads.push(input);
      const meal = {
        id: mealId, status: 'ready', source: 'account-photo-estimate', description: 'Fictional first meal',
        createdAt: new Date().toISOString(), consumedAt: input.consumed_at, accountLoggedAt: new Date().toISOString(),
        logState: 'logged', logDestination: 'account-local', countedInTotals: true, imageStored: true,
        total: { calories: 300, protein_g: 20, carbs_g: 12, fat_g: 10 }, totalIsPartial: false,
      };
      meals.set(input.request_id, meal);
      return {
        request: { request_id: input.request_id, attempt: 'attempt_' + input.request_id, meal_id: mealId, status: 'completed', error: null, dispatched: true },
        meal,
      };
    };
    window.syntheticHealthServer = async (_owner, route) => {
      if (route === 'health/sync') return { status: 200, value: { ok: true, devices: [], metrics: [], last_received_at: null, last_observed_at: null, coverage_note: 'Synthetic empty connection' } };
      if (route === 'health/devices/list') return { status: 200, value: { ok: true, devices: [] } };
      if (route === 'native/health/sync') {
        const receipt = {ok:true,format:'cupcake.health.native-receipt.v1',request_id:'00000000-0000-4000-8000-000000000789',connection_id:'00000000-0000-4000-8000-000000000456',connection_epoch:1,installation_id:'00000000-0000-4000-8000-000000000123',epoch:1,body_sha256:'a'.repeat(64),received_at:'2026-11-08T13:00:00Z',observed_at:'2026-11-08T12:00:00Z',types:[{type:'sleep',status:'complete',record_count:1},{type:'heart_rate',status:'permission_required',record_count:0},{type:'steps',status:'complete',record_count:1}],record_count:2,upserted:2,deleted:0,coverage:'requested_window_only',source:'android_health_connect',estimated_sleep:true};
        return {status:200, value:{ok:true, connections:[], receipts:[receipt], coverage:{available:true, scope:'owned_native_health'}}};
      }
      throw Error('Unexpected health setup action ' + route);
    };
    window.syntheticReceiptNavigation = (owner, body) => {
      const ownedMeals = owner === 'acc_synthetic_a' ? [...meals.values()] : [];
      if (body.action === 'food_history') return { meals: ownedMeals, total: ownedMeals.length, nextCursor: null, pendingCount: 0 };
      if (body.action === 'food_get') return { meal: ownedMeals.find(meal => meal.id === body.mealId) };
      if (body.action === 'recordings_list') return { recordings: [], total: 0, hasMore: false, nextCursor: null };
    };
    window.firstRunFixture = { messages, uploads };
  }, userAgents[platform]);
  const page = await context.newPage();
  const errors = [];
  const diagnostics = [];
  pageErrors.set(page, { errors, diagnostics });
  page.on('console', message => { if (message.type() === 'error') diagnostics.push(message.text()); });
  page.on('requestfailed', request => { if (request.url().startsWith(origin)) diagnostics.push(request.url() + ' ' + request.failure()?.errorText); });
  page.on('response', response => { if (response.status() >= 400 && response.url().startsWith(origin)) diagnostics.push(response.url() + ' ' + response.status()); });
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  return { context, page, errors };
}

async function signIn(page, member) {
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(member + '@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('Synthetic password 123!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await navigation(page).getByRole('button', { name: 'Today', exact: true }).waitFor();
}

const setupCard = page => page.getByRole('region', { name: 'Set up your phone', exact: true });
const settings = page => page.getByRole('dialog', { name: 'Settings', exact: true });
const settingsGroup = (page, title) => settings(page).locator('.cc-settings-group > summary').filter({ hasText: new RegExp('^' + title + '$') });
const deviceSelect = page => settings(page).getByLabel('Phone setup instructions', { exact: true });
const navigation = page => page.getByRole('navigation', { name: 'Cupcake', exact: true });
const assertFit = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
const closeSettings = page => settings(page).getByRole('button', { name: 'Close settings', exact: true }).click();
async function openMenuChoice(page, label) {
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.locator('[aria-label="Cupcake menu"]').getByText(label, { exact: true }).click();
}
const openSettings = page => openMenuChoice(page, 'Settings');

async function allowSharing(page, feature, countRequests) {
  const review = page.getByRole('dialog', { name: feature, exact: true });
  await review.waitFor();
  assert.equal(await page.evaluate(countRequests), 0, 'waiting for explicit consent');
  await review.getByRole('button', { name: 'Allow for this tab', exact: true }).click();
  await review.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(countRequests), 0, 'permission must not replay the action');
}

// A new Android shortcut can open a new document in the same browser.
// Only the explicit Talk opt-in may follow this signed-in account.
async function checkPersistentChoices() {
  const {context,page,errors}=await open('android');
  await page.setViewportSize({width:320,height:568});
  await signIn(page,'a');
  const ready=()=>navigation(page).getByRole('button',{name:'Today',exact:true}).waitFor();
  const state=()=>page.evaluate(async()=>{
    const g=(await import('/src/components/cupcake/accountMode.ts')).aiSharing;
    return [g.allowed('voice'),g.keptOnDevice('camera'),g.allowed('meals'),g.allowed('chat'),window.accountFixture.micRequests];
  });
  const manage=async()=>{
    await openSettings(page);
    await settings(page).getByText('AI sharing',{exact:true}).click();
  };
  await manage();
  for(const feature of ['Talk and voice setup','Camera during Talk','Meal estimates and images']) {
    await settings(page).getByRole('button',{name:'Review '+feature,exact:true}).click();
    const review=page.getByRole('dialog',{name:feature,exact:true});
    await review.getByRole('button',{name:'Always allow',exact:true}).click();
    await review.waitFor({state:'hidden'});
  }
  assert.deepEqual(await state(),[true,true,true,false,0]);
  await page.reload();await ready();
  assert.deepEqual(await state(),[true,true,true,false,0]);
  const login=member=>page.evaluate(async(member)=>{
    const session=await import('/src/components/cupcake/accountSession.ts');
    await session.signIn(member+'@example.invalid','Synthetic password 123!',false);
  },member);
  await login('b');
  assert.deepEqual(await state(),[false,false,false,false,0]);
  await login('a');
  assert.deepEqual(await state(),[true,true,true,false,0]);
  await page.reload();await ready();
  const second=await context.newPage();
  await second.goto(base);
  await navigation(second).getByRole('button',{name:'Today',exact:true}).waitFor();
  await second.evaluate(async()=>{
    const {aiSharing:g}=await import('/src/components/cupcake/accountMode.ts');
    window.queued=g.authorize('voice/scene',{},'acc_synthetic_a');
  });
  await page.bringToFront();await manage();
  await settings(page).getByRole('button',{name:'Turn off Talk and voice setup'}).click();
  await second.waitForFunction(async()=>!(await import('/src/components/cupcake/accountMode.ts')).aiSharing.allowed('voice'));
  assert.ok(await second.evaluate(()=>{try{window.queued();return false;}catch{return true;}}));
  await second.close();
  await page.reload();await ready();
  assert.deepEqual(await state(),[false,false,true,false,0]);
  await manage();
  await settings(page).getByRole('button',{name:'Review Talk and voice setup',exact:true}).click();
  await page.getByRole('button',{name:'Allow for this tab',exact:true}).click();
  await settings(page).getByRole('button',{name:'Review Camera during Talk',exact:true}).click();
  await page.getByRole('button',{name:'Always allow',exact:true}).click();
  await page.reload();await ready();
  assert.deepEqual(await state(),[false,false,true,false,0]);
  await manage();
  await settings(page).getByText('Remembered · Talk off').waitFor();
  await settings(page).getByRole('button',{name:'Turn off Camera during Talk'}).click();
  await settings(page).getByRole('button',{name:'Review Talk and voice setup',exact:true}).click();
  await page.getByRole('button',{name:'Allow for this tab',exact:true}).click();
  assert.deepEqual(await state(),[true,false,true,false,0],'withdrawal of dormant camera survives another Talk grant');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS persistent per-account choices, no microphone startup, account isolation, withdrawal and queued camera denial.');
}

async function checkTalkRemember() {
  const {context,page,errors} = await open('android');
  await page.setViewportSize({width:320,height:568});
  await signIn(page,'a');
  const consent=page.getByRole('dialog',{name:'Talk and voice setup'});
  const remember=consent.getByRole('checkbox',{name:/Remember Talk/});
  const voice=navigation(page).getByRole('button',{name:'Talk to Cupcake',exact:true});
  const ready=()=>page.waitForFunction(()=>document.querySelector('#cupcake-voice-terms')?.textContent?.includes('$0.20 max hold'));
  const checked=()=>page.evaluate(async()=>{
    const {aiSharing}=await import('/src/components/cupcake/accountMode.ts');
    return {until:aiSharing.rememberedUntil(),voice:aiSharing.allowed('voice'),camera:aiSharing.allowed('camera')};
  });
  const capture=()=>page.evaluate(()=>window.accountFixture.micRequests+window.accountFixture.requests.filter(r=>r.route==='voice/start').length);
  await ready();
  await voice.click();
  await consent.waitFor();
  assert.equal(await remember.isChecked(),false);
  const fit=()=>consent.evaluate(d=>{
    const v=window.visualViewport, body=d.querySelector('.cc-ai-content');
    return d.scrollWidth<=d.clientWidth+1 && body.scrollWidth<=body.clientWidth+1 &&
      [d,...d.querySelectorAll('.cc-ai-actions button')].every(el=>{
        const r=el.getBoundingClientRect();
        return r.width>=44 && r.height>=44 && r.top>=v.offsetTop && r.bottom<=v.height+v.offsetTop &&
          r.left>=v.offsetLeft && r.right<=v.width+v.offsetLeft;
      });
  });
  assert.ok(await fit(),'compact consent fits before scrolling');
  if(process.env.TALK_SETUP_SCREENSHOTS)await page.screenshot({path:join(process.env.TALK_SETUP_SCREENSHOTS, engine.name()+'-compact.png')});
  await page.evaluate(()=>{
    document.documentElement.style.fontSize='24px';
    Object.defineProperties(window.visualViewport,{height:{value:260,configurable:true},offsetTop:{value:83,configurable:true}});
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  assert.ok(await fit(),'controls above a simulated keyboard with larger text');
  await remember.check();
  assert.ok(await fit(),'controls stay visible while reading the disclosure');
  if(process.env.TALK_SETUP_SCREENSHOTS)await page.screenshot({path:join(process.env.TALK_SETUP_SCREENSHOTS, engine.name()+'-keyboard.png')});
  await consent.getByRole('button',{name:'Allow for 4 hours'}).click();
  await consent.waitFor({state:'hidden'});
  await page.getByText('Microphone off. Tap Start conversation when you’re ready.', {exact:true}).first().waitFor();
  const initial=await checked();
  assert.ok(initial.voice && initial.until && !initial.camera);
  assert.equal(await capture(),0,'allowing never starts recording');
  await page.reload();await ready();
  assert.deepEqual(await checked(),initial,'no silent renewal');
  assert.equal(await capture(),0,'reload keeps the mic off');
  await voice.click();
  const stop=page.getByRole('button',{name:'End conversation',exact:true});
  await stop.waitFor();
  assert.equal(await consent.count(),0,'next Talk starts with one tap');
  assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),1);
  await stop.click();
  await stop.waitFor({state:'hidden'});
  const other=await context.newPage();
  await other.goto(base);
  await navigation(other).getByRole('button',{name:'Today',exact:true}).waitFor();
  assert.equal(await other.evaluate(async()=>{
    const {aiSharing}=await import('/src/components/cupcake/accountMode.ts');
    return aiSharing.rememberedUntil();
  }),initial.until,'a new signed-in tab uses the original end time');
  await page.bringToFront();
  await openSettings(page);
  await settings(page).getByText('AI sharing',{exact:true}).click();
  await settings(page).getByText(/On in this browser until/).waitFor();
  await settings(page).getByRole('button',{name:'Turn off Talk and voice setup'}).click();
  await other.waitForFunction(async()=>!(await import('/src/components/cupcake/accountMode.ts')).aiSharing.allowed('voice'));
  await other.close();
  await page.reload();await ready();
  assert.equal((await checked()).voice,false,'withdrawal survives reload');
  await voice.click();await remember.check();
  await consent.getByRole('button',{name:'Allow for 4 hours'}).click();
  const switched=await page.evaluate(async()=>{
    const s=await import('/src/components/cupcake/accountSession.ts');
    const {aiSharing}=await import('/src/components/cupcake/accountMode.ts');
    const queued=aiSharing.authorize('voice/start',{},'acc_synthetic_a');
    await s.signIn('b@example.invalid','Synthetic password 123!',false);
    let denied=false;
    try{queued();}catch{denied=true;}
    return {denied,voice:aiSharing.allowed('voice')};
  });
  assert.deepEqual(switched,{denied:true,voice:false});
  await page.reload();await ready();
  assert.equal((await checked()).voice,false);
  await voice.click();await consent.waitFor();
  assert.equal(await capture(),0);
  await consent.getByRole('button',{name:'Allow for this tab'}).click();
  assert.ok((await checked()).voice);
  await page.reload();await ready();
  assert.equal((await checked()).voice,false,'ordinary per-tab grant expires on reload');
  await voice.click();await remember.check();
  await consent.getByRole('button',{name:'Allow for 4 hours'}).click();
  const expired=await page.evaluate(async()=>{
    const {aiSharing}=await import('/src/components/cupcake/accountMode.ts');
    const realNow=Date.now, until=aiSharing.rememberedUntil();
    try {
      Date.now=()=>until;
      aiSharing.recheck();
      aiSharing.resumeTalk();
      return !aiSharing.allowed('voice') && !aiSharing.allowed('camera');
    } finally { Date.now=realNow; }
  });
  assert.equal(expired,true,'the original four-hour deadline blocks future Talk requests');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS: remembered Talk, one-tap start, small-screen layout, revocation, reload and isolated accounts.');
}

// Sanitized response from an isolated HTTP replay of the Play 7 member route.
// Run with ANDROID_STEP_STATES to use fresh responses for every phase instead.
async function checkStepSetup() {
  const {context,page,errors} = await open('android');
  const sent = JSON.parse(readFileSync('tests/android-step-response.json','utf8'));
  const states = process.env.ANDROID_STEP_STATES && JSON.parse(readFileSync(process.env.ANDROID_STEP_STATES,'utf8'));
  await page.clock.setFixedTime(new Date('2026-12-28T22:05:00Z'));
  await page.evaluate(({sent,states})=>{
    window.phase='signed-in';
    window.syntheticHealthServer = async (_,route)=>{
      const snapshot = states?.[window.phase] || sent;
      const linked = window.phase !== 'signed-in', approved = linked && window.phase !== 'linked';
      const posted = ['sent','retried','resent','empty'].includes(window.phase);
      if(route==='native/installations/list')
        return {status:200,value:{ok:true,installations:linked?snapshot.installations.installations:[]}};
      if(route!=='native/health/sync') throw Error(route);
      if (window.phase==='expired') return {status:200,value:{...snapshot.sync,connections:snapshot.sync.connections.map(g=>({...g,status:'expired'}))}};
      const receipts=posted ? structuredClone(snapshot.sync.receipts) : [];
      if(window.phase==='empty'){
        Object.assign(receipts[0],{record_count:0,observed_at:null,upserted:0,types:[{type:'steps',record_count:0,status:'no_data'}]});
      }
      return {status:200,value:{...snapshot.sync,connections:approved?snapshot.sync.connections:[],receipts}};
    };
    window.syntheticStepsServer=(_,body)=>{
      const snapshot=states?.[window.phase] || sent;
      return {entries: ['signed-in','linked','approved'].includes(window.phase) ? [] :
        snapshot.steps_list.entries.filter(item=>item.date>=body.start && item.date<=body.end)};
    };
  },{sent,states});
  await signIn(page,'a');
  const begin=page.getByRole('button',{name:'Set up Android steps'});
  const total=page.getByRole('button',{name:/Steps today 1,230/});
  await begin.click({timeout:8000});
  const panel=settings(page).getByRole('group',{name:'Android step setup'});
  const optIn=panel.getByRole('link',{name:'Join the test on Google Play'});
  await optIn.waitFor({timeout:3500});
  assert.equal(await optIn.getAttribute('href'),'https://play.google.com/apps/internaltest/4700293362169694661');
  assert.equal(await optIn.getAttribute('referrerpolicy'),'no-referrer');
  assert.equal(await panel.getByRole('link',{name:'Open Android app settings'}).getAttribute('href'),
    'intent://device/settings#Intent;scheme=cupcake-app;package=ai.hales.cupcake;end');
  assert.equal(await page.evaluate(()=>window.accountFixture.requests.filter(r=>r.route.startsWith('native/')).length),0);
  assert.match(await panel.innerText(),/turn on automatic steps on supported phones/);
  await panel.getByText('Link and send steps').click();
  await panel.getByText('Send last 24 hours',{exact:true}).waitFor();
  const choices=panel.locator('ol > li > ul > li');
  assert.equal(await choices.count(),2);
  assert.match(await choices.first().innerText(),/Turn on automatic steps.*supported phones.*0\.1\.6 \(8\).*background.*24 hours.*15 minutes.*closed.*delay/);
  assert.match(await choices.last().innerText(),/Send last 24 hours.*once.*0\.1\.5 \(7\).*without background/);
  assert.match(await panel.innerText(),/Automatic steps on.*setting.*Upload verified.*Last upload confirmed/);
  assert.match(await panel.innerText(),/Turn off automatic steps.*30 days.*relink/);
  assert.equal(await page.evaluate(()=>window.accountFixture.requests.filter(r=>r.route.startsWith('native/')).length),0);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await panel.getByText('Link and send steps').click();
  if(process.env.ANDROID_STEP_SHOTS) await page.waitForTimeout(500);
  if(process.env.ANDROID_STEP_SHOTS) await page.screenshot({path:process.env.ANDROID_STEP_SHOTS+'/setup.png'});
  const read=settings(page).getByRole('button',{name:'Check last Android app upload'});
  for(const [phase,label] of [
    ['signed-in','No Google Play app linked'],['linked','Play app linked. Select Step records'],
    ['expired','Step sharing needs approval'],['approved','Step sharing approved'],['sent','Step records received'],['retried','Step records received'],
    ['resent','Step records received'],['empty','No step readings in this upload'],
  ]){
    await page.evaluate(phase=>{ window.phase=phase; },phase);
    if(!await read.isVisible()){
      await openSettings(page);
      const group=settingsGroup(page,'Connections');
      if(!await group.evaluate(el=>el.parentElement.open)) await group.click();
    }
    const before=await page.evaluate(()=>window.accountFixture.requests.filter(r=>r.route==='native/health/sync').length);
    await read.click({timeout:4000});
    await page.waitForFunction(before=>window.accountFixture.requests.filter(r=>r.route==='native/health/sync').length>before,before);
    await settings(page).getByRole('status').filter({hasText:label}).waitFor({timeout:3500});
    await closeSettings(page);
    if(phase==='expired') assert.equal(await settings(page).getByText('View Android upload details').count(),0);
    if(['signed-in','linked','expired','approved'].includes(phase)){
      await begin.waitFor({timeout:3000});
      await begin.click();
    }else{
      await total.waitFor({timeout:5000});
      assert.equal(await begin.count(),0);
      assert.equal(await total.count(),1);
      if(phase==='sent' && process.env.ANDROID_STEP_SHOTS){
        await total.scrollIntoViewIfNeeded();
        await page.screenshot({path:process.env.ANDROID_STEP_SHOTS+'/today.png'});
      }
    }
  }
  await total.click();
  await page.locator('.nx-steps-card .nx-steps-big').filter({hasText:'1,230'}).waitFor({timeout:5000});
  await assertFit(page);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS Android Play link, native intent, grant, send, retry, resend, empty receipt, Today and Fitness both 1,230.');
}

try {
  await checkStepSetup();
  if (memberPrivacy) { await checkNativeMedia(); await checkPersistentChoices(); await checkTalkRemember(); }
  const { context, page, errors } = await open(engine === webkit ? 'ios' : 'android');
  await signIn(page, 'a');
  const setup = setupCard(page);
  assert.equal(await setup.count(), 0);
  const camera = navigation(page).getByRole('button', { name: 'Camera and food log', exact:true });
  const voice = navigation(page).getByRole('button', { name: 'Talk to Cupcake', exact: true });
  await camera.waitFor();
  await assertFit(page);

  const beforeVoice = page.url();
  await page.waitForFunction(() => document.querySelector('#cupcake-voice-terms')?.textContent?.includes('$0.20 max hold'));
  assert.equal(await page.evaluate(() => window.accountFixture.micRequests), 0);
  await voice.click();
  const live = page.getByRole('region', { name: 'Live conversation', exact: true });
  if (memberPrivacy) {
    await allowSharing(page, 'Talk and voice setup', () =>
      window.accountFixture.micRequests + window.accountFixture.requests.filter(r => r.route === 'voice/start').length);
    await live.getByRole('button', { name: 'Type instead', exact: true }).waitFor();
    await live.getByRole('button', { name: 'Start conversation', exact: true }).click();
  }
  await live.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
  assert.equal(page.url(), beforeVoice, 'a live call keeps the underlying Today route');
  await page.evaluate(() => window.firstRunFixture.messages.forEach(({ role, message }, i) => {
    window.voiceFixture.calls[0].emit('app-message', { data: { type: 'transcript', transcriptType: 'final', role, transcript: message, id: 'fixture-' + i } });
  }));
  await live.getByRole('button', { name: 'End conversation', exact: true }).click();
  await live.waitFor({ state: 'hidden' });
  assert.equal(page.url(), beforeVoice, 'ending a live call leaves the underlying Today route alone');
  await openMenuChoice(page, 'Voice history');
  const savedHistory = page.getByRole('region', { name: 'Saved voice conversations', exact: true });
  await savedHistory.waitFor();
  await savedHistory.getByRole('button', { name: 'Open saved conversation', exact: true }).click();
  await page.getByRole('article', { name: 'Saved conversation', exact: true }).getByText('Try the meal camera on Today.', { exact: false }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.voiceFixture.joins), ['https://vapi.daily.co/synthetic-room']);
  await page.waitForFunction(() => window.accountFixture.tracksStopped === 1);
  assert.equal(await page.evaluate(() => window.accountFixture.requests.filter(row => row.route === 'voice/start').length), 1);
  await navigation(page).getByRole('button', { name: 'Today', exact: true }).click();

  if (memberPrivacy) {
    await openSettings(page);
    await settingsGroup(page, 'AI sharing').click();
    await settings(page).getByRole('button', { name: 'Review Meal estimates and images', exact: true }).click();
    await allowSharing(page, 'Meal estimates and images', () => window.firstRunFixture.uploads.length);
    await settings(page).getByRole('button', { name: 'Turn off Meal estimates and images', exact: true }).waitFor();
    await closeSettings(page);
  }
  await camera.click();
  const capture = page.getByRole('dialog', { name: 'Camera', exact: true });
  await capture.getByLabel('Choose photo from library').setInputFiles('src/components/cupcake/noir/scenes/meal-art/salad.webp');
  const preview = page.getByRole('dialog', { name: 'Review capture', exact: true });
  await preview.waitFor();
  assert.equal(await page.evaluate(() => window.firstRunFixture.uploads.length), 0);
  await preview.getByRole('radio', { name: 'Meal', exact: true }).check();
  await preview.getByRole('button', { name: 'Log meal', exact: true }).click();
  await page.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.firstRunFixture.uploads.length), 1);
  await navigation(page).getByRole('button', { name: 'Today', exact: true }).click();
  assert.equal(await setup.count(), 0);
  console.log('PASS first sign-in reached an explicit simulated voice connection, saved speech and confirmed meal-photo upload before choosing setup.');

  const beforeSetup = await page.evaluate(() => window.accountFixture.requests.length);
  await openSettings(page);
  await settingsGroup(page, 'Connections').click();
  await deviceSelect(page).selectOption('android');
  await deviceSelect(page).waitFor();
  assert.equal(await deviceSelect(page).inputValue(), 'android');
  const connectionRows = settings(page).locator('.nx-connect-item > summary');
  assert.match(await connectionRows.first().innerText(), /Health Connect/);
  assert.match(await connectionRows.first().textContent(), /optional automatic steps/);
  assert.equal(await deviceSelect(page).evaluate(el => el.labels[0].textContent), 'Phone setup instructions');
  const healthConnect = connectionRows.filter({ hasText: 'Health Connect' });
  if (!await healthConnect.evaluate(row => row.parentElement.open)) await healthConnect.click();
  await settings(page).getByRole('link',{name:'Join the test on Google Play'}).waitFor();
  assert.equal(await settings(page).getByRole('link',{name:'Open Android app settings'}).count(), engine === webkit ? 0 : 1);
  await healthConnect.click();
  const webShortcut=connectionRows.filter({hasText:'Android web shortcut'});
  if(!await webShortcut.evaluate(row=>row.parentElement.open)) await webShortcut.click();
  await settings(page).getByRole('link', { name: /web install page/ }).waitFor();
  assert.equal(await page.evaluate(index => window.accountFixture.requests.slice(index).some(row => /^native\/|^health\/devices\/(create|revoke)$/.test(row.route)), beforeSetup), false);
  await settingsGroup(page, 'Appearance').click();
  const simple = settings(page).getByRole('switch', { name: 'Simplified Today', exact: true });
  assert.equal(await simple.isChecked(), true, 'new accounts start with a compact Today');
  await simple.uncheck();
  await simple.check();
  await closeSettings(page);
  const more = page.getByRole('button', { name: 'More on Today', exact: true });
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#today-dashboard-details').isVisible(), false);
  assert.equal(await page.locator('#today-extra-details').isVisible(), false);
  assert.ok(await camera.isVisible() && await voice.isVisible());
  await more.press('Enter');
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  await page.getByRole('group', { name: 'More ways to log', exact: true }).getByRole('button', { name: 'Record', exact: true }).click();
  await page.getByRole('button', { name: 'Start microphone recording', exact: true }).waitFor();
  await assertFit(page);
  await page.getByRole('button', { name: 'Minimize assistant', exact: true }).click();

  await page.goto(base + '?tab=fitness');
  await page.locator('.nx-fitness-weight').waitFor();
  await assertFit(page);
  await page.goto(base + '?tab=snap');
  await page.getByRole('button', { name: 'Snap photo', exact: true }).waitFor();
  await assertFit(page);
  await openMenuChoice(page, 'Library');
  await page.getByRole('region', { name: 'Private Library', exact: true }).waitFor();
  await assertFit(page);
  await page.goto(base);
  await more.waitFor();
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  assert.equal(await setup.count(), 0);
  await openSettings(page);
  await settingsGroup(page, 'Connections').click();
  assert.equal(await deviceSelect(page).inputValue(), 'android');
  await deviceSelect(page).selectOption('ios');
  assert.match(await connectionRows.first().innerText(), /iPhone Home Screen/);
  await settings(page).getByRole('link', { name: /^Add .+ to iPhone$/ }).waitFor();
  await settings(page).getByRole('button', { name: 'Create Apple Health connection', exact: true }).waitFor();
  await deviceSelect(page).selectOption('auto');
  assert.match(await connectionRows.first().innerText(), engine === webkit ? /iPhone Home Screen/ : /Health Connect/);
  await settings(page).getByRole('button', { name: 'Sign out of Cupcake', exact: true }).click();
  await page.getByRole('alertdialog', { name: 'Sign out?', exact: true }).getByRole('button', { name: 'Sign out', exact: true }).click();
  await signIn(page, 'b');
  assert.equal(await setup.count(), 0);
  assert.equal(await more.getAttribute('aria-expanded'), 'false', 'second account has its own default');
  await openSettings(page);
  await settingsGroup(page, 'Connections').click();
  assert.equal(await deviceSelect(page).inputValue(), 'auto');
  await deviceSelect(page).selectOption('ios');
  assert.equal(await deviceSelect(page).inputValue(), 'ios');
  assert.deepEqual(await page.evaluate(() => ['a', 'b'].map(member => {
    const key = 'cupcake-account-v1:acc_synthetic_' + member + ':';
    return [localStorage.getItem(key + 'cupcake-device-setup'), localStorage.getItem(key + 'cupcake-simple-today')];
  })), [['auto', 'on'], ['ios', null]]);
  assert.equal(await page.evaluate(() => window.accountFixture.requests.some(row => /^native\/|^health\/devices\/(create|revoke)$/.test(row.route))), false);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS Android/iPhone choice and automatic ordering, account isolation, simplified Today disclosure, and Record/Fitness/Food/Library entry points.');

  const desktop = await open('desktop');
  await signIn(desktop.page, 'a');
  assert.equal(await setupCard(desktop.page).count(), 0);
  await desktop.page.reload();
  await navigation(desktop.page).waitFor();
  assert.equal(await setupCard(desktop.page).count(), 0);
  await openSettings(desktop.page);
  await settingsGroup(desktop.page, 'Connections').click();
  assert.equal(await deviceSelect(desktop.page).inputValue(), 'auto');
  assert.match(await deviceSelect(desktop.page).locator('option:checked').innerText(), /computer/);
  await desktop.page.getByText(/On your Android phone, open/).waitFor();
  await desktop.page.getByRole('link', { name: /^Add .+ to iPhone$/ }).waitFor();
  assert.equal(await desktop.page.evaluate(() => window.accountFixture.micRequests), 0);
  assert.deepEqual(desktop.errors, []);
  const android = settings(desktop.page).getByRole('button', { name:'Check last Android app upload' });
  const iphone = settings(desktop.page).getByRole('button', { name:'Check last iPhone app upload' });
  assert.equal(await desktop.page.evaluate(() => window.accountFixture.requests.some(r => r.route.startsWith('native/'))), false);
  await android.click();
  await settings(desktop.page).getByRole('status').filter({hasText:/Received .*Sleep sessions, Step records/}).waitFor({timeout:5000});
  await settings(desktop.page).getByText(/Android weight, sleep and heart rate stay in your upload history/).waitFor();
  await settings(desktop.page).getByText('View Android upload details', {exact:true}).click();
  const detail = settings(desktop.page).getByRole('region', {name:'Saved Android health sync'});
  await detail.getByRole('listitem').filter({hasText:/Heart rate.*Android permission required/}).waitFor();
  await detail.getByRole('listitem').filter({hasText:/Sleep.*1 source record/}).waitFor();
  await desktop.page.setViewportSize({width:320,height:568});
  await detail.getByText('Upload receipt identifiers',{exact:true}).click();
  assert.ok(await detail.evaluate(el=>el.scrollWidth <= el.clientWidth+1));
  await desktop.page.setViewportSize({width:1280,height:844});
  await iphone.click();
  await settings(desktop.page).getByText(/No saved iPhone upload found/).waitFor({timeout:5000});
  assert.deepEqual(await desktop.page.evaluate(() => window.accountFixture.requests.filter(r => r.route.startsWith('native/')).map(r => r.route)),
    ['native/health/sync', 'native/health/sync']);
  await desktop.context.close();
  console.log('PASS optional desktop setup stays in Settings and shows both phone install paths without starting capture.');
} catch (error) {
  const page = browser.contexts().at(-1)?.pages().at(-1);
  if (page && !page.isClosed()) console.error(pageErrors.get(page), (await page.locator('body').innerText()).slice(-4000));
  throw error;
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
