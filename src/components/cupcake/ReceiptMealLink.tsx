import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { accountData, invalidateAccountReads } from './accountSession';
import { useDataChanged } from './dataChanges';
import { SavedMealDialog } from './SavedMealDialog';
import { mealTimeLabel, type FoodHistoryMeal } from './nutritionModel';
import { shortMealTitle } from './presentationText';
import { receiptMealFor, receiptMealGroups, type ReceiptMealGroup } from './receiptMealGroups';
import './receipt-meal-link.css';

type Links = { linkedMealId: string | null; suggestedMealId?: string | null; meals: FoodHistoryMeal[]; truncated: boolean };

function MealPreview({ group }: { group: ReceiptMealGroup }) {
  const { first, courses, count, missing } = group;
  return <div className="cc-receipt-meal-preview">
    {count > 1 ? <>
      <strong>{count} courses{courses && <> · {courses.amount}</>}</strong>
      <ol>{(courses?.rows ?? Array.from(group.members.values())).map(row =>
        <li key={row.id}>{shortMealTitle(row.description || 'Saved course')}</li>)}</ol>
    </> : <strong>{shortMealTitle(first.description)}</strong>}
    <p>{mealTimeLabel(first.consumedAt)}</p>
    {missing && <p role="status">Some courses are missing. Reload to check the full meal.</p>}
  </div>;
}

export function ReceiptMealLink({ receiptId, suggest }: { receiptId: string; suggest: boolean }) {
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<Links | null>(null);
  const [choice, setChoice] = useState('');
  const [meal, setMeal] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [retry, setRetry] = useState(0);
  const refreshAfterDialog = useRef(false);
  const load = open || suggest;
  useDataChanged(['food'], () => {
    if (meal) refreshAfterDialog.current = true;
    else if (load && !busy) setRetry(n => n + 1);
  });
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    setError(''); setLinks(null);
    accountData<Links>({ action: 'receipt_meal_choices', receiptId }, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) { setLinks(result); setChoice(''); }
      })
      .catch(() => { if (!controller.signal.aborted) setError('Couldn’t load your meal links.'); });
    return () => controller.abort();
  }, [load, receiptId, retry]);

  async function save(mealId: string | null) {
    if (busy || !links) return;
    setBusy(true); setError('');
    try {
      const updated = await accountData<Links>({
        action: 'receipt_meal_set', receiptId, mealId, previousMealId: links.linkedMealId,
      });
      if (updated.linkedMealId !== mealId) throw Error('Meal link changed');
      setLinks(updated); setChoice(''); setDismissed(true);
    } catch {
      setError('Couldn’t confirm the link. Reload meals to check.'); setOpen(true);
    } finally {
      invalidateAccountReads(['receipt_meal_choices']);
      setBusy(false);
    }
  }

  const groups = receiptMealGroups(links?.meals ?? [], !!links?.truncated);
  const linked = receiptMealFor(groups, links?.linkedMealId);
  const selected = receiptMealFor(groups, choice);
  const candidate = suggest && !dismissed && !links?.linkedMealId && !links?.truncated
    ? receiptMealFor(groups, links?.suggestedMealId) : undefined;
  return <div className="cc-receipt-meal-link">
    {candidate && !candidate.missing && !error && !open && <section className="cc-receipt-meal-ask" aria-label="Suggested meal">
      <strong>Receipt for this meal?</strong>
      <MealPreview group={candidate} />
      <div className="cc-receipt-meal-actions">
        <button type="button" className="cc-secondary" disabled={busy} onClick={() => void save(candidate.id)}>
          {candidate.count > 1 ? 'Link whole meal' : 'Link meal'}
        </button>
        <button type="button" className="cc-text-button" disabled={busy} onClick={() => setDismissed(true)}>Skip</button>
      </div>
    </section>}
    <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{linked ? 'Linked meal · ' + linked.label : links?.linkedMealId ? 'Previously linked meal' : 'Related meal'}</summary>
      {open && <>
        {error && <p role="alert">{error} <button type="button" className="cc-text-button" onClick={() => setRetry(n => n + 1)}>Reload meals</button></p>}
        {!error && !links && <p role="status">Loading meals…</p>}
        {links && !error && <>
          {links.linkedMealId ? <>
            {linked && <MealPreview group={linked} />}
            <div className="cc-receipt-meal-actions">
              {linked && <button type="button" className="cc-secondary" onClick={() => setMeal(linked.first.id)}>View meal</button>}
              <button type="button" className="cc-text-button" disabled={busy} onClick={() => void save(null)}>Unlink meal</button>
            </div>
          </> : groups.length ? <>
            <label>Meals logged on the receipt date
              <span className="cc-receipt-meal-picker">
                <select value={choice} disabled={busy} onChange={event => setChoice(event.target.value)}>
                  <option value="">Choose a meal…</option>
                  {groups.map(group => <option key={group.id} value={group.first.id}>{group.label} · {mealTimeLabel(group.first.consumedAt, false)}</option>)}
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>
            {selected && <MealPreview group={selected} />}
            {selected?.missing
              ? <button type="button" className="cc-text-button" onClick={() => setRetry(n => n + 1)}>Reload meals</button>
              : <button type="button" className="cc-secondary" disabled={!selected || busy} onClick={() => selected && void save(selected.id)}>
                {selected && selected.count > 1 ? 'Link whole meal' : 'Link existing meal'}
              </button>}
          </> : <p className="cc-muted">No logged meals for the receipt date.</p>}
          {links.truncated && <p className="cc-muted">Only part of this date’s food log is shown.</p>}
          {meal && <SavedMealDialog mealId={meal} meals={links.meals} onSelect={setMeal} onClose={() => {
            setMeal(null);
            if (refreshAfterDialog.current) { refreshAfterDialog.current = false; setRetry(n => n + 1); }
          }} />}
        </>}
      </>}
    </details>
    <p className="cc-muted cc-small" role="status">{busy ? 'Updating meal link…' : links?.linkedMealId
      ? 'Receipt linked. Calories and spending are unchanged.'
      : 'Link this receipt to a saved meal without changing calories or spending.'}</p>
  </div>;
}
