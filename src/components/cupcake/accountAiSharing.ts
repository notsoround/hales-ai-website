// Pilot-only contract. A new recipient, data category or purpose needs a new
// disclosure version. An invitation or phone permission never grants AI access.
export const AI_NOTICE_VERSION = 'cupcake-ai-sharing-2026-12-18-v1';
export const AI_FEATURES = {
  chat: {
    label: 'Chat and plans', provider: 'OpenRouter, OpenAI and Exa for confirmed web searches',
    details: 'To answer you, the service can receive messages, coach choices, current commitments, recent activity, meal and health records, spending, receipt details and relevant Library excerpts. A confirmed search can send the search query to Exa.',
  },
  voice: {
    label: 'Talk and voice setup', provider: 'Daily, Vapi, its speech services and xAI',
    details: 'Daily carries live audio. Vapi and its speech services process your voice. Conversation text, coach settings, recent health, meal, spending and receipt records, relevant Library excerpts and any goals or reviews you include can reach the AI coach. Cupcake can save call details, notes and transcripts.',
  },
  camera: {
    label: 'Camera during Talk', provider: 'OpenRouter, OpenAI, Vapi and xAI',
    details: 'While sharing is on, selected camera frames go to OpenRouter and OpenAI for description. Vapi and xAI can use the descriptions in the call. Check the background before sharing.',
  },
  meals: {
    label: 'Meal estimates and images', provider: 'OpenRouter and OpenAI',
    details: 'Food photos, meal descriptions, portions and corrections can be sent for nutrition estimates. Saving a meal with blank calories can request an estimate automatically. If illustrations are on, a meal description can also be sent to generate an image.',
  },
  receipts: {
    label: 'Read receipts', provider: 'OpenRouter and OpenAI',
    details: 'A selected receipt image, including any visible purchase and payment details, can be sent to extract the merchant, date, items and totals.',
  },
  recordings: {
    label: 'Transcripts and summaries', provider: 'OpenRouter and OpenAI',
    details: 'A selected saved recording can be sent for transcription and its text, title, internal document link and transcription details for a summary. You can save audio without asking for either.',
  },
  speech: {
    label: 'Browser dictation', provider: 'Your browser or device speech recognition service',
    details: 'The browser may send microphone audio to its speech service to turn your words into text. You can type instead.',
  },
} as const;

export type AiScope = keyof typeof AI_FEATURES;
export const scopes = Object.keys(AI_FEATURES) as AiScope[];
export const AI_BLOCKED = 'Sharing is off. Review AI sharing in Settings, then try again.';
type Grant = { token: string; expires: number; timer?: number; remembered?: boolean; choice?: string };
const TAB_MS = 4 * 3600000;

// This is only a local choice for the existing tab-mode disclosure. No
// server grant, session credential, audio or account content goes to disk.
// The lock changes on fresh sign-in, sign-out and password recovery.
const talkKey = (owner:string) => 'cupcake-account-v1:' + encodeURIComponent(owner) + ':talk-sharing-v1';
function savedTalk(owner:string): number | undefined {
  try {
    const raw = localStorage.getItem(talkKey(owner));
    if (!raw) return;
    const choice = JSON.parse(raw);
    const now = Date.now();
    if (choice?.notice === AI_NOTICE_VERSION && choice?.lock === localStorage.getItem('cupcake-account-lock-v1') &&
        Number.isSafeInteger(choice.started) && choice.started <= now && choice.expires === choice.started + TAB_MS &&
        choice.expires > now) return choice.expires;
  } catch { /* Disabled or corrupt storage never grants access. */ }
}
function forgetTalk(owner:string) {
  try { localStorage.removeItem(talkKey(owner)); } catch { /* Local access is revoked independently. */ }
}

// Only analysis of user-selected content is eligible. The choice ID is a
// local revision, never a server token. Bind it to this sign-in and notice.
const analysisScopes: AiScope[] = ['meals', 'receipts', 'recordings'];
const choiceKey = (owner:string, scope:AiScope) =>
  'cupcake-account-v1:' + encodeURIComponent(owner) + ':analysis-choice-v1:' + scope;
const lockKey = 'cupcake-account-lock-v1';
function savedChoice(owner:string, scope:AiScope): string | undefined {
  if (!analysisScopes.includes(scope)) return;
  try {
    const raw = localStorage.getItem(choiceKey(owner, scope));
    if (!raw) return;
    const choice = JSON.parse(raw);
    if (choice?.notice === AI_NOTICE_VERSION && choice?.scope === scope && choice?.owner === owner &&
        choice.lock === localStorage.getItem(lockKey) && typeof choice.revision === 'string' &&
        /^[0-9a-f-]{36}$/.test(choice.revision)) return choice.revision;
  } catch { /* No readable, current choice means no access. */ }
}

type Listener = () => void;

function scopeOf(route: string, body?: Record<string,unknown>): AiScope | null {
  switch (route) {
    case 'voice/start': return 'voice';
    case 'voice/scene': return 'camera';
    case 'food/photo/analyze': return 'meals';
    case 'recordings/transcribe':
    case 'recordings/transcription-retry': return 'recordings';
    case 'data': {
      switch (body?.action) {
        // Quick Tip can attach location, weather and recent history to an
        // operator-configured upstream. Require a verified recipient before use.
        case 'reset_start': throw Error('Quick Tip sharing is unavailable in this pilot.');
        case 'quick_chat_begin': return 'chat';
        case 'recording_summary_begin': return 'recordings';
        case 'receipt_read_start':
        case 'receipt_read_retry': return 'receipts';
        case 'food_description_estimate':
        case 'food_adjustment_preview':
        case 'food_photo_retry': return 'meals';
        default: return body?.autoApplyEstimate === true || body?.generateIllustration === true ? 'meals' : null;
      }
    }
    default: return null;
  }
}

export function makeAiSharing(mode: 'receipt'|'tab' = 'receipt') {
  const grants = new Map<AiScope, Grant>();
  const pending = new Map<AiScope,string>();
  const withdrawals = new Set<AiScope>();
  const listeners = new Set<Listener>();
  let owner: string | undefined;
  let prompt: AiScope | null = null;
  // Only the currently displayed receipt may continue directly from its
  // own affirmative disclosure. Settings grants never start a read.
  let receiptRead: (() => void) | undefined;
  let revision = 0;
  function publish() { revision++; listeners.forEach(listener => listener()); }
  function remove(scope: AiScope) {
    window.clearTimeout(grants.get(scope)?.timer);
    grants.delete(scope);
  }
  function allowed(scope:AiScope): boolean {
    const grant = grants.get(scope);
    return !!owner && !!grant && grant.expires > Date.now()
      && (!grant.choice || savedChoice(owner, scope) === grant.choice)
      && (!grant.remembered || savedTalk(owner) === grant.expires)
      && (scope !== 'camera' || allowedVoice());
  }
  function allowedVoice(): boolean { return allowed('voice'); }
  function allowLocal(scope: AiScope, token: string, expires: number, remembered = false, choice?:string) {
    remove(scope);
    const timer = choice ? undefined : window.setTimeout(() => {
      if (grants.get(scope)?.token !== token) return;
      remove(scope);
      if (scope === 'voice') remove('camera');
      publish();
    }, Math.max(0, expires - Date.now()));
    grants.set(scope,{token,expires,timer,remembered,choice});
  }
  function recheck() {
    let expired = false;
    for (const scope of grants.keys()) if (!allowed(scope)) { remove(scope); expired = true; }
    if (expired) publish();
  }
  // Only restore for a verified signed-in account. Restoring reuses the
  // original expiry and never starts a call or grants access to the camera.
  function resumeTalk() {
    if (mode !== 'tab' || !owner || grants.has('voice') || prompt) return;
    const expires = savedTalk(owner);
    if (expires) {
      allowLocal('voice', crypto.randomUUID(), expires, true);
      publish();
    }
  }
  function resumeChoices() {
    if (mode !== 'tab' || !owner) return;
    resumeTalk();
    for (const scope of analysisScopes) {
      if (prompt === scope || withdrawals.has(scope)) continue;
      const revision = savedChoice(owner, scope);
      if (!revision || grants.get(scope)?.choice === revision) continue;
      allowLocal(scope, crypto.randomUUID(), Infinity, false, revision);
      publish();
    }
  }
  function review(scope:AiScope, read?: () => void) {
    const requested = scope === 'camera' && !allowedVoice() ? 'voice' : scope;
    if (owner && !prompt && !withdrawals.has(scope) && !withdrawals.has(requested) && document.visibilityState === 'visible') {
      receiptRead = requested === 'receipts' ? read : undefined;
      prompt = requested;
      publish();
    }
  }
  function dismiss() {
    // A late acknowledgement must not override "Keep off", even if the user
    // has already reopened the same prompt.
    if (prompt) pending.delete(prompt);
    receiptRead = undefined;
    prompt = null; publish();
  }
  function granted(scope: AiScope) {
    const read = receiptRead;
    prompt = null;
    receiptRead = undefined;
    if (scope === 'receipts' && allowed(scope) && document.visibilityState === 'visible') read?.();
  }
  return {
    subscribe(listener:Listener) { listeners.add(listener); return () => {listeners.delete(listener);}; },
    snapshot: () => revision,
    hours: mode==='tab'?4:8,
    canRememberTalk: mode === 'tab',
    rememberedUntil() {
      const grant = grants.get('voice');
      return grant?.remembered && allowedVoice() ? grant.expires : undefined;
    },
    canRememberAnalysis: (scope:AiScope) => mode === 'tab' && analysisScopes.includes(scope),
    rememberedAnalysis: (scope:AiScope) => !!grants.get(scope)?.choice && allowed(scope),
    resumeTalk, resumeChoices, recheck,
    onStorage(event: StorageEvent) {
      if (mode !== 'tab' || !owner) return;
      const account = owner;
      const changed = analysisScopes.find(scope => event.key === choiceKey(account,scope));
      if (event.key !== null && event.key !== talkKey(account) && event.key !== lockKey && !changed) return;
      recheck();
      // Invalidate queued sends, even when this tab had a shorter grant.
      // Never accept another tab's decision for a displayed prompt.
      if (changed && event.newValue === null && grants.has(changed)) {
        remove(changed);
        publish();
      }
      if (changed && event.newValue !== null) resumeChoices();
      if (event.key === talkKey(account)) resumeTalk();
    },
    prompt: () => prompt,
    pending: (scope:AiScope) => pending.has(scope),
    withdrawalFailed: (scope:AiScope) => withdrawals.has(scope) && !pending.has(scope),
    allowed, dismiss, review: (scope: AiScope) => review(scope),
    reviewingReceipt: () => !!receiptRead,
    reviewReceipt(read: () => void) {
      review('receipts', read);
      return () => { if (receiptRead === read) dismiss(); };
    },
    reset(account?:string, restoring = false) {
      if (mode==='tab' && owner && owner!==account && !restoring) {
        if (grants.get('voice')?.remembered) forgetTalk(owner);
        for (const scope of analysisScopes) {
          try { localStorage.removeItem(choiceKey(owner, scope)); } catch { /* The session lock also rotates. */ }
        }
      }
      for (const scope of scopes) remove(scope);
      owner = account; prompt = null; receiptRead = undefined; pending.clear(); withdrawals.clear();
      publish();
    },
    check(scope:AiScope) {
      if (allowed(scope)) return true;
      review(scope);
      return false;
    },
    // Called directly before capture and transport, including any retry. A tab
    // decision is local to the current account. It never creates
    // a server credential or revokes an action already submitted.
    authorize(route:string, body:Record<string,unknown>|undefined, account?:string) {
      const scope = scopeOf(route,body);
      if (!scope) return undefined;
      if (!account || owner !== account) throw Error(AI_BLOCKED);
      if (!allowed(scope)) { review(scope); throw Error(AI_BLOCKED); }
      const token = grants.get(scope)!.token;
      return (): Record<string,string> => {
        if (owner !== account || !allowed(scope) || grants.get(scope)?.token !== token) throw Error(AI_BLOCKED);
        return mode === 'tab' ? {} : {'X-Cupcake-AI-Grant':token};
      };
    },
    async decide(scope:AiScope, grant:boolean, submit:(body:Record<string,unknown>)=>Promise<{sharing?:unknown}>, remember=false) {
      if (!owner || pending.has(scope) || (grant && (prompt !== scope || withdrawals.has(scope)))) throw Error(AI_BLOCKED);
      const id = crypto.randomUUID();
      const account = owner;
      if (mode==='tab') {
        if (grant && (document.visibilityState!=='visible' || (scope==='camera' && !allowedVoice()))) throw Error(AI_BLOCKED);
        if (grant) {
          const started = Date.now(), expires = started + TAB_MS;
          const timedTalk = scope === 'voice' && remember;
          let revision: string | undefined;
          if (analysisScopes.includes(scope) && remember) {
            revision = crypto.randomUUID();
            localStorage.setItem(choiceKey(account,scope), JSON.stringify({
              owner: account, scope, notice: AI_NOTICE_VERSION, lock: localStorage.getItem(lockKey), revision,
            }));
            if (savedChoice(account,scope) !== revision) {
              localStorage.removeItem(choiceKey(account,scope));
              throw Error(AI_BLOCKED);
            }
          }
          if (timedTalk) {
            localStorage.setItem(talkKey(account), JSON.stringify({notice: AI_NOTICE_VERSION,
              lock: localStorage.getItem('cupcake-account-lock-v1'), started, expires}));
            if (savedTalk(account) !== expires) { forgetTalk(account); throw Error(AI_BLOCKED); }
          }
          allowLocal(scope, id, revision ? Infinity : expires, timedTalk, revision);
          granted(scope);
        } else {
          const revokeChoice = analysisScopes.includes(scope) && (!!grants.get(scope)?.choice || !!savedChoice(account,scope) || withdrawals.has(scope));
          remove(scope);
          if (revokeChoice) {
            try {
              localStorage.removeItem(choiceKey(account,scope));
              withdrawals.delete(scope);
            } catch {
              withdrawals.add(scope);
              publish();
              throw Error(AI_BLOCKED);
            }
          }
          if (scope === 'voice') {
            forgetTalk(account);
            remove('camera');
            if (prompt==='camera') prompt=null;
          }
        }
        publish();
        return;
      }
      pending.set(scope,id);
      if (!grant) {
        withdrawals.add(scope);
        remove(scope);
        if (scope === 'voice') {
          remove('camera');
          // A camera approval in flight belonged to the previous Talk grant.
          if (prompt === 'camera') { pending.delete('camera'); prompt = null; }
        }
      }
      publish();
      try {
        const result = await submit({action:grant?'ai_sharing_grant':'ai_sharing_revoke',scope,
          notice_version:AI_NOTICE_VERSION,request_id:id});
        const value = result.sharing as Record<string,unknown>;
        if (!value || owner !== account || pending.get(scope) !== id || value.request_id !== id ||
          value.notice_version !== AI_NOTICE_VERSION || value.scope !== scope || value.allowed !== grant) throw Error(AI_BLOCKED);
        if (grant) {
          const expires = Number(value.expires_at) * 1000;
          if (prompt !== scope || typeof value.grant_token !== 'string' || !/^ai_[A-Za-z0-9_-]{43}$/.test(value.grant_token)
            || typeof value.expires_at !== 'number' || !Number.isFinite(expires) || expires <= Date.now()
            || expires > Date.now() + 8 * 3600000 || (scope === 'camera' && !allowedVoice())) throw Error(AI_BLOCKED);
          remove(scope);
          const timer = window.setTimeout(() => { remove(scope); if (scope==='voice') remove('camera'); publish(); },expires-Date.now());
          grants.set(scope,{token:value.grant_token,expires,timer});
          granted(scope);
        } else withdrawals.delete(scope);
      } finally {
        if (pending.get(scope) === id) {pending.delete(scope);publish();}
      }
    }
  };
}
