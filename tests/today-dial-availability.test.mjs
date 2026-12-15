import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-dial-availability-'));
const engines = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
let server;
let base;
before(async () => {
  server = await createServer({
    cacheDir, envDir: false,
    optimizeDeps: { entries: ['tests/today-dial-availability-preview.html'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  });
  await server.listen();
  base = 'http://127.0.0.1:' + server.httpServer.address().port;
});
after(async () => {
  await server?.close();
  rmSync(cacheDir, { recursive: true, force: true });
});

for (const [engine, width] of [['chromium', 320], ['webkit', 1280]]) {
  test('Today dial keeps available readings and keyboard navigation in ' + engine, async () => {
    const browser = await engines[engine].launch();
    const page = await browser.newPage({ viewport: { width, height: 760 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    try {
      await page.goto(base + '/tests/today-dial-availability-preview.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      const tabs = page.getByRole('tablist', { name: 'Reading on the dial' });
      const cal = tabs.getByRole('tab', { name: /Calories/ });
      const fast = tabs.getByRole('tab', { name: /Fasting/ });
      await cal.waitFor();
      assert.equal(await cal.getAttribute('aria-selected'), 'true', 'A verified zero without an arc is still available');
      await cal.getByText('0', { exact: true }).waitFor();
      assert.equal(await tabs.getByRole('tab').count(), 2);
      assert.equal(await page.locator('.nx-md-ring').count(), 2);
      assert.equal(await page.locator('.nx-md-key').getByText('—').count(), 0);
      await cal.focus();
      await page.keyboard.press('ArrowRight');
      assert.equal(await fast.getAttribute('aria-selected'), 'true');
      assert.equal(await fast.evaluate(el => el === document.activeElement), true);
      await page.keyboard.press('ArrowRight');
      assert.equal(await cal.getAttribute('aria-selected'), 'true');
      await page.keyboard.press('End');
      assert.equal(await fast.getAttribute('aria-selected'), 'true');
      await page.keyboard.press('Home');
      assert.equal(await cal.getAttribute('aria-selected'), 'true');

      const disclosure = page.locator('.nx-md-unavailable');
      const openMissing = disclosure.locator('summary');
      const glucose = disclosure.getByRole('region', { name: 'Glucose', exact: true });
      const sleep = disclosure.getByRole('region', { name: 'Sleep', exact: true });
      assert.equal(await disclosure.evaluate(el => el.open), false);
      assert.equal(await glucose.isVisible(), false);
      await openMissing.press('Enter');
      await glucose.getByText('No reading in the last 24 h', { exact: true }).waitFor();
      await glucose.getByText('62 mg/dL yesterday', { exact: true }).waitFor();
      await sleep.getByText('Couldn’t load sleep', { exact: true }).waitFor();
      await glucose.getByRole('button', { name: 'Open readings' }).click();
      assert.equal(await page.locator('html').getAttribute('data-destination'), 'glucose');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

      await page.evaluate(() => window.setDialFixture('partial'));
      await cal.getByText('290', { exact: true }).waitFor();
      await page.getByText('Partial calorie total', { exact: true }).waitFor();
      assert.equal(await tabs.getByRole('tab').count(), 1);

      await page.evaluate(() => window.setDialFixture('full'));
      await disclosure.waitFor({ state: 'detached' });
      assert.equal(await tabs.getByRole('tab').count(), 4);
      await tabs.getByRole('tab', { name: /Glucose/ }).click();
      assert.equal(await tabs.getByRole('tab', { name: /Glucose/ }).getAttribute('aria-selected'), 'true');
      await page.evaluate(() => window.setDialFixture('one'));
      // Sleep was already mounted in the four-tab fixture. Wait for React to commit the smaller dataset.
      await tabs.getByRole('tab', { name: /Glucose/ }).waitFor({ state: 'detached' });
      const sleepTab = tabs.getByRole('tab', { name: /Sleep/ });
      await sleepTab.waitFor();
      assert.equal(await sleepTab.getAttribute('aria-selected'), 'true', 'Falls back when the previous reading goes away');
      const face = page.getByRole('button', { name: /Sleep .* Reading details/ });
      await face.press('Enter');
      await page.getByRole('region', { name: 'Sleep details' }).waitFor();

      await page.evaluate(() => window.setDialFixture('empty'));
      await page.getByRole('status').getByText('No readings available').waitFor();
      assert.equal(await tabs.count(), 0);
      assert.equal(await page.locator('.nx-md-face').count(), 0);
      await disclosure.locator('summary').press('Enter');
      await disclosure.getByRole('region', { name: 'Calories', exact: true }).getByText('Food log could not load').waitFor();
      const schedule = disclosure.getByRole('button', { name: 'Fasting schedule' });
      await schedule.click();
      assert.equal(await page.locator('html').getAttribute('data-destination'), 'fasting-schedule');
    } finally {
      await browser.close();
    }
  });
}
