import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Cookie, Siren, Timer, X } from 'lucide-react';
import { snackCue } from './feedback';
import { personalStorage } from './personalStorage';
import { WINDOW_MINUTES } from './snackPace';
import { pauseKey, type Notice } from './useSnackCheck';
import './snack-check.css';

export function SnackCheck({ notice, name, close, review }: {
  notice: Notice; name: string; close: () => void; review: () => void;
}) {
  const { level, grams, count, gapMinutes, preview, incomplete } = notice;
  const title = useId(), detail = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, fail] = useState(false);
  const played = useRef(false);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    if (!played.current) { played.current = true; snackCue(level); }
    return () => node.close();
  }, [level]);
  const snooze = () => {
    try {
      personalStorage('localStorage').setItem(pauseKey, String(Date.now()+3600000));
      close();
    } catch { fail(true); }
  };
  const person = name && name !== 'there' ? ', ' + name : '';
  const Icon = level === 1 ? Cookie : level === 2 ? Timer : Siren;
  const badge = ['Nudge', 'Heads-up', 'Siren'][level-1];
  const headline = [`Quick check${person}.`, `Hey${person}. One sec.`, `Hold up${person}.`][level-1];
  const prompt = level === 1 ? 'How much are you having?' : level === 2 ? 'Want to check that serving?' : 'Take a beat. How much are you having?';
  return <dialog ref={dialog} className="cc-snack-check" data-level={level} aria-labelledby={title} aria-describedby={detail}
    onCancel={e => {e.preventDefault(); e.stopPropagation(); close();}}>
    <div className="cc-snack-inside">
      <div className="cc-snack-top">
        <span>{preview ? 'Preview' : 'Cupcake'} · {badge}</span>
        <span className="cc-snack-stage" aria-label={`Level ${level} of 3`}>{[1,2,3].map(i =>
          <i key={i} data-lit={i <= level}/>)}</span>
        <button type="button" onClick={close} aria-label="Dismiss snack check-in"><X size={19}/></button>
      </div>
      <div className="cc-snack-emblem" aria-hidden="true"><Icon size={31} strokeWidth={1.8}/></div>
      <h2 id={title}>{headline}</h2>
      <div id={detail}>
        {notice.label && <p className="cc-snack-name">{notice.label}</p>}
        <p>{count === 1 ? 'One sweet entry' : count + ' sweet entries'} in {WINDOW_MINUTES} min{gapMinutes !== null ? ' · ' + (gapMinutes ? gapMinutes + ' min since the last one' : 'back to back') : ''}</p>
        {grams !== null && <p className="cc-snack-sugar">≈{grams} g sugar{incomplete ? ' · partial estimate' : ' logged'}</p>}
        <p className="cc-snack-ask">{prompt}</p>
        <small>{preview ? 'Sample food log' : 'Food log'} · No glucose reading used</small>
      </div>
      {preview ? <button type="button" className="cc-snack-main" onClick={close}>Close preview</button> : <>
        <button type="button" className="cc-snack-main" onClick={review}>Check portion <ArrowRight size={17}/></button>
        <div className="cc-snack-secondary">
          <button type="button" onClick={close}>Got it</button>
          <button type="button" onClick={snooze}>Pause for 1 hour</button>
        </div>
      </>}
      {error && <p role="alert">Couldn’t pause. Turn off snack check-ins in Settings.</p>}
    </div>
  </dialog>;
}
