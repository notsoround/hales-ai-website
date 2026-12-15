import { useRef, useState } from 'react';
import { Check, Dumbbell, Moon, NotebookPen, Utensils } from 'lucide-react';
import { accountData, assertGeneration, sessionSnapshot } from './accountSession';
import { notifyDataChanged, notifyMealLogged } from './dataChanges';
import { cue } from './feedback';
import { nutritionDay } from './nutritionModel';
import type { QuickLogContext } from './quickLog';
import {
  quickLogKind, quickLogProblem, quickLogRequest, quickLogWhen, saveQuickLog,
  type QuickLogKind, type QuickLogReceipt, type QuickLogRequest, type QuickLogWhen,
} from './quickLogActions';
import './quick-log-review.css';

export type QuickLogReviewProps = {
  text: string;
  requestId: string;
  context: QuickLogContext;
  onTextChange: (text: string) => void;
  onClose: () => void;
  onBusy?: (value: boolean) => void;
  onSaved?: () => void;
};

const kinds = {
  meal: { label: 'Food', icon: Utensils, save: 'Log food', hint: 'Nutrition estimates use your AI allowance.' },
  exercise: { label: 'Exercise', icon: Dumbbell, save: 'Log exercise', hint: 'Log the workout without a burn estimate.' },
  nap: { label: 'Nap', icon: Moon, save: 'Save nap note', hint: 'Save an unscored nap note. Sensor sleep stays separate.' },
  note: { label: 'Note', icon: NotebookPen, save: 'Save note', hint: 'Save as an unscored note in your account.' },
};

export function QuickLogReview({ text, context, requestId, onTextChange, onBusy, onClose, onSaved }: QuickLogReviewProps) {
  const [stamp] = useState(() => ({ now: Date.now(), generation: sessionSnapshot().generation }));
  const [selected, setSelected] = useState<QuickLogKind>();
  const [when, setWhen] = useState<Partial<QuickLogWhen>>({});
  const [receipt, setReceipt] = useState<QuickLogReceipt>();
  const [retry, setRetry] = useState<QuickLogRequest>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const kind = selected ?? quickLogKind(text);
  const { day, time } = { ...quickLogWhen(text, context, stamp.now), ...when };
  const draft = { text, requestId, kind, day, time };
  const problem = quickLogProblem(draft, Date.now());
  const details = kinds[kind];
  async function save() {
    if (lock.current || receipt || (!retry && problem)) return;
    const request = retry ?? quickLogRequest(draft, Date.now());
    lock.current = true;
    setBusy(true);
    onBusy?.(true);
    try {
      const result = await saveQuickLog(request, body => {
        assertGeneration(stamp.generation);
        return accountData(body);
      });
      assertGeneration(stamp.generation);
      setReceipt(result);
      onSaved?.();
      cue('saved');
      if (result.area === 'food') notifyMealLogged(result.id);
      else notifyDataChanged(result.area);
    } catch {
      if (sessionSnapshot().generation === stamp.generation) {
        setRetry(request);
        cue('oops');
      }
    } finally {
      lock.current = false;
      setBusy(false);
      onBusy?.(false);
    }
  }
  if (receipt) return <div className="cc-qlr">
    <div role="status">
      <strong><Check size={18} aria-hidden="true"/> {receipt.title}</strong>
      <p>{receipt.detail}</p>
    </div>
    <button type="button" className="cc-primary cc-qlr-save" onClick={onClose}>Done</button>
  </div>;
  return <div className="cc-qlr">
    <textarea aria-label="Quick log text" placeholder="I just did 10 push-ups…" rows={3} value={text}
      disabled={busy || !!retry} onChange={event => onTextChange(event.target.value)}/>
    <div role="group" aria-label="Save as" className="cc-qlr-kinds">
      {(Object.keys(kinds) as QuickLogKind[]).map(key => {
        const { icon: Icon, label } = kinds[key];
        return <button type="button" key={key} disabled={busy || !!retry} aria-pressed={key === kind}
          onClick={() => setSelected(key)}><Icon size={18} aria-hidden="true"/>{label}</button>;
      })}
    </div>
    <div className="cc-qlr-when">
      <label>Date · Chicago<input type="date" value={day} max={nutritionDay()} disabled={busy || !!retry}
        onChange={event => setWhen({ ...when, day: event.target.value })}/></label>
      {(kind === 'meal' || kind === 'exercise') && <label>Time<input type="time" value={time} disabled={busy || !!retry}
        onChange={event => setWhen({ ...when, time: event.target.value })}/></label>}
    </div>
    {retry ? <p role="alert">Save unconfirmed. Retry this same entry before starting another.</p>
      : <p role="status">{text.trim() && problem ? problem : details.hint}</p>}
    <button type="button" className="cc-primary cc-qlr-save" disabled={busy || (!retry && !!problem)} onClick={() => void save()}>
      {busy ? 'Saving…' : retry ? 'Retry same entry' : details.save}
    </button>
  </div>;
}
