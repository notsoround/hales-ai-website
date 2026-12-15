// Real account shell with synthetic sign-in, no provider traffic, speaker output or hardware vibration.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { openAccountSettings } from './account-menu-navigation.mjs';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-feedback-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{
    name: 'feedback-account-fixture',
    configureServer(vite) {
      vite.middlewares.use((request, _response, next) => {
        if (request.url?.split('?')[0] === '/cupcake/account') request.url = '/tests/account-browser-preview.html';
        next();
      });
    },
  }],
});

function installFixture({ scheme, haptics }) {
  localStorage.setItem('cupcake-account-scheme-v1', scheme);
  localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
  sessionStorage.setItem('synthetic-legacy-seeded', '1');
  const events = window.feedbackEvents = { tones: 0, pulses: 0, ticks: 0 };
  // Ignore generic tap ticks when checking for the preview's patterned vibration.
  delete Navigator.prototype.vibrate;
  if (haptics) Object.defineProperty(navigator, 'vibrate', { value(pattern) {
    if (Array.isArray(pattern) && pattern.some(duration => duration > 0)) events.pulses++;
    else if (pattern > 0) events.ticks++;
    return true;
  } });
  // Observe native Web Audio scheduling, leaving only the final speaker connection unplugged.
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (target, ...args) {
    if (target === this.context.destination) return target;
    return connect.call(this, target, ...args);
  };
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...args) {
    events.tones++;
    return start.apply(this, args);
  };
}

async function openAppearance(page) {
  const dialog = await openAccountSettings(page);
  await dialog.locator('.cc-settings-group > summary').filter({ hasText: /^Appearance$/ }).click();
  const settings = dialog.locator('.cc-feedback-settings');
  await settings.waitFor();
  const button = name => settings.getByRole('button', { name, exact: true });
  const touch = settings.getByRole('switch', { name: 'Touch feedback', exact: true });
  return { settings, button, touch };
}

async function preview(page, control, sound, vibration) {
  const before = await page.evaluate(() => window.feedbackEvents);
  await control.tap();
  await page.waitForFunction(({ before, sound, vibration }) => {
    const { tones, pulses } = window.feedbackEvents;
    return (!sound || tones > before.tones) && (!vibration || pulses > before.pulses);
  }, { before, sound, vibration });
  const after = await page.evaluate(() => window.feedbackEvents);
  assert.equal(after.tones > before.tones, sound, 'Unexpected sound behavior');
  assert.equal(after.pulses - before.pulses, Number(vibration), 'Expected one pattern per supported preview');
}

// Exercise the signed-in shell rather than calling the oscillator API directly.
async function checkCues(page) {
  await page.addInitScript(() => {
    window.alerts = 1;
    window.syntheticReceiptNavigation = (_owner, body) => body.action === 'notifications_summary'
      ? { unreadCount: window.alerts, items: Array.from({ length: window.alerts }, (_, i) =>
        ({ id: 'fixture-' + i, title: 'Fixture ' + i, kind: 'other', count: 1 })) } : undefined;
  });
  await page.evaluate(async () => {
    const { nutritionDay } = await import('/src/components/cupcake/nutritionModel.ts');
    const day = nutritionDay();
    localStorage.setItem('synthetic-daily-goal:acc_synthetic_a:' + day, JSON.stringify({
      day, revision: 1, commitment: { day, text: 'Practice guitar', done: false, updatedAt: Date.now() },
    }));
  });
  await page.reload();
  const goal = page.locator('.nx-commit-check');
  await goal.waitFor();
  await page.locator('.nx-notif-badge', { hasText: /^1$/ }).waitFor();
  const counts = () => page.evaluate(() => window.feedbackEvents);
  assert.deepEqual(await counts(), { tones: 0, pulses: 0, ticks: 0 }, 'Existing unread items should not chime at startup');

  await goal.tap();
  await page.waitForFunction(() => document.querySelector('.nx-commit-check')?.getAttribute('aria-pressed') === 'true'
    && window.feedbackEvents.tones === 3);
  assert.equal((await counts()).pulses, 1, 'Only a completed goal plays the celebration pattern');
  await goal.tap();
  await page.waitForFunction(() => document.querySelector('.nx-commit-check')?.getAttribute('aria-pressed') === 'false');
  assert.equal((await counts()).tones, 3, 'Undo is quiet');

  await page.evaluate(async () => {
    const { notifyMealLogged } = await import('/src/components/cupcake/dataChanges.ts');
    notifyMealLogged('meal-one');
  });
  await page.waitForFunction(() => window.feedbackEvents.tones === 5);
  await page.waitForTimeout(550); // Beyond the short button debounce.
  await page.evaluate(async () => {
    const { notifyMealLogged } = await import('/src/components/cupcake/dataChanges.ts');
    notifyMealLogged('meal-one');
  });
  assert.equal((await counts()).tones, 5, 'Same receipt cannot repeat its success chime');

  await page.evaluate(async () => {
    const { notifyDataChanged } = await import('/src/components/cupcake/dataChanges.ts');
    window.alerts = 2;
    notifyDataChanged('purchase');
  });
  await page.locator('.nx-notif-badge', { hasText: /^2$/ }).waitFor();
  await page.waitForFunction(() => window.feedbackEvents.tones === 7);
  assert.equal((await counts()).pulses, 3);
  await page.evaluate(() => {
    window.syntheticGoalServer = async () => ({ status: 503, value: { error: 'unavailable' } });
  });
  await goal.tap();
  await page.waitForFunction(() => window.feedbackEvents.tones >= 9);
  assert.equal((await counts()).tones, 9, 'An unconfirmed completion plays the two falling notes only');
  assert.equal(await goal.getAttribute('aria-pressed'), 'false');
  assert.equal((await counts()).pulses, 4);
}

async function check(page, base, options) {
  const errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === base) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(installFixture, options);
  await page.goto(base + '/cupcake/account');
  await page.locator('.cc-account-identity').filter({ hasText: 'Synthetic A' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-cc-scheme'), options.scheme);
  const { settings, button, touch } = await openAppearance(page);
  assert.equal(await button('Off').getAttribute('aria-pressed'), 'true');
  assert.equal(await touch.isChecked(), false);
  assert.equal(await touch.isEnabled(), options.haptics);
  assert.deepEqual(await page.evaluate(() => window.feedbackEvents), { tones: 0, pulses: 0, ticks: 0 });
  await preview(page, button('Preview Saved'), true, false);
  assert.equal(await button('Off').getAttribute('aria-pressed'), 'true', 'Trying a sound should not opt the user in');
  await button('Playful').tap();
  assert.equal(await button('Playful').getAttribute('aria-pressed'), 'true');
  if (options.haptics) await touch.tap();
  assert.equal(await touch.isChecked(), options.haptics);
  for (const name of ['Saved', 'Yay', 'Oops', 'Bell']) {
    await preview(page, button('Preview ' + name), true, options.haptics);
  }
  assert.equal(await settings.evaluate(section => section.scrollWidth <= section.clientWidth &&
    document.documentElement.scrollWidth <= innerWidth &&
    [...section.querySelectorAll('button, [role="switch"]')].every(control => {
      const rect = control.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && control.scrollWidth <= control.clientWidth + 1;
    })), true, 'Feedback controls should fit without horizontal scrolling or clipping');

  const snacks = settings.getByRole('switch', { name: 'Snack check-ins', exact: true });
  assert.equal(await snacks.isChecked(), true);
  // Exercise the actual modal and check that each tap schedules exactly one cue.
  const popup = page.locator('dialog.cc-snack-check[open]');
  for (const [index, label] of ['Nudge', 'Heads-up', 'Siren'].entries()) {
    const before = await page.evaluate(() => window.feedbackEvents);
    await preview(page, button(`Preview snack check-in ${index + 1} · ${label}`), true, options.haptics);
    await popup.waitFor();
    assert.equal(await popup.getAttribute('data-level'), String(index + 1));
    assert.equal((await page.evaluate(() => window.feedbackEvents)).tones - before.tones, index + 2);
    await popup.getByText('Close preview').tap();
    await popup.waitFor({state: 'hidden'});
  }
  await snacks.tap();
  assert.equal(await settings.getByRole('group', {name:'Snack check-in previews'}).count(), 0);

  await page.reload();
  await page.locator('.cc-account-identity').filter({ hasText: 'Synthetic A' }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.feedbackEvents), { tones: 0, pulses: 0, ticks: 0 }, 'Reload must stay quiet');
  if (options.haptics) await checkCues(page);
  await openAppearance(page);
  assert.equal(await snacks.isChecked(), false);
  await snacks.press('Space');
  assert.equal(await snacks.isChecked(), true);
  assert.equal(await button('Playful').getAttribute('aria-pressed'), 'true');
  assert.equal(await touch.isChecked(), options.haptics);
  assert.equal(await touch.isEnabled(), options.haptics);
  await button('Off').press('Enter');
  assert.equal(await button('Off').getAttribute('aria-pressed'), 'true');
  if (options.haptics) {
    await preview(page, button('Preview Saved'), false, true);
    await touch.press('Space');
    assert.equal(await touch.isChecked(), false);
  }
  await button('Soft').press('Enter');
  assert.equal(await button('Soft').getAttribute('aria-pressed'), 'true');
  await preview(page, button('Preview Bell'), true, false);

  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.endsWith('cupcake-feedback-sound')) throw Error('Synthetic storage failure');
      return write.call(this, key, value);
    };
  });
  await button('Playful').tap();
  await settings.getByRole('status').filter({ hasText: /save this setting/i }).waitFor();
  assert.equal(await button('Soft').getAttribute('aria-pressed'), 'true', 'Failed write preserves the last saved selection');
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
}

try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  const engines = [chromium, webkit].filter(engine => !process.env.PLAYWRIGHT_BROWSER || process.env.PLAYWRIGHT_BROWSER === engine.name());
  assert.ok(engines.length, 'Use chromium or webkit');
  for (const engine of engines) {
    const browser = await engine.launch();
    try {
      for (const options of [{ width: 320, scheme: 'dark', haptics: true }, { width: 384, scheme: 'light', haptics: false }]) {
        const page = await browser.newPage({
          viewport: { width: options.width, height: 752 }, colorScheme: options.scheme,
          hasTouch: true, isMobile: true, reducedMotion: 'reduce', serviceWorkers: 'block',
        });
        page.setDefaultTimeout(10000);
        try {
          await check(page, base, options);
          console.log(`PASS feedback in ${engine.name()} at ${options.width}px, ${options.scheme}, vibration supported ${options.haptics}`);
        } finally { await page.close(); }
      }
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
