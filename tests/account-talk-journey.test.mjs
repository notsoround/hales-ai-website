// Full signed-in app. Every account request, capture track, and Daily call is synthetic.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE
  || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-talk-journey-'));
const server = await createServer({
  cacheDir,
  plugins: [{ name: 'local-account-talk-journey', configureServer(vite) {
    vite.middlewares.use((request, _response, next) => {
      const query = request.url?.indexOf('?') ?? -1;
      if (request.url?.split('?')[0] === '/cupcake/account') {
        request.url = '/tests/a55-experience-preview.html' + (query < 0 ? '' : request.url.slice(query));
      }
      next();
    });
  } }],
  resolve: { alias: { '@daily-co/daily-js': path.resolve('tests/account-voice-daily.ts') } },
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
await server.listen();
const base = new URL(server.resolvedUrls.local[0]);
const browser = await engine.launch();
const accountId = owner => 'acc_synthetic_' + owner;
const navigation = page => page.locator('nav.cc-nav');
const talk = page => navigation(page).getByRole('button', { name: 'Talk to Cupcake', exact: true });
const voiceRegion = page => page.getByRole('region', { name: 'Account live voice', exact: true });
const start = page => voiceRegion(page).getByRole('button', { name: /^Start (another )?conversation$/ });
const end = page => voiceRegion(page).getByRole('button', { name: 'End conversation', exact: true });
const overlay = page => page.getByRole('region', {name:'Live conversation', exact:true});
const callUpdate = page => page.getByRole('region', {name:'Call update', exact:true});
const today = page => navigation(page).getByRole('button', { name: 'Today', exact: true });
const ticks = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const metrics = page => page.evaluate(() => ({
  media: [...window.talkJourneyMedia],
  joins: window.voiceFixture.joins.length,
  destroys: window.voiceFixture.destroys,
  stopped: window.accountFixture.tracksStopped,
}));
const signature = row => [row.owner, row.route];
const defaultQuote = { available: true, maxSeconds: 180, reservedMicros: 600000, allowanceLimited: true };
const pathFor = query => new URL('cupcake/account?rich=1&strict=1&' + query, base).href;

async function fixture(width, height) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height },
    ...(phone ? { isMobile: true, hasTouch: true } : {}), serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const address = new URL(route.request().url());
    return address.origin === base.origin || ['blob:', 'data:'].includes(address.protocol)
      ? route.continue() : route.abort();
  });
  await context.addInitScript(owner => {
    sessionStorage.setItem('synthetic-legacy-seeded', '1');
    if (!sessionStorage.getItem('talk-fixture-owner-seeded')) {
      sessionStorage.setItem('talk-fixture-owner-seeded', '1');
      if (owner) localStorage.setItem('synthetic-account-server', 'acc_synthetic_' + owner);
    }
    window.talkJourneyMedia = [];
    window.observeSyntheticMedia = value => window.talkJourneyMedia.push({
      audio: Boolean(value.audio), video: Boolean(value.video), activeGesture: navigator.userActivation?.isActive ?? null,
    });
    window.voiceFixture = { calls: [], joins: [], destroys: 0, leaves: 0, holdJoin: false, holdLeave: false, voiceAppMessages: [] };
  }, 'a');
  const requests = [], rows = [], serverErrors = [];
  const starts = () => requests.filter(row => row.route === 'voice/start');
  let held = null;
  let hold = false;
  let holdQuotes = false;
  const quoteReplies = [];
  let config = defaultQuote;
  let linkedSessionId;
  let endResult = 'empty';
  let evidenceReady = false;
  await context.exposeFunction('syntheticTalkBell', owner => {
    const found = rows.find(row => row.owner === owner && row.session.state === 'ended'
      && row.session.postCall && !row.session.postCall.state);
    return found ? { unreadCount:1, items:[{kind:'talk_result', id:'talk-' + found.session.sessionId,
      title:'Your Talk recap is ready', count:1, targetTab:'voice-history'}] } : {unreadCount:0, items:[]};
  });
  await context.exposeFunction('syntheticVoiceServer', async (owner, route, body) => {
    const result = (status, value) => ({ status, value: { ok: status < 400, ...value } });
    requests.push({ owner, route, body });
    try {
      assert.ok([accountId('a'), accountId('b')].includes(owner));
      assert.equal(Object.keys(body).some(key => /^(owner_?id|account_?id|role|actor)$/i.test(key)), false);
      if (route === 'voice/config') {
        if (holdQuotes) await new Promise(resolve => quoteReplies.push(resolve));
        return result(200, config);
      }
      if (route === 'voice/list') return result(200, {
        sessions: rows.filter(row => row.owner === owner && row.session.state === 'ended').map(row =>
          row.session.sessionId === linkedSessionId ? { ...row.session, documentId: 'doc_' + 'a'.repeat(32) } : row.session),
      });
      if (route === 'voice/start') {
        assert.match(String(body.request_id), /^[a-f0-9-]{36}$/);
        assert.equal(body.max_hold_micros, config.reservedMicros);
        assert.ok(body.includeSetup !== true, 'Talk gesture never transfers setup context without separate opt-in');
        const createdAt = Date.now() / 1000;
        const session = { sessionId: randomUUID(), callId: randomUUID(), state: 'live',
          ...config, createdAt, expiresAt: createdAt + 210, webCallUrl: 'https://vapi.daily.co/synthetic-talk-room' };
        rows.push({ owner, requestId: body.request_id, session });
        if (hold) {
          hold = false;
          await new Promise(resolve => { held = resolve; });
          held = null;
        }
        return result(200, session);
      }
      if (!['voice/end', 'voice/recover', 'voice/status','voice/scene'].includes(route)) {
        throw Error('Unexpected voice endpoint: ' + route);
      }
      const row = rows.find(entry => entry.owner === owner && (body.session_id
        ? entry.session.sessionId === body.session_id : entry.requestId === body.request_id));
      if (!row) return result(404, { error: 'voice_session_not_found' });
      if (route === 'voice/scene') {
        assert.equal(row.session.state,'live');
        assert.match(body.request_id,/^[a-f0-9-]{36}$/);
        const image=Buffer.from(body.image_base64,'base64');
        assert.equal(image.readUInt16BE(0),0xffd8);
        assert.ok(image.length <= 180 * 1024);
        return result(200,{sessionId:row.session.sessionId,observation:'A jar of salsa and a bag of chips.'});
      }
      if (route === 'voice/end' && row.session.state !== 'ended') {
        const { callId, webCallUrl: _room, ...durable } = row.session;
        row.session = { ...durable, state: 'ended',
          result: { source: 'vapi_authenticated_call_read', evidenceType: 'speech-to-text estimate',
            providerCallId: callId, billing: 'provider-reported', billingReport: {},
            startedAt: new Date(row.session.createdAt * 1000).toISOString(), endedAt: new Date().toISOString(),
            transcript: null, messages: [] } };
        if (endResult?.steps) {
          row.session.result.messages = [{role:'user', message:'I did 150 more steps.'}];
          row.session.postCall = {version:1, steps:endResult.steps};
        } else if (endResult === 'saved' || endResult === 'linked') {
          if (endResult === 'linked') linkedSessionId = row.session.sessionId;
          row.session.result.messages = [{role:'user', message:`Exact conversation ${rows.indexOf(row) + 1}.`}];
          row.session.postCall = {version:1, followUpNotes:['Fictional follow-up for this conversation.']};
        } else if (endResult === 'noAudio') {
          row.session.reason = 'voice_no_customer_audio';
          row.session.result.messages = [{role:'assistant', message:'An assistant greeting without microphone audio.'}];
        } else if (endResult === 'pending') {
          row.session.postCall = {version:1, state:'awaiting_evidence', followUpNotes:[]};
        }
      }
      if (route === 'voice/status' && evidenceReady && row.session.postCall?.state === 'awaiting_evidence') {
        row.session.result.messages = [{role:'user', message:'Exact delayed conversation.'}];
        row.session.postCall = {version:1, followUpNotes:[]};
      }
      if (route === 'voice/recover' && row.session.state === 'live') return result(200, row.session);
      const { webCallUrl: _room, callId: _call, ...status } = row.session;
      return result(200, status);
    } catch (error) {
      serverErrors.push(error.message);
      return result(500, { error: 'synthetic_unexpected_request' });
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  return { page, context, phone, width, starts, scenes: () => requests.filter(r => r.route === 'voice/scene'), holdNextStart: () => { hold = true; },
    release: () => { held?.(); },
    endAs: value => { endResult = value; }, linkedSession: () => linkedSessionId,
    releaseEvidence: () => { evidenceReady = true; },
    setQuote: value => { config = { ...defaultQuote, ...value }; },
    pauseQuotes: () => { holdQuotes = true; },
    releaseQuotes: () => { holdQuotes = false; for (const reply of quoteReplies.splice(0)) reply(); },
    errors, serverErrors };
}

async function visit(view, query) {
  await view.page.goto(pathFor(query));
  await navigation(view.page).locator('[data-nav=feed]').waitFor({ state: 'attached' });
}

async function tap(view, button) {
  if (view.phone) await button.tap();
  else await button.click();
}

async function noCapture(view, expectedStarts = 0, expectedMedia = 0) {
  await ticks(view.page);
  assert.equal(view.starts().length, expectedStarts, 'no unexpected paid voice dispatch');
  assert.equal((await metrics(view.page)).media.length, expectedMedia, 'no unexpected microphone or camera access');
}

async function active(view, starts, joins = starts) {
  await end(view.page).waitFor();
  await view.page.waitForFunction(expected => window.voiceFixture.joins.length === expected, joins);
  assert.equal((await metrics(view.page)).media.filter(call => call.audio && !call.video).length, joins);
  assert.equal(view.starts().length, starts);
}

async function wasTouchable(view, button) {
  const box = await button.boundingBox();
  const height = view.page.viewportSize().height;
  assert.ok(box && box.y >= 0 && box.y + box.height <= height + 1, 'Talk remains on screen before Playwright can auto-scroll');
  assert.ok(box.height >= 44 && box.width >= 44, 'Talk target is at least 44 CSS pixels');
  assert.ok(await button.evaluate(node => {
    const { x, y, height, width } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  }), 'Talk center remains reachable above screen content');
  assert.ok(await view.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no document overflow');
}

async function passive(view) {
  await visit(view, 'tab=talk');
  await start(view.page).waitFor();
  await noCapture(view);
  await view.page.reload();
  await start(view.page).waitFor();
  await noCapture(view);
  await visit(view, 'tab=fitness');
  await view.page.goBack();
  await start(view.page).waitFor();
  await noCapture(view);
}

async function menu(page, label) {
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  await page.getByRole('region',{name:'Cupcake menu',exact:true}).getByRole('button',{name:label,exact:true}).click();
}
async function restoreUnderlay(view) {
  const {page} = view;
  for (const key of ['clock','library','fitness']) {
    await visit(view, 'tab='+key);
    await page.reload();
    await today(page).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('tab'),key);
    await noCapture(view);
  }
}
async function deepScreen(view) {
  const { page } = view;
  await visit(view, 'tab=week&talkDeepDetail=1');
  await page.locator('.cc-dashboard-entry[data-signal-id="synthetic-deep-detail"]').click();
  await page.locator('.cc-dashboard-detail').getByRole('heading', { name: 'Synthetic long timeline detail' }).waitFor();
  await scrollDetail(page);
  await scrolledTalk(view);
}

async function fitnessDetail(view) {
  const { page } = view;
  await visit(view, 'tab=fitness');
  await page.locator('.nx-fitness-weight').getByRole('button', { name: 'Full history', exact: true }).click();
  await page.locator('.cc-weight-history .cc-dashboard-range').waitFor();
  await page.locator('.cc-weight-points [data-signal-id]').last().waitFor();
  await scrollDetail(page);
  await scrolledTalk(view);
}

async function scrollDetail(page) {
  await page.waitForFunction(() => document.documentElement.scrollHeight > innerHeight + 2);
  await page.evaluate(() => {
    const extent = document.documentElement.scrollHeight - innerHeight;
    // Use a reading position inside long mobile histories, away from viewport clamping at the end.
    window.scrollTo({top:innerWidth < 600 && extent > 500 ? Math.floor(extent * 0.65) : extent, behavior:'instant'});
  });
  await page.waitForFunction(() => scrollY > 0);
  await page.evaluate(() => document.fonts.ready);
  // Mobile scroll anchoring can adjust a programmatic jump on the next frame.
  await page.waitForFunction(async () => {
    const top = scrollY, height = document.documentElement.scrollHeight;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return top === scrollY && height === document.documentElement.scrollHeight;
  });
}

async function scrolledTalk(view) {
  const { page } = view;
  const dockTalk = talk(page);
  assert.deepEqual(await navigation(page).locator('[data-nav]').evaluateAll(nodes => nodes.map(n=>n.dataset.nav)),
    ['feed','clock','snap','talk','fitness']);
  assert.equal(await dockTalk.getAttribute('aria-controls'),'cupcake-live-call');
  const original=page.url();
  const measure = () => page.evaluate(() => ({top:scrollY,max:document.documentElement.scrollHeight-innerHeight}));
  await wasTouchable(view,dockTalk);
  // Measure the source immediately before the trusted activation, as the orb does.
  await dockTalk.evaluate(button => button.addEventListener('click', event => {
    if (event.isTrusted) window.syntheticTalkOrigin = {
      top:scrollY,max:document.documentElement.scrollHeight-innerHeight,
    };
  }, {capture:true,once:true}));
  if (view.phone) await dockTalk.tap();
  else { await dockTalk.focus(); await page.keyboard.press('Enter'); }
  await active(view,1);
  const before = await page.evaluate(() => window.syntheticTalkOrigin);
  assert.ok(before?.top > 0, 'Talk was activated from a genuinely scrolled reading position');
  assert.equal(page.url(),original);
  await tap(view,end(page));
  await overlay(page).waitFor({state:'hidden'});
  assert.equal(page.url(),original);
  await ticks(page);
  const after = await measure();
  assert.ok(Math.abs(after.top - Math.min(before.top, after.max)) < 3,
    'preserves scroll after the call '+JSON.stringify({before,after}));
}

async function fastStart(view) {
  const {page}=view;
  await visit(view,'tab=feed');
  await page.getByText(/Voice.*\$0.60 max hold/).waitFor();
  const url=page.url();
  await talk(page).dispatchEvent('click'); await noCapture(view);
  await tap(view,talk(page)); await active(view,1);
  assert.equal(await page.locator('.cc-assistant-status:visible').count(),0,'the open orb is the active call control');
  assert.equal(page.url(),url);
  if (process.env.ORB_JOURNEY_SCREENSHOT && view.phone) {
    await overlay(page).locator('[data-phase="listening"]').waitFor();
    await page.screenshot({path:process.env.ORB_JOURNEY_SCREENSHOT});
  }
  assert.equal(await start(page).count(),0,'first live gesture needs no second Start button');
  await tap(view,page.getByRole('button',{name:'Minimize call'}));
  assert.equal(await overlay(page).isVisible(),false);
  await tap(view,talk(page)); await active(view,1);
  await tap(view,end(page)); await overlay(page).waitFor({state:'hidden'});
  assert.equal(page.url(),url);
  await menu(page,'Library');
  const libraryUrl=page.url();
  await tap(view,talk(page)); await active(view,2);
  await page.getByRole('region',{name:'Private Library'}).waitFor();
  await tap(view,end(page)); await overlay(page).waitFor({state:'hidden'});
  assert.equal(page.url(),libraryUrl);
  await menu(page,'Voice history');
  await page.getByRole('heading',{name:'Voice history',exact:true}).waitFor();
  await page.getByRole('button',{name:'Open saved conversation'}).first().waitFor();
  assert.equal(view.starts().length,2);
}

async function clockReview(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  const clock = page.locator('.cc-time-workspace[data-quick-log-start]');
  const todayISO = await clock.getAttribute('data-quick-log-start');
  await tap(view,page.getByRole('button',{name:'Previous period'}));
  const day = await clock.getAttribute('data-quick-log-start');
  assert.ok(day && day < todayISO);
  await noCapture(view);
  await tap(view,talk(page));
  await active(view,1);
  const request = view.starts()[0].body;
  assert.deepEqual(request.clockPeriod,{start:day,end:day});
  assert.deepEqual(Object.keys(request).sort(), ['clockPeriod','max_hold_micros','request_id']);
  await tap(view,end(page));
  await overlay(page).waitFor({state:'hidden'});
  assert.equal(await clock.getAttribute('data-quick-log-start'),day);
  await tap(view,navigation(page).locator('[data-nav=fitness]'));
  await clock.waitFor({state:'hidden'});
  await tap(view,talk(page));
  await active(view,2);
  assert.ok(!('clockPeriod' in view.starts()[1].body));
  await tap(view,end(page));
  await overlay(page).waitFor({state:'hidden'});
}

async function savedCallUpdate(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.install();
  const origin = page.url();
  const receipt = callUpdate(page);
  view.endAs('saved');
  for (const ordinal of [1, 2]) {
    await tap(view,talk(page));
    await active(view,ordinal);
    await tap(view,end(page));
    await overlay(page).waitFor({state:'hidden'});
    await receipt.getByText('Conversation saved.', {exact:true}).waitFor();
    assert.equal(page.url(),origin,'hang-up preserves the source page');
  }
  const open = receipt.getByRole('button',{name:'View this conversation',exact:true});
  await wasTouchable(view,open);
  assert.equal(await receipt.evaluate(node => getComputedStyle(node).animationName),'none');
  if (!view.phone) {
    await page.waitForFunction(() => document.activeElement?.matches('.cc-account-nav [data-nav="talk"]'));
  }
  if (view.phone || engine.name() === 'webkit') await open.focus();
  else {
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await open.evaluate(button => document.activeElement === button),true);
  }
  await page.clock.fastForward(16000);
  assert.equal(await open.isVisible(),true,'focused update stays available');
  await open.press('Enter');
  assert.equal(new URL(page.url()).searchParams.get('tab'),'voice-history');
  const saved = page.getByRole('article',{name:'Saved conversation',exact:true});
  await saved.locator('.cc-voice-line').filter({hasText:'Exact conversation 2.'}).waitFor();
  await saved.getByText('Fictional follow-up for this conversation.',{exact:true}).waitFor();
  assert.equal(await saved.locator('.cc-voice-line').filter({hasText:'Exact conversation 1.'}).count(),0);
  await page.waitForFunction(() => document.activeElement?.textContent === 'Saved conversation');
  await saved.getByRole('button',{name:'Close conversation',exact:true}).click();
  await page.waitForFunction(() => document.activeElement?.textContent === 'Saved voice conversations');
  await noCapture(view,2,2);
  assert.equal(await receipt.count(),0);
  await page.goBack();
  assert.equal(page.url(),origin);
}

async function stepCallUpdate(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  await page.evaluate(() => {
    window.syntheticStepRefreshes = 0;
    window.addEventListener('cupcake-account-data-changed', event => {
      if (event.detail === 'exercise') window.syntheticStepRefreshes++;
    });
  });
  const day = '2026-12-17';
  const added = {state:'added',day,added:150,total:6450};
  const cases = [
    [added, '+150 steps. Recorded total 6,450 · ' + day, 1],
    [{...added,state:'duplicate',added:0}, 'Already counted. No steps added again. Recorded total 6,450 · ' + day, 2],
    [{...added,state:'duplicate'}, 'Conversation saved.', 2],
    [{...added,total:149}, 'Conversation saved.', 2],
    [{...added,day:'2026-02-30'}, 'Conversation saved.', 2],
    [{state:'review'}, 'Steps need review. Check your count in Fitness.', 2],
    [{state:'failed'}, 'Step update unconfirmed. Check Fitness before retrying.', 2],
  ];
  for (const [index,[steps,message,refreshes]] of cases.entries()) {
    view.endAs({steps});
    await tap(view,talk(page));
    await active(view,index+1);
    await tap(view,end(page));
    await overlay(page).waitFor({state:'hidden'});
    const receipt = callUpdate(page);
    await receipt.getByText(message,{exact:true}).waitFor();
    assert.ok(await receipt.evaluate(el => el.scrollWidth <= el.clientWidth));
    await ticks(page);
    assert.equal(await page.evaluate(() => window.syntheticStepRefreshes),refreshes);
    if (index === 1) {
      await tap(view,receipt.getByRole('button',{name:'View this conversation',exact:true}));
      const saved = page.getByRole('article',{name:'Saved conversation',exact:true});
      await saved.getByText(message,{exact:true}).waitFor();
      await tap(view,saved.getByRole('button',{name:'Close conversation',exact:true}));
      await page.goBack();
      await talk(page).waitFor();
    }
  }
  await noCapture(view,cases.length,cases.length);
}

async function chatCallUpdate(view) {
  const { page } = view;
  await visit(view, 'tab=feed');
  await page.getByText(/Voice.*\$0.60 max hold/).waitFor();
  await menu(page, 'Text chat');
  const composer = page.getByLabel('Message Cupcake', { exact: true });
  const draft = 'A fictional unsent question';
  await composer.fill(draft);
  const fromChat = page.getByRole('button', { name: 'Live voice', exact: true });
  view.endAs(view.phone ? 'saved' : 'linked');
  await tap(view, fromChat);
  await active(view, 1);
  await tap(view, end(page));
  await overlay(page).waitFor({ state: 'hidden' });
  const receipt = callUpdate(page);
  const open = receipt.getByRole('button', { name: 'View this conversation', exact: true });
  await open.waitFor();
  await ticks(page);
  assert.equal(await composer.inputValue(), draft);
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'chat');
  // isVisible alone passes when the mobile assistant covers the entire receipt.
  // Check the actual hit target before allowing Playwright to scroll.
  await wasTouchable(view, open);
  await wasTouchable(view, receipt.getByRole('button', { name: 'Dismiss call update', exact: true }));
  if (view.width < 1280) {
    const box = await receipt.boundingBox(), input = await composer.boundingBox();
    assert.ok(box && input && box.y + box.height <= input.y, 'the receipt leaves the composer clear');
  }
  await tap(view, open);
  const saved = page.getByRole('article', { name: 'Saved conversation', exact: true });
  const line = saved.locator('.cc-voice-line').filter({ hasText: 'Exact conversation 1.' });
  await line.waitFor();
  await saved.getByText('Fictional follow-up for this conversation.', { exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'voice-history');
  const source = saved.getByRole('link', { name: 'View source transcript', exact: true });
  if (view.phone) {
    assert.equal(await source.count(), 0, 'a follow-up is not evidence of a linked Library record');
  } else {
    assert.equal(await source.getAttribute('href'), '/cupcake/account?tab=library&document=doc_' + 'a'.repeat(32),
      'the account list can confirm a source for this exact session when status omits it');
  }
  await saved.locator('#voice-suggested-updates').waitFor();
  await wasTouchable(view, saved.getByRole('button', { name: 'Find updates to review', exact: true }));
  assert.ok(await line.evaluate(el => document.getElementById('voice-suggested-updates').compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
    'review controls precede the transcript');
  await saved.getByRole('button', { name: 'Close conversation', exact: true }).click();
  await page.locator('.cc-voice-history-topic').filter({ hasText: 'Exact conversation 1.' }).waitFor();
  await page.goBack();
  await composer.waitFor();
  assert.equal(await composer.inputValue(), draft);
  await noCapture(view, 1, 1);
}

async function linkedLibraryNote(view) {
  const { page, context } = view;
  const transcriptId = 'doc_' + 'a'.repeat(32), noteId = 'doc_' + 'b'.repeat(32);
  const lookups = [];
  await context.exposeFunction('syntheticCallLibrary', (owner, body) => {
    assert.equal(owner, accountId('a'));
    lookups.push(body);
    const common = { status: 'ready', createdAt: '2026-12-05T14:00:00Z' };
    const transcript = { ...common, id: transcriptId, sourceApp: 'Cupcake account voice', kind: 'conversation',
      title: 'Original synthetic call', voiceSessionId: view.linkedSession() };
    const note = { ...common, id: noteId, kind: 'note', sourceApp: 'Cupcake call notes', title: 'Call note · Fictional list',
      sourceIds: [transcriptId], callNote: { source: 'app-voice', callId: view.linkedSession(), turnIndex: 2, turnIndices: [2] } };
    if (body.action === 'list') {
      const documents = [
        { ...note, id: 'doc_' + 'c'.repeat(32), callNote: { source: 'app-voice', callId: randomUUID() } },
        { ...note, id: 'doc_' + 'd'.repeat(32), sourceIds: ['doc_' + 'e'.repeat(32)] },
        { ...note, id: 'doc_' + 'e'.repeat(32), callNote: { ...note.callNote, source: 'telephone' } },
        { ...note, id: 'doc_' + 'f'.repeat(32), status: 'pending' }, note, transcript,
      ];
      return { documents, sourceFilter: 'artifacts', browseTotal: 800, libraryTotal: 800, projects: [],
        hasMore: true, nextCursor: 'synthetic-next-page' };
    }
    if (body.id === noteId) return { document: { ...note, text: 'My fictional shopping list.' } };
    assert.equal(body.id, transcriptId);
    return { document: { ...transcript, transcript: 'Exact conversation 1.' } };
  });
  // Preserve the signed-in fixture and its identity checks across document navigation.
  // Override only the two Library reads for this context.
  await context.addInitScript(() => {
    let handler;
    Object.defineProperty(window, 'syntheticReceiptNavigation', {
      configurable: true, get: () => handler,
      set: next => {
        handler = (owner, body) => body.action === 'fetch' || (body.action === 'list' && body.sourceFilter === 'artifacts')
          ? window.syntheticCallLibrary(owner, body) : next(owner, body);
      },
    });
  });
  view.endAs('linked');
  await visit(view, 'tab=feed');
  await page.getByText(/Voice.*\$0.60 max hold/).waitFor();
  await tap(view, talk(page));
  await active(view, 1);
  await tap(view, end(page));
  const open = callUpdate(page).getByRole('button', { name: 'View this conversation', exact: true });
  await open.waitFor();
  const prior = lookups.length;
  await tap(view, open);
  const saved = page.getByRole('article', { name: 'Saved conversation', exact: true });
  const note = saved.getByRole('link', { name: /^Open Library note/ });
  await note.first().waitFor();
  assert.equal(await note.count(), 1, 'only the verified note for this exact call and source can appear');
  assert.equal(await note.getAttribute('href'), '/cupcake/account?tab=library&document=' + noteId);
  assert.equal(await saved.getByRole('link', { name: 'View source transcript' }).getAttribute('href'),
    '/cupcake/account?tab=library&document=' + transcriptId);
  assert.deepEqual(lookups.slice(prior), [{action: 'list', sourceFilter: 'artifacts'}], 'one page on explicit open');
  await tap(view, note);
  const sheet = page.getByRole('dialog', { name: 'Call note', exact: true });
  await sheet.getByText('My fictional shopping list.', { exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('document'), noteId);
  await tap(view, sheet.getByRole('button', { name: 'Open original call' }));
  await page.getByRole('heading', { name: 'Original synthetic call', exact: true }).waitFor();
  assert.deepEqual(lookups.filter(row => row.action === 'fetch').map(row => row.id), [noteId, transcriptId]);
  assert.equal(view.starts().length, 1);
}

async function chatReceiptMoves(view) {
  const { page } = view;
  await visit(view, 'tab=feed');
  await page.getByText(/Voice.*\$0.60 max hold/).waitFor();
  await page.clock.install();
  await menu(page, 'Text chat');
  const start = page.getByRole('button', { name: 'Live voice', exact: true });
  view.endAs('saved');
  await tap(view, start);
  await active(view, 1);
  await tap(view, end(page));
  const open = callUpdate(page).getByRole('button', { name: 'View this conversation', exact: true });
  await open.waitFor();
  await open.focus();
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForFunction(() => !document.querySelector('.cc-assistant-receipt .cc-voice-receipt'));
  await page.clock.fastForward(16000);
  assert.ok(await open.evaluate(el => el === document.activeElement), 'focus survives a switch to desktop layout');
  await open.press('Escape');
  await callUpdate(page).waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Live voice');
  await tap(view, start);
  await active(view, 2);
  await tap(view, end(page));
  await open.waitFor();
  await ticks(page);
  // A pointer left over the new slot would correctly pause the timer.
  await page.mouse.move(1, 1);
  await page.clock.fastForward(10000);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.locator('.cc-assistant-receipt .cc-voice-receipt').waitFor();
  await page.clock.fastForward(6000);
  await open.waitFor({ state: 'hidden', timeout: 1500 }); // Original timer, no extra 15s after moving.
  await noCapture(view, 2, 2);
}

async function callUpdateOnHistory(view) {
  const {page} = view;
  await visit(view,'tab=voice-history');
  const origin = page.url();
  const receipt = callUpdate(page);
  const saved = page.getByRole('article',{name:'Saved conversation',exact:true});
  view.endAs('saved');
  for (const ordinal of [1, 2]) {
    await tap(view,talk(page));
    await active(view,ordinal);
    await tap(view,end(page));
    await overlay(page).waitFor({state:'hidden'});
    await receipt.getByRole('button',{name:'View this conversation',exact:true}).waitFor();
    assert.equal(page.url(),origin);
    if (ordinal === 2) await saved.locator('.cc-voice-line').filter({hasText:'Exact conversation 1.'}).waitFor();
    await tap(view,receipt.getByRole('button',{name:'View this conversation',exact:true}));
    await saved.locator('.cc-voice-line').filter({hasText:`Exact conversation ${ordinal}.`}).waitFor();
  }
  await noCapture(view,2,2);
}

async function pendingCallUpdate(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  const origin = page.url();
  view.endAs('pending');
  await tap(view,talk(page));
  await active(view,1);
  await tap(view,end(page));
  await overlay(page).waitFor({state:'hidden'});
  const receipt = callUpdate(page);
  await receipt.getByText('Transcript still processing.',{exact:true}).waitFor();
  assert.equal(page.url(),origin);
  assert.equal(await receipt.getByText('Conversation saved.',{exact:true}).count(),0);
  await tap(view,receipt.getByRole('button',{name:'View conversation status',exact:true}));
  const saved = page.getByRole('article',{name:'Saved conversation',exact:true});
  await saved.getByText(/waiting for the voice service/i).waitFor();
  assert.equal(await saved.getByText(/provider-fetched speech-to-text estimate/i).count(),0);
  view.releaseEvidence();
  await saved.getByRole('button',{name:'Check post-call status',exact:true}).click();
  await saved.locator('.cc-voice-line').filter({hasText:'Exact delayed conversation.'}).waitFor();
  await noCapture(view,1,1);
}

async function delayedCallUpdate(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  await page.clock.install();
  view.endAs('pending');
  await tap(view,talk(page));
  await active(view,1);
  await tap(view,end(page));
  const receipt = callUpdate(page);
  await receipt.getByRole('button',{name:'View conversation status',exact:true}).focus();
  view.releaseEvidence();
  await page.clock.fastForward(5500);
  const open = receipt.getByRole('button',{name:'View this conversation',exact:true});
  await open.waitFor();
  assert.equal(await open.evaluate(button => document.activeElement === button),true);
  await open.press('Enter');
  await page.locator('.cc-voice-line').filter({hasText:'Exact delayed conversation.'}).waitFor();
  await noCapture(view,1,1);
}

async function lateTalkResult(view) {
  const {page}=view;
  await visit(view,'tab=clock');
  await page.clock.install();
  view.endAs('pending');
  await tap(view,talk(page));
  await active(view,1);
  await tap(view,end(page));
  const receipt=callUpdate(page);
  await receipt.getByText('Transcript still processing.',{exact:true}).waitFor();
  await page.clock.fastForward(16500);
  await receipt.waitFor({state:'hidden'});
  view.releaseEvidence();
  for (let n=0; n<3 && !await receipt.count(); n++) {
    await page.clock.fastForward(5500);
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  await receipt.getByText('Conversation saved.',{exact:true}).waitFor({timeout:4000});
  await noCapture(view,1,1);
}

async function talkResultBell(view) {
  const {page} = view;
  await visit(view,'tab=feed');
  view.endAs('saved');
  await tap(view,talk(page));
  await active(view,1);
  await tap(view,end(page));
  const receipt=callUpdate(page);
  await receipt.getByText('Conversation saved.',{exact:true}).waitFor();
  await tap(view,receipt.getByRole('button',{name:'Dismiss call update'}));
  await page.reload();
  const bell=page.locator('button.nx-notif-btn:visible').first();
  await tap(view,bell);
  const entry=page.locator('.nx-notif-item').filter({hasText:'Your Talk recap is ready'});
  await entry.waitFor();
  await tap(view,entry);
  const saved=page.getByRole('article',{name:'Saved conversation',exact:true});
  await saved.locator('.cc-voice-line').filter({hasText:'Exact conversation 1.'}).waitFor();
  assert.equal(view.starts().length,1);
  assert.equal((await metrics(page)).media.length,0,'No capture to read a saved recap');
  assert.ok(!page.url().includes('talk-'),'Session ID stays out of shared URLs');
}

async function emptyCallUpdate(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  await page.clock.install();
  await tap(view,talk(page));
  await active(view,1);
  await tap(view,end(page));
  await overlay(page).waitFor({state:'hidden'});
  const receipt = callUpdate(page);
  await receipt.getByText('No speech transcript was returned.',{exact:true}).waitFor();
  assert.equal(await receipt.getByRole('button',{name:/View.*conversation/}).count(),0);
  await receipt.getByRole('button',{name:'Dismiss call update',exact:true}).press('Escape');
  assert.equal(await receipt.count(),0);
  assert.equal(await talk(page).evaluate(button => document.activeElement === button),true);
  await tap(view,talk(page));
  await active(view,2);
  await tap(view,end(page));
  await receipt.waitFor();
  await page.mouse.move(0,0);
  await page.clock.fastForward(16000);
  await receipt.waitFor({state:'hidden'});
  await noCapture(view,2,2);
}

async function noMicrophoneCallUpdate(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  const origin = page.url();
  view.endAs('noAudio');
  await tap(view,talk(page));
  await active(view,1);
  await tap(view,end(page));
  await overlay(page).waitFor({state:'hidden'});
  const receipt = callUpdate(page);
  await receipt.getByText('No microphone audio received.',{exact:true}).waitFor();
  assert.equal(await receipt.getByText('Conversation saved.',{exact:true}).count(),0);
  assert.equal(page.url(),origin);
  await tap(view,receipt.getByRole('button',{name:'View this conversation',exact:true}));
  await page.locator('.cc-voice-line').filter({hasText:'An assistant greeting without microphone audio.'}).waitFor();
  await noCapture(view,1,1);
}

async function recoveryCleanupCallUpdate(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  const origin = page.url();
  const key = 'cupcake-account-v1:acc_synthetic_a:live-voice-v1';
  const newer = {requestId:randomUUID(), sessionId:randomUUID()};
  view.endAs('saved');
  await tap(view,talk(page));
  await active(view,1);
  await page.evaluate(key => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (name) {
      if (name === key) throw new DOMException('Synthetic storage denial.', 'SecurityError');
      return remove.call(this,name);
    };
    window.restoreVoiceTestStorage = () => { Storage.prototype.removeItem = remove; };
  },key);
  await tap(view,end(page));
  await overlay(page).waitFor({state:'hidden'});
  const receipt = callUpdate(page);
  await receipt.getByText('Conversation saved.',{exact:true}).waitFor();
  assert.equal(page.url(),origin);
  await tap(view,receipt.getByRole('button',{name:'View this conversation',exact:true}));
  await page.locator('.cc-voice-line').filter({hasText:'Exact conversation 1.'}).waitFor();
  await page.goBack();
  await page.evaluate(({key,newer}) => {
    window.restoreVoiceTestStorage();
    localStorage.setItem(key,JSON.stringify(newer));
  },{key,newer});
  await tap(view,talk(page));
  await overlay(page).getByText(/couldn’t clear the previous voice request/).waitFor();
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)),key),newer);
  await noCapture(view,1,1);
  await tap(view,overlay(page).getByRole('button',{name:'Minimize call'}));
  await page.evaluate(key => localStorage.removeItem(key),key);
  await tap(view,talk(page));
  await active(view,2);
  await tap(view,end(page));
  await overlay(page).waitFor({state:'hidden'});
}

async function changedQuote(view) {
  const {page}=view;
  await visit(view,'tab=feed');
  await page.getByText(/Voice.*\$0.60 max hold/).waitFor();
  view.setQuote({reservedMicros:700000});
  await tap(view,talk(page));
  await page.getByText(/Voice.*\$0.70 max hold/).waitFor();
  await noCapture(view);
  await tap(view,talk(page)); await active(view,1);
  await tap(view,end(page)); await overlay(page).waitFor({state:'hidden'});
}

async function cancelQuote(view) {
  const {page}=view;
  await visit(view,'tab=feed');
  await page.getByText(/Voice.*\$0.60 max hold/).waitFor();
  view.pauseQuotes();
  await tap(view,talk(page));
  const cancel=overlay(page).getByRole('button',{name:'Cancel start'});
  await cancel.waitFor();
  await tap(view,cancel); view.releaseQuotes();
  await cancel.waitFor({state:'hidden'}); await noCapture(view);
}

async function signInAsSecondOwner(view) {
  const {page}=view;
  await menu(page,'Settings');
  await tap(view,page.getByRole('button',{name:'Sign out of Cupcake',exact:true}));
  await tap(view,page.getByRole('alertdialog',{name:'Sign out?',exact:true}).getByRole('button',{name:'Sign out',exact:true}));
  await page.getByRole('heading',{name:'Sign in to Cupcake'}).waitFor();
  await page.getByLabel('Email',{exact:true}).fill('b@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('Synthetic password 123!');
  await tap(view,page.getByRole('button',{name:'Sign in',exact:true}));
  await today(page).waitFor();
}

async function switchAccount(view) {
  const {page}=view;
  await visit(view,'tab=feed');
  await tap(view,talk(page)); await active(view,1);
  await tap(view,page.getByRole('button',{name:'Minimize call'}));
  await signInAsSecondOwner(view);
  await noCapture(view,1,1);
  assert.ok(view.starts().every(row=>row.owner===accountId('a')));
}

async function switchAccountWithCallUpdate(view) {
  const {page} = view;
  await visit(view,'tab=clock');
  view.endAs('pending');
  await tap(view,talk(page));
  await active(view,1);
  await tap(view,end(page));
  await callUpdate(page).getByRole('button',{name:'View conversation status',exact:true}).waitFor();
  await signInAsSecondOwner(view);
  view.releaseEvidence();
  await menu(page,'Voice history');
  await page.getByText('No saved voice conversations loaded.',{exact:true}).waitFor();
  assert.equal(await callUpdate(page).count(),0);
  await noCapture(view,1,1);
}

async function otherModes(view) {
  const { page } = view;
  await visit(view, 'tab=feed');
  const screenshot = process.env.TALK_JOURNEY_SCREENSHOT;
  if (screenshot) {
    await talk(page).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await wasTouchable(view, talk(page));
    mkdirSync(path.dirname(screenshot), { recursive: true });
    await page.screenshot({ path: screenshot });
  }
  await menu(page, 'Text chat');
  await page.locator('.cc-chat textarea').fill('Fictional unsent question');
  const saved = page.getByLabel('Saved conversations');
  await saved.locator('option').nth(2).waitFor({ state: 'attached' });
  await saved.selectOption('10000000-0000-4000-8000-000000000077');
  await page.getByRole('button', { name: 'Check status', exact: true }).waitFor();
  await noCapture(view);
  await tap(view,page.getByRole('button',{name:'Minimize assistant'}));
  await menu(page,'Library');
  await page.getByRole('region', { name: 'Private Library', exact: true }).waitFor();
  await noCapture(view);
  await tap(view, navigation(page).getByRole('button', { name: 'Today', exact: true }));
  await tap(view, navigation(page).getByRole('button', { name: 'Camera and food log', exact: true }));
  await page.waitForFunction(() => window.talkJourneyMedia.some(call => call.video && !call.audio));
  assert.equal(view.starts().length, 0);
  assert.ok((await metrics(page)).media.every(call => !call.audio), 'camera never opens audio');
}

async function liveCamera(view, scenario = 'normal') {
  const {page} = view;
  view.setQuote({cameraAvailable:true, cameraFrameLimit:8, cameraFramesRemaining:8, cameraFrameReserveMicros:6000});
  await visit(view,'tab=feed');
  await page.evaluate(() => {
    window.syntheticCameraStream = () => {
      const canvas = document.createElement('canvas');
      canvas.width=640; canvas.height=480;
      const paint = canvas.getContext('2d');
      const draw = () => { paint.fillStyle='#315c47';paint.fillRect(0,0,640,480);paint.fillStyle='white';paint.fillText('Fictional salsa',150,150); };
      draw();
      const stream=canvas.captureStream(10);
      const timer=setInterval(draw,100);
      const track = stream.getVideoTracks()[0];
      window.syntheticCameraTrack = track;
      const stop=track.stop.bind(track);
      track.stop=()=>{ clearInterval(timer);stop(); };
      return stream;
    };
  });
  await tap(view,talk(page));
  await active(view,1);
  const orb=overlay(page);
  const startCamera=orb.getByRole('button',{name:'Share camera',exact:true});
  await startCamera.waitFor();
  assert.ok((await metrics(page)).media.every(m=>!m.video));
  const talking = ['speaking','stop','background'].includes(scenario);
  if (talking) await page.evaluate(() => {
    window.Audio = class { paused = false; async play() {} pause() { this.paused = true; } };
    const call = window.voiceFixture.calls.at(-1);
    const track = new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0];
    call.emit('track-started', {track, participant:{session_id:'speaker', local:false}});
    window.fakeSpeech = setInterval(()=>call.emit('remote-participants-audio-level',
      {participantsAudioLevel: {speaker:0.4}}), 80);
  });
  if (scenario === 'failed') await page.evaluate(()=> { window.voiceFixture.failVoiceDelivery = true; });
  await tap(view,startCamera);
  const caption = orb.getByText('A jar of salsa and a bag of chips.');
  const stop = orb.getByRole('button',{name:'Stop sharing camera',exact:true});
  const messages = () => page.evaluate(()=>window.voiceFixture.voiceAppMessages.filter(x=>String(x).includes('jar of salsa')).map(x=>JSON.parse(x)));
  await caption.waitFor();
  if (talking) {
    await orb.getByText(/Waiting for Cupcake to finish speaking/).waitFor();
    assert.deepEqual(await messages(), []);
    if (scenario === 'stop') await tap(view,stop);
    if (scenario !== 'background') await page.evaluate(()=>clearInterval(window.fakeSpeech));
  }
  if (scenario === 'failed') await orb.getByText(/Voice handoff failed/).waitFor();
  if (scenario === 'stop' || scenario === 'failed') {
    if (scenario === 'stop') await page.waitForTimeout(800);
    assert.deepEqual(await messages(), []);
    assert.equal(await orb.getByText('Reply requested').count(),0);
  } else {
    await orb.getByText('Reply requested').waitFor();
    const seen = await messages();
    assert.equal(seen.length,1);
    assert.equal(seen[0].triggerResponseEnabled,true);
    assert.equal(seen[0].type,'add-message');
    assert.equal(seen[0].message.role,'user');
    assert.match(seen[0].message.content,/^Cupcake camera observation, automatically sampled just now\./);
    assert.ok(!JSON.stringify(seen).includes('image_base64'));
  }
  if (scenario === 'background') await page.evaluate(()=>clearInterval(window.fakeSpeech));
  assert.equal(view.scenes().length,1);
  if (scenario !== 'stop') await tap(view,stop);
  await caption.waitFor({state:'hidden'});
  await page.waitForFunction(()=>window.syntheticCameraTrack.readyState==='ended');
  await orb.getByRole('button',{name:'Mute microphone',exact:true}).waitFor();
  await tap(view,end(page));
  await orb.waitFor({state:'hidden'});
  assert.equal(view.starts().length,1);
}

let completed = 0;
const failures = [];
async function check(name, width, height, test) {
  const selected = process.env.TALK_JOURNEY_CASE;
  if (selected && selected !== name) return;
  const view = await fixture(width, height);
  try {
    await test(view);
    assert.deepEqual(view.serverErrors, []);
    assert.deepEqual(view.errors, []);
    assert.deepEqual(await view.page.evaluate(() => window.accountFixture.blocked), []);
    completed++;
    console.log('PASS ' + engine.name() + ' ' + width + 'px ' + name);
  } catch (error) {
    console.error('FAIL ' + engine.name() + ' ' + width + 'px ' + name, {
      exceptions: view.errors, transport: view.serverErrors, starts: view.starts().map(signature),
      tab: await view.page.evaluate(() => new URL(location.href).searchParams.get('tab')).catch(() => null),
      nav: await navigation(view.page).innerText().catch(() => ''),
      voiceControls: await voiceRegion(view.page).getByRole('button').allTextContents().catch(() => []),
      media: await metrics(view.page).catch(() => null),
    });
    failures.push(error);
    console.error(error);
  } finally {
    view.release();
    view.releaseQuotes();
    await view.context.close();
  }
}

try {
  await check('passive', 390, 760, passive);
  await check('passive-underlay', 390, 760, restoreUnderlay);
  await check('deep-screen', 320, 560, deepScreen);
  await check('desktop-fitness-detail', 1280, 400, fitnessDetail);
  await check('fitness-detail', 390, 560, fitnessDetail);
  await check('fast-start', 390, 760, fastStart);
  await check('fast-start', 1280, 820, fastStart);
  await check('clock-review', 390, 760, clockReview);
  await check('clock-review', 1280, 820, clockReview);
  await check('saved-call-update', 320, 560, savedCallUpdate);
  await check('saved-call-update', 1280, 820, savedCallUpdate);
  await check('step-call-update', 320, 560, stepCallUpdate);
  await check('chat-call-update', 320, 560, chatCallUpdate);
  await check('chat-call-update', 390, 760, chatCallUpdate);
  await check('chat-call-update', 1280, 820, chatCallUpdate);
  await check('chat-call-resize', 768, 800, chatReceiptMoves);
  await check('call-library-note', 390, 760, linkedLibraryNote);
  await check('call-update-on-history', 390, 760, callUpdateOnHistory);
  await check('pending-call-update', 390, 760, pendingCallUpdate);
  await check('late-talk-result', 390, 760, lateTalkResult);
  await check('talk-result-bell', 390, 760, talkResultBell);
  await check('delayed-call-update', 390, 760, delayedCallUpdate);
  await check('empty-call-update', 1280, 820, emptyCallUpdate);
  await check('no-microphone-call-update', 390, 760, noMicrophoneCallUpdate);
  await check('recovery-cleanup-call-update', 390, 760, recoveryCleanupCallUpdate);
  await check('call-update-account-switch', 390, 760, switchAccountWithCallUpdate);
  await check('live-camera', 390, 760, liveCamera);
  for (const scenario of ['speaking','stop','failed','background']) {
    await check('live-camera', 384, 752, view => liveCamera(view,scenario));
  }
  await check('changed-quote', 390, 760, changedQuote);
  await check('cancel-quote', 390, 760, cancelQuote);
  await check('account-switch', 390, 760, switchAccount);
  await check('other-modes', 390, 760, otherModes);
  if (failures.length) throw Error(failures.length + " Talk journey scenario(s) failed.");
  assert.ok(completed);
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
