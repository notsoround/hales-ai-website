// Exercise Today and Food through their normal signed-in routes with a fictional account only.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-meal-clock-'));
const server = await createServer({
  optimizeDeps: { entries: ['tests/account-browser-preview.tsx'], include: ['lucide-react', 'tesseract.js', '@mediapipe/tasks-vision'] },
  cacheDir, envDir: false, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'synthetic-food-route', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
});
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await (process.env.CUPCAKE_TEST_BROWSER === 'webkit' ? webkit : chromium).launch();
const receiptOnly = process.argv.includes('--course-receipt');
const coursesOnly = receiptOnly || process.argv.includes('--meal-courses');
async function run() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return /^https?:$/.test(url.protocol) && url.origin !== base ? route.abort() : route.continue();
  });
  await page.clock.install({ time: new Date('2026-11-12T20:00:00Z') });
  await page.addInitScript(() => {
    const owner = 'acc_synthetic_a';
    localStorage.setItem('synthetic-account-server', owner);
    const now = Date.now(), ago = minutes => new Date(now - minutes * 60000).toISOString();
    const historyOffset = new URLSearchParams(location.search).has('historyOnly') ? 24 * 60 : 0;
    const portions = [500, 260, 180, 210, 320, 190];
    const meals = ['Lentil bowl', 'Pear and yogurt', 'Tomato soup', 'Pita and hummus', 'Salmon and rice', 'Blackberry tart'].map((description, i) => ({
      id: 'meal_' + String(i + 1).padStart(32, '0'), description, source: 'account-photo-estimate',
      consumedAt: ago(historyOffset + 110 - i * 15), accountLoggedAt: ago(historyOffset + 110 - i * 15), logDestination: 'account-local',
      logState: 'logged', countedInTotals: true, imageStored: true, total: { calories: portions[i] },
      portion: { editable: true, fraction: 1, label: 'full', choices: [0.25, 0.5, 0.75, 1], adjusted: false },
    }));
    const query = new URLSearchParams(location.search);
    const groupNextPhoto = query.has('groupNextPhoto');
    // Importing legacy audio drafts is unrelated to these clock and camera checks.
    if (groupNextPhoto || query.has('pairedMeals')) sessionStorage.setItem('synthetic-legacy-seeded', '1');
    const priorMeal = meals.at(-1);
    window.cameraMealReads = 0;
    const recentMealRead = groupNextPhoto ? new Promise(resolve => { window.releaseRecentMeal = resolve; }) : null;
    const foodRead = query.has('holdMeals') ? new Promise(resolve => { window.releaseMealHistory = resolve; }) : null;
    if (query.has('emptyMeals')) meals.length = 0;
    if (query.has('pairedMeals')) {
      meals.splice(2);
      meals[0].description = 'Lentil bowl with spinach, tomatoes, roasted pumpkin seeds and sourdough';
      meals[1].description = 'Cinnamon pear, yogurt and granola with honey and walnuts';
    }
    const mixed = query.has('mixedClock');
    if (mixed) {
      const [known, unknown] = meals;
      const caption = 'Cinnamon pear with yogurt, oats, sliced almonds, toasted coconut and a spoonful of apple compote. '
        + 'A few berries are scattered around the edge of the bowl. A piece of sourdough rests on a small green plate beside the bowl, '
        + 'with a thin spread of soft cheese, roasted sesame seeds and a handful of fresh herbs.';
      meals.splice(0, meals.length,
        { ...known, description: caption, consumedAt: ago(10), source: 'manual-entry', imageStored: false, illustrationRequested: true, total: { calories: 150 } },
        { ...unknown, description: 'Sunflower spread', consumedAt: ago(15), source: 'manual-entry', imageStored: false, total: { calories: null } });
    }
    const pendingClock = mixed && new URLSearchParams(location.search).has('pendingClock');
    if (pendingClock) meals[1].nutritionEstimateStatus='pending';
    window.completeMealEstimate = () => Object.assign(meals[1],{total:{calories:105},nutritionEstimateStatus:'applied',descriptionEstimateId:'synthetic-estimate'});
    window.clockNutritionWrites = 0;
    window.mealHistoryOffline = new URLSearchParams(location.search).has('mealsOffline');
    const scale = { id: 'synthetic-weight', kind: 'measurement', weightLb: 176, measuredAt: ago(180), source: 'scale' };
    const target = new URLSearchParams(location.search).has('noTarget') ? null : 2200;
    const expenditure = new URLSearchParams(location.search).has('withBurn') ? 3050 : null;
    window.syntheticWalk = { steps: 0, reads: 0, workoutKcal: 0 };
    const pendingDate = new URLSearchParams(location.search).get('pendingDate');
    const pending = pendingDate ? { pendingCount: 2, pendingByDay: { [pendingDate]: 2 } } : { pendingCount: 0 };
    let photoRequest;
    let photoMeal;
    window.photoUploads=0;
    window.syntheticMealUpload = input => {
      window.photoUploads++;
      photoMeal = { ...meals[0], id:'meal_'+'a'.repeat(32), description:'Synthetic soup photo', consumedAt:input.consumed_at,
        accountLoggedAt:input.consumed_at, total:{calories:330},
        ...(input.same_meal_as === priorMeal?.id ? { sameMealAs: priorMeal.id, mealGroupId: priorMeal.id } : {}) };
      photoRequest = {request_id:input.request_id, meal_id:photoMeal.id, attempt:'synthetic-photo-attempt', status:'queued', dispatched:false, error:null};
      return {request:photoRequest};
    };
    window.finishPhotoAnalysis = () => { photoRequest.status='completed'; meals.push(photoMeal); };
    window.syntheticReceiptNavigation = (account, body) => {
      if (account !== owner) return;
      if (query.has('clockHealthReadings')) {
        if (body.action === 'glucose_manual_list') return { entries: [{ id:'synthetic-glucose', glucoseMgDl:92, observedAt:ago(10), method:'fingerstick' }] };
        if (body.action === 'daily_recap') return { recap: {
          date: body.date, timezone:'America/Chicago', sleep:{status:'recorded',source:'ringconn',asleepMinutes:450},
        }};
        if (body.action === 'ringconn_night_list') return { entries: [{ night_id:'2026-11-12', captured_at:ago(60), metrics:{sleep:{asleep_minutes:450}} }] };
      }
      if (['food_description_estimate','food_description_estimate_apply','food_manual_log'].includes(body.action)) window.clockNutritionWrites++;
      if (body.action === 'food_meal_illustration' && mixed && body.mealId === meals[0].id) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 12;
        return { illustration: { status: 'ready', dataUrl: canvas.toDataURL('image/webp') } };
      }
      if (body.action === 'food_photo_status' && photoRequest && body.request_id===photoRequest.request_id) {
        return {request:photoRequest, ...(photoRequest.status==='completed'?{meal:photoMeal}:{})};
      }
      if (body.action === 'food_history' && window.mealHistoryOffline) throw Error('Synthetic interrupted meal read');
      if (body.action === 'food_history') {
        const recent = groupNextPhoto && !photoRequest ? { sameMealCandidate: { id: priorMeal.id, description: priorMeal.description,
          loggedAt: priorMeal.accountLoggedAt, consumedAt: priorMeal.consumedAt } } : {};
        if (body.recentPhotoOnly) {
          window.cameraMealReads++;
          return recentMealRead ? recentMealRead.then(() => ({ meals: [], ...recent })) : { meals: [] };
        }
        const result = { meals, total: meals.length, ...pending, undatedLoggedCount: 0,
          ...recent };
        return foodRead ? foodRead.then(() => result) : result;
      }
      if (body.action === 'food_settings_get') return { settings: { calorieTarget: target, expenditureEstimate: expenditure, effectiveFrom: '2026-11-01' } };
      if (body.action === 'food_get') return { meal: meals.find(m => m.id === body.mealId) };
      if (body.action === 'food_portion_set') {
        const i = meals.findIndex(meal => meal.id === body.mealId);
        if (i < 0) throw Error('Unexpected synthetic meal');
        meals[i].total.calories = portions[i] * body.fraction;
        meals[i].portion = { ...meals[i].portion, fraction: body.fraction, adjusted: true };
        return { meal: meals[i], unchanged: false };
      }
      if (body.action === 'food_photo_thumbnail' || body.action === 'food_photo') {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 12;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = body.mealId === meals[0].id ? '#847950' : '#a6a95d';
        ctx.fillRect(0, 0, 12, 12);
        return { photo: { dataUrl: canvas.toDataURL('image/jpeg') } };
      }
      if (body.action === 'weight_list') return { latestMeasurement: scale, measurements: [scale], total: 1 };
      if (body.action === 'exercise_list') return { entries: window.syntheticWalk.workoutKcal ? [{
        id: 'exercise_synthetic', description: 'Indoor cycling', performedAt: ago(3),
        minutes: 12, basis: 'local-met', kcal: window.syntheticWalk.workoutKcal, items: [],
      }] : [] };
      if (body.action === 'steps_list' && body.includeA55Intervals) {
        window.syntheticWalk.reads++;
        return { entries: [], a55Intervals: [{ start: ago(20), end: ago(5), steps: window.syntheticWalk.steps }] };
      }
    };
  });
  async function pairedMeals() {
    await page.setViewportSize({ width: 384, height: 752 });
    await page.goto(base + '/cupcake/account?tab=feed&pairedMeals=1');
    await page.locator('.nx-md-face').waitFor();
    await setLab(true);
    await page.locator('.cc-clock-band g').nth(1).waitFor();
    await page.locator('.cc-dial-clock-disclosure > summary').click();
    const readRows = async selector => {
      const items = page.locator(selector + ' .cc-clock-item');
      await items.nth(1).waitFor();
      const rows = await items.evaluateAll(nodes => nodes.map(item => {
        const track = item.querySelector('.cc-meal-clock-track');
        const fill = track.firstElementChild;
        const { width, height } = track.getBoundingClientRect();
        const ring = document.querySelector('.cc-clock-band g[data-meal-id="' + item.dataset.mealId + '"] .cc-clock-band-fill');
        return {
          id: item.dataset.mealId, name: item.querySelector('strong').textContent,
          time: item.querySelector('time').textContent, amount: item.querySelector('.cc-meal-clock-meta > span').textContent,
          width, height, color: getComputedStyle(fill).backgroundColor,
          bar: fill.getBoundingClientRect().width / width, ring: Number(ring.getAttribute('stroke-dasharray').split(' ')[0]),
        };
      }));
      assert.equal(rows.length, 2);
      for (const row of rows) {
        assert.match(row.time, /[AP]M CST/);
        assert.match(row.amount, /^Est\. \d+ kcal left$/);
        assert.ok(row.width >= 140 && row.height >= 4, JSON.stringify(row));
        assert.ok(row.bar > 0 && row.bar < 1 && Math.abs(row.bar - row.ring) < .001, JSON.stringify(row));
      }
      return rows;
    };
    const today = await readRows('.cc-dial-clock-panel');
    if (process.env.CUPCAKE_RING_SCREENSHOTS) await page.screenshot({path: join(process.env.CUPCAKE_RING_SCREENSHOTS, 'today-rows.png')});
    const visible = await page.locator('.cc-clock-meal-choice').evaluateAll(buttons => buttons.map(button => {
      const {left, bottom, width} = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(left + width / 2, bottom - 5));
    }));
    assert.deepEqual(visible, [true, true], 'Both meals fit above the navigation without extra scrolling');
    await page.getByRole('button', { name: 'Open meal clock in Food' }).click();
    await page.locator('.cc-clock-band g').nth(1).waitFor();
    const food = await readRows('.cc-meal-clock-list');
    if (process.env.CUPCAKE_RING_SCREENSHOTS) await page.screenshot({path: join(process.env.CUPCAKE_RING_SCREENSHOTS, 'food-rows.png')});
    for (let i = 0; i < today.length; i++) {
      for (const key of ['id','name','time','width','height','color']) assert.equal(today[i][key], food[i][key], key);
      assert.ok(Math.abs(today[i].bar - food[i].bar) < .01);
    }
    console.log('Today and Food share the two visible meal bars, rings, times and estimates at 384 × 752.');
  }
  if (process.argv.includes('--meal-bars')) return pairedMeals();
  // An unread meal history cannot establish zero calories or an empty fasting record.
  // Leave Food while its actual upload is queued. Today must pick up the worker result by reading it.
  for (const grouped of coursesOnly ? [true] : [false, true]) {
    await page.goto(base + '/cupcake/account' + (grouped ? '?tab=feed&groupNextPhoto=1' : '?tab=snap'));
    let fileInput = page.getByLabel('Choose meal photo file');
    if (grouped) {
      await page.locator('.nx-md-face').waitFor();
      await setLab(true);
      await page.locator('button[data-nav="snap"]').click();
      const camera = page.getByRole('dialog', { name:'Camera', exact:true });
      await page.waitForFunction(() => window.cameraMealReads === 1);
      assert.equal(await camera.getByRole('button', { name:'Choose from library' }).isEnabled(), true);
      assert.equal(await camera.getByText(/Recent meal photo/).count(), 0);
      await page.evaluate(() => window.releaseRecentMeal());
      await camera.getByText(/Recent meal photo/).waitFor();
      fileInput = camera.getByLabel('Choose photo from library');
    } else {
      await page.getByRole('region',{name:'Food calendar'}).waitFor();
    }
    await fileInput.waitFor({state:'attached'});
    await fileInput.evaluate(async input => {
      const canvas=document.createElement('canvas');canvas.width=32;canvas.height=24;
      const blob=await new Promise(resolve=>canvas.toBlob(resolve));
      const transfer=new DataTransfer();
      transfer.items.add(new File([blob],'soup.png',{type:'image/png',lastModified:Date.now()}));
      input.files=transfer.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    if (grouped) {
      const review = page.getByRole('dialog', { name:'Review capture' });
      await review.getByRole('radio', { name:'Meal', exact:true }).check();
      await review.getByRole('button', { name:'Log meal', exact:true }).click();
      const choice = page.getByRole('dialog', { name: 'Part of the same meal?' });
      await choice.waitFor();
      assert.match(await choice.innerText(), /Blackberry tart/);
      // Check real hit targets before a Playwright click can auto-scroll a hidden decision.
      for (const [width, height] of [[390, 844], [320, 668], [1280, 900], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.clock.runFor(120);
        assert.equal(await page.evaluate(() => window.scrollY), 0);
        for (const name of ['Add as another course', 'Log as a new meal', 'Keep draft']) {
          const reachable = await choice.getByRole('button',{name, exact:true}).evaluate(el => {
            const b = el.getBoundingClientRect();
            return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth
              && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
          });
          assert.ok(reachable, name + ' must be tappable before scrolling at ' + width);
        }
        if (process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS, 'decide-' + width + '.png')});
      }
      assert.equal(await page.evaluate(() => window.photoUploads), 0);
      await choice.getByRole('button', { name:'Add as another course', exact:true }).click();
    }
    await page.getByText('Photo saved. Waiting to estimate your meal…',{exact:true}).waitFor();
    if (receiptOnly) {
      await page.evaluate(()=>window.finishPhotoAnalysis());
      const receipt = page.locator('.cc-account-photo-receipt');
      await receipt.getByText('This course · 330 kcal (estimate)', {exact:true}).waitFor({timeout:10000});
      await receipt.getByText('Meal · 2 courses', {exact:true}).waitFor();
      await receipt.getByText('≈520 kcal', {exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>window.photoUploads),1);
      if (process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS, 'receipt.png')});
      await page.getByRole('button',{name:'Log another photo',exact:true}).click();
      const next = page.getByRole('dialog',{name:'Meal camera',exact:true});
      await next.getByRole('button',{name:'Close camera'}).click();
      await receipt.getByText('≈520 kcal', {exact:true}).waitFor();
      await page.locator('.cc-course-actions').getByRole('button',{name:'Done',exact:true}).click();
      await receipt.waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>window.photoUploads),1);
      console.log('PASS camera confirms course and meal, reopens in a tap and keeps receipt on cancel.');
      return;
    }
    await page.locator('button[data-nav="feed"]').click();
    await page.waitForFunction(()=>document.querySelector('.nx-md-face .nx-big')?.textContent==='1,660kcal');
    await page.getByRole('status').filter({hasText:'Estimating meal photo…'}).waitFor();
    await page.evaluate(()=>window.finishPhotoAnalysis());
    await page.waitForFunction(()=>document.querySelector('.nx-md-face .nx-big')?.textContent==='1,990kcal');
    assert.equal(await page.evaluate(()=>window.photoUploads),1);
    assert.equal(await page.getByText('Estimating meal photo…',{exact:true}).count(),0);
    if (grouped) {
      // First render after the write, before a minute tick could hide a stale link.
      assert.match(await page.locator('.nx-last-meal').innerText(), /Synthetic soup photo/);
      const courseRings = page.locator('.cc-clock-band g[data-meal-id]');
      await courseRings.nth(6).waitFor();
      assert.match(await page.locator('.cc-dial-clock-disclosure summary').innerText(), /6 meals/);
      const [priorRing, addedRing] = await courseRings.evaluateAll(rows => rows.slice(-2).map(row => ({
        id: row.dataset.mealId, color: row.getAttribute('stroke'), fraction: row.querySelector('.cc-clock-band-fill').getAttribute('stroke-dasharray'),
      })));
      assert.notEqual(priorRing.id, addedRing.id);
      assert.equal(priorRing.color, addedRing.color);
      assert.notEqual(priorRing.fraction, addedRing.fraction, 'The linked course must retain its own eating time');
      for (const advance of [0, 61000]) {
        if (advance) await page.clock.fastForward(advance);
        await page.locator('.nx-notif-btn').click();
        const message = page.locator('.nx-notif-panel .nx-bell-message').first();
        assert.match(await message.innerText(), /Synthetic soup photo/);
        await message.getByRole('button', {name: 'Review lunch'}).click();
        const opened = page.getByRole('dialog', {name:'Meal details'});
        await opened.getByRole('heading', {name:'Synthetic soup photo', exact:true}).waitFor({timeout:3000});
        await opened.getByRole('button', {name:'Close meal details'}).click();
      }
      await page.locator('button[data-nav="snap"]').click();
      await page.getByRole('dialog', { name:'Camera', exact:true }).getByRole('button', { name:'Food log', exact:true }).click();
      await page.getByRole('group', { name:'Calendar scale' }).getByRole('button', { name:'Week', exact:true }).click();
      await page.getByRole('group', { name:'Weekly food calendar' }).getByRole('button', { name:/6 meals, 1,990 kcal/ }).click();
      await page.getByRole('button', { name:/Another course.*Synthetic soup photo/ }).click();
      const details = page.getByRole('dialog', { name:'Meal details' });
      const group = details.locator('.cc-meal-courses');
      await group.getByText('2 courses', {exact:true}).waitFor({timeout:4000});
      await group.getByText('≈520 kcal', {exact:true}).waitFor();
      await details.getByText('Portion of this course only', {exact:true}).waitFor();
      await group.locator('summary').click();
      assert.equal(await group.getByRole('button').count(),2);
      assert.match(await group.locator('[aria-current]').innerText(), /330 kcal/);
      for (const [width,height] of [[320,668],[390,844],[1280,900],[390,844]]) {
        await page.setViewportSize({width,height});
        assert.ok(await group.evaluate(el=> el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth));
        if (process.env.SHOTS) await page.screenshot({animations:'disabled', path:join(process.env.SHOTS, 'courses-'+width+'.png')});
      }
      await details.getByRole('button', { name:/Blackberry tart/ }).click();
      await details.getByRole('heading', { name:'Blackberry tart', exact:true }).waitFor();
      await setLab(false);
      await details.getByRole('button', {name:'Half',exact:true}).click();
      await group.getByText('≈425 kcal', {exact:true}).waitFor({timeout:5000});
      await group.locator('summary').click();
      assert.match(await group.locator('[aria-current]').innerText(), /95 kcal/);
      assert.match(await group.getByRole('button',{name:/Synthetic soup/}).innerText(), /330 kcal/);
      assert.equal(await page.evaluate(()=>window.photoUploads),1);
      console.log('Signed-in camera adds one course, refreshes Today calories without raising the meal count, and links to the prior original in Food.');
    }
  }
  if (coursesOnly) return;
  for (const empty of [false, true]) {
    await page.goto(base + '/cupcake/account?tab=feed&holdMeals=1&noTarget=1' + (empty ? '&emptyMeals=1' : ''));
    const face = page.locator('.nx-md-face');
    const tray = page.locator('.nx-md-tray');
    const unavailable = page.locator('.nx-md-unavailable');
    const calories = page.getByRole('tab', { name: /^Calories/i });
    const fasting = page.getByRole('tab', { name: /^Fasting/i });
    await unavailable.getByText(/Unavailable readings/).click();
    const noCalories = unavailable.getByRole('region', { name: 'Calories', exact:true });
    const noFasting = unavailable.getByRole('region', { name: 'Fasting', exact:true });
    await noCalories.getByText('Loading food log…', { exact:true }).waitFor();
    await noFasting.getByText('Loading food log…', { exact:true }).waitFor();
    assert.equal(await calories.count(), 0, 'unread calories must not appear as a zero reading');
    assert.equal(await fasting.count(), 0, 'an unread meal log must not establish fasting');
    assert.doesNotMatch(await noCalories.innerText(), /Meals logged|0\s*kcal/);
    assert.doesNotMatch(await noFasting.innerText(), /None yet|No meal logged yet/);
    await page.evaluate(() => window.releaseMealHistory());
    if (empty) {
      await noCalories.getByText('No calorie total yet', { exact:true }).waitFor();
      await noCalories.getByText('Unknown', {exact:true}).waitFor();
      await noFasting.getByText('No meal logged yet', { exact:true }).waitFor();
      assert.equal(await calories.count(), 0, 'no intake evidence must not render a measured zero');
      assert.equal(await fasting.count(), 0);
      continue;
    }
    await fasting.click();
    await face.getByText(/Since your last logged meal/).waitFor();
    await calories.click();
    await page.waitForFunction(() => document.querySelector('.nx-md-face .nx-big')?.textContent === '1,660kcal');
    await page.locator('.nx-md-drill').click();
    await tray.getByText('Meals logged', {exact:true}).waitFor();
  }
  console.log('Today calorie and fasting dials distinguish loading from confirmed meals and a genuinely empty day.');
  await page.goto(base + '/cupcake/account?tab=snap&clockHealthReadings=1');
  await page.getByRole('region', { name: 'Food calendar' }).waitFor();
  const card = page.getByRole('region', { name: 'Meal energy clock' });
  assert.equal(await card.count(), 0);
  assert.equal(await page.evaluate(() => window.syntheticWalk.reads), 0);
  const foodFace = page.locator('.nx-food-hero-num'), todayFace = page.locator('.nx-md-face .nx-big');
  const bands = page.locator('.cc-clock-band');
  const segments = bands.locator('g[data-meal-id]');
  const readBands = () => segments.evaluateAll(nodes => Object.fromEntries(nodes.map(node => [
    node.dataset.mealId, Number(node.dataset.remainingKcal),
  ])));
  async function selectRing(index, mealName) {
    const path = segments.nth(index).locator('.cc-clock-ring-hit');
    await path.waitFor();
    await path.evaluate(node => node.ownerSVGElement.scrollIntoView({ behavior:'instant', block:'center' }));
    const point = await path.evaluate(node => {
      const matrix = node.getScreenCTM(), length = node.getTotalLength();
      for (const fraction of [.26, .45, .6, .74, .88]) {
        const { x, y } = node.getPointAtLength(length * fraction).matrixTransform(matrix);
        if (document.elementFromPoint(x, y) === node) return { x, y };
      }
      return null;
    });
    assert.ok(point, `No tappable part of the ${mealName} ring after scrolling it into view`);
    await page.mouse.click(point.x, point.y);
    const detail = page.getByRole('dialog', { name:'Meal details' }).filter({hasText: mealName});
    await detail.waitFor();
    await detail.getByRole('button', {name:'Close meal details'}).click();
  }
  const today = async () => {
    await page.locator('nav button[data-nav="feed"]').click();
    await page.getByRole('tab', { name: /^Calories/i }).click();
  };
  function setLab(enabled) {
    return page.evaluate(async mode => {
      (await import('/src/components/cupcake/labsFlags.ts')).writeLab('meal-energy-clock', mode);
    }, enabled);
  }
  const waitForFoodCalories = expected => page.waitForFunction(value => document.querySelector('.nx-food-hero-num')?.textContent.trim() === value + 'kcal', expected);
  const expectPrimary = async (locator, expected) => {
    await locator.filter({ hasText: expected.toLocaleString('en-US') }).waitFor();
    assert.equal((await locator.innerText()).replaceAll(',', '').replace(/\s*kcal$/, '').trim(), String(expected));
  };
  async function checkShortLandscape(viewer, trigger, isIllustration) {
    const initialSize = page.viewportSize();
    const protocol = await page.context().newCDPSession(page);
    try {
      await protocol.send('Emulation.setEmulatedOSTextScale', { scale: 2 });
      for (const [width, height] of [[667, 320], [568, 280]]) {
        await page.setViewportSize({ width, height });
        const area = viewer.getByRole('region', {name: /inspection area/});
        await page.clock.runFor(400);
        const actualArea = await area.boundingBox();
        assert.ok(actualArea.height >= height - 20, `Expected a full-height image at ${width}×${height}, saw ${JSON.stringify(actualArea)}`);
        assert.ok(await viewer.locator('h2').evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 36), 'System text size applies to the caption');
        await viewer.getByRole('button', {name: 'Zoom in'}).click();
        await viewer.getByRole('button', {name: isIllustration ? 'Fit illustration' : 'Fit photo'}).click();
        await viewer.getByText('100%', {exact: true}).waitFor();
        const reachable = await viewer.evaluate(el => [...el.querySelectorAll('button')].every(button => {
          const box = button.getBoundingClientRect();
          return box.width >= 44 && box.height >= 44 && box.left >= 0 && box.top >= 0 &&
            box.right <= innerWidth && box.bottom <= innerHeight &&
            button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
        }));
        assert.ok(reachable, 'Every viewer control remains visible and tappable');
        if (isIllustration) {
          const description = viewer.locator('.cc-photo-description');
          await description.locator('summary').press('Enter');
          assert.match(await description.locator('p').innerText(), /fresh herbs\./);
          const canReachEnd = await description.evaluate(el => {
            const caption = el.parentElement;
            caption.scrollTop = caption.scrollHeight;
            return el.querySelector('p').getBoundingClientRect().bottom <= caption.getBoundingClientRect().bottom + 1;
          });
          assert.ok(canReachEnd, 'Long descriptions can be read to the final line');
          await description.locator('summary').press('Enter');
        } else {
          assert.ok(await viewer.getByRole('button', {name: /Previous photo|Next photo/}).count() > 0, 'Adjacent originals remain reachable');
        }
      }
      const close = viewer.getByRole('button', {name: isIllustration ? 'Back to meal' : 'Close', exact: true});
      await close.click();
      await viewer.waitFor({state: 'hidden'});
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
    } finally {
      await protocol.send('Emulation.setEmulatedOSTextScale', { scale: 1 });
      await protocol.detach();
      await page.setViewportSize(initialSize);
    }
  }
  await waitForFoodCalories('1,660');
  assert.equal(await bands.count(), 0);
  await today();
  await expectPrimary(todayFace, 1660);
  assert.equal(await bands.count(), 0);
  await setLab(true);
  await segments.nth(5).waitFor();
  for (const topic of ['Fasting', 'Glucose', 'Sleep']) {
    await page.getByRole('tab', { name: new RegExp(topic, 'i') }).click();
    assert.equal(await bands.count(), 0, topic + ' must retain its own dial');
  }
  await page.getByRole('tab', { name: /calories/i }).click();
  await segments.nth(5).waitFor();
  const onToday = await readBands();
  assert.equal(Object.keys(onToday).length, 6, 'A distinct meter for each meal');
  const radii = await segments.evaluateAll(nodes => nodes.map(node => Number(node.dataset.radius)));
  assert.ok(radii.every((r, i) => !i || r > radii[i - 1]), 'Oldest meal is innermost and each meal has its own radius');
  if (process.env.CUPCAKE_RING_SCREENSHOTS) {
    await page.locator('.nx-md').screenshot({ path: join(process.env.CUPCAKE_RING_SCREENSHOTS, 'today-rings-mobile.png'), animations: 'disabled' });
  }
  await selectRing(0, 'Lentil bowl');
  await page.locator('.cc-dial-clock-disclosure > summary').click();
  assert.equal(await page.getByRole('list', { name: 'Recent meals on the clock' }).getByRole('listitem').count(), 6);
  const choice = page.getByRole('button', { name: /Salmon and rice/ });
  await choice.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', {name: 'Meal details'}).filter({hasText:'Salmon and rice'}).getByRole('button', {name:'Close meal details'}).click();
  assert.ok(await choice.evaluate(node => node === document.activeElement));
  await page.getByRole('button', { name: 'Open meal clock in Food' }).click();
  await card.waitFor();
  await page.waitForFunction(() => document.activeElement?.matches('#meal-energy-clock .cc-meal-clock-heading') && !location.hash);
  await card.getByText('Last 16 hours', { exact: true }).waitFor();
  assert.match(await card.locator('.cc-meal-clock-heading').innerText(), /to zero|View clears/);
  const older = card.locator('.cc-meal-clock-entry').filter({ hasText: 'Lentil bowl' });
  const more = card.getByRole('button', { name: /show more meals/i });
  if (await more.count()) await more.click();
  await older.waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.cc-meal-clock-list img').length === 6);
  await segments.nth(5).waitFor();
  if (process.env.CUPCAKE_RING_SCREENSHOTS) {
    await page.locator('.nx-food-hero').screenshot({ path: join(process.env.CUPCAKE_RING_SCREENSHOTS, 'food-rings-mobile.png'), animations: 'disabled' });
  }
  await selectRing(5, 'Blackberry tart');
  const before = await readBands();
  assert.deepEqual(Object.keys(before).sort(), Object.keys(onToday).sort());
  for (const key of Object.keys(before)) assert.ok(Math.abs(onToday[key] - before[key]) <= 1, 'Both dials agree for ' + key);
  await expectPrimary(foodFace, 1660);
  // The next scheduled read picks up walking that occurred while all six meals were active.
  const reads = await page.evaluate(() => window.syntheticWalk.reads);
  await page.evaluate(() => { window.syntheticWalk.steps = 1200; });
  await page.clock.fastForward(5 * 60000);
  await page.waitForFunction(prior => window.syntheticWalk.reads > prior, reads);
  await page.waitForFunction(previous => {
    const nodes = Array.from(document.querySelectorAll('.cc-clock-band g[data-meal-id]'));
    return nodes.length === 6 && nodes.every(node => previous[node.dataset.mealId] - Number(node.dataset.remainingKcal) > 5);
  }, before);
  const afterWalk = await readBands();
  const changes = Object.keys(before).map(key => before[key] - afterWalk[key]);
  assert.ok(Math.max(...changes) - Math.min(...changes) <= 1.1, 'New burn is shared evenly across all active meals');
  await expectPrimary(foodFace, 1660);
  await older.locator('summary').click();
  await older.getByRole('button',{name:'View meal details'}).click();
  const dialog = page.getByRole('dialog', { name: 'Meal details' }).filter({ hasText: 'Lentil bowl' });
  const originalTrigger = dialog.locator('.cc-meal-photo-btn');
  await originalTrigger.click();
  await checkShortLandscape(page.locator('.cc-photo-viewer'), originalTrigger, false);
  await dialog.getByRole('button', { name: 'Half', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('dialog button[aria-label="Half"]')?.getAttribute('aria-pressed') === 'true');
  await dialog.getByRole('button', { name: 'Close meal details' }).click();
  await waitForFoodCalories('1,410');
  await segments.nth(5).waitFor();
  const afterEdit = await readBands();
  const changedKey = Object.keys(before).sort()[0];
  assert.ok(Math.abs(afterWalk[changedKey] - afterEdit[changedKey] - 250) <= 1, 'Portion edit adjusts the original meal');
  await today();
  await segments.nth(5).waitFor();
  await expectPrimary(todayFace, 1410);
  const afterNavigation = await readBands();
  assert.deepEqual(Object.keys(afterEdit).sort(), Object.keys(afterNavigation).sort());
  for (const key of Object.keys(afterEdit)) assert.ok(Math.abs(afterEdit[key] - afterNavigation[key]) <= 1, 'Updated estimates agree for ' + key);
  await setLab(false);
  await bands.waitFor({ state: 'detached' });
  await expectPrimary(todayFace, 1410);
  // A fresh fictional account session without a calorie goal shows intake itself.
  await page.goto(base + '/cupcake/account?tab=feed&noTarget=1');
  await expectPrimary(todayFace, 1660);
  assert.equal(await page.locator('.nx-md-centre small').textContent(), 'Eaten today');
  await setLab(true);
  await segments.nth(5).waitFor();
  const beforeWorkout = await readBands();
  await page.evaluate(() => { window.syntheticWalk.workoutKcal = 120; });
  await page.clock.fastForward(5 * 60000);
  await page.waitForFunction(prior => {
    const nodes = Array.from(document.querySelectorAll('.cc-clock-band g[data-meal-id]'));
    return nodes.length === 6 && nodes.every(node => prior[node.dataset.mealId] - Number(node.dataset.remainingKcal) >= 19);
  }, beforeWorkout);
  await expectPrimary(todayFace, 1660);
  // Aged-out meals are still reachable through the empty clock, with their logged calories intact.
  await page.goto(base + '/cupcake/account?tab=snap&historyOnly=1');
  await card.locator('.cc-meal-clock-heading').click();
  await card.getByText('Blackberry tart · Outside the 16-hour view', { exact: true }).waitFor();
  await card.getByRole('button', { name: 'View meal in food history' }).click();
  const timeline = page.locator('.cc-nutrition-timeline');
  await page.waitForFunction(() => document.activeElement?.classList.contains('cc-nutrition-timeline'));
  await page.waitForFunction(() => {
    const heading = document.querySelector('.cc-nutrition-timeline h3');
    const header = document.querySelector('.cc-top');
    if (!heading || !header) return false;
    const top = heading.getBoundingClientRect().top;
    return top >= header.getBoundingClientRect().bottom && top < window.innerHeight / 3;
  });
  assert.equal(await timeline.getByText('Outside the 16-hour view', { exact: true }).count(), 6);
  await timeline.getByRole('button', { name: /Blackberry tart.*190/ }).click();
  const saved = page.getByRole('dialog', { name: 'Meal details' });
  await saved.getByRole('heading', { name: 'Blackberry tart' }).waitFor();
  await saved.getByRole('button', { name: 'Close meal details' }).click();
  await setLab(false);
  await timeline.getByText('Outside the 16-hour view', { exact: true }).first().waitFor({state: 'detached'});
  assert.equal(await timeline.getByRole('button', { name: /Blackberry tart.*190/ }).count(), 1);
  for (const [width, scheme] of [[390, 'dark'], [1280, 'light']]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(value => localStorage.setItem('cupcake-account-scheme-v1', value), scheme);
    await page.goto(base + '/cupcake/account?tab=snap&mixedClock=1');
    await page.getByRole('region', { name: 'Food calendar' }).waitFor();
    await setLab(true);
    const header = card.locator('.cc-meal-clock-heading');
    await header.waitFor();
    await header.filter({ hasText: 'Known balance' }).waitFor();
    assert.equal(await page.locator('html').getAttribute('data-cc-scheme'), scheme);
    const box = await header.boundingBox();
    assert.ok(box.height >= 44 && box.height < 100 && box.width <= width);
    await header.focus();
    await page.keyboard.press('Enter');
    const pear = card.locator('.cc-meal-clock-entry').filter({ hasText: 'Cinnamon pear' });
    await pear.getByRole('img', { name: 'AI meal illustration' }).waitFor();
    const caption = pear.locator('summary strong');
    const closedHeight = await caption.evaluate(el => el.clientHeight);
    assert.ok(await caption.evaluate(el => el.scrollHeight > el.clientHeight && getComputedStyle(el).webkitLineClamp === '2'));
    assert.match(await pear.locator('summary').ariaSnapshot(), /fresh herbs/);
    await pear.locator('summary').click();
    assert.ok(await caption.evaluate(el => el.clientHeight) > closedHeight);
    const rowImage = await pear.getByRole('img', { name:'AI meal illustration' }).getAttribute('src');
    await pear.getByRole('button', {name:'View meal details'}).click();
    const detailArt = saved.getByRole('button', {name:'Open full AI meal illustration'});
    await detailArt.waitFor();
    assert.equal(await detailArt.locator('img').getAttribute('src'), rowImage, 'Detail uses the same saved bitmap as the meal row');
    const thumbnailCredit = detailArt.getByText('AI illustration', {exact: true});
    assert.ok(await thumbnailCredit.evaluate(el => parseFloat(getComputedStyle(el).fontSize) <= 11));
    const thumbnail = await detailArt.locator('img').boundingBox();
    await detailArt.click();
    const viewer = page.getByRole('dialog', { name: 'AI meal illustration viewer' });
    const close = viewer.getByRole('button', { name: 'Close illustration viewer' });
    await close.waitFor();
    assert.ok(await close.evaluate(el => el === document.activeElement));
    const frame = await viewer.boundingBox();
    assert.ok(frame.width >= width - 1 && Math.abs(frame.x) <= 1 && Math.abs(frame.y) <= 1);
    assert.ok(frame.height >= await page.evaluate(() => innerHeight) - 1);
    assert.ok((await viewer.getByRole('img', { name: /Cinnamon pear/ }).boundingBox()).width > thumbnail.width);
    assert.equal(await viewer.getByRole('img', { name: /Cinnamon pear/ }).getAttribute('src'), rowImage);
    const credit = viewer.getByText('AI meal illustration', { exact: true });
    await credit.waitFor();
    assert.equal(await credit.evaluate(el => getComputedStyle(el).color), await viewer.evaluate(el => getComputedStyle(el).color));
    if (scheme === 'dark') {
      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 });
      const area = viewer.getByRole('region', { name: 'Illustration inspection area' });
      const box = await area.boundingBox(), x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
      const touch = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y, radiusX: 2, radiusY: 2 })) });
      await touch('touchStart', [[1, x - 25, y], [2, x + 25, y]]);
      await touch('touchMove', [[1, x - 42, y], [2, x + 42, y]]);
      await touch('touchMove', [[1, x - 60, y], [2, x + 60, y]]);
      await touch('touchEnd', []);
      await page.waitForFunction(() => parseInt(document.querySelector('.cc-photo-viewer [role=status]').textContent) >= 225);
      const offset = await area.evaluate(el => el.scrollLeft);
      await touch('touchStart', [[1, x, y]]);
      await touch('touchMove', [[1, x - 45, y]]);
      await touch('touchEnd', []);
      assert.ok(await area.evaluate(el => el.scrollLeft) > offset + 20, 'Pinch zoom allows one-finger panning');
      assert.equal(await page.evaluate(() => visualViewport.scale), 1, 'pinch only scales the image');
      await viewer.getByRole('button', { name: 'Fit illustration' }).click();
      await viewer.getByText('100%', { exact: true }).waitFor();
      await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await session.detach();
      await checkShortLandscape(viewer, detailArt, true);
      await detailArt.click();
      await close.waitFor();
    }
    const mealUrl = page.url();
    await page.goBack();
    await viewer.waitFor({ state: 'hidden' });
    assert.equal(page.url(), mealUrl);
    assert.ok(await detailArt.evaluate(el => el === document.activeElement));
    await page.goForward();
    await close.waitFor();
    await page.keyboard.press('Shift+Tab');
    const backToMeal = viewer.getByRole('button', { name: 'Back to meal' });
    assert.ok(await backToMeal.evaluate(el => el === document.activeElement));
    await backToMeal.press('Enter');
    await viewer.waitFor({ state: 'hidden' });
    assert.ok(await detailArt.evaluate(el => el === document.activeElement));
    await detailArt.press('Enter');
    await close.waitFor();
    await viewer.getByRole('button', { name: 'Zoom in' }).press('Enter');
    await viewer.getByText('150%', { exact: true }).waitFor();
    await close.click();
    await viewer.waitFor({ state: 'hidden' });
    assert.ok(await detailArt.evaluate(el => el === document.activeElement));
    await detailArt.press('Enter');
    await close.waitFor();
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden' });
    assert.ok(await detailArt.evaluate(el => el === document.activeElement));
    assert.ok(await saved.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await saved.getByRole('button', {name:'Close meal details'}).click();
    await pear.locator('summary').click();
    const spread = card.locator('.cc-meal-clock-entry').filter({ hasText: 'Sunflower spread' });
    assert.equal(await spread.locator('.cc-meal-clock-track').count(), 0, 'Unknown calories never look depleted');
    await spread.locator('summary').filter({ hasText: 'Calories needed' }).focus();
    await page.keyboard.press('Space');
    await spread.getByRole('button', { name: 'Estimate nutrition' }).click();
    await saved.getByRole('heading', { name: 'Sunflower spread' }).waitFor();
    await saved.getByRole('button', { name: 'Estimate nutrition' }).waitFor();
    assert.equal(await page.evaluate(() => window.clockNutritionWrites), 0);
    await saved.getByRole('button', { name: 'Close meal details' }).click();
    await today();
    await page.locator('.cc-dial-clock-disclosure > summary').click();
    const line = page.getByRole('list', { name: 'Recent meals on the clock' }).locator('.cc-clock-item-name').filter({ hasText: 'Cinnamon pear' });
    assert.ok(await line.evaluate(el => el.scrollHeight > el.clientHeight && getComputedStyle(el).webkitLineClamp === '2'));
    await page.getByRole('button', { name: 'Open meal clock in Food' }).click();
    await card.locator('.cc-meal-clock-entry').filter({ hasText: 'Cinnamon pear' }).waitFor();
  }
  await page.goto(base + '/cupcake/account?tab=snap&mealsOffline');
  const hero = page.getByRole('region', { name: 'Food summary' });
  const retryHistory = hero.getByRole('button', { name:'Try again', exact:true });
  await retryHistory.waitFor();
  await hero.locator('.nx-food-hero-sub').filter({hasText: /Synthetic interrupted meal read|Couldn’t reach Cupcake right now/}).waitFor();
  assert.equal(await hero.locator('.nx-food-hero-num').innerText(), '—');
  await page.evaluate(() => { window.mealHistoryOffline = false; });
  await retryHistory.click();
  await hero.getByText('540 left · 2,200 goal', {exact:false}).waitFor();
  for (const tab of ['snap','feed']) {
    await page.goto(base + '/cupcake/account?tab='+tab+'&mixedClock=1&pendingClock=1');
    await setLab(true);
    await (tab==='snap' ? card.locator('.cc-meal-clock-heading') : page.locator('.cc-dial-clock-disclosure > summary')).click();
    await page.getByText('Estimating calories',{exact:false}).first().waitFor();
    await page.evaluate(()=>window.completeMealEstimate());
    await page.clock.fastForward(3500);
    await expectPrimary(tab==='snap'?foodFace:todayFace,255);
    assert.equal(await page.evaluate(()=>window.clockNutritionWrites),0);
  }
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(base + '/cupcake/account?tab=snap&withBurn=1&pendingDate=2026-11-11');
  await segments.nth(5).waitFor();
  const summaryBalance = page.locator('.cc-food-dial-day small');
  await summaryBalance.filter({hasText:/^Est. [\d,]+ kcal deficit so far$/}).waitFor();
  assert.equal((await summaryBalance.innerText()).replace(/^Est. | so far$/g, ''), await page.locator('.cc-food-day-energy-heading strong').innerText());
  if (process.env.CUPCAKE_RING_SCREENSHOTS) {
    await page.locator('.nx-food-hero').screenshot({ path: join(process.env.CUPCAKE_RING_SCREENSHOTS, 'food-rings-mobile.png'), animations: 'disabled' });
  }
  await page.goto(base + '/cupcake/account?tab=snap&withBurn=1&pendingDate=2026-11-12');
  await page.locator('.cc-food-day-energy-heading strong').getByText('Unavailable').waitFor();
  assert.equal(await summaryBalance.count(), 0, 'Today’s pending photo keeps the Today balance unavailable');
  await page.goto(base + '/cupcake/account?tab=snap&withBurn=1&mixedClock=1');
  await foodFace.filter({hasText:'150'}).waitFor();
  assert.equal(await summaryBalance.count(), 0, 'Incomplete calories must not imply a deficit');
  await pairedMeals();
  console.log('Illustration viewer passed two-finger zoom and pan, Fit, keyboard zoom, Back, Forward, Close, Escape and thumbnail focus restoration.');
  console.log('Pending described meal settled on each open screen without navigation, manual application or a second save.');
  console.log('Mobile dark and desktop light clock disclosures, keyboard control, saved illustration and existing-meal nutrition review with zero writes passed.');
  console.log('Six overlapping meals, matching Today/Food dials, equal-share walking/workout updates, portion edit, preserved daily calories and Labs boundaries passed.');
}
try { await run(); }
finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
