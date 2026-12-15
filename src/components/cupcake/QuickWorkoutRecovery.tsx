import { useRef, useState } from 'react';
import { accountData, assertGeneration, sessionSnapshot } from './accountSession';
import { notifyDataChanged } from './dataChanges';
import type { FoodMeal } from './DashboardView';
import { mealTimeLabel } from './nutritionModel';
import { savedQuickWorkout, recoverQuickWorkout } from './quickLogBatch';
import { cue } from './feedback';
import './mixed-quick-review.css';

export function QuickWorkoutRecovery({ meal }: { meal: FoodMeal }) {
  const source = savedQuickWorkout(meal);
  const [generation] = useState(() => sessionSnapshot().generation);
  const [state, set] = useState<'idle'|'checking'|'saving'|'saved'|'missing'|'possible'|'error'>('idle');
  const lock = useRef(false);
  if (!source || Date.now() - source.at > 31 * 86400000) return null;
  const confirm = state === 'missing';
  async function check() {
    if (lock.current || !source) return;
    lock.current = true;
    set(confirm ? 'saving' : 'checking');
    try {
      const status = await recoverQuickWorkout(source, async <T,>(body: Record<string, unknown>) => {
        assertGeneration(generation);
        const data = await accountData<T>(body);
        assertGeneration(generation);
        return data;
      }, Date.now(), confirm);
      assertGeneration(generation);
      set(status);
      if (status === 'saved') {
        notifyDataChanged('exercise');
        if (confirm) cue('saved');
      }
    } catch { set('error'); } finally { lock.current = false; }
  }
  if (state === 'idle') return <button type="button" className="cc-text-button" onClick={check}>Check exercise from this note</button>;
  return <section className="cc-recover-workout" aria-label="Exercise in this Quick note">
    <strong>{source.text}</strong>
    <p className="cc-muted cc-small">Food already logged · {mealTimeLabel(meal.consumedAt!)}</p>
    <p role="status">{{
      missing: 'Log just the exercise at this time, without a calorie estimate?',
      checking: 'Checking exercise history…', saving: 'Saving exercise…',
      saved: 'Exercise logged. Food unchanged.', possible: 'Similar exercise nearby. Review Fitness before adding another.',
      error: 'Exercise unconfirmed. Check again before adding anything.',
    }[state]}</p>
    {(confirm || state === 'error') && <button type="button" className="cc-primary" onClick={check}>
      {confirm ? 'Save exercise' : 'Check again'}
    </button>}
  </section>;
}
