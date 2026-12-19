import { useEffect, useRef, useState } from 'react';
import { Check, PencilLine, Sparkles } from 'lucide-react';
import type { FoodMeal } from './DashboardView';
import { accountData, AccountRequestError, assertGeneration, sessionSnapshot } from './accountSession';
import { personalStorage } from './personalStorage';
import { RepeatOrderReview } from './RepeatOrderReview';
import { repeatOrderIntent } from './repeatOrder';
import { nutritionDay } from './nutritionModel';
import './meal-explanation.css';

type Job = { requestId:string; note:string; revision:string };
type Proposal = {
  mealId:string; sourceRevision:string; summary:string; needsClarification:boolean; clarification?:string|null;
  total?:Record<string,number|null>; totalIsPartial?:boolean;
  changes?:{id:string;name:string;fraction:number;reason?:string}[];
  items?:NonNullable<FoodMeal['items']>;
};
type Result = { request:{request_id:string;status:'queued'|'running'|'completed'|'failed'|'uncertain';error?:string}; proposal?:Proposal };
const labels = [['calories','Calories','kcal'],['protein_g','Protein','g'],['carbs_g','Carbs','g'],['fat_g','Fat','g']] as const;
const amount = (value:number|null|undefined,unit:string) => value==null ? 'Unknown' : `${Number(value.toFixed(1)).toLocaleString()} ${unit}`;
const fraction = (value:number) => value===0 ? 'Skipped' : value===1 ? 'All of it' : `${Math.round(value*100)}% of original`;
const message = (cause:unknown) => cause instanceof AccountRequestError && /budget/.test(cause.code)
  ? 'Meal recalculation is outside your current AI allowance. Your saved meal is unchanged.'
  : cause instanceof AccountRequestError && cause.code==='meal_adjustment_source_changed'
  ? 'This meal changed since the preview. Close this note and reopen the meal for the latest totals.'
  : cause instanceof AccountRequestError && cause.code==='account_action_not_ready'
  ? 'Meal notes are not available on the server yet. Your saved meal is unchanged.'
  : 'Couldn’t confirm the result. Check the same request before trying a different explanation.';

export function MealExplanationEditor({meal,locked,onLock,onSaved,onBack,onBusy}: {
  meal:FoodMeal;locked:boolean;onLock?:(value:boolean)=>void;onSaved:(meal:FoodMeal)=>void;
  onBack?:()=>void; onBusy?:(value:boolean)=>void;
}) {
  const capability=meal.adjustment;
  const [generation]=useState(()=>sessionSnapshot().generation);
  const [storage]=useState(()=>personalStorage('sessionStorage'));
  const key='meal-explanation-'+meal.id;
  const [restored]=useState(()=>{
    try {
      const value=JSON.parse(storage.getItem(key)||'null');
      if(value && typeof value.note==='string' && value.note.length<=1000 &&
          (!value.job || typeof value.job.requestId==='string' && /^[a-f0-9-]{36}$/i.test(value.job.requestId) &&
           typeof value.job.note==='string' && value.job.note.length<=1000 && typeof value.job.revision==='string')) return value as {note:string;job?:Job};
    } catch { /* A fresh draft remains available when a saved draft cannot be read. */ }
    return null;
  });
  const [open,setOpen]=useState(!!restored || !!onBack);
  const [note,setNote]=useState(restored?.note??capability?.note??'');
  const [job,setJob]=useState<Job|null>(restored?.job??null);
  const [result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [saved,setSaved]=useState(false),[missing,setMissing]=useState(false);
  const alive=useRef(true),sending=useRef(false),timer=useRef<ReturnType<typeof setTimeout>>();
  const textarea=useRef<HTMLTextAreaElement>(null),review=useRef<HTMLHeadingElement>(null);
  const active=()=>{assertGeneration(generation);if(!alive.current)throw new DOMException('Meal closed','AbortError');};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;clearTimeout(timer.current);};},[]);
  useEffect(()=>{onLock?.(open);return()=>onLock?.(false);},[open,onLock]);
  useEffect(()=>{onBusy?.(busy);},[busy,onBusy]);
  useEffect(()=>{if(!open&&!job)setNote(capability?.note||'');},[capability?.note,open,job]);
  useEffect(()=>{if(open&&!job)textarea.current?.focus();},[open,job]);
  const store=(text:string,pending:Job|null)=>{active();storage.setItem(key,JSON.stringify({note:text,...(pending?{job:pending}:{})}));};
  const accept=(value:Result,pending:Job)=>{
    active();
    if(value.request?.request_id!==pending.requestId || !['queued','running','completed','failed','uncertain'].includes(value.request.status)
        || value.request.status==='completed' && (!value.proposal || value.proposal.mealId!==meal.id || value.proposal.sourceRevision!==pending.revision))
      throw Error('Incomplete preview');
    setResult(value);setError('');setMissing(false);
  };
  async function check(pending:Job) {
    if(sending.current)return;
    sending.current=true;setBusy(true);
    try{accept(await accountData<Result>({action:'food_adjustment_status',request_id:pending.requestId}),pending);}
    catch(cause){if(alive.current&&sessionSnapshot().generation===generation){setError(message(cause));setMissing(cause instanceof AccountRequestError&&cause.code==='meal_adjustment_not_found');}}
    finally{sending.current=false;if(alive.current)setBusy(false);}
  }
  useEffect(()=>{
    if(!open||!job||busy||error)return;
    if(!result || result.request.status==='queued'||result.request.status==='running')
      timer.current=setTimeout(()=>void check(job),result?2500:0);
    return()=>clearTimeout(timer.current);
    // A check is scoped to this meal, account generation and durable request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[open,job,result,busy,error]);
  useEffect(()=>{if(result?.request.status==='completed')review.current?.focus();},[result]);
  async function preview(resend=false) {
    if(sending.current||!capability)return;
    sending.current=true;setBusy(true);setError('');setSaved(false);
    try{
      active();
      const pending=resend&&job?job:{requestId:crypto.randomUUID(),note:note.trim(),revision:capability.revision};
      store(note,pending);setJob(pending);setResult(null);
      accept(await accountData<Result>({action:'food_adjustment_preview',request_id:pending.requestId,mealId:meal.id,note:pending.note,expectedRevision:pending.revision}),pending);
    } catch(cause){if(alive.current&&sessionSnapshot().generation===generation)setError(message(cause));}
    finally{sending.current=false;if(alive.current)setBusy(false);}
  }
  async function save(restore=false) {
    if(sending.current||!capability||!restore&&!job)return;
    sending.current=true;setBusy(true);setError('');
    try{
      active();
      const value=await accountData<{meal:FoodMeal}>(restore?{action:'food_adjustment_restore',mealId:meal.id,expectedRevision:capability.revision}
        :{action:'food_adjustment_apply',mealId:meal.id,request_id:job!.requestId});active();
      if(value.meal?.id!==meal.id)throw Error('Wrong meal');
      // Canonical readback also confirms a save whose response was lost.
      const confirmed=await accountData<{meal:FoodMeal}>({action:'food_get',mealId:meal.id});active();
      if(confirmed.meal?.id!==meal.id || !confirmed.meal.adjustment || confirmed.meal.adjustment.revision!==value.meal.adjustment?.revision ||
          (restore?confirmed.meal.adjustment.adjusted:confirmed.meal.adjustment.note!==job!.note))throw Error('Save unconfirmed');
      storage.removeItem(key);setJob(null);setResult(null);setOpen(false);setNote(confirmed.meal.adjustment.note||'');setSaved(true);onSaved(confirmed.meal);
    }catch(cause){if(alive.current&&sessionSnapshot().generation===generation)setError(message(cause));}
    finally{sending.current=false;if(alive.current)setBusy(false);}
  }
  function edit(){active();setJob(null);setResult(null);setError('');setMissing(false);store(note,null);}
  function cancel(){active();storage.removeItem(key);setOpen(false);setJob(null);setResult(null);setError('');setNote(capability?.note||'');onBack?.();}
  if(!capability?.editable)return null;
  const proposal=result?.request.status==='completed'?result.proposal:null;
  const pending=result?.request.status==='queued'||result?.request.status==='running';
  return <section className="cc-meal-explanation" aria-label="What you actually ate">
    {!onBack && open && <div className="cc-meal-explanation-heading"><PencilLine size={18} aria-hidden="true"/><h4>What I actually ate</h4></div>}
    {!open ? <>
      {capability.note?<><p className="cc-meal-explanation-note">{capability.note}</p><p className="cc-muted cc-small">{capability.summary}</p></>:null}
      <div className="cc-meal-explanation-actions"><button type="button" className="cc-secondary" disabled={locked||busy} onClick={()=>{setSaved(false);setOpen(true);}}>{capability.note?'Update meal note':'Add a meal note'}</button>
      {capability.adjusted&&<button type="button" className="cc-text-button" disabled={busy||locked} onClick={()=>void save(true)}>Restore original plate</button>}</div>
      {saved&&<p role="status" className="cc-meal-explanation-saved"><Check size={16} aria-hidden="true"/>Meal updated. Food and Today use these totals.</p>}
    </>:<>
      {!job && !busy && !note && !capability.adjusted && meal.source==='manual-entry' &&
        meal.total?.calories==null && meal.nutritionEstimateStatus!=='pending' && meal.consumedAt && meal.description &&
        repeatOrderIntent(meal.description) && <RepeatOrderReview text={meal.description} day={nutritionDay(meal.consumedAt)}
          generation={generation} savedId={meal.id} choose={item=>{
            const value='Replace the original placeholder with just these items I ate. '+item.description;
            setNote(value); setSaved(false);
            try { store(value,null); } catch { setError('This browser could not keep your draft.'); }
            textarea.current?.focus();
          }}/>}
      <label htmlFor="cc-meal-explanation-note">Tell Cupcake what changed</label>
      <textarea id="cc-meal-explanation-note" ref={textarea} rows={3} maxLength={1000} value={note} disabled={!!job||busy}
        placeholder={onBack ? "What was in it? How much did you eat?" : "I ate all the chicken and vegetables, but none of the rice. I also had another piece of chicken."}
        aria-describedby="cc-meal-explanation-hint" onChange={event=>{setNote(event.target.value);setSaved(false);try{store(event.target.value,null);}catch{setError('This browser could not keep your draft.');}}}/>
      <p id="cc-meal-explanation-hint" className="cc-muted cc-small">You’ll preview the new estimate before saving.</p>
      {!job&&<div className="cc-meal-explanation-actions"><button type="button" className="cc-primary" disabled={busy||!note.trim()} onClick={()=>void preview()}><Sparkles size={16} aria-hidden="true"/>Recalculate meal</button><button type="button" className="cc-text-button" onClick={cancel}>Cancel</button></div>}
      {job&&!proposal&&<>
        {pending||busy?<p role="status" className="cc-muted">Considering your explanation… Your food log is unchanged.</p>:<p role="status" className="cc-muted">{result?.request.status==='failed'?'No revised estimate was returned. Your food log is unchanged.':'Your request is kept. Check it without starting another estimate.'}</p>}
        <div className="cc-meal-explanation-actions">{!busy&&<button type="button" className="cc-secondary" onClick={()=>void (missing?preview(true):check(job))}>{missing?'Send same explanation':'Check estimate'}</button>}
          {!busy&&result?.request.status==='failed'&&<button type="button" className="cc-text-button" onClick={edit}>Edit explanation</button>}
          <button type="button" className="cc-text-button" disabled={busy} onClick={()=>{setOpen(false);onBack?.();}}>Keep for later</button></div>
      </>}
      {proposal&&<div className="cc-meal-explanation-preview">
        <h5 ref={review} tabIndex={-1}>{proposal.needsClarification?'One detail to clarify':'Review your revised meal'}</h5>
        <p>{proposal.needsClarification?proposal.clarification:proposal.summary}</p>
        {!proposal.needsClarification&&<>
          <table><caption>Estimated nutrition · not saved yet{proposal.totalIsPartial?' · partial':''}</caption><thead><tr><th scope="col">Nutrient</th><th scope="col">Saved</th><th scope="col">Revised</th></tr></thead>
            <tbody>{labels.map(([key,label,unit])=><tr key={key}><th scope="row">{label}</th><td>{amount(meal.total?.[key],unit)}</td><td>{amount(proposal.total?.[key],unit)}</td></tr>)}</tbody></table>
          <ul className="cc-meal-explanation-items">{proposal.changes?.map(change=><li key={change.id}><span>{change.name}</span><strong>{fraction(change.fraction)}</strong>{change.reason&&<small>{change.reason}</small>}</li>)}
            {proposal.items?.filter(item=>!proposal.changes?.some(change=>change.id===item.id)).map(item=><li key={item.id}><span>{item.name}</span><strong>Added · estimate</strong><small>{item.portionAssumption}</small></li>)}</ul>
        </>}
        <div className="cc-meal-explanation-actions">{!proposal.needsClarification&&<button type="button" className="cc-primary" disabled={busy} onClick={()=>void save()}>{busy?'Saving…':'Save revised meal'}</button>}
          <button type="button" className="cc-secondary" disabled={busy} onClick={edit}>Edit explanation</button><button type="button" className="cc-text-button" disabled={busy} onClick={cancel}>Discard preview</button></div>
      </div>}
    </>}
    {error&&<p role="alert" className="cc-error">{error}</p>}
  </section>;
}
