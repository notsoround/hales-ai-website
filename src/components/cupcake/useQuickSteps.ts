import { useEffect, useMemo, useState } from 'react';
import { accountData } from './accountSession';
import { validStepReading, type StepReading } from './quickLogActions';

export function useStepReading(day: string) {
  const [reload, reset] = useState(0);
  const request = useMemo(() => ({day, reload}), [day, reload]);
  const [state, set] = useState<{ request: typeof request; result: (StepReading & {history?: unknown}) | null }>();
  useEffect(() => {
    if (!day) return;
    const controller = new AbortController();
    accountData<StepReading>({ action: 'clock_steps_get', day }, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) set({ request, result: validStepReading(result, day) ? result : null });
      })
      .catch(() => { if (!controller.signal.aborted) set({ request, result: null }); });
    return () => controller.abort();
  }, [day, request]);
  return { entry: state?.request === request ? state.result : undefined, refresh: () => reset(n => n+1) };
}
