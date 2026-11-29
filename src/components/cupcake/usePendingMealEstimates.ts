import { useEffect } from 'react';
import { ACCOUNT_SESSIONS } from './accountMode';
import { accountData } from './accountSession';
import { notifyDataChanged } from './dataChanges';
import type { FoodHistoryMeal, NutritionHistory } from './nutritionModel';

/** Poll only meals saved with an unfinished estimate. A completed read refreshes both dials. */
export function usePendingMealEstimates(history: NutritionHistory | null) {
  const ids=JSON.stringify(history?.meals.filter(m=>m.nutritionEstimateStatus==='pending').map(m=>m.id) || []);
  useEffect(()=>{
    const pending: string[]=JSON.parse(ids);
    if (!ACCOUNT_SESSIONS || !pending.length) return;
    let timer=0, tries=0, index=0, busy=false;
    const controller=new AbortController();
    async function check() {
      if (document.hidden || busy || controller.signal.aborted) return;
      busy=true;
      const id=pending[index++ % pending.length];
      try {
        const {meal}=await accountData<{meal:FoodHistoryMeal}>({action:'food_get',mealId:id},controller.signal);
        if (!controller.signal.aborted && meal?.id===id && meal.nutritionEstimateStatus!=='pending') {
          notifyDataChanged('food');
          return;
        }
      } catch { /* A transient read leaves the meal pending. */ }
      finally {busy=false;}
      if (!controller.signal.aborted && !document.hidden && ++tries<Math.max(12,pending.length)) {
        timer=window.setTimeout(check,Math.min(30000,3000*tries));
      }
    }
    function resume() {
      window.clearTimeout(timer);
      if (!document.hidden) {tries=0; timer=window.setTimeout(check,750);}
    }
    timer=window.setTimeout(check,2500);
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    return ()=>{controller.abort();window.clearTimeout(timer);document.removeEventListener('visibilitychange',resume);window.removeEventListener('online',resume);};
  },[ids]);
}
