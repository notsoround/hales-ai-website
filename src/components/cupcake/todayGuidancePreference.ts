import { useSyncExternalStore } from 'react';
import { personalStorage } from './personalStorage';

const KEY='cupcake-today-guidance',EVENT='cupcake-today-guidance-changed';
/** Existing Today feedback stays on by default. This is an account/device display preference. */
export function readTodayGuidance(){try{return personalStorage('localStorage').getItem(KEY)!=='off';}catch{return true;}}
export function writeTodayGuidance(on:boolean){
  try{personalStorage('localStorage').setItem(KEY,on?'on':'off');}catch{return false;}
  window.dispatchEvent(new Event(EVENT));return true;
}
const subscribe=(notify:()=>void)=>{window.addEventListener(EVENT,notify);window.addEventListener('storage',notify);return()=>{window.removeEventListener(EVENT,notify);window.removeEventListener('storage',notify);};};
export const useTodayGuidance=()=>useSyncExternalStore(subscribe,readTodayGuidance,()=>true);
