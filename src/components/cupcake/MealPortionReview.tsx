import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, CheckCheck } from 'lucide-react';
import { accountData, AccountRequestError, assertGeneration } from './accountSession';
import type { FoodMeal } from './DashboardView';
import { choices, completePortions, matchesPortions, type PortionChoice, type PortionDraft,
  type PortionRow, type Proposal, type Result } from './mealPortionReviewModel';

type Props = {
  meal:FoodMeal; rows:PortionRow[]; selection?:PortionDraft[]; generation:number;
  requestId:string; revision:string; busy:boolean; verifying:boolean;
  onChange:(draft:PortionDraft[])=>void;
  onSave:(portions:PortionChoice[], proposal:Proposal)=>void;
  onEdit:()=>void; onCancel:()=>void;
};

type Quote = { draft:PortionDraft[]; proposal?:Proposal; error?:string };
const kcal = (value:number) => value.toLocaleString(undefined,{maximumFractionDigits:1})+' kcal';

function serving(item:NonNullable<FoodMeal['items']>[number]|undefined) {
  if (!item?.quantity || !Number.isFinite(item.quantity) || item.quantity<=0) return '';
  const unit=item.unit?.trim();
  if (!unit || /^(?:pieces?|items?|each|count|units?)$/i.test(unit) ||
      item.name.trim().toLowerCase().replace(/s$/,'')===unit.toLowerCase().replace(/s$/,''))
    return item.quantity===1 ? '' : ' × '+item.quantity.toLocaleString();
  return ' · '+item.quantity.toLocaleString()+' '+unit;
}

export function MealPortionReview({ rows,meal,selection,generation,requestId,revision,
  onChange,onSave,onEdit,onCancel,busy,verifying }:Props) {
  const [expanded,setExpanded]=useState<string|null>(null);
  const [quote,setQuote]=useState<Quote>();
  const [retry,setRetry]=useState(0);
  const groupId=useId();
  const toggle=useRef(new Map<string,HTMLButtonElement>());
  const draft=useMemo(()=>rows.map(({id,suggested})=>{
    const prior=selection?.find(item=>item.id===id);
    return {id,fraction:prior ? prior.fraction : suggested};
  }),[rows,selection]);
  const ready=completePortions(draft);
  const locked=busy || verifying;
  // A changed choice invalidates Save immediately. Reads are scoped to the
  // exact draft instance, even if the user goes from half to all to half.
  const current=quote?.draft===draft ? quote : undefined;
  const estimate=current?.proposal;
  useEffect(()=>{
    if(!completePortions(draft))return;
    const controller=new AbortController();
    let disposed=false;
    let timeout:ReturnType<typeof setTimeout>;
    const timer=setTimeout(async()=>{
      timeout=setTimeout(()=>{
        controller.abort();
        if(!disposed)setQuote({draft,error:'The check timed out. Your choices are still here.'});
      },12000);
      try {
        assertGeneration(generation);
        const value=await accountData<Result>({action:'food_adjustment_status',request_id:requestId,portions:draft},controller.signal);
        assertGeneration(generation);
        if(controller.signal.aborted)return;
        const proposal=value.proposal;
        if(value.request?.request_id!==requestId || value.request?.status!=='completed' ||
          !proposal || proposal.mealId!==meal.id || proposal.sourceRevision!==revision ||
          !matchesPortions(proposal,draft))throw Error('Wrong portion preview');
        setQuote({draft,proposal});
      } catch (cause) {
        if(!disposed && !controller.signal.aborted)setQuote({draft,error:cause instanceof AccountRequestError && cause.code==='meal_adjustment_source_changed'
          ? 'This meal changed. Reopen it to see the latest total.'
          : 'Couldn’t check the total. Your selections are still here.'});
      } finally {clearTimeout(timeout);}
    },160);
    return ()=>{disposed=true;clearTimeout(timer);clearTimeout(timeout);controller.abort();};
  },[draft,requestId,revision,meal.id,generation,retry]);
  const pending=draft.filter(item=>item.fraction===null).length;
  const before=meal.total?.calories, after=estimate?.total?.calories;
  const same=after!=null && before===after;
  return <div className="cc-meal-portion-review">
    <p>We’ll keep your note and adjust only the portions.</p>
    <div className="cc-portion-list">
      <button type="button" className="cc-text-button cc-portion-all" disabled={locked}
        onClick={()=>{setExpanded(null);onChange(rows.map(({id})=>({id,fraction:1})));}}>
        <CheckCheck size={16} aria-hidden="true"/>All listed items
      </button>
      {rows.map(({id,name},index)=>{
        const open=expanded===id;
        const selected=choices.find(([fraction])=>fraction===draft[index].fraction);
        const controls=groupId+'-'+index;
        return <div key={id} role="group" aria-label={name} className="cc-meal-portion-row">
          <div className="cc-portion-line">
            <strong>{name}{serving(meal.items?.find(item=>item.id===id))}</strong>
            <button type="button" disabled={locked} className="cc-portion-toggle"
              ref={node=>{if(node)toggle.current.set(id,node);else toggle.current.delete(id);}}
              aria-label={selected?.[2]??'Choose'} aria-expanded={open} aria-controls={open?controls:undefined}
              onClick={()=>setExpanded(open?null:id)}>
              {selected?.[1]??'Choose'} <ChevronDown size={15} aria-hidden="true"/>
            </button>
          </div>
          {open&&<div className="cc-meal-portion-options" id={controls}>
            {choices.map(([fraction,text,label])=><button type="button" key={fraction}
              disabled={locked} aria-label={label} aria-pressed={draft[index].fraction===fraction}
              onClick={()=>{
                setExpanded(null);
                if(draft[index].fraction!==fraction)onChange(draft.map(item=>item.id===id?{id,fraction}:item));
                toggle.current.get(id)?.focus({preventScroll:true});
              }}>{text}</button>)}
          </div>}
        </div>;
      })}
    </div>
    <div className="cc-meal-portion-total" role="status" aria-atomic="true">
      {!ready ? pending ? 'Choose the remaining portions.' : 'Choose at least one food you ate.'
        : current?.error ? current.error : after==null ? 'Checking total…'
        : <><span>{same?'Same estimate':before==null?'New estimate':'Saved '+kcal(before)}</span>
          <strong>{kcal(after)}</strong></>}
    </div>
    {current?.error && <button type="button" disabled={locked} className="cc-secondary"
      onClick={()=>{setQuote(undefined);setRetry(n=>n+1);}}>Check total again</button>}
    <button type="button" className="cc-primary" disabled={busy || !ready || !estimate}
      aria-label={verifying?'Check saved meal':'Save revised meal'}
      onClick={()=>{if(ready && estimate)onSave(draft,estimate);}}>
      {busy?'Checking…':verifying?'Check saved meal':'Save revised meal'}
    </button>
    <details className="cc-portion-more">
      <summary>More options</summary>
      {estimate&&<ul className="cc-meal-explanation-items">
        {estimate.items?.map(item=><li key={item.id}><span>{item.name}</span>
          <strong>{item.nutrition?.calories==null?'Unknown':kcal(item.nutrition.calories)}</strong></li>)}
        {(['protein_g','carbs_g','fat_g'] as const).map((key,i)=>{
          const value=estimate.total?.[key];
          return value==null?null:<li key={key}><span>{['Protein','Carbs','Fat'][i]}</span><strong>{value.toLocaleString()} g</strong></li>;
        })}
      </ul>}
      <div className="cc-meal-explanation-actions">
        {!verifying&&<button type="button" className="cc-secondary" disabled={busy} onClick={onEdit}>Edit explanation</button>}
        <button type="button" className="cc-text-button" disabled={busy} onClick={onCancel}>{verifying?'Close preview':'Discard preview'}</button>
      </div>
    </details>
  </div>;
}
