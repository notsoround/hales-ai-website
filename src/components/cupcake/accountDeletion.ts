import { ACCOUNT_SESSIONS, MEMBER_PRIVACY } from './accountMode';
import { assertGeneration, invalidateSession, SESSION_EVENT, sessionSnapshot } from './accountSession';

export const DELETION_ENABLED = MEMBER_PRIVACY || (ACCOUNT_SESSIONS && import.meta.env.VITE_CUPCAKE_ACCOUNT_DELETION === 'true');
export const DELETE_PHRASE = 'DELETE MY ACCOUNT AND DATA';
const SCOPE = 'account-delete-request-2026-11-07-v1';
const PREFIX = 'cupcake-account-deletion-v1:';
const LATEST = PREFIX + 'latest';
const WEEK = 7 * 86400;
const fields = ['effect', 'progress', 'retention', 'before', 'irreversible', 'receipt', 'availability', 'timeline', 'completion_notice'] as const;
export type Intent = { owner: string; request_id: string; receipt_token: string; expires: number };
export type Receipt = { request_id: string; state: 'prepared'|'requested'|'erasing'|'needs_attention'|'completed';
  access_closed: boolean; confirmed_at: number | null; data_erased: false; deletion_completed: false;
  scope_version: typeof SCOPE; prepare_expires_at: number; receipt_expires_at: number };
export class MissingDeletionReceipt extends Error {}
export type Review = { receipt: Receipt; disclosure?: string[] };

const key = (owner: string) => PREFIX + encodeURIComponent(owner);
const now = () => Date.now() / 1000;
const invalid = 'Cupcake could not verify this deletion request. Check the receipt before trying again.';

function valid(v: Intent) {
  return v && typeof v.owner === 'string' && v.owner && v.owner.length <= 128
    && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v.request_id)
    && /^cd_[A-Za-z0-9_-]{43}$/.test(v.receipt_token) && Number.isFinite(v.expires);
}

// Only this device holds the receipt capability. Never put it in a link or export.
export function readDeletion(owner?: string): Intent | null {
  if (!DELETION_ENABLED) return null;
  try {
    const location = owner ? key(owner) : localStorage.getItem(LATEST);
    if (!location?.startsWith(PREFIX) || location === LATEST) return null;
    const intent: Intent = JSON.parse(localStorage.getItem(location) || 'null');
    if (!valid(intent) || key(intent.owner) !== location || (owner && intent.owner !== owner)) return null;
    if (intent.expires > now()) return intent;
    localStorage.removeItem(location);
    if (localStorage.getItem(LATEST) === location) localStorage.removeItem(LATEST);
  } catch { /* A missing or unreadable receipt proves nothing. */ }
  return null;
}

function persist(intent: Intent) {
  try {
    const location = key(intent.owner);
    const value = JSON.stringify(intent);
    localStorage.setItem(location, value);
    localStorage.setItem(LATEST, location);
    if (localStorage.getItem(location) !== value || localStorage.getItem(LATEST) !== location) throw Error();
  } catch { throw Error('Cupcake could not save a private receipt. Allow browser storage and check your previous request before continuing.'); }
}

export function newDeletion(owner: string): Intent {
  if (!DELETION_ENABLED || !owner || owner !== sessionSnapshot().identity?.account_id) throw Error(invalid);
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const intent = { owner, request_id: crypto.randomUUID(), receipt_token: 'cd_' + token, expires: now() + WEEK };
  persist(intent);
  return intent;
}

export async function deletionRequest(route: 'prepare'|'confirm'|'status', intent: Intent,
  credentials?: {current_password: string; confirmation: string}): Promise<Review> {
  const snapshot = sessionSnapshot(), owner = snapshot.identity?.account_id;
  if (!DELETION_ENABLED || !valid(intent) || intent.expires <= now() ||
    (owner ? owner !== intent.owner : route !== 'status')) throw Error(invalid);
  if (route === 'confirm' && (!credentials?.current_password || credentials.confirmation !== DELETE_PHRASE))
    throw Error('Review the request and enter your current password to continue.');
  const saved = readDeletion(intent.owner);
  if (saved?.receipt_token !== intent.receipt_token || saved.request_id !== intent.request_id) throw Error(invalid);
  const controller = new AbortController(), abort = () => controller.abort();
  const timeout = window.setTimeout(abort, 30000);
  window.addEventListener(SESSION_EVENT, abort);
  try {
    const response = await fetch('https://automate.hales.ai/api/account/privacy/delete/' + route, {
      method:'POST', credentials:owner?'include':'omit', cache:'no-store', redirect:'error', signal:controller.signal,
      headers:{'Content-Type':'application/json','X-Cupcake-Request':'account',...(owner?{'X-Cupcake-Account-Context':owner}:{})},
      body:JSON.stringify({request_id:intent.request_id,receipt_token:intent.receipt_token,
        ...(route==='status'?{}:{scope_version:SCOPE}),...(route==='confirm'?credentials:{})}),
    });
    const result = await response.json().catch(()=>null);
    assertGeneration(snapshot.generation);
    if ((response.status === 401 && route !== 'status') || ['account_context_changed','deletion_account_changed'].includes(result?.error)) {
      invalidateSession('Your session changed. Check the private deletion receipt saved on this device.');
      throw Error(invalid);
    }
    if (!response.ok || result?.ok !== true) {
      if (response.status === 429) throw Error('Please wait before checking this request again.');
      if (result?.error === 'deletion_password_incorrect') throw Error('Your password was not accepted. Check the receipt before trying again.');
      if (result?.error === 'account_deletion_not_ready') throw Error('Deletion requests are unavailable. See deletion help for other options.');
      if (response.status === 404 && result?.error === 'deletion_receipt_not_found')
        throw new MissingDeletionReceipt('This receipt is unavailable or expired. Contact privacy help to check your request.');
      throw Error(invalid);
    }
    if (route === 'status' ? 'identity' in result || 'data' in result :
        result.identity?.account_id !== owner || typeof result.identity?.name !== 'string' || typeof result.identity?.email !== 'string') {
      throw Error(invalid);
    }
    const receipt: Receipt = result.deletion;
    if (!receipt || receipt.request_id !== intent.request_id || receipt.scope_version !== SCOPE ||
        !['prepared','requested','erasing','needs_attention','completed'].includes(receipt.state) ||
        receipt.data_erased !== false || receipt.deletion_completed !== false ||
        typeof receipt.access_closed !== 'boolean' || !Number.isFinite(receipt.prepare_expires_at) ||
        !Number.isFinite(receipt.receipt_expires_at) || receipt.receipt_expires_at <= now() ||
        receipt.receipt_expires_at > now() + WEEK + 300 || receipt.receipt_expires_at <= receipt.prepare_expires_at ||
        (receipt.state === 'prepared' ? receipt.confirmed_at !== null || route === 'confirm' :
          !receipt.access_closed || !Number.isFinite(receipt.confirmed_at))) throw Error(invalid);
    let disclosure: string[] | undefined;
    if (route === 'prepare') {
      const text = result.disclosure;
      if (receipt.state !== 'prepared' || receipt.access_closed || receipt.prepare_expires_at <= now() ||
          text?.version !== SCOPE || fields.some(field => typeof text[field] !== 'string' || !text[field].trim()
          || text[field].length > 2000 || /source only|no retention expiry has been approved|not activated/i.test(text[field]))) throw Error(invalid);
      disclosure = fields.map(field => text[field]);
    }
    if (readDeletion(intent.owner)?.request_id !== intent.request_id) throw Error(invalid);
    if (owner) persist({...intent,expires:receipt.receipt_expires_at});
    return {receipt,disclosure};
  } finally {
    window.clearTimeout(timeout);
    window.removeEventListener(SESSION_EVENT,abort);
  }
}
