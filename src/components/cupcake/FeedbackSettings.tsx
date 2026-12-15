import { useId, useState } from 'react';
import { Bell, Candy, CheckCheck, Music2, RotateCcw, Sparkles, Vibrate, Volume1, VolumeX } from 'lucide-react';
import {
  hasAudio, hasHaptics, previewCue, setHaptics, setSnackAlerts, setSound, useFeedbackPreferences,
  type Cue, type SnackLevel, type SoundMode,
} from './feedback';
import './feedback-settings.css';

const MODES: { value: SoundMode; label: string; Icon: typeof Music2 }[] = [
  { value: 'off', label: 'Off', Icon: VolumeX },
  { value: 'soft', label: 'Soft', Icon: Volume1 },
  { value: 'playful', label: 'Playful', Icon: Music2 },
];

const PREVIEWS: { cue: Cue; label: string; Icon: typeof Music2 }[] = [
  { cue: 'saved', label: 'Saved', Icon: CheckCheck },
  { cue: 'goal', label: 'Yay', Icon: Sparkles },
  { cue: 'oops', label: 'Oops', Icon: RotateCcw },
  { cue: 'notice', label: 'Bell', Icon: Bell },
];

const SNACK_PREVIEWS: { level: SnackLevel; label: string }[] = [
  { level: 1, label: 'Nudge' }, { level: 2, label: 'Heads-up' }, { level: 3, label: 'Siren' },
];

export function FeedbackSettings() {
  const id = useId();
  const { sound, haptics, snackAlerts } = useFeedbackPreferences();
  const [message, setMessage] = useState('');
  const audio = hasAudio();
  const touch = hasHaptics();
  const vibration = touch && haptics === 'on';
  const previewHint = !audio && !touch ? 'Unavailable here'
    : !audio && !vibration ? 'Turn on touch feedback to try it'
    : !audio || sound === 'off' ? (vibration ? 'Vibration only' : 'Try Playful without turning it on')
    : '';

  function saved(ok: boolean) {
    setMessage(ok ? '' : 'Couldn’t save this setting on this device.');
  }

  return <div className="cc-feedback-settings">
    <div className="cc-feedback-heading">
      <span id={`${id}-sounds`}>Sound effects</span>
      <span className="cc-feedback-hint">{audio ? 'This device' : 'Unavailable here'}</span>
    </div>
    <div className="cc-scheme-options" role="group" aria-labelledby={`${id}-sounds`}>
      {MODES.map(({ value, label, Icon }) =>
        <button key={value} type="button" aria-pressed={sound === value}
          disabled={!audio && value !== 'off'} onClick={() => saved(setSound(value))}>
          <Icon size={15} aria-hidden="true" />{label}
        </button>)}
    </div>
    <label className="cc-feedback-touch">
      <Vibrate size={16} aria-hidden="true" />
      <span>Touch feedback</span>
      {!touch && <span className="cc-feedback-hint" aria-hidden="true">Unavailable here</span>}
      <input type="checkbox" role="switch" disabled={!touch} checked={vibration}
        onChange={event => saved(setHaptics(event.target.checked ? 'on' : 'off'))} />
    </label>
    <div className="cc-feedback-heading">
      <span id={`${id}-preview`}>Preview</span>
      <span className="cc-feedback-hint" id={`${id}-hint`}>{previewHint}</span>
    </div>
    <div className="cc-feedback-previews" role="group" aria-labelledby={`${id}-preview`} aria-describedby={`${id}-hint`}>
      {PREVIEWS.map(({ cue, label, Icon }) =>
        <button key={cue} type="button" aria-label={`Preview ${label}`} disabled={!audio && !vibration}
          onClick={() => setMessage(previewCue(cue) ? '' : 'Preview unavailable right now. Try again in a moment.')}>
          <Icon size={16} aria-hidden="true" />{label}
        </button>)}
    </div>
    <label className="cc-feedback-touch cc-snack-switch">
      <Candy size={16} aria-hidden="true" />
      <span>Snack check-ins</span>
      <input type="checkbox" role="switch" checked={snackAlerts} aria-describedby={`${id}-snack-hint`}
        onChange={event => saved(setSnackAlerts(event.target.checked))} />
    </label>
    <p className="cc-snack-hint" id={`${id}-snack-hint`}>Based on your food log alone. {snackAlerts && 'Try a preview.'}</p>
    {snackAlerts && <div className="cc-feedback-previews cc-snack-previews" role="group" aria-label="Snack check-in previews">
      {SNACK_PREVIEWS.map(({ level, label }) =>
        <button key={level} type="button" aria-label={`Preview snack check-in ${level} · ${label}`}
          onClick={() => window.dispatchEvent(new CustomEvent('cupcake-snack-preview', { detail: level }))}>
          <span aria-hidden="true">{Array.from({ length: level }, (_, i) => <i key={i}/>)}</span>{label}
        </button>)}
    </div>}
    {snackAlerts && <details className="cc-snack-rules">
      <summary>When will Cupcake check in?</summary>
      <p>After a fresh save, Cupcake looks back 90 minutes for sweets or foods with at least 15 g of logged sugar. Missing sugar estimates stay unknown.</p>
      <p>One entry gets a nudge. Two entries or 25 g gets a heads-up. Three entries, or two with 40 g combined, get the siren.</p>
      <p>These are reminder settings only. The siren is a short chime when sound is on. No calls or messages leave the app.</p>
    </details>}
    <div className="cc-feedback-status" role="status">{message}</div>
  </div>;
}
