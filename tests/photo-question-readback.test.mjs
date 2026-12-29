// A verified edit in meal details also closes the question on the photo receipt.
// Synthetic account only. No provider, production or external network requests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-question-readback-'));
const fixture = '/tests/account-photo-meal-preview.html';
const server = await createServer({
  cacheDir, envDir:false, define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  optimizeDeps:{ entries:[fixture.slice(1)] },
  plugins:[{ name:'photo-readback', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url.split('?')[0] === '/cupcake/account') req.url = fixture;
      next();
    });
  }}],
  server:{host:'127.0.0.1',port:0,hmr:false,fs:{ allow:[process.cwd(),realpathSync('node_modules')] }},
});
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:'+server.httpServer.address().port;
  browser = await (process.env.PLAYWRIGHT_BROWSER==='webkit'?webkit:chromium).launch();
  for (const scenario of ['same calories','changed calories','another pending question','structured answer']) {
    const page = await browser.newPage({viewport:{width:384,height:752},serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      return url.origin===origin || ['data:','blob:'].includes(url.protocol) ? route.continue() : route.abort();
    });
    page.setDefaultTimeout(12000);
    await page.goto(origin+'/cupcake/account?followup&layout&count=0');
    const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
    await button('Take meal photo').waitFor();
    await page.waitForFunction(()=>!document.querySelector('button')?.disabled);
    const data=await page.evaluate(scenario=>{
      const original=window.fetch;
      window.fetch=async(input,init)=>{
        const response=await original(input,init);
        if(typeof init?.body!=='string' || JSON.parse(init.body).action!=='food_get')return response;
        const payload=await response.json();
        if(scenario==='same calories')payload.meal.total={calories:415,protein_g:16};
        if(scenario==='another pending question' && payload.meal.adjustment.adjusted)
          payload.meal.photoClarification={status:'pending',revision:1,question:'Which side?',
            options:[{id:'choice_a',label:'Rice'},{id:'choice_b',label:'Salad'}]};
        return Response.json(payload);
      };
      const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;
      canvas.getContext('2d').fillRect(0,0,16,16);
      return canvas.toDataURL('image/png').split(',')[1];
    },scenario);
    await page.getByLabel('Choose meal photo file').setInputFiles({
      name:'meal.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
    await button('Close photo question').click();
    // An update for another account, meal or course must leave this receipt alone.
    await page.evaluate(async()=>{
      const {publishPhotoReadback}=await import('/src/components/cupcake/photoClarification.ts');
      const {sessionSnapshot}=await import('/src/components/cupcake/accountSession.ts');
      const {generation}=sessionSnapshot();
      const [meal]=window.photoFixture.meals();
      const update={...meal,photoClarification:undefined,total:{calories:765}};
      publishPhotoReadback(generation+1,update);
      publishPhotoReadback(generation,{...update,id:'a-different-meal'});
      publishPhotoReadback(generation,{...update,mealGroupId:'a-different-course'});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    });
    await button('Quick question').waitFor();
    assert.equal(await page.getByText('765 kcal (estimate)').count(),0);
    await button('View saved meal').click();
    const details=page.getByRole('dialog',{name:'Meal details',exact:true});
    const receipt=page.locator('.cc-account-photo-receipt');
    await button('Quick question',details).waitFor();
    const structured=scenario==='structured answer';
    const changed=scenario==='another pending question';
    if(structured) {
      await button('Quick question',details).click();
      await button('Black beans').click();
    } else {
      await button('Add a meal note',details).click();
      await details.getByRole('textbox').fill('Mushroom filling.');
      await button('Recalculate meal',details).click();
      await button('Save revised meal',details).click();
      await button('Update meal note',details).waitFor();
    }
    const kcal=structured?520:415;
    await details.getByText(kcal+' kcal',{exact:true}).waitFor();
    assert.equal(await button('Quick question',details).count(),Number(changed),'Details must use the latest question');
    await button('Close meal details').click();
    await receipt.getByText(kcal+' kcal (estimate)',{exact:true}).waitFor();
    assert.equal(await button('Quick question',receipt).count(),Number(changed),'Receipt must use the latest question');
    if(changed){
      await button('Quick question',receipt).click();
      await page.getByRole('dialog',{name:'Which side?',exact:true}).waitFor();
    }
    const actions=await page.evaluate(()=>window.photoFixture.requests.map(r=>r.body.action));
    const save=structured?'food_photo_clarification_set':'food_adjustment_apply';
    assert.equal(actions.filter(a=>a===save).length,1);
    assert.equal(actions.slice(actions.indexOf(save)+1).filter(a=>a==='food_get').length,1);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS simulated meal details and photo receipt agree · '+scenario);
  }
} finally {
  await browser?.close();await server.close();rmSync(cacheDir,{recursive:true,force:true});
}
