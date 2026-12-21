// Isolated account fixture. Receipt selection only drafts a correction to the saved meal.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-repeat-'));
const preview = '/tests/meal-explanation-preview.html';
const server = await createServer({
  cacheDir, envDir:false,
  define:{ 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"' },
  optimizeDeps:{ entries:[preview.slice(1)] },
  server:{ host:'127.0.0.1', port:0, hmr:false, fs:{allow:[process.cwd(),realpathSync('node_modules')]} },
  plugins:[{ name:'saved-order-preview', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url.split('?')[0] === '/cupcake/account') req.url = preview;
      next();
    });
  }}],
});
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await (process.env.PLAYWRIGHT_BROWSER==='webkit'?webkit:chromium).launch();
  const page = await browser.newPage({viewport:{width:360,height:780}, hasTouch:true, serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    errors.push('Unexpected external origin ' + url.origin);
    return route.abort();
  });
  const requests = () => page.evaluate(() => window.repeatRequests);
  const writes = async () => (await requests()).filter(r =>
    !['food_get','food_meal_illustration','food_history','receipt_list'].includes(r.action));
  const button = name => page.getByRole('button', {name, exact:true});
  await page.goto(origin + '/cupcake/account?repeat');
  await page.getByText(/Calorie estimate unavailable/).waitFor();
  const first = (await requests()).find(r => r.action === 'food_get');
  assert.equal(first.mealId, 'meal_' + 'e'.repeat(32));
  assert.ok(!(await requests()).some(r => r.action === 'receipt_list'));
  await button('Add a meal note').tap();
  const orders = page.getByRole('group', {name:'Past orders'});
  await orders.getByRole('button', {name:/Receipt.*Roasted corn taco/}).tap();
  const draft = await page.getByLabel('Tell Cupcake what changed').inputValue();
  assert.match(draft, /Replace the original placeholder.*Clover Taco.*2 × Roasted corn taco/);
  assert.doesNotMatch(draft, /visa|4242|18\.75|14\.25|delivery|fee|fictional-receipt/i);
  assert.equal((await requests()).filter(r => r.action === 'receipt_list').length, 1);
  assert.deepEqual(await writes(), []);

  await button('Recalculate meal').tap();
  await page.getByText('Review your revised meal').waitFor();
  const [job] = await writes();
  assert.deepEqual(await writes(), [{action:'food_adjustment_preview',mealId:first.mealId,
    request_id:job.request_id, note:draft, expectedRevision:'fictional-v1'}]);
  await button('Save revised meal').tap();
  await page.getByText(/Meal updated\. Food and Today/).waitFor();
  assert.deepEqual(await writes(), [job,{action:'food_adjustment_apply',mealId:first.mealId,request_id:job.request_id}]);
  const log = await requests();
  const saved = log.findIndex(r => r.action === 'food_adjustment_apply');
  assert.ok(log.slice(saved+1).some(r => r.action === 'food_get' && r.mealId === first.mealId));
  await page.reload();
  await button('Update meal note').waitFor();
  await page.getByText('480 kcal', {exact:true}).waitFor();
  const summary = page.getByText('Two roasted corn tacos.');
  await summary.waitFor();
  assert.equal(await summary.count(), 1);
  await page.evaluate(() => {
    const key = 'fictional-repeat-order-record';
    const stored = JSON.parse(sessionStorage.getItem(key));
    Object.assign(stored.adjustment, { editable:false, note:'' });
    sessionStorage.setItem(key, JSON.stringify(stored));
  });
  await page.reload();
  await summary.waitFor();
  assert.equal(await button('Update meal note').count(), 0);
  assert.deepEqual(await writes(), [], 'a read-only update needs no follow-up write');
  assert.deepEqual(errors, []);
  console.log('PASS simulated receipt selection, private draft, explicit preview, same-meal save and reload.');

  // A correction preview can fail before the server creates a job. Only an
  // explicit missing result allows the same request to be sent again.
  const openDraft = async () => {
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await button('Add a meal note').tap();
    await page.getByLabel('Tell Cupcake what changed').fill('Two corn tacos.');
    await page.evaluate(() => {
      const original = window.fetch;
      let rejectFirst = true;
      window.fetch = async (input, init) => {
        if (typeof init?.body === 'string') {
          const body=JSON.parse(init.body);
          if (body.action==='food_adjustment_preview' && rejectFirst) {
            rejectFirst = false;
            window.repeatRequests.push(body);
            return Response.json({ok:false,error:'account_budget_unavailable'}, {status:503});
          }
        }
        return original(input, init);
      };
    });
    await button('Recalculate meal').tap();
    await page.getByText(/outside your current AI allowance/).waitFor();
    await button('Check estimate').tap();
    await button('Send same explanation').waitFor({timeout:3500});
    assert.deepEqual((await writes()).map(r=>r.action),['food_adjustment_preview','food_adjustment_status']);
  };
  await openDraft();
  await button('Send same explanation').tap();
  await button('Save revised meal').waitFor();
  const [firstTry, check, retry] = await writes();
  assert.deepEqual(firstTry,retry);
  assert.equal(check.request_id,firstTry.request_id);
  await openDraft();
  await button('Edit explanation').tap();
  assert.equal(await page.getByLabel('Tell Cupcake what changed').inputValue(),'Two corn tacos.');
  await button('Cancel').tap();
  await button('Add a meal note').waitFor();
  assert.equal((await writes()).length,2);
  assert.deepEqual(errors,[]);
  console.log('PASS confirmed missing adjustment lets the owner resend once under the original ID or return to editing.');

} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, {recursive:true, force:true});
}
