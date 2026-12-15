// Virtual clock, synthetic sessions, real account-scoped storage helper. No speakers or device required.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function source(name) {
  return ts.transpileModule(readFileSync('src/components/cupcake/' + name + '.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}
const storageCode = source('personalStorage'), engineCode = source('feedback');

function fixture() {
  let now = 0, account = 'one', generation = 1, cleanup;
  const listeners = new Set(), data = new Map(), timers = new Map();
  const session = {
    sessionSnapshot: () => ({ identity: account ? { account_id: account } : null, generation }),
    subscribeSession(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    assertGeneration(value) { assert.equal(value, generation); },
  };
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const notes = [], pulses = [], contexts = [], gains = [];
  class Context {
    state = 'running';
    currentTime = 0;
    constructor() { contexts.push(this); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createGain() {
      const gain = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} };
      gains.push(gain);
      return { gain, connect: node => node };
    }
    createOscillator() {
      return {
        frequency: {
          setValueAtTime(value) { this.pitch = value; },
          exponentialRampToValueAtTime(value) { this.final = value; },
        },
        connect: node => node,
        start(at) { this.at = at; notes.push(this); },
        stop(at) { this.end = at; },
      };
    }
  }
  const window = Object.assign(new EventTarget(), { AudioContext: Context });
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const navigator = { vibrate: pattern => { pulses.push(pattern); return true; } };
  const modules = {
    './accountMode': { ACCOUNT_SESSIONS: true }, './accountSession': session,
    react: {
      useLayoutEffect(fn) { cleanup = fn(); },
      useSyncExternalStore: (_, snapshot) => snapshot(),
    },
  };
  const env = {
    window, document, navigator, Event, localStorage: storage, performance: { now: () => now },
    require: key => modules[key.replace(/\.ts$/, '')],
    setTimeout: (fn, ms) => { timers.set(fn, now + ms); return fn; },
    clearTimeout: fn => timers.delete(fn),
  };
  modules['./personalStorage'] = vm.runInNewContext(storageCode + '\nexports;', { ...env, exports: {} });
  const engine = vm.runInNewContext(engineCode + '\nexports;', { ...env, exports: {} });
  function mount(muted = false) { cleanup?.(); engine.useFeedbackSession(muted); }
  mount();
  return {
    ...engine, notes, pulses, contexts, gains, data, storage, window, document, navigator, mount, Context,
    dictate() {
      const sessionCleanup = cleanup;
      engine.useQuietDuringDictation(true);
      const release = cleanup;
      cleanup = sessionCleanup;
      return release;
    },
    switchTo(owner) { account = owner; generation++; listeners.forEach(fn => fn()); mount(); },
    advance(ms) { now += ms; timers.forEach((end, fn) => { if (now >= end) fn(); }); },
  };
}

test('silent by default and explicit samples never change either setting', () => {
  const f = fixture();
  f.cue('saved');
  assert.equal(f.contexts.length + f.pulses.length, 0);
  assert.equal(f.previewCue('goal'), true);
  assert.equal(f.notes.length, 3);
  assert.equal(f.pulses.length + f.data.size, 0);
  f.advance(610);
  assert.equal(f.contexts[0].state, 'closed');
  f.setHaptics('on');
  f.previewCue('saved');
  assert.equal(f.pulses.length, 1);
  assert.equal(f.notes.length, 3);
  delete f.navigator.vibrate;
  f.previewCue('saved');
  assert.equal(f.notes.length, 5);
});

test('preferences survive switching back but never transfer to a different user', () => {
  const f = fixture();
  assert.ok(f.setSound('soft') && f.setHaptics('on'));
  assert.equal(f.data.get('cupcake-account-v1:one:cupcake-feedback-sound'), 'soft');
  f.cue('goal');
  f.switchTo('two');
  assert.equal(f.contexts[0].state, 'closed');
  assert.equal(f.pulses.at(-1), 0);
  assert.equal(f.useFeedbackPreferences().sound, 'off');
  f.cue('goal');
  assert.equal(f.notes.length, 3);
  f.switchTo('one');
  assert.equal(f.useFeedbackPreferences().haptics, 'on');
  f.cue('saved');
  assert.equal(f.notes.length, 5);
  f.switchTo(null);
  assert.equal(f.setSound('soft'), false);
  assert.equal(f.previewCue('goal'), false);
});

test('taps are tactile only, each pattern differs, duplicate events are suppressed and previews can repeat', () => {
  const f = fixture();
  f.setSound('playful');
  f.setHaptics('on');
  const kinds = ['tap', 'open', 'empty', 'capture', 'saved', 'goal', 'notice', 'oops'];
  for (const [i, kind] of kinds.entries()) {
    f.advance(1000);
    const before = f.notes.length;
    f.cue(kind);
    const after = f.notes.length;
    assert.equal(after > before, kind !== 'tap');
    f.cue(kind);
    assert.equal(f.pulses.length, i + 1);
    assert.equal(f.notes.length, after);
  }
  assert.equal(new Set(f.pulses.map(String)).size, kinds.length);
  assert.ok(f.notes.every(n => n.at >= 0 && n.at < n.end && n.end < .4));
  assert.ok(f.notes.at(-1).frequency.final < f.notes.at(-1).frequency.pitch);
  assert.ok(f.previewCue('goal') && f.previewCue('goal'));
  assert.ok(f.notes.at(-1).frequency.final > f.notes.at(-1).frequency.pitch);
  assert.equal(f.contexts.length, 1);
  f.setSound('soft');
  f.previewCue('notice');
  assert.ok(f.gains.filter(g => g.value).at(-1).value < f.gains[0].value);
});

test('recording, backgrounding and cross-tab mute stop playback without replay', () => {
  const f = fixture();
  f.setSound('soft');
  f.setHaptics('on');
  f.cue('goal');
  f.mount(true);
  assert.equal(f.contexts[0].state, 'closed');
  assert.equal(f.pulses.at(-1), 0);
  assert.equal(f.previewCue('notice'), false);
  f.mount();
  f.cue('notice');
  f.document.visibilityState = 'hidden';
  f.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.contexts[1].state, 'closed');
  assert.equal(f.previewCue('saved'), false);
  f.document.visibilityState = 'visible';
  assert.equal(f.contexts.length, 2);
  f.cue('saved');
  f.window.dispatchEvent(Object.assign(new Event('storage'), { key: 'cupcake-account-v1:one:cupcake-feedback-sound' }));
  assert.equal(f.contexts[2].state, 'closed');
  f.window.speechSynthesis = { speaking: true };
  assert.equal(f.previewCue('saved'), false);
});

test('unsupported devices, blocked contexts and storage errors degrade silently', () => {
  const f = fixture();
  delete f.navigator.vibrate;
  delete f.window.AudioContext;
  assert.ok(!f.hasHaptics() && !f.hasAudio());
  assert.equal(f.previewCue('notice'), false);
  f.window.AudioContext = class { constructor() { throw Error('blocked'); } };
  assert.equal(f.previewCue('notice'), false);
  f.storage.setItem = () => { throw Error('quota'); };
  assert.equal(f.setSound('soft'), false);
  f.storage.getItem = () => { throw Error('blocked'); };
  assert.equal(f.useFeedbackPreferences().sound, 'off');
  assert.doesNotThrow(() => f.cue('capture'));
});

test('an asynchronous gesture unlock cannot play stale cues into a later call', async () => {
  const f = fixture();
  let allow;
  f.window.AudioContext = class extends f.Context {
    state = 'suspended';
    resume() { return new Promise(resolve => { allow = () => { this.state = 'running'; resolve(); }; }); }
  };
  f.navigator.userActivation = { isActive: false };
  assert.equal(f.previewCue('goal'), false);
  f.navigator.userActivation.isActive = true;
  assert.ok(f.previewCue('goal'));
  f.mount(true);
  allow();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.notes.length, 0);
});

test('chat and exercise dictation keep a delayed receipt silent until both mics stop', () => {
  const f = fixture();
  f.setSound('playful');
  f.setHaptics('on');
  f.cue('notice');
  const chat = f.dictate();
  assert.equal(f.contexts[0].state, 'closed');
  const exercise = f.dictate();
  chat();
  const count = f.pulses.length;
  assert.equal(f.previewCue('saved'), false);
  assert.equal(f.pulses.length, count);
  exercise();
  assert.equal(f.previewCue('saved'), true);
  assert.equal(f.pulses.length, count + 1);
});

test('snack check-ins use distinct short chirps, respect both preferences and suppress double sounds', () => {
  const f = fixture();
  assert.equal(f.snackAlertsEnabled(), true);
  f.snackCue(3);
  assert.equal(f.contexts.length + f.pulses.length, 0);
  f.setSound('soft');
  f.setHaptics('on');
  for (const level of [1, 2, 3]) {
    f.advance(1100);
    const start = f.notes.length;
    f.snackCue(level);
    f.snackCue(level);
    f.cue('saved');
    assert.equal(f.pulses.length, level);
    const notes = f.notes.slice(start);
    assert.equal(notes.length, level + 1);
    assert.ok(notes.every(n => n.at < n.end && n.end <= .38 && n.type === 'sine'));
    assert.ok(notes[0].frequency.pitch < notes[0].frequency.final);
    assert.ok(notes[1].frequency.pitch > notes[1].frequency.final);
    assert.ok(Math.max(...notes.map(n => n.frequency.final)) < 900);
    assert.equal(f.pulses.at(-1).length, 2 * level + 1);
  }
  assert.deepEqual(f.gains.flatMap(g => g.value ? [g.value] : []), [.038, .038, .038]);
  f.setSound('off');
  f.snackCue(3);
  assert.equal(f.notes.length, 9);
  f.setHaptics('off');
  f.setSound('playful');
  const count = f.pulses.length;
  f.snackCue(1);
  assert.equal(f.notes.length, 11);
  assert.equal(f.pulses.length, count);
  assert.equal(f.gains.filter(g => g.value).at(-1).value, .078);
});

test('snack alerts are scoped to the account and stay quiet while hidden, speaking or opted out', () => {
  const f = fixture();
  f.setSound('playful');
  f.setHaptics('on');
  assert.ok(f.setSnackAlerts(false));
  f.snackCue(2);
  f.switchTo('two');
  assert.equal(f.snackAlertsEnabled(), true);
  f.switchTo('one');
  assert.equal(f.useFeedbackPreferences().snackAlerts, false);
  f.snackCue(1);
  f.setSnackAlerts(true);
  f.mount(true);
  f.snackCue(2);
  f.mount();
  const stop = f.dictate();
  f.snackCue(3);
  stop();
  f.window.speechSynthesis = { speaking: true };
  f.snackCue(1);
  f.window.speechSynthesis.speaking = false;
  f.document.visibilityState = 'hidden';
  f.snackCue(2);
  f.document.visibilityState = 'visible';
  f.snackCue(4);
  assert.equal(f.pulses.length + f.notes.length, 0);
  f.snackCue(3);
  assert.equal(f.notes.length, 4);
  f.window.dispatchEvent(Object.assign(new Event('storage'), { key: 'cupcake-account-v1:one:cupcake-snack-alerts' }));
  assert.equal(f.contexts.at(-1).state, 'closed');
  assert.equal(f.pulses.at(-1), 0);
  f.switchTo(null);
  assert.equal(f.snackAlertsEnabled(), false);
  assert.equal(f.setSnackAlerts(true), false);
});
