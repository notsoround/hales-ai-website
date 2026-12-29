import { useCallback, useEffect, useRef, useState } from 'react';
import { sessionSnapshot } from '../accountSession';
import { useDataChanged } from '../dataChanges';
import { libraryRequest } from '../library';
import { addDays } from '../nutritionModel';
import { stepsHistory, StepsUnavailableError, type StepsDay } from '../stepsApi';
import { useVisibleStepsRefresh } from './useVisibleStepsRefresh';

type StepsHistory = { status: 'loading' | 'ready' | 'unavailable' | 'error'; days: StepsDay[]; phoneAverage: boolean };
const EMPTY: StepsHistory = { status: 'loading', days: [], phoneAverage: false };
const HISTORY_MS = 5 * 60_000;

export function useStepsHistory(today: string, lookbackDays: number) {
  const generation = sessionSnapshot().generation;
  const [history, setHistory] = useState({ ...EMPTY, generation });
  const sequence = useRef(0);
  const invalidate = useCallback(() => { sequence.current++; }, []);
  const busy = useRef(false);
  const lastFull = useRef(0);
  const started = useRef(0);

  const read = useCallback(async (automatic: boolean) => {
    if (generation !== sessionSnapshot().generation) return;
    const now = Date.now();
    // A reconnect or long resume can also trigger a full account refresh.
    if (automatic && (busy.current || now - started.current < 1_000)) return;
    const todayOnly = automatic && lastFull.current > 0 && now - lastFull.current < HISTORY_MS;
    const request = ++sequence.current;
    started.current = now;
    busy.current = true;
    if (!automatic) setHistory(prev => ({ ...(prev.generation === generation ? prev : EMPTY), generation, status: 'loading' }));
    try {
      const result = await stepsHistory(libraryRequest, todayOnly ? today : addDays(today, -lookbackDays), today);
      if (sequence.current !== request || generation !== sessionSnapshot().generation) return;
      if (!todayOnly) {
        lastFull.current = Date.now();
        setHistory({ status: 'ready', generation, ...result });
      } else {
        // Replace today's server-selected winner and its samples together.
        // Never accumulate the new count or add sensor and voice totals.
        const current = result.days.filter(day => day.date === today);
        setHistory(prev => ({ ...prev, status: 'ready',
          days: [...current, ...prev.days.filter(day => day.date !== today)],
          phoneAverage: result.phoneAverage || prev.phoneAverage }));
      }
    } catch (error) {
      if (sequence.current !== request || generation !== sessionSnapshot().generation) return;
      if (error instanceof StepsUnavailableError) {
        lastFull.current = 0;
        setHistory({ ...EMPTY, generation, status: 'unavailable' });
      } else setHistory(prev => ({ ...prev, status: 'error' }));
    } finally {
      if (sequence.current === request) busy.current = false;
    }
  }, [today, lookbackDays, generation]);
  const reload = useCallback(() => read(false), [read]);
  const refreshToday = useCallback(() => { void read(true); }, [read]);
  useEffect(() => {
    lastFull.current = 0;
    void reload();
    return invalidate;
  }, [reload, invalidate]);
  useVisibleStepsRefresh(refreshToday, true, 'today');
  useDataChanged(['steps', 'exercise', 'call-review'], reload);
  return { ...(history.generation === generation ? history : EMPTY), reload };
}
