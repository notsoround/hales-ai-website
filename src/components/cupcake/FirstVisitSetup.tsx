import { useRef, useState } from 'react';
import { Footprints, Moon, Utensils } from 'lucide-react';
import { AccountRequestError, assertGeneration } from './accountSession';
import { saveVerifiedIntake, type CoachingStyle } from './useAccountIntake';
import './first-visit.css';

const goals = [
  { label: 'Meals', goal: 'Log my meals', Icon: Utensils },
  { label: 'Activity', goal: 'Move more often', Icon: Footprints },
  { label: 'Sleep', goal: 'Keep a steady bedtime', Icon: Moon },
];
const styles = [
  { id: 'gentle', label: 'Gentle', example: 'Nice work. That moment was yours.' },
  { id: 'direct', label: 'Direct', example: 'Name one thing you followed through on today. Count it.' },
  { id: 'practical', label: 'Practical', example: 'Step complete for today.' },
] as const;

// Mounted only after a new invitation redemption and successful sign-in.
// Revision zero prevents this shortcut replacing setup started elsewhere.
export function FirstVisitSetup({ generation, onDone }: { generation: number; onDone: () => void }) {
  const [goal, setGoal] = useState('');
  const [style, setStyle] = useState<CoachingStyle | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'conflict' | 'unconfirmed' | null>(null);
  const lock = useRef(false);
  const request = useRef<{ payload: string; id: string } | null>(null);
  const conflict = error === 'conflict';
  const choice = styles.find(item => item.id === style);

  async function save() {
    if (lock.current || conflict || !goal.trim()) return;
    lock.current = true;
    setSaving(true);
    setError(null);
    const controller = new AbortController();
    // Keep setup optional on a slow connection. The server may still have
    // committed, so report uncertainty and retry unchanged answers by ID.
    const timer = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const answers = { goal: goal.trim(), coachingStyle: style, dietaryPreferences: [], foodsToAvoid: [] };
      const payload = JSON.stringify(answers);
      if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() };
      await saveVerifiedIntake({ expectedRevision: 0, status: 'complete', answers, requestId: request.current.id }, generation, controller.signal);
      assertGeneration(generation);
      onDone();
    } catch (reason) {
      setError(reason instanceof AccountRequestError && reason.code === 'intake_changed' ? 'conflict' : 'unconfirmed');
    } finally {
      window.clearTimeout(timer);
      lock.current = false;
      setSaving(false);
    }
  }

  return <form className="cc-first-visit" aria-label="Optional personal setup" onSubmit={event => { event.preventDefault(); void save(); }}>
    <p>No reports or photos shared. Edit later in <strong>Settings → Personal setup</strong>.</p>
    <fieldset disabled={saving || conflict}>
      <legend>What’s your personal goal?</legend>
      <div className="cc-first-choices">
        {goals.map(({ label, goal: value, Icon }) => <button type="button" key={label}
          aria-pressed={goal === value} onClick={() => setGoal(value)}>
          <Icon size={20} aria-hidden/>{label}
        </button>)}
      </div>
      <input aria-label="Your goal" type="text" autoComplete="off" maxLength={300} value={goal}
        onChange={event => setGoal(event.target.value)} placeholder="Or write your own goal"/>
    </fieldset>
    <fieldset disabled={saving || conflict}>
      <legend>How should I coach you? <small>Optional</small></legend>
      <div className="cc-first-choices">
        {styles.map(({ id, label }) => <button type="button" key={id} aria-pressed={style === id}
          onClick={() => setStyle(style === id ? null : id)}>{label}</button>)}
      </div>
      <p aria-live="polite">{choice ? '“' + choice.example + '”' : 'Preview the tone of Today’s next step.'}</p>
    </fieldset>
    {error && <p role="alert">{conflict
      ? 'Your setup changed elsewhere. Review it in Settings.'
      : 'Couldn’t verify your answers. Retry or check Personal setup in Settings.'}</p>}
    {!conflict && <button className="cc-primary" disabled={!goal.trim() || saving}>
      {saving ? 'Checking your answers…' : 'Save and continue'}
    </button>}
    <button className="cc-text-button" type="button" onClick={onDone} disabled={saving}>
      {error ? 'Open my Cupcake' : 'Skip for now'}
    </button>
  </form>;
}
