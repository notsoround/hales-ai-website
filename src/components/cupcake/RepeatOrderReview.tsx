import { useEffect, useState } from 'react';
import { accountData, sessionSnapshot } from './accountSession';
import { dayLabel, type FoodHistoryMeal } from './nutritionModel';
import { repeatOrders, type OrderReceipt, type RepeatChoice } from './repeatOrder';
import './repeat-order.css';

type Props = {
  text: string; day: string; generation: number; savedId?: string;
  choose: (item: RepeatChoice) => void;
};

// One read per review, even while the owner edits the transcript. The raw
// receipt and meal responses stay in this component and never go to the estimator.
export function RepeatOrderReview({text,day,generation,savedId,choose}:Props) {
  const [history,setHistory]=useState<{receipts:OrderReceipt[];meals:FoodHistoryMeal[];incomplete:boolean}>();
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const timeout=window.setTimeout(()=>controller.abort(),8000);
    let live=true;
    void Promise.allSettled([
      accountData<{receipts:OrderReceipt[]}>({action:'receipt_list'},signal),
      accountData<{meals:FoodHistoryMeal[]}>({action:'food_history',limit:200},signal),
    ]).then(([r,m])=>{
      window.clearTimeout(timeout);
      if (!live || sessionSnapshot().generation!==generation) return;
      const receipts=r.status==='fulfilled' && Array.isArray(r.value?.receipts) ? r.value.receipts : null;
      const meals=m.status==='fulfilled' && Array.isArray(m.value?.meals) ? m.value.meals : null;
      setHistory({receipts:receipts??[],meals:meals??[],incomplete:!receipts||!meals});
    });
    return ()=>{live=false;controller.abort();window.clearTimeout(timeout);};
  },[generation]);
  if (!history) return <p role="status">Checking your past meals and receipts…</p>;
  const result=repeatOrders(text,day,history.receipts,history.meals,savedId);
  return <div className="cc-repeat-order" role="group" aria-label="Past orders">
    {history.incomplete && <p role="status">Some history couldn’t load.</p>}
    {!savedId && result.sameDay && <p role="alert">A similar meal is already in Cupcake Food for this day. If it’s the same meal, open it and tap Add a meal note.</p>}
    {result.choices.length ? <>
      <p>{result.sameDay && !savedId ? 'For a separate meal, what did you eat?' : 'Which order did you eat?'}</p>
      {result.choices.map(item=><button key={item.description} type="button" onClick={()=>{
        if (sessionSnapshot().generation===generation) choose(item);
      }}>
        <span>{item.source} · {dayLabel(item.day)}{!savedId && item.total ? ' · '+item.total.calories+' kcal' : ''}</span>
        {item.description}
      </button>)}
      <small>Pick one to review the items and portions. You can edit them before saving.</small>
    </> : <p role="status">I couldn’t match that order. {savedId?'List what you ate below.':'Replace the note with what you ate, or choose Note to keep your words.'}</p>}
  </div>;
}
