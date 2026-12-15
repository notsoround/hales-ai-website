// Signed-in synthetic fixture, all external requests blocked.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-score-'));
const vite = await createServer({cacheDir, envDir: false, define:{'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"'},
  server:{host:'127.0.0.1',port:0,hmr:false}, optimizeDeps:{entries:['tests/account-browser-preview.tsx']},
  plugins:[{name:'synthetic-account',configureServer(server) { server.middlewares.use((req,_res,next) => {
    if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
    next();
  }); }}]});
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
let browser;
try {
  await vite.listen();
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  browser = await chromium.launch();
  // No widget credential, personal details or provider connections.
  for (const width of [320,384,1280]) {
    const page = await browser.newPage({viewport:{width,height:752},timezoneId:'America/Chicago',serviceWorkers:'block'});
    page.setDefaultTimeout(9000);
    await page.route('**/*',r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
    await page.clock.setFixedTime(new Date('2026-11-12T16:00:00Z'));
    await page.addInitScript(() => {
      const owner='acc_synthetic_a', today='2026-11-12';
      localStorage.setItem('synthetic-account-server',owner);
      localStorage.setItem('cupcake-account-scheme-v1','dark');
      const foodOnly = sessionStorage.getItem('fixture-food-only') === '1';
      window.payCase='estimate';
      window.todayReads=0;
      window.widgetWrites=[];
      window.syntheticReceiptNavigation = (id, b) => {
        if (id !== owner) throw Error('Unexpected account');
        if (b.action.startsWith('widget_score_')) {
          window.widgetWrites.push(b);
          return {};
        }
        if (b.action==='food_history') {
          const meals=foodOnly ? ['Fruit','Snack'].map((description,i)=>({
            id:'logged-'+i,description,source:'manual-entry',consumedAt:'2026-11-12T1'+(3+i)+':00:00Z',
            sheetLoggedAt:'2026-11-12T15:00:00Z',countedInTotals:true,logState:'logged',total:{calories:150,sugar_g:15},
          })) : [];
          return {meals,total:meals.length,pendingCount:0,undatedLoggedCount:0};
        }
        if (b.action !== 'clock_period' && b.action !== 'spending_summary') return;
        const empty=window.payCase==='pending', over=window.payCase==='over';
        const day=empty?null:2050, week=over?84000:window.payCase==='refund'?-1500:15610;
        const bank={start:today,end:today,period:'custom',currency:'USD',pendingCents:empty?700:0,
          postedCents:day??0,cashCents:0,refundCents:0,netCents:day??0,foodNetCents:0,
          coverage:{status:foodOnly?'complete':'partial',bankComplete:foodOnly,unverifiedCurrencyCount:0,excludedNonUsdCount:0,unresolvedCount:0,unclassifiedCount:0},
          counts:{posted:empty?0:1,cash:0,pending:empty?1:0,refund:0},reconciliation:{eligible:0,matched:0,open:0,items:[]}};
        if (b.action==='spending_summary') return {summary:{...bank,period:'day'}};
        window.todayReads++;
        const weeklyPay={start:'2026-11-09',end:today,weekToDate:true,partial:true,pendingCents:bank.pendingCents,
          spendCents:week,payCents:70000,spentPercent:week/700,remainingCents:70000-week,remainingPercent:(70000-week)/700,
          selectedSpendPercent:day===null || week<=0?null:100*day/week,sampleWeeks:4,basis:over?'payroll':'recentMedian'};
        const periodBudget={start:today,end:today,days:1,coveredDays:1,partial:true,estimated:!over,
          spendCents:day,budgetCents:10000,spentPercent:day===null?null:day/100,remainingCents:day===null?null:10000-day};
        const comparison=window.payCase==='missing'?{}:{weeklyPay,periodBudget};
        return {start:today,end:today,timeZone:'America/Chicago',spending:{...bank,...comparison},history:{coverage:{goals:true},
          days:[{date:today,apps:[],steps:10,exerciseMinutes:null,screenMinutes:null,asleepMinutes:null,sessionMinutes:null,goalDone:foodOnly?null:true,goalText:foodOnly?null:'Check in'}]}};
      };
    });

    const hash='ffffffff'+'0'.repeat(56);
    const url=base+'/cupcake/account?assistant=cupcake&tab=feed&shortcut=score';
    const writes=()=>page.evaluate(()=>window.widgetWrites);
    const box=page.getByRole('dialog',{name:'Today’s score'});
    const press=name=>box.getByRole('button',{name,exact:true}).click();
    const code=box.getByLabel('Widget pairing code');
    const view=async suffix=>{
      await page.goto(url+suffix);
      await box.waitFor();
      assert.equal(new URL(page.url()).hash,'');
      assert.equal(new URL(page.url()).searchParams.has('shortcut'),false);
      await box.locator('.cc-widget-steps li').first().waitFor();
      const count=await box.locator('.cc-widget-steps li').count();
      assert.ok(count>=1&&count<=3);
      const points=await box.locator('.cc-widget-score-value').innerText();
      assert.equal(points.trim(),(await page.locator('.nx-today-score').innerText()).trim().split(/\s+/)[0]);
      assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),0);
    };
    await view('');
    assert.equal(await code.count(),0);
    assert.deepEqual(await writes(),[]);
    await press('Close score');
    await box.waitFor({state:'hidden'});
    await view('#cw1.abc');
    assert.equal(await code.count(),0);
    await view('#cw1.'+hash);
    assert.deepEqual(await writes(),[]);
    const points=Number(await box.locator('.cc-widget-score-value').innerText());
    await code.fill('000000');
    await press('Show score on widget');
    await box.getByText(/Check the six digits/).waitFor();
    assert.deepEqual(await writes(),[]);
    await code.fill('967295');
    await press('Show score on widget');
    await page.waitForFunction(()=>window.widgetWrites.length>=2);
    const pair=await writes();
    assert.deepEqual(pair,[{action:'widget_score_link',device:hash},
      {action:'widget_score_publish',device:hash,day:'2026-11-12',points,provisional:true}]);
    await view('');
    await page.waitForFunction(()=>window.widgetWrites.length>=1);
    assert.equal((await writes())[0].action,'widget_score_publish');
    if (process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS,'summary-'+width+'.png')});
    await page.evaluate(()=>sessionStorage.setItem('fixture-food-only','1'));
    await view('');
    await box.getByText('Food log · 1/1 day',{exact:true}).waitFor();
    await box.getByText(/Logging only/).waitFor();
    assert.equal(await page.locator('.nx-today-score small').innerText(),'1/1 day');
    await page.waitForFunction(()=>window.widgetWrites.length>=1);
    assert.deepEqual((await writes())[0],{action:'widget_score_publish',device:hash,day:'2026-11-12',points:100,provisional:true});
    if (process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS,'food-log-'+width+'.png')});
    await box.getByText('Widget settings',{exact:true}).click();
    await press('Unlink widget');
    await page.waitForFunction(()=>window.widgetWrites.some(item=>item.action==='widget_score_unlink'));
    await box.getByText('Widget settings',{exact:true}).waitFor({state:'detached'});
    await view('');
    assert.deepEqual(await writes(),[]);
    await press('Open Clock');
    await page.locator('.cc-time-workspace').waitFor();
    assert.equal(await box.count(),0);
    const review=page.getByRole('region',{name:'Clock score',exact:true});
    await review.getByText('Food log · 1/1 day',{exact:true}).waitFor();
    await review.getByText('One meal or snack counts for the day.',{exact:true}).waitFor();
    assert.equal(await review.locator('.cc-period-ring strong').innerText(),'100');
    assert.ok(await review.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await review.locator('.cc-review-primary').click();
    await review.getByText(/Only logging counts here/).waitFor();
    if (process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS,'food-clock-'+width+'.png')});
    assert.equal(await page.evaluate(()=>window.accountFixture.micRequests),0);
    console.log('PASS widget score handoff, opt-in, exact parity, bounded payload, unlink and Clock at',width);
    await page.close();
  }
} finally {
  await browser?.close();
  await vite.close();
  rmSync(cacheDir,{force:true,recursive:true});
}
