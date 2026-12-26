import { useEffect, useRef, useState } from 'react';
import { accountData, AccountRequestError } from './accountSession';
import { aiSharing } from './accountMode';
import { matchingLoggedMeals } from './mealOverlap';
import { mealTimeLabel, type FoodHistoryMeal } from './nutritionModel';
import { readLab } from './labsFlags';
import { asUuid, stableHex } from './assistantActionsModel';
import { captureStorageScope, assertStorageScope, personalStorage } from './personalStorage';

export type MealTotals = Partial<Record<'calories'|'protein_g'|'carbs_g'|'fat_g'|'fiber_g'|'sugar_g',number|null>>;
type Estimate = {
  total: MealTotals; calorieRange?: {low:number;high:number}|null; totalIsPartial?: boolean;
  items?: {name?:string;portionAssumption?:string}[]; needsClarification?: boolean; clarification?: string|null;
};
type Result = { request: { request_id:string; status:'queued'|'running'|'completed'|'failed'|'uncertain' }; estimate?: Estimate };
export type MealReview = { description:string; estimateId?:string; autoApplyEstimate?:true; generateIllustration?:true };
type Props = {
  seed:string; description:string; reported?: MealTotals; autoStart?:boolean; editable?:boolean; remoteDraft?:boolean;
  onSave:(value:MealReview)=>Promise<void>; onDismiss?:()=>void;
  compareMeal?: { eatenAt:number; keepExisting:()=>void };
};

async function descriptionEstimateId(seed:string, description:string) {
  return asUuid(await stableHex('description-estimate:'+seed+':'+description));
}

const labels = [['protein_g','protein'],['carbs_g','carbs'],['fat_g','fat'],['fiber_g','fiber'],['sugar_g','sugar']] as const;
function EstimateDetails({estimate,reported}:{estimate:Estimate;reported:MealTotals}) {
  const total={...estimate.total};
  for(const [key] of labels) if(reported[key]!=null) total[key]=reported[key];
  if(reported.calories!=null) total.calories=reported.calories;
  const macros=labels.filter(([key])=>typeof total[key]==='number').map(([key,label])=>`${total[key]} g ${label}`);
  const assumptions=Array.from(new Set((estimate.items??[]).map(i=>i.portionAssumption?.trim()).filter(Boolean)));
  return <div className="cc-description-result">
    <strong>{total.calories!=null ? `${Math.round(total.calories)} kcal · ${reported.calories!=null?'Provided':'Estimated'}${estimate.totalIsPartial?' · partial':''}` : 'Calories unknown'}</strong>
    {macros.length>0 && <p className="cc-muted cc-small">{macros.join(' · ')}</p>}
    {estimate.needsClarification && estimate.clarification && <p>{estimate.clarification}</p>}
    {(assumptions.length>0 || estimate.calorieRange) && <details><summary>Portion assumptions</summary>
      {estimate.calorieRange && reported.calories==null && <p>{estimate.calorieRange.low}–{estimate.calorieRange.high} kcal estimated</p>}
      {assumptions.map(note=><p key={note}>{note}</p>)}</details>}
  </div>;
}

/** Preview is optional. Saving a new meal can bind the same estimate while it is still running. */
export function DescriptionNutrition({seed,description,reported={},autoStart=false,editable=false,remoteDraft=false,onSave,onDismiss,compareMeal}:Props) {
  const [store] = useState(()=>personalStorage('localStorage'));
  const [scope] = useState(captureStorageScope);
  const storageKey = 'cupcake-description-review-'+seed;
  const [restored] = useState(()=>{
    try {
      const raw=store.getItem(storageKey);
      if (!raw) return null;
      const v=JSON.parse(raw);
      if(typeof v.description!=='string'||!v.description.trim()||v.description.length>300) return null;
      return {description:v.description as string, accepted:v.accepted===true, saving:v.saving===true, autoApplyEstimate:v.autoApplyEstimate===true, generateIllustration:v.generateIllustration===true, estimateId:typeof v.estimateId==='string'?v.estimateId:undefined};
    } catch {return null;}
  });
  const [meal,setMeal]=useState(restored?.description??description);
  const [draft,setDraft]=useState(meal), [editing,setEditing]=useState(false);
  // Recover accepted jobs by status only. A fresh grant must never submit an old draft.
  const [started,start]=useState(() => restored ? restored.accepted : autoStart && (aiSharing?.allowed('meals') ?? true)),[revision,retry]=useState(0);
  const [result,setResult]=useState<Result|null>(null),[analysisError,setAnalysisError]=useState('');
  const [pendingSave,setPendingSave]=useState<MealReview|null>(restored?.saving?{description:restored.description,estimateId:restored.estimateId, ...(restored.autoApplyEstimate ? {autoApplyEstimate:true} : {}), ...(restored.generateIllustration ? {generateIllustration:true} : {})}:null);
  const [saving,setSaving]=useState(false),[saveError,setSaveError]=useState('');
  const [review,setReview]=useState<{value:MealReview; matches:FoodHistoryMeal[] | null} | null>(null);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const busy=useRef(false);
  const accepted=useRef(restored?.accepted ? restored.description : null);
  useEffect(()=>{
    if(!started || pendingSave) return;
    let current=true,timer=0;
    const controller=new AbortController();
    async function run() {
      try {
        const id=await descriptionEstimateId(seed,meal);
        if(!current) return;
        assertStorageScope(scope);
        store.setItem(storageKey, JSON.stringify({description:meal,accepted:accepted.current===meal}));
        async function request(poll:boolean) {
          try {
            if(!current) return;
            assertStorageScope(scope);
            const value=await accountData<Result>(poll ? {action:'food_description_estimate_status',request_id:id} : {action:'food_description_estimate',request_id:id,description:meal},controller.signal);
            if(!current) return;
            if(value.request?.request_id!==id || !['queued','running','completed','failed','uncertain'].includes(value.request.status) || (value.request.status==='completed'&&!value.estimate?.total)) throw Error('Incomplete estimate');
            if (!poll) {
              accepted.current=meal;
              store.setItem(storageKey, JSON.stringify({description:meal,accepted:true}));
            }
            setResult(value); setAnalysisError('');
            if(value.request.status==='queued'||value.request.status==='running') timer=window.setTimeout(()=>void request(true),2500);
          } catch(e) { if(current) setAnalysisError(e instanceof AccountRequestError && /budget/.test(e.code) ? 'Nutrition estimates are outside your current allowance.' : 'Couldn’t load this nutrition estimate.'); }
        }
        await request(accepted.current===meal);
      } catch {if(current) setAnalysisError('Couldn’t prepare this estimate on this device.');}
    }
    void run();
    return ()=>{current=false;controller.abort();clearTimeout(timer);};
  },[meal,started,revision,seed,scope,storageKey,store,pendingSave]);
  const status=result?.request.status;
  const estimate=status==='completed'?result?.estimate:null;
  const numbers = remoteDraft && meal !== description ? {} : reported;
  const usable=!!estimate && Object.values(estimate.total).some(v=>typeof v==='number' && Number.isFinite(v));
  async function save(estimateId?:string, autoApply=false, separate=false) {
    if(busy.current)return;
    busy.current=true;setSaving(true);setSaveError('');
    try {
      const allowAI = aiSharing?.allowed('meals') ?? true;
      const value: MealReview = pendingSave ?? review?.value ?? {
        description:meal, estimateId:autoApply && allowAI ? (estimateId || await descriptionEstimateId(seed,meal)) : estimateId,
        ...(autoApply && allowAI ? {autoApplyEstimate:true} : {}),
        ...(allowAI && readLab('custom-meal-illustrations') ? {generateIllustration:true} : {}),
      };
      assertStorageScope(scope);
      if (compareMeal && !pendingSave && !separate) {
        let matches: FoodHistoryMeal[] | null = null;
        try {
          const page = await accountData<{meals:FoodHistoryMeal[]}>({action:'food_history',limit:80});
          if (Array.isArray(page.meals)) matches = matchingLoggedMeals(page.meals, value.description, compareMeal.eatenAt);
        } catch { /* The owner can explicitly continue if history is unavailable. */ }
        if (!mounted.current) return;
        assertStorageScope(scope);
        if (!matches || matches.length) { setReview({value,matches}); return; }
      }
      setReview(null);
      store.setItem(storageKey,JSON.stringify({...value,saving:true}));
      setPendingSave(value);
      await onSave(value);
      store.removeItem(storageKey);
    } catch(e) {setSaveError(e instanceof Error && !/fetch|network|timeout/i.test(e.message)?e.message:'Save unconfirmed. Retry the same meal to check.');}
    finally{busy.current=false;setSaving(false);}
  }
  if(pendingSave) return <div><p role="status">{saving?'Saving…':saveError || 'Check the previous save.'}</p>
    {!saving && <button type="button" className="cc-secondary" onClick={()=>void save()}>Check meal save</button>}</div>;
  if (review && compareMeal) return <div className="cc-description-review" aria-live="polite">
    <strong>{review.matches ? 'Already in Food?' : 'Couldn’t check your recent meals.'}</strong>
    {review.matches?.map(candidate => <div key={candidate.id}><p>{candidate.description}<br/>
      <small>{mealTimeLabel(candidate.consumedAt)}{candidate.total?.calories!=null && ` · ${candidate.total.calories} kcal`}</small></p></div>)}
    <div className="cc-suggestion-actions">
      {review.matches ? <button type="button" className="cc-secondary" onClick={()=>{assertStorageScope(scope);store.removeItem(storageKey);compareMeal.keepExisting();}}>Keep existing meal</button>
        : <button type="button" className="cc-secondary" disabled={saving} onClick={()=>void save()}>Check again</button>}
      <button type="button" className="cc-text-button" disabled={saving} onClick={()=>void save(undefined,false,true)}>Save as a separate meal</button>
      <button type="button" className="cc-text-button" disabled={saving} onClick={()=>setReview(null)}>Back</button>
    </div>{saveError && <p role="alert">{saveError}</p>}
  </div>;
  function analyze(text:string) {
    setMeal(text);setDraft(text);setEditing(false);setAnalysisError('');setResult(null);start(true);retry(n=>n+1);
  }
  const estimateFailed = status==='failed' || status==='uncertain' || (status==='completed' && !usable);
  return <div className="cc-description-review">
    {remoteDraft && <><strong>{meal}</strong>{!estimate && numbers.calories!=null && <p className="cc-small">{numbers.calories} kcal · Provided</p>}</>}
    {estimate && <EstimateDetails estimate={estimate} reported={numbers}/>}
    {started && !estimate && <p className="cc-small" role="status">{analysisError || (status==='uncertain'?'The nutrition service hasn’t confirmed this estimate.':status==='failed'?'No nutrition estimate was returned.':'Estimating nutrition from the description…')}</p>}
    {editing ? <form onSubmit={e=>{e.preventDefault();const text=draft.trim();if(text && text!==meal) analyze(text);}}>
      <label>Food and portion <textarea value={draft} maxLength={300} rows={2} onChange={e=>setDraft(e.target.value)} /></label>
      <div className="cc-suggestion-actions"><button type="submit" className="cc-secondary" disabled={!draft.trim()||draft.trim()===meal}>Estimate again</button>
        <button type="button" className="cc-text-button" onClick={()=>setEditing(false)}>Cancel edit</button></div>
    </form> : <>
      {!remoteDraft && meal!==description && <p>{meal}</p>}
      <div className="cc-suggestion-actions">
        {editable && (numbers.calories != null || !estimateFailed) && <button type="button" className="cc-primary" disabled={saving}
          onClick={()=>void save(usable ? result!.request.request_id : undefined, numbers.calories==null)}>Save meal</button>}
        {!editable && usable && <button type="button" className="cc-secondary" onClick={()=>void save(result!.request.request_id)}>Apply estimate</button>}
        {!started && <button type="button" className="cc-secondary" onClick={()=>analyze(meal)}>Estimate nutrition</button>}
        {(analysisError || status==='uncertain') && <button type="button" className="cc-text-button" onClick={()=>analyze(meal)}>Check estimate</button>}
        {editable && <button type="button" className="cc-text-button" onClick={()=>{setDraft(meal);setEditing(true);}}>Edit description</button>}
        {editable && !remoteDraft && numbers.calories==null && !usable && <details><summary>More options</summary><button type="button" className="cc-text-button" onClick={()=>void save()}>Save without estimate</button></details>}
        {onDismiss && <button type="button" className="cc-text-button" onClick={onDismiss}>Not now</button>}
      </div>
    </>}
    {saveError && <p role="alert">{saveError}</p>}
  </div>;
}
