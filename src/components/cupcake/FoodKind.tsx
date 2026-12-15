import { Cookie, Utensils } from 'lucide-react';
import './food-kind.css';

export function FoodKind({ snack, change, disabled }: {snack:boolean; change:(snack:boolean)=>void; disabled?:boolean}) {
  return <div role="group" aria-label="Food type" className="cc-food-kind">
    <button type="button" aria-pressed={!snack} disabled={disabled} onClick={() => change(false)}>
      <Utensils size={15} aria-hidden="true"/>Meal
    </button>
    <button type="button" aria-pressed={snack} disabled={disabled} onClick={() => change(true)}>
      <Cookie size={16} aria-hidden="true"/>Snack
    </button>
  </div>;
}
