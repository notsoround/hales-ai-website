import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, Dumbbell, Footprints, Moon, NotebookPen, Utensils } from 'lucide-react';
import { aiSharing } from './accountMode';
import { accountData, assertGeneration, invalidateNutritionReads, sessionSnapshot } from './accountSession';
import { notifyDataChanged, notifyMealLogged } from './dataChanges';
import { cue } from './feedback';
import { dayLabel, nutritionDay, validDay } from './nutritionModel';
import { repeatOrderIntent, type RepeatChoice } from './repeatOrder';
import { RepeatOrderReview } from './RepeatOrderReview';
import type { QuickLogContext } from './quickLog';
import {
  pastMealTime, spokenQuickLogTime, stepTotal, stepIncrement,
  quickLogQuestion, quickLogReply, type QuickLogQuestion,
  quickLogKind, quickLogProblem, quickLogRequest, quickLogWhen, saveQuickLog,
  type QuickLogKind, type QuickLogReceipt, type QuickLogRequest, type QuickLogWhen,
} from './quickLogActions';
import { FoodKind } from './FoodKind';
import { MixedQuickReview } from './MixedQuickReview';
import { splitQuickLog } from './quickLogSplit';
import { useStepReading } from './useQuickSteps';
import './quick-log-review.css';

export type QuickLogReviewProps = {
  startedAt?: number;
  text: string;
  requestId: string;
  context: QuickLogContext;
  onTextChange: (text: string) => void;
  onClose: () => void;
  onBusy?: (value: boolean) => void;
  onMulti?: (active: boolean) => void;
  onSaved?: () => void;
};

function FollowUp({ question, answer }: { question: QuickLogQuestion; answer: (value: string) => void }) {
  const [reply, setReply] = useState('');
  const { field, prompt, choices } = question;
  return <div className="cc-qlr-question" role="group" aria-label={prompt}>
    <p role="status">{prompt}</p>
    {choices.length > 0 && <div className="cc-qlr-choices">
      {choices.map(({ label, value }) => <button key={value} type="button" onClick={() => answer(value)}>{label}</button>)}
    </div>}
    {field === 'detail' && <form onSubmit={event => {
      event.preventDefault();
      if (reply.trim()) answer(reply);
    }}>
      <input aria-label="Your answer" placeholder="Or type a reply" value={reply} autoComplete="off"
        onChange={event => setReply(event.target.value)}/>
      <button type="submit" disabled={!reply.trim()} aria-label="Add answer"><ArrowUp size={19} aria-hidden="true"/></button>
    </form>}
  </div>;
}

const kinds = {
  meal: { label: 'Food', icon: Utensils, save: 'Log food', hint: 'Nutrition estimates use your AI allowance.' },
  exercise: { label: 'Exercise', icon: Dumbbell, save: 'Log exercise', hint: 'Log the workout without a burn estimate.' },
  steps: { label: 'Steps', icon: Footprints, save: 'Set day total', hint: 'Replaces the displayed total. Reset in Clock to use device readings.' },
  nap: { label: 'Nap', icon: Moon, save: 'Save nap note', hint: 'Save an unscored nap note. Sensor sleep stays separate.' },
  note: { label: 'Note', icon: NotebookPen, save: 'Save note', hint: 'Save as an unscored note in your account.' },
};

export function QuickLogReview({ startedAt, text, context, requestId, onTextChange, onBusy, onClose, onSaved, onMulti }: QuickLogReviewProps) {
  const [stamp] = useState(() => ({ now: startedAt ?? Date.now(), generation: sessionSnapshot().generation }));
  const [isSnack, setSnack] = useState<boolean>();
  const [selected, setSelected] = useState<QuickLogKind>();
  const [order, setOrder] = useState<{original:string; choice:RepeatChoice}>();
  const [when, setWhen] = useState<Partial<QuickLogWhen>>({});
  const [editedCount, override] = useState<{ text: string; count: string }>();
  const [receipt, setReceipt] = useState<QuickLogReceipt>();
  const [retry, setRetry] = useState<QuickLogRequest>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [typed, setTyped] = useState('');
  const [mode, setMode] = useState<'single' | 'split'>();
  const parts = useMemo(() => splitQuickLog(text), [text]);
  const multi = !retry && !receipt && (mode === 'split' || (!mode && typed !== text && parts.length > 1));
  useLayoutEffect(() => {
    onMulti?.(multi);
    return () => onMulti?.(false);
  }, [multi, onMulti]);
  const detected = quickLogKind(text);
  const repeat = !order && (detected==='meal' || detected==='note') && repeatOrderIntent(text);
  const kind = selected ?? (repeat ? 'meal' : detected);
  const suggested = quickLogWhen(text, context, stamp.now);
  const day = when.day ?? suggested.day;
  const explicit = when.time ?? (day === suggested.day ? suggested.time : spokenQuickLogTime(text));
  const approximate = kind === 'meal' && !explicit && when.time === undefined ? pastMealTime(text, day, stamp.now) : '';
  const time = explicit || approximate;
  const steps = kind === 'steps';
  const { entry, refresh } = useStepReading(!multi && steps && validDay(day) && day <= nutritionDay() ? day : '');
  const delta = steps ? stepIncrement(text) : '';
  const stepCount = editedCount?.text === text ? editedCount.count : delta || stepTotal(text);
  const snack = isSnack ?? /\bsnack(?:ed|ing)?\b/i.test(text);
  const copied = kind==='meal' && order?.choice.description===text && order.choice.day<day ? order.choice : undefined;
  const draft = { snack, text, requestId, kind, day, time, copied, approximate: !!approximate, stepCount, expectedSteps: entry?.steps, expectedRevision: entry?.revision };
  const problem = quickLogProblem(draft, Date.now());
  const question = quickLogQuestion(draft, context, stamp.now);
  const needsOrder = kind==='meal' && repeat;
  const blocked = needsOrder || !!question || !!problem;
  const details = kinds[kind];
  async function save() {
    if (lock.current || receipt || (!retry && blocked)) return;
    const request = retry ?? quickLogRequest(draft, Date.now(), aiSharing?.allowed('meals') ?? true);
    lock.current = true;
    setBusy(true);
    onBusy?.(true);
    try {
      const result = await saveQuickLog(request, body => {
        assertGeneration(stamp.generation);
        if (body.action === 'food_get') invalidateNutritionReads();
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
  if (multi) return <MixedQuickReview parts={parts} text={text} context={context} requestId={requestId}
    now={stamp.now} generation={stamp.generation} onBusy={onBusy} onClose={onClose} onSaved={onSaved}
    together={() => { setMode('single'); setSelected('note'); }}/>;
  if (receipt) return <div className="cc-qlr">
    <div role="status">
      <strong><Check size={18} aria-hidden="true"/> {receipt.title}</strong>
      <p>{receipt.detail}</p>
    </div>
    <button type="button" className="cc-primary cc-qlr-save" onClick={onClose}>Done</button>
  </div>;
  return <div className="cc-qlr">
    <textarea aria-label="Quick log text" placeholder="I just did 10 push-ups…" rows={question ? 2 : 3} value={text}
      disabled={busy || !!retry} onChange={event => { setTyped(event.target.value); onTextChange(event.target.value); }}/>
    {!!text.trim() && !busy && !retry && <button type="button" className="cc-text-button cc-split-note"
      onClick={() => setMode('split')}>{parts.length ? 'Review ' + parts.length + ' entries' : 'Split note'}</button>}
    <div role="group" aria-label="Save as" className="cc-qlr-kinds">
      {(Object.keys(kinds) as QuickLogKind[]).map(key => {
        const { icon: Icon, label } = kinds[key];
        return <button type="button" key={key} disabled={busy || !!retry} aria-pressed={key === kind}
          onClick={() => setSelected(key)}><Icon size={18} aria-hidden="true"/>{label}</button>;
      })}
    </div>
    {kind === 'meal' && <FoodKind snack={snack} change={setSnack} disabled={busy || !!retry}/>}
    {needsOrder && validDay(day) && !retry && !busy && <RepeatOrderReview text={text} day={day} generation={stamp.generation}
      choose={choice=>{
        setOrder({original:text,choice});
        setWhen({day,time});
        setSelected('meal');
        setSnack(snack);
        setTyped(choice.description);
        onTextChange(choice.description);
      }}/>}
    {order && !busy && !retry && <div className="cc-qlr-question">
      <p>{order.choice.source} · {dayLabel(order.choice.day)}. Check the items and portions above.</p>
      <button type="button" onClick={()=>{
        setTyped(order.original); onTextChange(order.original); setOrder(undefined); setSelected(undefined);
      }}>Back to original note</button>
    </div>}
    {!!question && !busy && !retry && <FollowUp key={question.field + '/' + text} question={question}
      answer={value => {
        if (question.field === 'day') setWhen({ day: value });
        else if (question.field === 'time') setWhen({ ...when, time: value });
        else if (question.field === 'detail') onTextChange(quickLogReply(text, value));
      }}/>}
    <div className="cc-qlr-when">
      <label>Date · Chicago<input type="date" value={day} max={nutritionDay()} disabled={busy || !!retry}
        onChange={event => setWhen({ day: event.target.value })}/></label>
      {steps && <label>{delta ? "Extra steps" : "Daily total"}<input type="text" inputMode="numeric" autoComplete="off" placeholder="Steps" value={stepCount}
        disabled={busy || !!retry} onChange={event => override({ text, count: event.target.value.replace(/^(\d{1,3}),(\d{3})$/, '$1$2') })}/></label>}
      {(kind === 'meal' || kind === 'exercise') && <label>{approximate ? 'Approx. time' : 'Time'}<input type="time" value={time} disabled={busy || !!retry}
        onChange={event => setWhen({ ...when, time: event.target.value })}/></label>}
    </div>
    {steps && entry && delta && <p role="status">{entry.steps === null ? 'No reading yet. Starting at 0' : entry.steps.toLocaleString('en-US')}
      {!problem && <> + {Number(stepCount).toLocaleString('en-US')} = <strong>{((entry.steps ?? 0) + Number(stepCount)).toLocaleString('en-US')} steps</strong></>}
      <br/>Only add steps your device hasn’t counted.</p>}
    {steps && entry && !delta && <p>{entry.steps === null ? 'No total yet' : 'Currently ' + entry.steps.toLocaleString('en-US') +
      (entry.source === 'device' ? ' from your device' : ' from your log')} · {details.hint}</p>}
    {steps && (entry === null || retry) ? <>
      <p role="alert">{retry ? 'Check the latest total before saving again.' : 'Couldn’t load the daily total.'}</p>
      <button type="button" className="cc-secondary" onClick={() => { refresh(); setRetry(undefined); }}>Check latest total</button>
    </> : <>
      {retry ? <p role="alert">Save unconfirmed. Retry this same entry before starting another.</p>
        : !question && <p role="status">{text.trim() && problem ? problem : steps || needsOrder ? '' :
          copied?.total ? 'Log the same portions and reuse the saved '+copied.total.calories+' kcal. Edit the items above to get a new estimate.' : kind === 'meal' && aiSharing && !aiSharing.allowed('meals') ? 'Saving manually. Enable meal estimates in Settings → AI sharing to include nutrition.' : details.hint}</p>}
      <button type="button" className="cc-primary cc-qlr-save" disabled={busy || (!retry && blocked)} onClick={() => void save()}>
        {busy ? 'Saving…' : retry ? 'Retry same entry' : kind === 'meal' && snack ? 'Log snack' : delta ? 'Add steps' : details.save}
      </button>
    </>}
  </div>;
}
