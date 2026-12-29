/* eslint-disable react-refresh/only-export-components -- Local synthetic acceptance fixture. */
import { StrictMode, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import AccountLiveVoice from '../src/components/cupcake/AccountLiveVoice';
import CupcakeStudio from '../src/components/cupcake/CupcakeStudio';
import { invalidateSession, restoreSession, sessionSnapshot, subscribeSession } from '../src/components/cupcake/accountSession';
import { createVoiceStartIntent, type VoiceStartIntent } from '../src/components/cupcake/accountVoiceStartIntent';
import { personalStorage, personalNamespace } from '../src/components/cupcake/personalStorage';
import { ACCOUNT_SESSIONS, aiSharing } from '../src/components/cupcake/accountMode';
import { AccountAiReview } from '../src/components/cupcake/AccountAiControls';
import { blank } from '../src/components/cupcake/onboarding/model';
import type { Intake } from '../src/components/cupcake/useAccountIntake';
import type { InterviewTurn, LiveVoiceQuoteState, VoiceConfig, VoiceMessage, VoiceSession } from '../src/components/cupcake/accountVoice';
import type { CallReviewActivity, VoicePostCall } from '../src/components/cupcake/accountVoicePostCall';
import '../src/index.css';
import '../src/components/cupcake/assistant-appearance.css';
import '../src/components/cupcake/account-menu.css';
import '../src/components/cupcake/noir/noir-light.css';

if (!import.meta.env.DEV || !ACCOUNT_SESSIONS) throw Error('Local account voice test build required.');
const owners = { A: { account_id: 'acc_voice_a', email: 'a@example.invalid', name: 'Synthetic A' }, B: { account_id: 'acc_voice_b', email: 'b@example.invalid', name: 'Synthetic B' } };
const SERVER = 'synthetic-voice-server-v1', OWNER = 'synthetic-voice-owner';
const HIST = '10000000-0000-4000-8000-000000000001', LIVE = '20000000-0000-4000-8000-000000000002', CALL = '30000000-0000-4000-8000-000000000003';
const requestId = '40000000-0000-4000-8000-000000000004';
const pinnedReviewId = '50000000-0000-4000-8000-000000000005';
const reviewKey = (owner: string) => 'synthetic-call-reviews-' + owner;
const callId = (index: number) => (index + 1).toString(16).padStart(64, '0');
const originalCalls = () => Array.from({length: 6}, (_, index) => ({id: callId(index), reviewed: false,
  occurredAt: new Date(Date.now() - 1000).toISOString(), disposition: 'customer-did-not-answer', documentId: null, reason: 'Fictional call ' + (index + 1)}));
type SyntheticReview = { calls: ReturnType<typeof originalCalls>; receipt?: {requestId: string; newlyMarked: number; pendingCount: number; confirmedAt: string}; confirmedIds?: string[] };
const reviewState = (owner: string): SyntheticReview => JSON.parse(localStorage.getItem(reviewKey(owner)) || 'null') ?? {calls: originalCalls()};
type WirePostCall = Omit<VoicePostCall, 'suggestedUpdatePreviews'> & {suggestedUpdates?: { meals: Array<{ description: string }> }};
type WireVoiceSession = Omit<VoiceSession, 'postCall'> & {postCall?: WirePostCall};
type RecordRow = { owner: string; requestId: string; session: WireVoiceSession };
type SyntheticCall = { emit: (name: string, value: unknown) => void; options: Record<string, unknown> };
const params = new URLSearchParams(location.search);
if (params.has('light')) document.documentElement.dataset.ccScheme = 'light';
const maxSeconds = params.has('minute') ? 60 : 180;
const fixture = {
  turns: [] as InterviewTurn[], reviews: [] as VoiceSession[], starts: [] as VoiceSession[], exits:0,
  intake:blank as Intake, verified:null as Intake|null,
  guide: null as null | ((field:string,repeat?:boolean)=>void), stop: null as null | (()=>void),
  requests: [] as { route: string; body: Record<string, unknown>; owner: string; headers: Record<string, string>; credentials?: RequestCredentials; recovery: unknown }[],
  blocked: [] as string[], calls: [] as SyntheticCall[], joins: [] as string[], leaves: 0, destroys: 0,
  voiceAppMessages: [] as unknown[], failVoiceDelivery: false, endMessages: [] as VoiceMessage[], reviewMode: 'normal', reviewHeld: false, releaseReview: () => {},
  postCallMode: params.get('postCall'),
  micRequests: 0, tracksCreated: 0, tracksStopped: 0, activeTracks: 0, micRecovery: [] as unknown[], recorderStops: 0,
  capturedTracks: [] as MediaStreamTrack[],
  allowRemotePlayback: false,
  detachRemoteTrack: () => {},
  behavior: params.get('behavior') || 'normal', available: !params.has('off'), micMode: 'normal', holdJoin: false, holdLeave: false,
  signupCredit: params.has('signupCredit') ? Number(params.get('signupCredit')) : undefined,
  holdQuote: false, failQuote: false, releaseQuote: () => {}, quoteCap: Number(params.get('voiceCap') || 5000000),
  held: false, release: () => {}, releaseMic: () => {}, releaseJoin: () => {},
  recovery() { return JSON.parse(personalStorage('localStorage').getItem('live-voice-v1') || 'null'); },
  records(): RecordRow[] { return JSON.parse(localStorage.getItem(SERVER) || '[]'); },
  persist(rows: RecordRow[]) { localStorage.setItem(SERVER, JSON.stringify(rows)); },
  namespace: personalNamespace,
  async switchOwner(next: 'A' | 'B') { invalidateSession('', false); localStorage.setItem(OWNER, next); await restoreSession(); },
  statusCalls: 0,
  confirmEnd() { const rows = this.records(); for (const row of rows) if (row.session.state !== 'ended') row.session = ended(row.session); this.persist(rows); },
  remote(name: string, value: unknown) { this.calls.at(-1)?.emit(name, value); },
  attachRemoteTrack() {
    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    const track = destination.stream.getAudioTracks()[0]!;
    this.remote('track-started', { track, participant: { session_id: 'synthetic-assistant', local: false } });
    this.detachRemoteTrack = () => { this.remote('track-stopped', { track }); track.stop(); void context.close(); };
  },
  emit(text: string) { this.calls.at(-1)?.emit('app-message', { data: { type: 'transcript', transcriptType: 'final', role: 'assistant', transcript: text, id: text } }); },
  utterance(text: string, role = 'user', transcriptType = 'final') {
    this.remote('app-message', { data: { type: 'transcript', transcriptType, role, transcript: text, id: crypto.randomUUID() } });
  },
  addPendingCall() {
    const owner = currentOwner().account_id, rows = reviewState(owner);
    rows.calls.push({...originalCalls()[0], id: callId(rows.calls.length)});
    localStorage.setItem(reviewKey(owner), JSON.stringify(rows));
  },
};
(window as unknown as { voiceFixture: typeof fixture }).voiceFixture = fixture;
if (params.has('orbAudio')) {
  const nativeAudio = window.Audio;
  window.Audio = function () {
    const element = new nativeAudio();
    let playing = false;
    Object.defineProperty(element, 'paused', { get: () => !playing });
    element.play = async () => {
      if (!fixture.allowRemotePlayback) throw new DOMException('Synthetic browser blocked playback', 'NotAllowedError');
      playing = true;
    };
    element.pause = () => { playing = false; };
    return element;
  } as typeof Audio;
}
const currentOwner = () => localStorage.getItem(OWNER) === 'B' ? owners.B : owners.A;
const saved = (): WireVoiceSession => ({ sessionId: HIST, state: 'ended', expiresAt: Date.now() / 1000 + 100, maxSeconds: 180, createdAt: Date.now() / 1000 - 3600,
  documentId: 'doc_' + 'a'.repeat(32), result: { source: 'vapi_authenticated_call_read', evidenceType: 'speech-to-text estimate', providerCallId: CALL,
    startedAt: '2026-11-08T15:00:00Z', endedAt: '2026-11-08T15:01:00Z', transcript: 'Owned saved estimate.',
    messages: [{ role: 'assistant', message: 'Owned saved estimate.' }], billing: 'provider-reported', billingReport: { cost: 0.01 } } });
const publicSession = (value: WireVoiceSession) => { const plain = { ...value }; delete plain.webCallUrl; delete plain.callId; return plain; };
const allowanceQuote = (owner: string, cap = 5000000) => {
  const used = fixture.records().filter(row => row.owner === owner).reduce((sum, row) => sum +
    (row.session.state === 'ended' ? 10000 : row.session.reservedMicros ?? 0), 0);
  const remaining = Math.min(cap, Math.max(0, (params.get('allowance') === 'empty' ? 0 : 5000000) - used));
  const seconds = Math.floor(remaining * 60 / 200000);
  return seconds < 10
    ? { maxSeconds: 0, reservedMicros: 0, allowanceLimited: true as const, startError: 'account_budget_exceeded' }
    : { maxSeconds: seconds, reservedMicros: Math.ceil(seconds * 200000 / 60), allowanceLimited: true as const };
};
const ended = (value: WireVoiceSession): WireVoiceSession => {
  const sample = saved();
  return { ...publicSession(value), state: 'ended', documentId: sample.documentId,
    result: { ...sample.result!, startedAt: new Date((value.createdAt ?? Date.now() / 1000) * 1000).toISOString(), endedAt: new Date().toISOString() } };
};
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.origin === location.origin || url.protocol === 'data:') return nativeFetch(input, init);
  if (!url.href.startsWith('https://automate.hales.ai/api/account/')) { fixture.blocked.push(url.href); throw Error('External requests forbidden by synthetic voice fixture.'); }
  const route = url.pathname.split('/api/account/')[1], identity = currentOwner(), body = JSON.parse(String(init?.body || '{}'));
  const headers = Object.fromEntries(new Headers(init?.headers));
  const response = (status: number, value: object, wrong = false) => Response.json({ ok: status < 400, ...value, identity: wrong ? owners.B : identity }, { status });
  if (route === 'session') return response(200, {});
  if (headers['x-cupcake-account-context'] !== identity.account_id) return response(409, { error: 'account_context_changed' });
  fixture.requests.push({ route, body, owner: identity.account_id, headers, credentials: init?.credentials, recovery: fixture.recovery() });
  if (route === 'data') {
    if (params.has('onboarding') && body.action==='intake_save') {
      const proof=fixture.records().find(row=>row.owner===identity.account_id && row.session.state==='ended'
        && row.session.purpose==='intake' && row.session.sessionId===body.voiceSessionId);
      if(!proof || !body.confirmed || body.expectedRevision!==0 || fixture.intake.revision!==0) throw Error('Unverified or duplicate save');
      fixture.intake={schemaVersion:1, revision:1, status:body.status as Intake['status'], answers:body.answers as Intake['answers']};
      return response(200,{intake:fixture.intake});
    }
    if (params.has('onboarding') && body.action==='intake_get') return response(200,{intake:fixture.intake});
    if (body.action === 'missed_call_review_list') {
      const rows = reviewState(identity.account_id);
      if (fixture.reviewMode === 'readFails' && rows.receipt) return response(503, {error: 'synthetic_read_failed'});
      return response(200, { canReview: true, calls: rows.calls });
    }
    if (body.action === 'missed_call_review_mark_all') {
      const rows = reviewState(identity.account_id), pending = rows.calls.filter(row => !row.reviewed).map(row => row.id).sort();
      const wanted = Array.isArray(body.ids) ? [...body.ids].sort() : [];
      if (body.confirmed !== true || !/^[a-f0-9-]{36}$/.test(String(body.requestId))) return response(400, { error: 'synthetic_invalid_confirmation' });
      if (fixture.postCallMode) {
        const snapshot = fixture.records().find(row => row.owner === identity.account_id && row.session.sessionId === body.voiceSessionId)?.session.reviewSnapshot;
        if (!snapshot || snapshot.requestId !== body.requestId || JSON.stringify(wanted) !== JSON.stringify([...snapshot.ids].sort())) {
          return response(409, { error: 'missed_call_review_request_conflict' });
        }
      }
      if (rows.receipt?.requestId === body.requestId) return JSON.stringify(wanted) === JSON.stringify(rows.confirmedIds)
        ? response(200, { receipt: rows.receipt, replayed: true, currentPendingCount: pending.length })
        : response(409, { error: 'missed_call_review_request_conflict' });
      if (JSON.stringify(wanted) !== JSON.stringify(pending)) return response(409, { error: 'missed_call_review_changed' });
      if (fixture.reviewMode === 'fail') return response(503, {error: 'synthetic_write_failed'});
      rows.calls.forEach(row => { if (wanted.includes(row.id)) row.reviewed = true; });
      rows.receipt = {requestId: String(body.requestId), newlyMarked: wanted.length, pendingCount: 0, confirmedAt: new Date().toISOString()};
      rows.confirmedIds = wanted;
      localStorage.setItem(reviewKey(identity.account_id), JSON.stringify(rows));
      if (body.voiceSessionId) {
        const sessions = fixture.records();
        const ended = sessions.find(row => row.owner === identity.account_id && row.session.sessionId === body.voiceSessionId)?.session;
        if (ended?.postCall?.review) {
          ended.postCall.review = { ...ended.postCall.review, state:'completed', source:'post_call', receipt: rows.receipt, currentPendingCount: 0 };
          fixture.persist(sessions);
        }
      }
      if (fixture.reviewMode === 'loseReply') throw TypeError('Synthetic receipt lost after commit.');
      if (fixture.reviewMode === 'holdReply') {
        fixture.reviewHeld = true;
        await new Promise<void>(resolve => { fixture.releaseReview = resolve; });
        fixture.reviewHeld = false;
      }
      return response(200, { receipt: rows.receipt, replayed: false, currentPendingCount: 0 });
    }
    if (body.action === 'list') return response(200, { documents: [], projects: [], browseTotal: 0, libraryTotal: 0, hasMore: false, nextCursor: null });
    if (body.action === 'projects') return response(200, { projects: [] });
    if (body.action === 'analysis_list') return response(200, { analyses: [] });
    if (body.action === 'decision_list') return response(200, { decisions: [] });
    throw Error('Unexpected synthetic data action ' + String(body.action));
  }
  if (route === 'recordings/list') return response(200, { recordings: [], total: 0, hasMore: false, nextCursor: null });
  const allowance = params.has('allowance') && identity === owners.A;
  if (route === 'voice/config') {
    if (fixture.holdQuote) await new Promise<void>((resolve, reject) => {
      const abort = () => reject(new DOMException('Aborted', 'AbortError'));
      init?.signal?.addEventListener('abort', abort, { once: true });
      fixture.releaseQuote = () => { init?.signal?.removeEventListener('abort', abort); resolve(); };
    });
    if (fixture.failQuote) return response(503, { error: 'account_voice_not_ready' });
    if (params.has('embedded')) return response(200, {
      available: fixture.available, intakeAvailable:true, audioFits:true, maxSeconds:60, reservedMicros:200000,
      intakeQuote: { available:true, intakeAvailable:true, ...allowanceQuote(identity.account_id, Math.min(1000000,fixture.quoteCap)),
        ...(fixture.signupCredit===undefined ? {} : {signupCreditMicros:fixture.signupCredit}),
        ...(fixture.behavior==='badCreditHold' ? {reservedMicros:999999} : {}),
        ...(fixture.behavior==='malformedQuote' ? {maxSeconds:301} : {}) },
    });
    return response(200, { available: fixture.available, intakeAvailable: params.has('intake') || params.has('setup'), ...(allowance
      ? allowanceQuote(identity.account_id, fixture.quoteCap) : { maxSeconds, reservedMicros: params.has('minute') ? 200000 : 750000 }) });
  }
  if (route === 'voice/list') return response(200, { sessions: [saved(), ...fixture.records().filter(row => row.owner === identity.account_id && row.session.state === 'ended').map(row => publicSession(row.session))] });
  const rows = fixture.records();
  if (route === 'voice/start') {
    if (fixture.recovery()?.requestId !== body.request_id) throw Error('Paid POST preceded durable UUID.');
    if (fixture.behavior === 'creditExpired') {
      fixture.behavior='normal';fixture.signupCredit=undefined;fixture.quoteCap=250000;
      return response(409,{error:'voice_allowance_refresh_required'});
    }
    if (fixture.behavior === 'notDispatched') {
      fixture.behavior = 'normal';
      return response(200, { sessionId: crypto.randomUUID(), state: 'failed', reason: 'voice_not_dispatched', expiresAt: Date.now() / 1000 + 30, maxSeconds });
    }
    let row = rows.find(row => row.owner === identity.account_id && row.requestId === body.request_id);
    if (!row) {
      if (allowance && (typeof body.max_hold_micros !== 'number' || !Number.isSafeInteger(body.max_hold_micros))) throw Error('Expected the advertised allowance quote');
      const quote = allowance ? allowanceQuote(identity.account_id, Number(body.max_hold_micros)) : { maxSeconds };
      if ('startError' in quote) return response(429, { error: quote.startError });
      row = { owner: identity.account_id, requestId: String(body.request_id), session: { sessionId: rows.length ? crypto.randomUUID() : LIVE,
        ...(fixture.signupCredit===undefined || fixture.behavior==='lostCredit' ? {} :
          {signupCreditMicros:fixture.behavior==='lowerCredit' ? 500000 : fixture.signupCredit}),
        state: 'live', ...quote, ...(body.purpose === 'intake' ? {purpose: 'intake' as const} : {}),
        ...(typeof body.intakeStep==='string' ? {intakeStep:body.intakeStep} : {}),
        ...(body.includeSetup === true ? {includedSetup: true as const} : {}), createdAt: Date.now() / 1000,
        expiresAt: Date.now() / 1000 + (fixture.behavior === 'deadline' ? 1.1 : quote.maxSeconds + 30),
        ...(params.has('views') ? {cameraAvailable:true,cameraFrameLimit:8,cameraFramesRemaining:8,cameraFrameReserveMicros:6000} : {}),
        webCallUrl: 'https://vapi.daily.co/synthetic-room', callId: CALL } };
      if (fixture.postCallMode) row.session.reviewSnapshot = {requestId:pinnedReviewId, ids:reviewState(identity.account_id).calls.map(call => call.id)};
      rows.push(row); fixture.persist(rows);
    }
    if (fixture.behavior === 'holdStart') { fixture.held = true; await new Promise<void>(resolve => { fixture.release = resolve; }); fixture.held = false; }
    if (fixture.behavior === 'lostStart') { fixture.behavior = 'normal'; throw TypeError('Synthetic start response lost after commit.'); }
    return response(200, fixture.behavior === 'badRoom' ? { ...row.session, webCallUrl: 'https://attacker.example.invalid/room' } : row.session, fixture.behavior === 'wrongEcho');
  }
  if (route === 'voice/recover') {
    const row = rows.find(row => row.owner === identity.account_id && row.requestId === body.request_id);
    return row ? response(200, row.session) : response(404, { error: 'voice_session_not_found' });
  }
  if (route === 'voice/status') {
    if (body.session_id === HIST) return response(200, saved());
    const row = rows.find(row => row.owner === identity.account_id && row.session.sessionId === body.session_id);
    if (!row) return response(404, { error: 'voice_session_not_found' });
    if (fixture.behavior === 'slowEnd' && row.session.state === 'ending' && ++fixture.statusCalls >= 3) fixture.confirmEnd();
    if (fixture.behavior === 'holdStatus') { fixture.held = true; await new Promise<void>(resolve => { fixture.release = resolve; }); fixture.held = false; }
    if (fixture.postCallMode === 'late' && row.session.postCall?.state === 'awaiting_evidence' && row.session.reviewSnapshot) {
      const calls = reviewState(identity.account_id), {requestId, ids} = row.session.reviewSnapshot;
      calls.calls.forEach(call => { if (ids.includes(call.id)) call.reviewed = true; });
      calls.receipt = { requestId, newlyMarked: ids.length, pendingCount: 0, confirmedAt: new Date().toISOString() };
      localStorage.setItem(reviewKey(identity.account_id), JSON.stringify(calls));
      row.session.postCall = { version: 1, followUpNotes: [], note: { summary: 'Verified speech arrived after hangup.' },
        review: { state: 'completed', source: 'post_call', requestId, receipt: calls.receipt, currentPendingCount: 0 } };
      fixture.persist(rows);
    }
    return response(200, publicSession(row.session));
  }
  if (route === 'voice/end') {
    const row = rows.find(row => row.owner === identity.account_id && row.session.sessionId === body.session_id);
    if (!row) return response(404, { error: 'voice_session_not_found' });
    if (row.session.state === 'ended') return response(200, row.session);
    if (fixture.behavior === 'slowEnd') { row.session = { ...publicSession(row.session), state: 'ending', reason: 'voice_end_requested' }; fixture.persist(rows); return response(200, row.session); }
    if (fixture.behavior === 'endUncertain') { row.session.state = 'uncertain'; row.session.reason = 'voice_dispatch_uncertain'; fixture.persist(rows); return response(200, publicSession(row.session)); }
    row.session = ended(row.session);
    if (fixture.behavior === 'emptyResult') row.session.result = { ...row.session.result!, transcript: null, messages: [] };
    if (fixture.endMessages.length) row.session.result = { ...row.session.result!, transcript: null, messages: fixture.endMessages };
    if (fixture.behavior==='mismatchedCall') row.session.result = {...row.session.result!,providerCallId:HIST};
    if (fixture.postCallMode === 'unverified') row.session.postCall = { version: 1, state: 'unavailable', followUpNotes: [] };
    else if (fixture.postCallMode === 'late') row.session.postCall = { version: 1, state: 'awaiting_evidence', followUpNotes: [] };
    else if (fixture.postCallMode && row.session.reviewSnapshot) {
      const {requestId, ids} = row.session.reviewSnapshot, review = reviewState(identity.account_id);
      let state: CallReviewActivity['state'] = 'pending_confirmation';
      let source: CallReviewActivity['source'] = 'post_call';
      if (review.receipt) { state = 'already_applied'; source = 'live'; }
      else if (fixture.postCallMode === 'auto') {
        review.calls.forEach(call => { if (ids.includes(call.id)) call.reviewed = true; });
        review.receipt = { requestId, newlyMarked: ids.length, pendingCount: 0, confirmedAt: new Date().toISOString() };
        review.confirmedIds = [...ids].sort();
        localStorage.setItem(reviewKey(identity.account_id), JSON.stringify(review));
        state = 'completed';
      } else if (fixture.postCallMode === 'failed') state = 'failed';
      else if (fixture.postCallMode === 'cancelled') state = 'cancelled';
      else if (fixture.postCallMode === 'already') {
        review.calls.forEach(call => { if (ids.includes(call.id)) call.reviewed = true; });
        localStorage.setItem(reviewKey(identity.account_id), JSON.stringify(review));
        state = 'already_applied';
      }
      row.session.postCall = { version: 1, note: {summary: 'A short saved note from this fictional conversation.'},
        review: { state, source, requestId, requestedCount: ids.length, currentPendingCount: review.calls.filter(call => !call.reviewed).length,
          ...(review.receipt ? { receipt: review.receipt } : {}) },
        followUpNotes: ['A short saved note from this fictional conversation.', 'Remind me to check the fictional plan on Monday.'],
        suggestedUpdates: { meals: [{description:'Fictional breakfast'}] } };
    }
    fixture.persist(rows); return response(200, row.session);
  }
  fixture.blocked.push(route); throw Error('Unexpected local fixture route ' + route);
};

// Generated browser tracks never use the microphone or display picker. The real
// acquireMicrophone helper owns cancellation/late-resolution cleanup.
// Keep the overridden WebKit wrapper alive across React and asynchronous navigation.
const mediaDevices = navigator.mediaDevices;
Object.defineProperty(navigator, 'mediaDevices', { value: mediaDevices });
Object.defineProperty(mediaDevices, 'getUserMedia', { value: async () => {
  fixture.micRequests++; fixture.micRecovery.push(fixture.recovery());
  if (fixture.micMode === 'deny') throw new DOMException('Synthetic permission denied', 'NotAllowedError');
  if (fixture.micMode === 'hold') await new Promise<void>(resolve => { fixture.releaseMic = resolve; });
  const audio = new AudioContext(), source = audio.createOscillator(), output = audio.createMediaStreamDestination(); source.connect(output); source.start();
  output.stream.getTracks().forEach(track => {
    fixture.capturedTracks.push(track);
    fixture.tracksCreated++; fixture.activeTracks++;
    const stop = track.stop.bind(track);
    let stopped = false;
    track.stop = () => { if (!stopped) { stopped = true; fixture.tracksStopped++; fixture.activeTracks--; stop(); void audio.close(); } };
  });
  return output.stream;
} });
Object.defineProperty(mediaDevices, 'getDisplayMedia', { value: async () => { throw Error('Synthetic test forbids display picker'); } });
Object.defineProperty(mediaDevices, 'enumerateDevices', { value: async () => [] });
class SyntheticRecorder {
  static isTypeSupported() { return true; }
  state = 'inactive'; ondataavailable: ((event: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null;
  start() { this.state = 'recording'; }
  stop() { if (this.state === 'inactive') return; this.state = 'inactive'; fixture.recorderStops++; this.ondataavailable?.({ data: new Blob(['synthetic audio'], { type: 'audio/webm' }) }); setTimeout(() => this.onstop?.(), 5); }
}
Object.defineProperty(window, 'MediaRecorder', { value: SyntheticRecorder });
await restoreSession();
if (params.has('unknown')) personalStorage('localStorage').setItem('live-voice-v1', JSON.stringify({ requestId }));
function Preview() {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot), [mode, setMode] = useState<'talk' | 'record' | 'library'>(params.get('tab') === 'library' ? 'library' : 'talk'), [visible, setVisible] = useState(true);
  return <div className="cc-app" data-entry="account" data-appearance={params.get('theme') === 'rose' ? 'rose' : 'caribbean'}><main style={{ maxWidth: 900, margin: 'auto', padding: 12 }}>
    <p>Local simulated voice, accounts and audio. No real calls or providers.</p>
    <nav aria-label="Synthetic studio modes"><button onClick={() => setMode('talk')}>Talk preview</button><button onClick={() => setMode('record')}>Record preview</button><button onClick={() => setVisible(value => !value)}>{visible ? 'Hide studio' : 'Show studio'}</button></nav>
    {visible && session.identity ? <CupcakeStudio intakeInterview={params.has('intake')} hasCompleteSetup={params.has('setup')} key={session.generation} mode={mode} assistantName={params.get('theme') === 'rose' ? 'Matthieu' : 'Cupcake'} active onBusy={() => {}} /> : <p role="status">Synthetic studio locked or closed.</p>}
  </main></div>;
}
function LiveControlPreview() {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const [history, setHistory] = useState(false);
  const [manual, setManual] = useState(false);
  const [compact, setCompact] = useState(false);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [intent, setIntent] = useState<VoiceStartIntent | null>(null);
  const [terms, setTerms] = useState<LiveVoiceQuoteState>({ state: 'checking' });
  const firstQuote = useRef<Readonly<VoiceConfig> | undefined>(undefined);
  const [confirmedEnds, setConfirmedEnds] = useState(0);
  return <div className="cc-app" data-entry="account" data-appearance={params.get('theme') === 'rose' ? 'rose' : 'caribbean'}>
    <nav aria-label="Synthetic live controls">
      <p>{terms.state === 'ready' ? `Vapi · ${terms.quote.maxSeconds}s · ${terms.quote.reservedMicros} micros` : terms.state}</p>
      <button disabled={terms.state !== 'ready'} onClick={event => {
        const displayed = params.has('staleLiveQuote') ? firstQuote.current : terms.state === 'ready' ? terms.quote : undefined;
        const liveIntent = createVoiceStartIntent(event.nativeEvent, displayed);
        if (liveIntent) { setIntent(liveIntent); setCompact(true); }
      }}>Live call</button>
      <button onClick={() => setHistory(true)}>Voice history</button>
      <button onClick={() => setHistory(false)}>Library</button>
      <button onClick={() => { setHistory(false); setManual(true); }}>Manual voice</button>
      <button onClick={() => { setIntent(null); setCompact(true); }}>Open current call</button>
      <button onClick={() => { setIntent(null); setCompact(false); }}>Minimize live controls</button>
    </nav>
    <label>Library draft<input defaultValue="" /></label>
    <output aria-label="Confirmed live ends">{confirmedEnds}</output>
    <section className="cc-call-overlay cc-call-overlay--orb" aria-label="Live call controls" hidden={!compact}>
      <div ref={setHost} />
    </section>
    <div hidden={compact || (!history && !manual)}>
      {!!session.identity && <AccountLiveVoice key={session.generation} assistantName="Cupcake" active={compact || history || manual}
        disabled={false} compact={compact} compactHost={host} historyOnly={history} keepMediaOnHide startIntent={intent}
        onQuoteChange={next => {
          if (next.state === 'ready') firstQuote.current ??= next.quote;
          setTerms(next);
        }} onStateChange={() => {}} onStopReady={() => {}}
        onCallEnded={() => { setConfirmedEnds(count => count + 1); setCompact(false); setIntent(null); }}/>}
    </div>
  </div>;
}
function InterviewPreview() {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return <div className="cc-app" data-entry="account" data-appearance="caribbean">
    {session.identity && <AccountLiveVoice key={session.generation} assistantName="Cupcake" active disabled={false}
      keepMediaOnHide={false} intakeInterview embeddedInterview interviewStartField="diet"
      onStateChange={()=>{}} onStopReady={stop=>{fixture.stop=stop;}}
      onInterviewStart={value=>{fixture.starts.push(value);}}
      onInterviewTurn={turn=>{fixture.turns.push(turn);}}
      onReviewIntake={value=>{fixture.reviews.push(value);}}
      onInterviewGuideReady={guide=>{fixture.guide=guide;}}
      onExitInterview={()=>{fixture.exits++;}} />}
  </div>;
}
const root=createRoot(document.getElementById('root')!);
if(params.has('onboarding')){
  const { InterviewSetup } = await import('../src/components/cupcake/onboarding/InterviewSetup');
  if (!aiSharing) throw Error('Onboarding test requires real tab permission controls.');
  root.render(<StrictMode>
    <InterviewSetup profile={blank} generation={sessionSnapshot().generation} onSaved={value=>{fixture.verified=value;}} onClose={()=>{fixture.exits++;}}/>
    <AccountAiReview guard={aiSharing}/>
  </StrictMode>);
} else root.render(params.has('embedded') ? <StrictMode><InterviewPreview/></StrictMode> : params.has('liveControl')
  ? <StrictMode><LiveControlPreview />{aiSharing && <AccountAiReview guard={aiSharing}/>}</StrictMode> : <Preview />);
