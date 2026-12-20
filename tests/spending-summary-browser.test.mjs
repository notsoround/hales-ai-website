// Signed-in synthetic fixture, all external requests blocked.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-spending-'));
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
  // The default bank row and Labs breakdown both use the existing Today Clock snapshot.
  {
    const page = await browser.newPage({viewport:{width:384,height:752},timezoneId:'America/Chicago',serviceWorkers:'block'});
    page.setDefaultTimeout(9000);
    await page.route('**/*',r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
    await page.clock.setFixedTime(new Date('2026-11-12T16:00:00Z'));
    await page.addInitScript(() => {
      const owner='acc_synthetic_a', today='2026-11-12';
      localStorage.setItem('synthetic-account-server',owner);
      localStorage.setItem('cupcake-account-scheme-v1','dark');
      window.payCase='estimate';
      window.todayReads=0;
      window.syntheticReceiptNavigation = (id, b) => {
        if (id !== owner) throw Error('Unexpected account');
        if (b.action !== 'clock_period' && b.action !== 'spending_summary') return;
        const uccu=window.payCase.startsWith('uccu');
        const empty=window.payCase==='pending' || (uccu && window.payCase!=='uccu-posted'), over=window.payCase==='over';
        const day=empty?null:2050, week=over?84000:window.payCase==='refund'?-1500:15610;
        const bank={start:today,end:today,period:'custom',currency:'USD',pendingCents:empty?700:0,
          postedCents:day??0,cashCents:0,refundCents:0,netCents:day??0,foodNetCents:0,
          coverage:{status:'partial',bankComplete:false,unverifiedCurrencyCount:0,excludedNonUsdCount:0,unresolvedCount:0,unclassifiedCount:0},
          counts:{posted:empty?0:1,cash:0,pending:empty?1:0,refund:0},reconciliation:{eligible:0,matched:0,open:0,items:[]}};
        if (uccu) {
          const hold=empty?0:700;
          bank.coverage.unverifiedCurrencyCount=3;
          bank.counts.pending=hold?1:0;
          Object.assign(bank,{pendingCents:hold,bankPendingCents:hold,bankPendingCount:bank.counts.pending,
            alertPendingCents:0,alertPendingCount:0,receiptBackedAlertPendingCents:0,receiptBackedAlertPendingCount:0,
            unverifiedPendingAlertCount:3,uccuAlertPreview:{reportedHundredths:32109,count:window.payCase==='uccu-invalid'?2:3}});
        }
        if (b.action==='spending_summary') return {summary:{...bank,period:'day'}};
        window.todayReads++;
        const weeklyPay={start:'2026-11-09',end:today,weekToDate:true,partial:true,pendingCents:bank.pendingCents,
          spendCents:week,payCents:70000,spentPercent:week/700,remainingCents:70000-week,remainingPercent:(70000-week)/700,
          selectedSpendPercent:day===null || week<=0?null:100*day/week,sampleWeeks:4,basis:over?'payroll':'recentMedian'};
        const periodBudget={start:today,end:today,days:1,coveredDays:1,partial:true,estimated:!over,
          spendCents:day,budgetCents:10000,spentPercent:day===null?null:day/100,remainingCents:day===null?null:10000-day};
        const comparison=['missing','uccu-plain'].includes(window.payCase)?{}:{weeklyPay,periodBudget};
        return {start:today,end:today,timeZone:'America/Chicago',spending:{...bank,...comparison},history:{coverage:{goals:true},
          days:[{date:today,apps:[],steps:10,exerciseMinutes:null,screenMinutes:null,asleepMinutes:null,sessionMinutes:null,goalDone:true,goalText:'Check in'}]}};
      };
    });
    await page.goto(base+'/cupcake/account?tab=feed');
    const row=page.getByRole('group',{name:'Spent today'});
    const button=row.getByRole('button',{name:/^Spent today/});
    const guide=button.locator('.nx-pay-guide');
    await guide.waitFor();
    await page.locator('.nx-today-score').waitFor();
    assert.equal(await page.evaluate(()=>window.todayReads),1);
    assert.match(await button.getAttribute('aria-label'),/^Spent today \$20.50.*22.3% of estimated weekly pay.*\$100.00.*Partial.*Open bank purchases$/);
    await page.evaluate(()=>document.fonts.ready);
    let meterHeight;
    for (const width of [320,384,610,830,1280]) {
      await page.setViewportSize({width,height:800});
      const signals=page.locator('.nx-day-signals');
      await signals.evaluate(el=>el.scrollIntoView({block:'center'}));
      if (process.env.TODAY_SCREENSHOTS) await signals.screenshot({path:join(process.env.TODAY_SCREENSHOTS,'today-meter-'+width+'.png')});
      const fit=await row.evaluate(el=>[el,...el.querySelectorAll('b,em,small,.nx-pay-guide,.nx-pay-gauge')].every(item=>
        item.getBoundingClientRect().right<=el.getBoundingClientRect().right+1 && item.scrollWidth<=item.clientWidth+1));
      assert.ok(fit,'Spend row fits at '+width);
      if (width===384) meterHeight=await row.evaluate(el=>el.offsetHeight);
    }
    await page.evaluate(async()=>{
      (await import('/src/components/cupcake/todayGuidancePreference.ts')).writeTodayScore(false);
      (await import('/src/components/cupcake/labsFlags.ts')).writeLab('spending-summary',true);
    });
    await page.getByRole('button',{name:/^Spent today .*Open spending breakdown$/}).waitFor();
    const refresh=async mode=>{
      await page.evaluate(next=>{window.payCase=next;},mode);
      await row.getByRole('button',{name:/Refresh spending/}).click();
    };
    await refresh('over');
    await guide.getByText('120% weekly pay').waitFor();
    assert.equal(await button.getAttribute('data-over'),'true');
    assert.equal(await button.locator('circle[stroke-dasharray]').getAttribute('stroke-dasharray'),'100 100');
    await refresh('pending');
    await button.getByText('$7.00 pending').waitFor();
    await button.getByText('≈22.3% weekly pay').waitFor();
    assert.doesNotMatch(await button.innerText(),/\$0\.00/);
    await refresh('refund');
    await button.getByText('Net refund this week').waitFor();
    assert.equal(await button.locator('circle[stroke-dasharray]').count(),0);
    await refresh('missing');
    await guide.waitFor({state:'hidden'});
    await button.getByText('$20.50',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.todayReads),5);
    await page.setViewportSize({width:384,height:800});
    const plainHeight=await row.evaluate(el=>el.offsetHeight);
    assert.ok(meterHeight<=plainHeight+1,'Spend row height with meter '+meterHeight+' vs plain '+plainHeight);
    // Synthetic unverified amounts carry no currency and never change verified totals.
    const notice=button.locator('.cc-spend-uccu');
    const expectNotice=async target=>{
      await target.getByText('321.09 across 3 UCCU alerts').waitFor();
      await target.getByText('Currency unconfirmed · excluded from totals').waitFor();
      assert.ok(!(await target.innerText()).includes('$321.09'));
    };
    await refresh('uccu');
    await guide.waitFor();
    await expectNotice(button);
    assert.equal(await button.locator('b').innerText(),'Pending');
    assert.ok((await button.getAttribute('aria-label')).includes('321.09 across 3 UCCU alerts · Currency unconfirmed · excluded from totals'));
    for (const width of [320,384,610,830,1280]) {
      await page.setViewportSize({width,height:800});
      await notice.scrollIntoViewIfNeeded();
      if (process.env.TODAY_SCREENSHOTS) await row.screenshot({path:join(process.env.TODAY_SCREENSHOTS,'today-pending-'+width+'.png')});
      assert.ok(await row.evaluate(el=>[el,...el.querySelectorAll('.cc-spend-uccu,.cc-spend-uccu i')].every(item=>
        item.getBoundingClientRect().right<=el.getBoundingClientRect().right+1 && item.scrollWidth<=item.clientWidth+1)),
        'Unverified alert label and exclusion fit at '+width);
    }
    await page.setViewportSize({width:320,height:800});
    await button.click();
    const detail=page.getByRole('dialog',{name:'Spending breakdown'});
    await expectNotice(detail);
    assert.equal(await detail.locator('.cc-spend-total').innerText(),'Pending');
    assert.equal(await detail.getByText('Pending in verified USD').locator('..').locator('dd').innerText(),'$0.00');
    await detail.getByRole('button',{name:'Food',exact:true}).click();
    assert.equal(await detail.locator('.cc-spend-uccu').count(),0);
    await detail.getByRole('button',{name:'Back to Today'}).click();
    await refresh('uccu-posted');
    await button.getByText('$7.00 pending').waitFor();
    await expectNotice(button);
    assert.equal(await button.locator('b').innerText(),'$20.50');
    await refresh('uccu-invalid');
    await button.getByText('3 card alerts awaiting currency confirmation').waitFor();
    assert.equal(await notice.count(),0);
    await page.evaluate(async()=> (await import('/src/components/cupcake/labsFlags.ts')).writeLab('spending-summary',false));
    await page.getByRole('button',{name:/^Spent today .*Open bank purchases$/}).waitFor();
    await refresh('uccu-plain');
    await guide.waitFor({state:'hidden'});
    await expectNotice(button);
    assert.equal(await button.locator('b').innerText(),'Pending');
    assert.doesNotMatch(await button.innerText(),/Nothing reported|Day total so far/);
    await page.setViewportSize({width:384,height:800});
    // Load Clock inside the full account shell, where the larger bank breakdown type is also loaded.
    await page.goto(base+'/cupcake/account?tab=clock');
    const pay=page.locator('.cc-week-pay > summary');
    await pay.waitFor();
    for (const width of [320,384,1280]) {
      await page.setViewportSize({width,height:800});
      await page.evaluate(()=>document.fonts.ready);
      const reading=await pay.evaluate(el=>{
        const amount=el.querySelector('strong'), description=amount.nextElementSibling;
        return {main:parseFloat(getComputedStyle(amount).fontSize),guide:parseFloat(getComputedStyle(description).fontSize),
          height:el.offsetHeight,overflow:el.scrollWidth>el.clientWidth+1};
      });
      assert.ok(reading.guide<reading.main && reading.height<125 && !reading.overflow,
        'Full account Clock should emphasize the spend at '+width+' '+JSON.stringify(reading));
      if (process.env.TODAY_SCREENSHOTS) await pay.screenshot({path:join(process.env.TODAY_SCREENSHOTS,'account-guide-'+width+'.png')});
    }
    await page.close();
  }
  for (const [width,scheme] of [[360,'light'],[1280,'dark']]) {
    const page = await browser.newPage({viewport:{width,height:850},colorScheme:scheme,timezoneId:'America/Chicago',serviceWorkers:'block'});
    page.setDefaultTimeout(8000);
    await page.route('**/*',r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
    await page.clock.install({time:new Date('2026-11-12T16:00:00Z')});
    await page.addInitScript(scheme => {
      const owner = 'acc_synthetic_a', today='2026-11-12';
      localStorage.setItem('synthetic-account-server',owner);
      localStorage.setItem('cupcake-account-scheme-v1',scheme);
      localStorage.setItem('cupcake-account-v1:'+owner+':cupcake-labs-spending-summary','1');
      const entries = [{id:'cash-a',date:today,merchant:'Sample Bistro',amountCents:1250,category:'food',receiptId:null}];
      window.cashWrites = []; window.simulateLostReply = true;
      const pair = {receiptId:'r-retake', originalReceiptId:'r-original', merchant:'Fictional Corner Cafe', amountCents:350, decision:'review'};
      window.concurrentArrival = () => entries.push({id:'concurrent-cash',date:today,merchant:'Sample fair',amountCents:400,category:'other',receiptId:null});
      window.syntheticReceiptNavigation = (id,b) => {
        if (id !== owner) throw Error('Unexpected account');
        if (b.action === 'spending_summary') {
          const status = b.date === '2026-11-11' ? 'unavailable' : b.date === '2026-11-10' ? 'complete' : 'partial';
          const sum = entries.reduce((n,p) => n+p.amountCents,0);
          const current = b.date === today;
          const split = {bankPendingCents:current ? 200 : 0,bankPendingCount:current ? 1 : 0,
            alertPendingCents:current ? 500 : 0,alertPendingCount:current ? 2 : 0,
            receiptBackedAlertPendingCents:current ? 300 : 0,receiptBackedAlertPendingCount:current ? 1 : 0,
            unverifiedPendingAlertCount:3};
          return {summary:{period:b.period,end:b.date,start:b.period === 'week'?'2026-11-09':b.date,currency:'USD',
            postedCents:current ? 1000 : 0,cashCents:current ? sum : 0,refundCents:current ? 200 : 0,pendingCents:current ? 700 : 0,
            ...(b.date === '2026-11-10' ? {} : split),netCents:current ? 800+sum : 0,foodNetCents:current ? sum:0,
            coverage:{status,bankComplete:status==='complete',bankCheckedAt:'2026-11-12T15:30:00Z',
              unclassifiedCount:0,unresolvedCount:0,unverifiedCurrencyCount:status==='complete'?0:3}}};
        }
        if (b.action === 'cash_receipt_review_list') return {pairs:b.date === today ? [{...pair}] : []};
        if (b.action === 'cash_receipt_review_set') {
          if (b.receiptId !== pair.receiptId || b.originalReceiptId !== pair.originalReceiptId || b.expectedDecision !== pair.decision)
            throw Error('Stale comparison');
          pair.decision = b.decision === 'undo' ? 'review' : b.decision;
          return {ok:true};
        }
        if (b.action === 'cash_purchase_list') return {purchases:entries.filter(p => p.date===b.date)};
        if (b.action === 'receipt_list') return {receipts:['mixed','card','cash'].map((t,i) => ({
          id:'r'+i,date:today,merchant:'Sample receipt '+t,currency:'USD',status:'extracted',total:i===0 ? 18 : 12.50,printedPaymentMethod:t}))};
        if (b.action === 'cash_purchase_save') {
          window.cashWrites.push(b);
          let p = entries.find(p => p.id===b.requestId);
          if (!p) { p={id:b.requestId,date:b.date,merchant:b.merchant,amountCents:b.amountCents,category:b.category,receiptId:b.receiptId??null}; entries.push(p); }
          if (window.simulateLostReply) { window.simulateLostReply=false; throw Error('Simulated network loss after commit'); }
          return {purchase:p};
        }
        if (b.action === 'cash_purchase_attach') {
          window.cashWrites.push(b); const p=entries.find(p=>p.id===b.purchaseId); p.receiptId=b.receiptId; return {purchase:p};
        }
      };
    },scheme);
    await page.goto(base+'/cupcake/account?tab=feed');
    const trigger = page.getByRole('button',{name:/Spent today \$20.50. Recorded subtotal/});
    await trigger.getByText('$7.00 pending · 3 card alerts awaiting currency confirmation').waitFor();
    await trigger.click();
    const d=page.getByRole('dialog',{name:'Spending breakdown'});
    const activity = d.getByRole('region',{name:'Pending activity'});
    const amountAt = label => activity.locator('dl > div').filter({has:page.getByText(label,{exact:true})}).locator('dd').textContent();
    assert.equal(await amountAt('Bank holds (1)'),'$2.00');
    assert.equal(await amountAt('Card alerts in USD (2)'),'$5.00');
    assert.equal(await amountAt('Of those, backed by receipts (1)'),'$3.00');
    assert.equal(await amountAt('Pending in verified USD'),'$7.00');
    await activity.getByText('3 card alerts awaiting currency confirmation.').waitFor();
    await d.getByText(/Cupcake checked bank data Nov 12, 9:30 AM CST/).waitFor();
    await d.getByRole('button',{name:'Week',exact:true}).click();
    await d.getByText('Nov 9 – Nov 12 · Chicago').waitFor();
    await d.getByRole('button',{name:'Food',exact:true}).click();
    await d.getByText('$12.50',{exact:true}).waitFor();
    assert.equal(await d.getByText('Posted charges').count(),0,'All-spending components must not masquerade as food amounts');
    assert.equal(await activity.count(),0);
    await d.getByRole('button',{name:'All',exact:true}).click();
    await d.getByRole('button',{name:'Day',exact:true}).click();
    await d.getByRole('button',{name:'Previous day'}).click();
    await d.getByText('No total available',{exact:true}).waitFor();
    assert.equal(await d.getByText('$0.00',{exact:true}).count(),0);
    await d.getByRole('button',{name:'Previous day'}).click();
    await d.locator('.cc-spend-total').filter({hasText:'$0.00'}).waitFor();
    assert.equal(await activity.getByText(/Bank holds|Card alerts/).count(),0,'Legacy response has no source breakdown');
    await d.getByRole('button',{name:'Previous day'}).click();
    await activity.getByText('3 card alerts awaiting currency confirmation.').waitFor();
    await d.locator('.cc-spend-total').filter({hasText:/^Pending$/}).waitFor();
    assert.equal(await amountAt('Pending in verified USD'),'$0.00');
    await d.getByLabel('Spending through date').fill('2026-11-12');
    await d.getByText('Cash entries',{exact:false}).filter({has:page.locator('small')}).last().click();
    await d.getByRole('button',{name:'Attach receipt to Sample Bistro'}).click();
    let picker=d.getByLabel('Receipt to attach');
    await picker.locator('option[value="r2"]').waitFor({state:'attached'});
    assert.equal(await picker.locator('option[value="r1"]').count(),0);
    await picker.selectOption('r2');
    await d.getByRole('button',{name:'Attach receipt',exact:true}).click();
    await d.getByText('Receipt attached to the existing cash entry.').waitFor();
    await d.getByRole('button',{name:'Log cash',exact:true}).click();
    await d.getByLabel('Merchant or description').fill('Another lunch');
    await d.getByLabel('Amount (USD)').fill('12.50');
    assert.equal(await d.getByRole('button',{name:'Save cash purchase'}).isEnabled(),false);
    await d.getByRole('radio',{name:/This is a separate/}).check();
    await d.getByLabel('Category',{exact:true}).selectOption('food');
    picker=d.getByLabel('Receipt (optional)');
    await picker.selectOption('r0');
    assert.equal(await picker.locator('option[value="r2"]').count(),0,'Attached receipt is excluded');
    await d.getByRole('button',{name:'Save cash purchase'}).click();
    await d.getByRole('button',{name:'Retry save'}).click();
    await d.getByText('Cash purchase saved.').waitFor();
    const writes=await page.evaluate(()=>window.cashWrites);
    assert.equal(writes[0].action,'cash_purchase_attach'); assert.equal(writes.length,3);
    assert.deepEqual(writes[1],writes[2],'Lost reply must replay the same UUID and body');
    assert.deepEqual(writes[1].separateFromIds,['cash-a']);
    await d.locator('.cc-spend-total').filter({hasText:'$33.00'}).waitFor();
    assert.equal(await d.evaluate(el=>el.scrollWidth<=el.clientWidth),true,'Sheet fits viewport');
    // A concurrent arrival needs a new explicit decision, even when the previous list was empty.
    await d.getByRole('button',{name:'Log cash',exact:true}).click();
    await d.getByLabel('Amount (USD)').fill('4.00');
    await d.getByLabel('Merchant or description').fill('Sample fair');
    await page.evaluate(() => {
      const transport = window.fetch;
      window.fetch = async (input, init) => {
        if (init?.body && JSON.parse(init.body).action === 'cash_purchase_save') {
          window.fetch = transport; window.concurrentArrival();
          return new Response(JSON.stringify({ok:false,error:'cash_possible_duplicate'}),{status:409,headers:{'Content-Type':'application/json'}});
        }
        return transport(input, init);
      };
    });
    await d.getByRole('button',{name:'Save cash purchase'}).click();
    await d.getByRole('radio',{name:/Sample fair/}).waitFor();
    assert.equal(await d.getByRole('button',{name:'Save cash purchase'}).isEnabled(),false);
    await d.getByRole('radio',{name:/This is a separate/}).check();
    await d.getByRole('button',{name:'Save cash purchase'}).click();
    await d.locator('.cc-spend-total').filter({hasText:'$41.00'}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.cashWrites.at(-1).separateFromIds),['concurrent-cash']);
    await d.locator('summary').filter({hasText:'Compare receipt photos'}).click();
    const comparisons = d.getByRole('region',{name:'Cash receipt comparisons'});
    await comparisons.getByText('Fictional Corner Cafe · $3.50').waitFor();
    assert.match(await comparisons.getByRole('link',{name:'Compare photo'}).getAttribute('href'), /receipt=r-retake/);
    await comparisons.getByRole('button',{name:'Same purchase'}).click();
    await comparisons.getByText('Both photos kept under one purchase.').waitFor();
    await comparisons.getByRole('button',{name:'Undo decision'}).click();
    await comparisons.getByRole('button',{name:'Two purchases'}).click();
    await comparisons.getByText('Separate purchases',{exact:true}).waitFor();
    await d.getByRole('button',{name:'Back to Today'}).click();
    await page.getByRole('button',{name:/Spent today \$41.00/}).waitFor();
    await page.close();
  }
  console.log('PASS: spending day/week, unknown and real zero, food scope, cash/receipt attachment, deliberate duplicate choice, lost-reply replay and compact layouts.');
} finally { await browser?.close(); await vite.close(); rmSync(cacheDir,{recursive:true,force:true}); }
