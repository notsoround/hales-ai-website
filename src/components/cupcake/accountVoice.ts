import { fieldKey } from './onboarding/interviewSession';
import { interviewQuestions } from './onboarding/interview';
import { encodeVoiceFrame } from './voiceCameraFrame';
import { accountVoice, AccountRequestError, assertGeneration, sessionSnapshot } from './accountSession';
import { personalStorage } from './personalStorage';
import { readVoicePostCall, readVoiceReviewSnapshot, type VoicePostCall, type VoiceReviewSnapshot } from './accountVoicePostCall';
export { AccountRequestError } from './accountSession';

type VoiceQuote = { signupCreditMicros?:number; audioFits?:boolean; intakeAvailable?: boolean; available: boolean; maxSeconds: number; reservedMicros: number; allowanceLimited?: true; startError?: string };
export type VoiceConfig = VoiceQuote & { intakeQuote?: Readonly<VoiceQuote> };
export type InterviewTurn = { role:'user'|'assistant'; text:string; id:string; sessionId:string };
// A deliberate tap can replay only the displayed question. Use the web
// transport's say command, with no model turn or persistent system message.
export function interviewControl(field: string, repeat: boolean) {
  if (!repeat || !fieldKey(field)) return;
  return JSON.stringify({
    type:'say', message:interviewQuestions[field],
    endCallAfterSpoken:false, interruptionsEnabled:true, interruptAssistantEnabled:false,
  });
}
export type LiveVoiceQuoteState =
  | { state: 'checking' }
  | { state: 'unavailable'; message: string }
  | { state: 'ready'; quote: Readonly<VoiceConfig> };
export type VoiceClockPeriod = Readonly<{start: string; end: string}>;
export type VoiceRecovery = { localOnly?: true; includeSetup?: true; purpose?: 'intake'; requestId: string; sessionId?: string };
export type VoiceMessage = { role: 'user'|'assistant'|'bot'; message: string; time?: unknown; secondsFromStart?: unknown; providerMessageOrdinal?: number; providerMessageId?: string };
export type VoiceResult = {
  source: 'vapi_authenticated_call_read'; evidenceType: 'speech-to-text estimate'; providerCallId: string;
  startedAt: string|null; endedAt: string|null; transcript: string|null; messages: VoiceMessage[];
  billing: 'held'|'provider-reported'; billingReport: Record<string, unknown>;
};
export type VoiceSession = {
  cameraFrameLimit?: number;
  cameraFramesRemaining?: number;
  cameraFrameReserveMicros?: number;
  purpose?: 'intake';
  intakeStep?: string;
  includedSetup?: true;
  sessionId: string; state: 'prepared'|'dispatching'|'live'|'ending'|'uncertain'|'ended'|'failed';
  expiresAt: number; maxSeconds: number; reason?: string; result?: VoiceResult;
  allowanceLimited?: true; reservedMicros?: number; signupCreditMicros?: number;
  callId?: string; webCallUrl?: string; createdAt?: number; documentId?: string;
  reviewSnapshot?: VoiceReviewSnapshot; postCall?: VoicePostCall;
};
const KEY = 'live-voice-v1';
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const states = new Set(['prepared','dispatching','live','ending','uncertain','ended','failed']);
const validSeconds = (v: unknown, allowanceLimited = false): v is number =>
  Number.isInteger(v) && Number(v) >= 10 && Number(v) <= (allowanceLimited ? 43200 : 180);
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const validHold = (v: unknown): v is number => positive(v) && Number.isSafeInteger(v);
// Only the server can offer the one-time hold. Validate the exact member
// reservation schedule so a corrupt quote cannot suggest a smaller daily share.
const SIGNUP_CREDIT = 750000;
function validSignupCredit(value: Record<string, unknown>) {
  const seconds = value.maxSeconds;
  return value.signupCreditMicros === SIGNUP_CREDIT && value.allowanceLimited === true
    && validSeconds(seconds, true) && seconds >= 225 && seconds <= 300
    && value.reservedMicros === Math.ceil(seconds * 200000 / 60);
}
const startErrors = new Set(['account_budget_exceeded','account_budget_unavailable','account_budget_reconciliation_required']);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const invalid = () => new AccountRequestError('The voice service returned an incomplete response. Check this conversation before starting another.', 'voice_invalid_response');
const bytes = (text: string) => new TextEncoder().encode(text).length;
const quoteGenerations = new WeakMap<Readonly<VoiceConfig>, number>();

export function voiceQuoteCanStart(quote: Readonly<VoiceConfig>): boolean {
  return quote.available === true && quote.audioFits !== false && !quote.startError
    && validSeconds(quote.maxSeconds, quote.allowanceLimited === true) && validHold(quote.reservedMicros);
}

export function voiceQuoteFitsDisplayed(quote: VoiceConfig, displayed: Readonly<VoiceConfig>): boolean {
  return voiceQuoteCanStart(quote) && (displayed.audioFits !== true || quote.audioFits === true) && displayed.allowanceLimited === quote.allowanceLimited
    && quote.signupCreditMicros === displayed.signupCreditMicros
    && quote.maxSeconds <= displayed.maxSeconds && quote.reservedMicros <= displayed.reservedMicros;
}

export function voiceQuoteBelongsTo(quote: Readonly<VoiceConfig>, generation: number): boolean {
  return quoteGenerations.get(quote) === generation;
}

function recovery(value: unknown): VoiceRecovery {
  if (!object(value) || Object.keys(value).some(k => k !== 'requestId' && k !== 'sessionId' && k !== 'purpose' && k !== 'includeSetup' && k !== 'localOnly')
    || (value.localOnly !== undefined && (value.localOnly !== true || value.sessionId !== undefined))
    || (value.includeSetup !== undefined && (value.includeSetup !== true || value.purpose !== undefined))
    || (value.purpose !== undefined && value.purpose !== 'intake')
    || typeof value.requestId !== 'string' || !UUID.test(value.requestId)
    || (value.sessionId !== undefined && (typeof value.sessionId !== 'string' || !UUID.test(value.sessionId)))) throw invalid();
  return { requestId: value.requestId, ...(value.includeSetup === true ? {includeSetup: true as const} : {}), ...(value.purpose === 'intake' ? {purpose: 'intake' as const} : {}), ...(value.sessionId ? { sessionId: value.sessionId as string } : {}), ...(value.localOnly ? {localOnly:true as const} : {}) };
}

function savedResult(value: unknown): VoiceResult {
  if (!object(value) || value.source !== 'vapi_authenticated_call_read' || value.evidenceType !== 'speech-to-text estimate'
    || typeof value.providerCallId !== 'string' || !UUID.test(value.providerCallId)
    || !['held','provider-reported'].includes(String(value.billing)) || !object(value.billingReport)
    || !(value.transcript === null || (typeof value.transcript === 'string' && bytes(value.transcript) <= 524288))
    || !Array.isArray(value.messages) || value.messages.length > 10000) throw invalid();
  for (const key of ['startedAt','endedAt']) if (!(value[key] === null || (typeof value[key] === 'string' && Number.isFinite(Date.parse(value[key] as string))))) throw invalid();
  let total = typeof value.transcript === 'string' ? bytes(value.transcript) : 0;
  const messages: VoiceMessage[] = value.messages.map(item => {
    if (!object(item) || !['user','assistant','bot'].includes(String(item.role)) || typeof item.message !== 'string') throw invalid();
    total += bytes(item.message); if (total > 1048576) throw invalid();
    if (item.providerMessageOrdinal !== undefined && (!Number.isSafeInteger(item.providerMessageOrdinal) || Number(item.providerMessageOrdinal) < 0)) throw invalid();
    if (item.providerMessageId !== undefined && (typeof item.providerMessageId !== 'string' || item.providerMessageId.length > 200)) throw invalid();
    return { role: item.role as VoiceMessage['role'], message: item.message,
      ...('time' in item ? {time:item.time} : {}), ...('secondsFromStart' in item ? {secondsFromStart:item.secondsFromStart} : {}),
      ...(item.providerMessageOrdinal === undefined ? {} : {providerMessageOrdinal:item.providerMessageOrdinal as number}),
      ...(item.providerMessageId === undefined ? {} : {providerMessageId:item.providerMessageId as string}) };
  });
  return {source:value.source,evidenceType:value.evidenceType,providerCallId:value.providerCallId,
    startedAt:value.startedAt as string|null,endedAt:value.endedAt as string|null,transcript:value.transcript as string|null,
    messages,billing:value.billing as VoiceResult['billing'],billingReport:value.billingReport};
}

export function validateVoiceSession(value: unknown, roomAllowed = false): VoiceSession {
  if (!object(value) || typeof value.sessionId !== 'string' || !UUID.test(value.sessionId)
    || !states.has(String(value.state)) || !positive(value.expiresAt) || !validSeconds(value.maxSeconds, value.allowanceLimited === true)
    || (value.allowanceLimited !== undefined && (value.allowanceLimited !== true || !validHold(value.reservedMicros)))
    || (value.reason !== undefined && (typeof value.reason !== 'string' || value.reason.length > 200))) throw invalid();
  const out: VoiceSession = {sessionId:value.sessionId,state:value.state as VoiceSession['state'],expiresAt:value.expiresAt,maxSeconds:value.maxSeconds};
  if (value.allowanceLimited === true) { out.allowanceLimited = true; out.reservedMicros = value.reservedMicros as number; }
  if (typeof value.cameraAvailable === 'boolean' && typeof value.cameraFrameLimit === 'number'
      && Number.isSafeInteger(value.cameraFrameLimit) && value.cameraFrameLimit > 0
      && (value.cameraAvailable || value.cameraFramesRemaining === 0)) {
    out.cameraFrameLimit = value.cameraFrameLimit;
    if (typeof value.cameraFramesRemaining === 'number' && Number.isSafeInteger(value.cameraFramesRemaining) &&
        value.cameraFramesRemaining >= 0 && value.cameraFramesRemaining <= value.cameraFrameLimit) out.cameraFramesRemaining = value.cameraFramesRemaining;
    if (validHold(value.cameraFrameReserveMicros)) out.cameraFrameReserveMicros = value.cameraFrameReserveMicros;
  }
  const reviewSnapshot = readVoiceReviewSnapshot(value.reviewSnapshot);
  if (reviewSnapshot) out.reviewSnapshot = reviewSnapshot;
  if (value.purpose === 'intake') out.purpose = 'intake';
  if (value.intakeStep !== undefined) {
    if (!out.purpose || typeof value.intakeStep !== 'string' || !fieldKey(value.intakeStep)) throw invalid();
    out.intakeStep=value.intakeStep;
    // Preserve the session ID for hangup even if the credit echo is invalid.
    // An absent or invalid echo cannot satisfy an approved credited start.
    if (validSignupCredit(value)) out.signupCreditMicros = SIGNUP_CREDIT;
  }
  if (value.includedSetup === true) out.includedSetup = true;
  if (value.reason !== undefined) out.reason = value.reason as string;
  if (value.createdAt !== undefined) {if (!positive(value.createdAt)) throw invalid();out.createdAt=value.createdAt;}
  if (value.documentId !== undefined) {if (typeof value.documentId !== 'string' || !/^doc_[a-f0-9]{32}$/.test(value.documentId)) throw invalid();out.documentId=value.documentId;}
  if (value.result !== undefined) {
    if (value.state !== 'ended') throw invalid();
    out.result=savedResult(value.result);
  }
  if (out.state === 'ended') {
    const postCall = readVoicePostCall(value.postCall);
    if (postCall) out.postCall = postCall;
  }
  if (value.webCallUrl !== undefined || value.callId !== undefined) {
    if (!roomAllowed || value.state !== 'live' || typeof value.webCallUrl !== 'string' || value.webCallUrl.length > 8192
      || typeof value.callId !== 'string' || !UUID.test(value.callId)) throw invalid();
    let room: URL; try {room=new URL(value.webCallUrl);} catch {throw invalid();}
    if (room.origin !== 'https://vapi.daily.co' || room.username || room.password || room.hash || !/^\/[A-Za-z0-9_-]+\/?$/.test(room.pathname)) throw invalid();
    out.webCallUrl=room.href;out.callId=value.callId;
  }
  return out;
}

const errors: Record<string,string> = {
  account_voice_not_ready: 'Live voice is not available right now. Your saved conversations remain available.',
  account_budget_exceeded: 'Your account’s AI allowance is used or reserved. Wait for the next allowance period before starting voice.',
  account_budget_unavailable: 'Your AI allowance could not be checked. No new conversation is confirmed.',
  account_budget_reconciliation_required: 'An earlier AI charge needs checking before another conversation can start.',
  voice_dispatch_uncertain: 'The connection result is uncertain. Check the saved request; starting it again automatically could create another charge.',
  voice_session_not_found: 'No conversation was found for this attempt. Check saved conversations before retrying.',
  voice_session_expired: 'This conversation reached its time limit. Check its final status and saved transcript.',
  voice_allowance_refresh_required: 'Refresh the app to see your current voice allowance before starting.',
  voice_active_session: 'A voice conversation is already active. Resume or end it before starting another.',
  voice_not_dispatched: 'This request was not sent to the voice provider. You can start a new conversation.',
  voice_invalid_response: 'The voice service returned an incomplete response. Check this conversation before starting another.',
};
export function voiceError(error: unknown) {
  if (error instanceof AccountRequestError) return errors[error.code] || error.message;
  return error instanceof Error ? error.message.replace(/(?:https?|wss?):\/\/\S+/gi, '[connection address withheld]').slice(0,400)
    : 'The voice request could not be confirmed. Check its status before starting another.';
}

/** One account and one durable request binding. Room credentials stay in memory only. */
export class AccountVoiceClient {
  private snapshot = sessionSnapshot();
  private storage = personalStorage('localStorage');
  private disposed = false;
  private terminal = new Set<string>();
  get identity() { this.assert(); return this.snapshot.identity!; }
  assert() {
    assertGeneration(this.snapshot.generation);
    if (this.disposed) throw new DOMException('Voice view closed.', 'AbortError');
    if (!this.snapshot.identity) throw Error('Sign in before opening voice.');
    return this.snapshot.identity.account_id;
  }
  dispose() { this.disposed = true; }
  private async request(route: 'config'|'list'|'start'|'recover'|'status'|'end'|'scene', body: Record<string,unknown>, signal?: AbortSignal) {
    this.assert(); const value = await accountVoice<unknown>(route,body,this.snapshot,signal);this.assert();return value;
  }
  readRecovery(): VoiceRecovery|null {
    this.assert();
    try {const raw=this.storage.getItem(KEY);return raw === null ? null : recovery(JSON.parse(raw));}
    catch {throw new AccountRequestError('Voice recovery could not be read on this browser. Keep this tab open and check saved conversations before starting another call.', 'voice_recovery_unavailable');}
  }
  // Prepared IDs must survive a denied prompt for retry, but only potentially
  // dispatched requests can have a server session. Legacy IDs remain recoverable.
  readPending(): VoiceRecovery|null {
    const held = this.readRecovery();
    return held?.localOnly ? null : held;
  }
  private save(value: VoiceRecovery) {
    this.assert();
    try {this.storage.setItem(KEY,JSON.stringify(value));if (JSON.stringify(this.readRecovery()) !== JSON.stringify(value)) throw Error();}
    catch {throw new AccountRequestError('This browser cannot save voice recovery. Enable local storage before starting a conversation.', 'voice_recovery_unavailable');}
  }
  prepare(purpose?: 'intake', includeSetup = false, missing = false): VoiceRecovery {
    const held = this.readRecovery();
    if (held && held.purpose === purpose && (held.includeSetup === true) === includeSetup) return held;
    if (held && !held.localOnly && (held.sessionId || !missing)) {
      throw new AccountRequestError('Check the previous voice request before changing its setup options.', 'voice_request_purpose_conflict');
    }
    const value = { requestId: crypto.randomUUID(), ...(includeSetup ? {includeSetup: true as const} : {}), ...(purpose ? { purpose } : {}), localOnly:true as const };
    this.save(value);
    return value;
  }
  clearRecovery(sessionId?: string) {
    const held=this.readRecovery();if (!held) return;
    if (!held.sessionId || (sessionId !== undefined && sessionId !== held.sessionId) || !this.terminal.has(held.sessionId)) throw Error('Check the final voice status before starting another conversation.');
    this.storage.removeItem(KEY);
  }
  private accept(value: unknown, roomAllowed=false, requestId?: string) {
    const session=validateVoiceSession(value,roomAllowed);
    if (session.state==='ended' || (session.state==='failed' && session.reason==='voice_not_dispatched')) this.terminal.add(session.sessionId);
    if (requestId) {
      const held=this.readRecovery();
      if (!held || held.requestId!==requestId || (held.sessionId && held.sessionId!==session.sessionId)) throw invalid();
      this.save({...held,sessionId:session.sessionId});
    }
    return session;
  }
  async describeScene(sessionId: string, jpeg: Blob, signal: AbortSignal): Promise<string> {
    this.assert();
    if (!UUID.test(sessionId)) throw invalid();
    const image = await encodeVoiceFrame(jpeg, signal);
    const result = await this.request('scene', {session_id:sessionId, request_id:crypto.randomUUID(), image_base64:image}, signal);
    signal.throwIfAborted();
    if (!object(result) || result.sessionId !== sessionId || typeof result.observation !== 'string' ||
        !result.observation.trim() || bytes(result.observation) > 2400) throw invalid();
    return result.observation.trim();
  }
  private parseQuote(value: unknown, guided = false): VoiceConfig {
    if (!object(value) || typeof value.available !== 'boolean'
      || (value.allowanceLimited !== undefined && value.allowanceLimited !== true)) throw invalid();
    const credited = guided && value.signupCreditMicros !== undefined;
    if (credited && (!validSignupCredit(value) || value.startError !== undefined)) throw invalid();
    const hasFit = value.audioFits !== undefined;
    if (hasFit && (typeof value.audioFits !== 'boolean' || value.allowanceLimited || value.startError !== undefined)) throw invalid();
    if (value.audioFits === false
      ? typeof value.audioError !== 'string' || !startErrors.has(value.audioError)
      : value.audioError !== undefined) throw invalid();
    if (value.startError !== undefined) {
      if (value.allowanceLimited !== true || typeof value.startError !== 'string' || !startErrors.has(value.startError)
        || value.maxSeconds !== 0 || value.reservedMicros !== 0) throw invalid();
      return {available:value.available, allowanceLimited:true, intakeAvailable:value.intakeAvailable === true, maxSeconds:0, reservedMicros:0, startError:value.startError};
    }
    if (!validSeconds(value.maxSeconds, value.allowanceLimited === true) || !validHold(value.reservedMicros)) throw invalid();
    const quote = Object.freeze({available:value.available,intakeAvailable:value.intakeAvailable === true,maxSeconds:value.maxSeconds,reservedMicros:value.reservedMicros,
      ...(credited ? {signupCreditMicros:SIGNUP_CREDIT} : {}),
      ...(value.audioFits === false ? {audioFits:false, startError:value.audioError as string}
        : value.audioFits === true ? {audioFits:true} : {}),
      ...(value.allowanceLimited === true ? {allowanceLimited:true as const} : {})});
    quoteGenerations.set(quote, this.snapshot.generation);
    return quote;
  }
  async config(signal?: AbortSignal): Promise<VoiceConfig> {
    const value=await this.request('config',{},signal);
    const base = this.parseQuote(value);
    if (!object(value) || value.intakeQuote === undefined || !base.available || !base.intakeAvailable) return base;
    let intakeQuote: VoiceQuote | undefined;
    try {
      const candidate = this.parseQuote(value.intakeQuote, true);
      if (candidate.available && candidate.intakeAvailable && candidate.allowanceLimited && candidate.maxSeconds <= 300) intakeQuote = candidate;
    } catch { /* Bad interview terms block intake without blocking ordinary Talk. */ }
    const config = Object.freeze(intakeQuote ? {...base, intakeQuote} : {...base, intakeAvailable:false});
    quoteGenerations.set(config, this.snapshot.generation);
    return config;
  }
  async list(): Promise<VoiceSession[]> {
    const value=await this.request('list',{});
    if (!object(value) || !Array.isArray(value.sessions) || value.sessions.length>25) throw invalid();
    const sessions=value.sessions.map(item=>this.accept(item));
    if (sessions.some(s=>s.state!=='ended') || new Set(sessions.map(s=>s.sessionId)).size!==sessions.length) throw invalid();
    return sessions;
  }
  async start(requestId: string, maxHoldMicros?: number, clockPeriod?: VoiceClockPeriod, intakeStep?: string) {
    const held=this.readRecovery();if (!held || held.requestId!==requestId || !UUID.test(requestId)) throw invalid();
    if (intakeStep !== undefined && (held.purpose !== 'intake' || !fieldKey(intakeStep) || !validHold(maxHoldMicros))) throw invalid();
    // Mark before sending, so even a lost response recovers the same attempt.
    if (held.localOnly) { delete held.localOnly; this.save(held); }
    return this.accept(await this.request('start',{request_id:requestId,
      ...(intakeStep ? {intakeStep} : {}),
      ...(clockPeriod && !held.purpose && !held.includeSetup ? {clockPeriod:{start:clockPeriod.start,end:clockPeriod.end}} : {}),
      ...(held.purpose ? {purpose:held.purpose} : {}),
      ...(held.includeSetup ? {includeSetup:true} : {}),
      ...(maxHoldMicros !== undefined ? {max_hold_micros:maxHoldMicros} : {})}),true,requestId);
  }
  async recover(requestId: string) {
    if (!UUID.test(requestId)) throw invalid();
    return this.accept(await this.request('recover',{request_id:requestId}),true,requestId);
  }
  async status(sessionId: string) {
    if (!UUID.test(sessionId)) throw invalid();
    return this.accept(await this.request('status',{session_id:sessionId}));
  }
  async end(sessionId: string) {
    if (!UUID.test(sessionId)) throw invalid();
    return this.accept(await this.request('end',{session_id:sessionId}));
  }
  endOnPageHide(sessionId: string) {
    try {
      const owner=this.assert();if (!UUID.test(sessionId)) return;
      void fetch('https://automate.hales.ai/api/account/voice/end', {method:'POST',credentials:'include',cache:'no-store',keepalive:true,
        headers:{'Content-Type':'application/json','X-Cupcake-Request':'account','X-Cupcake-Account-Context':owner},
        body:JSON.stringify({session_id:sessionId})}).catch(()=>{});
    } catch { /* Independent server cleanup and provider duration survive a closed or switched tab. */ }
  }
}
