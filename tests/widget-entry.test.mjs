// Local account fixture, synthetic Android key and speech. No device or provider traffic.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-widget-'));
const server = await createServer({
  cacheDir, envDir:false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  resolve: { alias: { '@daily-co/daily-js': resolve('tests/account-voice-daily.ts') } },
  optimizeDeps: { entries: ['tests/account-browser-preview.html'] },
  server: { host:'127.0.0.1', port:0, hmr:false, fs:{ allow:[process.cwd(), realpathSync('node_modules')] } },
  plugins:[{ name:'widget-fixture', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  }}],
});

function phone() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve:'prime256v1' });
  const key = publicKey.export({ type:'spki', format:'der' });
  const code = String(createHash('sha256').update(key).digest().readUInt32BE(0) % 1_000_000).padStart(6,'0');
  const tap = (at = Date.now()) => {
    const data = ['cq1', at, randomBytes(16).toString('base64url'), key.toString('base64url')].join('.');
    const signature = sign('sha256', Buffer.from('cupcake:quick-note:' + data), privateKey);
    return '#' + data + '.' + signature.toString('base64url');
  };
  return { code, tap };
}

let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  const note = base + '/cupcake/account?assistant=cupcake&tab=feed&shortcut=note';
  const talk = base + '/cupcake/account?assistant=cupcake&tab=talk&shortcut=talk';
  const device = phone();
  browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:360,height:760}, isMobile:true, hasTouch:true, serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === base || ['data:','blob:'].includes(url.protocol)) return route.continue();
    errors.push('Unexpected external origin ' + url.origin);
    return route.abort();
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem('synthetic-account-server')) localStorage.setItem('synthetic-account-server','acc_synthetic_a');
    sessionStorage.setItem('synthetic-legacy-seeded','1');
    const media = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const result = media(query);
      if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', {
        value:sessionStorage.getItem('widget-browser') !== 'tab',
      });
      return result;
    };
    window.voiceFixture = {calls:[], joins:[], leaves:0, destroys:0, voiceAppMessages:[]};
    window.syntheticVoiceServer = async (_, route) => {
      if (route === 'voice/config') return {status:200,value:{ok:true,available:true,maxSeconds:60,reservedMicros:200000}};
      if (route === 'voice/list') return {status:200,value:{ok:true,sessions:[]}};
      return {status:503,value:{ok:false,error:'synthetic_stop'}};
    };
    window.speeches = [];
    window.SpeechRecognition = class extends EventTarget {
      start() { window.speeches.push(this); this.dispatchEvent(new Event('start')); }
      stop() { setTimeout(() => this.dispatchEvent(new Event('end')), 10); }
      abort() { this.aborted = true; }
    };
  });
  const capture = page.getByRole('dialog', { name:'Quick note', exact:true });
  const button = name => capture.getByRole('button', { name, exact:true });
  const start = button('Start recording');
  const code = capture.getByLabel('Widget pairing code');
  const link = button('Link & record');
  const checkActivity = async (speech = 0) => assert.deepEqual(await page.evaluate(() => ({
    speech:window.speeches.length,
    mic:window.accountFixture.micRequests,
    calls:window.accountFixture.requests.filter(r => r.route === 'voice/start').length,
    saves:window.accountFixture.requests.filter(r => ['outcome_record','food_manual_log','exercise_log','clock_steps_save','clock_purchase_review'].includes(r.body?.action)).length,
  })), {speech, mic:0, calls:0, saves:0});
  const shot = async name => {
    if (!process.env.CUPCAKE_LAYOUT_SHOTS) return;
    mkdirSync(process.env.CUPCAKE_LAYOUT_SHOTS, {recursive:true});
    await page.screenshot({animations:'disabled',path:join(process.env.CUPCAKE_LAYOUT_SHOTS,'widget-' + name + '.png')});
  };
  const open = async url => {
    await page.goto(url);
    await page.locator('.cc-header-note').waitFor({state:'attached'});
    await page.waitForURL(url => !url.searchParams.has('shortcut') && !url.hash);
  };
  const manual = async fragment => {
    await open(note + fragment);
    await start.waitFor();
    assert.equal(await code.count(), 0);
    await checkActivity();
  };

  await manual('');
  await start.evaluate(el => el.click());
  await checkActivity();
  await shot('manual');
  await button('Type instead').tap();
  await page.getByRole('textbox',{name:'Quick log text'}).waitFor();
  await checkActivity();

  const first = device.tap();
  await open(note + first);
  await code.waitFor();
  await checkActivity();
  assert.ok(await link.isDisabled());
  await shot('link');
  await code.fill(device.code === '000000' ? '000001' : '000000');
  await link.tap();
  await capture.getByRole('alert').waitFor();
  await checkActivity();
  await code.fill(device.code);
  await link.evaluate(el => el.click());
  await checkActivity();
  await link.tap();
  await capture.getByText('Listening').waitFor();
  await checkActivity(1);
  await shot('linked');

  await manual(first);
  await manual(device.tap(Date.now() - 16000));
  await manual(device.tap(Date.now() + 60000));
  const corrupted = device.tap().split('.');
  corrupted[2] = randomBytes(16).toString('base64url');
  await manual(corrupted.join('.'));
  await page.evaluate(() => sessionStorage.setItem('widget-browser','tab'));
  await manual(device.tap());
  await page.evaluate(() => sessionStorage.removeItem('widget-browser'));
  await open(note + phone().tap());
  await code.waitFor();
  await checkActivity();
  const current = device.tap();
  await open(note + current);
  await capture.getByText('Listening').waitFor();
  await checkActivity(1);
  await button('Stop & review').tap();
  await button('Turn off one-tap widget recording').tap();
  await capture.getByText('One-tap widget recording off.').waitFor();
  await checkActivity(1);
  await open(note + device.tap());
  await code.waitFor();
  await checkActivity();

  await open(talk);
  const orb = page.locator('#cupcake-live-call .cc-voice-orb:visible');
  await orb.waitFor();
  const call = orb.getByRole('button',{name:'Start conversation'});
  await call.waitFor();
  await page.waitForFunction(() => document.querySelector('#cupcake-voice-terms')?.textContent.includes('$0.20'));
  await checkActivity();
  await shot('talk');
  await call.evaluate(el => el.click());
  await checkActivity();
  await call.tap();
  await page.waitForFunction(() => window.accountFixture.requests.some(r => r.route === 'voice/start'));
  assert.equal(await page.evaluate(() => window.accountFixture.requests.filter(r => r.route === 'voice/start').length),1);
  assert.deepEqual(errors, []);
  console.log('PASS simulated Quick note widget, explicit link, replay, freshness, tamper, standalone gating, new tap, unlink and gesture-only Talk.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir,{recursive:true,force:true});
}
