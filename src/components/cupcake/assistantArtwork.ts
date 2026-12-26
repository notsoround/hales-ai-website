import { useSyncExternalStore } from 'react';
import { matchesPersonalStorageKey, personalStorage } from './personalStorage';

const ART_KEY = 'cupcake-portrait-v1';
const ART_EVENT = 'cupcake-portrait-changed';
export const portrait = '/cupcake-setup/cupcake-warmup-v1.webp';

// Artwork stays local to this account on this browser. Name, persona and palette sync separately.
function readPortrait() {
  try { return personalStorage('localStorage').getItem(ART_KEY); }
  catch { return null; }
}

function subscribeArt(notify: () => void) {
  const changed = (e: StorageEvent) => { if (matchesPersonalStorageKey(e.key, ART_KEY)) notify(); };
  window.addEventListener(ART_EVENT, notify);
  window.addEventListener('storage', changed);
  return () => {
    window.removeEventListener(ART_EVENT, notify);
    window.removeEventListener('storage', changed);
  };
}

export function usePortrait(defaultPhoto = false) {
  const choice = useSyncExternalStore(subscribeArt, readPortrait, () => null);
  return choice === 'portrait' || (defaultPhoto && choice !== 'mark');
}

export function savePortrait(showPhoto: boolean) {
  const store = personalStorage('localStorage');
  store.setItem(ART_KEY, showPhoto ? 'portrait' : 'mark');
  window.dispatchEvent(new Event(ART_EVENT));
}
