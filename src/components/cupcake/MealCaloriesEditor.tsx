import { useRef, useState } from 'react';
import { accountData, AccountRequestError } from './accountSession';
import type { FoodMeal } from './DashboardView';

export function MealCaloriesEditor({meal, onSaved, onConflict}: {
  meal: FoodMeal; onSaved: (meal:FoodMeal)=>void; onConflict: ()=>void;
}) {
  const [editing,setEditing]=useState(false), [draft,setDraft]=useState('');
  const [expected,setExpected]=useState<number|null>(null), [error,setError]=useState('');
  const [busy,setBusy]=useState(false), sending=useRef(false);
  const current=meal.total?.calories ?? null;
  if (!editing) return <button type="button" className="cc-text-button" onClick={()=>{
    setExpected(current); setDraft(current==null ? '' : String(current)); setError(''); setEditing(true);
  }}>Edit calories</button>;

  async function save() {
    const calories=Number(draft);
    if (sending.current || !draft.trim() || !Number.isFinite(calories) || calories<0 || calories>20000) return;
    sending.current=true; setBusy(true); setError('');
    try {
      const result=await accountData<{meal:FoodMeal}>({action:'food_calories_correct',mealId:meal.id,calories,expectedCalories:expected});
      if(result.meal?.id!==meal.id || result.meal.total?.calories!==calories) throw Error();
      setEditing(false); onSaved(result.meal);
    } catch (cause) {
      if(cause instanceof AccountRequestError && cause.code==='meal_calories_changed'){
        setEditing(false); onConflict();
      } else setError('Couldn’t confirm this change. Try saving the same calories again.');
    } finally {sending.current=false;setBusy(false);}
  }
  return <form className="cc-manual-form" onSubmit={e=>{e.preventDefault();void save();}}>
    <label>Calories eaten (kcal)<input type="number" inputMode="decimal" min="0" max="20000" step="0.01" value={draft} onChange={e=>setDraft(e.target.value)} required disabled={busy}/></label>
    <div className="cc-suggestion-actions"><button className="cc-secondary" type="submit" disabled={busy}>{busy?'Saving…':'Save calories'}</button>
      <button className="cc-text-button" type="button" disabled={busy} onClick={()=>setEditing(false)}>Cancel</button></div>
    {error && <p role="alert">{error}</p>}
  </form>;
}
