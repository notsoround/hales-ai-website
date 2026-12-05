import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { accountData, sessionSnapshot, subscribeSession } from './accountSession';
import { useDataChanged } from './dataChanges';
import { listExercises } from './exerciseApi';
import { clockBody, clockWalking, type ClockBody, type WalkingInterval } from './mealClockActivityData';
import { buildMealEnergyClock, MEAL_CLOCK_WINDOW_MS } from './mealEnergyClock';
import { useVisibleStepsRefresh } from './noir/useVisibleStepsRefresh';
import { addDays, nutritionDay, nutritionDayStart, type NutritionHistory, type NutritionSettings } from './nutritionModel';
import { useLab } from './labsFlags';

export type MealClockActivity = Omit<ClockBody, 'weightKg'> & {
  workouts: { id: string; at: number; minutes: number; kcal: number | null }[];
  walking: WalkingInterval[];
  walkingStatus: 'available' | 'unavailable';
  workoutStatus: 'available' | 'unavailable';
  loading: boolean;
};
const empty: MealClockActivity = {
  restingKcalPerDay: null, restingSource: null, workouts: [], walking: [], loading: true,
  walkingStatus: 'unavailable', workoutStatus: 'unavailable',
};

function useMealClockActivity(enabled: boolean): MealClockActivity {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot, sessionSnapshot);
  const [result,setResult] = useState<{ generation: number; data: MealClockActivity } | null>(null);
  const sequence = useRef(0);
  const invalidate = useCallback(() => { sequence.current++; }, []);
  const reload = useCallback(async () => {
    const read = ++sequence.current;
    if (!enabled || !session.identity) return;
    const now = Date.now(), today = nutritionDay(new Date(now)), startDay = addDays(today, -2);
    const [weight, body, exercise, steps] = await Promise.allSettled([
      accountData<{measurements: Parameters<typeof clockBody>[2]}>({action:'weight_list', start:new Date(nutritionDayStart(addDays(today, -30))).toISOString(), end:new Date(now).toISOString(), limit:1}),
      accountData<{checkins: Parameters<typeof clockBody>[1]}>({action:'body_checkin_list'}),
      listExercises(accountData, nutritionDayStart(startDay), now),
      accountData<{a55Intervals?: unknown}>({action:'steps_list', start:startDay, end:today, includeA55Intervals:true}),
    ]);
    if (sequence.current !== read || sessionSnapshot().generation !== session.generation) return;
    const measured = weight.status === 'fulfilled' && Array.isArray(weight.value.measurements) ? weight.value.measurements : [];
    const checkins = body.status === 'fulfilled' && Array.isArray(body.value.checkins) ? body.value.checkins : [];
    const baseline = clockBody(now, checkins, measured);
    const rows = steps.status === 'fulfilled' ? steps.value.a55Intervals : undefined;
    const entries = exercise.status === 'fulfilled' ? exercise.value : [];
    const walking = clockWalking(rows, baseline.weightKg, now);
    setResult({generation:session.generation,data:{
      restingKcalPerDay:baseline.restingKcalPerDay, restingSource:baseline.restingSource, loading:false,
      workouts: entries.map(row => ({id:row.id,at:row.at,minutes:row.minutes,kcal:row.basis === 'local-met' ? row.kcal : null})),
      walking,
      walkingStatus: walking.some(row => row.endAt > now - MEAL_CLOCK_WINDOW_MS) ? 'available' : 'unavailable',
      workoutStatus: exercise.status === 'fulfilled' && entries.length < 100
        && entries.every(row => row.at <= now - MEAL_CLOCK_WINDOW_MS || (row.basis === 'local-met' && row.minutes > 0)) ? 'available' : 'unavailable',
    }});
  },[enabled,session.generation,session.identity]);
  useEffect(() => {
    void reload();
    return invalidate;
  },[reload,invalidate]);
  useVisibleStepsRefresh(reload, enabled);
  useDataChanged(['exercise','weight'],reload);
  return result?.generation === session.generation ? result.data : empty;
}

/** Both calorie dials and the Food list use the same timed meals, activity and allocation. */
export function useMealEnergyClock(history: NutritionHistory | null | undefined, settings: NutritionSettings, now: number, visible: boolean, clockWorkspace = false) {
  const optedIn = useLab('meal-energy-clock');
  const enabled = visible && (optedIn || clockWorkspace) && !!history;
  const activity = useMealClockActivity(enabled);
  const clock = useMemo(() => {
    if (!enabled || !history || activity.loading) return null;
    const estimate = buildMealEnergyClock({
      meals: history.meals, settings, now, restingKcalPerDay: activity.restingKcalPerDay,
      walking: activity.walking, workouts: activity.workouts,
    });
    if (history.complete && !history.undatedLoggedCount && !history.unknownTimeCount) return estimate;
    return { ...estimate, partial: true, remainingKcal: estimate.remainingKcal === 0 ? null : estimate.remainingKcal };
  }, [enabled, history, settings, now, activity]);
  return { clock, activity, optedIn };
}
