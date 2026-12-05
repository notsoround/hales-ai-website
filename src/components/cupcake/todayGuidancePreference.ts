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
const readSimpleToday = () => {
  try { return personalStorage('localStorage').getItem(SIMPLE_TODAY_KEY) === 'on'; }
  catch { return false; }
};
export const useSimpleToday = () => useSyncExternalStore(subscribe, readSimpleToday, () => false);
export const writeSimpleToday = (value: boolean) => writeTodayGuidance(value, SIMPLE_TODAY_KEY);
