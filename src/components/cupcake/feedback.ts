import { useLayoutEffect, useSyncExternalStore } from 'react';
import { sessionSnapshot, subscribeSession } from './accountSession';
import { matchesPersonalStorageKey, personalStorage } from './personalStorage';

export type Cue = 'tap' | 'open' | 'empty' | 'capture' | 'saved' | 'goal' | 'notice' | 'oops';
export type SoundMode = 'off' | 'soft' | 'playful';
export type HapticMode = 'off' | 'on';
export type SnackLevel = 1 | 2 | 3;
const snackKinds = { 1: 'snack1', 2: 'snack2', 3: 'snack3' } as const;
type FeedbackKind = Cue | typeof snackKinds[SnackLevel];

const SOUND = 'cupcake-feedback-sound';
const HAPTICS = 'cupcake-feedback-haptics';
const SNACKS = 'cupcake-snack-alerts';
const CHANGED = 'cupcake-feedback-changed';
const off = () => 'off' as const;

function read(key: string) {
  if (!sessionSnapshot().identity) return null;
  try { return personalStorage('localStorage').getItem(key); } catch { return null; }
}
// Unset is distinct from an explicit mute for the first setup tour.
export const setupSoundAllowed = () => read(SOUND) !== 'off';
function soundMode(): SoundMode {
  const value = read(SOUND);
  return value === 'soft' || value === 'playful' ? value : 'off';
}
function hapticMode(): HapticMode { return read(HAPTICS) === 'on' ? 'on' : 'off'; }
export function snackAlertsEnabled(): boolean {
  if (!sessionSnapshot().identity) return false;
  try {
    const value = personalStorage('localStorage').getItem(SNACKS);
    return value === null || value === 'on';
  } catch { return false; }
}
function write(key: string, value: string) {
  if (!sessionSnapshot().identity) return false;
  try { personalStorage('localStorage').setItem(key, value); } catch { return false; }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}
export const setSound = (mode: SoundMode) => write(SOUND, mode);
export const setHaptics = (mode: HapticMode) => write(HAPTICS, mode);
export const setSnackAlerts = (enabled: boolean) => write(SNACKS, enabled ? 'on' : 'off');

function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => {
    if ([SOUND, HAPTICS, SNACKS].some(key => matchesPersonalStorageKey(event.key, key))) notify();
  };
  const unsubscribe = subscribeSession(notify);
  window.addEventListener(CHANGED, notify);
  window.addEventListener('storage', storage);
  return () => {
    unsubscribe();
    window.removeEventListener(CHANGED, notify);
    window.removeEventListener('storage', storage);
  };
}
export function useFeedbackPreferences() {
  return {
    sound: useSyncExternalStore(subscribe, soundMode, off),
    haptics: useSyncExternalStore(subscribe, hapticMode, off),
    snackAlerts: useSyncExternalStore(subscribe, snackAlertsEnabled, () => false),
  };
}

function audioConstructor() {
  if (typeof window === 'undefined') return undefined;
  return window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}
export const hasAudio = () => typeof audioConstructor() === 'function';
export const hasHaptics = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

// Each phrase is a handful of pitches in the same key. Times in milliseconds.
type Note = [offset: number, pitch: number, endPitch: number, length: number, strength: number];
const phrases: Record<Exclude<FeedbackKind, 'tap'>, Note[]> = {
  open: [[0, 660, 445, 52, .53], [0, 1175, 880, 24, .12]],
  empty: [[0, 494, 440, 75, .49], [78, 554, 660, 82, .55]],
  capture: [[0, 420, 990, 58, .9], [38, 1319, 1175, 54, .23]],
  saved: [[0, 657, 659, 133, .79], [77, 877, 880, 170, .74]],
  goal: [[0, 494, 659, 93, .83], [82, 784, 880, 100, .81], [159, 1047, 1175, 201, .76]],
  notice: [[0, 782, 784, 213, .64], [6, 1568, 1568, 99, .16]],
  oops: [[0, 622, 494, 84, .72], [83, 494, 294, 153, .65]],
  // A little rising and falling whistle. Quicker turns at higher levels,
  // with the same peak strength and no repeat or volume boost.
  snack1: [[0, 523, 659, 112, .68], [106, 659, 523, 143, .60]],
  snack2: [[0, 523, 784, 101, .68], [92, 784, 523, 101, .60], [184, 523, 784, 126, .68]],
  snack3: [[0, 554, 831, 88, .68], [81, 831, 554, 88, .60], [162, 554, 831, 88, .68], [243, 831, 554, 125, .60]],
};
const vibrations: Record<FeedbackKind, number | number[]> = {
  tap: 8, open: 12, empty: [7, 46, 7], capture: 18,
  saved: [10, 50, 16], goal: [9, 55, 11, 55, 18], notice: [15, 38, 7], oops: [24, 59, 18],
  snack1: [9, 97, 9], snack2: [11, 81, 11, 81, 11], snack3: [13, 68, 13, 68, 13, 68, 13],
};
const cooldown: Record<FeedbackKind, number> = {
  tap: 65, open: 170, empty: 450, capture: 180, saved: 450, goal: 750, notice: 900, oops: 750,
  snack1: 1000, snack2: 1000, snack3: 1000,
};

let generation: number | null = null;
let audio: AudioContext | undefined;
let output: GainNode | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let vibratingUntil = 0;
let quietUntil = 0;
const last = new Map<FeedbackKind, number>();

// Chat and exercise dictation can overlap with a delayed save or notification.
let dictations = 0;
export function useQuietDuringDictation(listening: boolean) {
  useLayoutEffect(() => {
    if (!listening) return;
    dictations++;
    stop();
    return () => { dictations--; };
  }, [listening]);
}

function allowed() {
  const session = sessionSnapshot();
  return generation === session.generation && !!session.identity && document.visibilityState === 'visible'
    && !window.speechSynthesis?.speaking && dictations === 0;
}
function stop() {
  clearTimeout(idleTimer);
  const current = audio;
  audio = undefined;
  if (current) {
    output = undefined;
    try { void current.close().catch(() => {}); } catch { /* Already closed. */ }
  }
  if (vibratingUntil > performance.now() && hasHaptics()) {
    try { navigator.vibrate(0); } catch { /* Optional hardware. */ }
  }
  vibratingUntil = quietUntil = 0;
  last.clear();
}

// Unlock during a gesture for later confirmations. Never queue notes against
// a suspended clock, which could otherwise play old cues after a call.
function prepare() {
  const Constructor = audioConstructor();
  if (!Constructor) return;
  try {
    if (!audio || audio.state === 'closed') {
      if (navigator.userActivation?.hasBeenActive === false) return;
      audio = new Constructor();
    }
    const ctx = audio;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stop, soundMode() === 'off' ? 600 : 30000);
    if (ctx.state === 'running') return { ctx };
    if (navigator.userActivation?.isActive === false) return;
    const ready = ctx.resume().catch(() => { if (ctx === audio) stop(); });
    return { ctx, ready };
  } catch { return undefined; }
}

function play(kind: Exclude<FeedbackKind, 'tap'>, mode: SoundMode) {
  const prepared = prepare();
  if (!prepared) return false;
  const { ctx, ready } = prepared;
  const requestedAt = performance.now();
  const bus = ctx.createGain();
  output?.gain.setTargetAtTime(0, ctx.currentTime, .004);
  output = bus;
  const start = () => {
    if (ctx !== audio || bus !== output || !allowed() || ctx.state !== 'running'
      || performance.now() - requestedAt > 220) return;
    bus.gain.value = mode === 'soft' ? .038 : .078;
    bus.connect(ctx.destination);
    const now = ctx.currentTime;
    for (const [delay, pitch, endPitch, length, strength] of phrases[kind]) {
      const startAt = now + delay / 1000;
      const endAt = startAt + length / 1000;
      const voice = ctx.createOscillator();
      const envelope = ctx.createGain();
      voice.type = mode === 'playful' && (kind === 'goal' || kind === 'oops') ? 'triangle' : 'sine';
      voice.frequency.setValueAtTime(pitch, startAt);
      voice.frequency.exponentialRampToValueAtTime(endPitch, startAt + length * .00072);
      envelope.gain.setValueAtTime(0, startAt);
      envelope.gain.linearRampToValueAtTime(strength, startAt + .005);
      envelope.gain.linearRampToValueAtTime(strength * .72, startAt + length * .00024);
      envelope.gain.exponentialRampToValueAtTime(.001, endAt);
      voice.connect(envelope).connect(bus);
      voice.start(startAt);
      voice.stop(endAt);
    }
  };
  if (ready) void ready.then(start).catch(() => {});
  else start();
  return true;
}

function emit(kind: FeedbackKind, preview: boolean) {
  if (!allowed()) return false;
  const now = performance.now();
  if (!preview && (now - (last.get(kind) ?? -Infinity) < cooldown[kind]
    || (now < quietUntil && (kind === 'tap' || kind === 'open' || kind === 'empty' || kind === 'notice')))) return false;
  const haptics = hasHaptics() && hapticMode() === 'on';
  const sound = soundMode();
  const mode = preview && sound === 'off' && !haptics ? 'playful' : sound;
  let accepted = false;
  if (mode !== 'off' && (kind !== 'tap' || preview)) {
    try { accepted = play(kind === 'tap' ? 'open' : kind, mode); } catch { /* Audio is optional. */ }
  }
  if (haptics) {
    try {
      const pattern = vibrations[kind];
      if (navigator.vibrate(pattern)) {
        vibratingUntil = now + (typeof pattern === 'number' ? pattern : pattern.reduce((sum, ms) => sum + ms, 0));
        accepted = true;
      }
    } catch { /* Vibration can be restricted. */ }
  }
  if (accepted) {
    last.set(kind, now);
    if (kind.startsWith('snack')) {
      quietUntil = now + 380;
      // A receipt and its check-in can arrive on the same render.
      last.set('saved', now);
    } else if (kind !== 'tap') quietUntil = now + (kind === 'goal' ? 360 : 210);
  }
  return accepted;
}
export function cue(kind: Cue): void { emit(kind, false); }
export const previewCue = (kind: Cue) => emit(kind, true);
export function snackCue(level: SnackLevel): void {
  if ((level === 1 || level === 2 || level === 3) && snackAlertsEnabled()) emit(snackKinds[level], false);
}

/** One authenticated shell owns the engine. Stop before recording or starting a call. */
export function useFeedbackSession(muted: boolean): void {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  useLayoutEffect(() => {
    if (muted || !session.identity) return;
    generation = session.generation;
    const unlock = (e: Event) => {
      if (e.isTrusted && allowed() && audio?.state !== 'running' && soundMode() !== 'off') prepare();
    };
    const visibility = () => { if (document.visibilityState !== 'visible') stop(); };
    const unsubscribe = subscribe(stop);
    window.addEventListener('pointerup', unlock, true);
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('pagehide', stop);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      generation = null;
      unsubscribe();
      window.removeEventListener('pointerup', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      window.removeEventListener('pagehide', stop);
      document.removeEventListener('visibilitychange', visibility);
      stop();
    };
  }, [muted, session.generation, session.identity]);
}
