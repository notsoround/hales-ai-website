import { useEffect, useMemo, useState } from 'react';

export function useNowMinute(snapshot: object | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 60000);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  // A new history can contain an entry newer than the last timer tick.
  // Sample the actual clock on that render. Never advance it to a future meal.
  return useMemo(() => snapshot ? Date.now() : now, [snapshot, now]);
}
