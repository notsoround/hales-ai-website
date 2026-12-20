import { useEffect, useRef, useState } from 'react';
import { libraryRequest } from './library';
import { useLab } from './labsFlags';
import { AccountRequestError } from './accountSession';
import { DescriptionNutrition, type MealReview } from './DescriptionNutrition';
import { personalStorage } from './personalStorage';
import { parseMealPlan, samePlan } from './foodPlanModel';
import { notifyMealLogged, notifyDataChanged } from './dataChanges';
import { PORTION_LABEL, PURCHASE_LABEL, EDITS, changedArea, describe, groceriesWith, mealPlanWith, requestFor, stableHex, suggestionsFrom, voiceReviewSuggestions, type VoiceReviewPolicy, type VoiceClock, type Proposal, type PurchaseStatus, type Suggestion } from './assistantActionsModel';
import './account-labs.css';

type State = 'new' | 'saving' | 'saved' | 'dismissed' | 'existing';
type Row = Record<string, unknown>;
const stateKey = (hex: string) => `cupcake-assistant-suggestion-${hex.slice(0, 32)}`;
const readState = (hex: string): State => { try { const v = personalStorage('localStorage').getItem(stateKey(hex)); return v === 'saved' || v === 'dismissed' || v === 'existing' ? v : 'new'; } catch { return 'new'; } };
const writeState = (hex: string, state: 'saved' | 'dismissed' | 'existing') => { try { personalStorage('localStorage').setItem(stateKey(hex), state); } catch { /* The server still replays a repeated save. */ } };
const when = (iso: unknown) => typeof iso === 'string' && Number.isFinite(Date.parse(iso)) ? new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '';
const money = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(value) : 'amount unknown';
const dayKey = (offset: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + offset * 86400000));
const STATUS_OF: Record<string, PurchaseStatus> = { committed: 'confirmed', ignored: 'not_spending', pending: 'undecided' };

function failure(cause: unknown): string {
  if (cause instanceof AccountRequestError && cause.code === 'cash_possible_duplicate') return 'There is already a similar cash purchase that day. Open Spent today to use the existing entry or confirm these are separate purchases.';
  if (cause instanceof AccountRequestError && cause.code === 'plan_conflict') return 'Your meal plan changed on another screen at the same moment. Nothing was changed; tap again to use the latest plan.';
  if (cause instanceof AccountRequestError && /not_ready|disabled|unavailable|unknown|forbidden/.test(cause.code)) return 'This kind of change is not available for your account yet. Nothing was changed.';
  const text = cause instanceof Error ? cause.message.replace(/^Error: /, '') : '';
  return `Not saved${text ? `: ${text}` : '.'} You can tap again; it will not create a duplicate.`;
}

/** Edit cards first show the exact record they change, read from the owner's own account. */
async function lookup(p: Proposal): Promise<{ target: string; blocked: string }> {
  if (p.type === 'set_portion') {
    const meal = (await libraryRequest<{ meal?: Row & { portion?: Row; total?: Row } }>({ action: 'food_get', mealId: p.mealId })).meal;
    if (!meal) return { target: '', blocked: 'That meal was not found in your food log. Nothing will change.' };
    const kcal = typeof meal.total?.calories === 'number' ? ` · ${Math.round(meal.total.calories)} kcal now` : '';
    const target = `${String(meal.description || 'Meal')}${when(meal.consumedAt) ? ` · ${when(meal.consumedAt)}` : ''}${kcal}`;
    if (meal.portion && meal.portion.editable === false) return { target, blocked: 'This meal’s portion cannot be changed here (it was logged through the older food sheet). Nothing will change.' };
    if (meal.portion && meal.portion.fraction === p.fraction) return { target, blocked: `This meal is already at ${PORTION_LABEL[p.fraction]}. Nothing to change.` };
    return { target, blocked: '' };
  }
  if (p.type === 'set_calorie_target') {
    const current = (await libraryRequest<{ settings?: Row }>({ action: 'food_settings_get' })).settings;
    const target = typeof current?.calorieTarget === 'number' ? `Current target: ${Math.round(current.calorieTarget)} kcal a day` : 'No calorie target is set yet';
    return { target, blocked: current?.calorieTarget === p.calories ? 'That is already your target. Nothing to change.' : '' };
  }
  if (p.type === 'remove_workout') {
    const now = Date.now(), data = await libraryRequest<{ entries?: Row[] }>({ action: 'exercise_list', start: new Date(now - 31 * 86400000).toISOString(), end: new Date(now + 600000).toISOString(), limit: 100 });
    const entry = (data.entries || []).find(e => e.id === p.workoutId);
    return entry ? { target: `${String(entry.description)} · ${when(entry.performedAt)} · ${entry.minutes} min · ${entry.kcal} kcal`, blocked: '' }
      : { target: '', blocked: 'That workout was not found in the last 31 days (it may already be removed). Nothing will change.' };
  }
  if (p.type === 'review_purchase') {
    const data = await libraryRequest<{ links?: Row[] }>({ action: 'reconcile_list', start: dayKey(-60), end: dayKey(0) });
    const link = (data.links || []).find(l => l.id === p.purchaseId);
    if (!link) return { target: '', blocked: 'That purchase was not found in the last 60 days. Nothing will change.' };
    const target = `${String(link.merchant || 'Purchase')} · ${String(link.day || '')} · ${money(link.amount)} · now: ${({ confirmed: 'confirmed', not_spending: 'not spending', undecided: 'not reviewed yet' } as const)[STATUS_OF[String(link.status)]] || String(link.status)}`;
    return { target, blocked: STATUS_OF[String(link.status)] === p.status ? 'It is already marked that way. Nothing to change.' : '' };
  }
  return { target: '', blocked: '' };
}

/** Saves one confirmed suggestion through the existing account data actions. */
async function save(p: Exclude<Proposal,{type:'log_meal'}>, hex: string): Promise<string> {
  if (p.type === 'add_groceries' || p.type === 'save_meal_plan') {
    const latest = parseMealPlan((await libraryRequest<{ plan: { meal_plan?: unknown } }>({ action: 'coach_plan_get' })).plan.meal_plan);
    if (p.type === 'add_groceries') {
      if (!latest) throw Error('your groceries live with your meal plan, and there is no saved meal plan yet. Ask for a meal plan first, or make one in Food → Meal plan.');
      const next = groceriesWith(latest.groceries || '', p.items);
      if (!next) return 'Already on your grocery list. Nothing changed.';
      if (next.text.length > 10000) throw Error('your grocery notes would be too long. Tidy the list in Food first.');
      await libraryRequest({ action: 'coach_plan_set', kind: 'meal_plan', value: { ...latest, groceries: next.text }, expected_value: latest });
      return `Added ${next.added.length} to your grocery list${next.added.length < p.items.length ? ' (the rest were already there)' : ''}.`;
    }
    const value = mealPlanWith(latest, p);
    if (latest && samePlan(latest, value)) return 'Your meal plan already matches. Nothing changed.';
    await libraryRequest({ action: 'coach_plan_set', kind: 'meal_plan', value, expected_value: latest });
    return `Meal plan saved with ${p.meals.length} ${p.meals.length === 1 ? 'meal' : 'meals'}${latest?.groceries ? '; your grocery list is unchanged' : ''}.`;
  }
  if (p.type === 'set_calorie_target') {
    const current = (await libraryRequest<{ settings?: Row }>({ action: 'food_settings_get' })).settings;
    const expenditure = typeof current?.expenditureEstimate === 'number' ? current.expenditureEstimate : null;
    await libraryRequest({ action: 'food_settings_save', calorieTarget: p.calories, expenditureEstimate: expenditure, effectiveFrom: dayKey(0) }, { foodGesture: true });
    return `Daily target set to ${p.calories} kcal from today.`;
  }
  if (p.type === 'log_cash') {
    const body = requestFor(p, hex);
    const result = await libraryRequest<{purchase?: {id?: string; date?: string; amountCents?: number; merchant?: string; category?: string}; replayed?: boolean}>(body);
    const entry = result.purchase;
    if (!entry || entry.id !== body.requestId || entry.date !== p.date || entry.amountCents !== p.amountCents ||
        entry.merchant !== p.merchant || entry.category !== p.category) throw Error('The cash save could not be confirmed. Retry this card to check the same purchase.');
    return result.replayed ? 'This cash purchase was already saved.' : 'Cash purchase saved.';
  }
  const result = await libraryRequest<{ matchesRequest?: boolean; replayed?: boolean; deleted?: boolean; unchanged?: boolean; meal?: Row & { total?: Row } }>(requestFor(p, hex));
  switch (p.type) {
    case 'log_workout': return result.replayed ? 'Already in your workout log.' : 'Saved to your workout log.';
    case 'log_glucose': return result.replayed ? 'Already saved as a manual glucose reading.' : 'Saved as a manual glucose reading.';
    case 'log_weight': return result.replayed ? 'Already saved to your weight history.' : 'Saved to your weight history.';
    case 'record_outcome': return 'Saved to your wins and setbacks.';
    case 'save_workout_plan': return 'Weekly workout plan saved.';
    case 'set_portion': { const kcal = result.meal?.total?.calories; return `Portion set to ${PORTION_LABEL[p.fraction]}${typeof kcal === 'number' ? `; this meal now counts ${Math.round(kcal)} kcal` : ''}.`; }
    case 'remove_workout': return result.deleted === false ? 'That workout was already removed.' : 'Workout removed from your log.';
    case 'review_purchase': return `Purchase marked: ${PURCHASE_LABEL[p.status]}.`;
  }
}

function Card({ suggestion, seed, reply, legacySeed, autoEstimate }: { suggestion: Suggestion; seed: string; reply: string; legacySeed?: string; autoEstimate: boolean }) {
  const cashEnabled = useLab('spending-summary');
  const [hex, setHex] = useState(''), [state, setState] = useState<State>('new'), [message, setMessage] = useState(''), [error, setError] = useState('');
  const [target, setTarget] = useState(''), [blocked, setBlocked] = useState(''), [checked, setChecked] = useState(false);
  const [useCallTime, setUseCallTime] = useState(false);
  const busy = useRef(false);
  const proposal = suggestion.proposal || (useCallTime && suggestion.callTimeProposal) || null;
  const [store] = useState(()=>personalStorage('localStorage'));
  useEffect(() => {
    let current = true;
    async function restore() {
      const keyFor = (key:string) => stableHex(`${key}:${suggestion.index}:${reply}`);
      const value = await keyFor(seed);
      const previous = legacySeed && legacySeed!==seed ? await keyFor(legacySeed) : '';
      if(current) {
        setHex(value);
        setState(previous && readState(previous)==='saved' ? 'saved' : readState(value));
      }
    }
    void restore();
    return ()=>{current=false;};
  },[seed,suggestion.index,reply,legacySeed]);
  const needsLookup = !!proposal && ['set_portion', 'remove_workout', 'review_purchase', 'set_calorie_target'].includes(proposal.type);
  const waiting = state === 'new';
  useEffect(() => {
    if (!proposal || !needsLookup || !waiting) { setChecked(true); return; }
    let live = true; setChecked(false);
    lookup(proposal).then(found => { if (live) { setTarget(found.target); setBlocked(found.blocked); setChecked(true); } })
      .catch(cause => { if (live) { setBlocked(failure(cause).replace(/^Not saved/, 'Could not check this record')); setChecked(true); } });
    return () => { live = false; };
  }, [proposal, needsLookup, waiting]);
  if (!proposal && suggestion.callTimeProposal) {
    const entry = suggestion.callTimeProposal;
    const text = describe(entry);
    // A previous build may have saved this card at the suggested wall time.
    if (state === 'saved' || state === 'existing') return <li className="cc-suggestion" data-state="saved"><strong>{text.heading}</strong>
      <p>{text.lines[0]}</p><p role="status" className="cc-small">{state === 'existing' ? 'Kept your existing meal.' : 'Already saved.'}</p></li>;
    return <li className="cc-suggestion"><strong>{text.heading}</strong><p>{text.lines[0]}</p>
      <p className="cc-small">{suggestion.problem} The call was at {when(new Date(entry.at).toISOString())}.</p>
      <button type="button" className="cc-secondary" onClick={() => setUseCallTime(true)}>Use call time</button>
    </li>;
  }
  if (!proposal) return <li className="cc-suggestion" data-state="problem"><strong>Suggestion not shown</strong><p className="cc-muted cc-small">{suggestion.problem} Nothing was saved. Ask the assistant again with the details.</p></li>;
  if (proposal.type === 'log_cash' && !cashEnabled) return <li className="cc-suggestion"><p>Enable Spending breakdown in Labs to review this cash purchase.</p></li>;
  const text = describe(proposal, target || (checked && blocked ? 'Record not found' : '')), edit = EDITS.has(proposal.type);
  const confirmMeal = async ({description,estimateId,autoApplyEstimate,generateIllustration}:MealReview) => {
    if(proposal.type!=='log_meal' || !hex) throw Error('Meal card is still loading.');
    // A "now" suggestion may be reopened after a lost response. Replay its original time and payload.
    const key = 'cupcake-pending-meal-'+hex;
    const previousTime = store.getItem(key);
    const at = previousTime ? Date.parse(previousTime) : proposal.at;
    if (!Number.isFinite(at)) throw Error('The saved meal time could not be confirmed.');
    const body = {...requestFor({...proposal, description, at}, hex),
      ...(estimateId ? {descriptionEstimateId:estimateId} : {}), ...(autoApplyEstimate ? {autoApplyEstimate} : {}), ...(generateIllustration ? {generateIllustration} : {})};
    if (!previousTime) store.setItem(key,new Date(at).toISOString());
    const result = await libraryRequest<{matchesRequest?:boolean;meal?:{id:string; descriptionEstimateId?:string; nutritionEstimateStatus?:string; total?:{calories?:number|null}};illustration?:{status:string}}>(body);
    if(result.matchesRequest!==true || !result.meal?.id || (body.descriptionEstimateId && result.meal.descriptionEstimateId!==body.descriptionEstimateId && !(autoApplyEstimate && ['pending','unavailable'].includes(result.meal.nutritionEstimateStatus || ''))))
      throw Error('The saved result could not be confirmed. Check the meal in Food.');
    store.setItem(stateKey(hex),'saved');
    store.removeItem(key);
    const calories=result.meal.total?.calories;
    const receipt = estimateId && calories!=null ? `Saved to your food log · ${calories} kcal.`
      : result.meal.nutritionEstimateStatus==='pending' ? 'Meal saved. The calorie estimate will appear in Today and Food.'
      : result.meal.nutritionEstimateStatus==='unavailable' ? 'Meal saved. Calories are unavailable. You can edit them in Food.'
      : 'Saved to your food log.';
    const art = result.illustration?.status;
    const note = art === 'queued' ? ' Your meal illustration is being prepared.' : art === 'failed' || art === 'none' ? ' Meal illustration unavailable.' : '';
    setState('saved'); setMessage(receipt + (generateIllustration ? note : ''));
    notifyMealLogged(result.meal.id);
  };
  const confirm = async () => {
    if (proposal.type==='log_meal' || busy.current || !hex || blocked || !checked) return;
    busy.current = true; setState('saving'); setError(''); setMessage('');
    try { const done = await save(proposal, hex); writeState(hex, 'saved'); setState('saved'); setMessage(done); notifyDataChanged(changedArea(proposal)); }
    catch (cause) { setState('new'); setError(failure(cause)); }
    finally { busy.current = false; }
  };
  return <li className="cc-suggestion" data-state={state} data-edit={edit ? '' : undefined}>
    <strong>{text.heading}</strong>
    {edit && <span className="cc-suggestion-edit">Changes something already saved</span>}
    <ul className="cc-suggestion-details">{text.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
    {state === 'saved' ? <p role="status" className="cc-small">{message || 'Done.'}</p>
      : state === 'existing' ? <p role="status" className="cc-small">Kept your existing meal. <button type="button" className="cc-text-button" onClick={()=>setState('new')}>Review again</button></p>
      : state === 'dismissed' ? <p className="cc-muted cc-small">Not saved. <button type="button" className="cc-text-button" onClick={() => setState('new')}>Show Save again</button></p>
        : proposal.type==='log_meal' ? hex && <DescriptionNutrition seed={hex} description={proposal.description} reported={proposal.total} editable
            compareMeal={{eatenAt:proposal.at, keepExisting:()=>{writeState(hex,'existing');setState('existing');}}}
            autoStart={autoEstimate && proposal.total.calories==null} onSave={confirmMeal} onDismiss={()=>{writeState(hex,'dismissed');setState('dismissed');}}/>
        : blocked ? <p className="cc-muted cc-small">{blocked}</p>
          : <div className="cc-suggestion-actions">
            <button type="button" className="cc-secondary" disabled={!hex || !checked || state === 'saving'} onClick={() => void confirm()}>{state === 'saving' ? 'Saving…' : !checked ? 'Checking…' : text.save}</button>
            <button type="button" className="cc-text-button" disabled={state === 'saving'} onClick={() => { if (hex) writeState(hex, 'dismissed'); setState('dismissed'); }}>Not now</button>
          </div>}
    {error && <p role="alert" className="cc-error cc-small">{error}</p>}
  </li>;
}

/** Suggestion cards under one assistant reply. `seed` is the turn (and answer) they belong to. */
export function AssistantSuggestions({ reply, seed, enabled, legacySeed, autoEstimate=false, voiceClock, voiceReview }: { voiceReview?:VoiceReviewPolicy; voiceClock?:VoiceClock; reply: string; seed: string; enabled: boolean; legacySeed?:string; autoEstimate?:boolean }) {
  const [all] = useState(() => suggestionsFrom(reply, Date.now(), voiceClock));
  const found = voiceReview ? voiceReviewSuggestions(all, voiceReview) : all;
  const skipped = all.length > found.length;
  if (skipped && !found.length) return <p className="cc-muted cc-small">No new cards. Repeats and items handled separately are left out.</p>;
  if (!found.length) return null;
  if (!enabled) return <p className="cc-muted cc-small">This reply included {found.length === 1 ? 'a suggested change' : `${found.length} suggested changes`}. Turn on Settings → Labs → “Let the assistant suggest changes” to review {found.length === 1 ? 'it' : 'them'}.</p>;
  return <section className="cc-suggestions" aria-label="Suggested changes">
    <p className="cc-small"><span className="cc-labs-badge">Labs</span> Check each change. Nothing changes until you tap.</p>
    {skipped && <p className="cc-muted cc-small">Repeats and items handled separately are left out.</p>}
    {voiceReview && found.some(s => { const p = s.proposal || s.callTimeProposal; return p?.type === 'log_meal' && p.total.calories == null; }) &&
      <p className="cc-muted cc-small">Estimating nutrition uses your AI allowance. You can also save without an estimate under More options.</p>}
    <ul>{found.map(suggestion => <Card key={suggestion.index} suggestion={suggestion} seed={seed} reply={reply} legacySeed={legacySeed} autoEstimate={!voiceReview && autoEstimate}/>)}</ul>
  </section>;
}
