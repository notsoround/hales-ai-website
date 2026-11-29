import { useEffect, useReducer, useState, useSyncExternalStore } from 'react';
import { accountData, sessionSnapshot, subscribeSession } from './accountSession';
import { useDataChanged } from './dataChanges';
import { readSchedule, type FastingSchedule } from './fastingScheduleModel';
import { useLab } from './labsFlags';

type Read = { revision: number; generation: number; plan: FastingSchedule | null; error: boolean };
export function useFastingSchedule(visible = true) {
  const optedIn = useLab('fasting-schedule');
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const enabled = Boolean(visible && optedIn && session.identity);
  const [result, setResult] = useState<Read | null>(null);
  const [revision,reload] = useReducer(n => n+1, 0);
  useDataChanged(['plan'],reload);
  useEffect(() => {
    let current = true;
    if (enabled) {
      accountData<{plan:Record<string,unknown>}>({action:'coach_plan_get'}).then(response => {
        const plan = readSchedule(response.plan.fasting_schedule);
        if (current) setResult({revision,generation:session.generation,plan,error:false});
      }).catch(() => {
        if (current) setResult({revision,generation:session.generation,plan:null,error:true});
      });
    }
    return () => { current = false; };
  },[enabled,session.generation,revision]);
  const read = enabled && result?.generation === session.generation && result.revision === revision ? result : null;
  return { enabled, plan:read?.plan ?? null, ready:!!read && !read.error, error:!!read?.error, reload, generation:session.generation };
}
