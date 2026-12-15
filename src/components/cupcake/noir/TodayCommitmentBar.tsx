/** Today "One Commitment" bar: the quick 1-tap lever that parts the clouds and shifts Today's Living Sky. */
import { useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Cloud, CloudRain, CloudSun, MoonStar, Pause, Play, Sun, X } from 'lucide-react';
import type { SkyPreference } from '../accountSkyPreference';
import type { DayPhase, SkyMood, SkyState } from './livingSky';
import { CommitmentChoices } from './CommitmentChoices';
import type { GoalResult, TodayCommitment } from './todayCommitment';

function SkyIcon({ phase, mood }: { phase: DayPhase; mood: SkyMood }) {
  if (mood === 'rain') return <CloudRain size={15} aria-hidden="true" />;
  if (mood === 'mist') return phase === 'night' ? <MoonStar size={15} aria-hidden="true" /> : <Cloud size={15} aria-hidden="true" />;
  if (mood === 'sunbreak') return <CloudSun size={15} aria-hidden="true" />;
  if (phase === 'night') return <MoonStar size={15} aria-hidden="true" />;
  return <Sun size={15} aria-hidden="true" />;
}

export function TodayCommitmentBar({
  sky,
  commitment, revision, saving, message, onRefresh,
  trackedDone = false,
  suggestions,
  skyPref,
  actionLabel,
  onAction,
  onToggleSkyPref,
  onCommit,
  onToggleDone,
  onClear,
}: {
  sky: SkyState;
  commitment: TodayCommitment | null;
  revision: number | null;
  saving: boolean;
  message: string;
  onRefresh: () => void;
  trackedDone?: boolean;
  suggestions: string[];
  skyPref: SkyPreference;
  actionLabel?: string;
  onAction?: React.MouseEventHandler<HTMLButtonElement>;
  onToggleSkyPref: () => void;
  onCommit: (text: string, expected: number | null) => Promise<GoalResult>;
  onToggleDone: () => void;
  onClear: (expected: number | null) => Promise<GoalResult>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The account shell reserves scroll padding for the fixed camera/voice dock.
    if (open) panel.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [open]);

  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const toggle = () => {
    if (!open) { setOpenedAt(revision); onRefresh(); }
    setOpen(!open);
  };
  const finish = async (promise: Promise<GoalResult>) => {
    const result = await promise;
    setOpenedAt(result.revision);
    if (result.saved) { setDraft(''); setOpen(false); }
  };
  const disabled = saving || revision === null;

  return (
    <div ref={panel} className="nx-commit" data-done={commitment?.done ? 'true' : undefined}>
      <div className="nx-commit-row">
        {!commitment ? (
          <button
            type="button"
            className="nx-commit-main"
            aria-expanded={open}
            aria-label={revision === null ? 'Checking today’s commitment' : 'Pick a goal for today'}
            disabled={revision === null}
            onClick={toggle}
          >
            <span className="nx-commit-lead">
              <span className="nx-commit-sky-ico">
                <SkyIcon phase={sky.phase} mood={sky.mood} />
              </span>
              <span className="nx-commit-label is-muted">{revision === null ? (message ? 'Goal unavailable' : 'Checking your goal…') : 'Pick a goal for today'}</span>
            </span>
            <span className="nx-commit-pill">{sky.label}</span>
            <ChevronDown size={15} className="nx-commit-chev" aria-hidden="true" />
          </button>
        ) : (
          <>
            <button
              type="button"
              className="nx-commit-check"
              aria-pressed={commitment.done}
              aria-label={trackedDone ? `"${commitment.text}" completed from your records` : commitment.done ? `Mark "${commitment.text}" not done` : `Mark "${commitment.text}" done`}
              disabled={trackedDone || disabled}
              onClick={onToggleDone}
            >
              <span className="nx-commit-box" aria-hidden="true">
                {commitment.done && <Check size={12} strokeWidth={2.5} />}
              </span>
              <span className="nx-commit-label">{commitment.text}</span>
            </button>
            {!commitment.done && actionLabel && onAction && (
              <button
                type="button"
                className="nx-commit-action"
                onClick={onAction}
              >
                {actionLabel}
              </button>
            )}
            <span className="nx-commit-pill">{sky.label}</span>
            <button
              type="button"
              className="nx-commit-edit"
              aria-expanded={open}
              aria-label="Edit today’s commitment"
              onClick={toggle}
            >
              <ChevronDown size={15} aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {(message || saving) && <div className="nx-commit-foot" role="status">{saving ? 'Saving goal…' : message}
        {message && !saving && <button type="button" className="cc-text-button" onClick={onRefresh}>Refresh goal</button>}
      </div>}
      {open && (
        <div className="nx-commit-tray">
          <p className="nx-commit-prompt">{sky.prompt}</p>
          <CommitmentChoices suggestions={suggestions} selected={commitment?.text} draft={draft} setDraft={setDraft} disabled={disabled} onPick={text => void finish(onCommit(text, openedAt ?? revision))} />
          <div className="nx-commit-foot">
            <button type="button" className="nx-commit-motion" onClick={onToggleSkyPref}>
              {skyPref === 'living' ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              <span>{skyPref === 'living' ? 'Pause sky motion' : 'Resume sky motion'}</span>
            </button>
            {commitment && (
              <button
                type="button"
                className="nx-commit-clear"
                disabled={disabled}
                onClick={() => void finish(onClear(openedAt ?? revision))}
              >
                <X size={13} aria-hidden="true" />
                <span>Clear commitment</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
