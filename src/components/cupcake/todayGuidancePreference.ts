import { useSyncExternalStore } from 'react';
import { personalStorage } from './personalStorage';

const KEY='cupcake-today-guidance',EVENT='cupcake-today-guidance-changed';
/** Existing Today feedback stays on by default. This is an account/device display preference. */
export function readTodayGuidance(key=KEY){try{return personalStorage('localStorage').getItem(key)!=='off';}catch{return true;}}
export function writeTodayGuidance(on:boolean,key=KEY){
  try{personalStorage('localStorage').setItem(key,on?'on':'off');}catch{return false;}
  window.dispatchEvent(new Event(EVENT));return true;
}
const subscribe=(notify:()=>void)=>{window.addEventListener(EVENT,notify);window.addEventListener('storage',notify);return()=>{window.removeEventListener(EVENT,notify);window.removeEventListener('storage',notify);};};
export const useTodayGuidance=()=>useSyncExternalStore(subscribe,readTodayGuidance,()=>true);

const NEXT_STEP_KEY = 'cupcake-next-step-visible';
const readNextStep = () => readTodayGuidance(NEXT_STEP_KEY);
export const useNextStepVisible = () => useSyncExternalStore(subscribe, readNextStep, () => true);
export const writeNextStepVisible = (value: boolean) => writeTodayGuidance(value, NEXT_STEP_KEY);

const SIMPLE_TODAY_KEY = 'cupcake-simple-today';
// New layouts start compact. Preserve each account’s explicit choice.
const readSimpleToday = () => readTodayGuidance(SIMPLE_TODAY_KEY);
export const useSimpleToday = () => useSyncExternalStore(subscribe, readSimpleToday, () => true);
export const writeSimpleToday = (value: boolean) => writeTodayGuidance(value, SIMPLE_TODAY_KEY);

const SCORE_KEY = 'cupcake-today-commitment-score';
const readTodayScore = () => readTodayGuidance(SCORE_KEY);
export const useTodayScore = () => useSyncExternalStore(subscribe, readTodayScore, () => true);
export const writeTodayScore = (value: boolean) => writeTodayGuidance(value, SCORE_KEY);

const WEIGH_KEY = 'cupcake-morning-weigh-reminder';
const WEIGH_SEEN_KEY = 'cupcake-morning-weigh-done';
const readMorningWeighReminder = () => {
  try { return personalStorage('localStorage').getItem(WEIGH_KEY) === 'on'; }
  catch { return false; }
};
export const useMorningWeighReminder = () => useSyncExternalStore(subscribe, readMorningWeighReminder, () => false);
export const writeMorningWeighReminder = (value: boolean) => writeTodayGuidance(value, WEIGH_KEY);
export function readWeighReminderDismissal() {
  try { return personalStorage('localStorage').getItem(WEIGH_SEEN_KEY); }
  catch { return null; }
}
export function dismissWeighReminder(day: string) {
  try { personalStorage('localStorage').setItem(WEIGH_SEEN_KEY, day); }
  catch { /* The dashboard can still dismiss the reminder until it reloads. */ }
}

// These display choices never grant access to a source or change a Lab.
export type TodaySection = 'meals' | 'activity' | 'spending' | 'trends';
export function useTodaySection(section: TodaySection) {
  return useSyncExternalStore(subscribe, () => readTodayGuidance('cupcake-today-' + section), () => true);
}
export function writeTodaySection(section: TodaySection, visible: boolean) {
  return writeTodayGuidance(visible, 'cupcake-today-' + section);
}

const STEADY_KEY = 'cupcake-steady-meals';
const readSteady = () => readTodayGuidance(STEADY_KEY);
export const useSteadyMeals = () => useSyncExternalStore(subscribe, readSteady, () => true);
export const writeSteadyMeals = (on: boolean) => writeTodayGuidance(on, STEADY_KEY);
