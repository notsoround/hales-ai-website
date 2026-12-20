// Exercise both missed-call entry points with a local, synthetic account.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-call-entry-'));
const server = await createServer({
  cacheDir,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  plugins: [{ name: 'synthetic-call-history', configureServer(s) {
    s.middlewares.use((req, _res, next) => {
      if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});
let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('synthetic-account-server','acc_synthetic_a');
    window.fixtureCallReads = [];
    window.syntheticReceiptNavigation = (_owner, body) => {
      window.fixtureCallReads.push([body.action, body.sourceFilter]);
      if (body.action === 'notifications_summary') return {
        missedCalls7d:9, unreadCount:9,
        ...(localStorage.getItem('fixture-cleared') ? {unreviewedMissedCalls7d:0} : {}),
        items:[{id:'old-missed',kind:'missed_calls',title:'Missed 9 calls',detail:'Catch up by voice',targetTab:'talk',count:9}],
      };
      if (body.action === 'list' && body.sourceFilter?.endsWith('phone-calls')) return {
        documents:[], browseTotal:0, nextCursor:null,
      };
    };
  });
  await page.goto(base + '/cupcake/account?tab=feed');
  const entry = page.getByRole('link',{ name:'Missed calls · Read or listen →' });
  const verifyArchive = async () => {
    await page.getByRole('tab',{name:'Phone calls',exact:true}).waitFor();
    await page.getByRole('button',{name:'Missed calls', pressed:true, exact:true}).waitFor();
    await page.getByText('No confirmed missed calls have a saved recap or transcript here.').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'),'calls');
    assert.equal(new URL(page.url()).searchParams.get('callFilter'),'missed');
  };
  await entry.click();
  await verifyArchive();
  await page.getByRole('button',{name:'All calls',exact:true}).click();
  await page.getByText('No saved phone calls in your account.').waitFor();
  await page.goBack(); await verifyArchive();
  await page.goBack(); await entry.waitFor();
  await page.locator('.nx-notif-btn').click();
  await page.getByRole('button',{name:/Missed call recaps/}).click();
  await verifyArchive();
  const reads = await page.evaluate(()=>window.fixtureCallReads);
  assert.ok(reads.some(([a, f])=>a==='list' && f==='missed-phone-calls'));
  assert.ok(reads.every(([a])=>!['voice_start','voice_session_start','voice_extract_updates','ask','outcome_record'].includes(a)));
  // A confirmed Talk batch is authoritative even with the optional review UI off.
  await page.evaluate(() => localStorage.setItem('fixture-cleared', '1'));
  await page.goto(base+'/cupcake/account?tab=feed');
  await page.locator('.nx-notif-btn').click();
  await page.getByText(/You’re all caught up/).waitFor();
  assert.equal(await page.getByRole('button', {name:/Missed call recaps/}).count(),0);
  await page.getByRole('button',{name:'Close notifications'}).click();
  assert.equal(await entry.count(),0);
  assert.ok((await page.evaluate(()=>window.fixtureCallReads)).every(([a])=>!a.startsWith('missed_call_review_')));
  // Same Today route with review enabled. The fallback record has no transcript.
  await page.addInitScript(()=>{
    const ns = 'cupcake-account-v1:acc_synthetic_a:';
    localStorage.setItem(ns+'cupcake-labs-missed-call-review','1');
    window.fixtureCallReads=[];
    window.syntheticReceiptNavigation=(_owner, body)=>{
      window.fixtureCallReads.push([body.action]);
      const reviewed=localStorage.getItem('synthetic-due')==='1';
      const older=localStorage.getItem('synthetic-older')==='1';
      if(body.action==='notifications_summary')return {missedCalls7d:2,unreviewedMissedCalls7d:Number(!reviewed)+Number(!older), unreadCount:2,items:[{kind:'missed_calls',count:1,title:'Missed call',targetTab:'talk'}]};
      if(body.action==='missed_call_review_list')return {canReview:true,calls:[{id:'synthetic-due',reviewed,reason:'Bank purchase review',documentId:null,disposition:'customer-did-not-answer',occurredAt:'2026-11-28T16:00:00Z'},
        {id:'synthetic-older',reviewed:older,reason:null,documentId:null,disposition:'customer-busy',occurredAt:'2026-11-28T12:00:00Z'}]};
      if(body.action==='missed_call_review_set'){
        assertFixture(['synthetic-due','synthetic-older'].includes(body.id)&&typeof body.reviewed==='boolean');
        localStorage.setItem(body.id,body.reviewed?'1':'0'); return {id:body.id,reviewed:body.reviewed};
      }
      if(body.action==='list'&&body.sourceFilter?.endsWith('phone-calls'))return {documents:[],browseTotal:0};
    };
    function assertFixture(ok){if(!ok)throw Error('Unexpected synthetic review');}
  });
  await page.goto(base+'/cupcake/account?tab=feed');
  const missed = page.getByRole('link',{name:'Review 2 missed calls →'});
  await missed.waitFor();
  assert.ok(await missed.evaluate(link => {
    const steps = document.querySelector('button.nx-steps-mini');
    return steps && steps.getBoundingClientRect().bottom <= link.getBoundingClientRect().top;
  }), 'Steps stays above the missed-call link on mobile');
  await missed.click();
  const review=page.getByRole('region',{name:'Missed call review'});
  await review.getByText('Bank purchase review').waitFor();
  const olderReason=review.getByText('Reason wasn’t saved');
  assert.equal(await olderReason.isVisible(), false);
  await review.getByText('1 more to review').click();
  await olderReason.waitFor();
  await olderReason.locator('..').getByRole('button',{name:'Mark reviewed'}).click();
  await review.getByText('Reviewed (1)').waitFor();
  const newest=review.getByRole('article').filter({hasText:'Bank purchase review'});
  await newest.getByText('No saved transcript.').waitFor();
  await review.getByRole('button',{name:'Discuss in chat'}).click();
  const draft=page.getByRole('textbox',{name:/Message /});
  await draft.waitFor();
  await page.waitForFunction(()=>document.querySelector('textarea[aria-label^="Message "]')?.value.includes('Bank purchase review'));
  for (const label of ['Dictate', 'Live voice']) {
    const control = page.locator('.cc-chat-pill').getByRole('button', { name: label, exact: true });
    assert.equal(await control.innerText(), label);
    const rect = await control.boundingBox();
    assert.ok(rect && rect.width >= 44 && rect.height >= 44, label + ' has a visible label and tap area');
  }
  assert.ok(!(await page.evaluate(()=>window.fixtureCallReads)).some(([a])=>['quick_chat_begin','voice_session_start'].includes(a)));
  await page.goBack();
  await review.getByRole('button',{name:'Mark reviewed'}).click();
  await review.getByText('You’re caught up.').waitFor();
  await page.goto(base+'/cupcake/account?tab=feed');
  await page.waitForFunction(()=>window.fixtureCallReads.some(([a])=>a==='notifications_summary'));
  assert.equal(await page.getByRole('link',{name:/Review .*missed call/}).count(),0);
  await page.goBack();
  await page.reload();
  await review.getByText('You’re caught up.').waitFor();
  await review.getByText('Reviewed (2)').click();
  await newest.getByRole('button',{name:'Reopen',exact:true}).click();
  await review.getByRole('button',{name:'Mark reviewed'}).waitFor();
  console.log('Passed Today and bell → confirmed missed-call archive, filter and browser Back, without starting a call.');
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive:true, force:true });
}
