// Run the real account voice history and transport with a synthetic call and ledger.
// Loopback Vite only. No service, microphone or user account access.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const engines = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-review-'));
const server = await createServer({
  cacheDir,
  plugins: [{name: 'local-review', configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url?.startsWith('/cupcake/account?')) req.url = req.url.replace('/cupcake/account', '/tests/account-voice-preview.html');
      next();
    });
  }}],
  resolve: {alias: {'@daily-co/daily-js': path.resolve('tests/account-voice-daily.ts')}},
  define: {'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"'},
  server: {host: '127.0.0.1', port: 0, hmr: false, fs: {allow: [process.cwd(), realpathSync('node_modules')]}}
});
const day = '2026-12-19';
const steps = {count: 1200, requestId: 'voice_steps_' + 'a'.repeat(32)};
const exercise = {activity: 'pushups', reps: 52, requestId: 'ex_' + 'b'.repeat(32), performedAt: day + 'T15:39:52.123456Z'};
const id = 'exe_' + createHash('sha256').update('cupcake-exercise-v1:' + exercise.requestId).digest('hex').slice(0, 24);
const activityReview = {day, steps, exercise, handledExercise: true};
const post = {version: 1, activityReview, suggestedUpdates: {exercises: [{description: '52 push ups'}, {description: 'Independent run'}]}};
const stats = page => page.evaluate(() => window.reviewStats);
let browser;
try {
  const {readVoicePostCall: read, memberReviewPolicy, memberUpdateMessage} = await server.ssrLoadModule('/src/components/cupcake/accountVoicePostCall.ts');
  const memberReceipt = {state:'review',saved:[{kind:'meal',id:'meal_'+'a'.repeat(32)},
      {kind:'exercise',id,activity:'pushups',reps:8},
      {kind:'win',id:'bfae7a58-4356-542a-a2bd-400b1cbaa81a'}, {kind:'loss',id:'forged'}],
    duplicates:[],review:[{kind:'steps',reason:'needs_confirmation',text:'I walked 123 steps'}]};
  const handled = read({version:1, memberUpdates:memberReceipt,
    suggestedUpdates:{meals:[{description:'oats'}],outcomes:[{outcome:'win',title:'Work'},{outcome:'loss',title:'Rain'}]}});
  assert.equal(memberUpdateMessage(handled.memberUpdates),'Saved meal, win.');
  assert.deepEqual(memberReviewPolicy(handled.memberUpdates),{suppressMeals:true,suppressWin:true,suppressLoss:false,settledActivities:['pushups']});
  assert.deepEqual(handled.memberUpdates.review,['I walked 123 steps']);
  assert.deepEqual(handled.suggestedUpdatePreviews,['Check-in: Rain']);
  assert.deepEqual(read(post).activityReview, activityReview);
  assert.deepEqual(read(post).suggestedUpdatePreviews, ['Exercise: Independent run']);
  assert.deepEqual(read({...post, activityReview: {day, handledExercise: true}}).activityReview, {day, handledExercise: true});
  assert.equal(read({version: 1, activityReview: {day, steps: {...steps, requestId: 'forged'}}}), undefined);
  assert.equal(read({...post, steps: {state: 'failed'}}).activityReview.steps, undefined);
  assert.equal(read({...post, exercise: {state: 'review'}}).activityReview.exercise, undefined);
  for (const bad of [{activity: 'unknown'}, {reps: 0}, {reps: 1001}, {requestId: 'ex_pstn_123'}, {performedAt: day + 'T01:00:00Z'}])
    assert.equal(read({...post, activityReview: {day, exercise: {...exercise, ...bad}}}).activityReview.exercise, undefined);
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await engines[process.env.PLAYWRIGHT_BROWSER === 'webkit' ? 'webkit' : 'chromium'].launch();
  for (const mode of ['add', 'total', 'changed', 'replay', 'missing', 'badReceipt', 'member']) {
    const page = await browser.newPage({viewport: {width: 320, height: 850}, serviceWorkers: 'block'});
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
    await page.goto(base + 'cupcake/account?liveControl&allowance', {timeout: 30000});
    const history = page.getByRole('button', {name: 'Voice history', exact: true});
    await history.waitFor();
    await page.evaluate(({mode, post, day, id}) => {
      const original = window.fetch;
      const r = window.reviewStats = {reads: 0, writes: [], events: [], auth: true};
      window.addEventListener('cupcake-account-data-changed', event => r.events.push(event.detail));
      window.fetch = async (input, init) => {
        const url = String(input);
        if (url.endsWith('/voice/status') || url.endsWith('/voice/list')) {
          const body = await (await original(input, init)).json();
          (body.sessions?.[0] ?? body).postCall = post;
          return Response.json(body);
        }
        if (!url.endsWith('/data')) return original(input, init);
        const body = JSON.parse(init.body);
        if (!['clock_steps_get','clock_steps_add','clock_steps_save','exercise_log'].includes(body.action)) return original(input, init);
        const identity = {account_id: 'acc_voice_a', email: 'a@example.invalid', name: 'Synthetic A'};
        r.auth &&= init.credentials === 'include' && new Headers(init.headers).get('x-cupcake-account-context') === identity.account_id;
        const result = fields => Response.json({ok: true, identity, ...fields});
        const count = mode === 'missing' ? null : (mode === 'changed' && r.reads ? 351 : 307);
        const reading = {day, source: count === null ? null : 'device', deviceSteps: count, steps: count, revision: 4, requestId: null};
        if (body.action === 'clock_steps_get') {
          r.reads++;
          if (mode === 'replay') return result({...reading, source: 'owner-reported', steps: 1507, requestId: post.activityReview.steps.requestId});
          return result(reading);
        }
        r.writes.push(body);
        if (body.action === 'exercise_log')
          return result({created: mode !== 'replay', entry: {...body, id: mode === 'badReceipt' ? 'exe_' + '9'.repeat(24) : id}});
        const total = body.steps ?? (count ?? 0) + body.delta;
        return result({...reading, steps: total, recordedTotal: total, duplicate: false, added: body.delta,
          revision: 5, source: 'owner-reported', requestId: mode === 'badReceipt' ? 'wrong' : body.requestId});
      };
    }, {mode, post: mode === 'member' ? {version:1,memberUpdates:memberReceipt,exercise:{state:'saved',activity:'pushups',reps:8,id}} : post, id, day});
    await history.click();
    await page.getByRole('button', {name: 'Open saved conversation', exact: true}).first().click();
    if (mode === 'member') {
      const receipt = page.getByRole('region', {name: 'Post-call note'});
      await receipt.getByText('Saved meal, win.').waitFor();
      await receipt.getByText('Saved 8 pushups in Fitness.').waitFor();
      await receipt.getByText('Check remaining items (1)').click();
      await receipt.getByText('I walked 123 steps').waitFor();
      assert.deepEqual((await stats(page)).writes, []);
      assert.equal(await receipt.evaluate(el=>el.scrollWidth <= el.clientWidth + 1),true);
      assert.deepEqual(errors,[]);
      console.log('PASS member saved receipt and unresolved speech');
      await page.close();
      continue;
    }
    const card = page.getByRole('region', {name: 'Activity from this call'});
    const add = card.getByRole('button', {name: /Add extra steps/});
    const total = card.getByRole('button', {name: /Set daily total/});
    if (mode === 'replay') {
      await card.getByText(/Already counted/).waitFor();
      assert.equal(await add.count(), 0);
    } else await add.waitFor();
    assert.deepEqual((await stats(page)).writes, []);
    assert.equal(await card.locator('a').getAttribute('href'), '/cupcake/account?tab=fitness');
    assert.equal(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    if (mode === 'changed') {
      await total.click();
      await card.getByText(/Step change unconfirmed/).waitFor();
      assert.deepEqual((await stats(page)).writes, []);
      assert.equal(await total.isDisabled(), true);
      await card.getByText('Refresh step count').click();
      await card.getByText(/Recorded so far · 351/).waitFor();
      assert.equal(await total.isEnabled(), true);
    } else if (mode === 'total') {
      const edit = card.getByLabel('Steps from your call');
      await edit.fill('3.2');
      assert.equal(await total.isDisabled(), true);
      await edit.fill('1300');
      await total.click();
      await card.getByText(/Steps saved/).waitFor();
      const {writes} = await stats(page);
      assert.equal(writes[0].action, 'clock_steps_save');
      assert.equal(writes[0].steps, 1300);
      assert.equal(writes[0].requestId, steps.requestId);
      assert.equal(writes[0].expectedRevision, 4);
      assert.equal(writes.length, 1);
    } else if (mode !== 'replay') {
      assert.match(await add.innerText(), mode === 'missing' ? /1,200/ : /1,507/);
      await add.evaluate(btn => {btn.click(); btn.click();});
      await card.getByText(mode === 'badReceipt' ? /Step change unconfirmed/ : /Steps added/).waitFor();
      const {writes} = await stats(page);
      assert.equal(writes.length, 1);
      assert.equal(writes[0].action, 'clock_steps_add');
      assert.equal(writes[0].expectedSteps, mode === 'missing' ? null : 307);
      assert.equal(writes[0].expectedRevision, 4);
      assert.equal(writes[0].requestId, steps.requestId);
      assert.equal(writes[0].delta, 1200);
    }
    const reps = card.getByLabel('Check the reps for pushups');
    assert.equal(await reps.inputValue(), '52');
    if (mode === 'total') await reps.fill('53');
    const n = mode === 'total' ? 53 : 52;
    await card.getByRole('button', {name: 'Save ' + n + ' pushups'}).evaluate(btn => {btn.click(); btn.click();});
    await card.getByText(mode === 'badReceipt' ? /Workout unconfirmed/ : mode === 'replay' ? /Already handled/ : /Saved \d+ pushups/).waitFor();
    const {writes, events, auth} = await stats(page);
    assert.equal(auth, true);
    assert.equal(writes.filter(row => row.action === 'exercise_log').length, 1);
    assert.deepEqual(writes.at(-1), {action: 'exercise_log', requestId: exercise.requestId, performedAt: exercise.performedAt,
      basis: 'quick-log-unestimated', description: n + ' pushups', minutes: 0, kcal: 0, items: [{activity: 'pushups', reps: n}]});
    assert.deepEqual(events, mode === 'badReceipt' ? [] : writes.map(() => 'exercise'));
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS post-call activity ' + mode);
  }
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, {recursive:true, force:true});
}
