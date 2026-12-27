// Actual receipt and meal screens, synthetic account data. No photo analysis or bank writes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-receipt-courses-'));
const server = await createServer({ cacheDir, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"' },
  plugins: [{ name:'synthetic-receipt-courses', configureServer(s) { s.middlewares.use((req,_res,next) => {
    if (req.url?.split('?')[0]==='/cupcake/account') req.url='/tests/account-receipt-navigation-preview.html';
    next();
  }); } }], server: { host:'127.0.0.1', port:0, hmr:false, fs:{ allow:[process.cwd(),realpathSync('node_modules')] } } });
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const {chromium,webkit} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const key = code => 'meal_' + code.repeat(32);
const root = key('a'), main = key('b'), last = key('c');
const meals = ['Potato empanadas','Chickpea curry','Mango lassi','Unrelated meal with a very long description '.repeat(4)].map((description,index) => ({
  id:key('abcd'[index]), description, total:{calories:[210,330,120,420][index]}, status:'ready', imageStored:false,
  sheetLoggedAt:'2025-12-14T01:00:00Z', consumedAt:'2025-12-14T01:' + index + '0:00Z',
  ...(index===1 || index===2 ? {mealGroupId:root,sameMealAs:index===1?root:main} : {}),
})).reverse();

async function exercise(engine,width) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({viewport:{width,height:752},serviceWorkers:'block'});
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    // WebKit cannot seed the unrelated legacy recorder's Blob fixture.
    if (engine===webkit) await page.addInitScript(()=>sessionStorage.setItem('synthetic-legacy-seeded','1'));
    await page.route('**/*', r => {
      const u=new URL(r.request().url());
      if (u.origin===base||u.protocol==='data:'||u.protocol==='blob:') return r.continue();
      errors.push('external request'); return r.abort();
    });
    await page.goto(base+'/cupcake/account?tab=library&view=receipts');
    const workspace=page.locator('.cc-receipts:visible');
    const openReceipt=workspace.getByRole('button',{name:/Harbor Bakery/});
    await workspace.getByRole('group',{name:'Filter saved receipts'}).getByRole('button',{name:/^Matched/}).click();
    await openReceipt.waitFor();
    await page.evaluate(({meals,last})=>{
      const fallback=window.syntheticReceiptNavigation;
      const state=window.courseFixture={linkedMealId:null,suggestedMealId:last,writes:[]};
      window.syntheticReceiptNavigation=(owner,body)=>{
        if (body.action==='food_get') return {meal:meals.find(row=>row.id===body.mealId)};
        if (!['receipt_meal_set','receipt_meal_choices'].includes(body.action)) return fallback(owner,body);
        if (body.action==='receipt_meal_set') {
          state.writes.push([body.previousMealId,body.mealId]);
          if (state.linkedMealId===body.previousMealId) state.linkedMealId=body.mealId;
        }
        return {linkedMealId:state.linkedMealId, suggestedMealId:state.suggestedMealId, meals, truncated:false};
      };
    }, {meals,last});
    await openReceipt.click();
    const section=workspace.locator('.cc-receipt-meal-link');
    const button=name=>section.getByRole('button',{name,exact:true});
    const suggestion=section.getByRole('region',{name:'Suggested meal'});
    await suggestion.getByText('3 courses · ≈660 kcal').waitFor();
    assert.deepEqual(await suggestion.getByRole('listitem').allTextContents(),['Potato empanadas','Chickpea curry','Mango lassi']);
    await button('Link whole meal').click();
    const linked=section.getByText('Linked meal · 3 courses · Potato empanadas',{exact:true});
    await linked.click();
    await button('View meal').click();
    const dialog=page.getByRole('dialog',{name:'Meal details'});
    await dialog.locator('.cc-meal-courses summary').click();
    await dialog.getByRole('button',{name:/Chickpea curry/}).click();
    await dialog.getByRole('heading',{name:'Chickpea curry'}).waitFor();
    await dialog.getByRole('button',{name:'Close meal details'}).click();
    await button('Unlink meal').click();
    const select=section.getByRole('combobox');
    await select.waitFor();
    assert.equal(await select.locator('option').count(),3,'placeholder, one separate meal and one group');
    await select.selectOption(root);
    await section.getByText('3 courses · ≈660 kcal').waitFor();
    assert.ok(await section.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'picker and meal preview must fit the card');
    await button('Link whole meal').click();
    await linked.waitFor();
    await workspace.getByRole('button',{name:'Close receipt',exact:true}).click();
    await page.evaluate(id=>{window.courseFixture.linkedMealId=id;},main);
    await openReceipt.click();
    await linked.click();
    await button('Unlink meal').click();
    await select.waitFor();
    assert.deepEqual(await page.evaluate(()=>window.courseFixture.writes),[[null,root],[root,null],[null,root],[main,null]]);
    assert.deepEqual(await page.evaluate(()=>window.receiptNavFixture.confirms),[]);
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),width,'group suggestion, manual link, course details, legacy unlink and no bank match.');
  } finally { await browser.close(); }
}
try {
  await exercise(chromium,320);
  await exercise(webkit,390);
} finally {
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
