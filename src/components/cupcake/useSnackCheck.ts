import { useEffect, useRef, useState } from 'react';
import { accountData, sessionSnapshot } from './accountSession';
import { MEAL_LOGGED_EVENT } from './dataChanges';
import { useFeedbackPreferences } from './feedback';
import { personalStorage } from './personalStorage';
import { snackDemo, snackSignal, type SnackSignal } from './snackPace';
import type { FoodHistoryMeal, NutritionHistory } from './nutritionModel';

export const pauseKey = 'cc-snack-pause-until';
const seenKey = 'cc-snack-seen';
export type Notice = SnackSignal & { preview?: boolean };
function quiet(id: string) {
  try {
    const store = personalStorage('localStorage');
    return Number(store.getItem(pauseKey)) > Date.now()
      || (store.getItem(seenKey) || '').split(',').includes(id);
  } catch { return false; }
}
function remember(id: string) {
  try {
    const store = personalStorage('localStorage');
    const ids = (store.getItem(seenKey) || '').split(',').filter(Boolean);
    store.setItem(seenKey, [...ids, id].slice(-12).join(','));
  } catch { /* The mounted session still suppresses repeats. */ }
}
function occupied() {
  return document.hidden || !!document.activeElement?.matches('textarea,input,[contenteditable=true]') ||
    [...document.querySelectorAll('dialog[open], [role=dialog], [aria-modal=true], #cupcake-live-call:not([hidden]), #cupcake-menu:not([hidden])')]
      .some(el => el.getClientRects().length > 0);
}

// Only a fresh save can start a check. Loading Today or opening a history page
// never replays it. Wait for the camera, Quick note and follow-up sheets to close.
export function useSnackCheck(history: NutritionHistory | null) {
  const { snackAlerts } = useFeedbackPreferences();
  const [notice, show] = useState<Notice>();
  const [suppressed, suppress] = useState('');
  const recent = useRef(history);
  recent.current = history;
  const generation = sessionSnapshot().generation;
  useEffect(() => {
    show(undefined);
    suppress('');
    if (!snackAlerts) return;
    const offered = new Set<string>();
    let handle: number | undefined;
    let stale = false;
    let ticket = 0;
    const current = (n: number) => !stale && n === ticket && sessionSnapshot().generation === generation;
    function logged(event: Event) {
      const id = (event as CustomEvent<string>).detail;
      if (document.hidden || !id || typeof id !== 'string' || offered.has(id) || quiet(id)) return;
      const n = ++ticket, start = Date.now();
      window.clearTimeout(handle);
      suppress(id);
      async function check() {
        if (!current(n)) return;
        if (Date.now() - start > 60000 || document.hidden) { suppress(''); return; }
        if (occupied()) { handle = window.setTimeout(check, 350); return; }
        try {
          let entries = recent.current?.meals;
          const matching = entries?.find(x => x.id === id);
          if (!matching || !recent.current?.complete || matching.nutritionEstimateStatus === 'pending') {
            entries = (await accountData<{ meals: FoodHistoryMeal[] }>({action:'food_history',limit:200})).meals;
          }
          if (!current(n)) return;
          if (!entries) { suppress(''); return; }
          const latest = entries.find(m => m.id === id);
          if ((!latest || latest.nutritionEstimateStatus === 'pending') && Date.now()-start < 12000) {
            handle = window.setTimeout(check, 1500);
            return;
          }
          const signal = snackSignal(entries, id, Date.now());
          if (!signal || quiet(id)) { suppress(''); return; }
          if (occupied()) { handle = window.setTimeout(check, 350); return; }
          if (Date.now()-start > 60000) { suppress(''); return; }
          offered.add(id);
          remember(id);
          show(signal);
        } catch { if (current(n)) suppress(''); }
      }
      handle = window.setTimeout(check, 650);
    }
    function preview(event: Event) {
      const level = (event as CustomEvent<number>).detail;
      if (!document.hidden && (level === 1 || level === 2 || level === 3)) show({...snackDemo(level), preview:true});
    }
    function hide() {
      if (document.hidden) { ticket++; show(undefined); }
    }
    window.addEventListener(MEAL_LOGGED_EVENT, logged);
    window.addEventListener('cupcake-snack-preview', preview);
    document.addEventListener('visibilitychange', hide);
    return () => {
      stale = true;
      window.clearTimeout(handle);
      window.removeEventListener(MEAL_LOGGED_EVENT, logged);
      window.removeEventListener('cupcake-snack-preview', preview);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [snackAlerts, generation]);
  return { notice: snackAlerts ? notice : undefined, suppressed, dismiss: () => show(undefined) };
}
