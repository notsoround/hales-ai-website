import { useCallback, useEffect, useState } from 'react';
import { accountData } from './accountSession';
import { ACCOUNT_SESSIONS } from './accountMode';
import { useDataChanged } from './dataChanges';
import { NUTRITION_TIME_ZONE } from './nutritionModel';

export type DailySleep = {
  status: 'recorded' | 'no_record' | 'unavailable'; source?: string;
  asleepMinutes?: number | null; sessionMinutes?: number | null; estimated?: boolean; reason?: string; reportedAt?: string | null;
};
export function sleepSourceLabel(sleep: DailySleep) {
  const sources: Record<string, string> = { google_sleep_api_phone: 'Phone', ringconn: 'RingConn', apple_health: 'Apple Health', health_connect: 'Health Connect' };
  return `${sources[sleep.source || ''] || 'Saved sleep'}${sleep.estimated ? ' estimate' : ''}`;
}
export function recordedSleepMinutes(sleep: DailySleep | null): number | null {
  const minutes = sleep?.asleepMinutes;
  return sleep?.status === 'recorded' && typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0 && minutes <= 1440 ? minutes : null;
}
/** Keep a session-only duration visible without crediting it as time asleep. */
export function sleepDuration(sleep: DailySleep | null) {
  const asleep = recordedSleepMinutes(sleep);
  const session = sleep?.status === 'recorded' ? sleep.sessionMinutes : null;
  return asleep ?? (typeof session === 'number' && Number.isFinite(session) && session >= 0 && session <= 1440 ? session : null);
}

/** Same dated, account-bound read as Recap. Never supplies missing ring stages or merges sources. */
export function useDailySleep(date: string) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ date: string; sleep: DailySleep | null; loading: boolean; error: boolean }>({ date, sleep: null, loading: ACCOUNT_SESSIONS, error: false });
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  useDataChanged([], retry);
  useEffect(() => {
    if (!ACCOUNT_SESSIONS) return;
    const controller = new AbortController();
    setState({ date, sleep: null, loading: true, error: false });
    void accountData<{ recap?: { date: string; timezone: string; sleep: DailySleep } }>({ action: 'daily_recap', date }, controller.signal).then(({ recap }) => {
      if (!recap || recap.date !== date || recap.timezone !== NUTRITION_TIME_ZONE || !['recorded', 'no_record', 'unavailable'].includes(recap.sleep?.status)) throw Error('Sleep unavailable');
      if (!controller.signal.aborted) setState({ date, sleep: recap.sleep, loading: false, error: false });
    }).catch(() => { if (!controller.signal.aborted) setState({ date, sleep: null, loading: false, error: true }); });
    return () => controller.abort();
  }, [date, attempt]);
  return { ...(state.date === date ? state : { date, sleep: null, loading: true, error: false }), retry };
}
