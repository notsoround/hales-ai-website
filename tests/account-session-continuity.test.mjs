// Real transport with an in-memory server. No stored credentials, cookies or network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source = readFileSync('src/components/cupcake/accountSession.ts', 'utf8');
const code = ts.transpileModule(source, {compilerOptions: {target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS}}).outputText;
const a = {account_id:'account_a', name:'A', email:'a@example.invalid'};
const b = {account_id:'account_b', name:'B', email:'b@example.invalid'};
function fixture() {
  const ownerChanges = [], requests = [];
  let account = a;
  const env = {
    exports:{}, AbortController, DOMException, Event, setTimeout, clearTimeout, window:{dispatchEvent(){}},
    require(name) { assert.match(name,/accountMode/); return {ACCOUNT_SESSIONS:true}; },
    async fetch(url) {
      const route = url.split('/api/account/')[1];
      assert.ok(['sign-in','session','session/refresh'].includes(route));
      requests.push(route);
      if (account === null) throw Error('Synthetic offline');
      return {status:200, ok:true, json:async()=>({ok:true,identity:account})};
    },
  };
  vm.runInNewContext(code, env);
  const api=env.exports;
  api.subscribeSession(()=>ownerChanges.push(api.sessionSnapshot().identity?.account_id));
  return {api, requests, ownerChanges, change(value){account=value;}};
}
for (const method of ['restoreSession','verifySession']) {
  for (const identity of [b, {...b,account_id:''}]) {
    const {api,requests,ownerChanges,change}=fixture();
    await api.restoreSession();
    assert.equal(api.sessionSnapshot().identity.account_id,a.account_id);
    change(identity);
    await api[method]();
    assert.equal(ownerChanges.includes(b.account_id),false,method+' exposed an unexpected account');
    assert.equal(api.sessionSnapshot().identity,null);
    assert.equal(api.sessionSnapshot().transient,false,'a mismatch must not auto-retry as an outage');
    assert.deepEqual(requests,['session','session']);
  }
}
{
  const {api,requests,change,ownerChanges}=fixture();
  change(b);
  await assert.rejects(api.signIn(a.email,'synthetic',false));
  assert.equal(api.sessionSnapshot().identity,null);
  assert.equal(ownerChanges.includes(b.account_id),false);
  assert.deepEqual(requests,['sign-in']);
  change(a);
  await api.signIn(' A@EXAMPLE.INVALID ','synthetic',true);
  change({...a,name:'Updated'});
  await api.verifySession();
  assert.equal(api.sessionSnapshot().identity.name,'Updated');
}
// Both the checking screen and a transient outage temporarily clear the
// displayed owner. Neither grants permission to accept another account.
for (const outage of [false, true]) {
  const {api, change, ownerChanges} = fixture();
  await api.restoreSession();
  if (outage) {
    change(null);
    await api.restoreSession();
    assert.equal(api.sessionSnapshot().transient, true);
  }
  change(b);
  await Promise.all([api.restoreSession(), api.restoreSession()]);
  assert.equal(ownerChanges.includes(b.account_id), false, 'concurrent restores must keep their original owner');
  assert.equal(api.sessionSnapshot().identity, null);
  assert.equal(api.sessionSnapshot().transient, false);
  await api.signIn(b.email, 'synthetic', false);
  assert.equal(api.sessionSnapshot().identity.account_id, b.account_id, 'an explicit sign-in can switch owners');
}
{
  const {api, change} = fixture();
  await api.restoreSession();
  change(null);
  await api.restoreSession();
  change(a);
  await Promise.all([api.restoreSession(), api.restoreSession()]);
  assert.equal(api.sessionSnapshot().identity.account_id, a.account_id, 'same-account reconnect still works');
}
console.log('PASS known-session restore and verify refuse a different or malformed owner, sign-in binds the requested address, same-account changes still work');
