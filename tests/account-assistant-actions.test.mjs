import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-assistant-actions-'));
const server = await createServer({ cacheDir, plugins: [{ name: 'synthetic-assistant-actions', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-assistant-actions-preview.html'; next(); }); } }], define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen(); const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true });
const block = value => '```cupcake-action\n' + JSON.stringify(value) + '\n```';
const pad = n => String(n).padStart(2, '0'), local = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const hourAgo = local(new Date(Date.now() - 3600000)), today = local(new Date()).slice(0, 10);
const REPLY = ['Nice lunch! Here is everything ready for you to check and save.',
  block({ type: 'log_meal', description: 'Synthetic turkey sandwich and an apple', when: hourAgo, calories: 520, protein_g: 32 }),
  block({ type: 'log_workout', description: 'Synthetic brisk walk', when: hourAgo, minutes: 30, calories: 150 }),
  block({ type: 'add_groceries', items: ['Bananas', 'Oats', 'Greek yogurt'] }),
  block({ type: 'record_outcome', outcome: 'win', title: 'Synthetic walk after lunch', date: today }),
  block({ type: 'delete_meal', mealId: 'meal_1' })].join('\n\n');
const WRITES = new Set(['cash_purchase_save', 'reconcile_resolve', 'food_manual_log', 'exercise_log', 'weight_add', 'outcome_record', 'coach_plan_set', 'exercise_delete', 'body_checkin_delete', 'weight_correct', 'food_portion_set']);
async function open(width = 390, query = '') {
  const context = await browser.newContext({ timezoneId: 'America/Chicago', viewport: { width, height: 900 } });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.goto(base + '/cupcake/account'+query); await page.getByRole('switch', { name: 'Let the assistant suggest changes' }).waitFor();
  return { context, page, errors };
}
const requests = page => page.evaluate(() => window.suggestFixture.requests);
async function ask(page, text, reply) {
  await page.evaluate(r => { window.suggestFixture.replies.push(r); }, reply);
  await page.getByLabel('Message Cupcake').fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByRole('button', { name: 'Check status' }).last().waitFor();
  await page.evaluate(() => window.suggestFixture.answer());
  await page.getByRole('button', { name: 'Check status' }).last().click();
}
try {
  const m = await server.ssrLoadModule('/src/components/cupcake/assistantActionsModel.ts');
  const now = Date.now(), wrapped = m.wrapMessage('Log my lunch', { mealPlan: { meals: [] } });
  assert.match(wrapped,/Ordering or paying for food alone does not establish that I ate it/); assert.ok(wrapped.startsWith(m.ACTIONS_MARK)); assert.ok(wrapped.length <= 8000); assert.equal(m.shownMessage(wrapped), 'Log my lunch'); assert.equal(m.shownMessage('plain'), 'plain');
  assert.ok(m.wrapMessage('x'.repeat(m.MAX_WRAPPED_INPUT), { mealPlan: { groceries: 'y'.repeat(20000) } }).length <= 8000, 'a long plan is cut so the message fits the 8000-character limit');
  const {spendingQuestion,asksForPurchaseRecords} = await server.ssrLoadModule('/src/components/cupcake/chatSpending.ts');
  const earlyMonday = new Date('2026-11-30T04:10:00Z'); // Still Sunday, Nov 29 in Chicago.
  assert.deepEqual(spendingQuestion('How much have I spent on food this week?',earlyMonday),{date:'2026-11-29',period:'week',food:true,overview:false});
  assert.deepEqual(spendingQuestion('What did I spend last week?',earlyMonday),{date:'2026-11-22',period:'week',food:false,overview:false});
  assert.equal(spendingQuestion('How much did I spend yesterday?',earlyMonday).date,'2026-11-28');
  assert.equal(spendingQuestion('Food spending on 2026-11-04',earlyMonday).date,'2026-11-04');
  assert.equal(spendingQuestion('How much did I spend at a single store?',earlyMonday),null);
  assert.equal(spendingQuestion('How much food did I eat today?',earlyMonday),null);
  assert.equal(asksForPurchaseRecords('I spent $12 cash for lunch'),false);
  assert.equal(asksForPurchaseRecords('Review my bank transactions'),true);
  assert.equal(m.wrapMessage('I paid cash',{},earlyMonday,false).includes('log_cash'),false);
  assert.equal(m.wrapMessage('Log my lunch',{},earlyMonday,true).includes('log_cash'),false);
  assert.equal(m.wrapMessage('I paid cash',{},earlyMonday,true).includes('log_cash'),true);
  const found = m.suggestionsFrom(REPLY, now);
  assert.deepEqual(found.map(s => s.proposal?.type ?? null), ['log_meal', 'log_workout', 'add_groceries', 'record_outcome', null]);
  assert.match(found[4].problem, /does not allow/);
  assert.equal(m.replyText(REPLY), 'Nice lunch! Here is everything ready for you to check and save.');
  const bad = raw => m.parseProposal(raw, now).problem;
  assert.match(bad({ type: 'log_meal', description: 'x', when: local(new Date(now + 3 * 3600000)) }), /future/);
  assert.match(bad({ type: 'log_weight', value: 40, unit: 'lb' }), /66 to 550/);
  assert.match(bad({ type: 'log_weight', value: 180 }), /unit/);
  assert.match(bad({ type: 'log_workout', description: 'Run', minutes: 20 }), /calorie/);
  assert.match(bad({ type: 'log_workout', description: 'Run', minutes: 20, calories: 200, when: local(new Date(now - 40 * 86400000)) }), /31 days/);
  assert.match(bad({ type: 'log_meal', description: 'x', when: '2026-02-30T12:00' }), /time could not be read/);
  assert.match(bad({ type: 'add_groceries', items: ['x'.repeat(121)] }), /short line/);
  assert.equal(m.suggestionsFrom(Array(7).fill(block({ type: 'add_groceries', items: ['a'] })).join('\n'), now).length, 6, 'at most five usable suggestions, then one notice');
  const hex = await m.stableHex('turn:0:reply'); assert.equal(hex, await m.stableHex('turn:0:reply')); assert.notEqual(hex, await m.stableHex('turn:0:other reply'));
  const meal = m.requestFor(found[0].proposal, hex);
  assert.deepEqual(Object.keys(meal).sort(), ['action', 'confirmConsumed', 'consumedAt', 'dedupeKey', 'description', 'source', 'total']);
  assert.match(meal.dedupeKey, /^[\da-f]{8}-[\da-f]{4}-5[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  assert.match(m.requestFor(found[1].proposal, hex).requestId, /^ex_[a-f0-9]{32}$/);
  for (const p of found.slice(0, 4)) if (p.proposal.type !== 'add_groceries') assert.equal(['owner_id', 'ownerId', 'accountId', 'account_id', 'role', 'actor'].some(k => k in m.requestFor(p.proposal, hex)), false);
  assert.equal(m.groceriesWith('- [ ] Oats', ['oats']), null);
  assert.deepEqual(m.groceriesWith('- [ ] Oats\n', ['Oats', 'Kale']), { text: '- [ ] Oats\n- [ ] Kale', added: ['Kale'] });
  assert.match(bad({ type: 'set_portion', mealId: 'meal_1', fraction: 0 }), /¼, ½, ¾/);
  assert.match(bad({ type: 'set_portion', mealId: 'meal 1; drop', fraction: 0.5 }), /does not name a meal/);
  assert.match(bad({ type: 'review_purchase', purchaseId: 'l1', status: 'delete' }), /confirmed, not spending/);
  assert.match(bad({ type: 'save_workout_plan', days: { funday: [] } }), /mon to sun/);
  assert.match(bad({ type: 'save_workout_plan', days: { mon: [{ name: 'Run', minutes: 400 }] } }), /1 to 300/);
  assert.match(bad({ type: 'save_meal_plan', meals: [] }), /1 to 10/);
  assert.deepEqual(m.requestFor(m.parseProposal({ type: 'review_purchase', purchaseId: 'l1', status: 'undecided' }).proposal, hex).status, 'pending');
  assert.deepEqual(m.mealPlanWith({ meals: [], groceries: '- [ ] Oats', title: 'Old' }, m.parseProposal({ type: 'save_meal_plan', meals: [{ name: 'A', items: ['x'] }] }).proposal), { meals: [{ name: 'A', items: ['x'] }], groceries: '- [ ] Oats' });
  const big = m.wrapMessage('hello', { recentMeals: Array(40).fill({ mealId: 'meal_x', what: 'y'.repeat(70) }), purchases: [], mealPlan: { groceries: 'z'.repeat(19000) }, workoutPlan: null, recentWorkouts: [] });
  assert.ok(big.length <= 8000 && big.endsWith('My message:\nhello'));
  console.log('PASS: only the allowed kinds become suggestions; bad times, units and amounts are refused; ids are stable; no account fields');

  const { context, page, errors } = await open();
  assert.equal(await page.getByRole('switch', { name: 'Let the assistant suggest changes' }).isChecked(), false, 'off by default');
  await ask(page, 'Log my lunch please', REPLY);
  await page.getByText('Turn on Settings → Labs', { exact: false }).waitFor();
  assert.equal(await page.getByRole('region', { name: 'Suggested changes' }).count(), 0);
  let sent = (await requests(page)).find(r => r.action === 'quick_chat_begin');
  assert.equal(sent.text, 'Log my lunch please', 'with Labs off the message is sent unchanged');
  assert.equal((await requests(page)).some(r => WRITES.has(r.action)), false);
  console.log('PASS: with Labs off, messages are unchanged and replies show no Save buttons');

  await page.getByRole('switch', { name: 'Let the assistant suggest changes' }).check();
  const cards = page.getByRole('region', { name: 'Suggested changes' });
  await cards.waitFor(); // The earlier reply's suggestions become reviewable once Labs is on.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await ask(page, 'I had a turkey sandwich and an apple an hour ago and walked after', REPLY);
  sent = (await requests(page)).filter(r => r.action === 'quick_chat_begin').at(-1);
  assert.ok(sent.text.startsWith('[Cupcake app: assistant suggestions are on]')); assert.match(sent.text, /Synthetic week/); assert.match(sent.text, /meal_syn_a1/); assert.match(sent.text, /ex_syn0001aaaa/); assert.doesNotMatch(sent.text, /lnk_syn_77|Synthetic Coffee Co/, 'meal prompts must omit financial records'); assert.ok(sent.text.length <= 8000); assert.match(sent.text, /My message:\nI had a turkey sandwich/);
  await page.locator('p', { hasText: 'I had a turkey sandwich and an apple an hour ago and walked after' }).first().waitFor();
  assert.equal(await page.getByText('[Cupcake app', { exact: false }).count(), 0, 'the format instructions never show in the chat');
  const latest = cards.last();
  await latest.getByText('Synthetic turkey sandwich and an apple').waitFor();
  await latest.getByText('Suggestion not shown').waitFor();
  assert.equal((await requests(page)).some(r => WRITES.has(r.action)), false, 'nothing is written before a tap');
  if (process.env.SHOT_DIR) await latest.screenshot({ path: path.join(process.env.SHOT_DIR, 'assistant-suggestions-390.png') });

  await latest.getByRole('button', { name: 'Save meal' }).click();
  await latest.getByText('Saved to your food log.').waitFor();
  let writes = (await requests(page)).filter(r => WRITES.has(r.action));
  assert.equal(writes.length, 1); assert.equal(writes[0].action, 'food_manual_log'); assert.equal(writes[0].description, 'Synthetic turkey sandwich and an apple'); assert.deepEqual(writes[0].total, { calories: 520, protein_g: 32 });
  assert.equal(writes[0].generateIllustration,undefined, 'default saves leave paid artwork off');

  const groceries = page.getByRole('region', { name: 'Groceries preview' });
  assert.equal(await groceries.getByLabel('Grocery checklist').getByText('Bananas').count(), 0);
  await latest.getByRole('button', { name: 'Add to groceries' }).click();
  await latest.getByText('Added 2 to your grocery list (the rest were already there).').waitFor();
  await groceries.getByLabel('Grocery checklist').getByText('Bananas').waitFor(); // The groceries screen refreshed without a reload.
  const planSet = (await requests(page)).filter(r => r.action === 'coach_plan_set');
  assert.equal(planSet.length, 1); assert.equal(planSet[0].value.groceries, '- [ ] Oats\n- [x] Rice\n- [ ] Bananas\n- [ ] Greek yogurt'); assert.deepEqual(planSet[0].value.meals, [{ name: 'Mon dinner', items: ['salmon', 'rice'] }]); assert.ok(planSet[0].expected_value);

  await page.evaluate(() => { window.suggestFixture.failNext = 'exercise_log'; });
  await latest.getByRole('button', { name: 'Save workout' }).click();
  await latest.getByRole('alert').filter({ hasText: 'Not saved' }).waitFor();
  await latest.getByRole('button', { name: 'Save workout' }).click();
  await latest.getByText('Saved to your workout log.').waitFor();
  const workouts = (await requests(page)).filter(r => r.action === 'exercise_log');
  assert.equal(workouts.length, 2); assert.equal(workouts[0].requestId, workouts[1].requestId, 'a retry reuses the same request id'); assert.equal(workouts[1].basis, 'assistant-estimate');

  await latest.getByRole('button', { name: 'Not now' }).click();
  await latest.getByText('Not saved.', { exact: false }).waitFor();
  writes = (await requests(page)).filter(r => WRITES.has(r.action));
  assert.equal(writes.some(r => r.action === 'outcome_record'), false, 'a dismissed suggestion is never saved');
  assert.equal(writes.some(r => /delete|correct|portion/.test(r.action)), false);
  console.log('PASS: Labs on: plans are shared with the assistant, cards save only on tap, groceries refresh live, retries reuse ids, dismiss and refused kinds save nothing');

  await ask(page, 'I weighed 180.4 lb at breakfast', 'Ready for you to check.\n\n' + block({ type: 'log_weight', value: 180.4, unit: 'lb', when: hourAgo }));
  await cards.last().getByRole('button', { name: 'Save weight' }).click();
  await cards.last().getByText('Saved to your weight history.').waitFor();
  const weight = (await requests(page)).find(r => r.action === 'weight_add');
  assert.equal(weight.value, 180.4); assert.equal(weight.unit, 'lb'); assert.equal(weight.source.type, 'owner-request'); assert.match(weight.observedAt, /Z$/);
  assert.deepEqual(await page.evaluate(() => window.suggestFixture.blocked), []); assert.deepEqual(errors, []);
  const EDIT_REPLY = ['Ready for you to check.',
    block({ type: 'set_portion', mealId: 'meal_syn_a1', fraction: 0.5 }),
    block({ type: 'remove_workout', workoutId: 'ex_syn0001aaaa' }),
    block({ type: 'review_purchase', purchaseId: 'lnk_syn_77', status: 'not_spending' }),
    block({ type: 'set_portion', mealId: 'meal_syn_old', fraction: 0.5 }),
    block({ type: 'remove_workout', workoutId: 'ex_invented' })].join('\n\n');
  await ask(page, 'Half portion on the burrito, remove the walk, and the coffee was a work expense', EDIT_REPLY);
  const edits = cards.last();
  await edits.getByText('Synthetic burrito bowl', { exact: false }).waitFor();
  await edits.getByText('Synthetic walk logged by mistake', { exact: false }).waitFor();
  await edits.getByText('Synthetic Coffee Co', { exact: false }).waitFor();
  await edits.getByText('cannot be changed here', { exact: false }).waitFor();
  await edits.getByText('not found in the last 31 days', { exact: false }).waitFor();
  assert.equal(await edits.getByText('Changes something already saved').count(), 5);
  assert.equal((await requests(page)).some(r => ['food_portion_set', 'exercise_delete', 'reconcile_resolve'].includes(r.action)), false, 'edits wait for a tap');
  if (process.env.SHOT_DIR) await edits.screenshot({ path: path.join(process.env.SHOT_DIR, 'assistant-edits-390.png') });
  await edits.getByRole('button', { name: 'Change portion' }).click();
  await edits.getByText('Portion set to ½; this meal now counts 450 kcal.').waitFor();
  await edits.getByRole('button', { name: 'Remove workout' }).click();
  await edits.getByText('Workout removed from your log.').waitFor();
  await edits.getByRole('button', { name: 'Mark purchase' }).click();
  await edits.getByText('Purchase marked: Not spending (ignored in totals).').waitFor();
  const changes = (await requests(page)).filter(r => ['food_portion_set', 'exercise_delete', 'reconcile_resolve'].includes(r.action));
  assert.deepEqual(changes.map(r => [r.action, r.mealId || r.id, r.fraction ?? r.status ?? null]), [['food_portion_set', 'meal_syn_a1', 0.5], ['exercise_delete', 'ex_syn0001aaaa', null], ['reconcile_resolve', 'lnk_syn_77', 'ignored']]);
  console.log('PASS: edit cards show the exact record first, refuse unknown or locked records, and change only after a tap');

  const PLAN_REPLY = ['Here are both plans.',
    block({ type: 'save_meal_plan', title: 'Synthetic easy dinners', meals: [{ name: 'Mon dinner', items: ['chicken', 'rice'], kcal: 600 }, { name: 'Tue dinner', items: ['lentil soup'] }] }),
    block({ type: 'save_workout_plan', days: { mon: [{ name: 'Strength', minutes: 30 }], fri: [{ name: 'Walk', minutes: 45 }] } })].join('\n\n');
  await ask(page, 'Write my dinner plan and a workout plan', PLAN_REPLY);
  const plans = cards.last();
  await plans.getByText('Your grocery list is kept.').waitFor();
  await plans.getByRole('button', { name: 'Save meal plan' }).click();
  await plans.getByText('Meal plan saved with 2 meals; your grocery list is unchanged.').waitFor();
  const mealPlan = (await requests(page)).filter(r => r.action === 'coach_plan_set' && r.kind === 'meal_plan').at(-1);
  assert.equal(mealPlan.value.title, 'Synthetic easy dinners'); assert.equal(mealPlan.value.meals.length, 2); assert.match(mealPlan.value.groceries, /Bananas/, 'groceries are kept'); assert.ok(mealPlan.expected_value);
  await plans.getByRole('button', { name: 'Save workout plan' }).click();
  await plans.getByText('Weekly workout plan saved.').waitFor();
  assert.deepEqual(await page.evaluate(() => window.suggestFixture.workoutPlan), { days: { mon: [{ name: 'Strength', minutes: 30 }], fri: [{ name: 'Walk', minutes: 45 }] } });
  console.log('PASS: meal and workout plans save from the chat on a tap; the meal plan keeps the grocery list');

  await ask(page, 'Fingerstick 104 just now, and set my target to 2000', ['Ready to check.', block({ type: 'log_glucose', value: 104, unit: 'mg/dL', method: 'fingerstick', when: hourAgo }), block({ type: 'set_calorie_target', calories: 2000 }), block({ type: 'log_glucose', value: 104, unit: 'mg/dL', when: hourAgo })].join('\n\n'));
  const health = cards.last();
  await health.getByText('Current target: 2200 kcal a day').waitFor();
  await health.getByText('fingerstick or another manual meter', { exact: false }).waitFor();
  await health.getByRole('button', { name: 'Save reading' }).click();
  await health.getByText('Saved as a manual glucose reading.').waitFor();
  await health.getByRole('button', { name: 'Change target' }).click();
  await health.getByText('Daily target set to 2000 kcal from today.').waitFor();
  const glucose = (await requests(page)).find(r => r.action === 'glucose_add'), target = (await requests(page)).find(r => r.action === 'food_settings_save');
  assert.equal(glucose.method, 'fingerstick'); assert.equal(glucose.unit, 'mg/dL'); assert.equal(glucose.source.type, 'owner-request');
  assert.equal(target.calorieTarget, 2000); assert.equal(target.expenditureEstimate, 2600, 'the energy estimate is kept'); assert.match(target.effectiveFrom, /^\d{4}-\d\d-\d\d$/);
  console.log('PASS: glucose needs its method; a calorie target change shows the current target and keeps the energy estimate');

  await page.getByRole('switch',{name:'Spending breakdown'}).check();
  const accountAnswer = page.getByRole('region',{name:'Account spending answer'});
  const beforeLookup = (await requests(page)).length;
  await page.getByLabel('Message Cupcake').fill('How much did I spend on food this week?');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await accountAnswer.getByText('$14.60 recorded subtotal.').waitFor();
  assert.equal(await accountAnswer.getByText('Coverage is incomplete.').count(),1);
  await accountAnswer.getByText('Pending activity is excluded from food spending.').waitFor();
  assert.equal(await accountAnswer.getByText(/Bank holds/).count(),0);
  assert.deepEqual((await requests(page)).slice(beforeLookup).map(r=>r.action),['spending_summary'],'An explicit money lookup only reads the signed-in aggregate');
  await ask(page,'Give me a quick update','Synthetic wellness recap');
  await accountAnswer.getByText('$41.32 recorded subtotal.').waitFor();
  await accountAnswer.getByText(/Bank holds \(1\) \$1\.00 · Card alerts in USD \(2\) \$3\.00 · Of those, backed by receipts \(1\) \$1\.75/).waitFor();
  await accountAnswer.getByText(/Cupcake checked bank data Nov 12, 9:30 AM CST/).last().waitFor();
  await accountAnswer.getByText(/3 card alerts awaiting currency confirmation/).waitFor();
  const recapBody = (await requests(page)).filter(r=>r.action==='quick_chat_begin').at(-1).text;
  assert.doesNotMatch(recapBody,/4132|41\.32|lnk_syn_77|Synthetic Coffee Co/);
  await ask(page,'Can you review my transactions?', 'Synthetic review');
  assert.match((await requests(page)).filter(r=>r.action==='quick_chat_begin').at(-1).text,/lnk_syn_77/);
  const cashReply = block({type:'log_cash',date:today,merchant:'Synthetic soup stall',amountCents:620,category:'food'});
  await ask(page,'I paid $6.20 cash at the soup stall. Log it.',cashReply);
  const cashCard = page.locator('li.cc-suggestion').filter({hasText:'Synthetic soup stall'}).last();
  const cashRequests = async ()=>(await requests(page)).filter(r=>r.action==='cash_purchase_save');
  assert.deepEqual(await cashRequests(),[]);
  await page.evaluate(()=>{window.suggestFixture.loseCashAck=true;});
  await cashCard.getByRole('button',{name:'Save cash purchase'}).click();
  await cashCard.getByRole('alert').waitFor();
  await cashCard.getByRole('button',{name:'Save cash purchase'}).click();
  await cashCard.getByText('This cash purchase was already saved.').waitFor();
  const writesCash=await cashRequests();
  assert.equal(writesCash.length,2); assert.deepEqual(writesCash[0],writesCash[1]);
  assert.equal(await page.evaluate(()=>window.suggestFixture.saved.cash.size),1);
  await page.getByRole('switch',{name:'Spending breakdown'}).uncheck();
  assert.equal(await cashCard.getByRole('button',{name:'Save cash purchase'}).count(),0);
  const aggregateCount=(await requests(page)).filter(r=>r.action==='spending_summary').length;
  await ask(page,'How much did I spend yesterday?', 'Synthetic no aggregate available.');
  assert.equal((await requests(page)).filter(r=>r.action==='spending_summary').length,aggregateCount);
  console.log('PASS: Chat uses Chicago aggregate totals, isolates them from model prompts and gates owner-confirmed cash saves with idempotent replay.');
  if (process.env.AXE) {
    await page.addScriptTag({ path: process.env.AXE });
    const issues = await page.evaluate(async () => (await window.axe.run(document.querySelector('[aria-label="Suggested changes"]'), { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id));
    assert.deepEqual(issues, []); console.log('PASS: axe finds no serious or critical issues in the suggestion cards');
  }
  await context.close();
  console.log('PASS: a weight suggestion saves with its unit and an owner-confirmed source');

  {
    const review = await open(360, '?descriptionReview&separateActivity');
    const recap = review.page.getByRole('region', { name: 'Save cards from this conversation' });
    const conversation = review.page;
    assert.equal(await conversation.getByRole('switch',{name:'Save cards from voice and phone calls', exact:true}).isChecked(),false);
    assert.equal(await conversation.getByRole('switch',{name:'Let the assistant suggest changes', exact:true}).isChecked(),false);
    const instant = await conversation.locator('[data-fixture-call-time]').getAttribute('data-fixture-call-time');
    const effort = block({type:'log_workout',description:'Moving boxes',when:instant,minutes:15,calories:90});
    const item = block({type:'log_meal',description:'Synthetic pear',when:instant});
    const prompt = 'What portion of the stew did you eat?';
    await conversation.evaluate(r=>window.suggestFixture.replies.push(r), [prompt, effort, item, item].join('\n'));
    const sent = async action => (await requests(conversation)).filter(r => r.action === action);
    assert.equal((await sent('quick_chat_begin')).length, 0);
    await recap.getByRole('button',{name:'Review with AI'}).click();
    await conversation.waitForFunction(()=>window.suggestFixture.requests.some(r=>r.action==='quick_chat_begin'));
    await conversation.evaluate(()=>window.suggestFixture.answer());
    await recap.getByText(prompt).waitFor();
    const initial = (await sent('quick_chat_begin'))[0];
    assert.ok(initial.text.includes('handled separately: workouts, steps'));
    assert.ok((await recap.getByRole('link',{name:'Answer in this chat'}).getAttribute('href')).includes('thread='+initial.threadId));
    assert.equal(await recap.getByRole('button',{name:'Save meal',exact:true}).count(),1);
    assert.equal(await recap.getByRole('button',{name:'Save workout',exact:true}).count(),0);
    await conversation.getByRole('button',{name:'Reopen Assistant'}).click();
    await conversation.getByLabel('Saved conversations').selectOption(initial.threadId);
    await conversation.getByRole('region',{name:'Suggested changes'}).first().getByText('Synthetic pear',{exact:true}).waitFor();
    assert.equal(await conversation.getByRole('button',{name:'Save workout',exact:true}).count(),0);
    assert.equal(await conversation.getByRole('button',{name:'Save meal',exact:true}).count(),2,'one copy in each view');
    assert.equal((await sent('quick_chat_begin')).length,1);
    assert.equal((await sent('food_description_estimate')).length,0);
    assert.equal((await requests(conversation)).filter(r=>WRITES.has(r.action)).length,0);
    const followUp = block({type:'log_meal',description:'One bowl of synthetic stew',when:instant});
    await ask(conversation,'One bowl',[item,effort,followUp].join('\n'));
    assert.ok((await sent('quick_chat_begin'))[1].text.startsWith(m.ACTIONS_MARK));
    await conversation.getByRole('region',{name:'Suggested changes'}).nth(1).getByText('One bowl of synthetic stew',{exact:true}).waitFor();
    assert.equal(await conversation.getByRole('button',{name:'Save meal',exact:true}).count(),3,'follow-up omits an already offered meal');
    assert.equal(await conversation.getByRole('button',{name:'Save workout',exact:true}).count(),0,'follow-up omits handled sets');
    assert.equal((await sent('food_description_estimate')).length,0,'follow-up preview does not start extra paid work');
    assert.equal((await requests(conversation)).filter(r=>WRITES.has(r.action)).length,0);
    assert.deepEqual(review.errors,[]);
    await review.context.close();
    console.log('PASS: voice review uses one opt-in reply, omits handled activity, deduplicates repeated proposals and links to the same chat without writes');

  }
  const preview=await open(390,'?descriptionReview'), spoken=preview.page;
  await spoken.getByRole('switch',{name:'Let the assistant suggest changes'}).check();
  const byAction=async action=>(await requests(spoken)).filter(r=>r.action===action);
  const callTime=await spoken.locator('[data-fixture-call-time]').getAttribute('data-fixture-call-time');
  const spokenReply=block({type:'log_meal',description:'Something',when:callTime.slice(0,16),protein_g:0});
  await spoken.evaluate(r=>window.suggestFixture.replies.push(r),spokenReply);
  await spoken.getByRole('button',{name:'Review with AI'}).click();
  await spoken.waitForFunction(()=>window.suggestFixture.requests.some(r=>r.action==='quick_chat_begin'));
  await spoken.evaluate(()=>window.suggestFixture.answer());
  const voiceCard=spoken.getByRole('region',{name:'Suggested changes'}).last();
  await voiceCard.getByRole('button',{name:'Use call time'}).waitFor();
  assert.equal((await byAction('food_manual_log')).length,0);
  await voiceCard.getByRole('button',{name:'Use call time'}).click();
  await voiceCard.getByRole('button',{name:'Estimate nutrition',exact:true}).waitFor();
  assert.equal((await byAction('food_description_estimate')).length,0,'review and confirming the timestamp do not start a second paid estimate');
  await voiceCard.getByRole('button',{name:'Estimate nutrition',exact:true}).click();
  await voiceCard.getByText('What food and portion did you have?').waitFor();
  assert.equal(await voiceCard.getByRole('button',{name:'Save meal',exact:true}).count(),0);
  await voiceCard.getByRole('button',{name:'Edit description'}).click();
  await voiceCard.getByLabel('Food and portion').fill('One synthetic plum and a small yogurt');
  await voiceCard.getByRole('button',{name:'Estimate again'}).click();
  await voiceCard.getByText('180 kcal · Estimated').waitFor();
  await voiceCard.getByText('0 g protein · 22 g carbs').waitFor();
  await voiceCard.getByText('Portion assumptions').click();
  await voiceCard.getByText('140–210 kcal estimated').waitFor();
  await spoken.getByRole('switch',{name:'Generate illustrations for described meals'}).check();
  const estimates=await byAction('food_description_estimate');
  assert.ok(estimates.every(req=>req.generateIllustration===undefined), 'opening or editing a preview cannot request artwork');
  assert.equal(estimates.length,2);
  assert.deepEqual(estimates.map(r=>r.description),['Something','One synthetic plum and a small yogurt']);
  assert.notEqual(estimates[0].request_id,estimates[1].request_id);
  assert.equal((await byAction('food_manual_log')).length,0);
  await spoken.evaluate(when=>window.suggestFixture.meals.push({id:'meal_'+'f'.repeat(32),source:'account-photo-estimate',description:'Plum yogurt photographed at lunch',
    consumedAt:when,sheetLoggedAt:when,imageStored:true,total:{calories:240},portion:{editable:true}}),callTime);
  await voiceCard.getByRole('button',{name:'Save meal',exact:true}).click();
  await voiceCard.getByText('Plum yogurt photographed at lunch').waitFor();
  assert.equal((await byAction('food_manual_log')).length,0,'the possible match itself cannot save a meal');
  await voiceCard.getByRole('button',{name:'Keep existing meal'}).click();
  await voiceCard.getByText('Kept your existing meal.',{exact:false}).waitFor();
  assert.equal((await byAction('food_manual_log')).length,0);
  await voiceCard.getByRole('button',{name:'Review again'}).click();
  await voiceCard.getByRole('button',{name:'Edit description'}).click();
  await voiceCard.getByLabel('Food and portion').fill('One synthetic plum and a small yogurt');
  await voiceCard.getByRole('button',{name:'Estimate again'}).click();
  await voiceCard.getByText('180 kcal · Estimated').waitFor();
  await spoken.evaluate(()=>{window.suggestFixture.loseMealAck=true;});
  await voiceCard.getByRole('button',{name:'Save meal',exact:true}).click();
  await voiceCard.getByRole('button',{name:'Save as a separate meal'}).click();
  await spoken.getByRole('switch',{name:'Generate illustrations for described meals'}).uncheck();
  await voiceCard.getByRole('button',{name:'Check meal save'}).click();
  await voiceCard.getByText('Saved to your food log · 180 kcal.').waitFor();
  const deliveries=await byAction('food_manual_log');
  assert.equal(deliveries[0].consumedAt,callTime);
  assert.equal(deliveries.length,2); assert.deepEqual(deliveries[1],deliveries[0]); assert.equal(deliveries[0].generateIllustration,true);
  assert.equal(deliveries[0].descriptionEstimateId,estimates[1].request_id);
  assert.deepEqual(deliveries[0].total,{protein_g:0});
  assert.equal(await spoken.evaluate(()=>window.suggestFixture.saved.meals.size),1);
  const mealThread=(await byAction('quick_chat_create')).find(r=>r.title==='Save cards from a voice conversation');
  // The same turn reopened through the text surface keeps its Save receipt.
  await spoken.getByRole('button',{name:'Reopen Assistant'}).click();
  await spoken.getByLabel('Saved conversations').selectOption(mealThread.threadId);
  await spoken.getByRole('region',{name:'Suggested changes'}).first().getByText('Already saved.',{exact:true}).waitFor();
  assert.equal(new Set((await byAction('food_description_estimate')).map(req=>req.request_id)).size,2);

  const duplicateMealKeys = [];
  spoken.on('console', message => {
    if (message.type() === 'error' && /two children with the same key/.test(message.text())) duplicateMealKeys.push(message.text());
  });
  await spoken.getByRole('button',{name:'Open old snack'}).click();
  const savedDialog=spoken.getByRole('dialog');
  // The heading appears only after opening the editor, which locks nutrition edits.
  const explanationButton = savedDialog.getByRole('region', { name: 'What you actually ate' })
    .getByRole('button', { name: 'Add a meal note' });
  await explanationButton.waitFor();
  assert.deepEqual(duplicateMealKeys, [], 'the nutrition and explanation editors coexist with distinct React identities');
  await savedDialog.getByRole('button',{name:'Estimate nutrition'}).click();
  await savedDialog.getByRole('button',{name:'Apply estimate'}).waitFor();
  assert.equal((await byAction('food_description_estimate_apply')).length,0);
  await savedDialog.getByRole('button',{name:'Apply estimate'}).click();
  assert.equal((await byAction('food_description_estimate_apply'))[0].generateIllustration,undefined);
  await savedDialog.getByText('180 kcal',{exact:true}).waitFor();
  await explanationButton.waitFor();
  assert.equal(await savedDialog.getByRole('button',{name:'Estimate nutrition'}).count(),0);
  await savedDialog.getByText('Estimate details & sources').click();
  await savedDialog.getByText('Provided nutrition · protein').waitFor();
  assert.equal((await byAction('food_description_estimate_apply'))[0].mealId,'meal_synthetic_blank');
  assert.equal((await byAction('food_manual_log')).length,2);
  assert.equal(await spoken.evaluate(()=>window.suggestFixture.describedMeal.total.protein_g),0);
  assert.equal(await spoken.evaluate(()=>window.suggestFixture.describedMeal.consumedAt),'2026-01-01T13:00:00Z');
  await savedDialog.getByRole('button',{name:'Edit calories'}).click();
  await savedDialog.getByLabel('Calories eaten (kcal)').fill('95');
  await savedDialog.getByRole('button',{name:'Save calories'}).click();
  await savedDialog.getByText('95 kcal',{exact:true}).waitFor();
  await savedDialog.getByText('Calories (edited)',{exact:true}).waitFor();
  assert.deepEqual((await byAction('food_calories_correct'))[0],{action:'food_calories_correct',mealId:'meal_synthetic_blank',calories:95,expectedCalories:180});
  assert.equal((await byAction('food_manual_log')).length,2);
  assert.deepEqual(duplicateMealKeys, []);
  assert.deepEqual(preview.errors,[]); await preview.context.close();
  console.log('PASS: synthetic spoken meal prompts for details, previews calories, preserves known zero, replays one save across Recap/chat, and attaches to the old meal in place');

  const narrow = await open(320);
  await narrow.page.getByRole('switch', { name: 'Let the assistant suggest changes' }).check();
  await ask(narrow.page, 'Log lunch', REPLY);
  await narrow.page.getByRole('region', { name: 'Suggested changes' }).getByRole('button', { name: 'Save meal' }).waitFor();
  const wide = await narrow.page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map(e => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`));
  assert.equal(await narrow.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal scroll at 320px: ' + wide.join(' | '));
  assert.deepEqual(narrow.errors, []); await narrow.context.close();
  console.log('PASS: 320px has no horizontal scroll');
} finally { await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
