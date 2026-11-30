import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'receipt-photo-fixture-'));
const server = await createServer({ cacheDir, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  plugins: [{ name: 'receipt-fixture', configureServer(vite) { vite.middlewares.use((req, _res, next) => {
    if (req.url === '/cupcake/account') req.url = '/tests/account-receipt-photo-preview.html';
    next();
  }); } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen();
const base = server.resolvedUrls.local[0];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0ioAAAAASUVORK5CYII=', 'base64');
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const outside = [], errors = [];
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === new URL(base).origin) return route.continue();
    outside.push(route.request().url()); return route.abort();
  });
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + 'cupcake/account');
  await page.getByText('Add a receipt photo').waitFor();
  assert.equal(await page.evaluate(() => window.receiptFixture.requests.length), 0, 'opening the screen never starts an upload');
  await page.evaluate(() => { window.receiptFixture.off = true; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !window.receiptOffline }); window.receiptOffline = true; });
  await page.getByLabel('Choose receipt image').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: png });
  const draft = () => page.evaluate(async () => (await (await import('/src/components/cupcake/accountReceiptDraft.ts')).receiptDraftStore().list())[0]);
  const retake = page.getByRole('button', { name: 'Retake receipt photo' });
  await retake.waitFor();
  const original = await draft();
  assert.equal(original.localOnly, true);
  await retake.click();
  await page.getByRole('dialog', { name: 'Receipt camera' }).waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual(await draft(), original, 'cancelling a replacement preserves the old draft');
  await retake.click();
  const replacement = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = 'blue'; x.fillRect(0, 0, 32, 32); return c.toDataURL().split(',')[1]; });
  await page.getByRole('dialog', { name: 'Receipt camera' }).getByLabel('Choose photo from library').setInputFiles({ name: 'clearer.png', mimeType: 'image/png', buffer: Buffer.from(replacement, 'base64') });
  await page.getByRole('button', { name: 'Use new receipt photo' }).click();
  await page.getByText('You’re offline. Your photo is kept on this device.').waitFor();
  const replaced = await draft();
  assert.equal(replaced.request_id, original.request_id);
  assert.notEqual(replaced.image, original.image);
  assert.equal(await page.evaluate(() => window.receiptFixture.requests.length), 0);
  const rejectStale = original => page.evaluate(async row => { const store=(await import('/src/components/cupcake/accountReceiptDraft.ts')).receiptDraftStore(); try { await store.replaceLocal(row, row.image); return false; } catch { return true; } }, original);
  assert.equal(await rejectStale(original), true, 'another tab cannot overwrite a newer replacement');
  await page.evaluate(() => { window.receiptOffline = false; });
  await page.getByRole('button', { name: 'Send receipt photo' }).click();
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(), /isn’t available yet/);
  assert.equal(await retake.count(), 0, 'a possibly committed receipt cannot be replaced');
  assert.equal(await rejectStale(replaced), true, 'a stale preview cannot replace claimed bytes');
  const first = await page.evaluate(() => window.receiptFixture.requests[0]);
  await page.reload();
  await page.getByAltText('Receipt photo waiting to save').waitFor();
  // A pending photo that never reached the account: Open receipt checks first and says so instead of opening nothing.
  await page.getByRole('button', { name: 'Open receipt' }).click();
  await page.getByText(/Couldn’t confirm this receipt/).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('receipt'), null);
  await page.evaluate(() => { window.receiptFixture.off = false; window.receiptFixture.failAfterCommit = true; });
  await page.getByRole('button', { name: 'Retry this photo' }).click();
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(), /Synthetic response lost/);
  assert.equal(await page.getByAltText('Receipt photo waiting to save').count(), 1);
  assert.equal(first.owner, 'acc_receipt_a');
  // The first upload went through although its response was lost: one tap on the pending state opens the saved receipt.
  const startUrl = page.url();
  await page.getByRole('button', { name: 'Open receipt' }).click();
  await page.waitForURL(url => new URL(url).searchParams.get('receipt') === first.id);
  assert.equal(new URL(page.url()).searchParams.get('view'), 'receipts');
  assert.equal(await page.evaluate(() => history.state?.ccReceiptPage === location.pathname + location.search), true);
  await page.goBack(); assert.equal(page.url(), startUrl);
  assert.equal(await page.getByRole('button', { name: 'Retry this photo' }).count(), 0, 'confirmed recovery clears the device draft');
  await page.getByText('Receipt photo saved to your account.').waitFor();
  // The success state keeps the photo and offers the next step.
  await page.getByAltText('Saved receipt photo').waitFor();
  const openSaved = page.getByRole('link', { name: 'Open receipt' });
  assert.equal(new URL(await openSaved.getAttribute('href'), base).searchParams.get('receipt'), first.id);
  await openSaved.click();
  await page.waitForURL(url => new URL(url).searchParams.get('receipt') === first.id);
  const outcome = await page.evaluate(() => window.receiptFixture);
  assert.equal(outcome.requests.length, 1, 'opening the recovered receipt never uploads it again');
  assert.deepEqual(outcome.requests[0], first, 'retry after reload uses the same account, request ID and image');
  assert.deepEqual(outcome.saved, [], 'recovering an existing receipt does not start the new-receipt read flow');
  const store = await page.evaluate(async () => (await import('/src/components/cupcake/accountReceiptDraft.ts')).receiptDraftStore().list());
  assert.deepEqual(store, [], 'draft removed after receipt_get confirms save');

  await page.evaluate(() => { window.receiptFixture.failAfterCommit = true; });
  await page.getByLabel('Choose receipt image').setInputFiles({ name: 'synthetic2.png', mimeType: 'image/png', buffer: png });
  await page.getByText('Synthetic response lost').waitFor();
  await page.evaluate(() => window.switchOwner('B'));
  const otherDrafts = await page.evaluate(async () => (await import('/src/components/cupcake/accountReceiptDraft.ts')).receiptDraftStore().list());
  assert.deepEqual(otherDrafts, [], 'another account cannot access the pending photo');
  await page.getByRole('button', { name: 'Retry this photo' }).click();
  assert.equal(await page.evaluate(() => window.receiptFixture.requests.length), 2, 'stale component cannot upload under another account');
  assert.deepEqual(outside, []); assert.deepEqual(errors, []);
  console.log('PASS: offline retake keeps one receipt ID, cancelling restores the first photo, stale tabs cannot replace dispatched bytes, and exact retry recovers an owned receipt after response loss');
  await context.close();
} finally { await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
