import type { Guided } from './onboarding/model';
import { useEffect, useState } from 'react';
import { accountData, AccountRequestError, assertGeneration } from './accountSession';

export type CoachingStyle = 'gentle' | 'direct' | 'practical';
type Answers = {
  guided?: Guided;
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

type IntakeSave = {
  expectedRevision: number;
  status: 'draft' | 'complete';
  answers: Answers;
  requestId: string;
  voiceSessionId?: string;
};

function matches(intake: Intake, body: IntakeSave) {
  if (intake?.schemaVersion !== 1 || intake.status !== body.status || !intake.answers ||
      !Number.isSafeInteger(intake.revision) || intake.revision < Math.max(body.expectedRevision, 1)) return false;
  const saved = intake.answers;
  if (body.answers.guided) {
    const expected = JSON.parse(JSON.stringify(body.answers.guided));
    const actual = intake.answers.guided;
    if (!actual || Object.keys(actual).length !== Object.keys(expected).length ||
        Object.entries(actual).some(([key,value]) => JSON.stringify(expected[key]) !== JSON.stringify(value))) return false;
  }
  return saved.goal === body.answers.goal && saved.coachingStyle === body.answers.coachingStyle
    && (['dietaryPreferences', 'foodsToAvoid'] as const).every(key =>
      Array.isArray(saved[key]) && saved[key].length === body.answers[key].length
      && saved[key].every((value, i) => value === body.answers[key][i].replace(/\s+/g, ' ')));
}

// The server can return the latest profile on an idempotent replay. Require
// both the receipt and a fresh owner-scoped read to match before confirming.
export async function saveVerifiedIntake(body: IntakeSave, generation: number, signal?: AbortSignal) {
  assertGeneration(generation);
  const { intake: receipt } = await accountData<IntakeResponse>({
    ...body, action: 'intake_save', schemaVersion: 1, confirmed: true,
  }, signal);
  assertGeneration(generation);
  if (!matches(receipt, body)) throw Error('Unconfirmed setup receipt');
  const { intake } = await accountData<IntakeResponse>({ action: 'intake_get' }, signal);
  assertGeneration(generation);
  if (intake?.revision > receipt.revision) throw new AccountRequestError('Your setup changed.', 'intake_changed');
  if (!matches(intake, body) || intake.revision !== receipt.revision) throw Error('Unconfirmed setup readback');
  return intake;
}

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

