import { personalStorage } from './personalStorage';

const binding = 'cupcake-note-widget-v1';
const fresh = (at: number) => at <= Date.now() && Date.now()-at < 15_000;

function decode(text: string) {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g,'/')), c=>c.charCodeAt(0));
}

// AndroidKeyStore returns an ASN.1 sequence of two positive integers. WebCrypto takes r || s.
function signature(bytes: Uint8Array) {
  if (bytes[0]!==48 || bytes[1]!==bytes.length-2) throw Error('Invalid sequence');
  const raw=new Uint8Array(64);
  let at=2;
  for (const offset of [0,32]) {
    if (bytes[at++]!==2) throw Error('Invalid integer');
    const n=bytes[at++];
    if (!n || n>33 || at+n>bytes.length || bytes[at]>127 || (n===33 && bytes[at]!==0)) throw Error('Invalid length');
    raw.set(bytes.subarray(at+Math.max(0,n-32),at+n),offset+Math.max(0,32-n));
    at+=n;
  }
  if (at!==bytes.length) throw Error('Trailing bytes');
  return raw;
}

export type NoteTap = { at: number; key: string; code: string };

export function pairingTimeLeft(tap: NoteTap) {
  const age = Date.now() - tap.at;
  return age < 0 ? 0 : Math.max(0, 120_000 - age);
}

export async function checkWidgetProof(fragment: string):Promise<NoteTap|null> {
  try {
    if (!/^#cq1\.\d{13}\.[\w-]{22}\.[\w-]{122}\.[\w-]{88,96}$/.test(fragment)) return null;
    const token = fragment.slice(1, fragment.lastIndexOf('.'));
    const [,stamp,,key,encodedSignature]=fragment.split('.');
    const at=Number(stamp);
    if (!fresh(at)) return null;
    const bytes=decode(key);
    const publicKey=await crypto.subtle.importKey('spki',bytes,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    const valid=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,signature(decode(encodedSignature)),
      new TextEncoder().encode('cupcake:quick-note:'+token));
    if (!valid) return null;
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    const code=String(new DataView(hash).getUint32(0)%1_000_000).padStart(6,'0');
    return {at,key,code};
  } catch { return null; }
}

function paired(storage: Storage):{key:string;at:number}|null {
  try {
    const value=JSON.parse(storage.getItem(binding) || 'null');
    if (typeof value?.key==='string' && Number.isSafeInteger(value.at)) return value;
  } catch { /* A damaged preference does not grant access. */ }
  return null;
}

export function widgetLinked() {
  try { return !!paired(personalStorage('localStorage')); } catch { return false; }
}
export function forgetWidget() {
  try { personalStorage('localStorage').removeItem(binding); return true; } catch { return false; }
}

// Only a fresh gesture from the key explicitly linked to this browser and account can
// request speech recognition. A stale link, another tab replaying it, or any failure
// leaves the microphone off. Nothing in a widget link can start a paid conversation.
export async function consumeWidgetTap(tap:NoteTap, active:()=>boolean, code?:string): Promise<'manual'|'link'|'record'> {
  try {
    if (window.top!==window || !matchMedia('(display-mode: standalone)').matches || !navigator.locks) return 'manual';
    const storage=personalStorage('localStorage');
    return await navigator.locks.request(binding,()=>{
      if (!active() || document.hidden || !document.hasFocus()) return 'manual';
      const linked=paired(storage);
      if (linked?.key!==tap.key && code===undefined) return 'link';
      if (code!==undefined) {
        if (tap.code!==code || !pairingTimeLeft(tap) || (linked?.key===tap.key && linked.at>=tap.at)) return 'manual';
      } else if (!fresh(tap.at) || !linked || linked.at>=tap.at) return 'manual';
      storage.setItem(binding,JSON.stringify({key:tap.key,at:tap.at}));
      return 'record';
    });
  } catch { return 'manual'; }
}

export function accountShortcut(url: URL) {
  const q=url.searchParams;
  if (url.pathname!=='/cupcake/account' || q.get('assistant')!=='cupcake' ||
      [...q.keys()].some(key=>!['assistant','tab','shortcut'].includes(key)) ||
      ['assistant','tab','shortcut'].some(key=>q.getAll(key).length!==1)) return null;
  if (q.get('tab')==='talk' && q.get('shortcut')==='talk') return {kind:'talk' as const};
  if (q.get('tab')==='feed' && q.get('shortcut')==='note') return {kind:'note' as const,fragment:url.hash};
  return null;
}
