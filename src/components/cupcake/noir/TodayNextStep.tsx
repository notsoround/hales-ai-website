import { useId, useRef, useState } from 'react';
import { Check, ChevronDown, Footprints, Sparkles } from 'lucide-react';
import { personalStorage } from '../personalStorage';

const steps = {
  pause: {
    title: 'Take a quiet minute',
    detail: 'Let your shoulders drop, look away from the screen, and take a few easy breaths.',
  },
  move: {
    title: 'Move for two minutes',
    detail: 'If movement feels good, take an easy walk or try a gentle stretch where you are.',
  },
  reflect: {
    title: 'Notice one thing you did today',
    detail: 'Think of one thing you handled, however small. Give yourself a moment to count it.',
  },
  goal: {
    title: 'Take one small step toward your goal',
    detail: 'Pick an action you could do in a minute, then give it a try.',
  },
};
type Step = keyof typeof steps;
type Status = 'ready' | 'done' | 'skipped';
export type CoachingStyle = 'gentle' | 'direct' | 'practical';
const alternate: Record<Step, Step> = { pause: 'move', move: 'reflect', reflect: 'pause', goal: 'pause' };
const feedback: Record<CoachingStyle, string> = {
  gentle: 'Nice work. You made a little time for yourself.',
  direct: 'Done. That’s a step forward.',
  practical: 'One step done for today.',
};
const KEY = 'cupcake-today-next-step';

function readStatus(day: string): Status {
  try {
    const stored = personalStorage('localStorage').getItem(KEY);
    if (stored === `${day}:done`) return 'done';
    if (stored === `${day}:skipped`) return 'skipped';
  } catch { /* The card works in memory when storage is unavailable. */ }
  return 'ready';
}

export function TodayNextStep({ day, hour, sleptMinutes, stepGoalMet, setupGoal, coachingStyle = 'gentle' }: {
  day: string;
  hour: number;
  sleptMinutes: number | null;
  stepGoalMet: boolean;
  setupGoal?: string;
  coachingStyle?: CoachingStyle;
}) {
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState(() => readStatus(day));
  const [selected, setSelected] = useState<Step | null>(null);
  const [open, setOpen] = useState(false);

  const shortNight = sleptMinutes !== null && sleptMinutes < 360;
  const evening = hour >= 19 || hour < 5;
  const goal = setupGoal?.trim();
  const suggested: Step = shortNight ? 'pause' : goal ? 'goal' : evening || stepGoalMet ? 'reflect' : 'move';
  const step = selected ?? suggested;

  const update = (next: Status) => {
    setStatus(next);
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
    try {
      const storage = personalStorage('localStorage');
      if (next === 'ready') storage.removeItem(KEY);
      else storage.setItem(KEY, `${day}:${next}`);
    } catch { /* Completion and dismissal still work on the open screen. */ }
  };

  const onToggle = () => {
    if (status !== 'ready') {
      update('ready');
      return;
    }
    if (!open) setSelected(step);
    setOpen(!open);
  };

  return (
    <section className="nx-next-step" aria-labelledby={`${panelId}-title`} data-status={status}>
      <div className="nx-next-step-row">
        <span className="nx-today-action-icon" aria-hidden="true">
          {status === 'done' ? <Check size={19} /> : step === 'move' && status === 'ready' ? <Footprints size={19} /> : <Sparkles size={19} />}
        </span>
        <div className="nx-next-step-copy">
          <h3 id={`${panelId}-title`}>Next right step</h3>
          <p aria-live="polite">
            {status === 'done' ? feedback[coachingStyle] : status === 'skipped' ? 'Skipped for today.' : steps[step].title}
          </p>
        </div>
        <button
          ref={toggle}
          type="button"
          className="nx-next-step-toggle"
          aria-expanded={status === 'ready' ? open : undefined}
          aria-controls={status === 'ready' ? panelId : undefined}
          onClick={onToggle}
        >
          {status === 'done' ? 'Undo' : status === 'skipped' ? 'Show step' : open ? 'Close' : 'Try it'}
          {status === 'ready' && !open && <ChevronDown size={15} aria-hidden="true" />}
        </button>
      </div>
      <div id={panelId} className="nx-next-step-panel" hidden={!open}>
        {step === 'goal' && goal && <p>Your goal is <strong>{goal}</strong>.</p>}
        <p>{step === 'pause' && shortNight && 'Your sleep log suggests a short night. '}{steps[step].detail}</p>
        <div className="nx-next-step-options">
          <button type="button" onClick={() => update('done')}>Mark done</button>
          <button type="button" onClick={() => setSelected(step === 'reflect' && goal ? 'goal' : alternate[step])}>Try another</button>
          <button type="button" onClick={() => update('skipped')}>Skip today</button>
        </div>
      </div>
    </section>
  );
}
