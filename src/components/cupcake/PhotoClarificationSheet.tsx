import { usePopupViewport } from './usePopupViewport';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { accountData, AccountRequestError, invalidateNutritionReads, sessionSnapshot } from './accountSession';
import type { FoodMeal } from './DashboardView';
import { MealExplanationEditor } from './MealExplanationEditor';
import { shortMealTitle } from './presentationText';
import { readPhotoClarification, samePhotoMeal, type PhotoClarification, type PhotoDeclineReason, type PhotoPrompt } from './photoClarification';
import './photo-clarification.css';

type Attempt = { revision: number } & ({ optionId: string; declineReason?: never } | { optionId: null; declineReason: PhotoDeclineReason });
type Recovery = { attempt: Attempt; committed: boolean; canRetry?: boolean };
type Result = { meal: FoodMeal; unchanged: boolean };

function matchesAnswer(result: PhotoClarification | null, attempt: Attempt) {
  return result !== null && result.status !== 'pending' && result.revision === attempt.revision + 1
    && result.selectedOptionId === attempt.optionId
    && (result.status !== 'skipped' || result.declineReason === attempt.declineReason);
}

export function PhotoClarificationSheet({ meal, prompt, onClose, onReadback, returnFocus }: {
  meal: FoodMeal;
  prompt: PhotoPrompt;
  onClose: () => void;
  onReadback: (meal: FoodMeal, notice?: string) => void;
  returnFocus: () => HTMLElement | null;
}) {
  const [question, setQuestion] = useState(prompt);
  const [busy, setBusy] = useState(false);
  // A short question about an already logged plate can take an answer directly.
  // Keep the explicit opt-in before opening a pending server review.
  const direct=prompt.status==='detail' && meal.total?.calories!=null && !meal.adjustment?.pendingReview;
  const [editing, setEditing] = useState(direct);
  const [notice, setNotice] = useState('');
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [generation] = useState(() => sessionSnapshot().generation);
  const label = useId(), description = useId();
  const dialog = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null);
  usePopupViewport(dialog, true);
  const pending = useRef<AbortController | null>(null);
  const callbacks = useRef({ onClose, onReadback, returnFocus });
  callbacks.current = { onClose, onReadback, returnFocus };

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => {
      const hadFocus = node.open;
      pending.current?.abort();
      pending.current = null;
      if (hadFocus) node.close();
      if (hadFocus && sessionSnapshot().generation === generation) {
        window.requestAnimationFrame(() => {
          const target = callbacks.current.returnFocus();
          if (!node.open && target?.isConnected && sessionSnapshot().generation === generation) target.focus({ preventScroll: true });
        });
      }
    };
  }, [generation]);

  async function run(attempt: Attempt, checkOnly = false, committed = false) {
    if (pending.current || unavailable || sessionSnapshot().generation !== generation) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setBusy(true); setNotice('');
    const isCurrent = () => pending.current === controller && !signal.aborted && sessionSnapshot().generation === generation;
    const read = async () => {
      if (!isCurrent()) throw new DOMException('Question closed', 'AbortError');
      invalidateNutritionReads();
      const result = await accountData<{ meal: FoodMeal }>({ action: 'food_get', mealId: meal.id }, signal);
      if (!samePhotoMeal(meal, result.meal)) throw Error('The saved meal could not be verified.');
      return { meal: result.meal, clarification: readPhotoClarification(result.meal.photoClarification) };
    };
    try {
      if (!checkOnly) {
        try {
          const saved = await accountData<Result>({ action: 'food_photo_clarification_set', mealId: meal.id,
            expectedRevision: attempt.revision, optionId: attempt.optionId,
            ...(attempt.optionId === null ? { declineReason: attempt.declineReason } : {}) }, signal);
          if (!samePhotoMeal(meal, saved.meal) || typeof saved.unchanged !== 'boolean'
            || !matchesAnswer(readPhotoClarification(saved.meal.photoClarification), attempt)) throw Error('The answer receipt could not be verified.');
          committed = true;
        } catch (error) {
          if (!(error instanceof AccountRequestError) || error.code !== 'photo_clarification_conflict') throw error;
          // A different answer or revision may already be on the record. Read it before offering another write.
        }
      }
      let result = await read();
      if (committed && result.clarification?.status === 'pending' && isCurrent()) result = await read();
      if (!isCurrent()) return;
      const latest = result.clarification;
      if (!latest) {
        callbacks.current.onReadback(result.meal, 'This question is no longer available.');
        callbacks.current.onClose();
      } else if (latest.status !== 'pending') {
        const matching = matchesAnswer(latest, attempt);
        const message = latest.status === 'applied' ? 'Estimate updated.'
          : latest.declineReason === 'other' ? 'Marked as something else. Estimate unchanged.' : 'Question skipped. Estimate unchanged.';
        callbacks.current.onReadback(result.meal, matching ? message : 'Showing the latest saved estimate.');
        callbacks.current.onClose();
      } else if (latest.revision !== attempt.revision) {
        callbacks.current.onReadback(result.meal);
        setQuestion(latest); setRecovery(null); setNotice('The question changed. Choose an updated answer.');
      } else {
        setRecovery({ attempt, committed, canRetry: !committed });
        setNotice(committed ? 'Your answer is still being verified.' : 'That answer isn’t on the saved meal yet. You can try again.');
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof AccountRequestError && error.code === 'photo_clarification_not_found') {
        setUnavailable(true); setRecovery(null); setNotice('This question is no longer available.');
      } else {
        setRecovery({ attempt, committed }); setNotice('Couldn’t confirm your answer.');
      }
    } finally {
      if (isCurrent()) { pending.current = null; setBusy(false); }
    }
  }

  const dismiss = () => { if (!busy && !pending.current) callbacks.current.onClose(); };
  const select = (id: string) => { if (question.status === 'pending') void run({ revision: question.revision, optionId: id }); };
  const decline = (reason: PhotoDeclineReason) => { if (question.status === 'pending') void run({ revision: question.revision, optionId: null, declineReason: reason }); };
  return <dialog className="cc-photo-clarification" ref={dialog} aria-labelledby={label} aria-describedby={description}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); dismiss(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dismiss();
    }}>
    <div className="cc-photo-clarification__top">
      <span className="cc-photo-clarification__icon" aria-hidden="true"><Sparkles size={21}/></span>
      <button type="button" className="cc-photo-clarification__close" aria-label="Close photo question" onClick={dismiss} disabled={busy}><X size={20} aria-hidden="true"/></button>
    </div>
    <h2 id={label} ref={heading} tabIndex={-1}>{question.question}</h2>
    <p id={description} className="cc-photo-clarification__meal">{shortMealTitle(meal.description || 'Your food photo')} · {meal.total?.calories == null
      ? 'Meal saved. Calories still unknown.' : 'Saved estimate · ' + meal.total.calories + ' kcal'}</p>
    {notice && <p className="cc-photo-clarification__notice" role="status">{notice}</p>}
    {!editing && busy && <p className="cc-photo-clarification__notice" role="status">Checking your saved meal…</p>}
    {editing && <MealExplanationEditor meal={meal} direct={direct} locked={false} onBusy={setBusy} onPause={dismiss}
      onBack={() => { if(direct)dismiss();else { setEditing(false); heading.current?.focus(); } }}
      onSaved={(updated,notice) => {
        const calories=updated.total?.calories;
        callbacks.current.onReadback(updated, notice ?? (direct && calories!=null
          ? 'Answer saved · '+calories.toLocaleString()+' kcal'+(meal.total?.calories===calories?' unchanged':'')
          : 'Estimate updated.'));
        callbacks.current.onClose();
      }}/>}
    {!editing && question.status === 'detail' && <div className="cc-photo-clarification__choices">
      <button type="button" className="cc-primary" onClick={() => setEditing(true)}>Add details</button>
      <button type="button" className="cc-photo-clarification__chip" onClick={dismiss}>Not now</button>
    </div>}
    {!editing && question.status === 'pending' && !unavailable && !recovery && <>
      <div className="cc-photo-clarification__choices">
        {question.options.map(option => <button type="button" className="cc-photo-clarification__chip" key={option.id}
          disabled={busy} onClick={() => select(option.id)}>{option.label}</button>)}
      </div>
      <div className="cc-photo-clarification__decline">
        <button type="button" disabled={busy} onClick={() => {
          // A free-form answer is a preview, never an irreversible decline.
          if (meal.adjustment?.editable) { setNotice(''); setEditing(true); }
          else setNotice('Meal notes are unavailable for this entry. Choose a filling or skip.');
        }}>Other</button>
        <button type="button" disabled={busy} onClick={() => decline('skip')}>Skip</button>
      </div>
    </>}
    {recovery && <div className="cc-photo-clarification__decline">
      <button type="button" disabled={busy} onClick={() => void run(recovery.attempt, true, recovery.committed)}>Check again</button>
      {recovery.canRetry && <button type="button" disabled={busy} onClick={() => void run(recovery.attempt)}>Retry answer</button>}
    </div>}
  </dialog>;
}
