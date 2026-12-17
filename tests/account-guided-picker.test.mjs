// Real picker, synthetic answers. No account session, external traffic or writes.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const { chromium, webkit } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),
);
const engine = process.env.PICKER_BROWSER === 'webkit' ? webkit : chromium;
const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-picker-'));
const modulePath = '/tests/virtual-picker-fixture.tsx';
const fixture = `
  import { StrictMode, useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { MeasurePicker } from '/src/components/cupcake/onboarding/MeasurePicker';
  import { picture } from '/src/components/cupcake/onboarding/model';
  function Fixture() {
    const [values, setValues] = useState({});
    const [kind, setKind] = useState('age');
    const [metric, setMetric] = useState(false);
    const [guide, setGuide] = useState('jade');
    const [mode, setMode] = useState('coach');
    return <main style={{padding:'0 14px', fontFamily:'sans-serif'}}>
      {['age', 'height', 'weight', 'target'].map(k =>
        <button key={k} onClick={() => setKind(k)}>{k}</button>)}
      <MeasurePicker kind={kind} value={values[kind]} metric={metric} onMetric={setMetric}
        avatar={picture(guide,mode)} preview={kind === 'target' ? values.weight : undefined}
        onChange={value => setValues(previous => ({ ...previous, [kind]:value }))} />
      <output>{JSON.stringify(values)}</output>
      <select aria-label="Guide" value={guide} onChange={e => setGuide(e.target.value)}>
        <option>jade</option><option>sam</option><option>sunny</option><option>roxy</option><option>knox</option><option>belle</option><option>miles</option>
      </select>
      <select aria-label="Mode" value={mode} onChange={e => setMode(e.target.value)}>
        <option>coach</option><option>spark</option><option>partner</option>
      </select>
    </main>;
  }
  createRoot(document.getElementById('root')).render(<StrictMode><Fixture /></StrictMode>);
`;
const server = await createServer({
  cacheDir,
  optimizeDeps: { include: ['react', 'react-dom/client'] },
  plugins: [{
    name: 'guided-picker-fixture',
    resolveId(id) { if (id === modulePath) return join(process.cwd(), id); },
    load(id) { if (id === join(process.cwd(), modulePath)) return fixture; },
  }],
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
});

// Chromium additionally dispatches a native touch sequence. Do not depend on OS fling speed.
async function swipe(page, rail) {
  const session = await page.context().newCDPSession(page);
  const box = await rail.boundingBox();
  const point = step => ({ x: box.x + box.width * (0.8 - step * 0.03), y: box.y + box.height / 2 });
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0)] });
    for (let i = 1; i <= 20; i++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(i)] });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await session.detach();
  }
}

// Check the visible head and feet, not the transparent margins of the artwork.
async function portrait(page) {
  const pose = await page.locator('.cmp-stage').evaluate(async stage => {
    const image = stage.querySelector('.cmp-portrait img');
    await image.decode();
    await new Promise(resolve => requestAnimationFrame(resolve));
    await Promise.all(image.getAnimations().map(animation => animation.finished));
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const first = pixels.findIndex((value, i) => i % 4 === 3 && value > 127);
    const last = pixels.findLastIndex((value, i) => i % 4 === 3 && value > 127);
    const rect = image.getBoundingClientRect();
    const frame = stage.getBoundingClientRect();
    const marker = stage.querySelector('.cmp-needle').getBoundingClientRect();
    const head = rect.top + rect.height * Math.floor(first / (4 * canvas.width)) / canvas.height;
    const sole = rect.top + rect.height * (1 + Math.floor(last / (4 * canvas.width))) / canvas.height;
    return {
      head: head - frame.top, sole: sole - frame.top, floor: frame.height * 0.98,
      alignment: head - (marker.top + marker.height / 2),
      tick: stage.querySelector('[data-current="true"]').getBoundingClientRect().top - head,
      ratio: rect.width / rect.height, animated: parseFloat(getComputedStyle(image).transitionDuration) > 0,
    };
  });
  assert.ok(Math.abs(pose.alignment) < 1.5 && Math.abs(pose.tick) < 1.5, 'ruler, marker and head align');
  assert.ok(Math.abs(pose.ratio - 0.5) < 0.005, 'image scales uniformly');
  assert.ok(Math.abs(pose.sole - pose.floor) < 1.5 && pose.head > 0, 'feet grounded and head visible');
  assert.equal(pose.animated, page.viewportSize().width !== 320, 'respects reduced motion');
  return pose;
}

async function check(browser, origin, width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
    reducedMotion: width === 320 ? 'reduce' : 'no-preference',
  });
  try {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname !== '/') return route.continue();
      return route.fulfill({ contentType: 'text/html', body:
        `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
         <div id="root"></div><script type="module" src="${modulePath}"></script>` });
    });
    page.setDefaultTimeout(10000);
    await page.goto(origin);
    const rail = page.getByRole('slider');
    const click = name => page.getByRole('button', { name, exact: true }).click();
    const values = async () => JSON.parse(await page.locator('output').textContent());
    const saved = (key, value) => page.waitForFunction(([k, v]) =>
      JSON.parse(document.querySelector('output').textContent)[k] === v, [key, value]);
    const untouched = async key => {
      await rail.waitFor();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal((await values())[key], undefined, key + ' preview must require interaction');
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth), 'no horizontal page overflow');
    };

    await untouched('age');
    await rail.evaluate(el => { el.scrollTop += 152; });
    await saved('age', 33);
    await page.waitForFunction(() => document.querySelector('[role=slider]').scrollTop % 50 === 0);
    await rail.press('ArrowDown');
    await saved('age', 32);
    await click('Type instead');
    await page.getByRole('textbox').fill('11');
    await click('Use value');
    await page.getByRole('alert').waitFor();
    await click('Cancel');
    assert.equal((await values()).age, 32);

    await click('height');
    await untouched('height');
    await click('cm');
    await untouched('height');
    await click('ft / in');
    const initial = await portrait(page);
    await rail.evaluate(el => { el.scrollTop -= 64; });
    await saved('height', 68);
    const taller = await portrait(page);
    await click('Decrease height');
    await saved('height', 67.5);
    const shorter = await portrait(page);
    assert.ok(initial.head > shorter.head && shorter.head > taller.head, 'half-inch changes move the portrait');
    assert.ok(Math.abs(initial.sole - taller.sole) < 1, 'feet stay in place');
    await rail.press('Home');
    await saved('height', 24);
    assert.ok((await portrait(page)).head > initial.head);
    await rail.press('End');
    await saved('height', 108);
    // Check the alpha bounds on each outfit at maximum stature. Non-featured
    // guides keep their own artwork even if an unsupported mode is supplied.
    for (const [name,mode,filename] of [
      ['sam','coach','sam'], ['sunny','coach','sunny'],
      ['knox','coach','matthieu-coach'], ['knox','spark','matthieu-spark'], ['knox','partner','matthieu'],
      ['roxy','coach','cupcake-tennis-v2'], ['roxy','spark','cupcake-lilac-v2'], ['roxy','partner','cupcake-morning-v2'],
      ['jade','partner','jade-partner'], ['jade','spark','jade-spark'],
      ['miles','coach','miles-coach'], ['miles','spark','miles-spark'], ['miles','partner','miles-partner'],
      ['belle','coach','cupcake-coach'], ['belle','spark','cupcake'], ['belle','partner','cupcake-partner'],
    ]) {
      await page.getByLabel('Guide').selectOption(name);
      await page.getByLabel('Mode').selectOption(mode);
      assert.equal(await page.locator('.cmp-portrait img').getAttribute('src'), '/cupcake-setup/' + filename + '.webp');
      assert.ok((await portrait(page)).head < taller.head);
    }
    await click('Type instead');
    await page.getByRole('textbox', { name:'ft' }).fill('6');
    await page.getByRole('textbox', { name:'in' }).fill('0.5');
    await click('Use value');
    await saved('height', 72.5);
    const entered = await portrait(page);
    await click('cm');
    assert.equal((await values()).height, 72.5);
    assert.ok(Math.abs(entered.head - (await portrait(page)).head) < 1, 'unit toggle preserves stature');

    await click('weight');
    await untouched('weight');
    await click('lb');
    await untouched('weight');
    await click('Use 150.0 lb');
    await saved('weight', 150);
    const box = await rail.boundingBox();
    await page.mouse.move(box.x + 140, box.y + 55);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 55, { steps: 6 });
    await page.mouse.up();
    await saved('weight', 151);
    await click('Type instead');
    await page.getByRole('textbox').fill('167,3');
    await click('Use value');
    await saved('weight', 167.3);

    await click('target');
    await untouched('target');
    await click('Use 167.3 lb');
    await rail.press('PageDown');
    await saved('target', 162.3);
    await click('kg');
    assert.deepEqual(await values(), { age: 32, height: 72.5, weight: 167.3, target: 162.3 });
    await rail.press('End');
    await saved('target', 1500);
    await rail.press('Home');
    await saved('target', 30);
    if (engine === chromium) {
      await swipe(page, rail);
      await page.waitForFunction(() => JSON.parse(document.querySelector('output').textContent).target > 30);
    }
    assert.deepEqual(errors, []);
    console.log('PASS guided picker', engine.name(), width, height);
  } finally {
    await page.close();
  }
}

let browser;
try {
  await server.listen();
  browser = await engine.launch();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  await check(browser, origin, 390, 844);
  await check(browser, origin, 320, 568);
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { force: true, recursive: true });
}
