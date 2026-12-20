import { useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { accountData, assertGeneration, invalidateNutritionReads, sessionSnapshot } from './accountSession';
import { notifyDataChanged, notifyMealLogged } from './dataChanges';
import { dayLabel, nutritionDay, validDay } from './nutritionModel';
import { cue } from './feedback';
import { quickLogProblem, quickLogQuestion, quickLogRequest, quickLogWhen, stepTotal, type QuickLogKind } from './quickLogActions';
import { aiSharing } from './accountMode';
import { destinations, reviewRows, saveQuickEntries, type BatchEntry, type QuickPart, type ReviewRow } from './quickLogBatch';
import { FoodKind } from './FoodKind';
import { useStepReading } from './useQuickSteps';
import type { QuickLogReviewProps } from './QuickLogReview';
import './mixed-quick-review.css';

type Props = Omit<QuickLogReviewProps,'onTextChange'> & {
  now: number; generation: number; parts: QuickPart[]; together: () => void;
};
const hints = {
  meal: 'Nutrition estimate uses your AI allowance.',
  exercise: 'No calorie estimate.',
  steps: 'Replaces the day’s step total.',
  note: 'Unscored note.',
  nap: 'Nap note only. Sensor sleep stays separate.',
};

export function MixedQuickReview({ text, requestId, now, generation, context, parts, together, onBusy, onSaved, onClose }: Props) {
  const [rows, setRows] = useState(() => reviewRows(text, parts, context, now, requestId));
  const [editing, edit] = useState(parts.length ? -1 : 0);
  const [plan, freeze] = useState<BatchEntry[]>();
  const [failed, fail] = useState(false);
  const [busy, working] = useState(false);
  const [done, finish] = useState(false);
  const lock = useRef(false);
  const checked = rows.filter(r => r.checked);
  const stepDay = checked.find(r => r.kind === 'steps')?.day ?? '';
  const { entry, refresh } = useStepReading(validDay(stepDay) && stepDay <= nutritionDay() ? stepDay : '');
  const update = (i: number, patch: Partial<ReviewRow>) =>
    setRows(old => old.map((r, index) => index === i ? { ...r, ...patch } : r));
  const drafts = rows.map(r => ({ ...r, expectedRevision: r.kind === 'steps' ? entry?.revision : undefined }));
  const problems = drafts.map(r => {
    if (!r.checked) return '';
    if (checked.filter(x => x.kind === r.kind).length > 1) return 'Choose a different category for each entry.';
    if (r.kind === 'steps' && entry === null) return 'Couldn’t check your current step total.';
    return quickLogQuestion(r, context, now)?.prompt || quickLogProblem(r, Date.now());
  });
  const blocked = checked.length === 0 || problems.some(Boolean);
  const unresolved = plan?.filter(r => !r.receipt);
  const remaining = unresolved?.length ?? checked.length;
  const stepConflict = failed && unresolved?.[0]?.kind === 'steps';
  async function save() {
    if (lock.current || done || (!plan && blocked)) return;
    lock.current = true;
    working(true);
    onBusy?.(true);
    fail(false);
    try {
      assertGeneration(generation);
      // A stale, replace-only step total must never hold up independent additions.
      const pending = plan ?? drafts.filter(r => r.checked)
        .sort((a,b) => Number(a.kind === 'steps') - Number(b.kind === 'steps')).map(r => ({
        kind: r.kind, request: quickLogRequest(r, Date.now(), aiSharing?.allowed('meals') ?? true),
      }));
      freeze(pending);
      edit(-1);
      await saveQuickEntries(pending, async <T,>(body: Record<string, unknown>) => {
        assertGeneration(generation);
        if (body.action === 'food_get') invalidateNutritionReads();
        const result = await accountData<T>(body);
        assertGeneration(generation);
        return result;
      }, result => {
        freeze([...pending]);
        if (result.area === 'food') notifyMealLogged(result.id);
        else notifyDataChanged(result.area);
      });
      assertGeneration(generation);
      finish(true);
      onSaved?.();
      cue('saved');
    } catch {
      if (sessionSnapshot().generation === generation) { fail(true); cue('oops'); }
    } finally {
      lock.current = false;
      working(false);
      onBusy?.(false);
    }
  }
  return <div className="cc-qlr cc-multi">
    <div className="cc-multi-head">
      <strong role="status">{done ? (checked.length === 1 ? 'Entry saved' : checked.length + ' entries saved')
        : rows.length === 2 ? 'Two things in one note' : rows.length + ' things in one note'}</strong>
      {!plan && <button type="button" className="cc-text-button" onClick={together}>Keep together</button>}
    </div>
    {rows.map((row, i) => {
      if (plan && !row.checked) return null;
      const label = destinations[row.kind];
      const detail = row.kind === 'exercise' || row.kind === 'meal';
      const item = plan?.find(p => p.kind === row.kind);
      const receipt = item?.receipt;
      const problem = plan ? '' : problems[i];
      const open = !plan && editing === i;
      const stamp = (validDay(row.day) ? dayLabel(row.day) : 'Pick date')
        + (detail ? ' · ' + (row.approximate ? '~' : '') + (row.time || 'Pick time') : '');
      return <section key={row.requestId} className="cc-multi-row" data-selected={row.checked}>
        <div className="cc-multi-head">
          <label>{plan ? (receipt && <Check size={17} aria-hidden="true"/>) :
            <input type="checkbox" checked={row.checked} aria-label={'Include ' + label}
              onChange={e => { update(i, { checked: e.target.checked }); if (!e.target.checked && open) edit(-1); }}/>}
            {label}</label>
          {plan ? <small role="status">{receipt?.title || (failed ? item?.attempted ? 'Unconfirmed' : 'Not sent' : 'Pending')}</small>
            : <button type="button" className="cc-text-button" aria-expanded={open}
              aria-label={(open ? 'Finish editing ' : 'Edit ') + label} onClick={() => edit(open ? -1 : i)}>
              {open ? 'Done' : <>{stamp}<ChevronDown size={15} aria-hidden="true"/></>}</button>}
        </div>
        {open ? <>
          <select aria-label="Category" value={row.kind} onChange={e => {
            const kind = e.target.value as QuickLogKind;
            update(i, { kind, stepCount: stepTotal(row.text), checked: true });
          }}>
            {Object.entries(destinations).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
          <textarea aria-label={label + ' description'} rows={2} value={row.text}
            placeholder="What happened?" onChange={e => {
              const value = e.target.value;
              const when = quickLogWhen(value, { ...context, day: row.day }, now);
              update(i, { text: value, stepCount: stepTotal(value), ...(row.text ? {} : when) });
            }}/>
          <div className="cc-qlr-when">
            <label>Date · Chicago<input type="date" value={row.day} max={nutritionDay()}
              onChange={e => update(i, { day: e.target.value, time: '', approximate: false })}/></label>
            {detail && <label>Time<input type="time" value={row.time}
              onChange={e => update(i, { time: e.target.value, approximate: false })}/></label>}
          </div>
        </> : <p className="cc-multi-copy">{row.text || 'Choose a category and add details'}</p>}
        {row.kind === 'meal' && row.checked && !plan && <FoodKind snack={!!row.snack} change={snack => update(i, { snack })}/>}
        {row.kind === 'steps' && row.checked && !plan && <>
          <label>Daily total<input inputMode="numeric" autoComplete="off" value={row.stepCount}
            onChange={e => update(i, { stepCount: e.target.value.replace(/^(\d{1,3}),(\d{3})$/, '$1$2') })}/></label>
          {entry?.steps != null && <p>Currently {entry.steps.toLocaleString('en-US')} steps.</p>}
          {entry === null && <button type="button" className="cc-text-button" onClick={refresh}>Check again</button>}
        </>}
        {row.checked && <p role="status">{receipt?.detail || (problem ?
          <button type="button" className="cc-text-button" onClick={() => edit(i)}>{problem}</button> : row.kind==='meal' && aiSharing && !aiSharing.allowed('meals') ? 'Saving without a nutrition estimate.' : hints[row.kind])}</p>}
      </section>;
    })}
    {failed && <p role="alert">{stepConflict
      ? 'Steps unconfirmed. Check the latest total in Clock before submitting steps again.'
      : 'Save interrupted. Retry skips saved entries.'}</p>}
    {!plan && <details><summary>Original note · Chicago time</summary><p>{text}</p></details>}
    <button type="button" className="cc-primary cc-qlr-save" disabled={busy || (!plan && blocked)}
      onClick={done || stepConflict ? onClose : () => void save()}>
      {done ? 'Done' : stepConflict ? 'Close review' : busy ? 'Saving…' : failed ? 'Retry ' + remaining + (remaining === 1 ? ' entry' : ' entries')
        : checked.length === 1 ? 'Save ' + destinations[checked[0].kind].toLowerCase()
        : checked.length === 2 ? 'Save both' : checked.length ? 'Save ' + checked.length + ' entries' : 'Select an entry'}
    </button>
  </div>;
}
