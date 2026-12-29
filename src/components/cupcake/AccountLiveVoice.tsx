import { fieldKey } from './onboarding/interviewSession';
import { callActivityMessage } from './accountVoicePostCall';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLab } from './labsFlags';
import { ReportReply } from './ReportReply';
import type { DailyCall } from '@daily-co/daily-js';
import { BookOpen, Headphones, Mic, Square, Volume2, X } from 'lucide-react';
import { AccountRequestError, AccountVoiceClient, interviewControl, voiceError, voiceQuoteFitsDisplayed, type InterviewTurn, type LiveVoiceQuoteState, type VoiceConfig, type VoiceRecovery, type VoiceSession } from './accountVoice';
import { VOICE_QUOTE_FRESHNESS_MS, claimVoiceStartIntent, voiceStartIntentHasOwner, voiceStartIntentIsCurrent, type VoiceStartIntent } from './accountVoiceStartIntent';
import { accountData, sessionSnapshot, subscribeSession } from './accountSession';
import { isCallNote, type Conversation } from './library';
import { aiSharing, cupcakeHref } from './accountMode';
import { acquireMicrophone, microphoneConstraints, microphoneMessage, readInputDevice, saveInputDevice } from './voiceInput';
import { detectPlatform, supportsTalkCamera } from './accountDeviceChoice';
import LiveCallCamera, { LiveCallCameraUnavailableError } from './LiveCallCamera';
import { sceneMessage, VOICE_FRAME_GAP_MS } from './voiceCameraFrame';
import CompactVoiceOrb, { type VoiceOrbPhase } from './CompactVoiceOrb';
import CompactVoiceReceipt, { type CompactVoiceReceiptHost } from './CompactVoiceReceipt';
import VoiceInputCheck from './VoiceInputCheck';
import VoiceUpdatesCard from './VoiceUpdatesCard';
import VoiceSaveCards from './VoiceSaveCards';
import { personalStorage } from './personalStorage';
import VoiceMissedCallReview, { type VoiceCallReviewIntent } from './VoiceMissedCallReview';
import VoicePostCallNote from './VoicePostCallNote';
import { missedCallVoiceIntent, savedMissedCallVoiceIntent } from './missedCallVoiceIntent';
import { notifyDataChanged } from './dataChanges';
import { memberReviewPolicy, memberUpdateMessage } from './accountVoicePostCall';
import { closeVoiceTransport } from './voiceHistory';
import './account-live-voice.css';
import './noir/noir-voice.css';

type MediaState = 'idle' | 'connecting' | 'live' | 'ending';
type StopCause = 'limit' | 'silence' | 'user';
type ProvisionalLine = { role: 'user' | 'assistant'; text: string };
type OneTapStart = { intent: VoiceStartIntent; quote: VoiceConfig; stillCurrent: () => boolean };
type RemoteAudio = { element: HTMLAudioElement; participantId?: string };
const FAST_POLLS = 20;
// The prepared server policy gives mobile WebRTC 45 seconds to join. Keep the
// local wait bounded and preload Daily before creating any paid provider call.
const JOIN_LIMIT_MS = 35000;
// After its hard deadline the server cleanup worker owns ending; allow it a margin.
const CLOSE_GRACE_MS = 90000;
const WRAP_UP_SECONDS = 15;
const REVIEW_VOICE = 'Microphone off. Check the voice details before starting a call.';
function voiceBlock(quote: VoiceConfig) {
  if (quote.audioFits === false) return quote.startError === 'account_budget_exceeded'
    ? `Your remaining AI allowance won’t cover a ${quote.maxSeconds}-second call right now. Quick notes are still available.`
    : 'I couldn’t confirm your voice allowance. Your microphone is off.';
  return voiceError(new AccountRequestError('', quote.startError!));
}

const REVIEW_ALLOWANCE = 'Your voice allowance changed. Review the updated terms and choose Live call again.';
const LIMIT_CLOSING = 'Time is up. Microphone off while we confirm the conversation ended.';
const POST_CALL_CHECK_MS = 5000;
const POST_CALL_EVIDENCE_GRACE_MS = 125000;
const REMOTE_AUDIO_INTERVAL_MS = 200;
const REMOTE_SPEECH_HOLD_MS = 560;
const REMOTE_SPEECH_LEVEL = 0.035;
const terminal = (session: VoiceSession | null) => session?.state === 'ended' || (session?.state === 'failed' && session.reason === 'voice_not_dispatched');
const hasSpeech = (session: VoiceSession | null) => !!session?.result && (!!session.result.transcript?.trim() || session.result.messages.some(line => line.message.trim()));
const deadline = (value: unknown) => typeof value === 'number' ? value * 1000 : typeof value === 'string' ? Date.parse(value) : NaN;
const reachedProviderLimit = (value: VoiceSession) =>
  deadline(value.result?.endedAt) - deadline(value.result?.startedAt) >= value.maxSeconds * 1000;
const noAudioReason = (reason: unknown) => typeof reason === 'string' && /customer-audio|no-audio|microphone/i.test(reason);
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
const money = (micros: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 }).format(micros / 1000000);
const duration = (seconds: number) => {
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.floor(seconds / 60), rest = seconds % 60;
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}${rest ? ` ${rest} seconds` : ''}`;
};
function TalkUpdates({session, text, useCards}: {session: VoiceSession; text: string; useCards: boolean}) {
  const {sessionId, postCall} = session;
  const [ai, setAI] = useState(() => {
    try { return !!personalStorage('localStorage').getItem('cupcake-voice-cards-' + sessionId); }
    catch { return false; }
  });
  const recordedAt = session.result?.startedAt || (session.createdAt ? new Date(session.createdAt * 1000).toISOString() : null);
  if (postCall?.state === 'awaiting_evidence') return null;
  const policy = memberReviewPolicy(postCall?.memberUpdates);
  if (ai || useCards) return <VoiceSaveCards {...policy} sessionId={sessionId} transcriptText={text} recordedAt={recordedAt}
    suppressExercise={!!postCall?.exercise || !!postCall?.activityReview?.handledExercise || !!postCall?.activityReview?.exercise}
    suppressSteps={!!postCall?.steps || !!postCall?.activityReview?.steps} />;
  return <VoiceUpdatesCard {...policy} sourceId={sessionId} recordedAt={recordedAt} transcriptText={text}
    onReviewWithAI={() => setAI(true)}
    suppressExercise={postCall?.activityReview?.handledExercise}
    savedExercise={postCall?.exercise?.state === 'saved' ? postCall.exercise : undefined} />;
}

function InterviewHold({terms, resume=false}: {terms: Pick<VoiceSession, 'maxSeconds'|'reservedMicros'|'signupCreditMicros'>; resume?:boolean}) {
  const {maxSeconds,reservedMicros,signupCreditMicros} = terms;
  if (!reservedMicros) return null;
  if (!signupCreditMicros) return <p>Up to <strong>{duration(maxSeconds)}</strong> · Holds up to {money(reservedMicros)} of your shared AI allowance until usage is confirmed.</p>;
  const regular = reservedMicros - signupCreditMicros;
  return <>
    <p>Up to <strong>{duration(maxSeconds)}</strong> · {money(reservedMicros)} total hold</p>
    <p><strong>75¢ signup credit</strong>{regular ? ' + up to '+money(regular)+' from your regular AI allowance.' : ' covers the full hold. Your regular AI allowance is untouched.'} No card charge.</p>
    <p>{resume ? 'This is the same interview. Resuming keeps the original hold.' : 'This one-time credit applies to your first voice interview on signup day, including Quick.'}</p>
  </>;
}
const dateLabel = (value: unknown) => { const time = deadline(value); return Number.isFinite(time) ? new Date(time).toLocaleString() : 'Saved conversation'; };

// Use only the caller's saved words, never a generated success claim or
// provisional caption. Keep intake answers private in the history list.
function voiceHistoryTitle(row: VoiceSession) {
  if (row.purpose === 'intake') return 'Setup interview';
  if (row.includedSetup) return 'Conversation with setup context';
  if (row.reason === 'voice_no_customer_audio') return 'No microphone audio';
  if (row.postCall?.state === 'awaiting_evidence') return 'Transcript processing';
  const line = row.result?.messages.find(turn => turn.role === 'user'
    && turn.message.trim().length >= 8 && !/^(hi|hey|hello)( cupcake)?[.!? ]*$/i.test(turn.message.trim()));
  if (line) {
    const words = Array.from(line.message.trim().replace(/\s+/g, ' '));
    return '“' + words.slice(0, 64).join('').trimEnd() + (words.length > 64 ? '…' : '') + '”';
  }
  if (row.postCall?.review) return 'Missed-call review';
  if (row.postCall?.followUpNotes.length) return 'Conversation with follow-ups';
  return 'Voice conversation';
}

type CallNoteMetadata = Pick<Conversation, 'id' | 'kind' | 'sourceApp' | 'status' | 'sourceIds'> & {
  callNote?: { source?: string; callId?: string };
};

// Only mounted for an explicitly opened call. A note may be pending or on an
// older Library page. Show only proven matches and never infer one from speech.
function VoiceLibraryNotes({ sessionId, transcriptId }: { sessionId: string; transcriptId: string }) {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const request = new AbortController();
    void accountData<{ documents: CallNoteMetadata[] }>({ action: 'list', sourceFilter: 'artifacts' }, request.signal)
      .then(({ documents }) => {
        if (request.signal.aborted || !Array.isArray(documents)) return;
        const matches = documents.filter(note => note && isCallNote(note) && note.status === 'ready'
          && typeof note.id === 'string' && /^doc_[a-f0-9]{32}$/.test(note.id) && note.id !== transcriptId
          && note.callNote?.source === 'app-voice' && note.callNote.callId === sessionId
          && Array.isArray(note.sourceIds) && note.sourceIds.length === 1 && note.sourceIds[0] === transcriptId);
        setIds([...new Set(matches.map(note => note.id))]);
      }).catch(() => { /* The transcript and follow-up remain usable independently. */ });
    return () => request.abort();
  }, [sessionId, transcriptId]);

  return ids.length ? <div className="cc-action-row">{ids.map((id, index) =>
    <a key={id} className="cc-text-button" href={cupcakeHref(`/cupcake?tab=library&document=${encodeURIComponent(id)}`)}>
      Open Library note{ids.length > 1 ? ` ${index + 1}` : ''}
    </a>)}</div> : null;
}

export default function AccountLiveVoice({ assistantName, active, keepMediaOnHide, disabled, onStateChange, onStopReady, onTestingChange, setupRevision, hasCompleteSetup = false, intakeInterview = false, onReviewIntake, onExitInterview, startIntent, compact = false, compactHost, compactReceiptHost, historyOnly: historyView = false, onQuoteChange, onCallEnded, onTypeInstead,
  embeddedInterview = false, onInterviewTurn, onInterviewGuideReady, onInterviewStart, interviewStartField = 'goal',
}: {
  embeddedInterview?: boolean; interviewStartField?: string;
  onInterviewStart?: (session: VoiceSession) => void;
  onInterviewTurn?: (turn: InterviewTurn) => void;
  onInterviewGuideReady?: (guide: ((field: string, repeat?: boolean) => void) | null) => void;
  setupRevision?: number; hasCompleteSetup?: boolean; intakeInterview?: boolean; onReviewIntake?: (session: VoiceSession) => void; onExitInterview?: () => void;
  startIntent?: VoiceStartIntent | null; compact?: boolean; compactHost?: HTMLElement | null; compactReceiptHost?: CompactVoiceReceiptHost; historyOnly?: boolean;
  onQuoteChange?: (update: LiveVoiceQuoteState) => void; onCallEnded?: () => void; onTypeInstead?: () => void;
  assistantName: string; active: boolean; keepMediaOnHide: boolean; disabled: boolean;
  onStateChange: (state: MediaState) => void; onStopReady: (stop: (() => void) | null) => void;
  onTestingChange?: (testing: boolean) => void;
}) {
  const historyOnly = historyView && !compact;
  const canShowLiveControls = !compact || !!compactHost;
  const [includeSetup, setIncludeSetup] = useState(false);
  // The default assistant and a chosen coach may share a name. New setup
  // revisions require a fresh choice even when the heading stays the same.
  useEffect(() => { setIncludeSetup(false); }, [assistantName, setupRevision]);
  const [checkingOneTap, setCheckingOneTap] = useState(false);
  const cancelOneTapQuote = useRef<(() => void) | null>(null);
  const embedded = embeddedInterview && intakeInterview;
  const [baseConfig, setConfig] = useState<VoiceConfig | null>(null);
  // The older Settings form only understands its four-question interview.
  const config = embedded ? baseConfig?.intakeQuote ?? baseConfig : baseConfig;
  const interviewUnavailable = embedded && (!baseConfig?.intakeQuote || !fieldKey(interviewStartField));
  const usesAllowance = useRef(false); usesAllowance.current = config?.allowanceLimited === true;
  const [explicitStart, setExplicitStart] = useState(false);
  const [checkingAllowance, setCheckingAllowance] = useState(!!onQuoteChange);
  const allowanceRead = useRef<AbortController | null>(null);
  const [session, setSession] = useState<VoiceSession | null>(null), [recovery, setRecovery] = useState<VoiceRecovery | null>(null);
  const [rows, setRows] = useState<VoiceSession[]>([]), [opened, setOpened] = useState<VoiceSession | null>(null);
  const [savedFocus, setSavedFocus] = useState<{ sessionId: string; trigger?: HTMLButtonElement } | null>(null);
  const [compactEndedId, setCompactEndedId] = useState<string | null>(null);
  const savedCard = useRef<HTMLElement>(null);
  const conversationSelection = useRef(0);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const savedHeadingId = useId();
  const [callReviewIntent, setCallReviewIntent] = useState<VoiceCallReviewIntent | null>(null);
  const [mediaState, setMediaState] = useState<MediaState>('idle'), [checking, setChecking] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('Microphone off until you start.');
  const [missing, setMissing] = useState(false), [muted, setMuted] = useState(false), [audioBlocked, setAudioBlocked] = useState(false);
  const [assistantSpeaking, setAssistantSpeaking] = useState(false);
  const [provisional, setProvisional] = useState<ProvisionalLine[]>([]), [remaining, setRemaining] = useState<number | null>(null);
  const [inputDevice, setInputDevice] = useState(readInputDevice), [testing, setTesting] = useState(false), [polls, setPolls] = useState(0);
  const entry = useRef({ active, compact, disabled, testing, intakeInterview, historyOnly, startIntent });
  entry.current = { active, compact, disabled, testing, intakeInterview, historyOnly, startIntent };
  const alive = useRef(false), generation = useRef(0), client = useRef<AccountVoiceClient | null>(null);
  const currentSession = useRef<VoiceSession | null>(null), currentRecovery = useRef<VoiceRecovery | null>(null);
  const recoveryCleanup = useRef<string | null>(null);
  const state = useRef<MediaState>('idle'), acquisition = useRef<AbortController | null>(null), microphone = useRef<MediaStream | null>(null);
  const preparingOneTap = useRef<{ intent: VoiceStartIntent; cancel: () => void } | null>(null);
  const joinedCall = useRef<string | null>(null);
  const joinedInCompact = useRef(false);
  const transport = useRef<DailyCall | null>(null), players = useRef(new Map<string, RemoteAudio>());
  const speakingHold = useRef(0);
  const lastInterviewRepeat = useRef<{session:string;until:number}>();
  const speaking = useRef(false);
  speaking.current = assistantSpeaking;
  const lastSharedCameraSession = useRef<string | null>(null);
  const stopRequested = useRef(false), connecting = useRef(false), reading = useRef(false), ending = useRef(false), joinedDeadline = useRef(0);
  const stopCause = useRef<StopCause | null>(null);
  const locallyUnsent = useRef(false), fresh = useRef(false), freshUntil = useRef(0), remoteEnd = useRef('');
  const [freshWaiting, setFreshWaiting] = useState(false);
  const transcriptIds = useRef(new Set<string>());
  const interview = useRef({embedded, onReviewIntake, onInterviewTurn, onInterviewGuideReady, onInterviewStart});
  interview.current = {embedded, onReviewIntake, onInterviewTurn, onInterviewGuideReady, onInterviewStart};
  // A pending request from another view must never populate this editor.
  const reviewCandidate = useRef<{sessionId:string; providerId:string} | null>(null);
  const callbacks = useRef({ onStateChange, onStopReady, onTestingChange, onQuoteChange, onCallEnded });
  callbacks.current = { onStateChange, onStopReady, onTestingChange, onQuoteChange, onCallEnded };

  const changeState = useCallback((next: MediaState) => { state.current = next; if (alive.current) setMediaState(next); callbacks.current.onStateChange(next); }, []);
  // Close capture and playback before awaiting any transport or server response.
  const stopLocal = useCallback(() => {
    generation.current++; acquisition.current?.abort(); acquisition.current = null;
    microphone.current?.getTracks().forEach(track => track.stop()); microphone.current = null;
    players.current.forEach(({element}) => { element.pause(); element.srcObject = null; }); players.current.clear();
    window.clearTimeout(speakingHold.current);
    const call = transport.current; transport.current = null; joinedDeadline.current = 0;
    if (call) {
      try {
        if (call.isRemoteParticipantsAudioLevelObserverRunning()) call.stopRemoteParticipantsAudioLevelObserver();
      } catch { /* Local capture is already off and transport teardown still runs. */ }
      void closeVoiceTransport(call, () => {}, 1000);
    }
    if (alive.current) { setMuted(false); setAudioBlocked(false); setAssistantSpeaking(false); setRemaining(null); }
  }, []);

  function playRemoteAudio(call: DailyCall, trackId: string, { element }: RemoteAudio) {
    const current = () => alive.current && transport.current === call && players.current.get(trackId)?.element === element;
    void element.play().then(() => {
      if (!current()) return;
      setAudioBlocked(false);
      try { call.sendAppMessage('playable'); } catch { /* Playback has already started locally. */ }
    }).catch(() => {
      if (current()) { setAudioBlocked(true); setAssistantSpeaking(false); }
    });
  }

  function resumeAudio() {
    const call = transport.current;
    if (call) players.current.forEach((player, id) => playRemoteAudio(call, id, player));
  }

  function toggleMute() {
    const next = !muted;
    microphone.current?.getAudioTracks().forEach(track => { track.enabled = !next; });
    void transport.current?.setLocalAudio(!next);
    setMuted(next);
  }

  const reloadAllowance = useCallback(async (owner: AccountVoiceClient, oneTapCheck?: AbortController) => {
    allowanceRead.current?.abort();
    const request = oneTapCheck ?? new AbortController();
    allowanceRead.current = request;
    const isCurrent = () => alive.current && client.current === owner && request === allowanceRead.current;
    setCheckingAllowance(true);
    try {
      const quote = await owner.config(request.signal);
      if (isCurrent() && !request.signal.aborted) { setConfig(quote); return quote; }
    } catch (cause) {
      if (isCurrent() && !request.signal.aborted) {
        setConfig(null);
        setError(voiceError(cause));
      }
    } finally {
      if (isCurrent()) setCheckingAllowance(false);
    }
    return null;
  }, []);

  const clearTerminalRecovery = useCallback((owner: AccountVoiceClient, sessionId: string) => {
    try {
      owner.clearRecovery(sessionId);
      recoveryCleanup.current = null;
      return true;
    } catch {
      recoveryCleanup.current = sessionId;
      setError('This browser couldn’t clear the previous voice request. Check its status before starting another call.');
      return false;
    }
  }, []);

  const reviewInterview = useCallback((value: VoiceSession, owner: AccountVoiceClient) => {
    const expected = reviewCandidate.current;
    if (!expected || !alive.current || client.current !== owner || !interview.current.embedded
      || value.state !== 'ended' || value.sessionId !== expected.sessionId || value.purpose !== 'intake'
      || value.result?.providerCallId !== expected.providerId
      || !value.result.messages.some(line => line.role === 'user' && line.message.trim())) return;
    try { owner.assert(); } catch { return; }
    reviewCandidate.current = null;
    interview.current.onReviewIntake?.(value);
  }, []);

  const remember = useCallback((value: VoiceSession, owner: AccountVoiceClient) => {
    if (!alive.current || client.current !== owner) return;
    // A status check sent before hang-up can return after the terminal response.
    if (currentSession.current?.sessionId === value.sessionId && terminal(currentSession.current)) return;
    currentSession.current = value; setSession(value); setMissing(false);
    if (terminal(value)) {
      const joined = value.sessionId === joinedCall.current;
      const compactEnd = value.state === 'ended' && joined && (entry.current.compact || joinedInCompact.current);
      stopLocal(); changeState('idle'); currentRecovery.current = null; setRecovery(null); stopRequested.current = false;
      // Local cleanup cannot change a verified end. The same-session guard also
      // protects any newer recovery that another tab saved in this browser.
      clearTerminalRecovery(owner, value.sessionId);
      if (value.state === 'ended') {
        setRows(previous => [value, ...previous.filter(row => row.sessionId !== value.sessionId)].slice(0, 25));
        if (compactEnd) setCompactEndedId(value.sessionId);
        else setOpened(value);
      }
      setProvisional([]);
      const heard = noAudioReason(remoteEnd.current) || value.reason === 'voice_no_customer_audio'; remoteEnd.current = '';
      if (value.state === 'failed') {
        setNotice('The server confirmed this request was never sent. Microphone off; you can start when ready.');
      } else {
        const silence = !heard && (value.reason === 'voice_silence_timeout' || stopCause.current === 'silence');
        const limit = !heard && !silence && (value.reason === 'voice_time_limit' || stopCause.current === 'limit' || (stopCause.current === null && reachedProviderLimit(value)));
        if (limit) stopCause.current = 'limit';
        if (silence) stopCause.current = 'silence';
        const endingText = silence ? 'The conversation ended after a pause with no speech.'
          : limit ? (value.allowanceLimited ? 'This conversation reached the safety limit set by your available AI allowance.' : 'This conversation reached its time limit.')
          : stopCause.current === 'user' ? 'You ended the conversation.' : 'Conversation ended.';
        setNotice(endingText);
      }
      if (value.allowanceLimited || usesAllowance.current) {
        callbacks.current.onQuoteChange?.({ state: 'checking' });
        void reloadAllowance(owner);
      }
      if (heard && !fresh.current) setError('The voice service could not hear your microphone, so it hung up. Check that this browser may use the microphone before starting again.');
      if (joined) {
        joinedCall.current = null;
        joinedInCompact.current = false;
        if (value.state === 'ended') {
          notifyDataChanged('diary');
          if (entry.current.compact) callbacks.current.onCallEnded?.();
        }
      }
      reviewInterview(value, owner);
    } else if (value.state === 'ending' || stopRequested.current) {
      stopLocal(); changeState('ending'); setNotice(fresh.current ? 'Closing your last conversation, then starting a new one…' : stopCause.current === 'limit' ? LIMIT_CLOSING : 'Microphone off. Wrapping up the conversation…');
    } else if (value.state === 'uncertain' || value.state === 'failed') {
      stopLocal(); changeState('idle'); setNotice('Microphone off. This saved request needs a status check before another conversation can start.');
    }
  }, [changeState, clearTerminalRecovery, reloadAllowance, stopLocal, reviewInterview]);

  const finish = useCallback(async (owner: AccountVoiceClient, value: VoiceSession) => {
    if (ending.current) return;
    ending.current = true;
    const isStillClosing = () => alive.current && client.current === owner
      && currentSession.current?.sessionId === value.sessionId && !terminal(currentSession.current);
    try {
      const ended = await owner.end(value.sessionId);
      if (ended.sessionId !== value.sessionId) throw Error('The conversation status could not be verified.');
      if (isStillClosing()) remember(ended, owner);
    }
    catch { if (isStillClosing()) { setNotice(fresh.current ? 'Closing your last conversation, then starting a new one…' : stopCause.current === 'limit' ? LIMIT_CLOSING : 'Microphone off. Still closing the conversation; this retries automatically.'); changeState('ending'); } }
    finally { ending.current = false; }
  }, [changeState, remember]);

  const requestStop = useCallback((cause?: StopCause) => {
    cancelOneTapQuote.current?.();
    if (cause && !stopRequested.current) stopCause.current = cause;
    stopRequested.current = true; stopLocal();
    const owner = client.current, value = currentSession.current;
    if (!owner) return;
    if (value && !terminal(value)) { changeState('ending'); setNotice(stopCause.current === 'limit' ? LIMIT_CLOSING : 'Microphone off. Confirming the conversation has ended…'); void finish(owner, value); }
    else if (currentRecovery.current && !locallyUnsent.current) { changeState('ending'); setNotice('Microphone off. The saved request is kept; check its status to confirm whether a conversation started.'); }
    else if (locallyUnsent.current) { setMissing(true); changeState('idle'); setNotice('Startup cancelled. Microphone off. No paid voice request was sent; its saved request ID is kept.'); }
    else { stopRequested.current = false; changeState('idle'); setNotice('Startup cancelled. Microphone off.'); }
  }, [changeState, finish, stopLocal]);
  const stop = useCallback(() => requestStop('user'), [requestStop]);

  useEffect(() => {
    if (!embedded || mediaState !== 'live' || !active) return;
    const call = transport.current, owner = client.current, id = joinedCall.current;
    if (!call || !owner || !id || currentSession.current?.purpose !== 'intake') return;
    const publish = interview.current.onInterviewGuideReady;
    publish?.((field, repeat = false) => {
      const message = interviewControl(field, repeat);
      if (!message || !alive.current || transport.current !== call || client.current !== owner
        || !entry.current.active || !interview.current.embedded || state.current !== 'live'
        || joinedCall.current !== id || currentSession.current?.sessionId !== id || stopRequested.current
        || document.visibilityState !== 'visible' || (aiSharing && !aiSharing.allowed('voice'))) return;
      const recent=lastInterviewRepeat.current;
      if (speaking.current || (recent?.session===id && recent.until>performance.now())) return;
      try {
        owner.assert();
        call.sendAppMessage(message);
        lastInterviewRepeat.current={session:id,until:performance.now()+3000};
      } catch { setError('Cupcake couldn’t repeat that. You can switch to tapping.'); }
    });
    return () => publish?.(null);
  }, [embedded, mediaState, active]);
  useEffect(() => {
    if (!embedded) return;
    const hide = () => {
      if (document.hidden && (state.current === 'live' || state.current === 'connecting')) stop();
    };
    document.addEventListener('visibilitychange',hide);
    return () => document.removeEventListener('visibilitychange',hide);
  }, [embedded,stop]);

  const checkCurrent = useCallback(async (resetPolls = true) => {
    const owner = client.current, saved = currentRecovery.current, value = currentSession.current;
    // Ended conversations have their own history and post-call evidence reads.
    if (!owner || reading.current || connecting.current || (!saved && (!value || terminal(value)))) return;
    reading.current = true; setChecking(true); if (resetPolls) setPolls(0);
    const stillCurrent = () => alive.current && client.current === owner && (value
      ? currentSession.current?.sessionId === value.sessionId && !terminal(currentSession.current)
      : currentRecovery.current?.requestId === saved?.requestId);
    try {
      const next = value ? await owner.status(value.sessionId) : await owner.recover(saved!.requestId);
      if (!stillCurrent()) return;
      if (value && next.sessionId !== value.sessionId) throw Error('The conversation status could not be verified.');
      // A different tab may own Talk or the older four-answer setup. Check
      // whether it ended, but never adopt its media or hang up on unmount.
      if (!value && interview.current.embedded && !terminal(next)
        && (saved?.purpose !== 'intake' || next.purpose !== 'intake' || !next.intakeStep)) {
        setNotice('Another conversation needs attention. Check it in Talk.');
        return;
      }
      setError(''); remember(next, owner);
      if (stopRequested.current && !terminal(next)) void finish(owner, next);
    } catch (cause) {
      if (!stillCurrent()) return;
      setMissing((cause as { code?: string })?.code === 'voice_session_not_found'); setError(voiceError(cause));
    } finally { reading.current = false; if (alive.current && client.current === owner) setChecking(false); }
  }, [finish, remember]);

  const refresh = useCallback(async () => {
    const owner = client.current; if (!owner) return;
    if (interview.current.embedded) { await reloadAllowance(owner); return; }
    setChecking(true);
    const [history] = await Promise.allSettled([owner.list(), reloadAllowance(owner)]);
    if (!alive.current || client.current !== owner) return;
    if (history.status === 'fulfilled') setRows(history.value); else setError(voiceError(history.reason));
    setChecking(false);
  }, [reloadAllowance]);

  useEffect(() => {
    alive.current = true; const owner = new AccountVoiceClient(); client.current = owner;
    try { const saved = owner.readPending(); currentRecovery.current = saved; setRecovery(saved); }
    catch (cause) { setError(voiceError(cause)); }
    const pagehide = () => {
      if (interview.current.embedded && !currentSession.current && state.current === 'idle') return;
      stopRequested.current = true; stopLocal(); const value = currentSession.current;
      if (value && !terminal(value)) {
        changeState('ending'); setNotice('Microphone off. Check the saved status when you return to confirm the conversation ended.');
        owner.endOnPageHide(value.sessionId);
      } else if (currentRecovery.current && !locallyUnsent.current) {
        changeState('ending'); setNotice('Microphone off. The saved request needs a status check when you return.');
      } else { changeState('idle'); setNotice('Microphone off. No new voice request will start automatically.'); }
    };
    const pageshow = () => { void checkCurrent(); };
    const unsubscribe = subscribeSession(() => { joinedCall.current = null; joinedInCompact.current = false; setCompactEndedId(null); cancelOneTapQuote.current?.(); allowanceRead.current?.abort(); stopRequested.current = true; stopCause.current = null; remoteEnd.current = ''; stopLocal(); const value = currentSession.current; if (value && !terminal(value)) owner.endOnPageHide(value.sessionId); changeState('idle'); setSession(null); setRows([]); setOpened(null); setSavedFocus(null); setProvisional([]); setConfig(null); setRecovery(null); setCheckingAllowance(false); setIncludeSetup(false); setNotice('Microphone off until you start.'); currentSession.current = null; currentRecovery.current = null; recoveryCleanup.current = null; });
    window.addEventListener('pagehide', pagehide);
    window.addEventListener('pageshow', pageshow);
    return () => { alive.current = false; joinedCall.current = null; allowanceRead.current?.abort(); unsubscribe(); window.removeEventListener('pagehide', pagehide); window.removeEventListener('pageshow', pageshow); stopRequested.current = true; stopLocal(); const value = currentSession.current; if (value && !terminal(value)) owner.endOnPageHide(value.sessionId); owner.dispose(); if (client.current === owner) client.current = null; callbacks.current.onStopReady(null); callbacks.current.onStateChange('idle'); callbacks.current.onTestingChange?.(false); };
  }, [changeState, stopLocal, checkCurrent]);
  useEffect(() => { callbacks.current.onStopReady(stop); return () => callbacks.current.onStopReady(null); }, [stop]);
  useEffect(() => { if (!active) return; void refresh(); void checkCurrent(); }, [active, refresh, checkCurrent]);
  const publishQuote = !!onQuoteChange;
  useEffect(() => {
    if (publishQuote && !active && client.current) void reloadAllowance(client.current);
  }, [active, publishQuote, reloadAllowance]);
  useEffect(() => {
    if (!publishQuote) return;
    const quoteError = config?.startError ? voiceBlock(config) : '';
    callbacks.current.onQuoteChange?.(checkingAllowance ? { state: 'checking' }
      : config?.available && !quoteError ? { state: 'ready', quote: config }
      : { state: 'unavailable', message: quoteError || 'Live voice availability could not be confirmed.' });
  }, [checkingAllowance, config, publishQuote]);
  useEffect(() => { if (!active && !keepMediaOnHide && (state.current === 'live' || state.current === 'connecting')) requestStop(); }, [active, keepMediaOnHide, requestStop]);
  useEffect(() => { if (!active) { setTesting(false); setSavedFocus(null); callbacks.current.onTestingChange?.(false); } }, [active]);
  useEffect(() => { if (compact) setCompactEndedId(null); }, [compact]);
  useEffect(() => {
    if (!session || terminal(session) || (session.state === 'failed' && !freshWaiting) || checking || connecting.current || (!active && mediaState === 'idle')) return;
    if (freshWaiting && Date.now() > freshUntil.current) {
      fresh.current = false; setFreshWaiting(false);
      setError('Your last conversation is still closing on the server, so a new one cannot start yet. Text and Record still work; try Start new conversation again in a minute.');
      return;
    }
    // Ending is retried with every check, and checks never stop while a
    // conversation is unconfirmed; they only slow down.
    const delay = freshWaiting ? 2000 : polls < FAST_POLLS ? 3000 : 10000;
    const timer = window.setTimeout(() => { setPolls(value => value + 1); void checkCurrent(false); }, delay);
    return () => clearTimeout(timer);
  }, [active, session, mediaState, checking, polls, checkCurrent, freshWaiting]);
  // Load the audio library while the panel is open so the first tap connects sooner.
  useEffect(()=>aiSharing?.subscribe(()=>{
    if (aiSharing && !aiSharing.allowed('voice') && (state.current==='live' || state.current==='connecting')) requestStop('user');
  }),[requestStop]);
  useEffect(() => { if ((!aiSharing || aiSharing.allowed('voice')) && active && config?.available) void import('@daily-co/daily-js').catch(() => {}); }, [active, config?.available]);
  useEffect(() => {
    if (mediaState !== 'live' || (currentSession.current?.allowanceLimited && !currentSession.current.purpose)) return;
    const tick = () => { const end = Math.min(joinedDeadline.current || Infinity, deadline(currentSession.current?.expiresAt) || Infinity); const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000)); setRemaining(Number.isFinite(seconds) ? seconds : null); if (seconds <= 0) requestStop('limit'); };
    tick(); const timer = window.setInterval(tick, 250); return () => clearInterval(timer);
  }, [mediaState, requestStop]);
  useEffect(() => { if (mediaState === 'idle') return; const warn = (event: BeforeUnloadEvent) => event.preventDefault(); window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [mediaState]);

  /** One tap: close any unfinished conversation, then start a new one once the server confirms it ended. */
  function startNew() {
    const owner = client.current;
    if (!owner || !active || disabled || testing || state.current === 'connecting' || state.current === 'live' || !config?.available) return;
    setError('');
    if (!currentRecovery.current || missing) { void connect('start'); return; }
    const value = currentSession.current;
    fresh.current = true; setFreshWaiting(true); setPolls(0);
    freshUntil.current = Math.max(Date.now(), (deadline(value?.expiresAt) || 0)) + CLOSE_GRACE_MS;
    stopRequested.current = true;
    setNotice('Closing your last conversation, then starting a new one…');
    if (value && !terminal(value)) { changeState('ending'); void finish(owner, value); }
    else void checkCurrent();
  }
  const connectNow = useRef<(intent: 'start' | 'resume', oneTap?: OneTapStart, approvedQuote?: VoiceConfig) => Promise<void>>(async () => {});
  connectNow.current = connect;
  useEffect(() => {
    if (!fresh.current || mediaState !== 'idle' || !active || !config?.available) return;
    if (!recovery || missing) { fresh.current = false; setFreshWaiting(false); stopRequested.current = false; void connectNow.current('start'); }
  }, [mediaState, recovery, missing, active, config?.available]);

  useEffect(() => {
    const owner = client.current;
    if (!active || !owner || !startIntent || !canShowLiveControls) return;
    let mounted = true;
    let cancelQuote: (() => void) | undefined;
    const stillPresent = () => mounted && alive.current && client.current === owner
      && entry.current.startIntent === startIntent && entry.current.active && !entry.current.disabled
      && !entry.current.testing && !entry.current.intakeInterview && !entry.current.historyOnly
      && document.visibilityState === 'visible' && voiceStartIntentHasOwner(startIntent);
    // The tap must be claimed promptly. Reading a system permission sheet
    // after that claim is not an expired tap. Reprice a delayed grant below.
    const stillCurrent = () => stillPresent() && voiceStartIntentIsCurrent(startIntent);
    // React's development effect rehearsal finishes before this microtask. A
    // consumed click may never be used again after a remount or recovery.
    queueMicrotask(() => {
      if (!mounted || !claimVoiceStartIntent(startIntent)) return;
      if (!stillCurrent() || state.current !== 'idle' || currentRecovery.current || connecting.current || reading.current) return;
      try {
        if (recoveryCleanup.current && !clearTerminalRecovery(owner, recoveryCleanup.current)) return;
        if (owner.readPending()) return;
        const controller = new AbortController();
        const finishQuote = () => {
          window.clearTimeout(expiry);
          document.removeEventListener('visibilitychange', visibilityChanged);
          if (cancelOneTapQuote.current !== cancelQuote) return false;
          cancelOneTapQuote.current = null;
          if (!alive.current || client.current !== owner) return false;
          setCheckingOneTap(false);
          return true;
        };
        cancelQuote = () => {
          controller.abort();
          if (finishQuote()) setNotice(REVIEW_VOICE);
        };
        const visibilityChanged = () => { if (document.visibilityState !== 'visible') cancelQuote?.(); };
        const expiry = window.setTimeout(cancelQuote, Math.max(0, startIntent.expiresAt - performance.now()));
        cancelOneTapQuote.current = cancelQuote;
        document.addEventListener('visibilitychange', visibilityChanged);
        setCheckingOneTap(true);
        setError('');
        setNotice('Checking your voice allowance…');
        void reloadAllowance(owner, controller).then(quote => {
          if (!finishQuote()) return;
          if (!stillCurrent() || controller.signal.aborted) { setNotice(REVIEW_VOICE); return; }
          if (!quote) { setNotice('The voice allowance could not be checked. Check voice availability to try again.'); return; }
          if (!voiceQuoteFitsDisplayed(quote, startIntent.displayedQuote)) {
            setNotice(!quote.available ? 'Voice is unavailable. You can still use Text or Record.'
              : quote.startError ? 'Check your allowance before starting voice.' : REVIEW_ALLOWANCE);
            return;
          }
          void connectNow.current('start', { intent: startIntent, quote, stillCurrent: stillPresent });
        });
      } catch (cause) { setError(voiceError(cause)); }
    });
    return () => {
      mounted = false;
      cancelQuote?.();
      if (preparingOneTap.current?.intent === startIntent) preparingOneTap.current.cancel();
    };
  }, [active, startIntent, canShowLiveControls, clearTerminalRecovery, reloadAllowance]);

  // A consent action belongs to the specific visible Talk entry that
  // requested it. Changing account, view or coach cancels that action.
  const cancelVoiceReview = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    cancelVoiceReview.current?.();
    cancelVoiceReview.current = null;
  }, [active, compact, canShowLiveControls, disabled, testing, intakeInterview, historyOnly, startIntent, assistantName, setupRevision, includeSetup]);

  async function connect(intent: 'start' | 'resume', oneTap?: OneTapStart, approvedQuote?: VoiceConfig) {
    const owner = client.current;
    const quote = oneTap?.quote ?? config;
    if (!owner || !active || historyOnly || disabled || testing || connecting.current || state.current !== 'idle' || !quote?.available) return;
    const intakeStep = embedded && baseConfig?.intakeQuote ? interviewStartField : undefined;
    if (intent === 'start' && (interviewUnavailable || quote.audioFits === false)) return;
    if (intent === 'resume' && embedded && (currentRecovery.current?.purpose !== 'intake' || currentSession.current?.purpose !== 'intake')) return;
    if (intent === 'start' && ((!oneTap && checkingAllowance) || quote.startError || (intakeInterview && !quote.intakeAvailable))) return;
    if (intent === 'start' && currentRecovery.current && !missing) return;
    if (intent === 'resume' && (!currentRecovery.current || !currentSession.current || terminal(currentSession.current))) return;
    if (intent === 'start' && recoveryCleanup.current && !clearTerminalRecovery(owner, recoveryCleanup.current)) return;
    if (oneTap) {
      try { if (!oneTap.stillCurrent() || owner.readPending()) return; }
      catch (cause) { setError(voiceError(cause)); return; }
    }
    if (approvedQuote && !voiceQuoteFitsDisplayed(quote, approvedQuote)) { setNotice(REVIEW_ALLOWANCE); return; }
    if (aiSharing && !aiSharing.allowed('voice')) {
      if (intent === 'start' && !intakeInterview && !approvedQuote) {
        const guard = aiSharing;
        const generationAtTap = generation.current;
        const cancel = guard.reviewVoice(() => {
          if (cancelVoiceReview.current !== cancel) return;
          cancelVoiceReview.current = null;
          if (!alive.current || client.current !== owner || generationAtTap !== generation.current
            || !entry.current.active || entry.current.disabled || entry.current.testing || entry.current.intakeInterview
            || entry.current.historyOnly || entry.current.startIntent !== startIntent || document.visibilityState !== 'visible'
            || !guard.allowed('voice') || (oneTap && !oneTap.stillCurrent())) return;
          void connectNow.current('start', oneTap, quote);
        });
        cancelVoiceReview.current = cancel;
      } else aiSharing.check('voice');
      if (compact) setExplicitStart(true);
      setNotice(embedded ? 'Microphone off. Tap Start interview when you’re ready.' : 'Microphone off. Tap Start conversation when you’re ready.');
      return;
    }
    setCompactEndedId(null);
    connecting.current = true; stopRequested.current = false; stopCause.current = null; setError(''); setNotice('Waiting for microphone permission and startup…'); setPolls(0); changeState('connecting');
    const token = ++generation.current, controller = new AbortController(); acquisition.current = controller;
    let dispatched = false;
    let quoteExpiresAt = oneTap?.intent.expiresAt ?? performance.now() + VOICE_QUOTE_FRESHNESS_MS;
    let dispatchQuote = quote;
    const startupCurrent = () => alive.current && client.current === owner && token === generation.current && !controller.signal.aborted;
    const stopUnstartedOneTap = () => {
      if (!oneTap || oneTap.stillCurrent() || dispatched || acquisition.current !== controller || !alive.current) return false;
      stopLocal(); changeState('idle'); setMissing(true); setNotice('Microphone off. No paid voice request was sent.');
      return true;
    };
    const preparation = oneTap ? { intent: oneTap.intent, cancel: stopUnstartedOneTap } : null;
    if (preparation) preparingOneTap.current = preparation;
    const refreshTerms = async () => {
      setNotice('Checking your voice allowance…');
      const updated = await reloadAllowance(owner);
      const freshQuote = intakeStep ? updated?.intakeQuote : updated;
      if (!startupCurrent() || stopUnstartedOneTap()) return false;
      if (!freshQuote || !voiceQuoteFitsDisplayed(freshQuote, quote)
        || entry.current.intakeInterview !== intakeInterview || (intakeInterview && !freshQuote.intakeAvailable)
        || (intakeStep && (freshQuote.maxSeconds !== quote.maxSeconds || freshQuote.reservedMicros !== quote.reservedMicros))
        || !entry.current.active || entry.current.disabled || entry.current.testing || entry.current.historyOnly
        || document.visibilityState !== 'visible' || stopRequested.current
        || (aiSharing && !aiSharing.allowed('voice'))) {
        stopLocal();
        changeState('idle');
        setExplicitStart(true);
        setNotice(freshQuote?.startError ? voiceBlock(freshQuote) : intakeStep ? 'Microphone off. Check the updated interview time and allowance before starting.'
          : freshQuote && !voiceQuoteFitsDisplayed(freshQuote, quote) ? REVIEW_ALLOWANCE : REVIEW_VOICE);
        return false;
      }
      quoteExpiresAt = performance.now() + VOICE_QUOTE_FRESHNESS_MS;
      dispatchQuote = freshQuote;
      return true;
    };
    try {
      // The one-tap route has just rechecked its quote. Manual starts and
      // consent retries also need a fresh fit before capturing any audio.
      if (intent === 'start' && (approvedQuote || (!oneTap && (quote.audioFits === true || intakeStep))) && !(await refreshTerms())) return;
      setExplicitStart(false);
      // The explicit start saves its id before capture; denied permission never sends it.
      const shareSetup = !oneTap && !compact && !intakeInterview && hasCompleteSetup && includeSetup;
      const saved = intent === 'start' ? owner.prepare(intakeInterview ? 'intake' : undefined, shareSetup, missing) : currentRecovery.current!;
      // A prepared request has no server session. Keep it out of recovery UI,
      // pageshow polling and future one-tap guards until dispatch is possible.
      locallyUnsent.current = !!saved.localOnly;
      if (intent === 'start' && terminal(currentSession.current)) { currentSession.current = null; setSession(null); }
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Voice needs a supported browser with microphone access over HTTPS.');
      setNotice('Waiting for microphone permission and startup…');
      // Mobile may show both native and website permission sheets. This is
      // only the cancellable capture wait, before any paid call is requested.
      const mic = await acquireMicrophone(constraints => navigator.mediaDevices.getUserMedia(constraints), microphoneConstraints(inputDevice),
        detectPlatform() === 'desktop' ? 12000 : 60000, controller.signal);
      if (!alive.current || client.current !== owner || token !== generation.current) { mic.getTracks().forEach(track => track.stop()); return; }
      microphone.current = mic;
      if (stopUnstartedOneTap()) return;
      if (aiSharing && !aiSharing.allowed('voice')) throw Error('Talk permission ended.');
      const Daily = (await import('@daily-co/daily-js')).default;
      if (!alive.current || client.current !== owner || token !== generation.current) return;
      if (stopUnstartedOneTap()) return;
      const track = mic.getAudioTracks()[0];
      if (!track || track.readyState !== 'live') throw Error('The microphone stopped before the call connected.');
      track.enabled = true;
      const call = Daily.createCallObject({ audioSource: track, videoSource: false, startVideoOff: true, startAudioOff: false });
      transport.current = call;
      setNotice('Preparing the audio connection…');
      let loadTimer = 0;
      try {
        await Promise.race([call.load(), new Promise((_, reject) => { loadTimer = window.setTimeout(() => reject(Error('The audio connection could not prepare. Check your network and try again.')), 12000); })]);
      } finally { clearTimeout(loadTimer); }
      if (!alive.current || client.current !== owner || token !== generation.current || transport.current !== call || stopRequested.current) return;
      if (stopUnstartedOneTap()) return;
      // Recheck the original terms after a slow OS permission prompt or
      // transport load. Never start a larger hold off a stale displayed quote.
      if (intent === 'start' && performance.now() >= quoteExpiresAt && !(await refreshTerms())) return;
      if (!startupCurrent() || transport.current !== call || stopRequested.current || stopUnstartedOneTap()) return;
      if (track.readyState !== 'live') throw Error('The microphone stopped before the call connected.');
      if (aiSharing && !aiSharing.allowed('voice')) throw Error('Talk permission ended.');
      currentRecovery.current = saved; setRecovery(saved);
      dispatched = true; locallyUnsent.current = false; setIncludeSetup(false);
      setNotice(intent === 'resume' ? 'Reopening the same saved conversation…' : 'Starting the saved voice request…');
      const value = intent === 'resume' ? await owner.recover(saved.requestId)
        : await owner.start(saved.requestId, dispatchQuote.allowanceLimited ? dispatchQuote.reservedMicros : undefined, oneTap?.intent.clockPeriod, intakeStep);
      if (!alive.current || client.current !== owner || token !== generation.current || stopRequested.current) {
        if (!terminal(value)) { if (alive.current && client.current === owner) { currentSession.current = value; setSession(value); void finish(owner, value); } else owner.endOnPageHide(value.sessionId); }
        return;
      }
      remember(value, owner);
      if (terminal(value)) return;
      if (value.state !== 'live' || !value.webCallUrl) { stopLocal(); changeState(value.state === 'ending' ? 'ending' : 'idle'); setNotice('Microphone off. The saved request has not confirmed a joinable conversation. Check its status.'); return; }
      if (embedded && (value.purpose !== 'intake' || value.includedSetup || !value.callId ||
        value.signupCreditMicros !== (intent === 'start' ? quote.signupCreditMicros : session?.signupCreditMicros) ||
        (intent === 'start' && (value.intakeStep !== intakeStep || !value.allowanceLimited ||
          !value.reservedMicros || value.reservedMicros > quote.reservedMicros || value.maxSeconds > quote.maxSeconds)))) {
        throw Error('Interview details changed. Microphone off. Please check the new terms.');
      }
      if (!track || track.readyState !== 'live') throw Error('The microphone stopped before the call connected. Microphone off; tap Start conversation to try again.');
      const current = () => alive.current && client.current === owner && token === generation.current && transport.current === call;
      transcriptIds.current.clear(); setProvisional([]); remoteEnd.current = '';
      if (!entry.current.compact) setOpened(null);
      let turnIndex = 0, lastCaption = '';
      if (embedded && value.purpose === 'intake' && value.callId) {
        reviewCandidate.current = { sessionId:value.sessionId, providerId:value.callId };
        const publicSession = {...value};
        delete publicSession.webCallUrl;
        delete publicSession.callId;
        interview.current.onInterviewStart?.(publicSession);
        if (!current() || stopRequested.current) return;
      }
      call.on('track-started', event => {
        if (!current() || event?.track.kind !== 'audio' || event.participant?.local) return;
        const element = new Audio(); element.autoplay = true; element.srcObject = new MediaStream([event.track]);
        const player = { element, participantId: event.participant?.session_id };
        players.current.set(event.track.id, player);
        playRemoteAudio(call, event.track.id, player);
      });
      call.on('track-stopped', event => {
        if (!current() || !event) return;
        const player = players.current.get(event.track.id);
        if (!player) return;
        player.element.pause(); player.element.srcObject = null; players.current.delete(event.track.id);
        if (!players.current.size) {
          window.clearTimeout(speakingHold.current);
          setAssistantSpeaking(false); setAudioBlocked(false);
        }
      });
      call.on('remote-participants-audio-level', event => {
        if (!current() || state.current !== 'live' || !event?.participantsAudioLevel) return;
        for (const { element, participantId } of players.current.values()) {
          if (!participantId || element.paused) continue;
          const level = event.participantsAudioLevel[participantId];
          if (!Number.isFinite(level) || level < REMOTE_SPEECH_LEVEL) continue;
          setAssistantSpeaking(true);
          window.clearTimeout(speakingHold.current);
          speakingHold.current = window.setTimeout(() => {
            if (current()) setAssistantSpeaking(false);
          }, REMOTE_SPEECH_HOLD_MS);
          break;
        }
      });
      call.on('app-message', event => {
        if (!current()) return;
        let data = event?.data; if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
        if (data && typeof data === 'object' && data.type === 'status-update' && data.status === 'ended') {
          remoteEnd.current = typeof data.endedReason === 'string' ? data.endedReason.slice(0, 200) : 'ended';
          requestStop(remoteEnd.current === 'exceeded-max-duration' ? 'limit' : remoteEnd.current === 'silence-timed-out' ? 'silence' : undefined); return;
        }
        if (!data || typeof data !== 'object' || data.type !== 'transcript' || data.transcriptType !== 'final' || !['user', 'assistant'].includes(data.role) || typeof data.transcript !== 'string') return;
        const text = data.transcript.trim().slice(0, 10000); if (!text) return;
        const rawId = data.id || data.messageId || data.transcriptId;
        // Without a provider ID, suppress only adjacent duplicate captions. A
        // new question permits an identical reply ("skip", "no", etc.).
        const caption = `${data.role}:${text}`;
        const providerId = typeof rawId === 'string' && rawId.length <= 200 && rawId;
        if (embedded && !providerId && caption === lastCaption) return;
        const id = embedded ? (providerId ? `${data.role}:${providerId}` : `caption:${++turnIndex}`) : providerId || caption;
        if (transcriptIds.current.has(id)) return; transcriptIds.current.add(id);
        lastCaption = caption;
        if (embedded && value.purpose === 'intake' && interview.current.embedded && entry.current.active
          && !stopRequested.current && (!aiSharing || aiSharing.allowed('voice'))) {
          try { owner.assert(); } catch { return; }
          interview.current.onInterviewTurn?.({role:data.role, text, id, sessionId:value.sessionId});
        }
        if (data.role === 'user' && !value.purpose && !value.includedSetup) {
          const intent = missedCallVoiceIntent(data.transcript);
          if (intent) setCallReviewIntent({ sessionId: value.sessionId, generation: sessionSnapshot().generation, intent, snapshot: value.reviewSnapshot });
        }
        setProvisional(previous => [...previous, { role: data.role, text }].slice(-100));
      });
      call.on('left-meeting', () => { if (current()) requestStop(); });
      // The assistant leaving the room means the provider ended the call.
      call.on('participant-left', event => { if (current() && !event?.participant?.local) { remoteEnd.current ||= 'assistant-left'; requestStop(); } });
      call.on('error', () => { if (current()) { setError('The audio connection was interrupted. Microphone off; checking this saved conversation.'); requestStop(); } });
      setNotice(`Connecting your microphone to ${assistantName}…`);
      let joinTimer = 0;
      try {
        if (aiSharing && !aiSharing.allowed('voice')) throw Error('Talk permission ended.');
        await Promise.race([call.join({ url: value.webCallUrl }), new Promise((_, reject) => { joinTimer = window.setTimeout(() => reject(Error('The audio connection did not open in time. Microphone off; tap Start conversation to try again.')), JOIN_LIMIT_MS); })]);
      } finally { clearTimeout(joinTimer); }
      if (!current() || stopRequested.current) { try { await call.destroy(); } catch { /* Local audio was already stopped. */ } return; }
      if (aiSharing && !aiSharing.allowed('voice')) throw Error('Talk permission ended.');
      await call.setLocalAudio(true);
      if (!current() || stopRequested.current) return;
      joinedDeadline.current = value.allowanceLimited && !value.purpose ? 0 : Date.now() + value.maxSeconds * 1000;
      joinedCall.current = value.sessionId;
      joinedInCompact.current = entry.current.compact;
      setMuted(false); changeState('live'); setNotice('Microphone live.');
      try {
        void call.startRemoteParticipantsAudioLevelObserver(REMOTE_AUDIO_INTERVAL_MS).catch(() => {});
      } catch { /* The orb stays in its listening state if audio levels are unavailable. */ }
    } catch (cause) {
      if (!alive.current || client.current !== owner || token !== generation.current) return;
      stopLocal();
      if (embedded && dispatched && intent === 'start' && cause instanceof AccountRequestError && cause.code === 'voice_allowance_refresh_required') {
        // The server rejected the hold before dispatch. Keep the durable request
        // ID, show the new terms and require a fresh tap. Never fall back to paid.
        setMissing(true); changeState('idle');
        setNotice('Microphone off. Check the updated interview time and allowance before starting.');
        void reloadAllowance(owner);
        return;
      }
      setError(dispatched ? voiceError(cause) : microphoneMessage(cause as Error));
      if (dispatched && currentSession.current && !terminal(currentSession.current)) { stopRequested.current = true; changeState('ending'); void finish(owner, currentSession.current); }
      else { changeState('idle'); if (!dispatched && intent === 'start') setMissing(true); setNotice(dispatched ? 'Microphone off. This request may have started. Check its saved status; it will not be sent again automatically.' : 'Microphone off. No paid voice request was sent.'); }
    } finally {
      connecting.current = false; if (acquisition.current === controller) acquisition.current = null;
      if (preparingOneTap.current === preparation) preparingOneTap.current = null;
    }
  }

  const updateSavedConversation = useCallback((value: VoiceSession) => {
    if (currentSession.current?.sessionId === value.sessionId && currentSession.current.state === 'ended') {
      currentSession.current = value;
      setSession(value);
    }
    setOpened(previous => previous?.sessionId === value.sessionId ? value : previous);
  }, []);

  function showConversation(value: VoiceSession, trigger?: HTMLButtonElement) {
    conversationSelection.current++;
    setOpened(value);
    setSavedFocus({ sessionId: value.sessionId, trigger });
  }

  function closeConversation() {
    conversationSelection.current++;
    const trigger = savedFocus?.sessionId === opened?.sessionId ? savedFocus?.trigger : null;
    const destination = trigger?.isConnected && trigger.getClientRects().length ? trigger : historyHeading.current;
    setOpened(null);
    setSavedFocus(null);
    destination?.focus({ preventScroll: true });
    destination?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  useEffect(() => {
    if (!active || !savedFocus || savedFocus.sessionId !== opened?.sessionId) return;
    if (savedCard.current) savedCard.current.scrollTop = 0;
    savedHeading.current?.focus({ preventScroll: true });
    savedCard.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [active, savedFocus, opened?.sessionId]);

  async function open(row: VoiceSession, trigger?: HTMLButtonElement) {
    const owner = client.current; if (!owner || checking) return;
    const selection = conversationSelection.current;
    setChecking(true); setError('');
    try {
      const value = await owner.status(row.sessionId);
      if (!alive.current || client.current !== owner) return;
      if (value.sessionId !== row.sessionId || value.state !== 'ended') throw Error('The saved conversation could not be verified. Refresh history and try again.');
      updateSavedConversation(value);
      reviewInterview(value, owner);
      if (trigger && selection === conversationSelection.current) showConversation(value, trigger);
    }
    catch (cause) { if (alive.current && client.current === owner) setError(voiceError(cause)); }
    finally { if (alive.current && client.current === owner) setChecking(false); }
  }
  // Bell links carry no transcript. Read the selected result again under
  // the current sign-in and never open a new call or restart its microphone.
  const selectedResult = compactReceiptHost?.result;
  const consumeResult = useRef(compactReceiptHost?.consumeResult);
  consumeResult.current = compactReceiptHost?.consumeResult;
  const lastLink = useRef<typeof selectedResult>();
  useEffect(() => {
    if (!historyOnly || !active || !selectedResult || lastLink.current === selectedResult) return;
    lastLink.current = selectedResult;
    const owner = client.current;
    const { sessionId, generation } = selectedResult;
    consumeResult.current?.();
    if (!owner || sessionSnapshot().generation !== generation) return;
    const serial = ++conversationSelection.current;
    const current = () => alive.current && client.current === owner && serial === conversationSelection.current
      && sessionSnapshot().generation === generation;
    setOpened(null);
    setSavedFocus(null);
    setCompactEndedId(null);
    setError('');
    void owner.status(sessionId).then(value => {
      if (!current()) return;
      if (value.sessionId !== sessionId || value.state !== 'ended' || value.includedSetup || value.purpose) {
        throw Error('Unverified conversation');
      }
      updateSavedConversation(value);
      setOpened(value);
      setSavedFocus({ sessionId });
    }).catch(() => {
      if (current()) setError('Couldn’t open that recap. Refresh voice history and try again.');
    });
  }, [historyOnly, active, selectedResult, updateSavedConversation]);

  const pending = !!recovery && !terminal(session);
  const canResume = pending && session?.state === 'live' && mediaState === 'idle';
  const startAgain = session?.state === 'ended' && mediaState === 'idle';
  const canRetryCompact = compact && mediaState === 'idle' && !checkingOneTap
    && (missing || session?.reason === 'voice_not_dispatched');
  const allowanceVoice = !!config?.allowanceLimited || !!session?.allowanceLimited;
  const startDisabled = !active || disabled || testing || checking || checkingAllowance || !config?.available || !!config.startError || interviewUnavailable || (intakeInterview && !config.intakeAvailable);
  const activeHold = session?.allowanceLimited && !terminal(session) ? session.reservedMicros : undefined;
  const wrappingUp = mediaState === 'live' && remaining !== null && remaining <= WRAP_UP_SECONDS;
  const result = opened?.state === 'ended' ? opened.result : null;
  const openedDate = opened?.createdAt || result?.startedAt;
  // A status refresh may omit the Library link present on the account list.
  const openedSource = opened?.documentId ?? rows.find(row => row.sessionId === opened?.sessionId)?.documentId;
  const receiptSession = !compact && compactEndedId && session?.sessionId === compactEndedId && session.state === 'ended' ? session : null;
  const receiptPending = receiptSession?.postCall?.state === 'awaiting_evidence';
  // A dismissed or expired toast must not cancel the server evidence check.
  const pendingTalk = session?.state === 'ended' && session.postCall?.state === 'awaiting_evidence'
    && !session.purpose && !session.includedSetup ? session : null;
  const awaitingEvidence = pendingTalk ?? (opened?.postCall?.state === 'awaiting_evidence' ? opened : null);
  // Transcript-only results omit the empty post-call object during validation.
  const readyTalk = session?.state === 'ended' && !session.postCall?.state && (session.postCall || hasSpeech(session))
    && !session.purpose && !session.includedSetup ? session.sessionId : undefined;
  const announcedTalk = useRef<string>();
  const expiredPending = useRef<string>();
  useEffect(() => {
    if (!readyTalk || announcedTalk.current === readyTalk) return;
    announcedTalk.current = readyTalk;
    // A late result gets a fresh display window after automatic expiry.
    // Never override an explicit dismissal, a new call or an open recap.
    if (expiredPending.current === readyTalk && !compact && !historyOnly) setCompactEndedId(readyTalk);
    expiredPending.current = undefined;
    notifyDataChanged('call-review');
  }, [readyTalk, compact, historyOnly]);
  const evidenceSession = awaitingEvidence?.sessionId;
  const evidenceExpiresAt = awaitingEvidence ? deadline(awaitingEvidence.expiresAt) : 0;
  const settledSession = opened?.sessionId === session?.sessionId ? opened : session;
  const awaitingDetails = settledSession?.postCall?.state === 'awaiting_evidence';
  const savedSpeech = hasSpeech(settledSession);
  const finishedConversation = startAgain ? settledSession : null;
  const canViewFinished = savedSpeech || awaitingDetails || !!(settledSession?.postCall && !settledSession.postCall.state);
  const activitySessionId = settledSession?.postCall?.exercise?.state === 'saved' || (settledSession?.postCall?.steps && 'total' in settledSession.postCall.steps)
    ? settledSession.sessionId : undefined;
  const notifiedActivity = useRef<string | null>(null);
  useEffect(() => {
    if (!activitySessionId || activitySessionId === notifiedActivity.current) return;
    notifiedActivity.current = activitySessionId;
    notifyDataChanged('exercise');
  }, [activitySessionId]);
  const member = settledSession?.postCall?.memberUpdates;
  const memberSessionId = settledSession?.sessionId;
  const notifiedMember = useRef<string | null>(null);
  useEffect(() => {
    if (!memberSessionId || !member?.saved.length || memberSessionId === notifiedMember.current) return;
    notifiedMember.current = memberSessionId;
    if (member.saved.includes('meal')) notifyDataChanged('food');
    if (member.saved.some(kind => kind === 'win' || kind === 'loss')) notifyDataChanged('outcome');
  }, [member,memberSessionId]);
  const finishedStatus = [callActivityMessage(settledSession?.postCall),memberUpdateMessage(member),
    member?.review.length ? 'Check the remaining items in your recap.' : ''].filter(Boolean).join(' ') || (savedSpeech ? 'The provider-fetched transcript is saved to your account.'
    : awaitingDetails ? 'The voice service is still preparing the transcript and post-call details.' : 'No speech transcript was returned.');
  const resultMessages = result?.messages || [];
  // History does not carry a speaker identity. Switching coaches must never relabel earlier replies.
  const liveTranscriptText = result && hasSpeech(opened)
    ? (resultMessages.length
      ? resultMessages.filter(m => m.message.trim()).map(m => `${m.role === 'user' ? 'You' : 'Assistant'}: ${m.message.trim()}`).join('\n')
      : (result.transcript || '').trim())
    : '';
  const expireReceipt = useCallback((id: string) => {
    if (currentSession.current?.sessionId === id && currentSession.current.postCall?.state === 'awaiting_evidence') {
      expiredPending.current = id;
    }
    setCompactEndedId(current => current === id ? null : current);
  }, []);
  const receiptSpeech = hasSpeech(receiptSession);
  const receiptCanOpen = receiptSpeech || receiptPending || !!(receiptSession?.postCall && !receiptSession.postCall.state);
  const recap = receiptSession?.postCall;
  const verifiedBatch = recap?.review?.receipt?.newlyMarked;
  const recapMessage = [
    callActivityMessage(recap),
    recap?.suggestedUpdatePreviews.some(line => line.startsWith('Meal: ')) ? 'Meal suggested. Check Food log before adding.' : '',
    (recap?.activityReview?.steps || recap?.activityReview?.exercise) ? 'Check your activity before saving.' : '',
    verifiedBatch !== undefined ? (verifiedBatch === 1 ? '1 missed call marked reviewed.' : `${verifiedBatch} missed calls marked reviewed.`)
      : recap?.review?.state === 'pending_confirmation' ? 'Missed calls still need confirmation.' : '',
  ].filter(Boolean).join(' ');
  const receiptMessage = recapMessage || (receiptSession?.reason === 'voice_no_customer_audio' ? 'No microphone audio received.'
    : receiptPending ? 'Transcript still processing.' : receiptSpeech ? 'Conversation saved.'
    : receiptCanOpen ? 'Post-call details available.' : 'No speech transcript was returned.');
  const receipt = compactReceiptHost?.element ? <CompactVoiceReceipt target={compactReceiptHost.element}
    sessionId={receiptSession?.sessionId}
    message={receiptSession ? receiptMessage : undefined}
    action={receiptCanOpen ? receiptPending && !receiptSpeech ? 'View conversation status' : 'View this conversation' : undefined}
    onExpire={expireReceipt}
    onDismiss={() => {
      compactReceiptHost.restoreFocus();
      setCompactEndedId(null);
    }}
    onOpen={() => {
      if (!receiptSession || !client.current) return;
      try { client.current.assert(); } catch { return; }
      showConversation(receiptSession);
      setCompactEndedId(null);
      compactReceiptHost.openHistory();
    }}/> : null;
  useEffect(() => {
    if (!opened || opened.purpose || opened.includedSetup || opened.sessionId !== session?.sessionId || opened.postCall?.state || !client.current) return;
    const review = opened.postCall?.review;
    if (review && review.state !== 'pending_confirmation') return;
    const intent = review ? { kind: 'review' as const, count: review.requestedCount ?? null }
      : savedMissedCallVoiceIntent(result?.messages || []);
    if (!intent) return;
    try {
      client.current.assert();
      setCallReviewIntent({ sessionId: opened.sessionId, generation: sessionSnapshot().generation, intent, snapshot: opened.reviewSnapshot });
    } catch { /* The saved conversation belongs to the previous sign-in. */ }
  }, [opened, result, session?.sessionId]);
  useEffect(() => {
    const owner = client.current;
    if ((!active && !pendingTalk) || !owner || !evidenceSession) return;
    const until = evidenceExpiresAt + POST_CALL_EVIDENCE_GRACE_MS;
    if (Date.now() + POST_CALL_CHECK_MS > until) return;
    let ended = false;
    let timer: number;
    const check = async () => {
      try {
        const value = await owner.status(evidenceSession);
        if (ended || !alive.current || client.current !== owner) return;
        if (value.sessionId === evidenceSession && value.state === 'ended') {
          updateSavedConversation(value);
          if (value.postCall?.state !== 'awaiting_evidence') return;
        }
      } catch { /* Keep the known pending state and let the owner check again. */ }
      if (!ended && Date.now() + POST_CALL_CHECK_MS <= until) timer = window.setTimeout(check, POST_CALL_CHECK_MS);
    };
    timer = window.setTimeout(check, POST_CALL_CHECK_MS);
    return () => { ended = true; clearTimeout(timer); };
  }, [active, pendingTalk, evidenceSession, evidenceExpiresAt, updateSavedConversation]);
  const canReport = useLab('reply-reports') && active;
  const voiceCards = useLab('voice-save-cards');
  const missedCallReview = <VoiceMissedCallReview signal={callReviewIntent} settled={settledSession?.postCall?.review ? { sessionId: settledSession.sessionId, review: settledSession.postCall.review } : undefined} onConfirmed={(sessionId, { receipt, currentPendingCount }) => {
    const owner = client.current;
    if (!owner || !alive.current) return;
    if (opened?.sessionId === sessionId && opened.reviewSnapshot) {
      void owner.status(sessionId).then(value => {
        if (alive.current && client.current === owner && value.sessionId === sessionId && value.state === 'ended') updateSavedConversation(value);
      }).catch(() => { /* Verified app receipt stays visible until the next history read. */ });
    }
    if (state.current !== 'live' || stopRequested.current || currentSession.current?.sessionId !== sessionId
      || Date.now() >= Math.min(joinedDeadline.current || Infinity, deadline(currentSession.current.expiresAt))) return;
    try {
      owner.assert();
      // Vapi's Web SDK uses this same JSON app-message transport. Spoken
      // acknowledgment can be interrupted, so the app always shows its receipt.
      transport.current?.sendAppMessage(JSON.stringify({
        type: 'add-message', triggerResponseEnabled: true,
        message: {
          role: 'system',
          content: `Cupcake app receipt: missed_call_review_mark_all; newlyMarked=${receipt.newlyMarked}; currentPendingCount=${currentPendingCount}`,
        },
      }));
    } catch { /* The verified receipt in the app is independent of voice delivery. */ }
  }}/>;
  function joinedCameraCall(sessionId: string) {
    return alive.current && state.current === 'live' && !stopRequested.current && joinedCall.current === sessionId
      && currentSession.current?.sessionId === sessionId
      && Date.now() < Math.min(joinedDeadline.current || Infinity, deadline(currentSession.current.expiresAt))
      ? transport.current : null;
  }

  function liveCameraTransport(sessionId: string) {
    return entry.current.active && entry.current.compact && document.visibilityState === 'visible'
      ? joinedCameraCall(sessionId) : null;
  }

  async function shareCameraFrame(jpeg: Blob, signal: AbortSignal, manual: boolean, last: boolean,
    onWaiting: (observation: string) => void) {
    const owner = client.current;
    const id = session?.sessionId;
    const call = id && liveCameraTransport(id);
    if (!id || !owner || !call) throw new DOMException('Call closed.', 'AbortError');
    let observation: string;
    try {
      observation = await owner.describeScene(id, jpeg, signal);
    } catch (cause) {
      if (signal.aborted || client.current !== owner || liveCameraTransport(id) !== call) {
        throw new DOMException('Sharing stopped.', 'AbortError');
      }
      if (cause instanceof AccountRequestError) {
        const limit = /budget|allowance|exhausted|camera_limit/.test(cause.code);
        if (cause.code === 'voice_scene_unconfirmed' || cause.code === 'voice_scene_in_progress') throw cause;
        throw new LiveCallCameraUnavailableError(limit
          ? 'Camera allowance reached for this call. You can keep talking.'
          : 'Cupcake couldn’t read this view. You can keep talking.');
      }
      throw cause;
    }
    const checkSharing = () => {
      signal.throwIfAborted();
      owner.assert();
      if (client.current !== owner || liveCameraTransport(id) !== call) throw new DOMException('Call changed.', 'AbortError');
      if (aiSharing && !aiSharing.allowed('camera')) throw new DOMException('Sharing stopped.', 'AbortError');
    };
    checkSharing();
    const acknowledge = manual || lastSharedCameraSession.current !== id;
    // Don't silently discard the first reply request if the analysis came
    // back mid-sentence. Keep that single frame in flight until a pause.
    if (acknowledge && speaking.current) {
      onWaiting(observation);
      // Sustained background audio can look like speech. It must never
      // prevent a handoff, or block new views for the rest of the call.
      const sendBy = performance.now() + VOICE_FRAME_GAP_MS;
      while (speaking.current && performance.now() < sendBy) {
        await new Promise(resolve => window.setTimeout(resolve, REMOTE_AUDIO_INTERVAL_MS));
        checkSharing();
      }
    }
    try {
      call.sendAppMessage(sceneMessage(observation, acknowledge, last));
    } catch {
      return { observation, dispatch: 'failed' } as const;
    }
    // The final view already reports that sharing has ended. A second message
    // here used to invalidate it before the assistant could answer.
    lastSharedCameraSession.current = last ? null : id;
    // Daily accepts a local send. This is not a receipt from the voice model.
    return { observation, dispatch: acknowledge ? 'submitted' : 'context' } as const;
  }

  function cameraSharingChanged(sharing: boolean) {
    if (sharing || !session || lastSharedCameraSession.current !== session.sessionId) return;
    const call = joinedCameraCall(session.sessionId);
    lastSharedCameraSession.current = null;
    if (call) {
      try {
        call.sendAppMessage(JSON.stringify({type:'add-message', triggerResponseEnabled:false,
          message:{role:'system',content:'The user stopped sharing the camera. Earlier views are past observations. Ask them to share again for a current view.'}}));
      } catch { /* The local camera has already stopped. */ }
    }
  }
  if (embedded) {
    const idle = mediaState === 'idle', live = mediaState === 'live';
    const waiting = pending && !missing;
    const previousCall = waiting && recovery?.purpose !== 'intake';
    const unavailable = !config?.available || !config.intakeAvailable || interviewUnavailable;
    const reviewPending = session?.state === 'ended' && session.sessionId === reviewCandidate.current?.sessionId;
    return <section className="cc-account-voice cc-interview-audio" aria-label="Interview audio">
      {idle && !waiting && <div className="cc-small">
        {checkingAllowance ? <p role="status">Checking interview time and allowance…</p>
          : unavailable ? <p role="status">Voice setup is unavailable. You can still tap through.</p>
          : config.startError ? <p role="status">{voiceBlock(config)}</p>
          : <InterviewHold terms={config}/>}
      </div>}
      {canResume && !previousCall && session?.intakeStep && <InterviewHold terms={session} resume/>}
      {idle && !previousCall && <p className="cc-small">Vapi receives microphone audio. Verified speech stays in voice history. Review your answers before saving to your profile.</p>}
      {live && remaining !== null && <div className="nx-voice-timer" data-wrap-up={wrappingUp}>
        <span role="timer" aria-label="Interview time remaining">{clock(remaining)} left</span>
        {wrappingUp && <span role="status">You can finish by tapping.</span>}
      </div>}
      <div className="cc-action-row">
        {idle && !waiting && !unavailable && !config.startError && <button type="button" className="cc-primary" disabled={startDisabled} onClick={()=>void connect('start')}>
          <Headphones size={17} aria-hidden/>Start interview</button>}
        {idle && !waiting && !checkingAllowance && (unavailable || config.startError) &&
          <button type="button" className="cc-secondary" onClick={()=>{setError('');if(client.current) void reloadAllowance(client.current);}}>Check availability</button>}
        {canResume && !previousCall && session?.purpose==='intake' && <button type="button" className="cc-primary"
          disabled={!active || disabled || checking || !config?.available} onClick={()=>void connect('resume')}>Resume interview</button>}
        {(live || mediaState==='connecting' || (waiting && session && idle && !previousCall)) &&
          <button type="button" className="cc-primary" onClick={stop}><Square size={15} aria-hidden/>{mediaState==='connecting'?'Cancel connection':'End interview'}</button>}
        {live && <button type="button" className="cc-secondary" onClick={toggleMute}><Mic size={16} aria-hidden/>{muted?'Unmute':'Mute'}</button>}
        {live && audioBlocked && <button type="button" className="cc-secondary" onClick={resumeAudio}>Resume audio</button>}
        {waiting && (idle || mediaState==='ending') && <button type="button" className="cc-text-button" disabled={checking} onClick={()=>void checkCurrent()}>Check status</button>}
        {idle && reviewPending && session && <button type="button" className="cc-secondary" disabled={checking} onClick={()=>void open(session)}>Check transcript</button>}
        {onExitInterview && <button type="button" className="cc-text-button" onClick={()=>{
          if(live || mediaState==='connecting') stop();
          onExitInterview();
        }}>Switch to tapping</button>}
      </div>
      <p role="status" className="cc-small">{live && muted ? 'Microphone muted.' : live && audioBlocked ? 'Tap Resume audio to hear Cupcake.'
        : previousCall ? 'Another conversation needs attention. Check it in Talk.'
        : reviewPending ? 'Microphone off. No verified answers yet. Check the transcript or finish by tapping.'
        : notice}</p>
      {error && <p role="alert" className="cc-voice-error">{error}</p>}
    </section>;
  }
  if (compact) {
    const checkingQuote = checkingOneTap || (checkingAllowance && mediaState === 'idle' && !pending);
    const phase: VoiceOrbPhase = checkingQuote ? 'checking' : mediaState !== 'live' ? mediaState
      : muted ? 'muted' : audioBlocked ? 'audio-paused' : assistantSpeaking ? 'speaking' : 'listening';
    const idleMessage = config?.startError
      ? voiceBlock(config)
      : config?.available === false ? 'Live voice is currently unavailable.' : notice;
    const recoveryPending = pending && (mediaState === 'idle' || mediaState === 'ending');
    const canCheckQuote = mediaState === 'idle' && !checkingAllowance && (!!config?.startError || !config?.available);
    const canStartAgain = (explicitStart || (!startIntent && !session)) && !canRetryCompact && !pending && !startDisabled && mediaState === 'idle';
    const hasRecovery = canRetryCompact || recoveryPending || canCheckQuote || canStartAgain || (explicitStart && mediaState === 'idle');
    const recovery = hasRecovery && <div className="cc-action-row cc-voice-orb__recovery">
      {canStartAgain && config?.audioFits && <p className="cc-small">A {config.maxSeconds}-second call fits your allowance. Vapi receives microphone audio and saved context.</p>}
      {canStartAgain && <button type="button" className="cc-primary" onClick={()=>void connect('start')}>Start conversation</button>}
      {(canCheckQuote || canStartAgain || explicitStart) && !pending && mediaState === 'idle' && !checkingAllowance && onTypeInstead &&
        <button type="button" className="cc-secondary" onClick={onTypeInstead}>Type instead</button>}
      {canRetryCompact && <button className="cc-primary" disabled={startDisabled} onClick={() => void connect('start')}><Headphones size={18} aria-hidden="true"/>Try live call again</button>}
      {canResume && <button className="cc-secondary" disabled={!active || disabled || testing || checking || !config?.available} onClick={() => void connect('resume')}><Headphones size={18} aria-hidden="true"/>Resume same conversation</button>}
      {allowanceVoice && pending && session && mediaState === 'idle' && <button className="cc-secondary" disabled={checking} onClick={stop}><Square size={16} aria-hidden="true"/>End saved conversation</button>}
      {!allowanceVoice && (mediaState === 'ending' || (pending && mediaState === 'idle' && !missing)) && <button className="cc-secondary"
        disabled={freshWaiting || !active || disabled || testing || !config?.available} onClick={startNew}>{freshWaiting ? 'Starting after the last one closes…' : 'Start new conversation'}</button>}
      {recoveryPending && <button className="cc-text-button" disabled={checking}
        onClick={() => void checkCurrent()}>{checking ? 'Checking…' : 'Check status now'}</button>}
      {canCheckQuote && <button type="button" className="cc-text-button" onClick={() => {
        if (client.current) { setExplicitStart(true); setError(''); setNotice(REVIEW_VOICE); void reloadAllowance(client.current); }
      }}>{config?.startError ? 'Check allowance' : 'Check voice availability'}</button>}
    </div>;
    const hold = activeHold ?? config?.reservedMicros;
    const details = (mediaState === 'live' || canRetryCompact) && <>
      {hold !== undefined && <p>{mediaState === 'live' ? `Held from your shared AI allowance · ${money(hold)}`
        : `Starting temporarily holds up to ${money(hold)}.`}</p>}
      {supportsTalkCamera() && session?.cameraFrameReserveMicros && <p>{session.cameraFrameLimit ? 'Up to ' + session.cameraFrameLimit + ' views per call. ' : ''}Each view uses up to {money(session.cameraFrameReserveMicros)} of this hold. Selected images go to Cupcake’s image provider. Only the description goes to the call. Use Camera to log meals.</p>}
      <p>{session?.purpose === 'intake' || intakeInterview ? 'Vapi receives your microphone audio for this setup interview.'
        : 'Vapi receives your microphone audio and saved account context.'}</p>
    </>;
    const orb = <section className="cc-account-voice" aria-label="Account live voice">
      <CompactVoiceOrb camera={supportsTalkCamera() && mediaState === 'live' && session?.cameraFrameLimit ? (
        <LiveCallCamera key={session.sessionId} active={active && compact} onFrame={shareCameraFrame}
          onSharingChange={cameraSharingChanged} frameLimit={session.cameraFramesRemaining ?? session.cameraFrameLimit} />
      ) : undefined} phase={phase} assistantName={assistantName} idleMessage={idleMessage} muted={muted}
        remaining={mediaState === 'live' ? remaining : null} wrappingUp={wrappingUp}
        onMute={mediaState === 'live' ? toggleMute : undefined} onEnd={mediaState === 'live' ? stop : undefined}
        onCancel={checkingOneTap ? () => cancelOneTapQuote.current?.() : mediaState === 'connecting' ? stop : undefined}
        onResumeAudio={mediaState === 'live' && audioBlocked ? resumeAudio : undefined}
        error={audioBlocked ? 'Allow sound in your browser to hear the call.' : error} recovery={recovery} details={details} />
      {missedCallReview}
    </section>;
    return <>{compactHost && createPortal(orb, compactHost)}{receipt}</>;
  }
  const content = <section className="cc-account-voice" aria-label={historyOnly ? 'Account voice history' : 'Account live voice'}>
    {!historyOnly && <>
    <h2 className="cc-talk-heading">{intakeInterview ? 'Your setup interview' : 'Live voice with ' + assistantName}</h2>
    {intakeInterview && <p>Answer one question at a time. After the call, review what you want to save.
      {mediaState === 'idle' && !pending && <button type="button" className="cc-text-button" onClick={onExitInterview}>Back to setup</button>}
    </p>}
    {/* The facts that matter before you tap stay on screen in one line; the full wording is one tap away. */}
    {config?.audioFits === false && !pending ? <div className="nx-voice-facts">
      <p role="status">{voiceBlock(config)}</p>
      <button type="button" className="cc-text-button" disabled={checkingAllowance} onClick={()=>{if(client.current)void reloadAllowance(client.current);}}>Check allowance</button>
    </div> : allowanceVoice ? <div className="nx-voice-facts">
      {activeHold !== undefined ? <p>{money(activeHold)} is held from your shared AI allowance while this conversation runs.</p>
        : checkingAllowance ? !checkingOneTap && <p role="status">Checking what’s left in your AI allowance…</p>
        : config?.startError ? <>
          <p role="status">{voiceError(new AccountRequestError('', config.startError))}</p>
          <button type="button" className="cc-text-button" onClick={() => { if (client.current) void reloadAllowance(client.current); }}>Check allowance</button>
        </> : config?.available && <p>Up to {duration(config.maxSeconds)} with your current allowance. Starting temporarily holds up to {money(config.reservedMicros)}.</p>}
      <p>The hold also limits other AI features until the provider confirms what the call used. {intakeInterview ? 'Your audio goes to the voice provider and verified speech stays in your voice history.' : 'Your audio and saved context go to the voice provider.'}</p>
    </div> : <p className="cc-muted cc-small nx-voice-facts">{config ? <>Up to {config.maxSeconds} seconds per conversation{config.audioFits ? ' · within your allowance' : ''} · reserves ${(config.reservedMicros / 1000000).toFixed(2)} of your AI allowance · </> : null}{intakeInterview ? 'your audio goes to the voice provider and verified speech stays in your voice history' : 'your audio and saved context go to the voice provider'}</p>}
    <details className="nx-voice-about"><summary>How voice works</summary>
      <p className="cc-muted cc-small">Talk back and forth using your microphone. Voice uses your account’s shared AI allowance alongside text, photo estimates and transcription.</p>
      <p className="cc-muted cc-small">{intakeInterview ? 'Choose the answers you want to save to your profile after the interview.' : 'Starting sends your microphone audio and saved account context to the voice provider.'}</p>
      {!intakeInterview && hasCompleteSetup && <p className="cc-muted cc-small">Your AI coach, conversation style and optional pronouns shape new calls. You decide separately whether to include your saved goal and coaching style each time.</p>}
      {allowanceVoice ? <p className="cc-muted cc-small">Talk until you hang up, the call ends after silence, or the provider reaches the safety limit for your available allowance. Any unused part of the hold becomes available again once usage is verified.</p>
        : config && <p className="cc-muted cc-small">Starting reserves ${(config.reservedMicros / 1000000).toFixed(2)} of that allowance while provider usage is checked; this reservation is not an invoice.</p>}
    </details>
    {intakeInterview && config?.available && !config.intakeAvailable && <p role="status">Voice interviews are unavailable. You can still enter your answers in setup.</p>}
    {!checkingOneTap && !config?.available && <p role="status" className="cc-muted">{config ? 'Live voice is currently unavailable. You can still use Text or Record.' : checkingAllowance ? 'Checking live voice availability…' : 'Check voice availability before starting.'}</p>}
    {onTypeInstead && !intakeInterview && !pending && mediaState==='idle' && !checkingAllowance && (!config?.available || config.startError) &&
      <button type="button" className="cc-secondary" onClick={onTypeInstead}>Type instead</button>}
    {!intakeInterview && hasCompleteSetup && config?.intakeAvailable && mediaState === 'idle' && (!pending || missing) &&
      <label className="cc-voice-setup"><input type="checkbox" checked={includeSetup} onChange={event => setIncludeSetup(event.target.checked)}/>
        Include my saved goal and coaching style in this call</label>}
    {mediaState === 'live' && remaining !== null && <div className="nx-voice-timer" data-wrap-up={wrappingUp}>
      <span role="timer" aria-label="Conversation time remaining">{clock(remaining)} left</span>
      <span role="status">{wrappingUp ? 'Wrapping up soon' : ''}</span>
    </div>}
    <div className="cc-action-row">
      {!pending && mediaState === 'idle' && !startAgain && <button className="cc-primary" disabled={startDisabled} onClick={() => void connect('start')}><Headphones size={20}/>Start conversation</button>}
      {missing && pending && mediaState === 'idle' && <button className="cc-primary" disabled={startDisabled} onClick={() => void connect('start')}><Headphones size={20}/>Start conversation</button>}
      {canResume && <button className="cc-primary" disabled={!active || disabled || testing || checking || !config?.available} onClick={() => void connect('resume')}><Headphones size={20}/>Resume same conversation</button>}
      {allowanceVoice && pending && session && mediaState === 'idle' && <button className="cc-secondary" disabled={checking} onClick={stop}><Square size={18}/>End saved conversation</button>}
      {(mediaState === 'connecting' || mediaState === 'live') && <button className="cc-primary" onClick={stop}><Square size={18}/>{mediaState === 'connecting' ? 'Cancel connection' : 'End conversation'}</button>}
      {!allowanceVoice && (mediaState === 'ending' || (pending && mediaState === 'idle' && !missing)) && <button className={canResume ? 'cc-secondary' : 'cc-primary'} disabled={freshWaiting || !active || disabled || testing || !config?.available} onClick={startNew}><Headphones size={20}/>{freshWaiting ? 'Starting after the last one closes…' : 'Start new conversation'}</button>}
      {pending && mediaState !== 'connecting' && <button className="cc-text-button" disabled={checking} onClick={() => void checkCurrent()}>{checking ? 'Checking…' : 'Check status now'}</button>}
      {checkingOneTap && <button type="button" className="cc-text-button" onClick={() => cancelOneTapQuote.current?.()}>Cancel start</button>}
      {mediaState === 'live' && <><button className="cc-secondary" onClick={toggleMute}><Mic size={17}/>{muted ? 'Unmute microphone' : 'Mute microphone'}</button><button className="cc-text-button" onClick={resumeAudio}><Volume2 size={17}/>Resume audio</button></>}
    </div>
    <p role="status" className="cc-muted cc-small cc-mic-line">{mediaState === 'live' && muted ? 'Microphone muted.' : finishedConversation && !checkingOneTap ? `${notice} ${finishedStatus}` : notice}</p>
    {finishedConversation && <div className="cc-action-row nx-voice-finish">
      {canViewFinished && <button type="button" className="cc-primary" disabled={checking} onClick={event => showConversation(finishedConversation, event.currentTarget)}><BookOpen size={20} aria-hidden="true"/>{awaitingDetails && !savedSpeech ? 'View conversation status' : 'View this conversation'}</button>}
      <button type="button" className={canViewFinished ? 'cc-secondary' : 'cc-primary'} disabled={startDisabled} onClick={() => void connect('start')}><Headphones size={20} aria-hidden="true"/>Start another conversation</button>
    </div>}
    {startAgain && <p className="cc-muted cc-small nx-voice-restart">A new conversation uses your AI allowance. To pick up a topic, mention it again.</p>}
    {!config && !checkingAllowance && <button type="button" className="cc-text-button" onClick={() => { if (client.current) { setError(''); setNotice(REVIEW_VOICE); void reloadAllowance(client.current); } }}>Check voice availability</button>}
    {audioBlocked && <p role="alert">Audio playback is blocked. Tap Resume audio and allow sound in this browser.</p>}
    {error && <p role="alert" className="cc-voice-error">{error}</p>}
    {pending && !freshWaiting && mediaState !== 'live' && mediaState !== 'connecting' && <p className="cc-muted cc-small">{allowanceVoice ? 'Your microphone is off. Start another conversation after this one is closed and your allowance is checked.' : 'Your microphone is off. Start new conversation closes the last one first, so you are never charged for two at once.'}</p>}
    <details className="cc-fold"><summary>Microphone settings</summary>{active && <VoiceInputCheck deviceId={inputDevice} disabled={disabled || mediaState !== 'idle'} onTesting={value => { setTesting(value); callbacks.current.onTestingChange?.(value); }} onDevice={id => { setInputDevice(id); saveInputDevice(id); }}/>}</details>
    {!!provisional.length && <section className="cc-voice-provisional"><h3>Live captions · provisional</h3><p className="cc-muted cc-small">Temporary connection messages. They may be incomplete and are not your saved transcript.</p><div className="cc-transcript" aria-live="polite">{provisional.map((line, index) => <p key={index}><strong>{line.role === 'user' ? 'You' : assistantName}</strong>{line.text}</p>)}</div></section>}
    </>}
    {!historyOnly && missedCallReview}
    {historyOnly && error && <p role="alert" className="cc-voice-error">{error}</p>}
    <section className="cc-voice-history" aria-label="Saved voice conversations"><div className="cc-heading-row"><h3 ref={historyHeading} tabIndex={-1}>Saved voice conversations</h3><button className="cc-text-button" disabled={checking} onClick={() => void refresh()}>Refresh history</button></div><p className="cc-muted cc-small">Your latest 25 ended conversations. Opening one keeps the microphone off.</p>
      {opened && <article ref={savedCard} className="cc-card cc-voice-saved" aria-labelledby={savedHeadingId}><div className="cc-heading-row"><h3 id={savedHeadingId} ref={savedHeading} tabIndex={-1}>Saved conversation</h3><button type="button" className="cc-text-button cc-voice-close" aria-label="Close conversation" onClick={closeConversation}><X size={18} aria-hidden="true"/></button></div>
      {openedDate && <p className="cc-muted cc-small">{dateLabel(openedDate)}</p>}
      {opened.reason==='voice_no_customer_audio'&&<p role="alert">The voice service never received microphone audio. Check Microphone settings and your connection before starting again.</p>}
      {opened.postCall && <VoicePostCallNote postCall={opened.postCall} canOpenUpdates={opened.purpose !== 'intake' && !opened.includedSetup && !!liveTranscriptText} onCheck={() => void open(opened)}
        onReview={opened.reviewSnapshot && opened.postCall.review?.state === 'pending_confirmation' ? () => {
          setCallReviewIntent({ sessionId: opened.sessionId, generation: sessionSnapshot().generation,
            intent: { kind: 'review', count: opened.postCall?.review?.requestedCount ?? null }, snapshot: opened.reviewSnapshot, openedByOwner: true });
        } : undefined}/>}
      {historyOnly && missedCallReview}
      {active && openedSource && savedFocus?.sessionId === opened.sessionId &&
        <VoiceLibraryNotes key={opened.sessionId + openedSource} sessionId={opened.sessionId} transcriptId={openedSource}/>}
      {opened.purpose === 'intake' && opened.result?.messages.some(line => line.role === 'user' && line.message.trim()) && onReviewIntake && <button className="cc-primary" onClick={() => onReviewIntake(opened)}>Review interview answers</button>}
      {opened.purpose !== 'intake' && !opened.includedSetup && liveTranscriptText && <div id="voice-suggested-updates">
        <TalkUpdates key={opened.sessionId} session={opened} text={liveTranscriptText} useCards={voiceCards} />
      </div>}
      {openedSource && <a className="cc-text-button" href={cupcakeHref(`/cupcake?tab=library&document=${encodeURIComponent(openedSource)}`)}>View source transcript</a>}
      {result && hasSpeech(opened) ? <><p className="cc-muted cc-small">Provider-fetched speech-to-text estimate · may contain errors. This is the saved transcript, separate from temporary live captions.</p>{resultMessages.length ? resultMessages.map((message, index) => {
        const key = opened.sessionId + ':' + index;
        const line = <p className="cc-voice-line" key={key}><strong>{message.role === 'user' ? 'You' : 'Assistant'}</strong>{message.message}</p>;
        return canReport && message.role !== 'user' && message.message.trim() ? <div key={key}>{line}<ReportReply reply={{ kind: 'voice', sessionId: opened.sessionId, lineIndex: index }} /></div> : line;
      }) : <p className="cc-voice-line">{result.transcript || 'No speech text was returned for this conversation.'}</p>}</> : opened.postCall?.state !== 'awaiting_evidence' && <p className="cc-muted">No provider-fetched transcript is available for this ended conversation.</p>}
      </article>}
      {!rows.length && <p className="cc-muted">No saved voice conversations loaded.</p>}
      {rows.map(row => <article key={row.sessionId} className="cc-card">
        <div className="cc-voice-history-topic" id={`${savedHeadingId}-${row.sessionId}`}>
          <strong>{voiceHistoryTitle(row)}</strong>
          <span className="cc-muted cc-small">{dateLabel(row.createdAt || row.result?.startedAt)}</span>
        </div>
        <div className="cc-action-row">
          <button className="cc-secondary" aria-describedby={`${savedHeadingId}-${row.sessionId}`} disabled={checking}
            onClick={event => void open(row, event.currentTarget)}>Open saved conversation</button>
          {row.documentId && <a className="cc-text-button" href={cupcakeHref(`/cupcake?tab=library&document=${encodeURIComponent(row.documentId)}`)}>View source transcript</a>}
        </div>
      </article>)}
    </section>
    {historyOnly && !opened && missedCallReview}
  </section>;
  return <>{content}{receipt}</>;
}
