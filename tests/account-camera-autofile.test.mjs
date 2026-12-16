// Labs camera-autofile: the Food button camera files a confident guess itself after a countdown.
// Local-only normal account shell. The printed receipt is generated on a canvas.
// No camera permission, actual documents, external inference or bank traffic.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir=mkdtempSync(join(tmpdir(),'cupcake-autofile-test-'));
const server=await createServer({cacheDir,define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  optimizeDeps:{include:['lucide-react','tesseract.js','@mediapipe/tasks-vision']},
  plugins:[{name:'synthetic-account',configureServer(s){s.middlewares.use((req,res,next)=>{
    if(req.url?.split('?')[0]==='/cupcake/account')req.url='/tests/account-browser-preview.html';
    next();
  });}}],server:{host:'127.0.0.1',port:0,hmr:false}});
await server.listen();
const origin='http://127.0.0.1:'+server.httpServer.address().port;
try {
  for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]]) {
    if(process.env.CAPTURE_ENGINE && process.env.CAPTURE_ENGINE!==name) continue;
    const browser=await engine.launch();
    try {
      const page=await browser.newPage({viewport:{width:390,height:844}}), external=[], errors=[];
      const diagnostics = [];
      page.on('requestfailed',r=>diagnostics.push([new URL(r.url()).pathname,r.failure()?.errorText]));
      page.on('console',m=>{if(m.type()==='error')diagnostics.push(m.text().slice(0,130));});
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',route=>{
        const u=new URL(route.request().url());
        if((u.protocol==='http:'||u.protocol==='https:')&&u.origin!==origin){external.push(u.hostname);return route.abort();}
        return route.continue();
      });
      await page.addInitScript(()=>{
        sessionStorage.setItem('synthetic-legacy-seeded','1'); // This fixture exercises camera routing, not the legacy audio migration.
        if (!localStorage.getItem('synthetic-account-server')) localStorage.setItem('synthetic-account-server','acc_synthetic_a');
      });
      await page.goto(origin+'/cupcake/account?tab=feed&rich=1');
      const center=page.locator('nav button[data-nav="snap"]');
      await center.waitFor({timeout:35000}).catch(async error=>{
        diagnostics.push(await page.evaluate(()=>({requests:performance.getEntriesByType('resource').length,
          last:performance.getEntriesByType('resource').slice(-5).map(r=>r.name.split('/').pop()),
          boot:typeof window.accountFixture,html:document.scripts.length})));
        throw Error(name+' account screen: '+(await page.locator('body').innerText()).slice(0,260)+'; JS: '+errors.join(' | ')+'; '+JSON.stringify(diagnostics.slice(-5))+'; '+error);
      });
      await page.evaluate(()=>{
        const base=window.fetch.bind(window); window.capturePosts=[];
        window.fetch=async(input,init)=>{
          const url=new URL(input instanceof Request?input.url:input,location.href);
          if(url.origin!=='https://automate.hales.ai')return base(input,init);
          const body=JSON.parse(init?.body||'{}');
          if(['/api/account/receipts/photo','/api/account/food/photo/analyze'].includes(url.pathname)){
            window.capturePosts.push({path:url.pathname,id:body.request_id,image:body.image,note:body.note,kind:body.meal_kind});
            // A stopped upload leaves the actual scoped draft available to retry.
            return Response.json({ok:false,error:'synthetic_upload_unavailable'},{status:503});
          }
          return base(input,init);
        };
      });
      const images=await page.evaluate(()=>{
        const c=document.createElement('canvas'); c.width=800;c.height=900;
        const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,800,900);
        ctx.fillStyle='#161616';ctx.font='bold 44px monospace';
        ['FARM MARKET','SALES RECEIPT','APPLES       12.00','SUBTOTAL     12.00','TAX           0.84','TOTAL        12.84','CASH         20.00','CHANGE DUE    7.16'].forEach((line,i)=>ctx.fillText(line,60,100+i*88));
        const receipt=c.toDataURL('image/png').split(',')[1];
        ctx.fillStyle='white';ctx.fillRect(0,0,800,900);ctx.fillStyle='#161616';
        ['Nutrition Facts','Serving size 15 chips','Amount per serving','Calories   160','Total Fat   8g','Sodium  150mg','NET WT  8 OZ','$2.00'].forEach((line,i)=>ctx.fillText(line,60,100+i*88));
        const label=c.toDataURL('image/png').split(',')[1];
        ctx.fillStyle='#777';ctx.fillRect(0,0,800,900);
        const blank=c.toDataURL('image/png').split(',')[1];
        c.width=940;c.height=800;ctx.fillStyle='#150e35';ctx.fillRect(0,0,940,800);
        ctx.fillStyle='white';ctx.fillRect(145,105,590,390);ctx.fillStyle='black';ctx.font='bold 31px Arial';
        ['Nutrition Facts','8 servings per container','Serving Size 1 oz (28 g)','Calories 160','Amount per serving','Total Fat 8g']
          .forEach((line,i)=>ctx.fillText(line,155,158+i*55));
        return {receipt,label,blank,bag:c.toDataURL('image/png').split(',')[1]};
      });
      const asFile=data=>({name:'capture.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
      const routes=()=>page.evaluate(()=>window.capturePosts.map(r=>r.path));
      const choose=async data=>{await center.click();const camera=page.getByRole('dialog',{name:'Camera'});
        await camera.locator('input[type=file]:not([capture])').setInputFiles(asFile(data));};
      const preview=page.getByRole('dialog',{name:'Review capture'});
      await page.evaluate(()=>import('/src/components/cupcake/labsFlags.ts').then(m=>m.writeLab('camera-autofile',true)));
      // Pause native recognition mid-read. Even a late confident result cannot submit the old shot.
      await page.evaluate(()=>{window.TextDetector=class {detect(){return new Promise(resolve=>{window.releaseRecognition=()=>resolve([{rawValue:'RECEIPT TOTAL TAX 12.99'}]);});}};});
      await choose(images.receipt);
      await page.waitForFunction(()=>typeof window.releaseRecognition==='function');
      await preview.getByRole('button',{name:'Retake'}).focus();
      await page.keyboard.down('Space');
      await page.evaluate(()=>{window.releaseRecognition();delete window.TextDetector;});
      await page.waitForTimeout(3300);
      assert.equal((await routes()).length,0,'holding Retake by keyboard blocks late recognition and automatic filing');
      await page.keyboard.up('Space');
      const retaking=page.getByRole('dialog',{name:'Camera',exact:true});
      await retaking.getByLabel('Choose photo from library').dispatchEvent('cancel',{bubbles:true});
      await preview.getByRole('button',{name:'Choose where it goes'}).waitFor();
      await page.waitForTimeout(3300);
      assert.equal((await routes()).length,0,'late recognizer cannot submit after cancelling the picker');
      await page.keyboard.press('Escape');
      // 1. A receipt is recognised, announced, and filed in Receipts with no tap.
      await choose(images.receipt);
      await preview.getByText('This looks like a receipt.').waitFor({timeout:80000});
      await preview.getByText(/Saving to Receipts in [1-3]…/).waitFor();
      await page.waitForFunction(()=>window.capturePosts.some(r=>r.path==='/api/account/receipts/photo'),null,{timeout:15000});
      assert.equal(await preview.count(),0,'the review closes after filing');
      assert.equal(await page.getByRole('tab',{name:'Receipts',exact:true}).getAttribute('aria-selected'),'true');
      assert.ok(!(await routes()).includes('/api/account/food/photo/analyze'),'nothing went to the meal estimator');
      // 2. One tap on a correction files it elsewhere instead, before the countdown ends.
      await choose(images.receipt);
      await preview.getByText('This looks like a receipt.').waitFor({timeout:80000});
      await preview.getByRole('button',{name:'It’s a meal'}).click();
      await page.waitForFunction(()=>window.capturePosts.some(r=>r.path==='/api/account/food/photo/analyze'),null,{timeout:15000});
      // 3. "Let me choose" stops the countdown and shows the usual chooser.
      const posts=()=>page.evaluate(()=>window.capturePosts.length);
      const before=await posts();
      await choose(images.receipt);
      await preview.getByText('This looks like a receipt.').waitFor({timeout:80000});
      await preview.getByRole('button',{name:'Let me choose'}).click();
      await page.waitForTimeout(4200);
      assert.equal(await preview.getByRole('radio',{name:'Receipt',exact:true}).isChecked(),true);
      assert.equal(await posts(),before,'nothing filed while choosing');
      await preview.getByRole('button',{name:'Retake'}).click();
      await page.keyboard.press('Escape');
      assert.equal(await preview.getByRole('radio',{name:'Receipt',exact:true}).isChecked(),true,'abandoning a retake restores the original selection');
      await preview.getByRole('button',{name:'Save and read receipt'}).waitFor();
      await page.keyboard.press('Escape');
      // 4. Retake during the confident countdown. Only the replacement can be sent.
      await choose(images.receipt);
      await preview.getByText('This looks like a receipt.').waitFor({timeout:80000});
      await preview.getByText('Saving to Receipts in 1…',{exact:false}).waitFor();
      const retake = await preview.getByRole('button',{name:'Retake'}).boundingBox();
      assert.ok(retake);
      await page.mouse.move(retake.x + retake.width / 2, retake.y + retake.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(1250);
      assert.equal(await posts(),before,'a Retake press before the deadline blocks automatic submission while held');
      await page.mouse.up();
      const resumed=page.getByRole('dialog',{name:'Camera',exact:true});
      await resumed.getByLabel('Choose photo from library').setInputFiles(asFile(images.blank));
      await preview.getByText(/Couldn’t tell what this is/).waitFor({timeout:80000});
      assert.equal(await preview.getByRole('radio',{name:'Other',exact:true}).isChecked(),false,'an unsure photo is not preselected as Other');
      assert.equal(await preview.getByRole('button',{name:'Choose where it goes'}).isDisabled(),true,'the main button waits for a choice');
      await page.waitForTimeout(3500);
      assert.equal(await preview.count(),1,'an unsure photo is never filed by itself');
      assert.equal(await posts(),before,'a replaced countdown or classifier cannot file the discarded receipt');
      await preview.getByRole('radio',{name:'Receipt',exact:true}).check();
      await preview.getByRole('button',{name:'Save and read receipt'}).click();
      await page.waitForFunction(expected=>window.capturePosts.length>=expected,before+1);
      assert.equal(await posts(),before+1,'only one replacement upload');
      const uploadedReplacement = await page.evaluate(async image => {
        const {prepareFoodImage} = await import('/src/components/cupcake/prepareFoodImage.ts');
        const bytes = Uint8Array.from(atob(image), ch => ch.charCodeAt(0));
        const expected = await prepareFoodImage(new File([bytes], 'replacement.png', {type: 'image/png'}));
        return window.capturePosts.at(-1).image === expected && window.capturePosts[0].image !== expected;
      }, images.blank);
      assert.ok(uploadedReplacement, 'the uploaded bytes are from the retake');
      // Nutrition Facts with a price and "Amount" + "Total" used to count as a receipt.
      const printed=await page.evaluate(async()=>{
        const {printedCapture}=await import('/src/components/cupcake/camera/classifyCapture.ts');
        return [
          'Nutrition\nFacts\nAmount per serving Calories 160 Total Fat 8g $2.00',
          'POTATO CHIPS NET WT. 8 oz',
          'INGREDIENTS: CORN, OIL, SALT. Serving size 50g',
          'INGREDIENTS: POTATOES, VEGETABLE OIL (CORN, SUNFLOWER AND/OR CANOLA OIL), AND SALT.',
          'Nutrition Facts on website. CHIPS 2.00 SUBTOTAL 2.00 TAX 0.10 TOTAL 2.10 VISA',
          'CHIPS 2.00 COOKIES 3.00',
          'INGREDIENTS WATER SODIUM LAURETH SULFATE GLYCERIN SHAMPOO NET WT 8.00 OZ',
          'NET WT 2oz Body wash'
        ].map(printedCapture);
      });
      assert.deepEqual(printed,['package','package','package','package','receipt',null,null,null]);
      const onBag=await page.evaluate(async data=>{
        const {classifyCapture}=await import('/src/components/cupcake/camera/classifyCapture.ts');
        const file=new File([Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))],'bag.png',{type:'image/png'});
        const classify=printOnly=>classifyCapture(file,new AbortController().signal,printOnly);
        return [await classify(true),await classify(false)];
      },images.bag);
      assert.deepEqual(onBag,['package','package'],'small panel on foil is read before a Meal or Auto guess');
      const portion=preview.getByRole('region',{name:'Food label'});
      const button=name=>preview.getByRole('button',{name,exact:true});
      const start=await posts();
      await choose(images.label);
      await portion.waitFor({timeout:80000});
      assert.equal(await button('Snack').getAttribute('aria-pressed'),'true');
      await page.waitForTimeout(3300);
      assert.equal(await posts(),start,'auto-file waits for the user to say how much');
      await button('Meal').click();
      await button('Retake').click();
      await page.keyboard.press('Escape');
      await portion.waitFor();
      assert.equal(await button('Meal').getAttribute('aria-pressed'),'true');
      await button('Snack').click();
      await button('½ serving').click();
      const expectAmount=async(n,amount,kind)=>{
        await page.waitForFunction(expected=>window.capturePosts.length>=expected,start+n);
        assert.equal(await posts(),start+n,'one submission per package');
        const sent=await page.evaluate(()=>{const {path,note,kind}=window.capturePosts.at(-1);return {path,note,kind};});
        assert.equal(sent.path,'/api/account/food/photo/analyze');
        assert.equal(sent.kind,kind);
        assert.equal(sent.note,'Packaged food. I ate '+amount+'. Use Nutrition Facts per serving.');
      };
      await expectAmount(1,'half a labeled serving','snack');
      // A bad native guess can be corrected in one press before the timer expires.
      await page.evaluate(()=>{window.TextDetector=class {async detect(){return [{rawValue:'RECEIPT TOTAL TAX 12.99'}];}};});
      await choose(images.label);
      await preview.getByText('This looks like a receipt.').waitFor();
      await button('Food label').focus();
      await page.keyboard.down('Space'); await page.waitForTimeout(3200);
      assert.equal(await posts(),start+1);
      await page.keyboard.up('Space');
      await button('Meal').click();
      await button('2 servings').click();
      await expectAmount(2,'2 labeled servings',undefined);
      await page.evaluate(async()=>{
        const m=await import('/src/components/cupcake/labsFlags.ts');m.writeLab('camera-autofile',false);
        window.TextDetector=class {async detect(){return [{rawValue:'TORTILLA CHIPS'},{rawValue:'NET WT 7 oz'}];}};
      });
      await choose(images.blank);
      await portion.waitFor();
      await button('Change type').click();
      await preview.getByRole('radio',{name:'Receipt',exact:true}).check();
      await button('Save and read receipt').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await posts(),start+2,'changing type and closing does not file anything');
      await choose(images.blank);
      await button('1 serving').click();
      await expectAmount(3,'1 labeled serving','snack');
      // An unreadable wrapper remains recoverable from the local Other shelf.
      await page.evaluate(()=>{delete window.TextDetector;});
      await choose(images.blank);
      await preview.getByText(/Couldn’t tell what this is/).waitFor();
      await button('Food label').click();
      await button('Change type').click();
      await preview.getByRole('radio',{name:'Other',exact:true}).check();
      await button('Keep on this device').click();
      await page.locator('summary').filter({hasText:'Photos on this device (1)'}).click();
      await page.getByRole('button',{name:'Food label',exact:true}).click();
      assert.equal(await posts(),start+3);
      await page.getByRole('button',{name:'Whole pack',exact:true}).click();
      await expectAmount(4,'the whole package','snack');
      assert.deepEqual(external,[]); assert.deepEqual(errors,[]);
      console.log(name+' passed package OCR, serving notes, receipt override and local Food label recovery with auto-file on and off');
      console.log(name+' passed camera auto-file: receipt filed, late OCR ignored on retake, cancelled picker restores original, countdown replacement uploads exactly once');
    } finally {await browser.close();}
  }
} finally {await server.close();rmSync(cacheDir,{recursive:true,force:true});}
