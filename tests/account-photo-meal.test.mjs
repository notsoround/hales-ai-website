import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-photo-meal-'));
const server = await createServer({ cacheDir, plugins: [{ name: 'synthetic-photo-account', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-photo-meal-preview.html'; next(); }); } }], define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true });
async function open(search = '') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base || route.request().url().startsWith('data:') ? route.continue() : route.abort());
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/cupcake/account' + search); await page.getByRole('button', { name: 'Take meal photo', exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('button')?.disabled);
  return { page, context, errors };
}
const mode = (page, value) => page.evaluate(value => { window.photoFixture.mode = value; }, value);
const uploads = page => page.evaluate(() => window.photoFixture.requests.filter(row => row.route.endsWith('/food/photo/analyze')));
async function choose(page, picker = page.getByLabel('Choose meal photo file')) { const data = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16; const context = canvas.getContext('2d'); context.fillStyle = '#4db6ac'; context.fillRect(0, 0, 16, 16); return canvas.toDataURL('image/png').split(',')[1]; }); await picker.setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }); }
async function resume(page) {
  const disclosure = page.getByText('Resume saved photo requests (1)', { exact: true });
  await disclosure.waitFor();
  assert.equal(await page.getByAltText('Selected meal photo').count(), 0, 'saved originals stay off the Food screen until opened');
  await disclosure.click();
  await page.getByRole('button', { name: /^Check meal photo ·/ }).click();
}
async function saved(page) { await page.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).waitFor(); }
try {
  const normal = await open(), page = normal.page;
  await page.getByText('Portions, meal time & how it works', { exact: true }).click();
  await page.getByLabel('Portion or meal note (optional)').fill('Half the rice');
  await mode(page, 'holdGet'); await choose(page);
  await page.waitForFunction(() => window.photoFixture.held === 'get');
  assert.equal(await page.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => window.photoFixture.savedCallbacks), 0);
  await page.evaluate(() => window.photoFixture.release()); await saved(page);
  const first = (await uploads(page))[0].body;
  assert.equal(first.confirm_consumed, true); assert.equal(first.estimate_visible_portion, true); assert.equal(first.note, 'Half the rice');
  assert.equal(first.photo_time_basis, 'file_last_modified'); assert.equal(first.consumed_at, first.photo_taken_at);
  assert.equal(await page.evaluate(() => window.photoFixture.persistedBeforeUpload), true);
  assert.equal((await page.evaluate(() => window.photoFixture.drafts())).length, 0);
  await page.getByText('Calories unknown', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1280, height: 900 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(normal.errors, []); await normal.context.close();
  console.log('PASS: auto full-portion logging, immutable durable request before upload, true file-time basis, note, readback-before-success and unknown nutrition at phone/desktop widths');

  {
    const test = await open('?receipt'), p=test.page;
    await mode(p,'receipt'); await choose(p);
    await p.getByText('This photo shows a receipt. No calories added.').waitFor();
    assert.equal(await p.getByRole('button',{name:'Retry unsent estimate'}).count(),0);
    await p.getByRole('button',{name:'Send to Receipts'}).click();
    await p.getByText('Receipt photo saved to your account.').waitFor();
    const calls=await p.evaluate(()=>window.photoFixture.requests);
    const original=calls.find(row=>row.route.endsWith('/food/photo/analyze')).body;
    const receiptWrites=calls.filter(row=>row.route.endsWith('/receipts/photo'));
    assert.equal(receiptWrites.length,1);
    assert.deepEqual(receiptWrites[0].body,{request_id:original.request_id,image:original.image});
    assert.equal(await p.evaluate(()=>window.photoFixture.savedCallbacks),0);
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: receipt-only decision preserves exact photo bytes and key in Receipts, with no retry or meal save.');
  }

  {
    const test=await open(), p=test.page;
    await mode(p,'corrected'); await choose(p);
    await p.getByText('Filed as a receipt. No meal counted.',{exact:false}).waitFor();
    assert.match(await p.getByRole('link',{name:'Open receipt'}).getAttribute('href'),/receipt=receipt_d{32}/);
    assert.equal(await p.evaluate(()=>window.photoFixture.drafts().then(rows=>rows.length)),0);
    assert.equal(await p.evaluate(()=>window.photoFixture.savedCallbacks),0);
    assert.equal(await p.evaluate(()=>window.photoFixture.requests.filter(r=>r.body.action==='receipt_get').length),1);
    assert.deepEqual(test.errors,[]); await test.context.close();
    console.log('PASS: historical corrected meal validates the owned receipt before clearing the pending meal draft.');
  }

  for (const failure of ['lost', 'beforeUpload']) {
    const test = await open(), p = test.page; await mode(p, failure); await choose(p); await p.getByRole('alert').waitFor();
    const original = (await uploads(p))[0].body;
    await p.reload(); await resume(p);
    if (failure === 'beforeUpload') { await p.getByRole('button', { name: 'Retry same upload', exact: true }).click(); }
    await saved(p);
    const requests = await uploads(p); // Reload clears mock history, but IndexedDB retains immutable intent.
    if (failure === 'beforeUpload') { assert.deepEqual(requests[0].body, original); }
    else assert.equal(requests.length, 0);
    assert.deepEqual(test.errors, []); await test.context.close();
  }
  console.log('PASS: reload keeps originals behind explicit resume; lost accepted upload is not resubmitted; absent request retries the exact durable payload');

  for (const separate of [false,true]) {
    const test = await open(), p=test.page;
    await mode(p,'existing'); await choose(p);
    await p.getByText('Photo of a meal you already logged?').waitFor();
    assert.equal((await uploads(p)).length,0);
    if (separate) {
      await p.getByRole('button',{name:'Log as a new meal'}).click();
      await saved(p);
      assert.equal((await uploads(p))[0].body.attach_to_meal_id,undefined);
    } else {
      await p.getByRole('button',{name:/Attach to Two slices/}).click();
      await p.getByRole('heading',{name:'Photo attached to your logged meal'}).waitFor();
      assert.equal((await uploads(p)).length,1);
      assert.equal((await uploads(p))[0].body.attach_to_meal_id,'meal_'+'1'.repeat(32));
      assert.equal(await p.evaluate(()=>window.photoFixture.savedCallbacks),1);
      assert.equal((await p.evaluate(()=>window.photoFixture.drafts())).length,0);
    }
    assert.deepEqual(test.errors,[]); await test.context.close();
  }
  console.log('PASS: a photo after a described meal only attaches or logs another meal after the owner chooses.');

  for (const decision of ['course', 'new', 'stale', 'lost']) {
    const test = await open(), p = test.page;
    await mode(p, decision === 'stale' ? 'courseStale' : 'course');
    await choose(p);
    await p.getByText('Part of the same meal?', { exact: true }).waitFor();
    assert.equal((await uploads(p)).length, 0, 'no upload before the choice');
    const [draft] = await p.evaluate(() => window.photoFixture.choices());
    if (decision === 'new') {
      await p.evaluate(() => window.photoFixture.switchOwner('B'));
      assert.equal((await p.evaluate(() => window.photoFixture.choices())).length, 0);
      assert.equal(await p.getByText('Part of the same meal?', { exact: true }).count(), 0);
      await p.evaluate(() => window.photoFixture.switchOwner('A'));
      await p.getByRole('button', { name: /Review unsent meal photo/ }).click();
      await p.getByRole('button', { name: 'Log as a new meal', exact: true }).click();
      await saved(p);
      assert.deepEqual((await uploads(p)).map(row => row.body), [draft]);
    } else {
      if (decision === 'lost') await mode(p, 'lost');
      await p.getByRole('button', { name: 'Add as another course', exact: true }).click();
      const selected = { ...draft, same_meal_as: 'meal_' + '7'.repeat(32) };
      if (decision === 'stale') {
        await p.getByText('The previous photo changed. Choose where to log your saved photo.').waitFor();
        await p.getByRole('button', { name: 'Log as a new meal', exact: true }).click();
        await saved(p);
        assert.deepEqual((await uploads(p)).map(row => row.body), [selected, draft]);
      } else {
        if (decision === 'lost') {
          await p.getByRole('alert').waitFor();
          assert.deepEqual((await uploads(p)).map(row => row.body), [selected]);
          await p.reload();
          await resume(p);
          assert.equal((await uploads(p)).length, 0, 'an accepted course is recovered by status alone');
        }
        await p.getByRole('heading', { name: 'Course added to the same meal', exact: true }).waitFor();
        if (decision !== 'lost') assert.deepEqual((await uploads(p)).map(row => row.body), [selected]);
      }
    }
    assert.equal(await p.evaluate(() => window.photoFixture.savedCallbacks), 1);
    assert.deepEqual(test.errors, []);
    await test.context.close();
  }
  console.log('PASS: another course versus new meal, account-switched draft recovery, stale choice recovery and no replay of a committed course.');

  // Shutter/picker -> confirmation -> nearby-meal lookup. Leaving between these
  // steps must preserve one account-owned capture without starting an estimate.
  for (const interrupted of ['during lookup', 'at choice', 'discard']) {
    const test = await open(), p = test.page;
    await mode(p, interrupted === 'during lookup' ? 'holdHistory' : 'existing');
    await p.getByRole('button',{name:'Take meal photo',exact:true}).click();
    await choose(p, p.getByLabel('Choose meal photo from library'));
    await p.getByRole('button',{name:'Save now'}).click();
    if (interrupted === 'during lookup') await p.waitForFunction(() => window.photoFixture.held === 'history');
    else await p.getByText('Photo of a meal you already logged?').waitFor();
    const [original] = await p.evaluate(() => window.photoFixture.choices());
    assert.ok(original?.image && original.request_id);
    assert.equal((await uploads(p)).length,0);
    await p.reload();
    const review = p.getByRole('button',{name:/Review unsent meal photo/});
    await review.waitFor();
    await p.evaluate(() => window.photoFixture.switchOwner('B'));
    await p.getByRole('button',{name:'Take meal photo',exact:true}).waitFor();
    assert.equal((await p.evaluate(() => window.photoFixture.choices())).length,0);
    assert.equal(await review.count(),0);
    await p.evaluate(() => window.photoFixture.switchOwner('A'));
    await review.waitFor();
    if (interrupted === 'during lookup') await mode(p,'existing');
    await review.click();
    assert.equal((await uploads(p)).length,0,'reviewing the draft must not post a meal');
    if (interrupted === 'during lookup') {
      await p.getByRole('button',{name:/Attach to Two slices/}).click();
      await p.getByRole('heading',{name:'Photo attached to your logged meal'}).waitFor();
      assert.deepEqual((await uploads(p)).map(row=>row.body),[{...original,attach_to_meal_id:'meal_'+'1'.repeat(32)}]);
    } else if (interrupted === 'discard') {
      await p.getByRole('button',{name:'Discard this draft'}).click();
      await p.waitForFunction(async () => (await window.photoFixture.choices()).length === 0);
      assert.equal((await uploads(p)).length, 0);
    } else {
      await p.getByText('Ready to log this saved photo?').waitFor();
      await p.getByRole('button',{name:'Log as a new meal'}).click();
      await saved(p);
      assert.deepEqual((await uploads(p)).map(row=>row.body),[original]);
    }
    assert.equal((await p.evaluate(() => window.photoFixture.choices())).length,0);
    assert.deepEqual(test.errors,[]); await test.context.close();
  }
  console.log('PASS: camera capture recovers across reload during lookup and before decision; owner-only, original bytes/time/key, one explicit save.');

  const uncertain = await open(), u = uncertain.page; await mode(u, 'uncertain'); await choose(u);
  await u.getByText('The estimate outcome is uncertain.', { exact: false }).waitFor();
  await u.getByRole('button', { name: 'Check saved photo', exact: true }).click();
  assert.equal((await uploads(u)).length, 1); assert.equal(await u.getByRole('button', { name: 'Retry unsent estimate', exact: true }).count(), 0);
  await u.evaluate(() => window.photoFixture.switchOwner('B'));
  await u.getByRole('button', { name: 'Take meal photo', exact: true }).waitFor();
  assert.equal(await u.getByAltText('Selected meal photo').count(), 0);
  assert.equal((await u.evaluate(() => window.photoFixture.drafts())).length, 0);
  await u.evaluate(() => window.photoFixture.switchOwner('A')); await resume(u);
  await u.getByText('The estimate outcome is uncertain.', { exact: false }).waitFor();
  assert.equal((await uploads(u)).length, 1); assert.deepEqual(uncertain.errors, []); await uncertain.context.close();
  console.log('PASS: uncertain attempts are poll-only and account switches isolate local originals and recovery');

  const retry = await open(), r = retry.page; await mode(r, 'failed'); await choose(r);
  await r.getByRole('button', { name: 'Retry unsent estimate', exact: true }).click(); await saved(r);
  assert.equal((await uploads(r)).length, 1);
  const state = await r.evaluate(() => window.photoFixture.requests);
  assert.equal(state.find(row => row.body.action === 'food_photo_retry').body.request_id, state.find(row => row.route.endsWith('/food/photo/analyze')).body.request_id);
  assert.deepEqual(retry.errors, []); await retry.context.close();
  console.log('PASS: explicit retry uses the same existing request and never uploads a fresh paid intent');

  const wrong = await open(), w = wrong.page; await mode(w, 'wrongReceipt'); await choose(w); await w.getByRole('alert').waitFor();
  assert.equal(await w.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).count(), 0);
  assert.equal(await w.evaluate(() => window.photoFixture.savedCallbacks), 0);
  await w.getByRole('button', { name: 'Check saved photo', exact: true }).click(); await saved(w);
  assert.equal((await uploads(w)).length, 1); assert.deepEqual(wrong.errors, []); await wrong.context.close();

  const late = await open(), l = late.page; await mode(l, 'holdUpload'); await choose(l);
  // The recorded HTTP request can appear before the mock server's durable commit.
  await l.waitForFunction(() => window.photoFixture.held === 'upload');
  await l.evaluate(() => window.photoFixture.switchOwner('B'));
  await l.getByRole('button', { name: 'Take meal photo', exact: true }).waitFor();
  await l.evaluate(() => window.photoFixture.release());
  await l.waitForFunction(() => window.photoFixture.held === null);
  assert.equal(await l.getByAltText('Selected meal photo').count(), 0);
  assert.equal(await l.evaluate(() => window.photoFixture.savedCallbacks), 0);
  await l.evaluate(() => window.photoFixture.switchOwner('A')); await resume(l); await saved(l);
  assert.equal((await uploads(l)).length, 1); assert.deepEqual(late.errors, []); await late.context.close();
  console.log('PASS: mismatched receipts never confirm a meal; late upload responses are discarded after an account switch');

  const background = await open(), b = background.page; await choose(b);
  await b.getByRole('button', { name: 'Keep this request and log another photo', exact: true }).click();
  await b.waitForFunction(() => window.photoFixture.savedCallbacks === 1);
  assert.equal((await b.evaluate(() => window.photoFixture.drafts())).length, 0);
  assert.equal((await uploads(b)).length, 1);
  assert.equal(await b.getByRole('heading', { name: 'Meal saved to your food log', exact: true }).count(), 0);
  assert.deepEqual(background.errors, []); await background.context.close();
  console.log('PASS: starting the next photo does not strand earlier completed saves or trigger another estimate');


} finally { await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
