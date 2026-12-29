import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync('src/components/cupcake/accountSession.ts','utf8');
const module = ts.transpileModule(source.replace("import * as mode from './accountMode.ts';",
  'const mode = {ACCOUNT_SESSIONS:true};') + '\nexport { transition };',
  {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const seen = [];
globalThis.window = {location:new URL('https://hales.ai/cupcake/account?tab=feed'), dispatchEvent() {},
  webkit:{messageHandlers:{cupcakeAccount:{postMessage:m=>seen.push(m)}}}};
window.top=window;
const client = await import('data:text/javascript;base64,'+Buffer.from(module).toString('base64'));
const mock={account_id:'test-a',name:'Test',email:'example@example.invalid'};
client.transition(mock);
client.transition(null,'',true);
client.transition(null);
assert.deepEqual(seen,[
  {status:'signedIn',accountId:'test-a'}, {status:'checking',accountId:''}, {status:'signedOut',accountId:''},
]);
window.top={};
client.transition(mock);
window.top=window;
for (const location of ['http://hales.ai/cupcake/account','https://example.invalid/cupcake/account','https://hales.ai/cupcake/account/file']) {
  window.location=new URL(location);
  client.transition(mock);
}
assert.equal(seen.length,3);
window.location=new URL('https://hales.ai/cupcake/account/');
window.webkit.messageHandlers.cupcakeAccount.postMessage=()=>{throw Error('detached')};
client.transition({...mock,account_id:'test-b'});
assert.equal(client.sessionSnapshot().identity.account_id,'test-b');
console.log('PASS iOS session hints, sign-out, wrong origin, path and frame, detached receiver');
