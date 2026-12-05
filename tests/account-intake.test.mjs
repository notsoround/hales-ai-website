import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE
  || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-intake-'));
const server = await createServer({
  cacheDir,
  plugins: [{ name: 'intake-fixture', configureServer(vite) {
    vite.middlewares.use((request, _response, next) => {
      if (request.url?.split('?')[0] === '/cupcake/account') {
        request.url = '/tests/account-intake-preview.html' + (request.url.includes('?') ? request.url.slice(request.url.indexOf('?')) : '');
      }
      next();
    });
  } }],
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await engine.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
await context.addInitScript(() => {
  sessionStorage.setItem('synthetic-legacy-seeded', '1');
  if (!localStorage.getItem('synthetic-account-server')) {
    localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
  }
});
const page = await context.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const diagnostics = [];
page.on('console', message => { if (message.type() === 'error') diagnostics.push(message.text()); });
page.on('requestfailed', request => {
  if (request.url().startsWith(base)) diagnostics.push(request.failure()?.errorText + ' ' + request.url());
});
page.on('response', response => {
  if (response.status() >= 400 && response.url().startsWith(base)) diagnostics.push(response.status() + ' ' + response.url());
});
const openToday = (owner = 'A') => page.goto(base + 'cupcake/account?tab=feed&rich=1&syntheticOwner=' + owner);
const writes = () => page.evaluate(() => window.accountFixture.requests.filter(row => row.body.action === 'intake_save'));

async function setupEntry(label) {
  const settings = await openAccountSettings(page);
  const group = settings.locator('.cc-settings-group').filter({has:page.getByText('Personal setup',{exact:true})});
  if (await group.getAttribute('open') === null) await group.locator('summary').click();
  return group.getByRole('button',{name:label,exact:true});
}
try {
  await openToday();
  const invitation = page.getByRole('complementary', { name: 'Personal setup' });
  await page.getByRole('button',{name:'Go to Today'}).waitFor();
  assert.equal(await invitation.count(),0);
  assert.equal((await writes()).length, 0);
  await (await setupEntry('Personalize Cupcake')).click();
  const modal = page.getByRole('dialog', { name: 'Personal setup' });
  await modal.getByRole('button', { name: 'Enter my answers' }).click();
  const goal = modal.getByRole('textbox', { name: 'Your goal' });
  assert.equal(await goal.inputValue(), '');
  assert.equal(await modal.getByLabel(/Food preferences/).inputValue(), '');
  assert.equal(await modal.getByLabel(/Foods to avoid/).inputValue(), '');
  assert.equal(await modal.getByLabel('Coaching style').inputValue(), '');
  await goal.fill('Make time for an afternoon walk');
  await modal.getByLabel('Coaching style').selectOption('practical');
  await modal.getByLabel(/Food preferences/).fill('Tomatoes, black beans');
  await modal.getByRole('button', { name: 'Save draft' }).click();
  await page.getByText('Your setup draft is saved.').waitFor();
  assert.equal((await writes()).length, 1);
  await (await setupEntry('Continue setup')).click();
  assert.equal(await goal.inputValue(), 'Make time for an afternoon walk');
  await modal.getByRole('button', { name: 'Save my preferences' }).click();
  await page.getByText('Your preferences are saved.').waitFor();
  await invitation.waitFor({ state: 'detached' });
  const posts = await writes();
  assert.equal(posts.length, 2);
  assert.deepEqual(posts.map(post => post.body.expectedRevision), [0, 1]);
  assert.deepEqual(posts.map(post => post.body.status), ['draft', 'complete']);
  assert.ok(posts.every(post => post.body.confirmed === true
    && post.headers['x-cupcake-account-context'] === 'acc_synthetic_a'
    && !Object.hasOwn(post.body, 'ownerId') && !Object.hasOwn(post.body, 'voiceSessionId')));
  assert.deepEqual(posts[1].body.answers, { goal: 'Make time for an afternoon walk',
    coachingStyle: 'practical', dietaryPreferences: ['Tomatoes', 'black beans'], foodsToAvoid: [] });

  await openToday('B');
  await (await setupEntry('Personalize Cupcake')).waitFor();
  assert.equal((await writes()).length, 0);
  await page.getByRole('button',{name:'Close settings',exact:true}).click();
  await invitation.waitFor({ state: 'detached' });
  await openToday('B');
  await page.getByRole('button', { name: 'Camera' }).first().waitFor();
  assert.equal(await invitation.count(), 0);
  assert.equal((await writes()).length, 0);
  assert.equal(await page.evaluate(() => window.accountFixture.micRequests), 0);
  assert.deepEqual(errors, []);
  console.log('PASS fictional intake draft, explicit save, isolated second account and optional setup in Settings on ' + engine.name());
} catch (error) {
  console.error('Fictional fixture errors:', errors, (await page.locator('body').innerText()).slice(0, 900), diagnostics, await page.title());
  throw error;
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
