import type { FoodMeal } from './DashboardView';
import { choices, completePortions, type PortionChoice, type PortionDraft, type PortionRow } from './mealPortionReviewModel';

export function MealPortionReview({rows,items,selection,onChange,onReview,disabled}:{
  rows:PortionRow[]; items:FoodMeal['items']; selection?:PortionDraft[]; onChange:(draft:PortionDraft[])=>void;
  onReview:(portions:PortionChoice[])=>void; disabled:boolean;
}) {
  const draft=rows.map(({id,suggested})=>{
    const prior=selection?.find(item=>item.id===id);
    return {id,fraction:prior ? prior.fraction : suggested};
  });
  function amount(id:string) {
    const item=items?.find(original=>original.id===id);
    if(!item?.quantity || !Number.isFinite(item.quantity) || item.quantity<=0)return '';
    if(!item.unit || /^(?:pieces?|items?|each|count|units?)$/i.test(item.unit))
      return item.quantity===1 ? '' : ' × '+item.quantity.toLocaleString();
    return ' · '+item.quantity.toLocaleString()+' '+item.unit;
  }
  const unanswered=draft.filter(item=>item.fraction===null).length;
  const ready=completePortions(draft);
  return <div className="cc-meal-portion-review">
    <p>Already logged. We’ll count each food once using its saved estimate and keep your answer as a note.</p>
    <button type="button" className="cc-text-button" disabled={disabled}
      onClick={()=>onChange(rows.map(({id})=>({id,fraction:1})))}>All listed items</button>
    {rows.map(({id,name,calories},index)=><div key={id} role="group" aria-label={name} className="cc-meal-portion-row">
      <div><strong>{name}{amount(id)}</strong><span>{calories.toLocaleString()} kcal · full</span></div>
      <div className="cc-meal-portion-options">
        {choices.map(([fraction,text,label])=><button type="button" key={fraction}
          disabled={disabled} aria-label={label} aria-pressed={draft[index].fraction===fraction}
          onClick={()=>onChange(draft.map(item=>item.id===id?{id,fraction}:item))}>{text}</button>)}
      </div>
    </div>)}
    <div role="status">{!ready && (unanswered
      ? 'Choose a portion for each food.' : 'Select at least one food you ate.')}</div>
    <button type="button" className="cc-primary" disabled={disabled || !ready}
      onClick={()=>{if(ready)onReview(draft);}}>Review portions</button>
  </div>;
}
