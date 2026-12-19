import { useSyncExternalStore } from 'react';
import { sessionSnapshot, subscribeSession } from './accountSession';

// Reuse Today's validated account check. Never copy a reading or trigger a second request.
let supportedGeneration: number | null = null;
const listeners = new Set<() => void>();

export function setCGMSupported(generation: number, supported: boolean) {
  const current = sessionSnapshot();
  if (!current.identity || current.generation !== generation) return;
  const next = supported ? generation : null;
  if (supportedGeneration === next) return;
  supportedGeneration = next;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const unsubscribe = subscribeSession(listener);
  return () => { listeners.delete(listener); unsubscribe(); };
}

export function useCGMSupported() {
  return useSyncExternalStore(subscribe, () => supportedGeneration === sessionSnapshot().generation);
}
