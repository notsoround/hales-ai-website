import { useId, useRef, useState } from 'react';
import { Check, ChevronDown, Footprints, Sparkles } from 'lucide-react';
import { cue } from '../feedback';
import { personalStorage } from '../personalStorage';
import type { TodayTone } from '../onboarding/model';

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
};
type Step = keyof typeof steps;
type Status = 'ready' | 'done' | 'skipped';
const alternate: Record<Step, Step> = { pause: 'move', move: 'reflect', reflect: 'pause' };
const KEY = 'cupcake-today-next-step';

function readStatus(day: string): Status {
  try {
    const stored = personalStorage('localStorage').getItem(KEY);
    if (stored === `${day}:done`) return 'done';
    if (stored === `${day}:skipped`) return 'skipped';
  } catch { /* The card works in memory when storage is unavailable. */ }
  return 'ready';
}

const coaching: Record<TodayTone, Record<Step | 'done', string>> = {
  knox: {
    pause: 'You can put the day down for a minute. Start with the phone. Let your shoulders follow.',
    move: 'Your coffee takes two minutes. Walk a little or stretch while it brews.',
    reflect: 'What did you do today even though you nearly talked yourself out of it?',
    done: 'You kept a promise to yourself. Remember that tomorrow.',
  },
  'knox-spark': {
    pause: 'Ambition looks good on you. So does a minute off the clock. Take one.',
    move: 'A little walk or stretch? Give it the length of your favorite song. You pick the music.',
    reflect: 'Humor me. What did you pull off today that deserves a little admiration?',
    done: 'A person who follows through. That’s attractive.',
  },
  'knox-partner': {
    pause: 'Mon amour, the world can wait. One minute, no phone. Just breathe.',
    move: 'Dance with me, love? Pick one song. Even a slow shoulder roll counts.',
    reflect: 'Darling, what would I have caught you doing today that you’re too modest to mention?',
    done: 'Look at you keeping your word. I’m proud of you, love.',
  },
  roxy: {
    pause: 'Your inbox will survive a minute without you. Drop those shoulders and breathe.',
    move: 'Your chair has had enough quality time. Fancy a two-minute walk or stretch?',
    reflect: 'Time to brag a little. What’s one thing you pulled off today?',
    done: 'Look at you, keeping promises. I could get used to this.',
  },
  'roxy-spark': {
    pause: 'Hey, trouble. Put the phone down for a minute. Unclench that gorgeous jaw.',
    move: 'Flirting with the idea of a walk? Make the first move. Two minutes or a stretch will do.',
    reflect: 'I’m a sucker for a good comeback. What nearly went sideways today that you handled?',
    done: 'Well, damn. Follow-through looks good on you.',
  },
  'roxy-partner': {
    pause: 'Babe, you’re taking care of everyone. Who’s taking care of you? One quiet minute, please.',
    move: 'Love you. Still calling your bluff on “no time.” Two minutes for a walk or stretch?',
    reflect: 'Sweetheart, give me one thing you deserve credit for. And don’t you dare say “nothing.”',
    done: 'Hell yes, babe. That’s the kind of small win I’d put on the fridge.',
  },
  gentle: {
    pause: 'Give yourself a minute. Let your shoulders relax and take a few easy breaths.',
    move: 'If it feels good, stretch a little or take an easy walk. Two minutes is plenty.',
    reflect: 'What’s one small thing you’re glad you did today? Give yourself credit for it.',
    done: 'Nice work. That moment was yours.',
  },
  direct: {
    pause: 'Phone down. Shoulders loose. Take one minute to breathe.',
    move: 'Pick a walk or a stretch. Give it two minutes.',
    reflect: 'Name one thing you followed through on today. Count it.',
    done: 'That’s one small win. Take it.',
  },
  practical: {
    pause: 'Set a one-minute timer. Look away from the screen and breathe comfortably.',
    move: 'Pick a two-minute route or stretch in place. Mark it done when you finish.',
    reflect: 'Pick one thing you finished today and one detail that helped you do it.',
    done: 'Step complete for today.',
  },
};

export function TodayNextStep({ day, hour, sleptMinutes, stepGoalMet, coachingStyle, sassy }: {
  coachingStyle?: TodayTone | null;
  sassy?: boolean;
  day: string;
  hour: number;
  sleptMinutes: number | null;
  stepGoalMet: boolean;
}) {
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState(() => readStatus(day));
  const [selected, setSelected] = useState<Step | null>(null);
  const [open, setOpen] = useState(false);

  const copy = coachingStyle ? coaching[coachingStyle] : null;
  const doneMessage = coachingStyle === 'direct' && sassy
    ? 'Hell yes. You followed through.'
    : copy?.done ?? 'Nice work. You made a little time for yourself.';
  const shortNight = sleptMinutes !== null && sleptMinutes < 360;
  const evening = hour >= 19 || hour < 5;
  const suggested: Step = shortNight ? 'pause' : evening || stepGoalMet ? 'reflect' : 'move';
  const step = selected ?? suggested;

  const update = (next: Status) => {
    setStatus(next);
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
    try {
      const storage = personalStorage('localStorage');
      if (next === 'ready') storage.removeItem(KEY);
      else storage.setItem(KEY, `${day}:${next}`);
      if (next === 'done') cue('goal');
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
            {status === 'done' ? doneMessage : status === 'skipped' ? 'Skipped for today.' : steps[step].title}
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
        <p>{step === 'pause' && shortNight && 'Your sleep log suggests a short night. '}{copy?.[step] ?? steps[step].detail}</p>
        <div className="nx-next-step-options">
          <button type="button" onClick={() => update('done')}>Mark done</button>
          <button type="button" onClick={() => setSelected(alternate[step])}>Try another</button>
          <button type="button" onClick={() => update('skipped')}>Skip today</button>
        </div>
      </div>
    </section>
  );
}
