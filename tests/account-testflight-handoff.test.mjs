// Synthetic iPhone handoff only. No external requests or system clipboard.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-flight-'));
const server = await createServer({
  cacheDir, plugins: [{ name: 'synthetic-iphone-invite', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  }}],
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host:'127.0.0.1', port:0, hmr:false, fs:{ allow:[process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await engine.launch({headless:true});
const token = 'ci_' + 's'.repeat(43);
const apple = 'https://testflight.apple.com/join/' + randomBytes(4).toString('hex');
const invitePath = '/cupcake/account?assistant=cupcake#invite=' + token;
async function check(mode) {
  const safari = devices['iPhone 13'].userAgent;
  const context = await browser.newContext({
    ...devices['iPhone 13'], viewport:{width:320,height:650},
    userAgent:mode === 'native' ? safari + ' CupcakeNative/0.6.0' : mode === 'embedded' ? safari.replace(/Version\/.*/, 'Mobile/15E148') : safari,
  });
  try {
    const outside = [];
    let replaced = false;
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== base) {
        outside.push({url:url.href, referrer:request.headers().referer});
        return route.fulfill({status:204,body:''});
      }
      if (url.pathname.endsWith('/TestFlightHandoff.tsx')) {
        const response = await route.fetch();
        const config = mode === 'inactive' ? null : mode === 'wrong-origin' ? apple.replace('apple.com','apple.com.invalid') : mode === 'query' ? apple + '?private=1' : apple;
        const code = await response.text();
        // Exercise active and disabled builds independently of the current public target.
        const assignment = /(const TESTFLIGHT_JOIN_URL\s*=\s*)(?:null|["'][^"']*["'])/;
        replaced = assignment.test(code);
        const body = code.replace(assignment, '$1' + JSON.stringify(config));
        return route.fulfill({response, body});
      }
      return route.continue();
    });
    await context.exposeFunction('syntheticInvitationServer', (_owner, route, body) => {
      assert.equal(route,'invitations/preview');
      assert.deepEqual(body,{invite_token:token});
      if (mode === 'spent') return {status:404,value:{ok:false,error:'invitation_unavailable'}};
      if (mode === 'conflict') return {status:409,value:{ok:false,error:'invitation_conflict'}};
      const shared = mode !== 'personal';
      const seconds = mode === 'expired' ? -1 : mode === 'expiring' ? 2 : 120;
      return {status:200,value:{ok:true,
        invitation:{id:'synthetic',coach_name:'Demo',self_signup:shared,email_hint:shared?'':'b***@example.invalid',
          expires_at:Date.now()/1000+seconds,persona:'cupcake'},
        disclosure:{version:'pilot',text:'Synthetic disclosure.'},
      }};
    });
    await context.addInitScript(mode => {
      sessionStorage.setItem('synthetic-legacy-seeded','1');
      if (mode === 'signed-in') localStorage.setItem('synthetic-account-server','acc_synthetic_a');
      Object.defineProperty(navigator,'standalone',{value:mode === 'installed'});
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text => {
        if (mode === 'denied') throw Error('Clipboard blocked');
        window.copied = text;
      }}});
    },mode);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(base+invitePath);
    const flight = page.getByRole('region',{name:'Install Cupcake on iPhone'});
    const email = page.getByLabel('Your email',{exact:true});
    if (mode === 'signed-in') await page.getByRole('button',{name:'Open my Cupcake'}).waitFor();
    else if (mode === 'personal') await page.getByLabel('Invited email').waitFor();
    else if (mode === 'spent') {
      // A consumed invitation opens signup recovery instead of an inline alert.
      const heading = page.getByRole('heading',{name:'This invitation is unavailable',exact:true});
      await heading.waitFor();
      await page.waitForFunction(() => document.activeElement?.matches('h1[aria-describedby="cc-signup-help"]'));
      assert.equal(await page.locator('form').count(),0);
      await page.getByRole('button',{name:'Go to Cupcake sign-in'}).click();
      await page.getByRole('button',{name:'Sign in',exact:true}).waitFor();
    } else if (['expired','conflict'].includes(mode)) await page.getByRole('alert').waitFor();
    else if (['active','denied','expiring'].includes(mode)) {
      await flight.waitFor();
      assert.equal(await email.count(),0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
      assert.equal(await page.evaluate(() => window.copied),undefined);
      const link = flight.getByRole('link',{name:'Open TestFlight'});
      assert.equal(await link.getAttribute('href'),apple);
      assert.equal(await link.getAttribute('referrerpolicy'),'no-referrer');
      assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
      await flight.getByRole('button',{name:'Copy private invite'}).click();
      if (mode === 'expiring') await page.getByRole('alert').waitFor();
      else {
        if (mode === 'denied') await flight.getByText(/In Messages/).waitFor();
        else await flight.getByText(/Invite copied/).waitFor();
        assert.equal(await page.evaluate(() => window.copied),mode === 'denied' ? undefined : 'https://hales.ai'+invitePath);
        assert.equal(outside.length,0);
        assert.equal(await link.getAttribute('target'),'_blank');
        // Chromium exposes the new tab's request. WebKit may suppress it, so
        // check the destination and both referrer protections in the DOM above.
        if (mode === 'active' && engine === chromium) {
          const opened = context.waitForEvent('request',{predicate:req=>req.url()===apple,timeout:5000});
          await link.click();
          assert.equal((await opened).headers().referer,undefined);
        }
        await flight.getByRole('button',{name:'Continue in Safari'}).click();
        await email.waitFor();
      }
    } else await email.waitFor();
    assert.equal(replaced,true, 'test must exercise the link configuration');
    assert.equal(await flight.count(),0);
    assert.equal(new URL(page.url()).hash,'');
    assert.equal((await page.content()).includes(token),false);
    const snapshot = await page.evaluate(() => ({
      routes:window.accountFixture.requests.map(request=>request.route), blocked:window.accountFixture.blocked,
      saved:JSON.stringify([localStorage,sessionStorage]),
    }));
    assert.equal(snapshot.saved.includes(token),false);
    assert.deepEqual(snapshot.blocked,[]);
    assert.deepEqual(snapshot.routes.filter(route=>route !== 'session'),['invitations/preview']);
    assert.deepEqual(outside,mode === 'active' && engine === chromium ? [{url:apple,referrer:undefined}] : []);
  } finally { await context.close(); }
}
try {
  for (const mode of ['inactive','active','denied','expiring','expired','personal','spent','conflict','signed-in','installed','embedded','native','wrong-origin','query']) {
    await check(mode);
    console.log('PASS',engine.name(),mode);
  }
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
