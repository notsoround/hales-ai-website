// Deterministic bursts with a virtual clock and synthetic identities, no network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source = readFileSync('src/components/cupcake/accountSession.ts', 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
const flush = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(r => {resolve = r;}); return {promise,resolve}; };
const identity = {account_id:'synthetic', email:'test@example.invalid', name:'Test'};
const ok = extra => ({ status:200, ok:true, json:async () => ({ok:true, identity, ...extra}) });
const limited = (error = 'try_later') => ({ status:429, ok:false, json:async () => error ? {ok:false, error} : null });

async function setup(handler) {
  let t = 0, id = 0;
  const timers = new Map(), attempts = [];
  const env = {
    exports:{}, AbortController, DOMException, Event, performance: {now: () => t},
    setTimeout: (call, delay) => { timers.set(++id,{call, time:t+delay}); return id; },
    clearTimeout: key => timers.delete(key),
    window:{dispatchEvent(){}},
    require: name => {assert.match(name,/accountMode/);return {ACCOUNT_SESSIONS:true};},
    fetch: async (url, init) => {
      if (url.endsWith('/session')) return ok();
      assert.ok(url.endsWith('/data'));
      const body = JSON.parse(init.body);
      attempts.push({ t, action: body.action });
      return handler(body, attempts.length);
    },
  };
  vm.runInNewContext(code, env);
  await env.exports.restoreSession();
  const advance = async delta => {
    const target = t+delta;
    await flush();
    for (;;) {
      const job = Array.from(timers.entries()).sort((a,b)=>a[1].time-b[1].time)[0];
      if (!job || job[1].time>target) break;
      timers.delete(job[0]);
      t=job[1].time;
      job[1].call();
      await flush();
    }
    t=target;
  };
  return {api:env.exports, attempts, advance};
}

// A whole screen of requests meets a throttle. Only one pending read can probe.
// While that probe is unresolved, writes have a free slot but are never replayed.
{
  const probe = deferred();
  const {api,attempts,advance} = await setup(({action},n) => {
    if (action==='food_manual_log') return limited(null);
    if (n<=6) return limited();
    if (n===8) return probe.promise;
    return ok();
  });
  const reads = Array.from({length:12}, (_,i) => api.accountData({action:'food_history',limit:i+1}));
  const all = Promise.all(reads);
  await advance(1400);
  assert.equal(attempts.length,6);
  await assert.rejects(api.accountData({action:'food_manual_log'}), /Too many attempts/);
  assert.equal(attempts.length,7);
  await advance(10000);
  assert.equal(attempts.length,8);
  assert.equal(attempts[7].t,1500);
  probe.resolve(ok());
  await flush();
  await all;
  assert.equal(attempts.length,19);
  assert.equal(attempts.filter(x=>x.action==='food_manual_log').length,1);
}
// A persistent 429 fails visibly after bounded attempts. Leaving an account
// cancels waiting reads and removes the throttle from the next account.
{
  const {api,attempts,advance} = await setup((_,n) => n<=3 ? limited() : ok());
  const failed = assert.rejects(api.accountData({action:'food_history'}), {code:'account_read_throttled'});
  await advance(4500); await failed;
  assert.deepEqual(attempts.map(x=>x.t),[0,1500,4500]);
  const old = assert.rejects(api.accountData({action:'feed_get'}), {name:'AbortError'});
  await advance(300);
  await api.restoreSession();
  await old;
  await api.accountData({action:'food_history'});
  await advance(16000);
  assert.equal(attempts.length,4);
  assert.equal(attempts[3].t,4800);
}
// A user retry during cooldown can be abandoned without blocking other readers.
{
  const {api,attempts,advance} = await setup((_,n)=>n===1 ? limited() : ok());
  const controller = new AbortController();
  const old = assert.rejects(api.accountData({action:'food_history'},controller.signal), {name:'AbortError'});
  await advance(100);
  controller.abort(); await old;
  const next=api.accountData({action:'food_settings_get'});
  await advance(1500); await next;
  assert.deepEqual(attempts.map(x=>x.action),['food_history','food_settings_get']);
}
// A confirmed edit invalidates in-flight meal reads even when the query is unchanged.
{
  const old=deferred();
  const {api,attempts}=await setup((_,n)=>n===1 ? old.promise : ok({version:2}));
  const before=api.accountData({action:'food_history'});
  await flush(); api.invalidateNutritionReads();
  const after=await api.accountData({action:'food_history'});
  assert.equal(after.version,2);
  old.resolve(ok({version:1})); await before;
  assert.equal(attempts.length,2);
}
// Exercise real event delivery. The post-save listener must get a new snapshot,
// concurrent listeners share it, and unrelated events leave the existing read alone.
const changes = ts.transpileModule(readFileSync('src/components/cupcake/dataChanges.ts','utf8'),
  {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
for (const [area,action] of [['exercise','steps_list'],['exercise','clock_steps_get'],['exercise','exercise_list'],
  ['weight','weight_list'],['weight','body_headline_get'],['call-review','missed_call_review_list'],
  ['call-review','notifications_summary'],['outcome','notifications_summary'],
  ['food','feed_get'],['food','food_review_list'],['plan','clock_period'],['diary','diary_day'],
  ['glucose','glucose_manual_list'],['purchase','spending_summary'],['purchase','receipt_get'],
  ['purchase','cash_receipt_review_list'],['purchase','bank_purchase_list']]) {
  const old=deferred(), fresh=deferred();
  const {api,attempts}=await setup((_,n)=>n===1?old.promise:fresh.promise);
  const events = new EventTarget(), bridge={exports:{},window:events,CustomEvent,
    require:name=>name==='react'?{}:api};
  vm.runInNewContext(changes,bridge);
  const get=()=>api.accountData({action});
  const before=get();
  await flush();
  bridge.exports.notifyDataChanged('food-refresh');
  const unchanged=get();
  await flush();
  assert.equal(attempts.length,1);
  const after=[];
  bridge.exports.subscribeDataChanges(()=>{after.push(get(),get());});
  bridge.exports.notifyDataChanged(area);
  await flush();
  assert.equal(attempts.length,2,area+' should refresh '+action+' once');
  old.resolve(ok({version:1}));
  await flush();
  after.push(get());
  fresh.resolve(ok({version:2}));
  assert.deepEqual((await Promise.all([before,unchanged,...after])).map(x=>x.version),[1,1,2,2,2]);
  assert.equal(attempts.length,2,'late response should not evict the current read');
}
console.log('PASS shared read pause, single recovery probe, abort, account reset, write isolation and fresh post-edit read');
