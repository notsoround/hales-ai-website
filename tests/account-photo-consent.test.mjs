import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-photo-consent-'));
const server = await createServer({
  cacheDir,
  define: {
    'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"',
    'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY': '"true"',
    'import.meta.env.VITE_CUPCAKE_ACCOUNT_AI_CONSENT': '"false"',
  },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  plugins: [{
    name: 'synthetic-photo-consent', enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-photo-meal-preview.html';
        next();
      });
    },
    transform(code, id) {
      if (!id.endsWith('/tests/account-photo-meal-preview.tsx')) return;
      // Use the real account permission dialog alongside the isolated meal fixture.
      return code + `
        import { AccountAiReview } from '../src/components/cupcake/AccountAiControls';
        import { aiSharing } from '../src/components/cupcake/accountMode';
        createRoot(document.body.appendChild(document.createElement('div'))).render(<AccountAiReview guard={aiSharing}/>);
      `;
    },
  }],
});
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;

async function exercise(browser, picker) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia: async () => { throw new DOMException('Synthetic camera denial', 'NotAllowedError'); },
    } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.goto(base + '/cupcake/account' + (picker ? '' : '?followup'));
  await page.getByRole('button', { name: 'Take meal photo', exact: true }).waitFor();
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    canvas.getContext('2d').fillRect(0, 0, 24, 24);
    return canvas.toDataURL().split(',')[1];
  });
  if (!picker) await page.getByRole('button', { name: 'Camera and food log' }).click();
  await page.getByLabel(picker ? 'Choose meal photo file' : 'Choose photo from library')
    .setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  const preview = page.getByRole('dialog', { name: picker ? 'Review food photo' : 'Review capture', exact: true });
  const meal = preview.getByRole('radio', { name: 'Meal', exact: true });
  const log = preview.getByRole('button', { name: 'Log meal', exact: true });
  const sharing = page.getByRole('dialog', { name: 'Meal estimates and images', exact: true });
  await meal.check();
  const original = await preview.getByAltText('New photo').getAttribute('src');
  for (const decision of ['Keep off', 'Allow for this tab']) {
    await log.click();
    await sharing.getByRole('button', { name: decision, exact: true }).click();
    await sharing.waitFor({ state: 'detached' });
    await log.waitFor();
    assert.equal(await meal.isChecked(), true);
    assert.equal(await preview.getByAltText('New photo').getAttribute('src'), original);
    assert.equal(await page.getByText(/Sharing is off|Check saved photo|Keep this request/).count(), 0);
    assert.deepEqual(await page.evaluate(async () => {
      const fixture = window.photoFixture;
      return [(await fixture.choices()).length, (await fixture.drafts()).length,
        fixture.requests.filter(r => r.route.endsWith('/food/photo/analyze') || r.body.action === 'food_photo_status').length];
    }), [0, 0, 0]);
  }
  if (picker) await page.evaluate(() => { window.photoFixture.mode = 'lost'; });
  await log.click();
  await page.waitForFunction(() => window.photoFixture.savedCallbacks === 1);
  assert.deepEqual(await page.evaluate(async () => {
    const fixture = window.photoFixture;
    return [fixture.requests.filter(r => r.route.endsWith('/food/photo/analyze')).length,
      fixture.persistedBeforeUpload, fixture.meals().length, (await fixture.drafts()).length];
  }), [1, true, 1, 0]);
  assert.deepEqual(errors, []);
  await context.close();
}

try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      await exercise(browser, false);
      await exercise(browser, true);
      console.log('PASS', engine.name(), 'meal review survives denial and approval. One explicit upload, including lost-response recovery.');
    } finally { await browser.close(); }
  }
} finally { await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
