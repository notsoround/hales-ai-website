import { useEffect, useRef } from 'react';
import { invalidateAccountReads, invalidateNutritionReads } from './accountSession';

/** Screens that show account data listen here, so a change confirmed elsewhere (for example a
 *  suggestion saved from the assistant chat) shows up straight away without a page reload. */
export type DataArea = 'steps' | 'food' | 'food-refresh' | 'exercise' | 'weight' | 'plan' | 'outcome' | 'workout-plan' | 'purchase' | 'glucose' | 'call-review' | 'diary';
const EVENT = 'cupcake-account-data-changed';
// A confirmed edit invalidates the pre-edit snapshot, even when the meal screens
// are unmounted. A read retry or reconnect must keep that evidence available.
export { nutritionRevision } from './accountSession';
export function subscribeDataChanges(listener: (event: Event) => void) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
// Match the read sets used by the account screens. Invalidate before listeners
// run so the first refresh after a save cannot join a pre-save request.
const affectedReads: Partial<Record<DataArea, readonly string[]>> = {
  steps: ['steps_list','clock_steps_get','clock_period','daily_recap'],
  exercise: ['steps_list','clock_steps_get','exercise_list','clock_period','daily_recap','feed_get','diary_day','personal_snapshot','notifications_summary'],
  weight: ['weight_list','weight_get','body_headline_get','clock_period','daily_recap','feed_get','personal_snapshot','notifications_summary'],
  'call-review': ['missed_call_review_list','notifications_summary'],
  outcome: ['outcome_list','outcome_get','clock_period','feed_get','diary_day','notifications_summary'],
  food: ['food_review_list','feed_get','diary_day','daily_recap','receipt_meal_choices','personal_snapshot','notifications_summary'],
  plan: ['clock_period','daily_recap','personal_snapshot'],
  glucose: ['glucose_manual_list','health_observation_get','feed_get','diary_day','personal_snapshot'],
  diary: ['diary_day'],
  purchase: ['spending_summary','cash_receipt_review_list','cash_purchase_list','bank_purchase_list','bank_purchase_get',
    'receipt_list','receipt_get','receipt_match_candidates','reconcile_list','clock_period','feed_get','notifications_summary'],
};
export function notifyDataChanged(area: DataArea) {
  const actions = affectedReads[area];
  if (actions) invalidateAccountReads(actions);
  if (area === 'food' || area === 'plan') {
    invalidateNutritionReads();
  }
  window.dispatchEvent(new CustomEvent<DataArea>(EVENT, { detail: area }));
}
export const MEAL_LOGGED_EVENT = 'cupcake-account-meal-logged';
/** Only a confirmed new meal can offer a next step while the owner is in Food. */
export function notifyMealLogged(mealId: string) {
  window.dispatchEvent(new CustomEvent<string>(MEAL_LOGGED_EVENT, { detail: mealId }));
  notifyDataChanged('food');
}
/** Everything may be stale (the connection came back, or the app was reopened after a while): each listener reloads once. */
export function notifyAllDataChanged() {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: '*' }));
}
/** Call `reload` whenever one of `areas` changes. The latest callback is always used. */
export function useDataChanged(areas: readonly DataArea[], reload: () => void) {
  const latest = useRef(reload); latest.current = reload;
  const key = areas.join(' ');
  useEffect(() => {
    const wanted = new Set(key.split(' '));
    const listener = (event: Event) => { const area = (event as CustomEvent<string>).detail; if (area === '*' || wanted.has(area)) latest.current(); };
    return subscribeDataChanges(listener);
  }, [key]);
}
