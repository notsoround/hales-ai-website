import { useEffect, useReducer, useState, useSyncExternalStore } from 'react';
import { accountData, assertGeneration, invalidateAccountReads, sessionSnapshot, subscribeSession } from './accountSession';
import { useDataChanged } from './dataChanges';
import { readSchedule, type FastingSchedule } from './fastingScheduleModel';
import { useSteadyMeals, writeSteadyMeals } from './todayGuidancePreference';
import { useLab } from './labsFlags';

type Timing = {mode:'steady'|'fasting'};
type Read = { revision: number; generation: number; plan: FastingSchedule | null; timing: Timing | null; error: boolean };
export function useFastingSchedule(visible = true, withTiming = false) {
  const optedIn = useLab('fasting-schedule');
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const enabled = Boolean(visible && optedIn && session.identity);
  const shouldRead = enabled || Boolean(visible && withTiming && session.identity);
  const steadyOnDevice = useSteadyMeals();
  const [result, setResult] = useState<Read | null>(null);
  const [revision,reload] = useReducer(n => n+1, 0);
  useDataChanged(['plan'],reload);
  useEffect(() => {
    let current = true;
    if (shouldRead) {
      accountData<{plan:Record<string,unknown>}>({action:'coach_plan_get'}).then(response => {
        const timing = (response.plan.meal_timing ?? null) as Timing|null;
        if (timing !== null && !['steady','fasting'].includes(timing.mode)) throw Error('Unknown meal focus');
        const plan = readSchedule(response.plan.fasting_schedule);
        if (current) {
          assertGeneration(session.generation);
          if (withTiming && timing) writeSteadyMeals(timing.mode === 'steady');
          setResult({revision,generation:session.generation,plan,timing,error:false});
        }
      }).catch(() => {
        if (current) setResult({revision,generation:session.generation,plan:null,timing:null,error:true});
      });
    }
    return () => { current = false; };
  },[shouldRead,withTiming,session.generation,revision]);
  const read = shouldRead && result?.generation === session.generation && result.revision === revision ? result : null;
  const timing = read?.timing ?? null;
  const steady = timing ? timing.mode==='steady' : steadyOnDevice;
  async function saveSteady(regular:boolean) {
    if (!session.identity) return writeSteadyMeals(regular);
    if (!read || read.error) { reload(); return false; }
    const value:Timing = {mode:regular?'steady':'fasting'};
    try {
      assertGeneration(session.generation);
      const response = await accountData<{meal_timing:Timing}>({action:'coach_plan_set', kind:'meal_timing',
        value, expected_value:timing});
      assertGeneration(session.generation);
      if (response.meal_timing?.mode !== value.mode) throw Error('Meal focus unverified');
      invalidateAccountReads(['coach_plan_get']);
      writeSteadyMeals(regular);
      setResult({...read,timing:value});
      return true;
    } catch {
      if (sessionSnapshot().generation === session.generation) {
        invalidateAccountReads(['coach_plan_get']);
        reload();
      }
      return false;
    }
  }
  // The account preference drives presentation only. The established Lab and
  // Clock scoring rules still use the same plan and bonus cap as before.
  return {enabled,plan:enabled ? read?.plan ?? null : null,
    displayPlan:enabled || timing?.mode==='fasting' ? read?.plan ?? null : null,
    steady,saveSteady,loadingTiming:withTiming && shouldRead && !read,
    ready:!!read && !read.error,error:enabled && !!read?.error,reload,generation:session.generation};
}
