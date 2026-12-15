import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccountRequestError, accountData, sessionSnapshot } from './accountSession';
import { nutritionDay } from './nutritionModel';
import { matchesPersonalStorageKey, personalStorage } from './personalStorage';

const key = 'cupcake-score-widget-v1';
const validDevice = /^[0-9a-f]{64}$/;
export type ScoreShortcut = { device:string|null; dismiss:()=>void };
export type ScoreSnapshot = {day:string; points:number|null; provisional:boolean};

// A score link is only a request to view Today. The device fingerprint cannot grant access.
export function takeWidgetScoreLaunch() {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const params = url.searchParams;
  if (url.pathname !== '/cupcake/account' && url.pathname !== '/cupcake/account/') return null;
  const score = params.getAll('shortcut').includes('score');
  const fragment = url.hash;
  if (!score && !fragment.startsWith('#cw1.')) return null;
  const valid = score && params.get('assistant')==='cupcake' && params.get('tab')==='feed' &&
    Array.from(params).length===3;
  url.hash='';
  params.delete('shortcut');
  window.history.replaceState(window.history.state,'',url.pathname+url.search);
  if (!valid) return null;
  const device = fragment.startsWith('#cw1.') ? fragment.slice(5) : '';
  return {kind:'score' as const, device: validDevice.test(device) ? device : null};
}

function approved() {
  try {
    const value = personalStorage('localStorage').getItem(key);
    return value && validDevice.test(value) ? value : null;
  } catch { return null; }
}
function subscribe(callback:()=>void) {
  const storage = (event:StorageEvent) => { if (matchesPersonalStorageKey(event.key,key)) callback(); };
  window.addEventListener('storage',storage);
  window.addEventListener(key,callback);
  return () => { window.removeEventListener('storage',storage); window.removeEventListener(key,callback); };
}
export function useApprovedWidget() {
  return useSyncExternalStore(subscribe,approved,()=>null);
}

function remember(device:string|null) {
  const storage = personalStorage('localStorage');
  if (device) storage.setItem(key,device);
  else storage.removeItem(key);
  window.dispatchEvent(new Event(key));
}
const changed = (e:unknown) => e instanceof AccountRequestError && e.code==='widget_link_changed';
const reconnect = 'Link expired. Choose Connect score in Cupcake Widget to reconnect.';

async function request(action:'widget_score_link'|'widget_score_unlink'|'widget_score_publish', device:string, snapshot?:ScoreSnapshot) {
  const reply = await accountData<{ok:boolean}>({action,device,...snapshot});
  if (reply.ok!==true) throw Error('Unconfirmed widget response.');
}

// Run one write at a time so a late response cannot overwrite a newer value.
// Only the approved device hash is persisted, never the user's score or their readings.
let publishing = Promise.resolve();
// In-memory only. Navigating away from Today and back should not send the same value twice.
let receipt:{key:string; at:number}|undefined;
export function useWidgetScore(device:string|null, snapshot:ScoreSnapshot|null, refresh:()=>void) {
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const changing=useRef(false);
  const latestRefresh = useRef(refresh);
  latestRefresh.current=refresh;
  const generation=sessionSnapshot().generation;

  useEffect(()=>{
    if (!device) return;
    const wake = () => {
      if (document.hidden || navigator.onLine===false || approved()!==device) return;
      latestRefresh.current();
    };
    // A long-running foreground session needs a fresh reading before the two-hour expiry.
    const timer=window.setInterval(wake,60*60_000);
    document.addEventListener('visibilitychange',wake);
    window.addEventListener('online',wake);
    return ()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',wake);
      window.removeEventListener('online',wake);
    };
  },[device]);

  const day=snapshot?.day, points=snapshot?.points, provisional=snapshot?.provisional;
  useEffect(()=>{
    if (!device || !day || points===undefined || typeof provisional!=='boolean' || busy ||
        (points!==null && (!Number.isInteger(points) || points<0 || points>100))) return;
    const fingerprint=[generation,device,day,points,provisional].join('/');
    let current=true;
    const same=()=>current && sessionSnapshot().generation===generation && !changing.current && approved()===device;
    publishing=publishing.then(async()=>{
      if (!same() || document.hidden || navigator.onLine===false || nutritionDay()!==day) return;
      if (receipt?.key===fingerprint && Date.now()-receipt.at<55*60_000) return;
      await request('widget_score_publish',device,{day,points,provisional});
      if (same()) {
        receipt={key:fingerprint,at:Date.now()};
        setNotice('');
      }
    }).catch(error=>{
      if (!same()) return;
      if (changed(error)) {
        receipt=undefined;
        try { remember(null); } catch { /* The server has revoked this grant. */ }
        setNotice(reconnect);
      } else setNotice('Score sync paused. Open Today again to retry.');
    });
    return ()=>{ current=false; };
  },[device,day,points,provisional,busy,generation]);

  async function change(target:string, code?:string) {
    if (changing.current || document.hidden || sessionSnapshot().generation!==generation ||
        !validDevice.test(target) || approved()!==device) return;
    const link=code!==undefined;
    if (link && (device || code!==String(parseInt(target.slice(0,8),16)%1_000_000).padStart(6,'0'))) {
      setNotice('Check the six digits in Cupcake Widget.');
      return;
    }
    if (!link && target!==device) return;
    changing.current=true;
    setBusy(true);
    setNotice('');
    try {
      await request(link?'widget_score_link':'widget_score_unlink',target);
      if (sessionSnapshot().generation!==generation) return;
      receipt=undefined;
      try {
        if (link || approved()===target) remember(link?target:null);
      } catch {
        // A browser without writable storage cannot safely keep automatic sync enabled.
        if (link) await request('widget_score_unlink',target);
        setNotice('Couldn’t save the widget setting on this device.');
      }
    } catch(error) {
      if (sessionSnapshot().generation!==generation) return;
      if (changed(error)) {
        if (approved()===target) {
          try { remember(null); } catch { /* No active grant remains. */ }
        }
        setNotice(reconnect);
      } else setNotice(link?'Couldn’t confirm the link. Try again.':'Couldn’t confirm removal. Try again.');
    } finally {
      changing.current=false;
      setBusy(false);
    }
  }
  return {device, busy, notice, change};
}
