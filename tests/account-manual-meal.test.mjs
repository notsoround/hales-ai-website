import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const consentPilot = process.env.CUPCAKE_TEST_AI_SHARING === '1';
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-manual-meal-'));
const server = await createServer({ cacheDir, plugins: [{ name: 'synthetic-manual-meal', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-manual-meal-preview.html'; next(); }); } }], define: {
  'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"',
  'import.meta.env.VITE_CUPCAKE_ACCOUNT_AI_CONSENT': JSON.stringify(String(consentPilot)),
}, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await (process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium).launch({ headless: true });
async function open() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  // First navigation includes cold Vite compilation. Interactions keep their 10s limit.
  await page.goto(base + '/cupcake/account', { timeout: 60000 });
  await page.getByRole('button', { name: 'Manual entry', exact: true }).waitFor();
  return { page, context, errors };
}
const dialog = page => page.getByRole('dialog', { name: 'Log a meal manually', exact: true });
async function draft(page, description, nutrients = {}, snack = false) {
  await page.getByRole('button', { name: 'Manual entry', exact: true }).click();
  const form = dialog(page);
  await form.getByLabel('What did you eat?').fill(description);
  assert.equal(await form.getByRole('button', { name: 'Save meal', exact: true }).isDisabled(), true);
  await form.getByRole('button', { name: 'Ate just now', exact: true }).click();
  for (const [label, value] of Object.entries(nutrients)) await form.getByLabel(label, { exact: true }).fill(String(value));
  const kind = form.getByRole('group', { name: 'Food type' });
  assert.equal(await kind.getByRole('button', { name: 'Meal', exact: true }).getAttribute('aria-pressed'), 'true');
  if (snack) await kind.getByRole('button', { name: 'Snack', exact: true }).click();
  await form.getByRole('checkbox', { name: 'I ate this ' + (snack ? 'snack' : 'meal') + ' at the time shown above.' }).check();
  assert.equal(await form.evaluate(element => element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().width <= innerWidth), true);
  assert.ok(await form.getByLabel('What did you eat?').evaluate(element => parseFloat(getComputedStyle(element).fontSize)) >= 16);
  return form;
}
const requests = page => page.evaluate(() => window.manualFixture.requests.filter(row => row.body.action === 'food_manual_log'));
const mode = (page, value) => page.evaluate(value => { window.manualFixture.mode = value; }, value);
async function saved(page) { await dialog(page).getByRole('heading', { name: 'Meal saved to your food log', exact: true }).waitFor(); }
try {
  if (consentPilot) {
    for (const consent of [false, true]) {
      const {page, context, errors} = await open();
      await page.evaluate(async consent => {
        const {aiSharing} = await import('/src/components/cupcake/accountMode.ts');
        const {writeLab} = await import('/src/components/cupcake/labsFlags.ts');
        if (!aiSharing || !writeLab('custom-meal-illustrations', true)) throw Error('Consent fixture missing');
        if (consent) {
          aiSharing.review('meals');
          await aiSharing.decide('meals', true, async body => ({sharing: {
            ...body, allowed:true, grant_token:'ai_'+'m'.repeat(43), expires_at:Math.floor(Date.now()/1000)+600,
          }}));
        }
      }, consent);
      const form = await draft(page, 'Synthetic meal without calories');
      await form.getByText(/Blank calories stay unknown/).waitFor();
      await form.getByRole('button', {name:'Save meal', exact:true}).click();
      await saved(page);
      const rows = await requests(page);
      assert.equal(rows.length, 1);
      assert.deepEqual(rows[0].body.total, {});
      for (const key of ['autoApplyEstimate','descriptionEstimateId','generateIllustration']) {
        assert.equal(key in rows[0].body, consent, key);
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS: manual meals with blank calories and illustrations enabled honor AI sharing on and off');
  }
  const partial = await open(), page = partial.page;
  let form = await draft(page, 'Synthetic partial meal', { 'Calories (kcal)': 300 });
  await mode(page, 'holdGet'); await form.getByRole('button', { name: 'Save meal', exact: true }).click();
  await page.waitForFunction(() => window.manualFixture.requests.some(row => row.body.action === 'food_get'));
  assert.equal(await form.getByRole('heading', { name: 'Meal saved to your food log' }).count(), 0);
  assert.equal(await page.locator('.cc-nutrition-timeline-item').count(), 0);
  await page.evaluate(() => window.manualFixture.release()); await saved(page);
  const first = (await requests(page))[0].body;
  assert.equal('mealKind' in first, false);
  assert.deepEqual(first.total, { calories: 300 }); assert.equal(first.source, 'manual-entry'); assert.equal(first.confirmConsumed, true);
  assert.match(first.dedupeKey, /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/);
  assert.match(first.consumedAt, /Z$/);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button', { name: 'Manual entry', exact: true }).evaluate(button => document.activeElement === button), true);
  await page.locator('.cc-nutrition-timeline-item button').filter({ hasText: 'Synthetic partial meal' }).click();
  const details = page.getByRole('dialog', { name: 'Meal details', exact: true });
  await details.getByText('Manually entered meal · no photo.', { exact: false }).waitFor();
  assert.equal(await details.getByText('Unknown', { exact: true }).count(), 5);
  assert.equal(await details.getByText('300 kcal', { exact: true }).count(), 1);
  assert.equal(await page.evaluate(() => window.manualFixture.requests.some(row => row.body.action === 'food_photo')), false);
  assert.equal(await page.locator('.cc-nutrition-overview').getByText(/deficit/i).count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Manual entry', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Add another meal', exact: true }).click();
  // A new meal requires a new time and fresh explicit confirmation, including zero.
  form = dialog(page); await form.getByLabel('What did you eat?').fill('Synthetic full meal');
  await form.getByRole('button', { name: 'Ate just now', exact: true }).click();
  for (const [label, value] of Object.entries({ 'Calories (kcal)': 500, 'Protein (g)': 20, 'Total carbs (g)': 60, 'Fat (g)': 15, 'Fiber (g)': 6, 'Sugar (g)': 0 })) await form.getByLabel(label, { exact: true }).fill(String(value));
  await form.getByRole('checkbox').check(); await form.getByRole('button', { name: 'Save meal', exact: true }).click(); await saved(page);
  const second = (await requests(page))[1].body;
  assert.deepEqual(second.total, { calories: 500, protein_g: 20, carbs_g: 60, fat_g: 15, fiber_g: 6, sugar_g: 0 }); assert.notEqual(second.dedupeKey, first.dedupeKey);
  await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('.cc-nutrition-timeline-item button').filter({ hasText: 'Synthetic full meal' }).click();
  await details.getByText('0 g', { exact: true }).waitFor(); assert.equal(await details.getByText('Unknown', { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(partial.errors, []); await partial.context.close();
  console.log('PASS: partial/full/explicit-zero payloads, confirmed readback before receipt/history, unknown nutrition, no photo request, mobile/desktop dialog and keyboard close');

  const snack = await open(), sp = snack.page;
  const snackForm = await draft(sp, 'Synthetic yogurt', { 'Calories (kcal)': 80 }, true);
  const snackChip = snackForm.getByRole('group', { name: 'Food type' }).getByRole('button', { name: 'Snack', exact: true });
  assert.equal(await snackChip.getAttribute('aria-pressed'), 'true');
  await mode(sp, 'lost');
  await snackForm.getByRole('button', { name: 'Save snack', exact: true }).click();
  await snackForm.getByRole('alert').waitFor();
  const snackRequest = (await requests(sp))[0];
  assert.equal(snackRequest.body.mealKind, 'snack');
  assert.equal(snackRequest.body.description, 'Synthetic yogurt');
  assert.deepEqual(snackRequest.body.total, { calories: 80 });
  await sp.keyboard.press('Escape');
  await sp.getByRole('button', { name: 'Leave Food preview' }).click();
  await sp.getByRole('button', { name: 'Return to Food preview' }).click();
  await sp.getByRole('button', { name: /^Resume (meal|snack) save$/ }).click();
  assert.equal(await snackChip.getAttribute('aria-pressed'), 'true');
  assert.ok(await snackChip.isDisabled());
  await snackForm.getByRole('button', { name: /^Retry same (meal|snack)$/ }).click();
  await snackForm.getByRole('heading', { name: 'Snack saved to your food log' }).waitFor();
  assert.deepEqual(await requests(sp), [snackRequest, snackRequest]);
  await sp.keyboard.press('Escape');
  const snackRow = sp.locator('.cc-nutrition-timeline-item button').filter({ hasText: 'Snack · Synthetic yogurt' });
  await snackRow.waitFor();
  assert.equal(await sp.locator('.cc-nutrition-timeline-item').count(), 1);
  await snackRow.click();
  await sp.getByRole('dialog', { name: 'Meal details' }).getByText(/Snack · Eaten/).waitFor();
  assert.deepEqual(snack.errors, []);
  await snack.context.close();
  console.log('PASS: manual Snack survives a lost response and an immutable retry as one labeled history row.');

  {
    const { page:p, context, errors } = await open();
    const f = await draft(p, '  Synthetic\tmeal\n with  two\u00a0sides ', {
      'Calories (kcal)': 8.123, 'Protein (g)': 9.125, 'Total carbs (g)': 0.375,
      'Fat (g)': 2.675, 'Fiber (g)': 1.335, 'Sugar (g)': 0.005,
    });
    await f.getByText(/rounds nutrition values to two decimal places/).waitFor();
    await f.getByRole('button', {name:'Save meal', exact:true}).click();
    await saved(p);
    const writes = await requests(p);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].body.description, 'Synthetic meal with two sides');
    assert.deepEqual(writes[0].body.total, {calories:8.12, protein_g:9.12, carbs_g:0.38, fat_g:2.67, fiber_g:1.33, sugar_g:0.01});
    assert.deepEqual(errors, []); await context.close();
  }
  {
    const { page:p, context, errors } = await open();
    await p.getByRole('button', {name:'Leave Food preview'}).click();
    const original = await p.evaluate(async () => {
      const {personalStorage} = await import('/src/components/cupcake/personalStorage.ts');
      const old = {action:'food_manual_log',source:'manual-entry',dedupeKey:crypto.randomUUID(),confirmConsumed:true,
        description:'Synthetic\n legacy  meal',consumedAt:new Date().toISOString(),total:{calories:201,protein_g:8.125}};
      personalStorage('sessionStorage').setItem('cupcake-manual-meal-intent-v1',JSON.stringify(old));
      return old;
    });
    await mode(p, 'legacyPrecision');
    await p.getByRole('button', {name:'Return to Food preview'}).click();
    await p.getByRole('button', {name:'Resume meal save'}).click();
    await dialog(p).getByRole('button', {name:'Retry same meal'}).click();
    await saved(p);
    assert.deepEqual((await requests(p)).map(row=>row.body),[original]);
    assert.deepEqual(errors, []); await context.close();
  }
  console.log('PASS: manual meal normalization matches server precision, multiline descriptions and immutable legacy retries');

  const transient = await open();
  const transientForm = await draft(transient.page, 'Synthetic transient readback');
  await mode(transient.page, 'readbackTransient');
  await transientForm.getByRole('button', { name: 'Save meal', exact: true }).click();
  await saved(transient.page);
  assert.equal((await requests(transient.page)).length, 1);
  assert.equal(await transient.page.evaluate(() => window.manualFixture.requests.filter(row => row.body.action === 'food_get').length), 2);
  assert.deepEqual(transient.errors, []); await transient.context.close();
  console.log('PASS: a transient readback recovers automatically with one write and two reads');

  for (const failure of ['wrongCalories', 'missingZero']) {
    const { page:p, context, errors } = await open();
    const f = await draft(p, 'Synthetic supplied values', {'Calories (kcal)': 310, 'Protein (g)': 0});
    await p.evaluate(() => {
      window.mealNotices = [];
      window.addEventListener('cupcake-account-meal-logged', e => window.mealNotices.push(e.detail));
    });
    await mode(p, failure);
    await f.getByRole('button', { name: 'Save meal', exact: true }).click();
    await f.getByRole('alert').filter({hasText:/saved nutrition differs/}).waitFor();
    assert.deepEqual(await p.evaluate(() => window.mealNotices), []);
    const [original] = await requests(p);
    assert.deepEqual(original.body.total, {calories:310,protein_g:0});
    // A separate read started before retry must not satisfy this save check.
    const mealId = 'meal_' + original.body.dedupeKey.replaceAll('-', '');
    await mode(p,'holdGet');
    await p.evaluate(async id => {
      const {accountData}=await import('/src/components/cupcake/accountSession.ts');
      window.priorMealRead=accountData({action:'food_get',mealId:id});
    },mealId);
    await p.waitForFunction(()=>window.manualFixture.mode==='normal');
    await mode(p,'fillUnknown');
    await f.getByRole('button', { name: 'Retry same meal', exact: true }).click();
    await saved(p);
    assert.deepEqual(await requests(p), [original,original]);
    assert.deepEqual(await p.evaluate(() => window.mealNotices), [mealId]);
    await p.evaluate(async ()=>{ window.manualFixture.release(); await window.priorMealRead; });
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: manual meal checks supplied nutrition including zero, accepts new values in blanks and retries with a fresh read');

  for (const failure of ['lost', 'readbackFail', 'conflict']) {
    const test = await open(), p = test.page;
    const f = await draft(p, 'Synthetic ' + failure, {}); await mode(p, failure);
    await f.getByRole('button', { name: 'Save meal', exact: true }).click(); await f.getByRole('alert').waitFor();
    assert.equal(await f.getByRole('heading', { name: 'Meal saved to your food log' }).count(), 0);
    assert.equal(await f.getByLabel('What did you eat?').isDisabled(), true);
    assert.equal((await requests(p)).length, 1, 'failed confirmation must not replay the write');
    if (failure === 'readbackFail') {
      assert.equal(await p.evaluate(() => window.manualFixture.requests.filter(row => row.body.action === 'food_get').length), 2, 'both read attempts must fail before the alert');
      await mode(p, 'normal');
    }
    const original = (await requests(p))[0];
    // Closing and leaving Food retains the immutable account-scoped retry.
    await p.keyboard.press('Escape'); await p.getByRole('button', { name: 'Leave Food preview', exact: true }).click(); await p.getByRole('button', { name: 'Return to Food preview', exact: true }).click();
    await p.getByRole('button', { name: 'Resume meal save', exact: true }).click();
    await dialog(p).getByRole('button', { name: 'Retry same meal', exact: true }).click(); await saved(p);
    assert.deepEqual((await requests(p))[1], original);
    assert.equal(await p.evaluate(() => window.manualFixture.requests.filter(row => row.body.action === 'food_get').length), failure === 'readbackFail' ? 3 : 1);
    assert.deepEqual(test.errors, []); await test.context.close();
  }
  console.log('PASS: lost write response, failed readback and matchesRequest conflict never show optimistic success; exact retry survives closing/navigation');

  const reload = await open(), r = reload.page;
  form = await draft(r, 'Synthetic unknown nutrition after reload'); await mode(r, 'lost');
  await form.getByRole('button', { name: 'Save meal', exact: true }).click(); await form.getByRole('alert').waitFor();
  const beforeReload = (await requests(r))[0];
  assert.equal('autoApplyEstimate' in beforeReload.body, !consentPilot);
  assert.equal('descriptionEstimateId' in beforeReload.body, !consentPilot);
  await r.reload();
  await r.getByRole('button', { name: 'Resume meal save', exact: true }).click();
  await dialog(r).getByRole('button', { name: 'Retry same meal', exact: true }).click(); await saved(r);
  assert.deepEqual((await requests(r))[0], beforeReload); assert.deepEqual(beforeReload.body.total, {});
  await r.keyboard.press('Escape');
  await r.locator('.cc-nutrition-timeline-item button').filter({ hasText: 'Synthetic unknown nutrition after reload' }).click();
  await r.getByRole('dialog', { name: 'Meal details', exact: true }).getByRole('heading', { name: 'Synthetic unknown nutrition after reload' }).waitFor();
  assert.equal(await r.getByRole('dialog', { name: 'Meal details', exact: true }).getByText('Unknown', { exact: true }).count(), 6);
  assert.equal(await r.locator('.cc-nutrition-overview').getByText(/deficit/i).count(), 0);
  assert.deepEqual(reload.errors, []); await reload.context.close();
  console.log('PASS: uncertain exact intent survives reload; all blank nutrients stay unknown with no invented deficit');

  const isolation = await open(), p = isolation.page;
  form = await draft(p, 'Synthetic owner A uncertain meal', { 'Protein (g)': 12 }); await mode(p, 'lost');
  await form.getByRole('button', { name: 'Save meal', exact: true }).click(); await form.getByRole('alert').waitFor();
  const originalA = (await requests(p))[0].body;
  await p.evaluate(() => window.manualFixture.switchOwner('B'));
  await p.getByRole('button', { name: 'Manual entry', exact: true }).waitFor();
  assert.equal(await p.getByText('Synthetic owner A uncertain meal', { exact: true }).count(), 0);
  assert.equal(await p.getByRole('button', { name: 'Resume meal save', exact: true }).count(), 0);
  form = await draft(p, 'Synthetic owner B meal');
  await mode(p, 'holdWrite'); await form.getByRole('button', { name: 'Save meal', exact: true }).click();
  await p.waitForFunction(() => window.manualFixture.requests.some(row => row.owner === 'B' && row.body.action === 'food_manual_log'));
  await p.evaluate(() => window.manualFixture.switchOwner('A')); await p.evaluate(() => window.manualFixture.release());
  await p.getByRole('button', { name: 'Resume meal save', exact: true }).click();
  assert.equal(await dialog(p).getByLabel('What did you eat?').inputValue(), 'Synthetic owner A uncertain meal');
  assert.equal(await dialog(p).getByText('Synthetic owner B meal', { exact: true }).count(), 0);
  await dialog(p).getByRole('button', { name: 'Edit as a new meal', exact: true }).click();
  assert.equal(await dialog(p).getByRole('checkbox').isChecked(), false);
  await dialog(p).getByLabel('What did you eat?').fill('Synthetic owner A deliberate new meal');
  await dialog(p).getByRole('checkbox').check(); await dialog(p).getByRole('button', { name: 'Save meal', exact: true }).click(); await saved(p);
  const aRequests = (await requests(p)).filter(row => row.owner === 'A'); assert.notEqual(aRequests[1].body.dedupeKey, originalA.dedupeKey);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.cc-nutrition-timeline-item').filter({ hasText: 'Synthetic owner B meal' }).count(), 0);
  assert.deepEqual(await p.evaluate(() => window.manualFixture.blocked), []); assert.deepEqual(isolation.errors, []); await isolation.context.close();
  console.log('PASS: owner-specific pending recovery/history, late owner B response discarded, and explicit edited intent gets fresh confirmation/UUID');
} finally { await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
