// Card 12 (Nov 27 review): the phone header shows the assistant name uncut, and the build string lives in Settings.
import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-mobile-header-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  plugins: [{ name: 'synthetic-mobile-header', configureServer(s) {
    s.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  }, transformIndexHtml(html, context) {
    // The review's fictional account (receipts, purchases), as served by tests/account-design/preview-experience.mjs.
    return context.filename.endsWith('/tests/account-browser-preview.html') ? html.replace('/tests/account-browser-preview.tsx', '/tests/experience-review-preview.ts') : html;
  } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch();
  for (const width of [320, 384, 390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: width===384?'es-MX':'en-US', serviceWorkers: 'block' });
    page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await page.addInitScript(() => {
      window.noteStarts = [];
      window.SpeechRecognition = class extends EventTarget {
        start() { window.noteStarts.push(this.lang); this.dispatchEvent(new Event('start')); }
        stop() { this.dispatchEvent(new Event('end')); }
        abort() {}
      };
    });
    // The rich fixture emits its first glucose sample at 07:12 Chicago time.
    // At midnight the dial correctly omits that fill, leaving no contrast to test.
    await page.clock.setFixedTime(new Date('2026-12-19T20:30:00Z'));
    await page.goto(base + '/cupcake/account?tab=feed&rich=1');
    const identity = page.locator('.cc-top .cc-account-identity');
    await identity.filter({ hasText: 'Synthetic A' }).waitFor();
    assert.equal((await identity.textContent()).trim(), 'MyCupcake — Synthetic A', 'the full label stays in the accessible name');
    assert.deepEqual(await identity.evaluate(el => [el.scrollWidth <= el.clientWidth, el.firstElementChild.getBoundingClientRect().right <= el.getBoundingClientRect().right]), [true, true], `no ellipsis at ${width} px`);
    assert.equal(await page.locator('.cc-top .cc-version').count(), 0, 'no build string in the header');
    const top = page.locator('.cc-top');
    const note = top.getByRole('button',{name:'Quick note',exact:true});
    await note.waitFor();
    assert.equal(await note.getAttribute('title'),'Quick note');
    const gap = await note.evaluate(el => {
      const r = el.getBoundingClientRect(), bell = el.nextElementSibling.querySelector('.nx-notif-btn').getBoundingClientRect();
      return bell.x-r.right;
    });
    assert.ok(gap>=0 && gap<=16, 'Quick note sits immediately beside the bell');
    if (process.env.CUPCAKE_LAYOUT_SHOTS) await top.screenshot({path:path.join(process.env.CUPCAKE_LAYOUT_SHOTS,'quick-note-'+width+'.png')});
    await note.evaluate(el=>el.click());
    assert.deepEqual(await page.evaluate(()=>window.noteStarts),[],'Programmatic clicks never start listening');
    await note.click();
    await page.getByRole('status').filter({hasText:'Listening'}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.noteStarts),[width===384?'es-MX':'en-US']);
    assert.equal(await page.evaluate(()=>window.accountFixture.requests.some(r=>r.route==='voice/start')),false);
    await page.getByRole('button',{name:'Cancel quick log'}).click();
    await page.locator('.cc-quick-capture').waitFor({state:'hidden'});
    // Card 15: Spent today reads as tappable like Steps and Weight (chevron inside its open button), refresh kept.
    const spend = page.getByRole('group', { name: 'Spent today', exact: true });
    assert.equal(await spend.getByRole('button', { name: /Open bank purchases$/ }).locator('svg.nx-spend-chevron').count(), 1);
    assert.equal(await spend.getByRole('button', { name: /^Refresh spending/ }).count(), 1);
    assert.equal(await spend.evaluate(el => el.scrollWidth <= el.clientWidth), true);
    // Card 14: in light mode the dial's minor rings reach 3:1 against the page and legend values are not faint.
    const light = await page.evaluate(async () => {
      document.documentElement.setAttribute('data-cc-scheme', 'light');
      await new Promise(resolve => setTimeout(resolve, 1200)); // let the rings' opacity transition settle
      const lum = color => { const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map(n => +n / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ground = lum('rgb(245, 249, 250)');
      const rings = [...document.querySelectorAll('.nx-today-dial .nx-md-ring:not(.is-primary) .nx-md-fill')].map(el => {
        const s = getComputedStyle(el), l = lum(s.stroke); return { ratio: (Math.max(l, ground) + 0.05) / (Math.min(l, ground) + 0.05), opacity: +s.opacity };
      });
      const keys = [...document.querySelectorAll('.nx-md-key')].map(el => +getComputedStyle(el).opacity);
      document.documentElement.removeAttribute('data-cc-scheme');
      return { rings, keys };
    });
    assert.ok(light.rings.length >= 3 && light.rings.every(ring => ring.ratio >= 3 && ring.opacity === 1), JSON.stringify(light.rings));
    assert.ok(light.keys.every(opacity => opacity >= 0.8), JSON.stringify(light.keys));
    await openAccountSettings(page);
    const group = page.locator('.cc-settings-group').filter({ hasText: 'App & updates' });
    await group.locator('summary').click();
    assert.match(await group.locator('.cc-app-version').innerText(), /^Version v\d{4}\.\d{2}\.\d{2}-\d+$/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS: single-tap Quick note opens browser dictation by the bell without starting a call. At 320–1280 px the header reads "MyCupcake" uncut (owner kept in the accessible name), the version sits in Settings → App & updates, Spent today carries a chevron beside refresh, and light-mode dial rings reach 3:1.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
