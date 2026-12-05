// Exercise the signed-in Today route using the shared A55 fixture and no real accounts or devices.
import { openAccountSettings } from './account-menu-navigation.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const fixture = '/tests/a55-experience-preview.html';
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-today-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  optimizeDeps: { include: ['lucide-react', 'tesseract.js', '@mediapipe/tasks-vision'] },
  plugins: [{
    name: 'today-next-step-fixture',
    configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        const [path, query] = request.url?.split('?') ?? [];
        if (path === '/cupcake/account') request.url = query ? fixture + '?' + query : fixture;
        next();
      });
    },
  }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const { chromium, webkit } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),
);
const browser = await (process.env.TODAY_BROWSER === 'webkit' ? webkit : chromium).launch({ headless: true });
const today = origin + '/cupcake/account?tab=feed&breakfast';
const nextStep = page => page.getByRole('region', { name: 'Next right step' });
const actions = page => page.getByRole('group', { name: 'Today actions' });
function assertFocus(element) { return element === document.activeElement; }

async function open({ width = 390, scheme = 'dark', query = '', hour = 10, guidance = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block', colorScheme: scheme });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:' ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date(`2026-12-05T${String(hour + 6).padStart(2, '0')}:30:00Z`));
  await page.addInitScript(({ scheme, guidance }) => {
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    localStorage.setItem('cupcake-account-scheme-v1', scheme);
    if (!guidance) localStorage.setItem('cupcake-account-v1:acc_synthetic_a:cupcake-today-guidance', 'off');
    window.syntheticVoiceServer = async (_owner, route) => {
      if (route === 'voice/config') return { status: 200, value: { ok: true, available: true, maxSeconds: 60, reservedMicros: 200000 } };
      if (route === 'voice/list') return { status: 200, value: { ok: true, sessions: [] } };
      throw Error('Unexpected voice dispatch ' + route);
    };
  }, { scheme, guidance });
  await page.goto(today + query);
  return { context, page, errors };
}

try {
  for (const width of [320, 390, 1280]) {
    for (const scheme of ['dark', 'light']) {
      const { context, page, errors } = await open({ width, scheme });
      await page.getByRole('heading', { name: 'Breakfast logged.' }).waitFor({ timeout: 12000 }).catch(async error => {
        const view = await page.locator('body').innerText();
        throw new Error(`Today fixture did not load at ${width}px in ${scheme}: ${errors.join(', ')} ${view.slice(0, 500)}`, { cause: error });
      });
      const camera = actions(page).getByRole('button', { name: /^Meal camera/ });
      const voice = actions(page).getByRole('button', { name: /^Live conversation/ });
      await page.evaluate(() => document.fonts.ready);
      const cameraBox = await camera.boundingBox(), voiceBox = await voice.boundingBox();
      assert.ok(cameraBox && voiceBox && cameraBox.y < 400 && voiceBox.y === cameraBox.y);
      assert.equal(cameraBox.width, voiceBox.width);
      assert.ok(cameraBox.height >= 44 && voiceBox.height >= 44);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      if (process.env.TODAY_SCREENSHOTS && width === 390) await page.screenshot({ path: join(process.env.TODAY_SCREENSHOTS, `today-${scheme}.png`) });
      await page.getByRole('button', { name: 'Review breakfast' }).click();
      const meal = page.getByRole('dialog', { name: 'Meal details' });
      await meal.getByText('Fiber', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await meal.waitFor({ state: 'hidden' });
      await voice.press('Enter');
      const start = page.getByRole('region', { name: 'Account live voice' }).getByRole('button', { name: 'Start conversation' });
      await start.waitFor();
      await page.waitForFunction(() => !document.querySelector('.cc-account-voice .cc-primary').disabled);
      assert.equal(await page.evaluate(() => window.accountFixture.micRequests), 0);
      assert.ok((await page.evaluate(() => window.accountFixture.requests.filter(r => r.route.startsWith('voice/')).map(r => r.route))).every(route => ['voice/config', 'voice/list'].includes(route)));
      await page.getByRole('button', { name: 'Minimize assistant' }).click();
      await camera.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Meal camera' });
      await dialog.getByRole('button', { name: 'Open phone camera' }).waitFor();
      await dialog.getByRole('button', { name: 'Choose from library' }).waitFor();
      if (width === 390 && scheme === 'dark') {
        await dialog.locator('input[aria-label="Choose meal photo from library"]').setInputFiles('src/components/cupcake/noir/scenes/meal-art/salad.webp');
        await page.getByRole('dialog', { name: 'Review capture' }).waitFor();
      }
      await page.keyboard.press('Escape');
      await page.locator('dialog.cc-cam[open]').waitFor({ state: 'hidden' });
      assert.equal(await camera.evaluate(assertFocus), true);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  {
    const { context, page, errors } = await open({ query: '&shortSleep' });
    const step = nextStep(page);
    await step.getByText('Take a quiet minute').waitFor();
    await step.getByRole('button', { name: 'Try it' }).press('Enter');
    await step.getByText(/Your sleep log suggests a short night/).waitFor();
    await step.getByRole('button', { name: 'Try another' }).click();
    await step.getByText('Move for two minutes').waitFor();
    await step.getByText(/take an easy walk/).waitFor();
    await step.getByRole('button', { name: 'Mark done' }).click();
    await step.getByText(/Nice work/).waitFor();
    assert.equal(await step.getByRole('button', { name: 'Undo' }).evaluate(assertFocus), true);
    const saved = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.endsWith('cupcake-today-next-step')));
    assert.deepEqual(saved, [['cupcake-account-v1:acc_synthetic_a:cupcake-today-next-step', '2026-12-05:done']]);
    await page.reload();
    await step.getByText(/Nice work/).waitFor();
    await step.getByRole('button', { name: 'Undo' }).click();
    await step.getByRole('button', { name: 'Try it' }).click();
    await step.getByRole('button', { name: 'Skip today' }).click();
    await step.getByText('Skipped for today.').waitFor();
    await page.reload();
    await step.getByText('Skipped for today.').waitFor();
    await step.getByRole('button', { name: 'Show step' }).click();
    await step.getByRole('button', { name: 'Try it' }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open({ hour: 17, guidance: false });
    await nextStep(page).getByText('Move for two minutes').waitFor();
    await page.clock.setFixedTime(new Date('2026-12-06T02:30:00Z'));
    await page.reload();
    await nextStep(page).getByText('Notice one thing you did today').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Review breakfast' }).count(), 0);
    await actions(page).getByRole('button', { name: /^Meal camera/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Meal camera' });
    await dialog.getByRole('button', { name: 'Food log', exact: true }).click();
    assert.match(page.url(), /[?&]tab=snap(?:&|$)/);
    await page.getByRole('button', { name: 'Manual entry', exact: true }).click();
    await page.getByRole('dialog', { name: 'Log a meal manually' }).getByRole('textbox', { name: /What did you eat/ }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open();
    const appearance = async () => {
      await openAccountSettings(page);
      await page.locator('.cc-settings-group > summary').filter({ hasText: /^Appearance$/ }).click();
    };
    await nextStep(page).waitFor();
    await appearance();
    const stepSwitch = page.getByRole('switch', { name: 'Next right step', exact: true });
    const mealSwitch = page.getByRole('switch', { name: 'Today meal feedback', exact: true });
    await stepSwitch.uncheck();
    await nextStep(page).waitFor({ state: 'hidden' });
    assert.equal(await mealSwitch.isChecked(), true);
    assert.equal(await page.getByRole('heading', { name: 'Breakfast logged.' }).count(), 1);
    await page.reload();
    await actions(page).waitFor();
    assert.equal(await nextStep(page).count(), 0);
    await appearance();
    assert.equal(await stepSwitch.isChecked(), false);
    assert.equal(await mealSwitch.isChecked(), true);
    await stepSwitch.check();
    assert.equal(await nextStep(page).count(), 1);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS Today routing, 320–1280px light/dark layout, breakfast details, contextual steps, feedback, persistence and manual meal access.');
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
