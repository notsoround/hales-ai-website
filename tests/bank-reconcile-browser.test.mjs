// Real account UI with an isolated fixture. Never access bank, account or photo services.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-bank-layout-'));
const server = await createServer({
  cacheDir, envDir: false,
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  // A linked node_modules directory must still render the actual account fonts.
  server: { host: '127.0.0.1', port: 0, hmr: false,
    fs: { allow: [process.cwd(), realpathSync('node_modules/@fontsource')] } },
  plugins: [{ name: 'bank-layout-fixture', configureServer(vite) {
    vite.middlewares.use((request, _response, next) => {
      if (request.url?.split('?')[0] === '/cupcake/account') request.url = '/tests/account-receipt-navigation-preview.html';
      next();
    });
  } }],
});

async function visibleBeforeScrolling(control) {
  await control.waitFor();
  const stats = await control.evaluate(e => {
    const b = e.getBoundingClientRect();
    const dock = document.querySelector('.cc-account-nav')?.getBoundingClientRect().top || innerHeight;
    return {
      top: b.top, bottom: b.bottom, dock,
      fits: b.width > 0 && b.height >= 43 && b.left >= 0 && b.right <= innerWidth && b.bottom <= dock + 1 &&
        [b.top+3, b.top+b.height/2, b.bottom-3].every(y => e.contains(document.elementFromPoint(b.left + b.width/2,y))),
    };
  });
  assert.ok(stats.fits, JSON.stringify([await control.innerText(), stats]));
  return Math.round(stats.bottom);
}

try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const [engine, width, height, scheme] of [
    [chromium, 384, 752, 'dark'], [webkit, 320, 640, 'light'], [chromium, 1280, 800, 'light'],
  ]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width,height }, isMobile: width < 600,
        hasTouch: width < 600, serviceWorkers:'block', colorScheme:scheme, reducedMotion:'reduce' });
      page.setDefaultTimeout(8500);
      const errors = [], external = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('response', response => {
        if (response.request().resourceType() === 'font' && response.status() >= 400)
          errors.push('Fixture font failed to load (' + response.status() + ')');
      });
      await page.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.origin === base || ['data:', 'blob:'].includes(u.protocol)) return route.continue();
        external.push(u.origin);
        return route.abort();
      });
      await page.addInitScript(value => {
        localStorage.setItem('cupcake-account-scheme-v1',value);
        // Skip the unrelated audio draft import in the synthetic account.
        sessionStorage.setItem('synthetic-legacy-seeded','1');
      },scheme);
      const start = base + '/cupcake/account?tab=snap&view=receipts&reconcile=empty';
      const shot = async label => {
        if (process.env.CUPCAKE_LAYOUT_SHOTS) await page.screenshot({path:join(process.env.CUPCAKE_LAYOUT_SHOTS, label+'-'+width+'.png')});
      };
      await page.goto(start + '&receiptTab=bank');
      const bank = page.locator('.cc-bank-purchases:visible');
      const button = name => bank.getByRole('button', { name,exact:true });
      const row = bank.locator('.cc-bank-ledger-row').filter({hasText:'Marina Market'});
      await row.nth(1).waitFor({timeout:18000});
      assert.equal(await row.count(),2);
      assert.match(await row.first().innerText(),/Similar purchase/);
      assert.match(await row.nth(1).innerText(),/1042/);
      await shot('bank');
      await row.first().click();
      await button('Reconcile').waitFor();
      const dockY = await visibleBeforeScrolling(button('Reconcile'));
      await button('Reconcile').click();
      const search = button('Find a saved receipt');
      const add = bank.getByRole('link',{name:'Add a receipt'});
      await bank.getByText('No matching saved receipt found for this purchase.').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await shot('empty');
      const searchY = await visibleBeforeScrolling(search);
      const addY = await visibleBeforeScrolling(add);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
      await page.evaluate(() => {
        const respond = window.syntheticReceiptNavigation;
        window.syntheticReceiptNavigation = (owner, body) => {
          const data = respond(owner,body);
          if (body.action !== 'receipt_list' || !data) return data;
          const fresh = data.receipts[0];
          const extra = (i,fields) => ({...fresh, id:'receipt_' + String(i).padStart(32,'0'),
            total:5, grandTotal:5, subtotal:5, tip:0, ...fields});
          return { receipts:[
            extra(1,{merchant:'Café North'}),
            extra(2,{merchant:'Currency unknown',currency:null,total:24,grandTotal:24}),
            extra(3,{merchant:'Different currency',currency:'EUR',total:24,grandTotal:24}),
            extra(4,{merchant:'Excluded fixture',excludeFromTotals:true}),
            extra(5,{merchant:'Mixed fixture',paymentMethod:'mixed'}),
            extra(6,{merchant:'Duplicate fixture',duplicateOf:fresh.id}),
            extra(25,{merchant:'Old Pier',reviewArchivedAt:'2026-09-01T00:00:00Z'}),
            ...Array.from({length:10},(_,i)=>extra(i+7,{merchant:'Older market ' + i,date:'2020-01-01'})),
            ...data.receipts,
          ] };
        };
      });
      if (width < 600) await search.tap(); else await search.click();
      const input = bank.getByRole('searchbox');
      const pick = bank.getByRole('link',{name:/Marina Market/});
      await pick.waitFor();
      assert.equal(await input.evaluate(e=>e===document.activeElement),width>=600,'allow touch browsing before opening the keyboard');
      await shot('picker');
      await visibleBeforeScrolling(pick);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
      const options=bank.locator('.cc-receipt-finder .cc-bank-purchase-row');
      assert.equal(await options.count(),12);
      assert.match(await options.first().innerText(),/Marina Market/);
      const hidden=bank.locator('.cc-receipt-exclusions summary');
      await hidden.click();
      assert.match(await bank.locator('.cc-receipt-exclusions').innerText(),/Search to include archived receipts/);
      assert.match(await bank.locator('.cc-receipt-exclusions').innerText(),/1 already matched/);
      assert.match(await bank.locator('.cc-receipt-exclusions').innerText(),/1 awaiting a complete read/);
      assert.match(await bank.locator('.cc-receipt-exclusions').innerText(),/2 cash or other payment/);
      assert.match(await bank.locator('.cc-receipt-exclusions').innerText(),/2 duplicate or excluded/);
      await hidden.click();
      await button('Show more receipts').click();
      assert.equal(await options.count(),14);
      assert.equal(await bank.getByRole('link',{name:/Old Pier/}).count(),0);
      await button('Show 1 archived').click();
      await bank.getByRole('link',{name:/Archived.*Old Pier/}).waitFor();
      assert.equal(await options.count(),1);
      assert.equal(await input.inputValue(),'');
      await button('Hide archived').click();
      await pick.waitFor();
      assert.equal(await bank.getByRole('link',{name:/Old Pier/}).count(),0);
      await input.fill('old pier');
      await bank.getByRole('link',{name:/Archived.*Old Pier/}).waitFor();
      await input.fill('');
      await button('Same total 1').click();
      assert.equal(await options.count(),1);
      await button('±3 days 4').click();
      assert.equal(await options.count(),4);
      await button('All 14').click();
      await input.fill('cafe north');
      assert.equal(await options.count(),1);
      await input.fill('Marina $22.00');
      await pick.waitFor();
      assert.match(await pick.innerText(),/Printed \$22/);
      await input.fill('marina $21');
      await pick.waitFor();
      await input.fill('marina $24.00');
      await pick.click();
      const manual=page.getByRole('region',{name:'Confirm a manual match'});
      await manual.getByRole('button',{name:'Confirm this match'}).waitFor();
      await manual.getByRole('button',{name:'Choose another purchase'}).waitFor();
      await shot('review');
      await visibleBeforeScrolling(manual.getByRole('button',{name:'Confirm this match'}));
      await visibleBeforeScrolling(manual.getByRole('button',{name:'Choose another purchase'}));
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms),[]);
      if (width === 384) await page.getByRole('button',{name:'Back to bank purchase',exact:true}).click();
      else await page.goBack();
      await pick.and(page.locator(':focus')).waitFor();
      assert.equal(await input.inputValue(),'');
      await button('Back to purchase').click();
      await button('Reconcile').and(page.locator(':focus')).waitFor();
      await button('Reconcile').click();
      await add.click();
      await page.getByRole('button',{name:'Take receipt photo'}).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('receiptTab'),'uploads');
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms),[]);
      await page.goto(base + '/cupcake/account?tab=snap&view=receipts&transaction=synthetic-b-1042');
      await button('Reconcile').click();
      const suggestion = bank.getByRole('link',{name:/Marina Market/});
      await suggestion.waitFor();
      await shot('suggestion');
      await visibleBeforeScrolling(suggestion);
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms),[]);

      // A cleared queue can have plenty of archived receipts and no active choices.
      await page.goto(start + '&transaction=synthetic-a-1041');
      await button('Reconcile').click();
      await page.evaluate(() => {
        const respond = window.syntheticReceiptNavigation;
        window.receiptWrites = [];
        window.syntheticReceiptNavigation = (owner,body) => {
          if (/^receipt_(?!list$|get$|match_candidates$)/.test(body.action)) window.receiptWrites.push(body.action);
          const data = respond(owner,body);
          if (body.action !== 'receipt_list' || !data) return data;
          const [fresh, matched, cash, unread] = data.receipts;
          const archived = { reviewArchivedAt:'2026-09-01T00:00:00Z' };
          return {receipts:[
            ...Array.from({length:23},(_,i)=>({...matched, id:'receipt_'+String(i).padStart(32,'0'),
              matchedTransactionId:'synthetic-linked-'+i})),
            ...Array.from({length:9},(_,i)=>({...fresh, ...archived, id:'receipt_'+String(i+23).padStart(32,'0'),
              merchant:i===8 ? 'Juniper' : 'Pier '+i})),
            {...cash,...archived}, {...unread,...archived},
          ]};
        };
      });
      await search.click();
      const showArchive=button('Show 9 archived'), hideArchive=button('Hide archived');
      await showArchive.waitFor();
      assert.equal(await options.count(),0);
      await showArchive.click();
      await hideArchive.waitFor();
      assert.equal(await input.inputValue(),'');
      assert.equal(await options.count(),9);
      assert.equal(await options.filter({hasText:/Archived.*(?:Pier|Juniper)/}).count(),9);
      assert.equal(await options.filter({hasText:/Harbor Bakery|Cash only fixture|Unread fixture/}).count(),0);
      await shot('browse-archived');
      await hideArchive.click();
      await showArchive.waitFor();
      assert.equal(await options.count(),0);
      await input.fill('juniper');
      await bank.getByRole('link',{name:/Archived.*Juniper/}).waitFor();
      assert.equal(await options.count(),1);
      assert.equal(await showArchive.isVisible() || await hideArchive.isVisible(),false);
      await input.fill('');
      await showArchive.waitFor();
      assert.equal(await options.count(),0);
      assert.deepEqual(await page.evaluate(() => [window.receiptWrites,window.receiptNavFixture.confirms]),[[],[]]);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log('PASS',engine.name(),width,scheme,{dockY,searchY,addY});
    } finally { await browser.close(); }
  }
} finally { await server.close(); rmSync(cacheDir,{recursive:true,force:true}); }
