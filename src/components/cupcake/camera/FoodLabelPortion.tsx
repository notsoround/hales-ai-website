import { ScanLine } from 'lucide-react';
import type { LabelPortion } from '../accountMealPhotoHandoff';
import { FoodKind } from '../FoodKind';
import './food-label.css';

const portions: [LabelPortion, string][] = [
  ['half', '½ serving'], ['one', '1 serving'], ['two', '2 servings'], ['whole', 'Whole pack'],
];

export function FoodLabelPortion({ snack, change, disabled, submit }: {
  snack: boolean; change: (snack: boolean) => void; disabled: boolean; submit: (portion: LabelPortion) => void;
}) {
  return <section className="cc-food-label" aria-label="Food label">
    <strong role="status"><ScanLine size={19} aria-hidden="true"/>How much did you eat?</strong>
    <FoodKind snack={snack} change={change} disabled={disabled}/>
    <div className="cc-label-amounts" role="group" aria-label="Log the amount you ate">
      {portions.map(([id, text]) => <button key={id} type="button" className="cc-secondary" disabled={disabled}
        onClick={() => submit(id)}>{text}</button>)}
    </div>
  </section>;
}
