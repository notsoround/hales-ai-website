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
    guided:{firstName:'Case',pronouns:'they',reasons:['meals','movement'],avatar:'knox',days:4,notes:'Write this down.'},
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
  // A real first-visit recap can cover the date-row controls until dismissed.
  const dismiss = page.getByRole('button',{name:'Dismiss message',exact:true});
  await page.addLocatorHandler(dismiss,()=>dismiss.click());
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(9000);
  const panel=page.locator('#cupcake-assistant');
  const modal=page.getByRole('dialog',{name:'Guided setup'});
  const option=name=>modal.getByRole('button',{name,exact:typeof name==='string'});
  const pick=name=>option(name).click();
  const pressed=async (name,value=true)=>assert.equal(await option(name).getAttribute('aria-pressed'),String(value),name);
  const change=()=>panel.getByRole('button',{name:'Change coach'}).click();
  const writes=()=>page.evaluate(()=>window.accountFixture.requests.filter(r=>r.body.action==='intake_save'));
  const consent=panel.getByRole('checkbox',{name:/Include my saved goal/});
  const portrait=async (img,filename)=>{
    assert.equal(await img.getAttribute('src'),'/cupcake-setup/'+filename+'.webp');
    await img.evaluate(el=>el.decode());
    assert.doesNotMatch(await page.locator('body').innerText(),
      /girlfriend|boyfriend|flirt|roleplay|sweetheart|mon amour|love you|\bbabe\b|\bpartner\b/i);
  };
  const activeOutfit=filename=>portrait(modal.locator('.gs-outfit img[data-active=true]'),filename);
  const checkBrand=async (name,filename)=>{
    await portrait(page.locator('.cc-header-home .cc-assistant-photo img'),filename);
    assert.ok((await page.locator('#cupcake-home-identity').textContent()).includes(name));
    assert.equal(await page.locator('link[rel=icon]').first().getAttribute('href'),'/cupcake-setup/'+filename+'.webp');
    assert.ok((await page.title()).startsWith(name+' —'));
    await page.getByRole('button',{name:'Talk to '+name,exact:true}).waitFor();
  };
  const headerOutfit=filename=>portrait(panel.locator('.cc-coach-avatar'),filename);
  const toMode=async ()=>{
    await pick('Continue');
    await modal.locator('[data-step="engagement"]').waitFor();
    assert.ok(await modal.evaluate(el=>['main','footer'].every(selector=>{
      const node=el.querySelector(selector);
      return node.scrollWidth<=node.clientWidth+1;
    })), 'no horizontal overflow on engagement');
  };
  const screen=async key=>{
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if (process.env.COACH_SCREENSHOTS) await page.screenshot({path:path.join(process.env.COACH_SCREENSHOTS,engine.name()+'-'+key+'.png')});
  };
  await page.goto(base+'cupcake/account?tab=feed');
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  await page.getByRole('button',{name:'Character & coach',exact:true}).click();
  const settings=page.getByRole('dialog',{name:'Settings',exact:true});
  await settings.getByRole('button',{name:'Change coach · Matthieu',exact:true}).click();
  await modal.locator('[data-step="guide"]').waitFor();
  assert.equal(await settings.isVisible(),false);
  await pick('Close setup');
  await modal.waitFor({state:'hidden'});
  assert.equal((await writes()).length,0);
  assert.equal(new URL(page.url()).searchParams.get('tab'),'feed');
  console.log('PASS: Today menu opens the coach picker, cancel preserves the current coach without any writes');
  await checkBrand('Matthieu','matthieu-coach');
  await page.getByRole('button',{name:'Customize Today'}).click();
  const customize=page.getByRole('dialog',{name:'Customize Today'});
  await customize.getByText('Chat & Talk · Elliot voice').waitFor();
  assert.equal(await customize.getByRole('switch').count(),6);
  assert.ok(await customize.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await screen('customize');
  await customize.getByRole('button',{name:/Change coach · Matthieu/}).click();
  await modal.locator('[data-step="guide"]').waitFor();
  assert.equal(await customize.isVisible(),false);
  await pick(/^Jade/);
  await modal.getByText('Jade · Talk voice Layla').waitFor();
  await screen('voice');
  await pick('Close setup');
  await modal.waitFor({state:'hidden'});
  await checkBrand('Matthieu','matthieu-coach');
  assert.equal((await writes()).length,0);
  await page.goto(base+'cupcake/account?tab=chat');
  // The default assistant and the saved coach have the same display name.
  await panel.getByRole('heading',{name:'Matthieu',exact:true}).waitFor();
  await panel.getByText('There you are.').waitFor();
  await panel.getByLabel('Message Matthieu').fill('Unsent draft');
  await page.getByRole('button',{name:'Talk to Matthieu',exact:true}).waitFor();
  await headerOutfit('matthieu-coach');
  await screen('chat');
  await change();
  assert.doesNotMatch(await modal.innerText(),/\b(Knox|Roxy)\b/);
  await modal.getByText('What does my coach see?').click();
  await modal.getByText(/AI providers receive/).waitFor();
  await modal.getByText(/separate opt-in for each call/).waitFor();
  // Neither a legacy coach selection nor swiping through the choices changes the default tone.
  await toMode();
  await pressed('Coach');
  await pressed('Challenge',false);
  await activeOutfit('matthieu-coach');
  await modal.locator('.gs-boundary').filter({hasText:/Change the tone.*Coach in Chat or Talk/i}).waitFor();
  await pick('Playful');
  await activeOutfit('matthieu-coach');
  await pick('Challenge');
  await activeOutfit('matthieu-coach');
  await modal.locator('.gs-scene').filter({hasText:/Start the clock/i}).waitFor();
  await pick('Back');
  await pick(/^Cupcake/);
  await toMode();
  await pressed('Coach');
  await pressed('Challenge',false);
  await activeOutfit('cupcake-warmup-v1');
  await pick('Playful');
  await pick('Close setup');
  assert.equal((await writes()).length,0);
  await headerOutfit('matthieu-coach');
  await change();
  await pick(/^Cupcake/);
  await screen('switch');
  await toMode();
  await pressed('Coach');
  await activeOutfit('cupcake-warmup-v1');
  const sample=modal.locator('.gs-scene');
  const baseSample=await sample.innerText();
  await pick('Playful');
  await activeOutfit('cupcake-warmup-v1');
  const playfulSample=await sample.innerText();
  assert.notEqual(baseSample,playfulSample);
  await pick('Challenge');
  await activeOutfit('cupcake-warmup-v1');
  await pressed('Challenge');
  await pressed('Playful',false);
  const challengeSample=await sample.innerText();
  assert.match(challengeSample,/one lap around the block/i);
  assert.notEqual(playfulSample,challengeSample);
  await pick('Try another line');
  await modal.getByText('“I took that walk.”',{exact:true}).waitFor();
  await activeOutfit('cupcake-warmup-v1');
  assert.notEqual(challengeSample,await sample.innerText());
  await pressed('Challenge');
  await pick('Try another line');
  assert.equal(await sample.innerText(),challengeSample);
  assert.equal((await writes()).length,0);
  await screen('engagement');
  await pick('Save Cupcake as my coach');
  await modal.waitFor({state:'detached'});
  assert.equal(await panel.getByLabel('Message Cupcake').inputValue(),'Unsent draft');
  await panel.locator('.nx-chat-empty').filter({hasText:/calling your bluff on “later/}).waitFor();
  await headerOutfit('cupcake-warmup-v1');
  await checkBrand('Cupcake','cupcake-warmup-v1');
  const saved=await writes();
  assert.equal(saved.length,1);
  assert.equal(saved[0].headers['x-cupcake-account-context'],'acc_synthetic_a');
  assert.equal(saved[0].body.expectedRevision,1);
  assert.equal(saved[0].body.confirmed,true);
  assert.deepEqual(saved[0].body.answers,{...initial,guided:{...initial.guided,avatar:'roxy',engagement:'partner',engagementFor:'roxy'}});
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
  await toMode();
  await pressed('Challenge');
  await pick('Back');
  await pick(/^Jade/);
  await pick('Continue');
  const before=await reads();
  await changedElsewhere('knox',3,'focus');
  await page.waitForTimeout(120);
  assert.equal(await reads(),before);
  await modal.getByRole('button',{name:'Save Jade as my coach'}).waitFor();
  await pick('Close setup');
  await panel.getByLabel('Message Matthieu').waitFor();
  // An old client may have changed only the avatar. Ignore mismatched consent.
  await headerOutfit('matthieu-coach');
  await panel.locator('.nx-chat-empty').filter({hasText:/There you are\./}).waitFor();
  await change();
  await toMode();
  await pressed('Coach');
  await pressed('Challenge',false);
  await pick('Close setup');
  await changedElsewhere('roxy',4,'focus');
  await panel.getByLabel('Message Cupcake').waitFor();
  assert.equal(await panel.getByLabel('Message Cupcake').inputValue(),'Unsent draft');
  assert.equal((await writes()).length,1);
  await page.evaluate(()=>localStorage.setItem('cupcake-account-scheme-v1','light'));
  await page.setViewportSize({width:320,height:568});
  await page.goto(base+'cupcake/account?tab=talk');
  await panel.getByRole('heading',{name:'Live voice with Cupcake'}).waitFor();
  await headerOutfit('cupcake-warmup-v1');
  assert.equal(await consent.isChecked(),false);
  await screen('talk');
  await consent.check();
  await changedElsewhere('knox',5,'visibilitychange');
  await panel.getByRole('heading',{name:'Live voice with Matthieu'}).waitFor();
  assert.equal(await consent.isChecked(),false);
  await changedElsewhere('roxy',6,'visibilitychange');
  await panel.getByRole('heading',{name:'Live voice with Cupcake'}).waitFor();
  // Changing only the mode also requires a new choice for optional Talk context.
  await consent.check();
  await change();
  await toMode();
  await pressed('Challenge');
  await pick('Coach');
  await activeOutfit('cupcake-warmup-v1');
  await pick('Save Cupcake as my coach');
  await modal.waitFor({state:'detached'});
  await headerOutfit('cupcake-warmup-v1');
  assert.equal(await consent.isChecked(),false);
  const plain=(await writes())[0].body.answers.guided;
  assert.equal(plain.avatar,'roxy');
  assert.equal(plain.engagement,'coach');
  assert.equal(plain.engagementFor,undefined);
  await change();
  await pick(/^Matthieu/);
  await toMode();
  await pressed('Coach');
  await pick('Playful');
  await pick('Save Matthieu as my coach');
  await modal.waitFor({state:'detached'});
  await headerOutfit('matthieu-coach');
  const spark=(await writes())[1].body.answers.guided;
  assert.equal(spark.engagement,'spark');
  assert.equal(spark.engagementFor,'knox');
  await consent.check();
  await change();
  await pick(/^Matthieu/);
  await pick('Use my usual assistant');
  await modal.waitFor({state:'detached'});
  await panel.getByRole('heading',{name:'Live voice with Matthieu'}).waitFor();
  await panel.getByRole('button',{name:'Choose a coach'}).waitFor();
  assert.equal(await panel.locator('.cc-coach-avatar').count(),0);
  assert.equal(await consent.isChecked(),false);
  const cleared=(await writes())[2].body.answers;
  assert.equal(cleared.coachingStyle,null);
  assert.equal(cleared.guided.avatar,undefined);
  assert.equal(cleared.guided.engagement,undefined);
  assert.equal(cleared.guided.engagementFor,undefined);
  assert.equal(cleared.guided.pronouns,'they');
  assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),0);
  for(const [status,style] of [['draft','direct'],['complete','gentle']]){
    await page.evaluate(({answers,status,style})=>localStorage.setItem('synthetic-intake-server:acc_synthetic_a',
      JSON.stringify({schemaVersion:1,revision:3,status,answers:{...answers,coachingStyle:style}})),{answers:saved[0].body.answers,status,style});
    await page.goto(base+'cupcake/account?tab=chat');
    await panel.getByRole('button',{name:'Choose a coach'}).waitFor();
    await panel.getByLabel('Message Matthieu').waitFor();
    assert.doesNotMatch(await panel.innerText(),/calling your bluff on “later/);
  }
  await page.goto(base+'cupcake/account?tab=chat&syntheticOwner=B');
  await panel.getByRole('button',{name:'Choose a coach'}).waitFor();
  await panel.getByLabel('Message Cupcake').waitFor();
  assert.doesNotMatch(await panel.innerText(),/calling your bluff on “later|Unsent draft/);
  assert.equal(await panel.locator('.cc-coach-avatar').count(),0);
  await page.setViewportSize({width:384,height:752});
  await page.evaluate(answers=>localStorage.setItem('synthetic-intake-server:acc_synthetic_a',
    JSON.stringify({schemaVersion:1,revision:1,status:'complete',answers})),initial);
  await page.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{get:()=> 'Android'}));
  await page.goto(base+'cupcake/account?assistant=cupcake&art=portrait&tab=feed');
  const roster = [
    ['Cupcake','Clara','cupcake-warmup-v1','portrait'],
    ['Jade','Layla','jade','jade'],
    ['Miles','Kai','miles-coach','miles'],
    ['Belle','Savannah','cupcake-coach','belle'],
    ['Sam','Godfrey','sam','sam'],
    ['Sunny','Emma','sunny','sunny'],
    ['Matthieu','Elliot','matthieu-coach','matthieu'],
  ];
  for (const [name,voice,file,slug] of roster) {
    await page.getByRole('button',{name:'Customize Today'}).click();
    await customize.getByRole('button',{name:/Change coach/}).click();
    await pick(new RegExp('^'+name+' ·'));
    await modal.getByText(name+' · Talk voice '+voice).waitFor();
    if (!['Sam','Sunny'].includes(name)) await toMode();
    await pick('Save '+name+' as my coach');
    await modal.waitFor({state:'hidden'});
    await checkBrand(name,file);
    await page.getByText(new RegExp('Assigned voice · '+voice)).waitFor();
    await page.getByRole('button',{name:'Android icon & widget',exact:true}).click();
    const apply=settings.getByRole('link',{name:'Use on Android icon & widget'});
    assert.equal(await apply.getAttribute('href'),'intent://device/'+slug+'#Intent;scheme=cupcake-app;package=ai.hales.cupcake;end');
    if (name==='Cupcake') await screen('saved-settings');
    assert.equal((await writes()).length,1);
    await page.reload();
    await page.getByRole('button',{name:'Talk to '+name,exact:true}).waitFor();
    await checkBrand(name,file);
    assert.equal((await writes()).length,0);
    if (name==='Cupcake') await screen('saved-today');
  }
  assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),0);
  console.log('PASS '+engine.name()+' all seven coaches via Customize, one write per save, next Talk voice, launcher intent, reload');
  assert.deepEqual(errors,[]);
  console.log('PASS '+engine.name()+' account coach selection, explicit mode consent, verified change, safe foreground refresh, clearing, same-name fallback, opt-in goal and isolation');
}finally{await browser.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
