import assert from 'node:assert/strict';

// No signed-in fixture, provider calls, JavaScript, account cookies or mail delivery.
export async function publicPrivacy(browser, base) {
  const context = await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:650}});
  try {
    const other = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === base && /^\/cupcake-(privacy\.(css|html)|delete-account\.html|mascot-)/.test(url.pathname))
        return route.continue();
      other.push(url.pathname);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const response = await page.goto(base+'/cupcake-privacy.html');
    assert.equal(response.status(), 200);
    await page.getByRole('heading',{name:'Privacy policy',exact:true}).waitFor();
    await page.getByText('Apple Health, Health Connect and uploads',{exact:true}).click();
    const policy=await page.locator('main').innerText();
    assert.match(policy,/Android automatic steps are off by default.*Turn on automatic steps.*background read permission/);
    assert.match(policy,/last 24 hours of Health Connect steps.*linked account.*closed.*15 minutes.*manual upload/);
    assert.match(policy,/up to 30 days.*revoke access.*relink.*expires/);
    assert.match(policy,/Turn off automatic steps.*Disconnect health uploads/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.getByText('AI chat, photos and speech',{exact:true}).click();
    await page.getByText(/Daily carries audio/).waitFor();
    await page.getByRole('link',{name:'Request account and data deletion'}).click();
    await page.getByRole('heading',{name:'Delete your Cupcake account and data'}).waitFor();
    const draft = new URL(await page.getByRole('link',{name:'Open a deletion request in email'}).getAttribute('href'));
    assert.equal(draft.protocol,'mailto:');
    assert.equal(draft.pathname,'matt@hales.ai');
    assert.equal(draft.searchParams.get('subject'),'Delete my Cupcake account and data');
    assert.match(draft.searchParams.get('body'),/associated with it/);
    assert.doesNotMatch(draft.href,/ci_|@example|token|password|invite/);
    assert.equal(await page.locator('form,script,input').count(),0);
    await page.getByRole('link',{name:'Read the privacy policy'}).click();
    await page.getByRole('heading',{name:'Privacy policy',exact:true}).waitFor();
    assert.deepEqual(other,[]);
    assert.deepEqual(await context.cookies(),[]);
  } finally {await context.close();}
}

export async function privacyWindow(page, deletion = false) {
  const url = page.url();
  const trigger = page.getByRole('button',{name:deletion?/^(Delete account and data|Deletion help)$/:'Privacy policy',exact:true});
  const referers = [];
  const check = request => {
    if (/\/cupcake-(privacy|delete-account)\.html/.test(request.url()) && request.resourceType()==='document')
      referers.push(request.headers().referer);
  };
  page.on('request',check);
  try {
    await trigger.click();
    const modal = page.getByRole('dialog',{name:'Cupcake privacy and deletion'});
    const frame = modal.frameLocator('iframe');
    if (!deletion) {
      await frame.getByRole('heading',{name:'Privacy policy',exact:true}).waitFor();
      await frame.getByText('Where available',{exact:false}).first().waitFor({state:'attached'});
      await modal.getByRole('button',{name:'Delete account'}).click();
    }
    await frame.getByRole('heading',{name:'Delete your Cupcake account and data'}).waitFor();
    await frame.getByText(/Viewing this page sends no request/).waitFor();
    assert.equal(await frame.getByRole('link').count(),0);
    assert.equal(await modal.locator('iframe').getAttribute('sandbox'),'');
    assert.equal(await modal.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    await modal.getByRole('button',{name:'Done'}).click();
    await modal.waitFor({state:'hidden'});
    assert.equal(page.url(),url);
    assert.ok(referers.length>0 && referers.every(value=>!value));
  } finally {page.off('request',check);}
}
