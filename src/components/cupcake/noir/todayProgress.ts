import type { TodayCommitment } from './todayCommitment';

type Measurements = {
  steps: number | null;
  meals: number | null;
  weighed: boolean | null;
};

export function commitmentProgress(commitment: TodayCommitment | null, measured: Measurements) {
  if (!commitment) return null;
  if (commitment.done) return { points: 1, source: 'Marked complete by you' } as const;

  const text = commitment.text.trim().toLowerCase();
  const stepGoal = /^(?:walk )?(\d[\d,]*) steps?(?: today)?$/.exec(text);
  if (stepGoal) {
    const count = Number(stepGoal[1].replace(/,/g, ''));
    if (!Number.isSafeInteger(count) || count < 1) return null;
    return measured.steps === null
      ? { points: null, source: 'Step data unavailable' } as const
      : { points: measured.steps >= count ? 1 : 0, source: 'From steps logged today' } as const;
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
