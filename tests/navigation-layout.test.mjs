// Real roots and styles; reuse the existing synthetic API/media fixtures only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir, tmpdir} from 'node:os';
import {mkdtempSync, realpathSync, rmSync} from 'node:fs';
import path from 'node:path';
import {createServer} from 'vite';

const require = createRequire(import.meta.url);
const {chromium, webkit} = require(process.env.PLAYWRIGHT_MODULE || path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const cacheDir = mkdtempSync(path.join(tmpdir(), 'cupcake-navigation-'));
const server = await createServer({cacheDir, define: {'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': JSON.stringify('true')},
  plugins: [{name: 'synthetic-navigation-roots', configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const pathname = req.url?.split('?')[0];
      if (pathname === '/cupcake') req.url = '/tests/assistant-integration-preview.html';
      if (pathname === '/cupcake/account') req.url = '/tests/account-browser-preview.html';
      next();
    });
  }}], server: {host: '127.0.0.1', port: 0, hmr: false, fs: {allow: [process.cwd(), realpathSync('node_modules')]}}});
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const engine = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium;
const browser = await engine.launch({headless: true});
const start = performance.now();
let geometryChecks = 0, paletteChecks = 0, calendarChecks = 0, searchChecks = 0, weekChecks = 0;
const nav = page => page.getByRole('navigation', {name: 'Cupcake', exact: true});
const button = (page, name) => nav(page).getByRole('button', {name, exact: true});
const accountLabels = ['Today', 'Clock', 'Camera', 'Talk', 'Fitness'];
const settle = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
});
const closeTo = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1, `${label}: ${actual} vs ${expected}`);

async function openMenuChoice(page, name) {
  await page.getByRole('button', {name: 'Open menu', exact: true}).click();
  await page.locator('[aria-label="Cupcake menu"]').getByText(name, {exact: true}).click();
}

async function openSettings(page, account) {
  if (account) await openMenuChoice(page, 'Settings');
  else await page.locator('.cc-settings > summary').click();
}

async function checkLibrarySearch(page) {
  const search = await page.locator('.cc-library-search .cc-secondary').evaluate(element => {
    const lines = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()).flatMap(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].map(rect => rect.top);
    });
    return {text: element.textContent.trim(), lines: new Set(lines).size, scroll: element.scrollWidth, client: element.clientWidth};
  });
  assert.equal(search.text, 'Search');
  assert.equal(search.lines, 1, 'Library Search text stays on one line');
  assert.ok(search.scroll <= search.client, 'Library Search label fits its button');
  searchChecks++;
}

async function measure(page, width, count, account) {
  await page.setViewportSize({width, height: 900});
  await settle(page);
  const layout = await page.evaluate(() => {
    const rect = element => {const r = element.getBoundingClientRect(); return {left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height};};
    const navigation = document.querySelector('.cc-nav');
    const headerControls = ['.cc-header-home', '.cc-header-note', '.nx-notif-btn', 'button[aria-label="Open menu"]'].map(selector => document.querySelector(selector));
    const homeLabel = document.querySelector('.cc-header-home-copy small');
    const cameraIcon = navigation.querySelector('[data-nav=snap] .cc-account-nav-icon');
    const talkIcon = navigation.querySelector('[data-nav=talk] .cc-account-nav-icon');
    const items = navigation.querySelector('.cc-account-nav-items');
    const notice = navigation.querySelector('#cupcake-voice-terms');
    return {inner: innerWidth, scroll: document.documentElement.scrollWidth, nav: rect(navigation),
      buttons: [...navigation.querySelectorAll('button')].map(element => ({...rect(element), name: element.textContent.trim(), scroll: element.scrollWidth, client: element.clientWidth})),
      cameraIcon: cameraIcon && rect(cameraIcon), talkIcon: talkIcon && rect(talkIcon),
      items: items && rect(items), notice: notice && rect(notice),
      headerControls: headerControls.filter(Boolean).map(rect), homeLabel: homeLabel && {...rect(homeLabel), text:homeLabel.textContent.trim()},
      shell: rect(document.querySelector('.cc-shell')), header: rect(document.querySelector('.cc-top'))};
  });
  assert.equal(layout.inner, width, 'CSS viewport width');
  assert.ok(layout.scroll <= width, `${count} tabs/${width}px: document overflow ${layout.scroll}`);
  assert.equal(layout.buttons.length, count);
  closeTo(layout.nav.left, 0, 'navigation left edge');
  if (account) {
    assert.deepEqual(layout.buttons.map(item => item.name), accountLabels);
    assert.ok(layout.cameraIcon.width > layout.talkIcon.width, 'Camera is the visually primary action');
    assert.equal(layout.headerControls.length, 4, 'Home, Quick note, notifications and menu are available');
    for (const [index, target] of layout.headerControls.entries()) {
      assert.ok(target.width >= 44 && target.height >= 44, 'header controls keep a 44 px minimum target');
      assert.ok(target.left >= 0 && target.right <= width, 'header controls stay within the viewport');
      if (index) assert.ok(target.left >= layout.headerControls[index - 1].right, 'header controls do not overlap');
    }
    assert.equal(layout.homeLabel.text, 'Today');
    assert.ok(layout.homeLabel.width >= 32 && layout.homeLabel.height >= 11, 'Home label remains visible');
  }
  if (width < 1024) {
    closeTo(layout.nav.right, width, 'bottom navigation fills viewport');
    closeTo(layout.nav.bottom, 900, 'bottom navigation hugs viewport');
    if (account) {
      const camera = layout.buttons[2];
      closeTo(layout.nav.height, layout.notice ? 114 : 70, 'phone dock fits its reserved space');
      closeTo((camera.left + camera.right) / 2, width / 2, 'Camera is centered');
      assert.ok(layout.cameraIcon.top <= layout.items.top, 'Camera rises above the action row');
      if (layout.notice) closeTo(layout.notice.bottom, layout.items.top, 'voice terms sit directly above the actions');
      assert.ok(layout.talkIcon.left >= layout.cameraIcon.right, 'Talk sits immediately right of Camera without overlap');
      for (const [index, item] of layout.buttons.entries()) {
        assert.ok(item.width >= 44 && item.height >= 44 && item.scroll <= item.client, 'touch target and label fit');
        closeTo(item.width, camera.width, 'equal navigation columns');
        closeTo(item.bottom, layout.nav.bottom, 'button bottom edge');
        if (index) assert.ok(item.left >= layout.buttons[index - 1].right - 1, 'neighbouring controls do not overlap');
      }
    } else for (const [index, item] of layout.buttons.entries()) {
      closeTo(item.width, width / count, `tab ${index} equal allocation`);
      closeTo(item.left, index * width / count, `tab ${index} left edge`);
      closeTo(item.bottom, layout.nav.bottom, `tab ${index} bottom edge`);
      assert.ok(item.height >= 44 && item.scroll <= item.client, 'touch target and label fit');
    }
  } else {
    closeTo(layout.nav.width, 220, 'desktop sidebar width');
    closeTo(layout.nav.top, 0, 'sidebar top edge');
    closeTo(layout.nav.bottom, 900, 'sidebar bottom edge');
    closeTo(layout.header.left, layout.shell.left, 'desktop header and content align');
    assert.ok(layout.shell.left >= layout.nav.right && layout.shell.right <= width, 'content fits beside sidebar');
    for (const [index, item] of layout.buttons.entries()) {
      assert.ok(item.left >= layout.nav.left && item.right <= layout.nav.right, 'button stays in sidebar');
      closeTo(item.left, layout.buttons[0].left, 'sidebar button alignment');
      if (index) assert.ok(item.top >= layout.buttons[index - 1].bottom, 'sidebar stacks buttons vertically');
    }
  }
  geometryChecks++;
}

async function tokens(page) {
  return page.evaluate(() => {
    const app = document.querySelector('.cc-app'), probe = document.createElement('i');
    app.append(probe);
    const resolved = name => {probe.style.color = `var(${name})`; return getComputedStyle(probe).color;};
    const result = {active: resolved('--cc-pink-bright'), inactive: resolved('--cc-text-3'), wash: resolved('--cc-accent-wash'),
      noirActive: resolved('--nx-ink'), noirInactive: resolved('--nx-ink-3'),
      dockText: resolved('--cc-text'), dockMuted: resolved('--cc-text-2'), accent: resolved('--cc-pink'), accentInk: resolved('--cc-ink')};
    probe.remove(); return result;
  });
}

async function assertPalette(page, expected, current, expanded = false, account = false) {
  if (account) await page.mouse.move(page.viewportSize().width - 12, 100);
  await settle(page);
  await nav(page).evaluate(element => Promise.all(element.getAnimations({subtree: true})
    .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => {}))));
  if (!account) await page.waitForFunction(({active, inactive, wash}) => [...document.querySelectorAll('.cc-nav button')].every(element => {
    const selected = element.hasAttribute('aria-current') || element.getAttribute('aria-expanded') === 'true';
    const style = getComputedStyle(element);
    return style.color === (selected ? active : inactive) && (!selected || style.backgroundColor === wash);
  }), expected);
  const state = await nav(page).getByRole('button').evaluateAll(elements => elements.map(element => {
    const style = getComputedStyle(element);
    const icon = element.querySelector('.cc-account-nav-icon');
    const iconStyle = icon && getComputedStyle(icon);
    return {
      name: element.textContent.trim(), current: element.getAttribute('aria-current'), expanded: element.getAttribute('aria-expanded'),
      color: style.color, background: style.backgroundColor,
      iconColor: iconStyle?.color, iconFill: iconStyle?.backgroundColor, iconRing: iconStyle?.boxShadow, iconOutline: iconStyle?.outlineStyle,
    };
  }));
  assert.deepEqual(state.filter(item => item.current).map(item => item.name), [current], 'one underlying current page');
  for (const item of state) {
    if (account) {
      const isTalk = item.name === 'Talk';
      const isCamera = item.name === 'Camera';
      assert.equal(item.color, (isTalk || isCamera || item.name === current) ? expected.dockText : expected.dockMuted, `${item.name} dock color`);
      if (isCamera) {
        assert.equal(item.iconColor, expected.accentInk, 'Camera uses contrasting foreground');
        assert.equal(item.iconFill, expected.accent, 'Camera has the solid action fill');
        assert.equal(item.iconOutline === 'solid', current === 'Camera', 'Camera shows its current-page ring');
      } else if (isTalk) {
        assert.equal(item.iconColor, expected.accent, 'Talk handset follows its theme');
        assert.equal(item.iconFill, expected.wash, 'Talk stays distinct beside the solid Camera');
        assert.equal(item.iconRing !== 'none', expanded, 'Talk ring reflects expanded state');
      } else if (item.name === current) assert.equal(item.iconColor, expected.accent, 'current page stays marked when Talk is open');
    } else {
      const active = item.name === current || (item.name === 'Assistant' && expanded);
      assert.equal(item.color, active ? expected.active : expected.inactive, `${item.name} palette color`);
      if (active) assert.equal(item.background, expected.wash, `${item.name} active wash`);
    }
  }
  assert.equal(state.find(item => item.name === (account ? 'Talk' : 'Assistant')).expanded, String(expanded));
  paletteChecks++;
}

try {
  for (const account of [false, true]) {
    const context = await browser.newContext({viewport: {width: 390, height: 900}, serviceWorkers: 'block', reducedMotion: 'reduce'});
    try {
      const external = [], errors = [];
      await context.route('**/*', route => {
        if (new URL(route.request().url()).origin === base) return route.continue();
        external.push(route.request().url()); return route.abort();
      });
      // The existing account fixture's empty-grant response keeps Reports local.
      await context.exposeFunction('syntheticCoachServer', async (_owner, route) => {
        assert.equal(route, 'coach/grants/received');
        return {status: 200, value: {ok: true, grants: []}};
      });
      // Layout checks do not exercise the separate legacy IndexedDB migration fixture.
      if (account) await context.addInitScript(() => sessionStorage.setItem('synthetic-legacy-seeded', '1'));
      const page = await context.newPage(); page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base + (account ? '/cupcake/account' : '/cupcake'), {waitUntil: 'domcontentloaded', timeout: 45000});
      if (account) {
        await page.getByLabel('Email', {exact: true}).fill('b@example.invalid');
        await page.getByLabel('Password', {exact: true}).fill('Synthetic password 123!');
        await page.getByRole('button', {name: 'Sign in', exact: true}).click();
      }
      await button(page, 'Today').waitFor();
      const cameraKey = button(page, account ? 'Camera and food log' : 'Food');
      await cameraKey.waitFor();
      assert.equal(await cameraKey.innerText(), account ? 'Camera' : 'Food');
      const assistantLabel = account ? 'Talk' : 'Assistant';
      const labels = account ? accountLabels : ['Today', 'Food', 'Library', 'Assistant'];
      assert.deepEqual(await nav(page).getByRole('button').allTextContents(), labels);
      for (const width of [320, 390, 430, 768, 1023, 1024, 1440]) await measure(page, width, labels.length, account);

      const paletteByAppearance = new Map();
      for (const width of [390, 1440]) {
        await page.setViewportSize({width, height: 900});
        for (const appearance of ['caribbean', 'rose']) {
          await openSettings(page, account);
          const appearanceGroup = page.locator('.cc-settings-group > summary').filter({ hasText: /^Appearance$/ });
          if (!await appearanceGroup.evaluate(summary => summary.parentElement.open)) await appearanceGroup.click();
          await page.getByRole('combobox', {name: 'Assistant appearance'}).selectOption(appearance);
          await page.getByRole('button', {name: 'Close settings', exact: true}).click();
          assert.equal(await page.locator('.cc-app').getAttribute('data-appearance'), appearance);
          const expected = await tokens(page);
          assert.notEqual(expected.active, expected.inactive, 'selection remains distinguishable');
          if (paletteByAppearance.has(appearance)) assert.deepEqual(expected, paletteByAppearance.get(appearance), 'appearance tokens stay stable across phone and desktop');
          else paletteByAppearance.set(appearance, expected);
          if (appearance === 'rose') assert.notDeepEqual(expected, paletteByAppearance.get('caribbean'), 'appearance changes the palette');
          for (const label of labels.filter(label => label !== assistantLabel)) {
            if (account && label === 'Camera') {
              // The account Camera key opens the camera. Use Today's Food log link
              // to exercise its selected nav state without acquiring a camera in this test.
              await button(page, 'Today').click();
              const today = page.getByRole('region', {name: 'Today at a glance', exact: true});
              // An empty account keeps its drills under Unavailable readings.
              const missing = today.locator('.nx-md-unavailable');
              await missing.locator('summary').click();
              await missing.getByRole('region', {name: 'Calories', exact: true}).getByRole('button', {name: 'Open food log', exact: true}).click();
            } else await button(page, label).click();
            if (account && label === 'Clock') {
              assert.equal(new URL(page.url()).searchParams.get('tab'), 'clock');
              await page.getByRole('heading', {name: 'Clock', exact: true}).waitFor();
            }
            await assertPalette(page, expected, label, false, account);
            if (label === 'Library' && width === 1440) await checkLibrarySearch(page);
            if (label === 'Food' || label === 'Camera') {
              const scale = page.getByRole('group', {name: 'Calendar scale'});
              await scale.getByRole('button', {name: 'Month', exact: true}).click();
              assert.equal(await scale.getByRole('button', {name: 'Month', exact: true}).getAttribute('aria-pressed'), 'true');
              const colors = await scale.getByRole('button').evaluateAll(elements => elements.map(element => ({
                selected: element.getAttribute('aria-pressed') === 'true', color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor,
              })));
              for (const color of colors) assert.equal(color.color, color.selected ? (account ? expected.noirActive : expected.active) : (account ? expected.noirInactive : expected.inactive), 'calendar scale follows appearance tokens');
              assert.equal(colors.find(color => color.selected).background, account ? 'rgba(255, 255, 255, 0.05)' : expected.wash);
              calendarChecks++;
            }
            // Compact live controls are covered by the signed-in voice journey. This
            // loop covers passive account destinations and keeps the legacy toggle check.
            if (account) continue;
            const assistant = button(page, 'Assistant');
            assert.equal(await assistant.getAttribute('aria-controls'), 'cupcake-assistant');
            await assistant.click();
            await page.locator('#cupcake-assistant.is-panel').waitFor();
            const underlying = label;
            await assertPalette(page, expected, underlying, true, account);
            await assistant.press('Enter');
            await assertPalette(page, expected, underlying, false, account);
            assert.equal(await page.locator('#cupcake-assistant.is-panel').isVisible(), false);
          }
          if (account && width === 1440) {
            await openMenuChoice(page, 'Library');
            await checkLibrarySearch(page);
          }
          // Give each set of accelerated UI transitions its own WebKit history document.
          if (engine === webkit) {
            await page.reload({waitUntil: 'domcontentloaded', timeout: 45000});
            await button(page, 'Today').waitFor();
          }
        }
      }
      await button(page, 'Today').click();
      if (account) await page.getByRole('button', {name:'More on Today', exact:true}).click();
      await page.getByRole('button', {name: 'All signals', exact: true}).click();
      assert.equal(new URL(page.url()).searchParams.get('tab'), 'week');
      await assertPalette(page, paletteByAppearance.get('rose'), 'Today', false, account); weekChecks++;
      if (account) {
        await page.goBack();
        const more = page.getByRole('button', {name:'More on Today', exact:true});
        await more.waitFor();
        assert.equal(await more.getAttribute('aria-expanded'), 'true', 'Back keeps the timeline open');
        await page.getByRole('button', {name:'All signals', exact:true}).click();
      }
      await button(page, 'Today').focus();
      await page.keyboard.press(engine === webkit ? 'Alt+Tab' : 'Tab');
      if (account) {
        assert.equal(await button(page, 'Clock').evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
        await page.keyboard.press(engine === webkit ? 'Alt+Tab' : 'Tab');
      }
      const focus = await cameraKey.evaluate(element => ({focused: element === document.activeElement, visible: element.matches(':focus-visible'), width: getComputedStyle(element).outlineWidth, offset: getComputedStyle(element).outlineOffset}));
      assert.deepEqual(focus, {focused: true, visible: true, width: account ? '2px' : '3px', offset: account ? '-2px' : '-4px'});
      if (account) {
        const talk = button(page, 'Talk to Cupcake');
        assert.equal(await talk.getAttribute('aria-controls'), 'cupcake-live-call');
        await page.keyboard.press(engine === webkit ? 'Alt+Tab' : 'Tab');
        assert.equal(await talk.evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
        await button(page, 'Today').click();
        await openSettings(page, account);
        const appearanceGroup = page.locator('.cc-settings-group > summary').filter({hasText: /^Appearance$/});
        if (!await appearanceGroup.evaluate(summary => summary.parentElement.open)) await appearanceGroup.click();
        await page.getByRole('group', {name: 'Theme', exact: true}).getByRole('button', {name: 'Light', exact: true}).click();
        await page.getByRole('button', {name: 'Close settings', exact: true}).click();
        const light = await tokens(page);
        assert.notDeepEqual(light, paletteByAppearance.get('rose'), 'light mode changes the navigation palette');
        for (const width of [320, 1440]) {
          await measure(page, width, labels.length, account);
          await assertPalette(page, light, 'Today', false, account);
        }
        await page.setViewportSize({width: 320, height: 900});
        await openMenuChoice(page, 'Text chat');
        await page.locator('#cupcake-assistant.is-panel').waitFor();
        await page.getByRole('button', {name: 'Return to Today', exact:true}).waitFor();
        assert.equal(await talk.getAttribute('aria-expanded'), 'false');
        await page.getByRole('button', {name: 'Minimize assistant', exact: true}).press('Enter');
        await assertPalette(page, light, 'Today', false, account);
        await openMenuChoice(page, 'Voice history');
        await page.getByRole('region', {name: 'Saved voice conversations', exact: true}).waitFor();
        assert.equal(await talk.getAttribute('aria-expanded'), 'false', 'passive voice history never opens live controls');
      }
      assert.deepEqual(errors, [], 'no browser errors');
      assert.deepEqual(external, [], 'all external networking is blocked and none attempted');
      const fixture = await page.evaluate(() => window.accountFixture ? {
        unknown: window.accountFixture.blocked, mic: window.accountFixture.micRequests, keyReads: window.accountFixture.legacyReads,
        paidStarts: window.accountFixture.requests.filter(row => row.route === 'voice/start').length,
      } : {unknown: window.assistantFixture.unknown, mic: window.assistantFixture.micRequests, keyReads: 0, paidStarts: 0});
      assert.deepEqual(fixture, {unknown: [], mic: 0, keyReads: 0, paidStarts: 0}, 'fixtures covered every call without real credentials or media');
    } finally {await context.close();}
  }
  console.log(`PASS: ${geometryChecks} responsive navigation layouts, ${paletteChecks} tab/assistant palette states, ${calendarChecks} Food calendar states, ${searchChecks} desktop Search labels, ${weekChecks} nested Today selections; keyboard focus; all data simulated, zero external requests (${((performance.now() - start) / 1000).toFixed(1)}s).`);
} finally {await browser.close(); await server.close(); rmSync(cacheDir, {recursive: true, force: true});}
