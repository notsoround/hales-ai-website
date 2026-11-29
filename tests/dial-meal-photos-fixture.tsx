import { createRoot } from 'react-dom/client';
import { invalidateSession, restoreSession } from '../src/components/cupcake/accountSession';
import { notifyDataChanged } from '../src/components/cupcake/dataChanges';
import { writeLab } from '../src/components/cupcake/labsFlags';
import { DialScene } from '../src/components/cupcake/noir/DialScene';
import { useDialMealBackdrop } from '../src/components/cupcake/noir/useDialMealPhotos';
import type { NutritionHistory } from '../src/components/cupcake/nutritionModel';

if (!import.meta.env.DEV) throw Error('Synthetic test only');
type Props = { history: NutritionHistory | null; day: string; enabled: boolean };
function Probe({ history, day, enabled }: Props) {
  const backdrop = useDialMealBackdrop(history, day, enabled);
  return <><output>{JSON.stringify(backdrop.photos)}</output><DialScene tone="cal" {...backdrop}/></>;
}
const root = createRoot(document.querySelector('main')!);
const fixture = {
  render: (props: Props) => root.render(<Probe {...props} />),
  login: restoreSession,
  custom: (on: boolean) => writeLab('custom-meal-illustrations', on),
  illustrate: (on: boolean) => writeLab('meal-illustrations', on),
  changed: notifyDataChanged,
  logout: () => invalidateSession('Synthetic sign-out', false),
};
Object.assign(window, { fixture });
