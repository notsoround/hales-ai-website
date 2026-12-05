import type { ReactNode } from 'react';
import { Mic, MicOff, PhoneOff, Volume2, X } from 'lucide-react';
import './compact-voice-orb.css';

export type VoiceOrbPhase = 'idle' | 'checking' | 'connecting' | 'listening' | 'speaking' | 'muted' | 'audio-paused' | 'ending';

const labels: Record<Exclude<VoiceOrbPhase, 'speaking' | 'idle'>, string> = {
  checking: 'Checking your voice allowance…',
  connecting: 'Connecting…',
  listening: 'Listening',
  muted: 'Microphone muted',
  'audio-paused': 'Audio paused',
  ending: 'Ending call…',
};

export default function CompactVoiceOrb({
  phase, assistantName, idleMessage, muted, remaining, wrappingUp, onMute, onEnd,
  onCancel, onResumeAudio, camera, recovery, details, error,
}: {
  phase: VoiceOrbPhase; assistantName: string; idleMessage: string; muted: boolean;
  remaining: number | null; wrappingUp: boolean;
  onMute?: () => void; onEnd?: () => void; onCancel?: () => void; onResumeAudio?: () => void;
  camera?: ReactNode; recovery?: ReactNode; details?: ReactNode; error?: string;
}) {
  const label = phase === 'idle' ? idleMessage : phase === 'speaking' ? `${assistantName} speaking` : labels[phase];
  const time = remaining === null ? null : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
  return <div className="cc-voice-orb" data-phase={phase}>
    <div className="cc-voice-orb__stage" aria-hidden="true"><div className="cc-voice-orb__sphere" /></div>
    <p className="cc-voice-orb__status" role="status">{label}</p>
    {time && <p className="cc-voice-orb__timer" data-wrap-up={wrappingUp}>
      <span role="timer" aria-label="Conversation time remaining">{time} left</span>
      {wrappingUp && <span> · Wrapping up</span>}
    </p>}
    {(onMute || onEnd || onCancel || camera) && <div className={camera ? 'cc-voice-orb__controls cc-voice-orb__controls--camera' : 'cc-voice-orb__controls'}>
      {onMute && <button type="button" className="cc-voice-orb__control" aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} onClick={onMute}>
        <span aria-hidden="true">{muted ? <MicOff size={21} /> : <Mic size={21} />}</span>{muted ? 'Unmute' : 'Mute'}
      </button>}
      {camera}
      {onEnd && <button type="button" className="cc-voice-orb__control cc-voice-orb__control--end" aria-label="End conversation" onClick={onEnd}>
        <span aria-hidden="true"><PhoneOff size={21} /></span>End call
      </button>}
      {onCancel && <button type="button" className="cc-voice-orb__control" onClick={onCancel}>
        <span aria-hidden="true"><X size={21} /></span>{phase === 'checking' ? 'Cancel start' : 'Cancel connection'}
      </button>}
    </div>}
    {onResumeAudio && <button type="button" className="cc-voice-orb__recover" onClick={onResumeAudio}><Volume2 size={17} aria-hidden="true" />Resume audio</button>}
    {error && <p className="cc-voice-orb__error" role="alert">{error}</p>}
    {recovery}
    {details && <details className="cc-voice-orb__details">
      <summary>Call details</summary>
      {details}
    </details>}
  </div>;
}
