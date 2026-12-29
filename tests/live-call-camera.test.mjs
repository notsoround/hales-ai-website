// The compact orb, camera lifecycle, video element, and JPEG encoder run in the
// browser. Cameras, signed-in identity and the analysis receiver are synthetic.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-live-call-camera-'));
const server = await createServer({
  cacheDir,
  plugins: [{ name: 'simulated-live-camera', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = req.url.replace('/cupcake/account', '/tests/live-call-camera-preview.html');
      next();
    });
  } }],
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"',
    'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await engine.launch();
const screenshotDir = process.env.CUPCAKE_LIVE_CAMERA_SCREENSHOTS;
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });
let passed = 0;

async function open(query = '') {
  const context = await browser.newContext({ viewport: { width: 320, height: 780 }, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + 'cupcake/account?' + query, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.bringToFront();
  await page.getByRole('button', { name: 'Share camera', exact: true }).waitFor();
  return { context, page, errors };
}
const camera = page => page.getByRole('button', { name: 'Share camera', exact: true });
const off = page => page.getByRole('button', { name: 'Stop sharing camera', exact: true });
const waitForFrames = (page, count) => page.waitForFunction(count => window.cameraFixture.frames.length === count, count, { timeout: 15000 });
const finish = async (view, title) => {
  assert.deepEqual(view.errors, []);
  await view.context.close();
  passed++; console.log('PASS ' + title);
};
const assertReleased = async page => {
  await page.waitForFunction(() => window.cameraFixture.tracks.length > 0 && window.cameraFixture.tracks.every(track => track.readyState === 'ended'));
  assert.equal(await page.evaluate(() => window.cameraFixture.microphoneState()), 'live');
  assert.equal(await page.getByRole('status').filter({ hasText: 'Sharing camera' }).count(), 0);
};

try {
  {
    const view = await open('review'), { page } = view;
    await camera(page).click();
    assert.equal(await page.evaluate(() => window.syntheticGuard.prompt()),'camera');
    assert.equal(await page.evaluate(() => window.cameraFixture.constraints.length),0);
    await page.evaluate(() => window.syntheticGuard.allowOnDevice('camera'));
    await page.getByText('Reply requested').waitFor();
    assert.equal(await page.evaluate(() => window.cameraFixture.constraints.length),1);
    await off(page).click();
    await page.reload();
    await camera(page).waitFor();
    assert.equal(await page.evaluate(() => window.syntheticGuard.keptOnDevice('camera')),true);
    assert.equal(await page.evaluate(() => window.cameraFixture.constraints.length),0);
    await camera(page).click();
    await page.getByText('Reply requested').waitFor();
    await page.evaluate(() => window.syntheticGuard.decide('camera',false));
    await assertReleased(page);
    await page.getByText('Reply requested').waitFor({state:'hidden'});
    await camera(page).click();
    assert.equal(await page.evaluate(() => window.syntheticGuard.prompt()),'camera');
    await page.getByRole('button', { name:'Minimize' }).click();
    assert.equal(await page.evaluate(() => window.syntheticGuard.prompt()),null);
    assert.equal(await page.evaluate(() => window.cameraFixture.constraints.length),1);
    await finish(view, 'explicit allow and share opens once, remembered access survives reload, withdrawal and minimizing cancel sharing');
  }
  {
    const view = await open('review'), { page } = view;
    await camera(page).click();
    await page.evaluate(() => window.syntheticGuard.decide('camera',true));
    assert.equal(await page.evaluate(() => window.cameraFixture.constraints.length),0);
    await camera(page).click();
    await page.getByText('Reply requested').waitFor();
    assert.equal(await page.evaluate(() => window.cameraFixture.constraints.length),1);
    await finish(view, 'temporary permission alone never opens the camera');
  }
  {
    const view = await open(), { page } = view;
    await camera(page).evaluate(control => control.click());
    assert.equal(await page.evaluate(() => window.cameraFixture.constraints.length), 0);
    await camera(page).click();
    await page.waitForFunction(() => window.cameraFixture.frames[0]?.applied);
    const first = await page.evaluate(() => {
      const f = window.cameraFixture.frames[0];
      return [f.width, f.height, f.type, f.size, window.cameraFixture.constraints[0], document.querySelector('video').srcObject.getAudioTracks().length];
    });
    assert.deepEqual(first.slice(0, 3), [1024, 768, 'image/jpeg']);
    assert.ok(first[3] > 0 && first[3] <= 180 * 1024);
    assert.equal(first[4].audio, false);
    assert.equal(first[4].video.facingMode.ideal, 'environment');
    assert.equal(first[5], 0);
    const bounds = await Promise.all(['Mute microphone', 'Stop sharing camera', 'End conversation'].map(name => page.getByRole('button', { name, exact: true }).boundingBox()));
    assert.ok(bounds.every(box => box && box.y === bounds[0].y && box.x >= 0 && box.x + box.width <= 320));
    if (screenshotDir) await page.getByRole('region', { name: 'Simulated live call' }).screenshot({ path: path.join(screenshotDir, engine.name() + '-camera-sharing.png') });
    await page.evaluate(() => window.cameraFixture.paint('#b97934'));
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 1);
    await waitForFrames(page, 2);
    assert.ok(await page.evaluate(() => window.cameraFixture.frames[1].at - window.cameraFixture.frames[0].at >= 8000));
    await page.getByText('Image 2: a simulated covered plate.').waitFor();
    await page.getByText('Submitted for your next question').waitFor();
    assert.equal(await page.getByText('Image 1: a simulated covered plate.').count(), 0);
    await page.evaluate(() => window.cameraFixture.paint('#357787'));
    await page.waitForTimeout(8500);
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 2);
    await off(page).click();
    await assertReleased(page);
    assert.deepEqual(await page.evaluate(() => window.cameraFixture.sharingEvents), [true, false]);
    await finish(view, 'trusted video-only sharing, bounded JPEG, responsive controls, eight-second cadence and duplicate-scene suppression');
  }
  {
    const view = await open(), { page } = view;
    await page.evaluate(() => { window.cameraFixture.holdAnalysis = true; });
    await camera(page).click();
    await page.waitForFunction(() => window.cameraFixture.frames[0]?.width);
    await page.evaluate(() => window.cameraFixture.paint('#c08a46'));
    await page.waitForTimeout(8500);
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 1);
    await off(page).click();
    await assertReleased(page);
    assert.ok(await page.evaluate(() => window.cameraFixture.frames[0].signal.aborted));
    await camera(page).click();
    await page.getByText('Sharing camera', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 1);
    await page.evaluate(() => { window.cameraFixture.holdAnalysis = false; window.cameraFixture.releaseAnalysis(); });
    await waitForFrames(page, 2);
    assert.equal(await page.evaluate(() => window.cameraFixture.frames[0].applied), undefined);
    await off(page).click();
    await assertReleased(page);
    await finish(view, 'only one analysis runs while a prior capture drains, and cancellation suppresses stale results');
  }
  {
    const view = await open(), { page } = view;
    await page.evaluate(() => { window.cameraFixture.holdPermission = true; });
    await camera(page).click();
    await page.getByText('Opening camera…', { exact: true }).waitFor();
    await off(page).click();
    await page.evaluate(() => {
      window.cameraFixture.holdPermission = false;
      window.cameraFixture.releasePermission();
    });
    await assertReleased(page);
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 0);
    await page.evaluate(() => { window.cameraFixture.rejectPermission = true; });
    await camera(page).click();
    await page.getByRole('alert').filter({ hasText: /Allow camera access/ }).waitFor();
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 0);
    await finish(view, 'late permission and denied devices remain recoverable with no images shared');
  }
  for (const lifecycle of ['Minimize', 'End conversation', 'Lock account', 'Page hidden', 'Page hide']) {
    const view = await open(), { page } = view;
    await camera(page).click();
    await page.waitForFunction(() => window.cameraFixture.frames[0]?.applied);
    if (lifecycle === 'Page hidden') await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    else if (lifecycle === 'Page hide') await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    else await page.getByRole('button', { name: lifecycle, exact: true }).click();
    await assertReleased(page);
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 1);
    await page.getByText('Image 1: a simulated covered plate.').waitFor({state:'hidden'});
    await finish(view, lifecycle + ' releases camera tracks without stopping the microphone');
  }
  {
    const view = await open('limit=2'), { page } = view;
    await page.evaluate(() => {
      const encode = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function(cb, format, quality) {
        if (format === 'image/jpeg' && this.width > 720) {
          cb(new Blob([new Uint8Array(180 * 1024 + 1)], { type: format }));
        } else encode.call(this, cb, format, quality);
      };
    });
    await camera(page).click();
    await page.getByText('Image 1: a simulated covered plate.').waitFor();
    await page.getByText('Reply requested').waitFor();
    const first = await page.evaluate(() => {
      const f = window.cameraFixture.frames[0];
      return [f.width, f.height, f.manual, f.last];
    });
    assert.deepEqual(first, [720, 540, false, false]);
    await page.getByText(/1 view left/).waitFor();
    const refresh = page.getByRole('button', { name: 'Look again', exact: true });
    await refresh.waitFor({ timeout: 13000 });
    await refresh.evaluate(button => button.click());
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 1);
    await refresh.click();
    await assertReleased(page);
    const result = await page.evaluate(async () => {
      const { sceneMessage } = await import('/src/components/cupcake/voiceCameraFrame.ts');
      const rows = window.cameraFixture.frames, last = rows[1];
      const message = JSON.parse(sceneMessage('A covered plate', true, true));
      return [rows.length, last.manual, last.last, last.at - rows[0].at >= 8000, message.triggerResponseEnabled,
        message.message.content.includes('camera has now closed'), message.message.content.includes('A covered plate')];
    });
    assert.deepEqual(result, [2, true, true, true, true, true, true]);
    await page.getByText('Image 2: a simulated covered plate.').waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.getByText('Image 2: a simulated covered plate.').waitFor({state:'hidden'});
    await finish(view, 'oversized JPEG fallback preserves aspect, explicit recheck needs a trusted tap, honors cadence and ends at the cap');
  }
  for (const permanent of [false, true]) {
    const view = await open(permanent ? '' : 'limit=1'), { page } = view;
    await page.evaluate(value => { window.cameraFixture.permanent = value; }, permanent);
    await camera(page).click();
    await page.getByRole('alert').filter({ hasText: permanent ? /Camera analysis is unavailable/ : /Camera image limit reached/ }).waitFor();
    await assertReleased(page);
    assert.equal(await camera(page).isEnabled(), false);
    assert.equal(await page.evaluate(() => window.cameraFixture.frames.length), 1);
    await finish(view, permanent ? 'permanent analysis failure releases the camera and keeps voice up' : 'call frame cap releases the camera and keeps voice up');
  }
  console.log(`PASS ${passed} live camera scenarios on ${engine.name()} with synthetic media and analysis.`);
} catch (error) {
  const page = browser.contexts().at(-1)?.pages().at(-1);
  if (page && !page.isClosed()) console.error('Fixture state:', await page.locator('body').innerText());
  throw error;
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
