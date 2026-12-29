// Real studio/components and account transport; only network, Daily and browser
// capture are synthetic. No service credentials, live account data or calls.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-account-voice-'));
const interviewE2E = process.argv.includes('--interview-e2e');
const liveConsent = process.argv.includes('--live-consent-only');
const server = await createServer({ cacheDir, plugins: [{ name: 'local-account-voice', configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-voice-preview.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''); next(); }); } }], resolve: { alias: { '@daily-co/daily-js': path.resolve('tests/account-voice-daily.ts') } }, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"', 'import.meta.env.VITE_CUPCAKE_MEMBER_PRIVACY': JSON.stringify(String(interviewE2E || liveConsent)) }, server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } } });
await server.listen();
const base = server.resolvedUrls.local[0], browser = await engine.launch({ headless: true });
let completed = 0;
const orbOnly = process.argv.includes('--orb-only'), liveOnly = process.argv.includes('--live-control-only');
const interviewOnly = interviewE2E || process.argv.includes('--interview-only');
const orbScreenshots = process.env.CUPCAKE_ORB_SCREENSHOTS;
if (orbScreenshots) mkdirSync(orbScreenshots, { recursive: true });
const open = async (query = '', width = 390, { virtualClock = false, iPhone = false, talkMedia = false } = {}) => {
  const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block',
    ...(iPhone && { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 CupcakeNative/0.6.0' + (talkMedia ? ' CupcakeTalkMedia/1' : '') }) });
  await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  if (virtualClock) await page.clock.install();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + 'cupcake/account?' + query, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (query.includes('embedded')) {
    const panel = page.getByRole('region', { name: 'Interview audio' });
    await panel.getByText(/Vapi receives microphone audio/).waitFor();
    return {context,page,panel,errors};
  }
  const panel = page.getByRole('region', { name: 'Account live voice', exact: true });
  if (query.includes('liveControl')) {
    const controls = page.getByRole('region', { name: 'Live call controls' });
    await page.getByText(new URLSearchParams(query).has('off') ? /^unavailable$/ : /Vapi · .* micros/).waitFor();
    return { context, page, panel, controls, errors };
  }
  await panel.getByText(query.includes('allowance=empty') ? /AI allowance is used or reserved/ : query.includes('allowance')
    ? /Up to 25 minutes with your current allowance/ : query.includes('minute') ? /Up to 60 seconds per conversation/ : /Up to 180 seconds per conversation/).waitFor();
  return { context, page, panel, errors };
};
const voice = (page, method) => page.evaluate(method);
const wait = (page, expression) => page.waitForFunction(expression);
const counts = page => voice(page, () => ({ mic: window.voiceFixture.micRequests, active: window.voiceFixture.activeTracks, stopped: window.voiceFixture.tracksStopped, joins: [...window.voiceFixture.joins], starts: window.voiceFixture.requests.filter(row => row.route === 'voice/start').length, recovery: window.voiceFixture.recovery() }));
const finish = async ({ context, page, errors }, label) => {
  assert.deepEqual(await voice(page, () => window.voiceFixture.blocked), [], label + ': no unexpected API routes');
  assert.deepEqual(errors, [], label + ': no component exceptions');
  for (const row of await voice(page, () => window.voiceFixture.requests.filter(row => row.route.startsWith('voice/')))) {
    assert.equal(row.credentials, 'include'); assert.equal(row.headers['x-cupcake-request'], 'account'); assert.equal(row.headers['x-cupcake-account-context'], row.owner);
    assert.equal(Object.keys(row.body).some(key => /^(owner_?id|account_?id|role|actor)$/i.test(key)), false);
  }
  await context.close(); completed++; console.log('PASS ' + label);
};
const start = async ({ page, panel }) => { await panel.getByRole('button', { name: 'Start conversation', exact: true }).click(); await panel.getByRole('button', { name: 'End conversation', exact: true }).waitFor(); await wait(page, () => window.voiceFixture.joins.length === 1); };
const restart = panel => panel.getByRole('button', { name: 'Start another conversation', exact: true });
const callReview = page => page.getByRole('region', { name: 'Review missed calls', exact: true });
const reviewRequests = page => voice(page, () => window.voiceFixture.requests.filter(row => row.body.action?.startsWith('missed_call_review_')));
const promptReview = async (page, text = 'Can you mark my six missed calls as reviewed and archive them?') => {
  await page.evaluate(command => window.voiceFixture.utterance(command), text);
  await callReview(page).getByRole('button', { name: 'Mark 6 reviewed', exact: true }).waitFor();
};
async function voiceOrbCases() {
  const shot = (controls, name) => orbScreenshots && controls.screenshot({ path: path.join(orbScreenshots, `${engine.name()}-${name}.png`) });
  {
    const view = await open('liveControl&allowance&minute&orbAudio', 390, { virtualClock: true }), { page, controls } = view;
    const orb = controls.locator('.cc-voice-orb');
    const phase = async (value, text) => {
      await orb.locator(`[role=status]`).getByText(text, { exact: true }).waitFor();
      assert.equal(await orb.getAttribute('data-phase'), value);
    };
    await voice(page, () => { window.voiceFixture.holdQuote = true; window.voiceFixture.micMode = 'hold'; });
    await page.getByRole('button', { name: 'Live call', exact: true }).click();
    await phase('checking', 'Checking your voice allowance…');
    assert.equal((await counts(page)).mic, 0);
    assert.equal(await controls.getByRole('button', { name: 'Cancel start' }).count(), 1);
    assert.equal(await controls.getByText('Call details').count(), 0);
    await shot(controls, 'caribbean-mobile-checking');
    await voice(page, () => { window.voiceFixture.holdQuote = false; window.voiceFixture.releaseQuote(); });
    await phase('connecting', 'Connecting…');
    await wait(page, () => window.voiceFixture.micRequests === 1);
    assert.equal((await counts(page)).starts, 0);
    await voice(page, () => window.voiceFixture.releaseMic());
    await phase('listening', 'Listening');
    assert.equal(await voice(page, () => window.voiceFixture.calls.at(-1).audioLevelInterval), 200);
    assert.equal(await controls.getByRole('button', { name: 'Resume audio' }).count(), 0);
    assert.equal(await controls.getByText('Vapi receives your microphone audio and saved account context.').isVisible(), false);
    await shot(controls, 'caribbean-mobile-listening');
    await controls.getByText('Call details', { exact: true }).click();
    await controls.getByText('Vapi receives your microphone audio and saved account context.').waitFor();
    await controls.getByText('Call details', { exact: true }).click();
    await voice(page, () => {
      window.voiceFixture.emit('A simulated caption cannot imply active speech.');
      window.voiceFixture.remote('remote-participants-audio-level', { participantsAudioLevel: { unknown: 0.9 } });
      window.voiceFixture.attachRemoteTrack();
    });
    await phase('audio-paused', 'Audio paused');
    await voice(page, () => {
      window.voiceFixture.remote('remote-participants-audio-level', { participantsAudioLevel: { 'synthetic-assistant': 0.9 } });
    });
    await phase('audio-paused', 'Audio paused');
    await voice(page, () => { window.voiceFixture.allowRemotePlayback = true; });
    await controls.getByRole('button', { name: 'Resume audio' }).click();
    await phase('listening', 'Listening');
    await voice(page, () => {
      window.voiceFixture.remote('remote-participants-audio-level', { participantsAudioLevel: { 'synthetic-assistant': 0.24 } });
    });
    await phase('speaking', 'Cupcake speaking');
    await shot(controls, 'caribbean-mobile-speaking');
    await page.clock.fastForward(600);
    await phase('listening', 'Listening');
    await controls.getByRole('button', { name: 'Mute microphone', exact: true }).click();
    await phase('muted', 'Microphone muted');
    assert.deepEqual(await voice(page, () => window.voiceFixture.capturedTracks.map(track => track.enabled)), [false]);
    await shot(controls, 'caribbean-mobile-muted');
    await controls.getByRole('button', { name: 'Unmute microphone', exact: true }).click();
    await phase('listening', 'Listening');
    await voice(page, () => { window.voiceFixture.detachRemoteTrack(); window.voiceFixture.behavior = 'slowEnd'; });
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await phase('ending', 'Ending call…');
    assert.equal((await counts(page)).active, 0);
    assert.equal(await voice(page, () => window.voiceFixture.calls.at(-1).audioLevelInterval), 0);
    await voice(page, () => window.voiceFixture.confirmEnd());
    await controls.getByRole('button', { name: 'Check status now', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    await finish(view, 'compact orb follows actual simulated remote playback, recovery, mute and authoritative ending');
  }
  {
    const view = await open('liveControl&theme=rose&light', 320), { page, controls } = view;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Live call', exact: true }).click();
    await controls.getByText('Listening', { exact: true }).waitFor();
    const sphere = controls.locator('.cc-voice-orb__sphere');
    assert.equal(await sphere.evaluate(element => getComputedStyle(element).animationName), 'none');
    assert.equal(await sphere.evaluate(element => getComputedStyle(element).getPropertyValue('--voice-mid').trim()), '#be87dc');
    const box = await controls.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 320);
    await shot(controls, 'rose-light-narrow-reduced-motion');
    await page.setViewportSize({ width: 1280, height: 800 });
    const desktop = await controls.boundingBox();
    assert.ok(desktop && desktop.width <= 352 && desktop.x > 800);
    assert.equal((await counts(page)).starts, 1);
    await shot(controls, 'rose-light-desktop-reduced-motion');
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({state:'hidden'});
    await finish(view, 'compact orb respects reduced motion and fits the narrow Rose light scheme');
  }
  {
    const view = await open('liveControl&off'), { page, controls } = view;
    await page.getByRole('button', { name: 'Open current call' }).click();
    await controls.getByText('Live voice is currently unavailable.', { exact: true }).waitFor();
    assert.equal((await counts(page)).mic, 0);
    await voice(page, () => { window.voiceFixture.available = true; });
    await controls.getByRole('button', { name: 'Check voice availability' }).click();
    await page.getByText(/Vapi · .* micros/).waitFor();
    assert.equal((await counts(page)).starts, 0);
    assert.equal((await counts(page)).mic, 0);
    await page.getByRole('button', { name: 'Live call', exact: true }).click();
    await controls.getByText('Listening', { exact: true }).waitFor();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    await finish(view, 'unavailable orb offers a read-only retry and waits for a new explicit tap');
  }
}
async function liveConsentCases() {
  for (const action of ['start', 'media', 'cost', 'deny', 'tab', '4h', 'account', 'leave']) {
    const view = await open('liveControl&allowance&voiceCap=200000&views', 390, { virtualClock: true, iPhone: true, talkMedia: action === 'media' });
    const { page, controls } = view;
    const live = page.getByRole('button', { name: 'Live call', exact: true });
    const dialog = page.getByRole('dialog');
    const always = dialog.getByRole('button', { name: 'Always allow & start', exact: true });
    await live.click();
    await always.waitFor();
    await page.clock.fastForward(15000);
    assert.equal((await counts(page)).mic, 0);
    assert.equal((await counts(page)).starts, 0);
    if (action === 'cost') await voice(page, () => { window.voiceFixture.quoteCap = 300000; });
    if (action === 'account') await voice(page, () => window.voiceFixture.switchOwner('B'));
    else if (action === 'leave') await page.evaluate(() => [...document.querySelectorAll('button')].find(button => button.innerText === 'Minimize live controls').click());
    else if (action === 'deny') await dialog.getByRole('button', { name: 'Keep off', exact: true }).click();
    else if (action === 'tab') await dialog.getByRole('button', { name: 'Allow for this tab', exact: true }).click();
    else if (action === '4h') {
      await dialog.getByRole('checkbox', { name: /Remember Talk/ }).check();
      await dialog.getByRole('button', { name: 'Allow for 4 hours', exact: true }).click();
    } else await always.click();
    await dialog.waitFor({ state: 'hidden' });
    if (action === 'start' || action === 'media') {
      for (const attempt of [1, 2]) {
        if (attempt === 2) {
          await page.reload();
          await page.getByText(/Vapi · .* micros/).waitFor();
          assert.equal((await counts(page)).mic, 0);
          await live.click();
        }
        const end = controls.getByRole('button', { name: 'End conversation', exact: true });
        await end.waitFor();
        assert.equal((await counts(page)).mic, 1);
        assert.equal((await counts(page)).starts, 1);
        assert.equal(await dialog.count(), 0);
        const camera = page.getByRole('button', {name:'Share camera', exact:true});
        if (action === 'media') await camera.waitFor({timeout:3000});
        assert.equal(await camera.count(), Number(action === 'media'));
        await end.click();
        await controls.waitFor({ state: 'hidden' });
      }
    } else {
      if (action === 'cost') await page.getByText('Vapi · 90s · 300000 micros', { exact: true }).waitFor();
      if (['deny', 'tab', '4h'].includes(action)) await controls.getByRole('button', { name: 'Start conversation', exact: true }).waitFor();
      assert.equal((await counts(page)).mic, 0);
      assert.equal((await counts(page)).starts, 0);
    }
    await finish(view, 'iPhone Talk approval action ' + action);
  }
}

async function liveControlCases() {
  const live = page => page.getByRole('button', { name: 'Live call', exact: true });
  const confirmedEnds = page => page.getByLabel('Confirmed live ends');
  for (const change of ['none', 'cost', 'cancel']) {
    const view = await open('liveControl&allowance&voiceCap=200000', 390, { virtualClock: true, iPhone: true });
    const { page, controls } = view;
    await voice(page, () => { window.voiceFixture.micMode = 'hold'; });
    await live(page).click();
    await wait(page, () => window.voiceFixture.micRequests === 1);
    const original = (await counts(page)).recovery;
    assert.equal(original.localOnly, true);
    const configs = () => voice(page, () => window.voiceFixture.requests.filter(row => row.route === 'voice/config').length);
    const before = await configs();
    await page.clock.fastForward(15000);
    assert.equal((await counts(page)).starts, 0);
    if (change === 'cost') await voice(page, () => { window.voiceFixture.quoteCap = 300000; });
    if (change === 'cancel') await controls.getByRole('button', { name: 'Cancel connection', exact: true }).click();
    await voice(page, () => window.voiceFixture.releaseMic());
    if (change === 'none') {
      await controls.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
      const state = await counts(page);
      assert.equal(state.mic, 1); assert.equal(state.starts, 1); assert.equal(state.joins.length, 1);
      assert.equal(state.recovery.requestId, original.requestId);
      assert.equal(state.recovery.localOnly, undefined);
      assert.equal(await voice(page, () => window.voiceFixture.requests.find(row => row.route === 'voice/start').recovery.localOnly), undefined);
      assert.ok(await configs() > before, 'a delayed grant rechecks the quote');
      await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
      await controls.waitFor({ state: 'hidden' });
    } else {
      await wait(page, () => window.voiceFixture.tracksStopped === 1);
      assert.equal((await counts(page)).starts, 0);
      assert.equal((await counts(page)).active, 0);
      assert.equal((await counts(page)).recovery.localOnly, true);
      if (change === 'cost') await controls.getByRole('button', { name: 'Start conversation', exact: true }).waitFor();
    }
    await finish(view, 'iPhone 15-second permission delay, ' + ({none:'unchanged terms', cost:'higher cost', cancel:'user cancelled'})[change]);
  }
  {
    const view = await open('liveControl&allowance', 390, { virtualClock:true, iPhone:true });
    const { page, controls } = view;
    await voice(page, () => { window.voiceFixture.micMode = 'hold'; });
    await live(page).click();
    await wait(page, () => window.voiceFixture.micRequests === 1);
    await page.clock.fastForward(61000);
    await controls.getByText(/did not finish.*iPhone.*Cupcake/).waitFor();
    await controls.getByRole('button', { name: 'Try live call again', exact: true }).waitFor();
    assert.equal(await controls.getByRole('button', { name: 'Check status now', exact: true }).count(), 0);
    await voice(page, () => { window.voiceFixture.releaseMic(); window.dispatchEvent(new Event('pageshow')); });
    await wait(page, () => window.voiceFixture.tracksStopped === 1);
    assert.equal((await counts(page)).active, 0);
    assert.equal((await counts(page)).starts, 0);
    assert.equal(await voice(page, () => window.voiceFixture.requests.some(row => row.route === 'voice/recover')), false);
    await finish(view, 'iPhone microphone timeout releases late grant and shows retry without a phantom recovery');
  }
  {
    const view = await open('liveControl&allowance', 390, { iPhone: true });
    const { page, controls } = view;
    await voice(page, () => { window.voiceFixture.micMode = 'deny'; });
    await live(page).click();
    await controls.getByText(/On your iPhone.*Cupcake/).waitFor();
    assert.doesNotMatch(await controls.innerText(), /Mac microphone|not found/i);
    const before = await counts(page);
    assert.equal(before.starts, 0);
    assert.equal(before.recovery.localOnly, true);
    await page.reload();
    await page.getByText(/Vapi · .* micros/).waitFor();
    assert.equal((await counts(page)).mic, 0);
    await live(page).click();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    const retried = await counts(page);
    assert.equal(retried.recovery.requestId, before.recovery.requestId);
    assert.equal(retried.starts, 1);
    assert.equal(await voice(page, () => window.voiceFixture.requests.some(row => row.route === 'voice/recover')), false);
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    await finish(view, 'iPhone denial, reload and explicit retry reuse the local ID with no false session lookup');
  }
  {
    const view = await open('liveControl&allowance'), { page, controls } = view;
    await page.getByLabel('Library draft').fill('A draft in the source view.');
    await page.getByRole('button', { name: 'Voice history', exact: true }).click();
    const history = page.getByRole('region', { name: 'Saved voice conversations' });
    await history.getByRole('button', { name: 'Open saved conversation', exact: true }).first().click();
    await history.getByRole('heading', { name: 'Saved conversation' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Start conversation', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await live(page).evaluate(button => button.click());
    assert.equal((await counts(page)).mic, 0);
    assert.equal((await counts(page)).starts, 0);
    await live(page).dblclick();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    assert.equal(await controls.getByRole('region', { name: 'Saved voice conversations' }).count(), 0);
    assert.equal(await controls.getByRole('button', { name: 'Start conversation', exact: true }).count(), 0);
    assert.equal((await counts(page)).starts, 1);
    await page.getByRole('button', { name: 'Voice history', exact: true }).click();
    assert.equal((await counts(page)).active, 1);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    assert.equal(await page.getByLabel('Library draft').inputValue(), 'A draft in the source view.');
    assert.equal(await confirmedEnds(page).textContent(), '0');
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    assert.equal(await confirmedEnds(page).textContent(), '1');
    assert.equal((await counts(page)).active, 0);
    assert.equal(await page.getByLabel('Library draft').inputValue(), 'A draft in the source view.');
    await live(page).click();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    assert.equal((await counts(page)).starts, 2);
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    assert.equal(await confirmedEnds(page).textContent(), '2');
    await finish(view, 'first trusted call starts once in a portal, preserves the source, and returns only after the verified end');
  }
  {
    const view = await open('liveControl&allowance'), { page, controls } = view;
    await voice(page, () => { window.voiceFixture.holdQuote = true; });
    await live(page).click();
    await controls.getByText('Checking your voice allowance…', { exact: true }).waitFor();
    await controls.getByRole('button', { name: 'Cancel start', exact: true }).click();
    await controls.getByText(/Microphone off/).first().waitFor();
    await voice(page, () => { window.voiceFixture.holdQuote = false; window.voiceFixture.releaseQuote(); });
    assert.equal((await counts(page)).mic, 0);
    assert.equal((await counts(page)).starts, 0);
    assert.equal(await confirmedEnds(page).textContent(), '0');
    await finish(view, 'first-use cancellation while the quote is pending never asks for microphone access');
  }
  {
    const view = await open('liveControl&allowance&voiceCap=200000'), { page, controls } = view;
    await page.getByText('Vapi · 60s · 200000 micros', { exact: true }).waitFor();
    await voice(page, () => { window.voiceFixture.quoteCap = 300000; });
    await live(page).click();
    await controls.getByText(/Your voice allowance changed/).waitFor();
    await page.getByText('Vapi · 90s · 300000 micros', { exact: true }).waitFor();
    assert.equal((await counts(page)).mic, 0);
    assert.equal((await counts(page)).starts, 0);
    await live(page).click();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    assert.equal(await voice(page, () => window.voiceFixture.requests.find(row => row.route === 'voice/start').body.max_hold_micros), 300000);
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    await finish(view, 'an increased quote requires another explicit tap and sends the displayed maximum hold');
  }
  {
    const view = await open('liveControl&behavior=notDispatched'), { page, controls } = view;
    await live(page).click();
    const retry = controls.getByRole('button', { name: 'Try live call again', exact: true });
    await retry.waitFor();
    assert.equal(await confirmedEnds(page).textContent(), '0');
    assert.equal((await counts(page)).starts, 1);
    assert.deepEqual(await voice(page, () => window.voiceFixture.capturedTracks.map(track => track.readyState)), ['ended']);
    assert.equal((await counts(page)).active, 0);
    await retry.click();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    assert.equal((await counts(page)).starts, 2);
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    assert.equal(await confirmedEnds(page).textContent(), '1');
    await finish(view, 'known undispatched call stays in the overlay for explicit manual retry');
  }
  {
    const view = await open('liveControl&allowance&staleLiveQuote'), { page, controls } = view;
    await voice(page, () => window.voiceFixture.switchOwner('B'));
    await page.getByText('Vapi · 180s · 750000 micros', { exact: true }).waitFor();
    await live(page).click();
    assert.equal(await controls.isVisible(), false);
    assert.equal((await counts(page)).mic, 0);
    assert.equal((await counts(page)).starts, 0);
    await finish(view, 'an earlier account’s disclosed quote cannot authorize the new owner’s tap');
  }
  {
    const view = await open('liveControl&allowance'), { page, controls } = view;
    await voice(page, () => { window.voiceFixture.failQuote = true; });
    await live(page).click();
    const retry = controls.getByRole('button', { name: 'Check voice availability', exact: true });
    await retry.waitFor();
    assert.equal(await live(page).isEnabled(), false);
    assert.equal((await counts(page)).mic, 0);
    assert.equal((await counts(page)).starts, 0);
    await voice(page, () => { window.voiceFixture.failQuote = false; });
    await retry.click();
    await live(page).click();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    await finish(view, 'a failed revalidation disables the old price until successful refresh and another tap');
  }
  {
    const view = await open('liveControl'), { page, controls } = view;
    await page.getByRole('button', { name: 'Manual voice', exact: true }).click();
    await start(view);
    await page.getByRole('button', { name: 'Open current call', exact: true }).click();
    await controls.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    assert.equal((await counts(page)).starts, 1);
    assert.equal((await counts(page)).mic, 1);
    await page.getByRole('button', { name: 'Minimize live controls', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    assert.equal((await counts(page)).active, 1);
    await page.getByRole('button', { name: 'Open current call', exact: true }).click();
    assert.equal((await counts(page)).starts, 1);
    assert.equal((await counts(page)).mic, 1);
    await controls.getByRole('button', { name: 'End conversation', exact: true }).click();
    await controls.waitFor({ state: 'hidden' });
    assert.equal(await confirmedEnds(page).textContent(), '1');
    await finish(view, 'the overlay projects an existing manual call and closes on its verified ending');
  }
}
async function savedConversationCases() {
  {
    const view = await open('postCall=late&behavior=emptyResult', 390, { virtualClock: true }), { page, panel } = view;
    await start(view);
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    const note = panel.getByRole('region', { name: 'Post-call note', exact: true });
    await panel.getByText(/still preparing the transcript and post-call details/).waitFor();
    assert.equal(await panel.getByText(/provider-fetched transcript is saved/).count(), 0);
    await panel.getByRole('button', { name: 'View conversation status', exact: true }).click();
    await note.getByText(/waiting for the voice service/i).waitFor();
    await wait(page, () => document.activeElement?.textContent === 'Saved conversation');
    assert.equal(await note.getByText(/marked reviewed/).count(), 0);
    await page.clock.fastForward(5500);
    await note.getByText('6 missed calls marked reviewed after the conversation.', { exact: true }).waitFor();
    assert.deepEqual(await reviewRequests(page), []);
    assert.deepEqual(await voice(page, () => window.voiceFixture.voiceAppMessages), []);
    assert.equal((await counts(page)).starts, 1);
    await finish(view, 'late verified speech updates the saved note after a read-only refresh');
  }
  for (const width of [320, 1280]) {
    const view = await open('postCall=auto&allowance', width), { page, panel } = view;
    await start(view);
    await voice(page, () => {
      window.voiceFixture.endMessages = Array.from({ length: 30 }, (_, index) =>
        ({ role: 'user', message: `Distinct current conversation line ${index}.` }));
    });
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await panel.getByText(/^You ended the conversation\. The provider-fetched transcript is saved/).waitFor();
    const latest = panel.getByRole('button', { name: 'View this conversation', exact: true });
    const saved = panel.getByRole('article', { name: 'Saved conversation', exact: true });
    const heading = saved.getByRole('heading', { name: 'Saved conversation', exact: true });
    const history = panel.getByRole('region', { name: 'Saved voice conversations', exact: true });
    const before = await counts(page);
    const requests = await voice(page, () => window.voiceFixture.requests.filter(row => row.route === 'voice/status').length);
    assert.ok((await latest.boundingBox()).height >= 44);
    if (width === 1280) await latest.press('Enter');
    else await latest.click();
    await wait(page, () => document.activeElement?.textContent === 'Saved conversation');
    const note = saved.getByRole('region', { name: 'Post-call note', exact: true });
    await note.getByText('Remind me to check the fictional plan on Monday.', { exact: true }).waitFor();
    assert.match(await saved.innerText(), /Distinct current conversation line 0/);
    assert.doesNotMatch(await saved.innerText(), /Owned saved estimate/);
    for (const item of [heading, note.getByRole('heading', { name: 'Post-call note', exact: true })]) {
      const box = await item.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 844, `the title and note are visible after one tap at ${width}px: ${JSON.stringify(box)}`);
    }
    assert.equal(await voice(page, () => window.voiceFixture.requests.filter(row => row.route === 'voice/status').length), requests);
    await saved.getByRole('button', { name: 'Close conversation', exact: true }).click();
    await wait(page, () => document.activeElement?.textContent === 'View this conversation');
    await saved.waitFor({ state: 'hidden' });
    const older = history.getByRole('button', { name: 'Open saved conversation', exact: true }).last();
    await older.click();
    await saved.getByText('Owned saved estimate.', { exact: false }).waitFor();
    await wait(page, () => document.activeElement?.textContent === 'Saved conversation');
    assert.equal(await note.count(), 0);
    assert.equal(await panel.getByRole('article', { name: 'Saved conversation', exact: true }).count(), 1);
    await saved.getByRole('button', { name: 'Close conversation', exact: true }).click();
    assert.equal(await older.evaluate(button => document.activeElement === button), true);
    await latest.click();
    await note.getByText('Remind me to check the fictional plan on Monday.', { exact: true }).waitFor();
    assert.deepEqual(await counts(page), before, 'opening and closing either conversation leaves capture and starts unchanged');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await finish(view, `one tap opens the exact conversation and its notes at ${width}px, and older history receives focus`);
  }
  {
    const view = await open('behavior=emptyResult'), { page, panel } = view;
    await voice(page, () => { window.voiceFixture.holdLeave = true; }); await start(view);
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await panel.getByText(/No speech transcript was returned/).waitFor();
    assert.equal(await panel.getByText(/provider-fetched transcript is saved/).count(), 0);
    assert.equal(await panel.getByText(/Provider-fetched speech-to-text estimate/).count(), 0);
    assert.equal(await panel.getByRole('button', { name: /View (this conversation|conversation status)/ }).count(), 0);
    assert.equal((await counts(page)).active, 0);
    await wait(page, () => window.voiceFixture.destroys >= 1);
    assert.equal((await counts(page)).recovery, null);
    await finish(view, 'empty artifact makes no saved speech claim; hung leave still destroys transport');
  }
}

async function fullVoiceSuite() {
  {
    const view = await open(), { page, panel } = view;
    await start(view);
    await promptReview(page);
    assert.deepEqual((await reviewRequests(page)).map(row => row.body.action), ['missed_call_review_list']);
    await callReview(page).getByRole('button', { name: 'Mark 6 reviewed', exact: true }).evaluate(button => { button.click(); button.click(); });
    await callReview(page).getByText(/^6 missed calls marked reviewed/).waitFor();
    let requests = await reviewRequests(page);
    assert.deepEqual(requests.map(row => row.body.action), ['missed_call_review_list', 'missed_call_review_mark_all', 'missed_call_review_list']);
    assert.equal(requests[1].body.confirmed, true);
    assert.equal(requests[1].body.ids.length, 6);
    assert.equal(requests[1].owner, 'acc_voice_a');
    const sent = await voice(page, () => window.voiceFixture.voiceAppMessages);
    assert.deepEqual(sent.map(raw => JSON.parse(raw)), [{ type: 'add-message', triggerResponseEnabled: true, message: {
      role: 'system', content: 'Cupcake app receipt: missed_call_review_mark_all; newlyMarked=6; currentPendingCount=0',
    } }]);
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await restart(panel).waitFor();
    await page.reload();
    await callReview(page).getByText(/^6 missed calls marked reviewed/).waitFor();
    requests = await reviewRequests(page);
    assert.equal(requests.length, 0, 'reload restores only the app receipt');
    const reviewed = callReview(page).getByRole('link', { name: 'Open Reviewed', exact: true });
    assert.equal(await reviewed.getAttribute('href'), '/cupcake/account?tab=library&view=calls&callFilter=missed&callReview=reviewed');
    await reviewed.click();
    const library = page.getByRole('region', { name: 'Missed call review', exact: true });
    await library.locator('details[open] > summary').filter({ hasText: /^Reviewed \(6\)$/ }).waitFor();
    assert.equal(await library.getByRole('button', { name: 'Reopen', exact: true }).count(), 6);
    await finish(view, 'in-call tap verifies six untouched originals, requests one spoken receipt, and opens Reviewed after reload');
  }
  {
    const view = await open(), { page, panel } = view;
    await start(view);
    for (const [text, role, transcriptType] of [
      ['Archive my six missed calls', 'assistant', 'final'],
      ['Archive my six missed calls', 'user', 'partial'],
      ['She said she archived the missed calls.', 'user', 'final'],
      ['Can you archive calls in this app?', 'user', 'final'],
      ['Archive the sixth missed call.', 'user', 'final'],
      ['Do not archive my six missed calls.', 'user', 'final'],
    ]) {
      await page.evaluate(args => window.voiceFixture.utterance(...args), [text, role, transcriptType]);
      assert.equal(await callReview(page).count(), 0, text);
    }
    assert.deepEqual(await reviewRequests(page), []);
    await promptReview(page, 'Can you archive those missed calls?');
    await voice(page, () => window.voiceFixture.utterance("Wait, don't mark those yet."));
    await callReview(page).waitFor({state:'hidden'});
    await voice(page, () => { window.voiceFixture.endMessages = [
      {role:'user', message:'Can you archive those missed calls?'},
      {role:'user', message:"Wait, don't mark those yet."},
    ]; });
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await restart(panel).waitFor();
    assert.equal(await callReview(page).count(), 0);
    assert.ok((await reviewRequests(page)).every(row => row.body.action === 'missed_call_review_list'));
    await finish(view, 'assistant echoes, partial speech, discussion, ordinals, negation, and cancellation cannot confirm a review');
  }
  {
    const view = await open('behavior=deadline', 390, { virtualClock: true }), { page, panel } = view;
    await voice(page, () => { window.voiceFixture.endMessages = [{role:'user', message:'Archive the six missed calls.'}]; });
    await start(view);
    assert.equal(await callReview(page).count(), 0);
    await page.clock.fastForward(1400);
    await restart(panel).waitFor();
    await callReview(page).getByRole('button', { name: 'Mark 6 reviewed', exact: true }).click();
    await callReview(page).getByText(/^6 missed calls marked reviewed/).waitFor();
    assert.deepEqual(await voice(page, () => window.voiceFixture.voiceAppMessages), []);
    await finish(view, 'provider-fetched user speech offers confirmation after expiry without sending a voice receipt to an ended call');
  }
  {
    const view = await open(), { page } = view;
    await start(view); await promptReview(page);
    await voice(page, () => window.voiceFixture.addPendingCall());
    await callReview(page).getByRole('button', { name: 'Mark 6 reviewed', exact: true }).click();
    await callReview(page).getByRole('button', { name: 'Mark 7 reviewed', exact: true }).waitFor();
    assert.equal((await reviewRequests(page)).filter(row => row.body.confirmed).length, 1);
    assert.deepEqual(await voice(page, () => window.voiceFixture.voiceAppMessages), []);
    await callReview(page).getByRole('button', { name: 'Dismiss', exact: true }).click();
    await callReview(page).waitFor({ state: 'hidden' });
    await finish(view, 'a concurrent change requires a fresh explicit confirmation; Dismiss makes no additional write');
  }
  for (const mode of ['fail', 'loseReply', 'readFails', 'holdReply']) {
    const view = await open(), { page } = view;
    await start(view); await promptReview(page);
    await page.evaluate(value => { window.voiceFixture.reviewMode = value; }, mode);
    await callReview(page).getByRole('button', { name: 'Mark 6 reviewed', exact: true }).click();
    if (mode === 'holdReply') {
      await wait(page, () => window.voiceFixture.reviewHeld);
      await voice(page, () => window.voiceFixture.switchOwner('B'));
      await voice(page, () => window.voiceFixture.releaseReview());
      await callReview(page).waitFor({state:'hidden'});
      assert.deepEqual(await voice(page, () => window.voiceFixture.voiceAppMessages), []);
    } else {
      const retry = callReview(page).getByRole('button', { name: mode === 'readFails' ? 'Check reviewed list' : 'Retry same confirmation', exact: true });
      await retry.waitFor();
      assert.equal(await callReview(page).getByText(/^6 missed calls marked reviewed/).count(), 0);
      assert.deepEqual(await voice(page, () => window.voiceFixture.voiceAppMessages), []);
      if (mode !== 'fail') {
        await voice(page, () => { window.voiceFixture.reviewMode = 'normal'; });
        await retry.click();
        await callReview(page).getByText(/^6 missed calls marked reviewed/).waitFor();
        const writes = (await reviewRequests(page)).filter(row => row.body.confirmed);
        assert.equal(writes.length, mode === 'readFails' ? 1 : 2);
        if (writes.length === 2) assert.deepEqual(writes[0].body, writes[1].body);
        assert.equal((await voice(page, () => window.voiceFixture.voiceAppMessages)).length, 1);
      }
    }
    await finish(view, 'verified receipt fences ' + mode);
  }
  {
    const view = await open(), { page } = view;
    await start(view); await promptReview(page);
    await voice(page, () => { window.voiceFixture.failVoiceDelivery = true; });
    await callReview(page).getByRole('button', { name: 'Mark 6 reviewed', exact: true }).click();
    await callReview(page).getByText(/^6 missed calls marked reviewed/).waitFor();
    assert.equal(await callReview(page).getByRole('button', { name: 'Retry same confirmation', exact: true }).count(), 0);
    assert.equal((await reviewRequests(page)).filter(row => row.body.confirmed).length, 1);
    assert.deepEqual(await voice(page, () => window.voiceFixture.voiceAppMessages), []);
    await finish(view, 'voice delivery failure leaves the already verified receipt available');
  }
  for (const mode of ['live', 'auto', 'pending', 'failed', 'cancelled', 'already', 'unverified']) {
    const view = await open('postCall=' + mode + (mode === 'auto' ? '&allowance' : '')), { page, panel } = view;
    const note = panel.getByRole('region', { name: 'Post-call note', exact: true });
    await start(view);
    if (mode === 'live') {
      await promptReview(page, 'Archive the six missed calls');
      await callReview(page).getByRole('button', { name: 'Mark 6 reviewed', exact: true }).click();
      await callReview(page).getByText(/^6 missed calls marked reviewed/).waitFor();
    }
    await page.evaluate(value => {
      const lines = [{role:'user', message:'Archive the six missed calls.'}];
      if (value === 'auto') lines.push({role:'user', message:'Yes, archive all six missed calls.'});
      if (value === 'cancelled') lines.push({role:'user', message:'Never mind.'});
      window.voiceFixture.endMessages = lines;
    }, mode);
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    if (mode === 'unverified') {
      await note.getByText(/could not verify this call’s speech/).waitFor();
      assert.equal(await callReview(page).count(), 0);
      assert.deepEqual(await reviewRequests(page), []);
      await finish(view, 'unverified post-call speech cannot create a pending review');
      continue;
    }
    await note.getByText('A short saved note from this fictional conversation.', {exact:true}).waitFor();
    assert.equal(await note.getByText('A short saved note from this fictional conversation.', {exact:true}).count(), 1);
    assert.equal(await note.getByRole('listitem').getByText('Remind me to check the fictional plan on Monday.', {exact:true}).count(), 1);
    const meal = note.getByRole('region', {name:'Meal suggestions'});
    await meal.getByText('Fictional breakfast', {exact:true}).waitFor();
    await meal.getByText(/Saving the conversation doesn’t log food/).waitFor();
    assert.equal(await meal.getByRole('link', {name:'Review food from this call'}).getAttribute('href'), '#voice-suggested-updates');
    if (mode === 'pending') {
      await note.getByText(/waiting for confirmation/).waitFor();
      assert.ok((await reviewRequests(page)).every(row => !row.body.confirmed));
      await callReview(page).getByRole('button', { name: 'Dismiss', exact: true }).click();
      await callReview(page).waitFor({state:'hidden'});
      await note.getByRole('button', { name: 'Show confirmation', exact: true }).click();
      await wait(page, () => document.activeElement?.id === 'voice-missed-call-review');
      await callReview(page).getByRole('button', { name: 'Mark 6 reviewed', exact: true }).click();
      await note.getByText('6 missed calls marked reviewed after the conversation.', {exact:true}).waitFor();
    } else if (mode === 'live' || mode === 'auto') {
      const timing = mode === 'live' ? 'during' : 'after';
      const outcome = '6 missed calls marked reviewed ' + timing + ' the conversation.';
      await note.getByText(outcome, { exact:true }).waitFor();
      await note.getByRole('link', { name: 'Open Reviewed', exact: true }).waitFor();
      if (mode === 'auto') await panel.getByText(/Up to 24 minutes 57 seconds with your current allowance/).waitFor();
      await page.reload();
      await panel.getByRole('button', { name: 'Open saved conversation', exact: true }).last().click();
      await note.getByText(outcome, { exact:true }).waitFor();
      assert.ok((await reviewRequests(page)).every(row => !row.body.confirmed));
    } else {
      const outcome = mode === 'failed' ? /could not confirm missed-call review/
        : mode === 'cancelled' ? /review was cancelled/ : /already reviewed when the app checked/;
      await note.getByText(outcome).waitFor();
      assert.equal(await callReview(page).count(), 0);
      assert.ok((await reviewRequests(page)).every(row => !row.body.confirmed));
    }
    if (mode === 'pending') {
      const write = (await reviewRequests(page)).find(row => row.body.confirmed);
      assert.equal(write.body.voiceSessionId, '20000000-0000-4000-8000-000000000002');
      assert.equal(write.body.requestId, '50000000-0000-4000-8000-000000000005');
      assert.equal(write.body.ids.length, 6);
    }
    if (mode !== 'live') assert.deepEqual(await voice(page, () => window.voiceFixture.voiceAppMessages), []);
    await finish(view, 'saved voice note and authoritative action history survives ' + mode);
  }
  // Availability off still exposes only owned ended history; opening/refreshing
  // and switching modes never capture audio or dispatch a paid request.
  for (const theme of ['caribbean', 'rose']) for (const width of [320, 390, 1280]) {
    const view = await open('off&theme=' + theme, width), { page, panel } = view;
    assert.equal(await panel.getByRole('button', { name: 'Start conversation', exact: true }).isDisabled(), true);
    await panel.getByRole('button', { name: 'Open saved conversation', exact: true }).click();
    await panel.getByText('Owned saved estimate.', { exact: false }).waitFor();
    await panel.getByText(/Provider-fetched speech-to-text estimate/).waitFor();
    assert.equal(await panel.getByRole('link', { name: 'View source transcript', exact: true }).first().getAttribute('href'), '/cupcake/account?tab=library&document=doc_' + 'a'.repeat(32));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, theme + '/' + width + ' fits viewport');
    await page.getByRole('button', { name: 'Record preview', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Start microphone recording', exact: true }).isEnabled(), true);
    assert.equal(await page.locator('.cc-meeting-capture').isEnabled(), true);
    assert.equal(await page.locator('input[type=file][accept^="audio/"]').isEnabled(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal((await counts(page)).mic, 0); assert.equal((await counts(page)).starts, 0);
    assert.equal((await counts(page)).joins.length, 0);
    assert.ok((await voice(page, () => window.voiceFixture.requests.filter(row => row.route.startsWith('voice/')).map(row => row.route))).every(route => ['voice/config', 'voice/list', 'voice/status'].includes(route)));
    await finish(view, `off/history + preserved Record/import ${theme} ${width}`);
  }
  {
    const view = await open(), { page, panel } = view;
    await voice(page, () => { window.voiceFixture.micMode = 'deny'; });
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).click();
    await panel.getByText(/Microphone is blocked/).waitFor();
    const state = await counts(page); assert.equal(state.starts, 0); assert.equal(state.joins.length, 0); assert.equal(state.active, 0);
    assert.match(state.recovery.requestId, /^[a-f0-9-]{36}$/);
    assert.equal(await voice(page, () => window.voiceFixture.micRecovery[0].requestId), state.recovery.requestId, 'UUID persisted before permission');
    assert.equal(await voice(page, () => localStorage.getItem('live-voice-v1')), null, 'recovery is account namespaced');
    assert.equal(await voice(page, () => window.voiceFixture.namespace()), 'cupcake-account-v1:acc_voice_a:');
    await finish(view, 'durable account UUID before denied microphone; no paid request');
  }
  {
    const view = await open(), { page, panel } = view;
    await voice(page, () => { window.voiceFixture.micMode = 'hold'; });
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).click();
    await wait(page, () => window.voiceFixture.micRequests === 1);
    await panel.getByRole('button', { name: 'Cancel connection', exact: true }).click();
    await voice(page, () => window.voiceFixture.releaseMic());
    await wait(page, () => window.voiceFixture.tracksStopped === 1);
    const state = await counts(page); assert.equal(state.starts, 0); assert.equal(state.active, 0); assert.equal(state.joins.length, 0);
    await finish(view, 'cancel permission; late microphone stream stopped');
  }
  {
    const view = await open(), { page, panel } = view;
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).evaluate(button => { button.click(); button.click(); });
    await panel.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    let state = await counts(page); assert.equal(state.starts, 1); assert.equal(state.mic, 1); assert.equal(state.joins.length, 1); assert.equal(state.active, 1);
    assert.equal(await voice(page, () => window.voiceFixture.micRecovery[0].requestId), state.recovery.requestId);
    assert.equal(await voice(page, () => window.voiceFixture.requests.find(row => row.route === 'voice/start').recovery.requestId), state.recovery.requestId);
    await voice(page, () => window.voiceFixture.emit('Temporary streamed words.'));
    await panel.getByRole('heading', { name: 'Live captions · provisional', exact: true }).waitFor();
    await panel.getByText(/not your saved transcript/).waitFor();
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await panel.getByText('Owned saved estimate.', { exact: false }).waitFor();
    await panel.getByText(/^You ended the conversation\./).waitFor();
    assert.equal(await panel.getByText(/reached its time limit/).count(), 0);
    assert.equal(await restart(panel).isEnabled(), true);
    await panel.getByText(/Provider-fetched speech-to-text estimate/).waitFor();
    assert.equal(await panel.getByText('Temporary streamed words.', { exact: true }).count(), 0);
    state = await counts(page); assert.equal(state.active, 0); assert.equal(state.recovery, null); assert.equal(state.starts, 1);
    await wait(page, () => window.voiceFixture.destroys >= 1);
    await finish(view, 'one explicit start; provisional captions separate from authenticated saved estimate');
  }
  {
    const view = await open('behavior=lostStart'), { page } = view; let panel = view.panel;
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).click();
    await panel.getByText(/request may have started/).waitFor();
    const before = await counts(page); assert.equal(before.starts, 1); assert.equal(before.joins.length, 0); assert.equal(before.active, 0);
    await page.reload(); panel = page.getByRole('region', { name: 'Account live voice', exact: true });
    await panel.getByRole('button', { name: 'Resume same conversation', exact: true }).waitFor();
    let state = await counts(page); assert.equal(state.mic, 0); assert.equal(state.starts, 0); assert.equal(state.joins.length, 0); assert.equal(state.recovery.requestId, before.recovery.requestId);
    assert.ok((await voice(page, () => window.voiceFixture.requests.filter(row => row.route === 'voice/recover'))).every(row => row.body.request_id === before.recovery.requestId));
    await panel.getByRole('button', { name: 'Resume same conversation', exact: true }).click();
    await panel.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    state = await counts(page); assert.equal(state.starts, 0); assert.deepEqual(state.joins, ['https://vapi.daily.co/synthetic-room']); assert.equal(state.recovery.requestId, before.recovery.requestId);
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await wait(page, () => window.voiceFixture.activeTracks === 0 && window.voiceFixture.recovery() === null);
    await finish(view, 'lost response reload only recovers; explicit Resume reuses UUID and room');
  }
  {
    const view = await open('unknown'), { page, panel } = view;
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).waitFor();
    const old = await counts(page); assert.equal(old.starts, 0); assert.equal(old.mic, 0);
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).click();
    await panel.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    const state = await counts(page); assert.equal(state.starts, 1); assert.equal(state.recovery.requestId, old.recovery.requestId);
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await wait(page, () => window.voiceFixture.activeTracks === 0);
    await finish(view, 'unknown recovery requires explicit same UUID start');
  }
  for (const phase of ['start', 'join']) {
    const view = await open(phase === 'start' ? 'behavior=holdStart' : ''), { page, panel } = view;
    if (phase === 'join') await voice(page, () => { window.voiceFixture.holdJoin = true; });
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).click();
    await wait(page, phase === 'start' ? () => window.voiceFixture.held : () => window.voiceFixture.joins.length === 1);
    await panel.getByRole('button', { name: 'Cancel connection', exact: true }).click();
    assert.equal((await counts(page)).active, 0, 'local capture closes before server reply');
    await voice(page, () => { window.voiceFixture.release(); window.voiceFixture.releaseJoin(); });
    await wait(page, () => window.voiceFixture.requests.some(row => row.route === 'voice/end'));
    await wait(page, () => window.voiceFixture.recovery() === null);
    assert.equal((await counts(page)).starts, 1);
    if (phase === 'start') assert.equal((await counts(page)).joins.length, 0); else await wait(page, () => window.voiceFixture.destroys >= 1);
    await finish(view, `cancel pending ${phase}; late result cleaned without replay`);
  }
  for (const behavior of ['badRoom', 'wrongEcho']) {
    const view = await open('behavior=' + behavior), { page, panel } = view;
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).click();
    await wait(page, () => window.voiceFixture.requests.some(row => row.route === 'voice/start'));
    await wait(page, () => window.voiceFixture.activeTracks === 0);
    const state = await voice(page, () => ({ joins: window.voiceFixture.joins.length, starts: window.voiceFixture.requests.filter(row => row.route === 'voice/start').length, held: localStorage.getItem('cupcake-account-v1:acc_voice_a:live-voice-v1') }));
    assert.equal(state.joins, 0); assert.equal(state.starts, 1); assert.ok(state.held);
    await finish(view, behavior + ' discards response and never joins');
  }
  {
    const view = await open('behavior=holdStart'), { page, panel } = view;
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).click(); await wait(page, () => window.voiceFixture.held);
    await voice(page, () => window.voiceFixture.switchOwner('B'));
    assert.equal((await counts(page)).active, 0);
    await voice(page, () => window.voiceFixture.release());
    await page.getByRole('heading', { name: 'Live voice with Cupcake', exact: true }).waitFor();
    await wait(page, () => window.voiceFixture.requests.some(row => row.route === 'voice/config' && row.owner === 'acc_voice_b'));
    assert.equal((await counts(page)).joins.length, 0); assert.equal((await counts(page)).recovery, null);
    assert.ok(await voice(page, () => localStorage.getItem('cupcake-account-v1:acc_voice_a:live-voice-v1')));
    assert.equal(await panel.getByText('Owned saved estimate.', { exact: false }).count(), 0);
    await finish(view, 'account switch stops microphone; old start discarded and recovery stays in old namespace');
  }
  {
    const view = await open('behavior=endUncertain'), { page, panel } = view; await start(view);
    const id = (await counts(page)).recovery.requestId;
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await panel.getByText(/Wrapping up the conversation/).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'View this conversation', exact: true }).count(), 0);
    let state = await counts(page); assert.equal(state.active, 0); assert.equal(state.recovery.requestId, id);
    assert.equal(await panel.getByText(/^Conversation ended\./).count(), 0);
    assert.equal(await panel.getByRole('button', { name: 'Start conversation', exact: true }).count(), 0);
    await panel.getByRole('button', { name: 'Check status now', exact: true }).click();
    await panel.getByText(/Wrapping up the conversation/).waitFor(); state = await counts(page); assert.equal(state.recovery.requestId, id); assert.equal(state.starts, 1);
    // One tap recovers: it waits for the server to confirm the old call ended, then starts.
    await panel.getByRole('button', { name: 'Start new conversation', exact: true }).click();
    await panel.getByRole('button', { name: 'Starting after the last one closes…', exact: true }).waitFor();
    await page.waitForTimeout(2500); state = await counts(page); assert.equal(state.starts, 1, 'never starts while the old call is unconfirmed'); assert.equal(state.mic, 1);
    await voice(page, () => window.voiceFixture.confirmEnd());
    await wait(page, () => window.voiceFixture.requests.filter(row => row.route === 'voice/start').length === 2 && window.voiceFixture.joins.length === 2);
    assert.notEqual((await counts(page)).recovery.requestId, id, 'new conversation uses a new request id');
    await finish(view, 'uncertain end keeps recovery; one tap starts again only after the server confirms the end');
  }
  {
    const view = await open('behavior=slowEnd'), { page, panel } = view; await start(view);
    await panel.getByRole('button', { name: 'End conversation', exact: true }).click();
    await panel.getByText(/Wrapping up the conversation/).waitFor();
    assert.equal((await counts(page)).active, 0, 'microphone off at once');
    await panel.getByText('Owned saved estimate.', { exact: false }).waitFor({ timeout: 20000 });
    await restart(panel).waitFor();
    assert.equal((await counts(page)).recovery, null);
    await finish(view, 'slow server end resolves by itself without a tap');
  }
  for (const how of ['status', 'left']) {
    const view = await open(), { page, panel } = view; await start(view);
    if (how === 'status') await voice(page, () => window.voiceFixture.remote('app-message', { data: { type: 'status-update', status: 'ended', endedReason: 'call.in-progress.error-assistant-did-not-receive-customer-audio' } }));
    else await voice(page, () => window.voiceFixture.remote('participant-left', { participant: { local: false } }));
    await wait(page, () => window.voiceFixture.activeTracks === 0 && window.voiceFixture.requests.some(row => row.route === 'voice/end'));
    await restart(panel).waitFor();
    if (how === 'status') await panel.getByText(/could not hear your microphone/).waitFor();
    await finish(view, `provider ending the call (${how}) stops the microphone and closes it`);
  }
  {
    const view = await open('minute', 320, { virtualClock: true }), { page, panel } = view;
    await voice(page, () => { window.voiceFixture.holdJoin = true; });
    await panel.getByRole('button', { name: 'Start conversation', exact: true }).click();
    await wait(page, () => window.voiceFixture.joins.length === 1);
    const facts = panel.getByText(/Up to 60 seconds per conversation/);
    assert.match(await facts.innerText(), /reserves \$0\.20/);
    await panel.getByRole('button', { name: 'Cancel connection' }).waitFor();
    assert.equal(await page.locator('.cc-live-bar').count(), 0, 'the account Talk panel has its own non-overlapping controls');
    assert.equal(await facts.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }), true, 'pricing and context remain unobstructed at 320px during connection');
    await page.clock.fastForward(20_000);
    assert.equal((await counts(page)).active, 1, 'the pending join keeps its microphone after 20 seconds');
    await page.clock.fastForward(16_000);
    await panel.getByText(/did not open in time/).waitFor();
    await wait(page, () => window.voiceFixture.activeTracks === 0 && window.voiceFixture.requests.some(row => row.route === 'voice/end'));
    await restart(panel).waitFor();
    await finish(view, 'a join that never opens times out and closes the call');
  }
  {
    const view = await open('allowance'), { page, panel } = view;
    await page.clock.install();
    await panel.getByText(/temporarily holds up to \$5\.00/).waitFor();
    await panel.getByText(/hold also limits other AI features/).waitFor();
    await start(view);
    const paid = await voice(page, () => window.voiceFixture.requests.find(row => row.route === 'voice/start').body);
    assert.equal(paid.max_hold_micros, 5000000);
    await panel.getByText(/\$5\.00 is held from your shared AI allowance/).waitFor();
    await page.clock.fastForward(75000);
    assert.equal(await panel.getByRole('timer').count(), 0);
    assert.equal((await counts(page)).active, 1);
    assert.equal((await counts(page)).starts, 1);
    await panel.getByRole('button', { name: 'End conversation' }).click();
    await panel.getByText(/^You ended the conversation\./).waitFor();
    await panel.getByText(/24 minutes 57 seconds.*\$4\.99/).waitFor();
    assert.equal((await counts(page)).active, 0);
    assert.equal((await counts(page)).starts, 1);
    await finish(view, 'allowance-backed voice passes one minute, sends only the shown hold, and requotes after hangup');
  }
  for (const [endedReason, notice] of [
    ['silence-timed-out', /ended after a pause with no speech/],
    ['exceeded-max-duration', /reached the safety limit set by your available AI allowance/],
  ]) {
    const view = await open('allowance'), { page, panel } = view;
    await start(view);
    await page.evaluate(reason => window.voiceFixture.remote('app-message', { data: { type: 'status-update', status: 'ended', endedReason: reason } }), endedReason);
    await panel.getByText(notice).waitFor();
    assert.equal((await counts(page)).active, 0);
    assert.equal((await counts(page)).starts, 1);
    await finish(view, `allowance-backed provider end ${endedReason} is explained without a new call`);
  }
  {
    const view = await open('allowance=empty'), { page, panel } = view;
    assert.equal(await panel.getByRole('button', { name: 'Start conversation', exact: true }).isDisabled(), true);
    await panel.getByRole('button', { name: 'Check allowance' }).click();
    assert.equal((await counts(page)).mic, 0);
    assert.equal((await counts(page)).starts, 0);
    await finish(view, 'insufficient allowance is visible before microphone permission');
  }
  {
    const view = await open(), { page, panel } = view; await start(view);
    await voice(page, () => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    assert.equal((await counts(page)).active, 0, 'simulated pagehide immediately stops capture');
    await wait(page, () => window.voiceFixture.requests.some(row => row.route === 'voice/end'));
    await voice(page, () => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await panel.getByText('Owned saved estimate.', { exact: false }).waitFor();
    const state = await counts(page); assert.equal(state.starts, 1); assert.equal(state.mic, 1); assert.equal(state.joins.length, 1); assert.equal(state.active, 0);
    assert.ok(await voice(page, () => window.voiceFixture.requests.some(row => row.route === 'voice/status')));
    await finish(view, 'simulated pagehide stops audio; pageshow checks status without capture or replay');
  }
  {
    const view = await open('behavior=deadline'), { page, panel } = view; await start(view);
    await wait(page, () => window.voiceFixture.activeTracks === 0 && window.voiceFixture.requests.some(row => row.route === 'voice/end'));
    await panel.getByText('Owned saved estimate.', { exact: false }).waitFor();
    await panel.getByText(/^This conversation reached its time limit\./).waitFor();
    assert.equal((await counts(page)).starts, 1); await finish(view, 'server hard deadline stops local capture and confirms end');
  }
  {
    const view = await open('minute&behavior=slowEnd'), { page, panel } = view;
    await page.clock.install();
    await start(view);
    const timer = panel.getByRole('timer', { name: 'Conversation time remaining' });
    await timer.waitFor();
    assert.match(await timer.innerText(), /^(1:00|0:59) left$/);
    assert.equal(await panel.getByText('Wrapping up soon', { exact: true }).count(), 0);
    await page.clock.fastForward(46000);
    await panel.getByText('Wrapping up soon', { exact: true }).waitFor();
    assert.match(await timer.innerText(), /^0:1[2345] left$/);
    await page.clock.fastForward(15000);
    await panel.getByText(/^Time is up\. Microphone off/).waitFor();
    assert.equal((await counts(page)).active, 0);
    assert.equal((await counts(page)).starts, 1);
    assert.equal(await restart(panel).count(), 0);
    await voice(page, () => window.voiceFixture.confirmEnd());
    await panel.getByRole('button', { name: 'Check status now' }).click();
    await panel.getByText(/^This conversation reached its time limit\./).waitFor();
    await panel.getByText(/To pick up a topic, mention it again/).waitFor();
    assert.equal((await counts(page)).starts, 1, 'settlement does not start another call');
    await restart(panel).click();
    await panel.getByRole('button', { name: 'End conversation', exact: true }).waitFor();
    assert.equal((await counts(page)).starts, 2);
    assert.equal(await panel.getByText(/reached its time limit/).count(), 0);
    await finish(view, 'one-minute countdown, late cue, timeout survives settlement and restart is explicit');
  }
  {
    const view = await open('minute'), { page, panel } = view;
    await start(view);
    await voice(page, () => window.voiceFixture.remote('app-message', { data: { type: 'status-update', status: 'ended', endedReason: 'exceeded-max-duration' } }));
    await panel.getByText(/^This conversation reached its time limit\./).waitFor();
    await restart(panel).waitFor();
    assert.equal((await counts(page)).starts, 1);
    await finish(view, 'provider duration signal identifies a limit before the browser countdown completes');
  }
  {
    const view = await open(), { page, panel } = view; await start(view);
    await page.getByRole('button', { name: 'Record preview', exact: true }).click();
    await wait(page, () => window.voiceFixture.activeTracks === 0);
    await page.getByRole('button', { name: 'Start microphone recording', exact: true }).waitFor();
    await wait(page, () => window.voiceFixture.requests.some(row => row.route === 'voice/end'));
    await page.getByRole('button', { name: 'Start microphone recording', exact: true }).click();
    await page.getByRole('button', { name: 'Stop recording', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Talk preview', exact: true }).click();
    assert.equal(await restart(panel).isDisabled(), true, 'recording and live voice are mutually exclusive');
    await page.getByRole('button', { name: 'Record preview', exact: true }).click();
    await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await wait(page, () => window.voiceFixture.activeTracks === 0);
    assert.equal((await counts(page)).starts, 1); await finish(view, 'switching stops voice; active recording blocks new voice and preserves recording flow');
  }
}

// Exercise the real per-tab consent dialog, setup controller, media and account
// receipt/readback together. Run with --interview-e2e to turn on the tab guard.
async function interviewSetupCases(){
  for(const path of ['quick','full','corrected','manual','cancel']){
    const view=await open('onboarding&embedded&allowance&voiceCap=1000000&signupCredit=750000',path==='manual'?320:390);
    const {page,panel}=view;
    const getButton=name=>page.getByRole('button',{name,exact:true});
    const heading=name=>page.getByRole('heading',{name,exact:true}).waitFor();
    const consent=page.getByRole('dialog',{name:'Talk and voice setup'});
    if(path!=='quick')await getButton('Full · Up to 14').click();
    await panel.getByText(/one-time credit.*signup day, including Quick/).waitFor();
    await panel.getByText(/up to \$0.25 from your regular AI allowance/).waitFor();
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const begin=panel.getByRole('button',{name:'Start interview'});
    await begin.click();
    await consent.getByRole('button',{name:'Keep off'}).click();
    assert.equal((await counts(page)).mic,0);
    await begin.click();
    await consent.getByRole('button',{name:'Allow for this tab'}).click();
    await consent.waitFor({state:'hidden'});
    assert.equal((await counts(page)).starts,0);
    assert.equal((await counts(page)).mic,0);
    if(path==='cancel'){
      await voice(page,()=>{window.voiceFixture.micMode='hold';});
      await begin.click();
      await wait(page,()=>window.voiceFixture.micRequests===1);
      await getButton('Switch to tapping').click();
      await voice(page,()=>window.voiceFixture.releaseMic());
      await getButton('Log my meals').waitFor();
      assert.equal((await counts(page)).starts,0);
      await finish(view,'tap fallback while microphone permission is pending');
      continue;
    }
    await begin.click();
    await getButton('Repeat the question').waitFor();
    await wait(page,()=>window.voiceFixture.joins.length===1);
    const request=await voice(page,()=>window.voiceFixture.requests.find(r=>r.route==='voice/start').body);
    assert.equal(request.purpose,'intake');
    assert.equal(request.intakeStep,'goal');
    assert.equal(request.max_hold_micros,1000000);
    const turns=[
      ['What’s one thing you want to make easier?','Log my meals'],
      ['What food style works for you?','Balanced'],
      ['Any foods you want me to leave out?','Dairy'],
      ['How should I coach you, gentle, direct or practical?','Direct'],
      ['How old are you?','35'],
      ['How tall are you, in feet and inches or centimeters?','5 ft 11 in'],
      ['How active are you on a typical day?','Lightly active'],
      ['What’s your current weight, in pounds or kilos?','175 pounds'],
      ['Would you like to lose, maintain or gain weight?','Lose'],
      ['What’s your target weight, in pounds or kilos?','165 pounds'],
      ['How many days a week would you like to check in?','5'],
      ['Which meals do you want to track?','Lunch'],
      ['What check-in time works best, morning, midday or evening?','Midday'],
      ['Anything else you’d like to tell me about your routine?','I work nights'],
    ];
    const replies=path==='full'?turns:turns.slice(0,path==='quick'?3:6);
    for(const [i,[question,value]] of replies.entries()){
      await heading(question);
      await page.evaluate(([q,a,proof])=>{
        const f=window.voiceFixture;
        f.endMessages.push({role:'assistant',message:q});
        f.utterance(q,'assistant');
        if (a==='Dairy') {
          for (const item of ['Uh, dairy, and, um,','let’s see, sesame.']){
            f.endMessages.push({role:'user',message:item});
            f.utterance(item);
          }
        } else {
          f.endMessages.push({role:'user',message:proof});
          f.utterance(a);
        }
      },[question,value,i===0&&path==='corrected'?'Move more often':value]);
      if(i===0)await page.locator('.iv-reply').getByText('Log my meals',{exact:true}).waitFor();
      if(i===5)await page.locator('.iv-tall img').waitFor();
    }
    assert.deepEqual(await voice(page,()=>window.voiceFixture.voiceAppMessages),[],'captions must never send a second prompt');
    if(path==='manual'){
      await getButton('Switch to tapping').click();
      await heading(turns[6][0]);
      await getButton('Review or pause').click();
    } else if(path==='corrected') await getButton('End interview').click();
    await heading('Did I get it right?');
    await page.locator('.iv-edit').filter({hasText:'Dairy, Sesame'}).waitFor();
    const proofGoal=path==='corrected'?'Move more often':'Log my meals';
    await page.locator('.iv-edit').filter({hasText:proofGoal}).waitFor();
    if(path==='corrected')await page.getByText(/speech didn’t match/).waitFor();
    assert.equal((await counts(page)).active,0);
    assert.equal(await voice(page,()=>window.voiceFixture.requests.filter(r=>r.body.action==='intake_save').length),0);
    await getButton('Save my preferences').click();
    await wait(page,()=>window.voiceFixture.verified?.status==='complete');
    const {data,session,saved}=await voice(page,()=>{
      const f=window.voiceFixture;
      return {data:f.requests.filter(r=>r.body.action?.startsWith('intake_')).map(r=>r.body),
        session:f.records()[0].session,saved:f.verified};
    });
    assert.deepEqual(data.map(r=>r.action),['intake_save','intake_get']);
    assert.equal(session.state,'ended');
    assert.equal(data[0].voiceSessionId,session.sessionId);
    assert.equal(data[0].confirmed,true);
    assert.equal(saved.answers.goal,proofGoal);
    assert.equal(saved.answers.guided.heightIn,path==='quick'?undefined:71);
    assert.deepEqual(saved.answers.foodsToAvoid,['Dairy','Sesame']);
    await finish(view,'permission → voice interview → '+path+' → reviewed receipt and readback');
  }
}

async function interviewCases() {
  const begin = async ({page,panel})=>{
    await panel.getByRole('button',{name:'Start interview'}).click();
    await wait(page,()=>!!window.voiceFixture.guide);
  };
  {
    const view=await open('embedded&allowance&voiceCap=250000',320), {page,panel}=view;
    await panel.getByText(/Up to 1 minute 15 seconds .*\$0.25/).waitFor();
    assert.equal((await counts(page)).mic,0);
    assert.equal(await panel.getByRole('heading',{name:/Saved voice/}).count(),0);
    await begin(view);
    await panel.getByRole('timer').waitFor();
    const [request,session]=await voice(page,()=>[window.voiceFixture.requests.find(row=>row.route==='voice/start').body,window.voiceFixture.starts[0]]);
    assert.deepEqual(request,{request_id:(await counts(page)).recovery.requestId,purpose:'intake',intakeStep:'diet',max_hold_micros:250000});
    assert.equal(session.maxSeconds,75);
    assert.ok(!session.webCallUrl && !session.callId);
    const {turns,control}=await voice(page,()=>{
      const f=window.voiceFixture;
      const emit=(role,transcript,id)=>f.remote('app-message',{data:{type:'transcript',transcriptType:'final',role,transcript,id}});
      f.utterance('Partial','user','partial');
      emit('assistant','How do you like to eat?','a');
      emit('user','Skip');
      emit('user','Skip');
      emit('assistant','Which foods should I leave out?','b');
      emit('assistant','Which foods should I leave out?','b');
      emit('user','Skip');
      emit('assistant','How should I coach you?','c');
      emit('user','Be direct','d');
      emit('user','Duplicate event with other text','d');
      f.guide('age'); f.guide('untrusted answer',true); f.guide('height',true); f.guide('height',true);
      f.endMessages=[{role:'user',message:'Verified response only'}];
      return {turns:f.turns,control:f.voiceAppMessages.map(s=>JSON.parse(s))};
    });
    assert.deepEqual(turns.filter(x=>x.role==='user').map(x=>x.text),['Skip','Skip','Be direct']);
    assert.equal(turns.length,6);assert.equal(new Set(turns.map(x=>x.id)).size,6);
    assert.ok(turns.every(x=>x.sessionId===session.sessionId));
    assert.deepEqual(control,[{type:'say',message:'How tall are you, in feet and inches or centimeters?',
      endCallAfterSpoken:false,interruptionsEnabled:true,interruptAssistantEnabled:false}]);
    assert.doesNotMatch(JSON.stringify(control),/untrusted|Be direct|Skip/);
    await panel.getByRole('button',{name:'Switch to tapping'}).click();
    await wait(page,()=>window.voiceFixture.reviews.length===1);
    const end=await voice(page,()=>{
      const f=window.voiceFixture;
      f.utterance('Stale reply');
      return {n:f.turns.length,reviews:f.reviews,exits:f.exits};
    });
    assert.equal(end.exits,1);assert.equal(end.n,6);
    assert.equal(end.reviews[0].result.messages[0].message,'Verified response only');
    assert.equal(end.reviews[0].sessionId,session.sessionId);
    assert.equal((await counts(page)).starts,1); assert.equal((await counts(page)).active,0);
    await finish(view,'75s interview uses its own quote, isolates control data, repeats identical answers on separate turns, ends before manual review');
  }
  {
    const view=await open('embedded&allowance',390), {page,panel}=view;
    await panel.getByText(/Up to 5 minutes .*\$1.00/).waitFor();
    await voice(page,()=>{window.voiceFixture.quoteCap=200000;});
    await panel.getByRole('button',{name:'Start interview'}).click();
    await panel.getByText(/Check the updated interview/).waitFor();
    assert.equal((await counts(page)).mic,0);
    await voice(page,()=>{window.voiceFixture.micMode='deny';});
    await panel.getByRole('button',{name:'Start interview'}).click();
    await panel.getByRole('alert').waitFor();
    assert.equal((await counts(page)).starts,0);
    await finish(view,'Fresh interview terms require review before microphone access and denied permission never dispatches');
  }
  for (const [hold,regular] of [[750000,0],[900000,150000],[1000000,250000]]) {
    const view=await open('embedded&allowance&signupCredit=750000&voiceCap='+hold,320), {page,panel}=view;
    await panel.getByText(/75¢ signup credit/).waitFor();
    const shown=await panel.innerText();
    assert.ok(shown.includes('$'+(hold/1000000).toFixed(2)+' total hold'));
    assert.ok(shown.includes(regular ? '$'+(regular/1000000).toFixed(2)+' from your regular AI allowance' : 'covers the full hold'));
    assert.match(shown,/No card charge/);
    assert.doesNotMatch(shown,/of your shared AI allowance/);
    await begin(view);
    const session=await voice(page,()=>window.voiceFixture.starts[0]);
    assert.equal(session.signupCreditMicros,750000);
    const request=await voice(page,()=>window.voiceFixture.requests.find(row=>row.route==='voice/start').body);
    assert.deepEqual(request,{request_id:(await counts(page)).recovery.requestId,purpose:'intake',intakeStep:'diet',max_hold_micros:hold});
    await panel.getByRole('button',{name:'End interview'}).click();
    await wait(page,()=>window.voiceFixture.activeTracks===0);
    await finish(view,'Verified signup credit and regular share with '+hold+' gross micros');
  }
  {
    const view=await open('embedded&allowance&signupCredit=750000'), {page,panel}=view;
    await panel.getByText(/75¢ signup credit/).waitFor();
    await voice(page,()=>{ window.voiceFixture.signupCredit=undefined; });
    await panel.getByRole('button',{name:'Start interview'}).click();
    await panel.getByText(/Check the updated interview/).waitFor();
    await panel.getByText(/Up to 5 minutes .*\$1.00 of your shared AI allowance/).waitFor();
    assert.equal((await counts(page)).mic,0);
    assert.equal((await counts(page)).starts,0);
    await finish(view,'Credit removed with unchanged gross hold and time requires new consent before mic capture');
  }
  for(const changed of [false,true]) {
    const view=await open('embedded&allowance&signupCredit=750000&behavior=lostStart'), {page,panel}=view;
    await panel.getByRole('button',{name:'Start interview'}).click();
    await panel.getByText(/request may have started/).waitFor();
    await panel.getByRole('button',{name:'Check status',exact:true}).click();
    await panel.getByText(/Resuming keeps the original hold/).waitFor();
    if(changed)await voice(page,()=>{
      const f=window.voiceFixture, rows=f.records();
      delete rows[0].session.signupCreditMicros;
      f.persist(rows);
    });
    await panel.getByRole('button',{name:'Resume interview'}).click();
    if(changed){
      await wait(page,()=>window.voiceFixture.records()[0]?.session.state==='ended');
      assert.equal((await counts(page)).joins.length,0);
    }else{
      await panel.getByRole('timer').waitFor();
      await panel.getByRole('button',{name:'End interview'}).click();
      await wait(page,()=>window.voiceFixture.activeTracks===0);
      assert.equal((await counts(page)).joins.length,1);
    }
    assert.equal((await counts(page)).starts,1);
    await finish(view,'Recovering an existing interview '+(changed?'stops on changed credit':'preserves the credit without another start'));
  }
  for(const behavior of ['lostCredit','lowerCredit']){
    const view=await open('embedded&allowance&signupCredit=750000&behavior='+behavior), {page,panel}=view;
    await panel.getByRole('button',{name:'Start interview'}).click();
    await wait(page,()=>window.voiceFixture.records()[0]?.session.state==='ended');
    const state=await counts(page);
    assert.equal(state.active,0); assert.equal(state.starts,1);assert.equal(state.joins.length,0);
    await finish(view,'Missing or reduced credit on reserved interview ends it before joining · '+behavior);
  }
  {
    const view=await open('embedded&allowance&signupCredit=750000&behavior=creditExpired'), {page,panel}=view;
    await panel.getByRole('button',{name:'Start interview'}).click();
    await panel.getByText(/Check the updated interview/).waitFor();
    await panel.getByText(/Up to 1 minute 15 seconds .*\$0.25/).waitFor();
    const state=await counts(page);assert.equal(state.active,0);assert.equal(state.starts,1);assert.equal(state.joins.length,0);
    await begin(view);
    assert.equal((await counts(page)).starts,2);
    assert.equal(await voice(page,()=>window.voiceFixture.starts[0].maxSeconds),75);
    await panel.getByRole('button',{name:'End interview'}).click();
    await finish(view,'Expired credit at dispatch stops capture and requires a new tap on the regular quote');
  }
  for(const query of ['allowance=empty','allowance&behavior=malformedQuote','allowance&signupCredit=750000&voiceCap=740000',
    'allowance&signupCredit=750000&behavior=badCreditHold','allowance&signupCredit=749999']) {
    const view=await open('embedded&'+query), {page,panel}=view;
    await panel.getByRole('button',{name:'Check availability'}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Start interview'}).count(),0);
    await panel.getByRole('button',{name:'Switch to tapping'}).click();
    assert.equal((await counts(page)).mic,0);
    await finish(view,'Unavailable or malformed interview quote blocks capture, keeps tapping available · '+query);
  }
  for(const [cap,seconds] of [[250000,75],[1000000,300]]){
    const view=await open('embedded&allowance&voiceCap='+cap,390,{virtualClock:true}), {page,panel}=view;
    await begin(view);
    await panel.getByRole('timer').waitFor();
    await voice(page,()=>{window.voiceFixture.endMessages=[{role:'user',message:'Only this call'}];});
    await page.clock.fastForward(61000);
    assert.equal((await counts(page)).active,1);
    await page.clock.fastForward((seconds-60)*1000);
    await wait(page,()=>window.voiceFixture.reviews.length===1);
    assert.equal((await counts(page)).active,0);
    assert.equal((await counts(page)).starts,1);
    await finish(view,'Interview outlasts one minute, ends once at the '+seconds+'s quote and never auto-restarts');
  }
  {
    const view=await open('embedded&allowance&behavior=mismatchedCall'), {page,panel}=view;
    await begin(view);
    await voice(page,()=>{const f=window.voiceFixture;f.endMessages=[{role:'user',message:'Other session'}];f.stop();});
    await panel.getByText(/No verified answers yet/).waitFor();
    assert.equal(await voice(page,()=>window.voiceFixture.reviews.length),0);
    await finish(view,'Mismatched provider call cannot feed a setup review');
  }
  {
    const view=await open('embedded&allowance'), {page}=view;
    await begin(view);
    await voice(page,()=>window.voiceFixture.switchOwner('B'));
    await wait(page,()=>window.voiceFixture.activeTracks===0);
    await voice(page,()=>window.voiceFixture.utterance('Incoming late caption'));
    assert.equal(await voice(page,()=>window.voiceFixture.turns.length),0);
    await finish(view,'Identity switch closes the interview and ignores late speech');
  }
  {
    const view=await open('allowance'), {context,page}=view;
    await start(view);
    const second=await context.newPage();
    second.setDefaultTimeout(10000);
    await second.goto(base+'cupcake/account?embedded&allowance');
    await second.getByText(/Another conversation needs attention/).waitFor();
    await wait(second,()=>window.voiceFixture.requests.some(r=>r.route==='voice/recover'));
    await voice(second,()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
    assert.equal(await voice(second,()=>window.voiceFixture.requests.some(r=>r.route==='voice/end')),false);
    await second.close();
    assert.equal(await voice(page,()=>window.voiceFixture.records()[0].session.state),'live');
    await view.panel.getByRole('button',{name:'End conversation',exact:true}).click();
    await wait(page,()=>window.voiceFixture.activeTracks===0);
    await finish(view,'Opening or leaving an interview never ends ordinary Talk in a different tab');
  }
}

try {
  if (liveConsent) await liveConsentCases();
  else if (interviewE2E) await interviewSetupCases();
  else if (!orbOnly && !liveOnly && !process.argv.includes('--saved-only')) await interviewCases();
  if (!liveConsent && !orbOnly && !liveOnly && !interviewOnly) for (const [query, optIn, extra] of [
    ['intake', false, { purpose: 'intake' }],
    ['setup', false, {}],
    ['setup', true, { includeSetup: true }],
  ]) {
    const view = await open(query);
    if (query === 'setup') {
      const checkbox = view.panel.getByRole('checkbox', { name: 'Include my saved goal and coaching style in this call' });
      assert.equal(await checkbox.isChecked(), false);
      if (optIn) await checkbox.check();
    }
    assert.equal((await counts(view.page)).starts, 0);
    await start(view);
    const body = await voice(view.page, () => window.voiceFixture.requests.find(row => row.route === 'voice/start').body);
    const { request_id, ...sent } = body;
    assert.match(request_id, /^[a-f0-9-]{36}$/);
    assert.deepEqual(sent, extra);
    await finish(view, 'Explicit Start with ' + JSON.stringify(extra));
  }
  if (!liveConsent && !orbOnly && !liveOnly && !interviewOnly) await savedConversationCases();
  if (!liveConsent && !orbOnly && !liveOnly && !interviewOnly && !process.argv.includes('--saved-only')) await fullVoiceSuite();
  if (!liveConsent && !orbOnly && !interviewOnly && !process.argv.includes('--saved-only')) await liveControlCases();
  if (!liveConsent && !interviewOnly && !process.argv.includes('--saved-only')) await voiceOrbCases();
  console.log(`PASS ${completed} focused account-voice scenarios on ${engine.name()}. All media, accounts, transcripts and API replies simulated; no live calls, deployment or provider requests.`);
} catch (error) {
  const page = browser.contexts().at(-1)?.pages().at(-1);
  if (page && !page.isClosed()) console.error('Synthetic fixture at failure:', (await page.locator('body').innerText()).slice(-5000));
  throw error;
} finally { await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
