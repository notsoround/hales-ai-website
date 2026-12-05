import { useEffect, useState } from 'react';
import { accountData, AccountRequestError } from './accountSession';

export type CoachingStyle = 'gentle' | 'direct' | 'practical';
type Answers = {
  goal: string | null;
  dietaryPreferences: string[];
  foodsToAvoid: string[];
  coachingStyle: CoachingStyle | null;
};
export type Intake = {
  schemaVersion: 1;
  revision: number;
  status: 'not_started' | 'draft' | 'complete';
  answers: Answers;
};
export type IntakeResponse = { intake: Intake };

export function useAccountIntake(enabled: boolean) {
  const [profile, setProfile] = useState<Intake | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoadError(false);
    accountData<IntakeResponse>({ action: 'intake_get' }, controller.signal)
      .then(result => {
        if (!controller.signal.aborted && result.intake?.schemaVersion === 1) setProfile(result.intake);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        const unavailable = error instanceof AccountRequestError && ['intake_not_ready', 'invalid_request', 'account_action_not_ready'].includes(error.code);
        if (!unavailable) setLoadError(true);
      });
    return () => controller.abort();
  }, [enabled, retry]);
  return { profile, setProfile, loadError, reload: () => setRetry(value => value + 1) };
}

