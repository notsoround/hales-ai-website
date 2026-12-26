import { useEffect, useRef, useState } from 'react';
import { libraryRequest } from './library';
import { personalStorage } from './personalStorage';
import { MealDialog } from './MealDialog';
import { readLab } from './labsFlags';
import { FoodKind } from './FoodKind';
import { MealTimeInput } from './MealTimeInput';
import { assertGeneration, invalidateNutritionReads, sessionSnapshot } from './accountSession';
import { aiSharing } from './accountMode';
import { cue } from './feedback';
import { notifyMealLogged } from './dataChanges';
import type { FoodMeal } from './DashboardView';
import './account-manual-meal.css';

export const OPEN_MANUAL_MEAL_EVENT = 'cc-open-manual-meal';

const nutrients = [
  ['calories', 'Calories', 'kcal', 20000], ['protein_g', 'Protein', 'g', 2000],
  ['carbs_g', 'Total carbs', 'g', 3000], ['fat_g', 'Fat', 'g', 2000],
  ['fiber_g', 'Fiber', 'g', 2000], ['sugar_g', 'Sugar', 'g', 2000],
] as const;
type Nutrient = typeof nutrients[number][0];
type Intent = { mealKind?: 'snack'; autoApplyEstimate?: true; descriptionEstimateId?: string; generateIllustration?: true; action: 'food_manual_log'; dedupeKey: string; confirmConsumed: true; description: string; consumedAt: string; source: 'manual-entry'; total: Partial<Record<Nutrient, number>> };
const recoveryKey = 'cupcake-manual-meal-intent-v1';

// Match cupcake_manual_meal._text and _total for new entries and for
// readback of older pending requests. Never rewrite an existing retry.
function savedDescription(text: string) {
  // eslint-disable-next-line no-control-regex -- Python str.split also treats these four separators as whitespace.
  return text.split('\0').join('').split(/[\p{White_Space}\u001c-\u001f]+/u).filter(Boolean).join(' ');
}
function savedAmount(value: number) {
  // At two decimals an exact binary tie is an odd eighth. Python rounds
  // those ties to the nearest even hundredth, unlike JS toFixed.
  return (value * 8) % 2 === 1 ? Math.round(value * 50) / 50 : Number(value.toFixed(2));
}

function restoreIntent(): Intent | null {
  try {
    const intent = JSON.parse(personalStorage('sessionStorage').getItem(recoveryKey) || 'null') as Intent | null;
    if (!intent || (intent.mealKind !== undefined && intent.mealKind !== 'snack') || intent.action !== 'food_manual_log' || intent.source !== 'manual-entry' || intent.confirmConsumed !== true || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(intent.dedupeKey) || typeof intent.description !== 'string' || !intent.description.trim() || intent.description.length > 300 || typeof intent.consumedAt !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(intent.consumedAt) || !Number.isFinite(Date.parse(intent.consumedAt)) || !intent.total || typeof intent.total !== 'object' || Array.isArray(intent.total)) return null;
    if (Object.entries(intent.total).some(([key, value]) => !nutrients.some(([name, , , max]) => key === name && typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max))) return null;
    return { action: 'food_manual_log', source: 'manual-entry', ...(intent.mealKind ? {mealKind:intent.mealKind} : {}), dedupeKey: intent.dedupeKey, confirmConsumed: true, description: intent.description, consumedAt: intent.consumedAt, total: intent.total, ...(intent.autoApplyEstimate === true && typeof intent.descriptionEstimateId==='string' ? {autoApplyEstimate:true,descriptionEstimateId:intent.descriptionEstimateId} : {}), ...(intent.generateIllustration === true ? {generateIllustration:true} : {}) };
  } catch { return null; }
}

/** Account-only entry. Pending requests remain immutable until explicitly replaced. */
export function AccountManualMeal({ onSaved, compact = false }: { compact?: boolean; onSaved?: () => void }) {
  const [store] = useState(() => personalStorage('sessionStorage'));
  const [intent, setIntent] = useState<Intent | null>(restoreIntent);
  const [snack, setSnack] = useState(intent?.mealKind === 'snack');
  const [description, setDescription] = useState(intent?.description || '');
  const [consumedAt, setConsumedAt] = useState(intent?.consumedAt || '');
  const [values, setValues] = useState<Partial<Record<Nutrient, string>>>(() => Object.fromEntries(Object.entries(intent?.total || {}).map(([key, value]) => [key, String(value)])));
  const [confirmed, setConfirmed] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<FoodMeal | null>(null);
  const [notice, setNotice] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const sending = useRef(false);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_MANUAL_MEAL_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_MANUAL_MEAL_EVENT, onOpen);
  }, []);
  const time = Date.parse(consumedAt), now = Date.now();
  const validTime = Number.isFinite(time) && time <= now + 300000 && time >= now - 400 * 86400000;
  const validNumbers = nutrients.every(([key, , , max]) => !values[key]?.trim() || (Number.isFinite(Number(values[key])) && Number(values[key]) >= 0 && Number(values[key]) <= max));
  const normalized = savedDescription(description);
  const valid = normalized.length > 0 && normalized.length <= 300 && validTime && validNumbers && confirmed;
  const roundsValues = validNumbers && nutrients.some(([key]) => {
    const value = values[key];
    return value?.trim() && savedAmount(Number(value)) !== Number(value);
  });

  const save = async () => {
    if (sending.current || (!intent && !valid)) return;
    const generation = sessionSnapshot().generation;
    sending.current = true; setBusy(true); setError(''); setNotice('');
    // A new manual save can omit AI entirely. An uncertain retry must retain
    // the original payload and pass the transport's current permission check.
    const allowAI = aiSharing?.allowed('meals') ?? true;
    const request: Intent = intent || {
      action: 'food_manual_log', ...(snack ? { mealKind: 'snack' as const } : {}),
      ...(allowAI && !values.calories?.trim() ? {autoApplyEstimate:true,descriptionEstimateId:crypto.randomUUID()} : {}),
      ...(allowAI && readLab('custom-meal-illustrations') ? {generateIllustration:true} : {}),
      dedupeKey: crypto.randomUUID(), confirmConsumed: true, description: normalized, consumedAt,
      source: 'manual-entry', total: Object.fromEntries(nutrients.filter(([key]) => values[key]?.trim()).map(([key]) => [key, savedAmount(Number(values[key]))])),
    };
    try {
      // Save before sending: navigation or a lost response must not create a new intent.
      store.setItem(recoveryKey, JSON.stringify(request)); setIntent(request);
      const result = await libraryRequest<{ meal: FoodMeal; matchesRequest: boolean }>({ ...request });
      if (result.matchesRequest !== true) throw Error('This request key belongs to different meal details. No edited meal was confirmed. Check your food history before starting a new meal.');
      if (!result.meal?.id) throw Error('The save returned no meal receipt. Retry the same meal to check it.');
      assertGeneration(generation);
      invalidateNutritionReads();
      const saved = await libraryRequest<{ meal: FoodMeal }>({ action: 'food_get', mealId: result.meal.id });
      assertGeneration(generation);
      if (saved.meal?.id !== result.meal.id || saved.meal.mealKind !== request.mealKind || saved.meal.source !== 'manual-entry' || saved.meal.description !== savedDescription(request.description) || Date.parse(saved.meal.consumedAt || '') !== Date.parse(request.consumedAt) || !saved.meal.manualLoggedAt || !saved.meal.sheetLoggedAt || saved.meal.countedInTotals !== true || saved.meal.logState !== 'logged') throw Error('The saved meal could not be confirmed in your food log. Retry the same meal to check it.');
      // An estimate may fill in blanks. Every supplied value, including zero,
      // must agree with the account record before announcing success.
      if (nutrients.some(([key]) => {
        const value = request.total[key];
        return value !== undefined && saved.meal.total?.[key] !== savedAmount(value);
      })) {
        throw Error('The saved nutrition differs from what you entered. Check Food before retrying the same meal.');
      }
      store.removeItem(recoveryKey); setIntent(null); setReceipt(saved.meal); notifyMealLogged(saved.meal.id); onSaved?.();
    } catch (cause) {
      if (generation === sessionSnapshot().generation) cue('oops');
      setError(cause instanceof Error ? cause.message : 'Save not confirmed. Retry the same meal.');
    }
    finally { sending.current = false; setBusy(false); }
  };
  const startNew = (uncertain: boolean) => {
    try { store.removeItem(recoveryKey); } catch { setError('Browser storage is unavailable. Retry the same meal before starting another.'); return; }
    setIntent(null); setReceipt(null); setConfirmed(false); setError('');
    setNotice(uncertain ? 'The previous save is unconfirmed. Check your food history first to avoid logging it twice. Your next save will be a separate meal.' : '');
    if (!uncertain) { setSnack(false); setDescription(''); setConsumedAt(''); setValues({}); }
  };
  return <section className={compact && !intent ? "nx-food-manual-host" : "cc-card cc-manual-entry"} aria-label="Manual meal entry">
    {!compact && <div><strong role="heading" aria-level={3}>Add a meal</strong><p className="cc-muted cc-small">Log what you ate. Enter nutrition only when you know it.</p></div>}
    {(!compact || intent) && <button ref={trigger} type="button" className="cc-primary" onClick={() => setOpen(true)}>{intent ? 'Resume meal save' : 'Add meal'}</button>}
    <MealDialog open={open} onClose={() => setOpen(false)} returnFocus={compact ? undefined : trigger} heading="Log a meal manually" closeLabel="Close manual meal">
      {receipt ? <div className="cc-manual-receipt" role="status"><h3>{receipt.mealKind === 'snack' ? 'Snack saved to your food log' : 'Meal saved to your food log'}</h3><strong>{receipt.description}</strong><p>Eaten {new Date(receipt.consumedAt!).toLocaleString()}</p><p>{receipt.nutritionEstimateStatus==='pending' ? 'Estimating calories for Today and Food.' : receipt.nutritionEstimateStatus==='applied' ? 'Your nutrition estimate is saved.' : receipt.nutritionEstimateStatus==='unavailable' ? 'Calorie estimate unavailable. You can edit calories in Food.' : 'Owner-entered nutrition. Blank values remain unknown.'}</p><small>Receipt: {receipt.id}</small><button type="button" className="cc-secondary" onClick={() => startNew(false)}>Add another meal</button></div> : <form className="cc-manual-form" onSubmit={event => { event.preventDefault(); void save(); }}>
        <p className="cc-muted">Describe the food and portion. {aiSharing
          ? 'Enter calories if you know them. Blank calories stay unknown when meal sharing is off. When it’s on, Cupcake requests an estimate. Check Settings → AI sharing.'
          : 'Leave calories blank for an estimate, or enter your own.'}</p>
        {notice && <p role="status" className="cc-muted">{notice}</p>}
        <fieldset disabled={busy || !!intent} className="cc-manual-fields">
          <FoodKind snack={snack} change={setSnack}/>
          <label>What did you eat?<textarea value={description} onChange={event => setDescription(event.target.value)} required maxLength={300} rows={2} placeholder="Meal and portions, in your own words"/></label>
          <MealTimeInput value={consumedAt} onChange={setConsumedAt}/>
          {consumedAt && !validTime && <p className="cc-error">Choose the actual meal time within the last 400 days, no later than five minutes from now.</p>}
          <div className="cc-manual-nutrients">{nutrients.map(([key, label, unit, max]) => <label key={key}>{label} ({unit})<input type="number" inputMode="decimal" min={0} max={max} step="any" value={values[key] || ''} placeholder="Unknown" onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))}/></label>)}</div>
          {roundsValues && <p className="cc-muted cc-small">Cupcake rounds nutrition values to two decimal places.</p>}
          <label className="cc-manual-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>I ate this {snack ? 'snack' : 'meal'} at the time shown above.</label>
        </fieldset>
        {intent && <p className="cc-muted" role="status">Save not yet confirmed. Retry sends the original meal details once, using the same request key.</p>}
        {error && <p role="alert" className="cc-error">{error}</p>}
        <div className="cc-manual-actions"><button type="submit" className="cc-primary" disabled={busy || (!intent && !valid)}>{busy ? 'Confirming saved meal…' : intent ? 'Retry same meal' : snack ? 'Save snack' : 'Save meal'}</button>{intent && <button type="button" className="cc-secondary" disabled={busy} onClick={() => startNew(true)}>Edit as a new meal</button>}</div>
      </form>}
    </MealDialog>
  </section>;
}
