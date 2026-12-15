// Synthetic account + speech events only. No microphone, account worker or call provider.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const engines = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = engines[process.env.PLAYWRIGHT_BROWSER || 'chromium'];
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-quick-log-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  resolve: { alias: { '@daily-co/daily-js': resolve('tests/account-voice-daily.ts') } },
  optimizeDeps: { entries: ['tests/account-browser-preview.html'] },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  plugins: [{ name: 'quick-log-fixture', configureServer(vite) {
    vite.middlewares.use((request, _response, next) => {
      if (request.url === '/cupcake/account') request.url = '/tests/account-browser-preview.html';
      next();
    });
  }}],
});
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await engine.launch({ headless: true });
const errors = [];
try {
  const width = process.env.QUICK_LOG_DESKTOP ? 1280 : 320;
  const mobile = width < 600;
  const page = await browser.newPage({
    viewport: { width, height: 760 }, hasTouch: true, isMobile: mobile, serviceWorkers: 'block',
    ...(mobile && engine === engines.chromium ? {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A556E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    } : {}),
  });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === base || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    errors.push('Unexpected external request: ' + url.origin);
    return route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    window.voiceFixture = { calls: [], joins: [], leaves: 0, destroys: 0, voiceAppMessages: [] };
    window.syntheticVoiceServer = async (_, route) => {
      if (route === 'voice/config') return { status: 200, value: { ok: true, available: true, maxSeconds: 60, reservedMicros: 200000 } };
      if (route === 'voice/list') return { status: 200, value: { ok: true, sessions: [] } };
      return { status: 503, value: { ok: false, error: 'synthetic_stop' } };
    };
    window.speeches = [];
    window.SpeechRecognition = undefined;
    window.webkitSpeechRecognition = class extends EventTarget {
      start() {
        window.speeches.push(this);
        this.dispatchEvent(new Event('start'));
      }
      stop() { this.stopped = true; setTimeout(() => this.dispatchEvent(new Event('end')), 10); }
      abort() { this.aborted = true; }
      emit(...parts) {
        const results = parts.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal }));
        this.dispatchEvent(Object.assign(new Event('result'), { results, resultIndex: 0 }));
      }
    };
  });
  await page.goto(base + '/cupcake/account');
  const talk = page.getByRole('button', { name: 'Talk to Cupcake', exact: true });
  const sheet = page.getByRole('dialog', { name: 'Quick log', exact: true });
  const calls = () => page.evaluate(() => window.accountFixture.requests.filter(r => r.route === 'voice/start').length);
  const menu = async () => {
    await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    await page.getByRole('button', { name: 'Quick log', exact: true }).click();
    await sheet.waitFor();
  };
  const close = async () => {
    await sheet.getByRole('button', { name: 'Cancel quick log' }).click();
    await sheet.waitFor({ state: 'hidden' });
  };
  await talk.waitFor();
  await page.waitForFunction(() => document.querySelector('#cupcake-voice-terms')?.textContent.includes('$0.20'));
  const target = await talk.boundingBox();
  const x = Math.round(target.x + target.width / 2), y = Math.round(target.y + target.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sheet.getByText('Release to review').waitFor();
  await page.evaluate(() => {
    const mic = window.speeches.at(-1);
    mic.emit(['I just did', true], ['ten', false]);
    mic.emit(['I just did', true], ['10 push-ups', true]);
  });
  await page.mouse.up();
  await sheet.locator('textarea').first().waitFor();
  assert.equal(await sheet.locator('textarea').first().inputValue(), 'I just did 10 push-ups');
  assert.ok(await page.evaluate(() => window.speeches[0].continuous && window.speeches[0].stopped));
  assert.ok(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth));
  await sheet.getByRole('button', { name: 'Add more' }).click();
  await page.evaluate(() => window.speeches.at(-1).emit(['after lunch', false]));
  await sheet.getByRole('button', { name: 'Stop & review' }).click();
  await sheet.locator('textarea').first().waitFor();
  assert.equal(await sheet.locator('textarea').first().inputValue(), 'I just did 10 push-ups after lunch');
  await close();
  assert.equal(await calls(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.nav), 'talk');

  if (engine === engines.chromium) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await sheet.getByText('Release to review').waitFor();
    await page.evaluate(() => window.speeches.at(-1).emit(['I ate a scoop of whey', true]));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sheet.locator('textarea').first().waitFor();
    assert.equal(await sheet.locator('textarea').first().inputValue(), 'I ate a scoop of whey');
    await close();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await sheet.getByText('Release to review').waitFor();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await sheet.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.speeches.at(-1).aborted), true);
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 18, y);
  await page.mouse.up();
  assert.equal(await calls(), 0, 'dragging Talk must not initiate a paid live call');
  await menu();
  await page.evaluate(() => window.speeches.at(-1).dispatchEvent(Object.assign(new Event('error'), { error: 'not-allowed' })));
  await sheet.getByText(/Allow microphone/).waitFor();
  await sheet.locator('textarea').first().fill('typed after permission denied');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  await page.locator('[data-nav=clock]').click();
  await page.getByRole('button', { name: 'Previous period', exact: true }).click();
  const day = await page.locator('.cc-period-nav time').getAttribute('datetime');
  const period = page.getByRole('dialog', { name: 'Clock update', exact: true });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await period.getByText('Release to review').waitFor();
  const dayLabel = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(day));
  await period.getByText(dayLabel+' · Chicago', { exact:true }).waitFor();
  await page.evaluate(() => window.speeches.at(-1).emit(['I just walked six thousand three hundred steps',true]));
  await page.mouse.up();
  await period.getByLabel('Daily total').waitFor();
  assert.equal(await period.getByLabel('Daily total').inputValue(),'6300');
  assert.equal(await period.locator('input[type=date]').inputValue(),day);
  assert.equal(await period.locator('input[type=time]').count(),0);
  assert.equal(await page.evaluate(() => window.accountFixture.requests.some(r => r.body.action === 'clock_steps_save')),false);
  await period.getByRole('button', {name:'Cancel quick log'}).click();
  await period.waitFor({ state: 'hidden' });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await period.getByText('Release to review').waitFor();
  await page.evaluate(() => window.speeches.at(-1).emit(['That charge was mine', true]));
  await page.mouse.up();
  await period.getByLabel('Why this charge changed').waitFor();
  assert.equal(await period.getByLabel('Why this charge changed').inputValue(), 'That charge was mine');
  assert.ok(await page.evaluate(day => window.accountFixture.requests.some(r =>
    r.body.action === 'clock_period' && r.body.start === day && r.body.end === day), day));
  assert.equal(await page.evaluate(() => window.accountFixture.requests.some(r => r.body.action === 'clock_purchase_review')), false);
  await period.getByRole('button', { name: 'Cancel quick log' }).click();
  await period.waitFor({ state: 'hidden' });
  await page.locator('[data-nav=feed]').click();
  const before = await page.evaluate(() => window.speeches.length);
  await talk.press('Shift+Enter');
  await sheet.locator('textarea').first().waitFor();
  assert.equal(await sheet.locator('textarea').first().inputValue(), '');
  assert.equal(await page.evaluate(() => window.speeches.length), before);
  await close();
  await page.evaluate(() => { window.SpeechRecognition = window.webkitSpeechRecognition = undefined; });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sheet.getByText(/Browser dictation unavailable/).waitFor();
  await page.mouse.up();
  await sheet.locator('textarea').first().fill('I took a twenty minute nap');
  await close();
  assert.equal(await calls(), 0);
  assert.equal(await page.evaluate(() => window.accountFixture.micRequests), 0);
  await talk.tap();
  await page.locator('#cupcake-live-call').waitFor();
  await page.waitForFunction(() => window.accountFixture.requests.some(r => r.route === 'voice/start'));
  assert.equal(await calls(), 1, 'only the final short tap reached the mock Live endpoint');
  assert.equal(await sheet.count(), 0);
  assert.equal(await page.evaluate(() => window.speeches.length), before);
  assert.deepEqual(errors, []);
  console.log('PASS synthetic Talk gestures, continuous dictation, cancellation, fallback, focus, and separate short-tap Live path.');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
