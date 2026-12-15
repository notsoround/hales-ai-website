// Match deck: one receipt at a time with the possible bank match beside it, one confirm, arrows/swipe/keys to move,
// and every other route (other candidates, manual search, cash, the full receipt) still one tap away. Fictional data only.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { agreement } from '../src/components/cupcake/receiptFacts.ts';

// What the two sides agree on is stated from saved fields only.
const r = { id: 'receipt_x', status: 'extracted', merchant: 'Marina Market', date: '2026-11-27', currency: 'USD', total: 24, tax: null, tip: null, lineItems: [], matchedTransactionId: null, createdAt: '' };
const p = { transactionId: 'synthetic-a-1041', merchant: 'MARINA MARKET #12', date: '2026-11-29', authorizedDate: '2026-11-27', amount: 24, currency: 'USD', pending: false };
assert.deepEqual(agreement(r, p).map(c => [c.state, c.text]), [['yes', 'Same amount'], ['yes', 'Same merchant'], ['yes', 'Same day']]);
assert.deepEqual(agreement({ ...r, date: null, currency: null }, { ...p, authorizedDate: null, amount: 26, merchant: 'Harbor Bakery' }).map(c => [c.state, c.text]),
  [['no', 'Amount differs'], ['no', 'Merchant name differs'], ['gap', 'Receipt date not read']]);
assert.deepEqual(agreement({ ...r, date: '2026-11-20' }, { ...p, authorizedDate: null, currency: 'CAD' }).map(c => c.text), ['Currency differs', 'Same merchant', '9 days apart']);

const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-receipt-deck-'));
const server = await createServer({ cacheDir, define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS':'"true"' },
  plugins: [{ name:'synthetic-bank-workspace', configureServer(s) { s.middlewares.use((req,_res,next) => {
    if (req.url?.split('?')[0] === '/cupcake/account') req.url = '/tests/account-receipt-navigation-preview.html';
    next();
  }); } }], server: { host:'127.0.0.1', port:0, hmr:false, fs:{ allow:[process.cwd(), realpathSync('node_modules')] } } });
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const browser = await chromium.launch();
const shots = process.env.RECEIPT_DECK_SHOTS;
try {
  for (const width of [320, 384, 390, 1280]) {
    const open = async mode => {
      const context = await browser.newContext({ viewport: { width, height: width === 384 ? 752 : 845 }, serviceWorkers: 'block', hasTouch: width < 500 });
      const page = await context.newPage(); page.setDefaultTimeout(9000);
      const failures = []; page.on('pageerror', e => failures.push(e.message));
      await page.route('**/*', q => { const u = new URL(q.request().url()); return u.origin === base || u.protocol === 'data:' || u.protocol === 'blob:' ? q.continue() : q.abort(); });
      await page.goto(`${base}/cupcake/account?tab=library&view=receipts${mode ? '&reconcile=' + mode : ''}`);
      const workspace = page.locator('.cc-receipts:visible'), deck = workspace.getByRole('region', { name: 'Match receipts' });
      await deck.waitFor();
      return { context, page, workspace, deck, failures };
    };
    const tidy = async (page, label) => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${label} at ${width}px scrolls sideways`);
      const small = await page.evaluate(() => [...document.querySelectorAll('.cc-deck button')].filter(b => b.checkVisibility() && (b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44)).map(b => b.textContent || b.getAttribute('aria-label')));
      assert.deepEqual(small, [], `${label} at ${width}px has small touch targets`);
      if (shots) await page.screenshot({ path: path.join(shots, `${label.replace(/\W+/g, '-')}-${width}.png`), fullPage: true });
    };

    // 1. The deck finds the purchase itself; one tap confirms an exact match; the deck then says it is all caught up.
    {
      const { context, page, workspace, deck, failures } = await open('');
      const bank = deck.locator('.cc-deck-side.is-bank');
      await bank.getByText('Possible match · 1 of 2').waitFor();
      assert.match(await bank.innerText(), /Marina Market[\s\S]*\$24\.00[\s\S]*Posted .* · Ref c-a-1041/);
      assert.deepEqual(await deck.getByRole('list', { name: 'How they compare' }).getByRole('listitem').allInnerTexts(), ['Same amount', 'Same merchant', 'Same day']);
      await deck.getByText(/identical to another purchase, told apart only by the Ref/).waitFor();
      assert.equal(await deck.getByRole('button', { name: 'Next receipt' }).count(), 0, 'one receipt needs no pager');
      await tidy(page, 'deck exact');
      const controls = workspace.getByRole('group', { name: 'Filter saved receipts' }).getByRole('button');
      const positions = await controls.evaluateAll(buttons => buttons.map(b => {
        const { y, height, width } = b.getBoundingClientRect();
        return { y, height, width, fits: b.scrollWidth <= b.clientWidth + 1 };
      }));
      assert.equal(positions.length, 4);
      assert.ok(positions.every(p => p.y === positions[0].y && p.y < 400 && p.height >= 44 && p.width >= 44 && p.fits),
        'four filters fit together on the first screen');
      if (width === 384 || width === 390) {
        const button = await deck.getByRole('button', { name: 'Yes, it’s a match' }).boundingBox();
        const nav = await page.locator('nav.cc-nav').boundingBox();
        assert.ok(button && nav && button.y + button.height <= nav.y,
          'the confirm action is fully visible above the pinned mobile navigation before scrolling');
        const checks = deck.getByRole('list', { name: 'How they compare' }).getByRole('listitem');
        assert.equal(await checks.count(), 3);
        for (const check of await checks.all()) {
          const box = await check.boundingBox();
          assert.ok(box && box.y >= 0 && box.y + box.height <= button.y, 'checks appear above confirmation');
        }
        const warning = await deck.locator('.cc-deck-why').boundingBox();
        assert.ok(warning && warning.y + warning.height <= button.y, 'the duplicate-charge warning stays above confirmation');
        await deck.getByRole('button', { name: 'Open receipt' }).click();
        await workspace.locator('.cc-receipt-extra > summary').click();
        const merchantUrl = page.url();
        await workspace.getByRole('link', { name: 'Groceries & pantry' }).click();
        await page.getByRole('tab', { name: 'Groceries', selected: true }).waitFor();
        await page.goBack();
        await workspace.locator('.cc-receipt-selected').getByRole('heading', { name: 'Marina Market' }).waitFor();
        assert.equal(page.url(), merchantUrl);
        await workspace.getByRole('button', { name: 'Close receipt', exact: true }).click();
        await deck.getByRole('button', { name: 'Yes, it’s a match' }).waitFor();
      }
      // "Not this one" shows the other candidate without leaving the card.
      await deck.getByRole('button', { name: 'Not this one' }).click();
      await bank.getByText('Possible match · 2 of 2').waitFor();
      assert.match(await bank.innerText(), /Ref c-b-1042/);
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms), []);
      await deck.getByRole('button', { name: 'Yes, it’s a match' }).click();
      await deck.getByText('All caught up.').waitFor();
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms), ['synthetic-b-1042']);
      await tidy(page, 'deck done');
      // The matched receipt links to that purchase, as before.
      await workspace.getByRole('button', { name: /Marina Market/ }).first().click();
      await workspace.getByText(/Bank purchase: Marina Market .* Ref c-b-1042/).waitFor();
      assert.deepEqual(failures, []); await context.close();
    }

    // 2. Several receipts: arrows, keys and swipe move between them; a receipt with nothing to offer says so and routes to search.
    {
      const { context, page, workspace, deck, failures } = await open('empty');
      await deck.getByText('2 to match').waitFor();
      const card = deck.getByRole('group');
      assert.match(await card.getAttribute('aria-label'), /Receipt 1 of 2: Marina Market/);
      const bank = deck.locator('.cc-deck-side.is-bank');
      await bank.getByText('Possible match · 1 of 2').waitFor();   // found by merchant and amount although the automatic search suggested nothing
      await deck.getByText('Same merchant name and amount', { exact: false }).first().waitFor();
      await tidy(page, 'deck leads');
      if (width === 384) {
        const nav = await page.locator('nav.cc-nav').boundingBox();
        const magnifier = await deck.getByRole('button',{name:'Search bank purchases'}).boundingBox();
        assert.ok(magnifier && nav && magnifier.y + magnifier.height <= nav.y, 'browse is visible even with several receipts');
      }
      await deck.getByRole('button', { name: 'Next receipt' }).click();
      await card.getByText('Cash only fixture').waitFor();
      await bank.getByText('Nothing yet').waitFor();
      await tidy(page, 'deck nothing');
      await deck.getByRole('button', { name: 'Previous receipt' }).focus();
      await page.keyboard.press('ArrowLeft');
      await card.getByText('Marina Market').first().waitFor();
      await page.keyboard.press('ArrowRight');
      await card.getByText('Cash only fixture').waitFor();
      // Swipe back with a finger or a mouse drag.
      await bank.getByText('Nothing yet').waitFor();
      const pair = deck.locator('.cc-deck-pair');
      await pair.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
      const box = await pair.boundingBox();
      await page.mouse.move(box.x + 40, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 180, box.y + 24, { steps: 4 }); await page.mouse.up();
      await card.getByText('Marina Market').first().waitFor();
      // Both tries exhausted: the card offers search instead of a dead end.
      await deck.getByRole('button', { name: 'Not this one' }).click();
      await deck.getByRole('button', { name: 'Not a match' }).click();
      await bank.getByText('None of those').waitFor();
      await deck.getByRole('button', { name: 'Search bank purchases' }).click();
      await workspace.getByRole('search', { name: 'Find a bank purchase' }).waitFor();
      await workspace.getByRole('button', { name: 'Close receipt' }).click();
      // A lead requires deliberate manual review; opening it never silently acknowledges differences.
      await deck.getByRole('button', { name: 'Show them again' }).click();
      assert.equal(await deck.getByRole('button', { name: 'Yes, it’s a match' }).count(), 0);
      await deck.getByRole('button', { name: 'Review differences' }).click();
      const review = workspace.getByRole('region', { name: 'Confirm a manual match' });
      await review.waitFor();
      assert.match(await review.innerText(), /Ref c-a-1041/);
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms), []);
      await tidy(page, 'lead selected');
      await review.getByRole('button', { name: 'Choose another purchase' }).click();
      const manual = workspace.getByRole('search', { name: 'Find a bank purchase' });
      await manual.waitFor();
      const first = workspace.locator('button.cc-bank-purchase-row').filter({hasText:'1041'});
      await first.waitFor();
      await tidy(page, 'recent purchases');
      assert.equal(await workspace.locator('button.cc-bank-purchase-row:disabled').filter({hasText:'Already linked'}).count(),1);
      await manual.getByRole('searchbox').fill('marina');
      await manual.getByRole('button', { name: 'Search purchases' }).click();
      await first.click();
      await review.getByRole('button', { name: 'Confirm this match' }).click();
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms), ['synthetic-a-1041']);
      await workspace.getByRole('button', { name: 'Close receipt' }).click();
      await card.getByText('Cash only fixture').waitFor();
      // Cash and the full receipt stay one tap away.
      await deck.getByRole('button', { name: 'Open receipt' }).click();
      await workspace.locator('.cc-receipt-selected').getByRole('heading', { name: 'Cash only fixture' }).waitFor();
      await workspace.getByRole('button', { name: 'Close receipt' }).click();
      await deck.getByRole('button', { name: 'Paid with cash' }).click();
      await deck.getByText('All caught up.').waitFor();
      assert.deepEqual(failures, []); await context.close();
    }

    // A weak same-merchant lead is explicitly neutral and cannot be linked from the deck.
    {
      const { context, page, workspace, deck, failures } = await open('weak');
      await deck.getByText('Amount differs', {exact:true}).waitFor();
      await deck.getByText('13 days apart', {exact:true}).waitFor();
      assert.equal(await deck.getByRole('button', {name:'Yes, it’s a match'}).count(), 0);
      const review = deck.getByRole('button', {name:'Review differences'});
      assert.equal(await review.evaluate(el=>el.classList.contains('cc-primary')),false);
      await deck.getByRole('button', {name:'Not this one'}).click();
      await review.click();
      const picked = workspace.getByRole('region', { name:'Confirm a manual match' });
      await picked.waitFor();
      assert.match(await picked.innerText(), /Ref c-b-1042/);
      assert.match(await picked.innerText(), /Amount differs/);
      assert.match(await picked.innerText(), /13 days apart/);
      await tidy(page, 'weak lead selected');
      assert.deepEqual(await page.evaluate(()=>window.receiptNavFixture.confirms),[]);
      assert.deepEqual(failures,[]); await context.close();
    }

    if (width === 320 || width === 384) {
      // Browsing a suggested candidate preserves its identity, even before acknowledgment.
      const { context, page, workspace, deck, failures } = await open('picker');
      await deck.getByRole('button',{name:'Not this one'}).click();
      await deck.getByRole('button',{name:'Review differences'}).click();
      const checked = workspace.getByRole('radio',{checked:true});
      await checked.waitFor();
      assert.match(await checked.evaluate(e => e.closest('label').innerText), /1042/);
      assert.equal(await workspace.getByRole('button',{name:'Confirm selected match'}).isDisabled(), true);
      await workspace.getByRole('button',{name:'Close receipt'}).click();
      await deck.getByRole('button',{name:'Search bank purchases'}).click();
      const manual = workspace.getByRole('search',{name:'Find a bank purchase'});
      const rows = workspace.getByRole('group',{name:'Matching bank purchases'});
      const row = ref => rows.getByRole('button').filter({hasText:ref});
      await row('1041').waitFor();
      for (const reason of ['Pending','Already linked','Removed by bank','Link needs review'])
        assert.equal(await row(reason).isDisabled(),true,reason+' may not be linked');
      await rows.getByRole('button',{name:'Show more results'}).click();
      await row('1042').waitFor();
      assert.equal(await row('1041').count(),1,'repeated rows from pagination stay unique');
      for (const [label,term,count] of [['Amount','24.00',2],['Merchant','Marina Market',2],['Date',new Date().toISOString().slice(0,10),3]]) {
        const chip = manual.getByRole('button',{name:label});
        assert.equal(await chip.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight <= 46),true,label+' shortcut fits');
        await chip.click();
        await manual.getByRole('button',{name:label,pressed:true}).waitFor();
        assert.equal(await manual.getByRole('searchbox').inputValue(),term);
        assert.equal(await rows.getByRole('button').count(),count);
      }
      await row('1042').click();
      await workspace.getByRole('button',{name:'Back to results'}).click();
      await row('1042').and(page.locator(':focus')).waitFor();
      await manual.getByRole('searchbox').fill('changed');
      assert.equal(await rows.count(),0,'changing the search removes stale selectable rows');
      assert.deepEqual(await page.evaluate(() => window.receiptNavFixture.confirms),[]);
      assert.deepEqual(failures,[]); await context.close();
    }

    // 3. A receipt with gaps shows them as gaps on the card, beside the lead the server offered.
    {
      const { context, page, workspace, deck, failures } = await open('partial');
      await deck.locator('.cc-deck-side.is-bank').getByText('Possible match').waitFor();
      await deck.getByText('Date not read', { exact: true }).waitFor();
      await deck.getByText('Receipt date not read').waitFor();
      await tidy(page, 'deck partial');
      assert.deepEqual(failures, []); await context.close();
      void workspace;
    }
  }
  console.log('PASS: match deck shows one receipt with its possible bank match, confirms exact candidates in one tap, requires manual review for leads, cycles candidates, moves by arrows, keys and swipe, routes to search, cash and the full receipt, at 320, 384, 390 and 1280 px. Synthetic only.');
} finally { await browser.close(); await server.close(); rmSync(cacheDir, { recursive: true, force: true }); }
