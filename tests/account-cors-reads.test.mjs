// Real browser CORS across two loopback origins. Playwright request interception
// would disable the browser cache and hide the behavior under test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const listen = server => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port));
});
const source = readFileSync('src/components/cupcake/accountSession.ts', 'utf8');
const session = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const identity = { account_id: 'synthetic', email: 'user@example.invalid', name: 'Fixture' };
let appOrigin, apiOrigin, browser;
const app = createServer((req, res) => {
  if (req.url === '/accountMode.ts') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end("export const ACCOUNT_SESSIONS = true, ACCOUNT_UNAVAILABLE = 'unavailable';");
  }
  if (req.url === '/accountSession.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end(session.replaceAll('https://automate.hales.ai/', apiOrigin + '/'));
  }
  res.writeHead(200, { 'Content-Type': 'text/html',
    'Content-Security-Policy': "default-src 'self'; connect-src " + apiOrigin });
  res.end('<title>Synthetic account</title>');
});

const actions = [];
let preflights = 0;
const api = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', appOrigin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Vary', 'Origin');
  if (req.headers.origin !== appOrigin) return res.writeHead(403).end();
  if (req.url === '/api/account/session' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'fixture=owner; HttpOnly; SameSite=Strict; Path=/' });
    return res.end(JSON.stringify({ ok: true, identity }));
  }
  if (req.url !== '/api/account/data') return res.writeHead(404).end();
  if (req.method === 'OPTIONS') {
    preflights++;
    return res.writeHead(204, {
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type, X-Cupcake-Request, X-Cupcake-Account-Context',
      'Access-Control-Max-Age': '600',
    }).end();
  }
  if (req.method !== 'POST' || req.headers.cookie !== 'fixture=owner' ||
      req.headers['content-type'] !== 'application/json' || req.headers['x-cupcake-request'] !== 'account' ||
      req.headers['x-cupcake-account-context'] !== identity.account_id) return res.writeHead(403).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  actions.push(JSON.parse(body).action);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, identity, sequence: actions.length }));
});

try {
  apiOrigin = await listen(api);
  appOrigin = await listen(app);
  browser = await chromium.launch();
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.goto(appOrigin + '/cupcake/account');
  const evidence = await page.evaluate(async expectedOrigin => {
    const nativeFetch = window.fetch.bind(window);
    const requests = [];
    window.fetch = async (input, init) => {
      if (new URL(input).origin !== expectedOrigin) throw Error('Only the loopback API is allowed');
      const result = await nativeFetch(input, init);
      requests.push({ cache: init.cache ?? 'default', credentials: init.credentials,
        responsePolicy: result.headers.get('cache-control') });
      return result;
    };
    const client = await import('/accountSession.js');
    await client.restoreSession();
    const sequences = [];
    for (let i = 0; i < 8; i++) {
      const fresh = await client.accountData({ action: 'food_history', limit: 200 });
      sequences.push(fresh.sequence);
    }
    window.observed = requests;
    return { sequences, requests };
  }, apiOrigin);
  assert.equal(preflights, 1, 'reuse the CORS permission for sequential account reads');
  assert.deepEqual(actions, Array(8).fill('food_history'));
  assert.deepEqual(evidence.sequences, [1, 2, 3, 4, 5, 6, 7, 8], 'every response must be fresh');
  assert.deepEqual(evidence.requests.map(r => r.cache), ['no-store', ...Array(8).fill('default')]);
  assert.ok(evidence.requests.every(r => r.credentials === 'include' && r.responsePolicy === 'no-store'));
  const write = await page.evaluate(async () => {
    const client = await import('/accountSession.js');
    await client.accountData({ action: 'food_manual_log' });
    return window.observed.at(-1);
  });
  assert.deepEqual(write, { cache: 'no-store', credentials: 'include', responsePolicy: 'no-store' });
  assert.deepEqual(actions.slice(8), ['food_manual_log']);
  console.log('PASS Chromium: one preflight for eight fresh account reads. Credentialed session and synthetic write remain no-store.');
} finally {
  await browser?.close();
  app.close();
  api.close();
}
