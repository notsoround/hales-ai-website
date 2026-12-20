import { useRef, useState } from 'react';
import { cupcakeHref } from './accountMode';
import { accountData, assertGeneration, sessionSnapshot } from './accountSession';
import type { ActivityReview } from './accountVoicePostCall';
import { notifyDataChanged } from './dataChanges';
import { exerciseReceiptId } from './exerciseApi';
import { dayLabel } from './nutritionModel';
import { saveQuickLog, validStepReading, type StepReading } from './quickLogActions';
import { useStepReading } from './useQuickSteps';
import './activity-review.css';

const format = (number: number) => number.toLocaleString('en-US');
const whole = (value: string, max: number) => /^[1-9]\d{0,5}$/.test(value) && Number(value) <= max ? Number(value) : 0;
type Send = <T>(body: Record<string, unknown>) => Promise<T>;

// Keep one lock per proposal. A second tap, a dropped response or an account
// switch must never turn the same suggestion into another write.
function useActivitySave() {
  const [generation] = useState(() => sessionSnapshot().generation);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [failed, setFailed] = useState(false);
  const send: Send = async <T,>(body: Record<string, unknown>) => {
    assertGeneration(generation);
    const result = await accountData<T>(body);
    assertGeneration(generation);
    return result;
  };
  async function save(action: (send: Send) => Promise<string>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const text = await action(send);
      assertGeneration(generation);
      setReceipt(text);
      notifyDataChanged('exercise');
    } catch {
      lock.current = false;
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return {busy, failed, receipt, save, clearFailure: () => setFailed(false)};
}

type Check = (requestId: string) => Promise<void>;
function ReviewSteps({ proposal, day, beforeSave }: { beforeSave?: Check; proposal: NonNullable<ActivityReview['steps']>; day: string }) {
  const {entry, refresh} = useStepReading(day);
  const {busy, failed, receipt, save, clearFailure} = useActivitySave();
  const [value, setValue] = useState(proposal.count === null ? '' : String(proposal.count));
  const steps = whole(value, 100000);
  const projected = (entry?.steps ?? 0) + steps;
  if (receipt) return <p role="status">{receipt}</p>;
  if (entry?.requestId === proposal.requestId && entry.source === 'owner-reported' && entry.steps !== null)
    return <p role="status">Already counted. Recorded total {format(entry.steps)} steps.</p>;

  function confirm(extra: boolean) {
    if (!entry || !steps || (extra && projected > 100000)) return;
    void save(async send => {
      await beforeSave?.(proposal.requestId);
      const common = {day, requestId: proposal.requestId, expectedRevision: entry.revision};
      // Device readings can change even when the manual revision stays the same.
      // The add endpoint also checks expectedSteps inside the write transaction.
      if (!extra) {
        const latest = await send<StepReading>({action: 'clock_steps_get', day});
        if (!validStepReading(latest, day) || latest.revision !== entry.revision || latest.steps !== entry.steps)
          throw Error('Step reading changed');
      }
      const result = await saveQuickLog(extra
        ? {...common, action: 'clock_steps_add', reason: 'Confirmed extra steps from a call', expectedSteps: entry.steps, delta: steps}
        : {...common, action: 'clock_steps_save', reason: 'Confirmed daily total from a call', steps}, send);
      return result.title + '. ' + result.detail;
    });
  }
  return <section aria-label="Review steps">
    {proposal.count === null && <p>We heard different step counts. Enter a count to update your steps. You can skip this field.</p>}
    <label>{beforeSave ? 'Steps' : 'Steps from your call'}
      <input type="text" inputMode="numeric" autoComplete="off" disabled={busy} value={value}
        aria-invalid={!!value && !steps} onChange={event => setValue(event.target.value)} />
    </label>
    {value && !steps && <p role="alert">Enter 1 to 100,000 whole steps.</p>}
    {entry === undefined && <p role="status">Checking your step count…</p>}
    {entry && <>
      <p>{entry.steps == null ? 'No recorded total yet.' : 'Recorded so far · ' + format(entry.steps) + ' steps'}</p>
      <div className="cc-activity-choices">
        <button type="button" disabled={!steps || busy || failed || projected > 100000} onClick={() => confirm(true)}>
          Add extra steps
          {steps > 0 && <small>{projected > 100000 ? 'Over 100,000' : 'New total ' + format(projected)}</small>}
        </button>
        <button type="button" disabled={!steps || busy || failed} onClick={() => confirm(false)}>
          Set daily total
          {steps > 0 && <small>{format(steps)} steps</small>}
        </button>
      </div>
    </>}
    {busy && <p role="status">Saving steps…</p>}
    {(entry === null || failed) && <p role="alert">
      {failed ? 'Step change unconfirmed. Check your total before retrying.' : 'Couldn’t check your step count.'}
    </p>}
    {!busy && entry !== undefined && <button type="button" className="cc-text-button"
      onClick={() => { clearFailure(); refresh(); }}>Refresh step count</button>}
  </section>;
}

function ReviewSet({ proposal, beforeSave }: { beforeSave?: Check; proposal: NonNullable<ActivityReview['exercise']> }) {
  const {busy, failed, receipt, save} = useActivitySave();
  const [value, setValue] = useState(String(proposal.reps));
  const {requestId, performedAt, activity} = proposal;
  const reps = whole(value, 1000);
  if (receipt) return <p role="status">{receipt}</p>;
  const description = reps + ' ' + (reps === 1 ? activity.slice(0, -1) : activity);
  async function confirm(send: Send) {
    const id = await exerciseReceiptId(requestId);
    await beforeSave?.(requestId);
    const basis = 'quick-log-unestimated';
    const {entry, created} = await send<{created: boolean; entry: {
      id: string; description: string; performedAt: string; basis: string; minutes: number; kcal: number;
      items: {activity: string; reps: number}[];
    }}>({action: 'exercise_log', requestId, description, performedAt, minutes: 0, kcal: 0, basis, items: [{activity, reps}]});
    if (typeof created !== 'boolean' || entry?.id !== id || entry.description !== description ||
        Date.parse(entry.performedAt) !== Date.parse(performedAt) || entry.minutes !== 0 || entry.kcal !== 0 ||
        entry.basis !== basis || !Array.isArray(entry.items) || entry.items.length !== 1 ||
        entry.items[0]?.activity !== activity || entry.items[0].reps !== reps) throw Error('Unconfirmed workout');
    return created ? 'Saved ' + description + ' in Fitness.' : 'Already handled. No new workout added.';
  }
  return <section aria-label="Review exercise" className="cc-review-set">
    <label><span className={beforeSave ? 'cc-set-name' : undefined}>Check the reps for {activity}</span>
      <input type="text" inputMode="numeric" autoComplete="off" disabled={busy} value={value}
        aria-invalid={!reps} onChange={event => setValue(event.target.value)} />
    </label>
    {!reps && <p role="alert">Enter 1 to 1,000 whole reps.</p>}
    <button className="cc-activity-confirm" type="button" disabled={!reps || busy} onClick={() => void save(confirm)}>
      {busy ? 'Saving workout…' : reps ? 'Save ' + description : 'Save reps'}
    </button>
    {failed && <p role="alert">Workout unconfirmed. Check Fitness before retrying this set.</p>}
  </section>;
}

export default function ActivityReviewCard({ review, additional = [], beforeSave }: {
  review: ActivityReview; additional?: ActivityReview[]; beforeSave?: Check;
}) {
  const {day, steps, exercise} = review;
  if (!steps && !exercise) return null;
  return <section className="cc-activity-review" aria-label="Activity from this call">
    <h5>{beforeSave ? 'Ready to log' : 'Check your activity'} · <time dateTime={day}>{dayLabel(day)}</time></h5>
    {steps && <ReviewSteps key={steps.requestId} proposal={steps} day={day} beforeSave={beforeSave} />}
    {[review, ...additional].map(r => r.exercise && <ReviewSet key={r.exercise.requestId} proposal={r.exercise} beforeSave={beforeSave}/>)}
    {beforeSave && <p className="cc-small cc-muted">Reps count toward your workout. A calorie estimate needs more detail.</p>}
    <a className="cc-text-button" href={cupcakeHref('/cupcake?tab=fitness')}>Open Fitness</a>
  </section>;
}
