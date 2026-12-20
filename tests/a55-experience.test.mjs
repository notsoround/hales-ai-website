// Real app components, fictional account and records, all external network blocked.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { groceryItems, groceryNotes, checkGroceryItem } from '../src/components/cupcake/groceryChecklist.ts';
import { threadLabel } from '../src/components/cupcake/chatThreadLabels.ts';

const note='Groceries are handled by an external grocery bot; no shopping lists here.';
assert.deepEqual(groceryItems(note),[]);
assert.equal(groceryNotes(note)[0].text,note);
assert.equal(checkGroceryItem(note,0,true),note);
assert.equal(groceryItems('- [ ] '+note).length,1,'explicit tasks remain tasks');
assert.equal(groceryItems('Milk\n- [ ] Eggs\nNotes: ripe fruit').length,2,'ordinary items are retained');
assert.match(threadLabel({id:'a',title:'Same title',createdAt:1796216400},0),/Dec 2|Dec 1/);
assert.notEqual(threadLabel({id:'a',title:'Same title'},0),threadLabel({id:'b',title:'Same title'},1));

const cacheDir=mkdtempSync(path.join(tmpdir(),'cupcake-a55-'));
const server=await createServer({cacheDir,plugins:[{name:'a55-fixture',configureServer(s){s.middlewares.use((req,_res,next)=>{if(['/cupcake/account','/cupcake/account/'].includes(req.url?.split('?')[0])) req.url='/tests/a55-experience-preview.html'+(req.url.includes('?')?req.url.slice(req.url.indexOf('?')):'');next();});}}],define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}}});
await server.listen();
const base='http://127.0.0.1:'+server.httpServer.address().port;
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const browser=await chromium.launch({headless:true});
let checks=0;
async function open(query,width=390,scheme='dark') {
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',colorScheme:scheme});
  const errors=[];const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base||['data:','blob:'].includes(u.protocol)?r.continue():r.abort();});
  await page.addInitScript(s=>localStorage.setItem('cupcake-account-scheme-v1',s),scheme);
  await page.goto(base+'/cupcake/account?rich=1&'+query);
  return {page,context,errors};
}
try {
  if(process.env.A55_CASE !== 'navigation') {
  for(const width of [320,390,412,1280]) for(const scheme of ['dark','light']) {
    const {page,context,errors}=await open('tab=feed&foodError=1',width,scheme);
    await page.getByRole('button',{name:'Retry food log',exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('.nx-say').innerText(),/nothing|Show me a plate|nothing logged/i);
    await page.evaluate(()=>{window.a55Fixture.failFood=false;});
    await page.getByRole('button',{name:'Retry food log',exact:true}).click();
    await page.locator('.nx-food-retry').waitFor({state:'detached'});
    await page.getByRole('tab',{name:/^Sleep/}).first().click();
    await page.getByText('Phone estimate',{exact:false}).first().waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(errors,[]);checks+=4;
    await context.close();
  }
  {
    const {page,context,errors}=await open('tab=feed');
    await page.getByRole('button',{name:'More on Today',exact:true}).click();
    await page.getByRole('button',{name:'Exercise',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Log exercise',exact:true});await dialog.waitFor();
    const input=dialog.getByLabel('What did you do?',{exact:true});
    const box=await input.boundingBox();assert.ok(box&&box.y>0&&box.y+box.height<844,'exercise text field starts onscreen');
    assert.equal(await input.evaluate(el=>el===document.activeElement),false,'opening the sheet does not summon the keyboard');
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.equal(await page.getByRole('button',{name:'Exercise',exact:true}).evaluate(el=>el===document.activeElement),true);
    assert.deepEqual(errors,[]);checks+=4;await context.close();
  }
  {
    const {page,context,errors}=await open('tab=chat');
    const select=page.getByLabel('Saved conversations');await select.locator('option').nth(2).waitFor({state:'attached'});
    const labels=await select.locator('option').allTextContents();assert.notEqual(labels[1],labels[2]);
    await select.selectOption('10000000-0000-4000-8000-000000000077');
    await page.getByRole('button',{name:'Check status',exact:true}).click();
    await page.getByText('No confirmed answer is saved yet.',{exact:false}).waitFor();
    assert.equal(await page.evaluate(()=>window.a55Fixture.actions.some(a=>['quick_chat_begin','quick_chat_create'].includes(a))),false);
    await page.getByRole('button',{name:'Use message in new chat',exact:true}).click();
    assert.equal(await page.locator('.cc-chat textarea').inputValue(),'My original unsent-again question');
    assert.equal(await page.evaluate(()=>window.a55Fixture.actions.some(a=>['quick_chat_begin','quick_chat_create'].includes(a))),false);
    assert.deepEqual(errors,[]);checks+=5;await context.close();
  }
  {
    const {page,context,errors}=await open('tab=library&view=today');
    await page.getByRole('tab',{name:'Review My Day',exact:true}).click();
    const card=page.locator('.cc-planning-saved button').first();await card.waitFor();
    assert.doesNotMatch(await card.innerText(),/##|\*\*/);await card.click();
    await page.locator('.cc-planning-result').getByRole('heading',{name:'A useful day',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Save decision',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Generate closeout',exact:true}).count(),0);
    assert.deepEqual(errors,[]);checks+=4;await context.close();
  }
  {
    const {page,context,errors}=await open('tab=fitness');
    await page.locator('.cc-last-night').getByText('Phone estimate',{exact:false}).waitFor();
    await page.locator('.nx-fitness-weight').getByRole('button',{name:'Full history',exact:true}).click();
    const ranges=page.locator('.cc-weight-history .cc-dashboard-range');
    await ranges.getByRole('button',{name:'30 days',exact:true}).click();
    assert.equal(await ranges.getByRole('button',{name:'30 days',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await ranges.getByRole('button',{name:'7 days',exact:true}).getAttribute('aria-pressed'),'false');
    assert.notDeepEqual(await ranges.getByRole('button',{name:'30 days',exact:true}).evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).boxShadow]),await ranges.getByRole('button',{name:'7 days',exact:true}).evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).boxShadow]));
    assert.deepEqual(errors,[]);checks+=4;await context.close();
  }
  {
    const {page,context,errors}=await open('tab=feed');
    await page.getByRole('button',{name:/^Notifications/}).click();
    await page.getByRole('dialog',{name:'Notifications and recap',exact:true}).getByText('Weight needs a check',{exact:true}).click();
    await page.waitForFunction(()=>document.activeElement?.id==='cc-fitness-weight');
    const weight=await page.locator('#cc-fitness-weight').boundingBox();assert.ok(weight&&weight.y>=0&&weight.y<250,JSON.stringify({weight,scroll:await page.evaluate(()=>scrollY)}));
    assert.deepEqual(errors,[]);checks+=2;await context.close();
  }
  {
    const {page,context,errors}=await open('tab=snap');
    await page.locator('.cc-food-day-row').first().click();
    const dialog=page.getByRole('dialog',{name:'Meal details',exact:true});await dialog.waitFor();
    assert.ok((await dialog.locator(':scope > h3').innerText()).length<=64);
    await dialog.getByText('Full meal description',{exact:true}).click();
    await dialog.getByText(/Full original wording is retained here/).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Year',exact:true}).click();
    await page.getByRole('button',{name:'Open current month →',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Month',exact:true}).getAttribute('aria-pressed'),'true');
    assert.deepEqual(errors,[]);checks+=3;await context.close();
  }
  }
  {
    const {page,context,errors}=await open('tab=week&talkDeepDetail=1');
    const row=page.locator('.cc-dashboard-entry[data-signal-id="synthetic-deep-detail"]');await row.waitFor();await page.evaluate(()=>document.fonts.ready);
    await row.scrollIntoViewIfNeeded();
    await row.evaluate(el=>el.addEventListener('click',()=>{window.clickedSignalPosition={y:scrollY,top:el.getBoundingClientRect().top,id:el.getAttribute('data-signal-id')};},{once:true,capture:true}));
    await row.click();const before=await page.evaluate(()=>window.clickedSignalPosition);
    const back=page.locator('.cc-dashboard-detail .cc-detail-head button');await back.waitFor();
    assert.equal(await page.evaluate(()=>scrollY),0);
    assert.ok((await back.boundingBox()).y<400);
    await back.click();await row.waitFor();
    // Layout can settle at the document bottom after return. Preserve the selected signal within one touch target.
    await page.waitForFunction(position=>{const control=document.activeElement;return control?.getAttribute('data-signal-id')===position.id&&Math.abs(control.getBoundingClientRect().top-position.top)<44;},before);
    if(before.y>500)assert.ok(await page.evaluate(()=>scrollY)>500);

    assert.deepEqual(errors,[]);checks+=3;await context.close();
  }
  console.log(`PASS ${checks} phone UX checks plus grocery/label regressions; fictional data, no external requests.`);
} finally {await browser.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});}
