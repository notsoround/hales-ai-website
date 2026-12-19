// Synthetic accounts only. Exercise the real account transport against an in-memory fetch.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-first-note-'));
const server = await createServer({
  cacheDir, configFile: false, envDir: false, server: { middlewareMode: true, hmr: false },
  define: {
    'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"',
    'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY': '"true"',
  },
  optimizeDeps: { noDiscovery: true },
});
const originalFetch = globalThis.fetch;
const originalNow = Date.now;
const originalTimeout = globalThis.setTimeout;
const user = key => ({ account_id: key, name: 'Tester', email: key+'@example.invalid' });
const member = user('one');
const sibling = user('two');
const calls = [], changes = [];
const ok = (fields, identity = member) => Response.json({ ok: true, identity, ...fields });
let answer;
try {
  globalThis.window = Object.assign(new EventTarget(), { clearTimeout, location: new URL('https://example.invalid/cupcake/account') });
  window.addEventListener('cupcake-account-data-changed', e => changes.push(e.detail));
  globalThis.fetch = async (url, init) => {
    if (url.endsWith('/sign-in')) return ok({});
    const body = JSON.parse(init.body);
    calls.push({ body, account: init.headers['X-Cupcake-Account-Context'] });
    return answer(body, init.signal);
  };
  const load = name => server.ssrLoadModule('/src/components/cupcake/'+name+'.ts');
  const { createFirstNote, saveFirstNote } = await load('firstNote');
  const { signIn, sessionSnapshot, invalidateSession } = await load('accountSession');
  const login = () => signIn(member.email, 'Synthetic session only', false);
  await login();
  const current = () => sessionSnapshot().generation;
  const save = (request, signal = new AbortController().signal) => saveFirstNote(request, current(), signal);
  const actions = () => calls.splice(0).map(({body, account}) => {
    assert.equal(account, member.account_id);
    return body.action;
  });
  const expected = ['outcome_record', 'outcome_get'];
  for (const invalid of ['', '   ', 'x'.repeat(2001), 'Bad\0text', '\ud800']) {
    assert.throws(() => createFirstNote(invalid));
  }
  const phrase = 'I ate lunch, did 150 more steps, and walked for 20 minutes. 🍰';
  const request = createFirstNote('  '+phrase+'  ');
  assert.ok(Object.isFrozen(request) && Object.isFrozen(request.source) && Object.isFrozen(request.metrics));
  assert.equal(request.outcome, 'unscored');
  assert.equal(request.note, phrase);
  assert.equal(request.source.reference, 'cupcake-quick-log:'+request.id);
  assert.equal(request.source.description, 'Confirmed note in Quick log.');
  assert.deepEqual(request.metrics, {});
  assert.equal(createFirstNote('x'.repeat(2000)).note.length, 2000);
  assert.deepEqual(actions(), []);

  // Persist the record, drop the write response, then recover without a second write.
  let saved;
  answer = async body => {
    if (body.action === 'outcome_record') { saved = body; throw Error('Disconnected'); }
    assert.deepEqual(body, { action: 'outcome_get', id: saved.id });
    return ok({ found: true, entry: saved });
  };
  await Promise.all([save(request), save(request)]);
  await save(request);
  assert.deepEqual(actions(), expected);
  assert.deepEqual(changes.splice(0), ['outcome']);

  // A successful-looking acknowledgement never suffices, even if indexing succeeded.
  for (const change of [{ id: 'other' }, { date: '' }, { note: '' }, { outcome: 'win' },
    { title: 'other' }, { source: {} }, { source: {...request.source, description:'different'} },
    { metrics: {steps:1} }, { metrics: [] }, { metrics: null }]) {
    const note = createFirstNote('Check this receipt');
    answer = body => body.action === 'outcome_record' ? ok({entry: body, libraryIndexed: true})
      : ok({found: true, entry: {...note, ...change}});
    await assert.rejects(save(note));
    assert.deepEqual(actions(), expected);
  }
  assert.deepEqual(changes, []);

  // A missing read requires an explicit retry of the original immutable payload.
  let attempt = 0;
  Date.now = () => Date.parse('2026-12-19T05:59:00Z');
  const retry = createFirstNote('Last thing today');
  answer = body => {
    if (body.action === 'outcome_record') {
      assert.deepEqual(body, retry);
      assert.equal(body.date, '2026-12-18');
      return ok({entry:body, replayed:++attempt > 1, libraryIndexed:false});
    }
    return ok({found:attempt > 1, entry:retry});
  };
  await assert.rejects(save(retry));
  assert.deepEqual(changes, []);
  Date.now = () => Date.parse('2026-12-19T06:01:00Z');
  await save(retry);
  Date.now = originalNow;
  assert.deepEqual(actions(), [...expected, ...expected]);
  assert.deepEqual(changes.splice(0), ['outcome']);

  // Simulate the deadline without imposing a real 5s delay on the test.
  globalThis.setTimeout = (fn, ms, ...args) => originalTimeout(fn, ms === 5000 ? 10 : ms, ...args);
  const stall = signal => new Promise((_, reject) => signal.addEventListener('abort',
    () => reject(new DOMException('Timed out', 'AbortError')), {once:true}));
  const delayed = createFirstNote('Slow network');
  answer = (body, signal) => body.action === 'outcome_record' ? stall(signal) : ok({found:true, entry:delayed});
  await save(delayed);
  assert.deepEqual(actions(), expected);
  assert.deepEqual(changes.splice(0), ['outcome']);
  answer = (body, signal) => body.action === 'outcome_record' ? ok({entry:body}) : stall(signal);
  await assert.rejects(save(createFirstNote('Slow read')));
  assert.deepEqual(actions(), expected);
  globalThis.setTimeout = originalTimeout;

  const controller = new AbortController();
  const stale = createFirstNote('Do not continue');
  answer = body => { controller.abort(); return ok({entry:body}); };
  await assert.rejects(save(stale, controller.signal));
  await assert.rejects(save(stale, controller.signal));
  assert.deepEqual(actions(), ['outcome_record']);
  answer = body => { invalidateSession(); return ok({entry:body}); };
  await assert.rejects(save(stale));
  assert.deepEqual(actions(), ['outcome_record']);
  await login();
  await assert.rejects(save(stale));
  assert.deepEqual(actions(), []);
  const wrong = createFirstNote('Other account returned');
  answer = body => body.action === 'outcome_record' ? ok({entry:body}) : ok({found:true,entry:wrong}, sibling);
  await assert.rejects(save(wrong));
  assert.equal(sessionSnapshot().identity, null);
  assert.deepEqual(actions(), expected);
  assert.deepEqual(changes, []);
  console.log('PASS: text-only first note, independent read, immutable retry, deadline, cancellation and session isolation.');
} finally {
  globalThis.fetch = originalFetch;
  Date.now = originalNow;
  globalThis.setTimeout = originalTimeout;
  delete globalThis.window;
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
