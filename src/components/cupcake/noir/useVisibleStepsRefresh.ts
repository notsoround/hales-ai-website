import { useEffect } from 'react';

const REFRESH_MS = 5 * 60_000;

/** Keep the visible page current without polling an offline or background tab. */
export function useVisibleStepsRefresh(reload: () => void, enabled = true, mode: 'history' | 'today' = 'history') {
  useEffect(() => {
    if (!enabled) return;
    // Meal energy and screen time also use this hook. Keep their original
    // cadence and visibility handling independent from the small today read.
    const watchToday = mode === 'today';
    const intervalMs = watchToday ? 60_000 : REFRESH_MS;
    let timer: number | undefined;
    let resume: number | undefined;
    const visible = () => document.visibilityState === 'visible' && (!watchToday || navigator.onLine !== false);

    function stop() {
      window.clearInterval(timer);
      window.clearTimeout(resume);
    }

    function schedule() {
      stop();
      if (visible()) timer = window.setInterval(() => { if (visible()) reload(); }, intervalMs);
    }

    function onResume() {
      // WebViews and restored tabs may send several of these together.
      schedule();
      if (!visible()) return;
      if (watchToday) resume = window.setTimeout(() => { if (visible()) reload(); }, 250);
      else reload();
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) onResume();
    }

    schedule();
    document.addEventListener('visibilitychange', onResume);
    if (watchToday) {
      window.addEventListener('focus', onResume);
      window.addEventListener('pageshow', onPageShow);
      window.addEventListener('online', onResume);
      window.addEventListener('offline', stop);
    }
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', onResume);
      window.removeEventListener('offline', stop);
    };
  }, [reload, enabled, mode]);
}
