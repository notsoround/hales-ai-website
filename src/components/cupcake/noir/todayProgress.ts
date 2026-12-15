import type { TodayCommitment } from './todayCommitment';

type Measurements = {
  steps: number | null;
  meals: number | null;
  weighed: boolean | null;
};

type CommitmentProgress = {
  points: 0 | 1 | null;
  source: string;
  steps?: { recorded: number; target: number; percentage: number };
};

/** A manual completion changes the score, never the goal or the day it belongs to. */
export function stepCommitmentTarget(commitment: TodayCommitment | null, day: string): number | null {
  if (commitment?.day !== day || typeof commitment.text !== 'string') return null;
  const text = commitment.text.trim().toLowerCase();
  const stepGoal = /^(?:walk )?(\d+|\d{1,3}(?:,\d{3})+) steps?(?: today)?$/.exec(text);
  const count = stepGoal ? Number(stepGoal[1].replace(/,/g, '')) : 0;
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

export function commitmentProgress(commitment: TodayCommitment | null, measured: Measurements): CommitmentProgress | null {
  if (!commitment) return null;
  if (commitment.done) return { points: 1, source: 'Marked complete by you' };

  const text = commitment.text.trim().toLowerCase();
  const count = stepCommitmentTarget(commitment, commitment.day);
  if (count !== null) {
    if (measured.steps === null) return { points: null, source: 'Step data unavailable' };
    const done = measured.steps >= count;
    return {
      points: done ? 1 : 0,
      source: 'From steps logged today',
      steps: {
        recorded: measured.steps, target: count,
        percentage: done ? 100 : Math.floor(measured.steps / count * 100),
      },
    };
  }
  if (/^(?:quick )?weigh(?:-| )in(?: today)?$|^log (?:a |my )?weigh-in(?: today)?$/.test(text)) {
    return measured.weighed === null
      ? { points: null, source: 'Weigh-in history unavailable' } as const
      : { points: measured.weighed ? 1 : 0, source: 'From weigh-ins logged today' } as const;
  }
  if (/^log (?:a|one|1) meal(?: today)?$/.test(text)) {
    return measured.meals === null
      ? { points: null, source: 'Meal log unavailable' } as const
      : { points: measured.meals > 0 ? 1 : 0, source: 'From meals logged today' } as const;
  }
  return null;
}

export function shouldShowWeighReminder(enabled: boolean, hour: number, weighed: boolean | null, dismissed: boolean) {
  return enabled && hour >= 5 && hour < 12 && weighed === false && !dismissed;
}
