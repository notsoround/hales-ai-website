import { useEffect, useRef, useState } from 'react';
import { ScanLine } from 'lucide-react';
import type { CaptureIntent, CaptureKind, LabelPortion, PreviewKind } from '../accountMealPhotoHandoff';
import { FoodLabelPortion } from './FoodLabelPortion';
import { captureStorageScope } from '../personalStorage';
import { keepReviewPhoto } from './localCaptureReview';
import { useLab } from '../labsFlags';
import { aiSharing } from '../accountMode';
import { PhotoScanMark } from '../MealPhotoScan';

const choices: CaptureKind[] = ['meal', 'receipt', 'other'];
const titles = { meal: 'Meal', receipt: 'Receipt', other: 'Other' };
const actions = { meal: 'Log meal', receipt: 'Save and read receipt', other: 'Keep on this device' };
const copy = {
  meal: 'Check for a recent meal before estimating this plate.',
  receipt: 'Send to your receipt reader, then check the details and match a purchase.',
  other: 'Keep the original here privately. Find it under Capture review → Photos on this device.',
};
/** Labs "camera-autofile": where a confident guess is filed, and how long the person has to change it. */
export const AUTO_FILE_SECONDS = 3;
const places = { meal: 'Food log', receipt: 'Receipts', other: 'Photos on this device' };
const looks = { meal: 'a meal', receipt: 'a receipt', other: 'something else' };
const fixes = { meal: 'It’s a meal', receipt: 'It’s a receipt', other: 'Just keep it' };

export function CapturePreview({ file, intent, replaceReceipt, paused, initialKind, initialSnack, onRetake, onChoose, retakeText = 'Retake' }: {
  file: File; intent: CaptureIntent; replaceReceipt: boolean; paused: boolean; initialKind: PreviewKind | null;
  retakeText?: string; initialSnack?: boolean; onRetake: (kind: PreviewKind | null, snack?: boolean) => void; onChoose: (kind: CaptureKind, snack?: boolean, portion?: LabelPortion) => void;
}) {
  const [scope] = useState(captureStorageScope), [url, setUrl] = useState('');
  // From the Food button nothing is preselected: a photo the check could not place (or a check that
  // timed out) must be chosen, so one tap on the main button never keeps a receipt on the device only.
  const [kind, setKind] = useState<CaptureKind | null>(initialKind === 'package' ? null : initialKind ?? (intent === 'auto' ? null : intent));
  const [packaged, setPackaged] = useState(initialKind === 'package');
  const [checking, setChecking] = useState(intent !== 'receipt' && !paused), [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [retakePaused, setRetakePaused] = useState(false);
  const chosen = useRef(paused), busy = useRef(false), mounted = useRef(true);
  const retakeButton = useRef<HTMLButtonElement>(null);
  const detect = useRef<AbortController | null>(null);
  // With the Labs switch on, a confident guess from the Food button files itself after a short countdown.
  const [snack, setSnack] = useState(!!initialSnack);
  const autoFile = useLab('camera-autofile') && intent === 'auto';
  const [guess, setGuess] = useState<CaptureKind | null>(intent === 'meal' && !paused ? 'meal' : null), [left, setLeft] = useState(AUTO_FILE_SECONDS);
  useEffect(() => {
    mounted.current = true;
    const image = URL.createObjectURL(file); setUrl(image);
    retakeButton.current?.focus({ preventScroll: true });
    return () => { mounted.current = false; URL.revokeObjectURL(image); };
  }, [file]);
  useEffect(() => {
    if (intent === 'receipt' || paused || chosen.current) return;
    const abort = new AbortController(); detect.current = abort;
    const limit = setTimeout(() => { abort.abort(); setChecking(false); setGuess(null); }, 20_000);
    void import('./classifyCapture').then(module => module.classifyCapture(file, abort.signal, intent === 'meal'))
      .then(result => {
        if (abort.signal.aborted || chosen.current) return;
        if (result === 'package') {
          chosen.current = true;
          setGuess(null); setPackaged(true); setSnack(intent !== 'meal');
          return;
        }
        // A dedicated meal camera should never file a receipt automatically.
        if (intent === 'meal') {
          if (result === 'receipt') { setGuess(null); setKind('receipt'); }
          return;
        }
        if (result !== 'other') setKind(result);
        if (autoFile && result !== 'other') { setGuess(result); setLeft(AUTO_FILE_SECONDS); }
      })
      .catch(() => undefined).finally(() => { clearTimeout(limit); if (!abort.signal.aborted) setChecking(false); });
    return () => { clearTimeout(limit); abort.abort(); };
  }, [intent, file, autoFile, paused]);
  // A hidden page (phone locked, app switched) holds the countdown, so nothing files unseen.
  useEffect(() => {
    if (!guess || checking || saving || retakePaused) return;
    if (left <= 0) { if (!chosen.current) void finishRef.current(guess); return; }
    let tick: number | undefined;
    function schedule() {
      window.clearTimeout(tick);
      if (document.visibilityState !== 'hidden') tick = window.setTimeout(() => {
        if (!chosen.current && document.visibilityState !== 'hidden') setLeft(value => value - 1);
      }, 1000);
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => { window.clearTimeout(tick); document.removeEventListener('visibilitychange', schedule); };
  }, [guess, left, checking, saving, retakePaused]);
  const finishRef = useRef(finish); finishRef.current = finish;
  const stopAuto = () => { chosen.current = true; detect.current?.abort(); setChecking(false); setGuess(null); };
  // A click arrives on release. The countdown and recognizer must stop when the press begins.
  function pauseForRetake() {
    chosen.current = true;
    detect.current?.abort();
    setRetakePaused(true);
  }
  const retakeAction = <button ref={retakeButton} type="button" className="cc-secondary cc-capture-retake" disabled={saving}
    onPointerDown={event => { if (event.button === 0 && event.isPrimary) pauseForRetake(); }}
    onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') pauseForRetake(); }}
    onClick={() => { if (!busy.current) { pauseForRetake(); onRetake(packaged ? 'package' : guess ?? kind, snack); } }}>{retakeText}</button>;
  const scanMark = checking && !retakePaused && !saving && <PhotoScanMark/>;
  const labelAction = !replaceReceipt && <button type="button" className="cc-secondary cc-label-start" disabled={saving}
    onPointerDown={event => { if (event.button === 0 && event.isPrimary) pauseForRetake(); }}
    onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') pauseForRetake(); }}
    onClick={() => {
      stopAuto(); setPackaged(true); setSnack(snack || (kind !== 'meal' && intent !== 'meal'));
    }}><ScanLine size={17} aria-hidden="true"/>Food label</button>;
  async function finish(target: CaptureKind | null = kind, asSnack = false, portion?: LabelPortion) {
    if (busy.current || !target) return;
    if (target === 'meal' && aiSharing && !aiSharing.check('meals')) {
      // Stay in review. Granting permission must never restart a countdown or file the photo.
      stopAuto();
      setKind(target); setSnack(asSnack); setError('');
      return;
    }
    busy.current = true; setSaving(true); setError(''); detect.current?.abort();
    try {
      if (target === 'other') await keepReviewPhoto(file, scope);
      if (mounted.current) {
        onChoose(target, asSnack, portion);
      }
    } catch (cause) {
      busy.current = false;
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : 'Could not keep this photo.');
        setSaving(false); setChecking(false); setGuess(null);
      }
    }
  }
  if (packaged) return <div className="cc-capture-preview">
    <img src={url || undefined} alt="New photo"/>
    <FoodLabelPortion snack={snack} change={setSnack} disabled={saving} submit={amount => void finish('meal', snack, amount)}/>
    {error && <p role="alert">{error}</p>}
    <div className="cc-capture-actions">{retakeAction}
      <button type="button" className="cc-text-button" disabled={saving}
        onClick={() => { stopAuto(); setKind(null); setPackaged(false); setSnack(false); }}>Change type</button>
    </div>
  </div>;
  if (guess) return <div className="cc-capture-preview" data-autofile={guess}>
    <img src={url || undefined} alt="New photo"/>
    <p role="status" className="cc-capture-guess"><b>{intent === 'meal' ? 'Review your meal photo.' : `This looks like ${looks[guess]}.`}</b> {scanMark}{retakePaused ? 'Countdown paused.' : checking ? 'Checking for a food label…' : guess === 'meal'
      ? saving ? 'Checking your food log…' : `Checking your food log in ${left}…`
      : saving ? `Saving to ${places[guess]}…` : `Saving to ${places[guess]} in ${left}…`}</p>
    {error && <p role="alert">{error}</p>}
    {labelAction}
    {intent === 'auto' && <div className="cc-capture-fix" role="group" aria-label="Wrong guess? File it somewhere else">
      {choices.filter(value => value !== guess).map(value => <button key={value} type="button" className="cc-secondary" disabled={saving} onClick={() => { stopAuto(); setKind(value); void finish(value); }}>{fixes[value]}</button>)}
    </div>}
    {guess === 'meal' && <button type="button" className="cc-secondary cc-file-snack" disabled={saving}
      onPointerDown={pauseForRetake} onClick={() => { stopAuto(); void finish('meal', true); }}>Log as a snack</button>}
    <div className="cc-capture-actions">{retakeAction}<button type="button" className="cc-text-button" disabled={saving} onClick={() => { stopAuto(); setKind(guess); }}>Let me choose</button>
    <button type="button" className="cc-primary" disabled={saving} onClick={() => void finish(guess)}>{guess === 'meal' ? 'Continue now' : 'Save now'}</button></div>
  </div>;
  return <div className="cc-capture-preview">
    <img src={url || undefined} alt="New photo"/>
    {replaceReceipt ? <strong>New receipt photo</strong> : <fieldset disabled={saving}><legend>Where does this photo belong?</legend>
      {choices.map(value => <label key={value}><input type="radio" name="capture-kind" checked={!snack && kind === value}
        onChange={() => { stopAuto(); setSnack(false); setKind(value); }}/>{titles[value]}</label>)}
      <label><input type="radio" name="capture-kind" checked={snack} onChange={() => {
        stopAuto(); setKind('meal'); setSnack(true);
      }}/>Snack</label>
    </fieldset>}
    {labelAction}
    <p role="status">{scanMark}{retakePaused && checking ? 'Checking paused. You can choose where to save.' : checking ? autoFile ? 'Looking at your photo on this device. You can choose now.' : 'Checking on this device. You can choose now.' : snack ? 'A separate snack in your food log.' : kind ? copy[kind] : paused || chosen.current ? 'Choose where to save your photo.' : 'Couldn’t tell what this is.'}</p>
    {error && <p role="alert">{error}</p>}
    <div className="cc-capture-actions">{retakeAction}
    <button type="button" className="cc-primary" disabled={saving || !kind} onClick={() => void finish(kind, snack)}>{replaceReceipt ? 'Use new receipt photo' : snack ? 'Log snack' : kind ? actions[kind] : 'Choose where it goes'}</button></div>
  </div>;
}
