// Local signed-in setup with synthetic phone and intake servers. No texts or calls leave this test.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { openAccountSettings } from './account-menu-navigation.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'meet-cupcake-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: {host:'127.0.0.1', port:0, hmr:false, fs:{allow:[process.cwd(), realpathSync('node_modules')]}},
  plugins: [{
    name: 'meet-cupcake-fixture',
    configureServer(vite) {
      vite.middlewares.use((req, _res, next) => {
        if (req.url?.split('?')[0] === '/cupcake/account') {
          req.url = req.url.replace('/cupcake/account', '/tests/account-browser-preview.html');
        }
        next();
      });
    },
  }],
});
await server.listen();
const base = new URL(server.resolvedUrls.local[0]).origin;
const challengeId = 'b'.repeat(32);
const code = '012345';

async function run(engine) {
  const browser = await engine.launch({headless:true});
  try {
    const ios = engine === pw.webkit;
    const context = await browser.newContext({
      viewport: ios ? {width:320,height:568} : {width:384,height:752},
      userAgent: ios ? pw.devices['iPhone 13'].userAgent.replace(/Version\/.*/, 'Mobile/15E148 CupcakeNative/0.6.0')
        : pw.devices['Pixel 5'].userAgent,
      isMobile:true, hasTouch:true, serviceWorkers:'block', reducedMotion:'reduce',
    });
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await context.addInitScript(() => {
      // Silence setup cues even on the resumed review step.
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function(destination, ...ports) {
        if (destination === this.context.destination) return destination;
        return connect.call(this, destination, ...ports);
      };
      sessionStorage.setItem('synthetic-legacy-seeded', '1');
      window.syntheticReceiptNavigation = (_, body) => body.action === 'billing_status'
        ? {billing:{mode:'off',status:'off',plan:null,canManage:false}} : undefined;
      if (location.hash.startsWith('#invite=')) return;
      localStorage.setItem('synthetic-account-server', 'acc_synthetic_a');
    });

    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [], writes = [];
    page.on('pageerror', error => errors.push(error.message));
    const ok = value => ({status:200, value:{ok:true,...value}});
    let contact = {revision:0, maskedPhone:null, approved:false, approvedAt:null, revokedAt:null,
      verifiedAt:null, eligible:false, consentVersion:'cupcake-phone-v1'};
    let proofStatus = {available:true,welcome:true};
    const token = 'ci_' + 'x'.repeat(43);
    let entry, intake;
    await page.exposeFunction('syntheticInvitationServer', (owner, route, body) => {
      assert.equal(owner, null);
      assert.equal(body.invite_token, token);
      if (route === 'invitations/preview') return ok({
        invitation:{id:'sample',coach_name:'Synthetic',email_hint:'',self_signup:true,
          expires_at:Date.now()/1000+120,persona:'cupcake'},
        disclosure:{version:'pilot-2026-11-07',text:'Synthetic disclosure.'},
      });
      assert.equal(route, 'invitations/redeem');
      return ok({relationship:{id:'example',status:'active'},sign_in_required:true});
    });
    await page.exposeFunction('syntheticFirstVisit', (owner, body) => {
      assert.equal(owner, 'acc_synthetic_a');
      if (body.action === 'intake_get') return ok({intake,history:[]});
      if (body.action === 'intake_save') {
        assert.equal(body.expectedRevision, intake?.revision ?? 0);
        assert.equal(body.confirmed, true);
        intake = {schemaVersion:1,revision:body.expectedRevision + 1,status:body.status,answers:body.answers};
        return ok({intake,saved:true,replayed:false});
      }
      if (body.action === 'outcome_record') {
        entry = body;
        return ok({entry,replayed:false,libraryIndexed:false});
      }
      assert.equal(body.action, 'outcome_get');
      assert.equal(body.id, entry.id);
      return ok({found:true,entry});
    });
    await page.exposeFunction('syntheticPhoneServer', (owner, body) => {
      assert.equal(owner, 'acc_synthetic_a');
      if (body.action === 'phone_contact_get') return ok({contact});
      writes.push(body);
      if (body.action === 'phone_contact_save') {
        contact = {...contact, revision:1, maskedPhone:'•••• 0123'};
      } else if (body.action === 'phone_call_consent') {
        contact = {...contact, revision:2, approved:true, approvedAt:Date.now()/1000};
      } else throw Error('Unexpected phone action');
      return ok({contact});
    });
    await page.exposeFunction('syntheticProofServer', (owner, body) => {
      assert.equal(owner, 'acc_synthetic_a');
      if (body.action === 'phone_proof_status') {
        return ok({phoneProof:proofStatus});
      }
      writes.push(body);
      if (body.action === 'phone_proof_start') return ok({phoneProof:{challengeId,expiresAt:Date.now()/1000+300}});
      if (body.action === 'phone_proof_check') return ok({phoneProof:{state:'welcome_requested'}});
      throw Error('Unexpected proof action');
    });

    const dialog = page.getByRole('dialog', {name:'Guided setup', exact:true});
    const button = name => dialog.getByRole('button', {name, exact:true});
    const call = button('Call me now');
    const meet = page.getByRole('dialog', {name:/Meet Cupcake/i});
    const phoneButton = name => meet.getByRole('button', {name,exact:true});
    const panel = meet.getByRole('region', {name:'Optional phone check-ins'});
    const send = phoneButton('Text me a code');
    const verify = phoneButton('Verify & call me');
    const saved = () => page.evaluate(() => window.accountFixture.requests
      .filter(r => r.body.action === 'intake_save').map(r => r.body));
    const dismiss = async (label = 'Not now') => {
      await phoneButton(label).click();
      await meet.waitFor({state:'detached'});
    };
    const finish = async (coach = 'roxy') => {
      intake = {
        schemaVersion:1, revision:1, status:'draft',
        answers:{coachingStyle:'direct', goal:'Log my meals', dietaryPreferences:[], foodsToAvoid:[],
          guided:{step:'review', days:4, age:31, avatar:coach, firstAction:'today', reasons:['meals']}},
      };
      await page.goto(base + '/cupcake/account?tab=feed&rich=1&setup=personal', {timeout:30000});
      await button('Resume setup').click();
      await button('Save my setup').click();
      await dialog.locator('[data-step=access]').waitFor();
      await dialog.getByText('Checking account access…').waitFor({state:'hidden'});
      await dialog.locator('footer .gs-next').click();
      await dialog.locator('[data-step=finish]').waitFor();
    };
    const leave = async () => {
      await button('Open Today').click();
      await dialog.waitFor({state:'detached'});
      await page.getByRole('button', {name:'Go to Today'}).waitFor();
    };
    const fits = async control => {
      await control.scrollIntoViewIfNeeded();
      const box = await control.boundingBox();
      const {width, height} = page.viewportSize();
      assert.ok(box && box.x >= -1 && box.x + box.width <= width + 1 &&
        box.y >= -1 && box.y + box.height <= height + 1, JSON.stringify(box));
      assert.ok(await control.evaluate(el => {
        const modal = el.closest('[role=dialog],dialog');
        return document.documentElement.scrollWidth <= innerWidth + 1 &&
          (!modal || modal.scrollWidth <= modal.clientWidth + 1);
      }));
    };
    const screenshot = async name => {
      if (process.env.CUPCAKE_MEET_EVIDENCE) await page.screenshot({
        path:join(process.env.CUPCAKE_MEET_EVIDENCE, engine.name() + '-' + name + '.png'),
        animations:'disabled',
      });
    };
    const doubleTap = control => control.evaluate(el => {el.click(); el.click();});

    // The quick signup has no age. The call offer must preserve a first note in progress.
    await page.goto(base + '/cupcake/account?assistant=cupcake#invite=' + token, {timeout:30000});
    await page.getByLabel('Your email', {exact:true}).fill('a@example.invalid');
    await page.getByLabel('Your name', {exact:true}).fill('Sam');
    await page.getByLabel('Password', {exact:true}).fill('Synthetic password 123!');
    await page.getByLabel('I am 18 or older and accept this pilot disclosure.', {exact:true}).check();
    const firstButton = name => page.getByRole('button', {name,exact:true});
    await firstButton('Create free account').click();
    await firstButton('Activity').click();
    assert.equal(await firstButton('Call me now').count(), 0);
    await firstButton('Save and continue').click();
    const note = page.getByLabel('Your Quick note');
    await note.fill('Walked my dog.');
    await fits(firstButton('Call me now'));
    await firstButton('Call me now').tap();
    const age = meet.getByLabel('Age in years');
    const save = phoneButton('Save and continue');
    await age.fill('17');
    assert.ok(await save.isDisabled());
    assert.equal(await panel.count(), 0);
    assert.equal((await saved()).length, 1);
    await dismiss();
    assert.equal(await note.inputValue(), 'Walked my dog.');
    await firstButton('Save my first note').click();
    await page.getByRole('heading', {name:'First note saved.'}).waitFor();
    await firstButton('Call me now').tap();
    await age.fill('31');
    assert.equal((await saved()).length, 1);
    await save.tap();
    await panel.getByLabel('Mobile number').waitFor();
    const [initial, updated] = await saved();
    assert.equal(updated.expectedRevision, 1);
    assert.deepEqual(updated.answers, {...initial.answers, guided:{...initial.answers.guided,age:31}});
    await dismiss();
    assert.deepEqual(writes, []);

    // No cross-coach prompt, and no requirement to enter a number.
    await finish('knox');
    assert.equal(await call.count(), 0);
    await leave();
    const settings = await openAccountSettings(page);
    const personal = settings.locator('.cc-settings-group').filter({has:page.getByText('Personal setup',{exact:true})});
    if (await personal.getAttribute('open') === null) await personal.locator('summary').click();
    await personal.getByRole('button', {name:'Call me now',exact:true}).tap();
    const change = meet.getByRole('checkbox', {name:/Switch my coach to Cupcake/});
    await change.waitFor();
    assert.equal(await change.isChecked(), false);
    assert.ok(await save.isDisabled());
    assert.equal(await panel.count(), 0);
    await change.check();
    assert.equal((await saved()).length, 1);
    await save.tap();
    await panel.getByLabel('Mobile number').waitFor();
    const [, switched] = await saved();
    assert.equal(switched.answers.guided.avatar, 'roxy');
    assert.equal(switched.answers.guided.age, 31);
    assert.equal(switched.answers.coachingStyle, 'direct');
    await dismiss();

    await finish();
    await dialog.getByText('Meet Cupcake', {exact:true}).waitFor();
    await fits(call);
    await screenshot('finish');
    assert.equal(await panel.count(), 0);
    await leave();
    assert.deepEqual(writes, []);

    await finish();
    await call.tap();
    await panel.getByLabel('Mobile number').fill(ios ? '(202) 555-0123' : '+1 202 555 0123');
    assert.deepEqual(writes, []);
    await fits(phoneButton('Save number'));
    await phoneButton('Save number').tap();
    const approve = phoneButton('Approve phone check-ins');
    await approve.waitFor();
    assert.ok(await approve.isDisabled());
    await panel.getByRole('checkbox', {name:/I own this number/}).check();
    assert.deepEqual(writes, [{action:'phone_contact_save', phone:'+12025550123', expectedRevision:0}]);
    await approve.tap();
    await send.waitFor();
    assert.ok(await send.isDisabled());
    await phoneButton('Skip welcome call').tap();
    await send.waitFor({state:'hidden'});
    await dismiss();
    await leave();
    assert.deepEqual(writes[1], {action:'phone_call_consent', approved:true,
      expectedRevision:1, consentVersion:'cupcake-phone-v1'});
    assert.equal(writes.length, 2);

    // An unavailable welcome must never cause a text or block the rest of setup.
    proofStatus = {available:true}; // Verification only. There is no welcome available.
    await finish();
    await call.tap();
    await panel.getByText(/Text verification isn’t available/).waitFor();
    assert.equal(await send.count(), 0);
    proofStatus = {available:false};
    await phoneButton('Refresh phone status').click();
    await panel.getByText(/Text verification isn’t available/).waitFor();
    assert.equal(await send.count(), 0);
    await dismiss();
    await leave();
    assert.equal(writes.length, 2);

    proofStatus = {available:true,welcome:true};
    await finish();
    await call.tap();
    await send.waitFor();
    assert.ok(await send.isDisabled());
    await panel.getByRole('checkbox', {name:/one verification text.*one automated AI call/}).check();
    assert.equal(writes.length, 2);
    await fits(send);
    await screenshot('consent');
    await doubleTap(send);
    const field = panel.getByLabel('Six-digit code');
    await field.waitFor();
    assert.deepEqual(writes[2], {action:'phone_proof_start', expectedRevision:2,
      sendRequested:true, welcomeRequested:true});
    assert.ok(await verify.isDisabled());
    await field.fill(code);
    await fits(verify);
    await screenshot('code');
    await phoneButton('Not now').tap();
    await phoneButton('Leave verification').waitFor();
    await phoneButton('Keep entering code').tap();
    assert.equal(await field.inputValue(), code);
    assert.equal(writes.length, 3);
    await doubleTap(verify);
    await panel.getByText(/welcome call request is queued/).waitFor();
    assert.equal(await verify.count(), 0);
    assert.deepEqual(writes[3], {action:'phone_proof_check', expectedRevision:2,
      challengeId, code, welcomeRequested:true});
    await dismiss('Done');
    assert.equal(await call.count(), 0);
    await leave();
    assert.equal(writes.length, 4);
    const persisted = await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage]));
    for (const secret of [code, challengeId, '+12025550123']) assert.ok(!persisted.includes(secret));

    // Freshly mounted setup can restore a queued receipt without a second verification.
    proofStatus = {available:false,state:'welcome_requested'};
    await finish();
    await call.tap();
    await panel.getByText(/welcome call request is queued/).waitFor();
    assert.equal(await send.count(), 0);
    await dismiss('Done');
    assert.equal(await call.count(), 0);
    await leave();
    assert.equal(writes.length, 4);
    assert.deepEqual(errors, []);
    console.log(engine.name() + ' Meet Cupcake onboarding passed (simulated)');
  } finally {
    await browser.close();
  }
}

try {
  for (const engine of [pw.webkit, pw.chromium]) await run(engine);
} finally {
  await server.close();
  rmSync(cacheDir, {recursive:true, force:true});
}
