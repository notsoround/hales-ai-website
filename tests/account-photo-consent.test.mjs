import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-photo-consent-'));
const server = await createServer({
  cacheDir,
  define: {
    'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"',
    'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY': '"true"',
    'import.meta.env.VITE_CUPCAKE_ACCOUNT_AI_CONSENT': '"false"',
  },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  plugins: [{
    name: 'synthetic-photo-consent', enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-photo-meal-preview.html';
        next();
      });
    },
    transform(code, id) {
      if (!id.endsWith('/tests/account-photo-meal-preview.tsx')) return;
      // Use the real account permission dialog alongside the isolated meal fixture.
      return code + `
        import { DescriptionNutrition } from '../src/components/cupcake/DescriptionNutrition';
        import { AccountAiControls, AccountAiReview } from '../src/components/cupcake/AccountAiControls';
        import { aiSharing } from '../src/components/cupcake/accountMode';
        createRoot(document.body.appendChild(document.createElement('div'))).render(<><AccountAiReview guard={aiSharing}/>{location.search==='?sharing' && <AccountAiControls guard={aiSharing}/>}
          {location.search==='?sharing' && <DescriptionNutrition seed="synthetic" description="Old meal" onSave={async()=>{}}/>}</>);
      `;
    },
  }],
});
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;

async function exercise(browser, picker) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia: async () => { throw new DOMException('Synthetic camera denial', 'NotAllowedError'); },
    } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.goto(base + '/cupcake/account' + (picker ? '' : '?followup'));
  await page.getByRole('button', { name: 'Take meal photo', exact: true }).waitFor();
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    canvas.getContext('2d').fillRect(0, 0, 24, 24);
    return canvas.toDataURL().split(',')[1];
  });
  if (!picker) await page.getByRole('button', { name: 'Camera and food log' }).click();
  await page.getByLabel(picker ? 'Choose meal photo file' : 'Choose photo from library')
    .setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  const preview = page.getByRole('dialog', { name: picker ? 'Review food photo' : 'Review capture', exact: true });
  const meal = preview.getByRole('radio', { name: 'Meal', exact: true });
  const log = preview.getByRole('button', { name: 'Log meal', exact: true });
  const sharing = page.getByRole('dialog', { name: 'Meal estimates and images', exact: true });
  await meal.check();
  const original = await preview.getByAltText('New photo').getAttribute('src');
  for (const decision of ['Keep off', 'Allow for this tab']) {
    await log.click();
    await sharing.getByRole('button', { name: decision, exact: true }).click();
    await sharing.waitFor({ state: 'detached' });
    await log.waitFor();
    assert.equal(await meal.isChecked(), true);
    assert.equal(await preview.getByAltText('New photo').getAttribute('src'), original);
    assert.equal(await page.getByText(/Sharing is off|Check saved photo|Keep this request/).count(), 0);
    assert.deepEqual(await page.evaluate(async () => {
      const fixture = window.photoFixture;
      return [(await fixture.choices()).length, (await fixture.drafts()).length,
        fixture.requests.filter(r => r.route.endsWith('/food/photo/analyze') || r.body.action === 'food_photo_status').length];
    }), [0, 0, 0]);
  }
  if (picker) await page.evaluate(() => { window.photoFixture.mode = 'lost'; });
  await log.click();
  await page.waitForFunction(() => window.photoFixture.savedCallbacks === 1);
  assert.deepEqual(await page.evaluate(async () => {
    const fixture = window.photoFixture;
    return [fixture.requests.filter(r => r.route.endsWith('/food/photo/analyze')).length,
      fixture.persistedBeforeUpload, fixture.meals().length, (await fixture.drafts()).length];
  }), [1, true, 1, 0]);
  assert.deepEqual(errors, []);
  await context.close();
}

async function rememberAnalysis(browser) {
  const context = await browser.newContext({ viewport: { width: 360, height: 700 }, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const errors = [];
  const openPage = async () => {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.goto(base + '/cupcake/account?sharing');
    await page.getByRole('button', {name:'Review Meal estimates and images'}).waitFor();
    return page;
  };
  const review = async (page, remember) => {
    await page.getByRole('button', {name:'Review Meal estimates and images'}).click();
    const prompt = page.getByRole('dialog', {name:'Meal estimates and images'});
    const rememberBox = prompt.getByRole('checkbox',{name:/Remember on this device/});
    assert.equal(await rememberBox.isChecked(),false);
    if (remember) await rememberBox.check();
    await prompt.getByRole('button',{name:remember?'Allow and remember':'Allow for this tab'}).click();
    await page.getByRole('button',{name:'Turn off Meal estimates and images'}).waitFor();
  };
  const choice = page => page.getByText('On in this browser until sign-out', {exact:true});
  const off = page => page.getByRole('button',{name:'Review Meal estimates and images'});
  const page = await openPage();
  await page.evaluate(()=>localStorage.setItem('cupcake-account-lock-v1',crypto.randomUUID()));
  await review(page,false);
  await page.reload();
  await off(page).waitFor();
  await review(page,false);
  const other = await openPage();
  await review(other,true);
  await choice(page).waitFor();
  await other.evaluate(async()=>{
    const { aiSharing } = await import('/src/components/cupcake/accountMode.ts');
    window.delayedSend = aiSharing.authorize('food/photo/analyze', {}, 'acc_photo_a');
  });
  await page.bringToFront();
  await page.getByRole('button',{name:'Turn off Meal estimates and images'}).click();
  await off(other).waitFor();
  assert.ok(await other.evaluate(()=>{try { window.delayedSend(); return false; } catch { return true; }}));
  await other.close();
  await review(page,true);
  await page.evaluate(async()=>{
    const {personalStorage}=await import('/src/components/cupcake/personalStorage.ts');
    personalStorage('localStorage').setItem('cupcake-description-review-synthetic',JSON.stringify({description:'Old draft',accepted:false}));
  });
  await page.clock.setFixedTime(new Date(Date.now() + 24*3600000));
  await page.reload();
  await choice(page).waitFor();
  assert.equal(await page.getByRole('button',{name:/^Turn off /}).count(),1);
  await page.getByText('Old draft',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Estimate nutrition'}).waitFor();
  assert.equal(await page.evaluate(()=>window.photoFixture.requests.filter(r=>r.route.endsWith('/food/photo/analyze')).length),0);
  const input = page.getByLabel('Choose meal photo file');
  const image = await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  await input.setInputFiles({name:'new.png', mimeType:'image/png', buffer:Buffer.from(image,'base64')});
  const photo = page.getByRole('dialog',{name:'Review food photo'});
  // The local classifier can send an unambiguous plate straight to the
  // uploader. Ambiguous or printed material always gets a category review.
  await page.waitForFunction(()=>window.photoFixture.savedCallbacks===1 || document.querySelector('dialog[open]'));
  if (await photo.isVisible()) {
    await photo.getByRole('radio',{name:'Meal',exact:true}).check();
    await photo.getByRole('button',{name:'Log meal',exact:true}).click();
  }
  assert.equal(await page.getByRole('dialog',{name:'Meal estimates and images'}).count(),0);
  await page.waitForFunction(()=>window.photoFixture.savedCallbacks===1);
  assert.equal(await page.evaluate(()=>window.photoFixture.requests.filter(r=>r.route.endsWith('/food/photo/analyze')).length),1);
  assert.equal(await page.evaluate(()=>window.photoFixture.requests.filter(r=>r.body.action==='food_description_estimate').length),0);
  for (const label of ['Read receipts','Transcripts and summaries']) {
    await page.getByRole('button',{name:'Review '+label}).click();
    const prompt = page.getByRole('dialog',{name:label});
    await prompt.getByRole('checkbox',{name:/Remember on this device/}).check();
    await prompt.getByRole('button',{name:'Allow and remember'}).click();
  }
  await page.reload();
  await choice(page).first().waitFor();
  assert.equal(await choice(page).count(),3);
  await page.getByRole('button',{name:'Turn off Read receipts'}).click();
  await page.reload();
  await choice(page).first().waitFor();
  assert.equal(await choice(page).count(),2);
  await page.getByRole('button',{name:'Review Read receipts'}).waitFor();
  await page.evaluate(async()=>window.photoFixture.switchOwner('B'));
  await off(page).waitFor();
  await page.evaluate(async()=>window.photoFixture.switchOwner('A'));
  await off(page).waitFor();
  await review(page,true);
  await page.evaluate(()=>localStorage.setItem('cupcake-account-lock-v1',crypto.randomUUID()));
  await page.reload();
  await off(page).waitFor();
  await review(page,true);
  await page.evaluate(()=>{
    const key = Object.keys(localStorage).find(k=>k.endsWith(':analysis-choice-v1:meals'));
    const data = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key,JSON.stringify({...data,notice:'old-disclosure'}));
  });
  await page.reload();
  await off(page).waitFor();
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value) {
      if (key.includes('analysis-choice')) throw new Error('Synthetic blocked storage');
      return write.call(this,key,value);
    };
  });
  await off(page).click();
  const dialog = page.getByRole('dialog',{name:'Meal estimates and images'});
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button',{name:'Allow and remember'}).click();
  await dialog.getByRole('alert').waitFor();
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button',{name:'Allow for this tab'}).click();
  await page.getByText('On in this tab',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  await context.close();
}

try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      await exercise(browser, false);
      await exercise(browser, true);
      await rememberAnalysis(browser);
      console.log('PASS', engine.name(), 'remembered meal analysis, single upload, cross-tab revocation, account and notice isolation, storage denial.');
      console.log('PASS', engine.name(), 'meal review survives denial and approval. One explicit upload, including lost-response recovery.');
    } finally { await browser.close(); }
  }
} finally { await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
