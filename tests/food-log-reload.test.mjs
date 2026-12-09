// Food log reload: keep the last good numbers, retry once on a dropped connection, say what failed. All data is synthetic.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

// Server rendering has no browser: give the modules the few globals they read at load time.
const store = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() }; };
const location = { origin: 'https://hales.ai', pathname: '/cupcake/account', search: '', hash: '', href: 'https://hales.ai/cupcake/account' };
const target = new EventTarget();
Object.assign(globalThis, { window: Object.assign(target, { location, localStorage: store(), sessionStorage: store(), matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }), history: { state: null, replaceState() {}, pushState() {} }, scrollY: 0, innerWidth: 390, setTimeout, clearTimeout, setInterval, clearInterval }),
  document: Object.assign(new EventTarget(), { visibilityState: 'visible', hidden: false, cookie: '', documentElement: { style: {}, dataset: {} }, body: { style: {} }, querySelector: () => null, querySelectorAll: () => [] }) });
for (const name of ['localStorage', 'sessionStorage', 'matchMedia', 'history']) if (!(name in globalThis) || name === 'history') Object.defineProperty(globalThis, name, { value: window[name], configurable: true });
if (!globalThis.navigator?.onLine) Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, userAgent: 'node' }, configurable: true });
Object.defineProperty(globalThis, 'location', { value: location, configurable: true });

const cacheDir = mkdtempSync(join(tmpdir(), 'cupcake-food-reload-'));
const server = await createServer({
  cacheDir, logLevel: 'error', appType: 'custom',
  define: { 'import.meta.env.VITE_CUPCAKE_ACCOUNT_SESSIONS': '"true"' },
  server: { middlewareMode: true, hmr: false },
  // The dial's photo backdrop reads browser-only stores and is not under test here.
  plugins: [{ name: 'ssr-server-snapshot', enforce: 'pre', transform(code, id) {
    // Server rendering needs a server snapshot; these stores are plain client state, so reuse the client snapshot.
    const file = id.split('?')[0];
    if (!file.includes('/src/') || !/\buseSyncExternalStore\(/.test(code)) return;
    return { code: code.replace(/\buseSyncExternalStore\(/g, '__ssrStore(') + '\nconst __ssrStore = (a, b, c) => useSyncExternalStore(a, b, c ?? b);\n', map: null };
  } }, { name: 'stub-dial-photos', enforce: 'pre', transform(code, id) {
    if (id.split('?')[0].endsWith('/noir/useDialMealPhotos.ts')) return { code: `const none = []; export const useDialMealBackdrop = () => ({ photos: none, illustration: null, customArt: undefined }); export const useMealThumbnails = () => new Map(); export const useSavedMealIllustration = () => null;`, map: null };
  } }],
});
try {
  const { default: React } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const api = await server.ssrLoadModule('/src/components/cupcake/nutritionApi.ts');
  const { NutritionWorkspace } = await server.ssrLoadModule('/src/components/cupcake/NutritionWorkspace.tsx');

  // Which failures deserve one more try.
  const abort = Object.assign(new Error('signal is aborted without reason'), { name: 'AbortError' });
  const accountMoved = Object.assign(new Error('The signed-in account changed. This response was discarded.'), { name: 'AbortError' });
  assert.equal(api.isTransientLoadError(abort), true, 'a timed-out or aborted request is retried');
  assert.equal(api.isTransientLoadError(new TypeError('Failed to fetch')), true, 'a dropped connection is retried');
  assert.equal(api.isTransientLoadError(accountMoved), false, 'an account change is never retried');
  assert.equal(api.isTransientLoadError(new Error('Your session expired or changed. Sign in again.')), false);
  assert.equal(api.isTransientLoadError(new Error('Cupcake could not complete that request. Check your details and try again.')), false);

  // Wording: raw browser errors become plain copy; existing friendly copy passes through.
  assert.equal(api.foodLoadErrorText(abort), 'Couldn’t reach Cupcake right now. Try again.');
  assert.equal(api.foodLoadErrorText(new TypeError('Failed to fetch')), 'Couldn’t reach Cupcake right now. Try again.');
  assert.equal(api.foodLoadErrorText(new Error('Saved meal history changed while loading. Refresh to finish.')), 'Saved meal history changed while loading. Refresh to finish.');
  assert.equal(api.foodLoadErrorText(undefined), 'Couldn’t reach Cupcake right now. Try again.');

  // Retry exactly once.
  const good = { history: { meals: [] }, error: '' };
  let calls = 0;
  assert.equal(await api.loadNutritionHistoryRetrying(async () => { calls++; if (calls === 1) throw abort; return good; }, { delayMs: 0 }), good);
  assert.equal(calls, 2, 'one failed attempt, one retry');
  calls = 0;
  await assert.rejects(api.loadNutritionHistoryRetrying(async () => { calls++; throw abort; }, { delayMs: 0 }), error => error === abort);
  assert.equal(calls, 2, 'a second failure is final: no third attempt');
  calls = 0;
  await assert.rejects(api.loadNutritionHistoryRetrying(async () => { calls++; throw new Error('Saved meal pagination did not finish.'); }, { delayMs: 0 }));
  assert.equal(calls, 1, 'a server answer is not retried');
  calls = 0;
  await assert.rejects(api.loadNutritionHistoryRetrying(async () => { calls++; throw abort; }, { delayMs: 0, canRetry: () => false }));
  assert.equal(calls, 1, 'no retry once the screen or account has moved on');

  // The thrown error keeps its type, so the retry can tell a dropped connection from a server answer.
  const request = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(api.loadNutritionHistory(request, async () => ({})), error => error instanceof TypeError);

  // The dial. Synthetic history: one logged meal today.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const history = {
    meals: [{ id: 'meal_' + '1'.repeat(32), description: 'Synthetic lunch', consumedAt: new Date(Date.now() - 3600000).toISOString(), sheetLoggedAt: 'receipt', countedInTotals: true, total: { calories: 850, protein_g: 32, carbs_g: 90, fat_g: 45 } }],
    complete: true, pendingCount: 0, undatedLoggedCount: 0, unknownTimeCount: 0,
  };
  const render = props => renderToStaticMarkup(React.createElement(NutritionWorkspace, { onOpenMeal() {}, onRetry() {}, ...props }));
  const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  // Failed with nothing to show: the real reason and a Try again button, dashes, never a zero.
  const failed = render({ history: null, loading: false, error: 'Couldn’t reach Cupcake right now. Try again.', historyError: 'Couldn’t reach Cupcake right now. Try again.' });
  assert.match(text(failed), /Couldn’t reach Cupcake right now\. Try again\./);
  assert.doesNotMatch(text(failed), /Food log unavailable/);
  assert.match(failed, /nx-food-hero-num">—</, 'the failed dial shows a dash');
  assert.doesNotMatch(failed, /nx-food-hero-num">0</, 'a failed load never renders 0');
  assert.match(failed, /cc-food-dial-day[^>]*><button[^>]*>Try again<\/button>/, 'the dial itself offers Try again');
  const noRetry = render({ history: null, loading: false, onRetry: undefined });
  assert.match(text(noRetry), /Food log unavailable/, 'with no reason known, the old line remains');
  const loading = render({ history: null, loading: true });
  assert.match(text(loading), /Loading food log…/);
  assert.doesNotMatch(loading, /data-food-refresh/);

  // Stale or refreshing with numbers on screen: keep the numbers, add a quiet status line.
  const refreshing = render({ history, refreshing: true, loading: false });
  assert.match(refreshing, /nx-food-hero-num">850</, 'numbers stay while refreshing');
  assert.match(refreshing, /data-food-refresh="refreshing"[^>]*>Refreshing…/);
  const stale = render({ history, stale: true, error: 'Couldn’t reach Cupcake right now. Try again.', historyError: 'Couldn’t reach Cupcake right now. Try again.', loading: false });
  assert.match(stale, /nx-food-hero-num">850</, 'a failed refresh keeps the last good numbers');
  assert.match(stale, /data-food-refresh="failed"[^>]*>Couldn’t refresh · showing your last saved log/);
  assert.match(stale, /data-food-refresh="failed"[\s\S]*?Try again<\/button>/);
  const healthy = render({ history, loading: false });
  assert.doesNotMatch(healthy, /data-food-refresh/, 'no status line when nothing is wrong');
  console.log('PASS food-log-reload: retry once on network error/abort; no retry on server answer or account change; failed load shows reason + Try again with a dash, never 0; stale and refreshing keep the numbers. All data simulated.');
} finally {
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
