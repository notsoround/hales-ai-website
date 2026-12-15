import { cue } from '../feedback';
import { useSyncExternalStore } from 'react';
import { AccountRequestError, accountData, sessionSnapshot, subscribeSession } from '../accountSession';
import { nutritionDay } from '../nutritionModel';
import { matchesPersonalStorageKey, personalStorage } from '../personalStorage';

export interface TodayCommitment {
  day: string;
  text: string;
  done: boolean;
  updatedAt: number;
}

type Goal = Pick<TodayCommitment, 'text' | 'done'>;
type Reply = { day: string; revision: number; commitment: TodayCommitment | null };
type State = { revision: number | null; commitment: TodayCommitment | null; saving: boolean; message: string };
export type GoalResult = { saved: boolean; revision: number | null };
type Attempt = { requestId: string; expectedRevision: number; commitment: Goal | null };
const LEGACY = 'cc-noir-commitment-v1';
const SYNC_KEY = 'cupcake-daily-goal-changed';
const initial: State = { revision: null, commitment: null, saving: false, message: '' };
const conflictMessage = 'Your goal changed elsewhere. Review it before saving again.';

function readReply(value: Reply, day: string) {
  const goal = value.commitment;
  if (value.day !== day || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      (goal !== null && (goal.day !== day || typeof goal.text !== 'string' || !goal.text.trim() ||
       Array.from(goal.text).length > 80 || typeof goal.done !== 'boolean' || !Number.isFinite(goal.updatedAt)))) {
    throw Error('Invalid goal response');
  }
  return value;
}

function legacyText(day: string) {
  try {
    const raw = personalStorage('localStorage').getItem(LEGACY);
    const item = raw ? JSON.parse(raw) : null;
    const text = typeof item?.text === 'string' ? item.text.trim() : '';
    return item?.day === day && text && Array.from(text).length <= 80 && !/\p{Cc}/u.test(text) ? text : null;
  } catch { return null; }
}

function removeLegacy(day: string) {
  if (legacyText(day)) {
    try { personalStorage('localStorage').removeItem(LEGACY); } catch { /* Account remains authoritative. */ }
  }
}

function sameGoal(a: Goal | null, b: Goal | null) {
  return a === null || b === null ? a === b : a.text === b.text && a.done === b.done;
}

function dailyStore(day: string, generation: number) {
  let state = initial;
  let reading: Promise<void> | undefined;
  let lastAttempt: Attempt | undefined;
  const listeners = new Set<() => void>();
  const active = () => sessionSnapshot().generation === generation && !!sessionSnapshot().identity && nutritionDay() === day;
  const notify = (next: Partial<State>) => {
    state = { ...state, ...next };
    listeners.forEach(fn => fn());
  };
  const read = async () => readReply(await accountData<Reply>({ action: 'daily_commitment_get', day }), day);
  const accept = (reply: Reply) => {
    if (active() && reply.revision >= (state.revision ?? 0)) {
      notify({ commitment: reply.commitment, revision: reply.revision, message: '' });
      if (reply.revision > 0) removeLegacy(day);
    }
  };

  async function save(commitment: Goal | null, expectedRevision: number | null = state.revision): Promise<GoalResult> {
    const result = (saved: boolean) => ({ saved, revision: state.revision });
    if (!active() || state.saving || expectedRevision === null) return result(false);
    if (state.revision !== expectedRevision) {
      notify({ message: conflictMessage });
      return result(false);
    }
    if (navigator.onLine === false) {
      notify({ message: 'You’re offline. Reconnect to save your goal.' });
      return result(false);
    }
    const retry = lastAttempt?.expectedRevision === expectedRevision && sameGoal(lastAttempt.commitment, commitment);
    const attempt = retry && lastAttempt ? lastAttempt : { requestId: crypto.randomUUID(), expectedRevision, commitment };
    lastAttempt = attempt;
    notify({ saving: true, message: '' });
    try {
      const reply = readReply(await accountData<Reply>({ action: 'daily_commitment_save', day, ...attempt }), day);
      if (!active()) return result(false);
      if (!sameGoal(reply.commitment, commitment)) throw Error('Unexpected goal receipt');
      const latest = retry ? await read() : reply;
      if (!active()) return result(false);
      accept(latest);
      lastAttempt = undefined;
      if (!sameGoal(latest.commitment, commitment)) {
        notify({ message: conflictMessage });
        return result(false);
      }
      try { personalStorage('localStorage').setItem(SYNC_KEY, attempt.requestId); } catch { /* Other devices refresh independently. */ }
      return result(true);
    } catch (error) {
      if (!active()) return result(false);
      if (error instanceof AccountRequestError && error.code === 'daily_commitment_conflict') {
        try { accept(await read()); } catch { /* Keep the confirmed state until refresh succeeds. */ }
        if (active()) notify({ message: conflictMessage });
        lastAttempt = undefined;
      } else {
        notify({ message: 'Couldn’t confirm the save. Check your connection and try again.' });
      }
      return result(false);
    } finally {
      if (active()) notify({ saving: false });
    }
  }

  function refresh() {
    if (reading || state.saving || !active()) return reading;
    reading = (async () => {
      try {
        const reply = await read();
        if (!active() || state.saving) return;
        accept(reply);
        if (reply.revision === 0 && state.revision === 0 && !reply.commitment) {
          const text = legacyText(day);
          if (text) await save({ text, done: false }, 0);
        }
      } catch {
        if (active() && !state.saving) notify({ message: state.revision === null
          ? 'Your daily goal is unavailable. Check your connection.' : 'Showing the last synced goal.' });
      } finally { reading = undefined; }
    })();
    return reading;
  }
  const visibleRefresh = () => { if (!document.hidden) void refresh(); };
  const storage = (event: StorageEvent) => { if (matchesPersonalStorageKey(event.key, SYNC_KEY)) visibleRefresh(); };
  const offline = () => { if (active()) notify({ message: 'You’re offline. Reconnect to update your goal.' }); };
  let timer: number;
  return {
    snapshot: () => state, refresh,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      if (listeners.size === 1) {
        window.addEventListener('focus', visibleRefresh);
        window.addEventListener('online', visibleRefresh);
        window.addEventListener('offline', offline);
        window.addEventListener('storage', storage);
        document.addEventListener('visibilitychange', visibleRefresh);
        timer = window.setInterval(visibleRefresh, 30_000);
        void refresh();
      }
      return () => {
        listeners.delete(fn);
        if (!listeners.size) {
          window.removeEventListener('focus', visibleRefresh);
          window.removeEventListener('online', visibleRefresh);
          window.removeEventListener('offline', offline);
          window.removeEventListener('storage', storage);
          document.removeEventListener('visibilitychange', visibleRefresh);
          clearInterval(timer);
        }
      };
    },
    commit: (text: string, expected: number | null = state.revision) => save({ text: text.trim(), done: false }, expected),
    clear: (expected: number | null = state.revision) => save(null, expected),
    toggleDone: async () => {
      if (!state.commitment || state.saving) return { saved: false, revision: state.revision };
      const done = !state.commitment.done;
      const result = await save({ text: state.commitment.text, done });
      if (active() && !result.saved) cue('oops');
      else if (active() && done && state.commitment?.done && state.revision === result.revision) cue('goal');
      return result;
    },
  };
}

// Both pickers subscribe to the same owner/day. A session transition discards all previous account state.
let current: { day: string; generation: number; store: ReturnType<typeof dailyStore> } | undefined;
subscribeSession(() => { if (current?.generation !== sessionSnapshot().generation) current = undefined; });
export function useTodayCommitment(day: string) {
  const { generation } = useSyncExternalStore(subscribeSession, sessionSnapshot);
  if (!current || current.day !== day || current.generation !== generation) {
    current = { day, generation, store: dailyStore(day, generation) };
  }
  const store = current.store;
  return { ...useSyncExternalStore(store.subscribe, store.snapshot), commit: store.commit, clear: store.clear,
    toggleDone: store.toggleDone, refresh: store.refresh };
}
