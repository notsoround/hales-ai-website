import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

type Cue = 'select' | 'tick' | 'next' | 'success';
type Session = { audio: AudioContext; last: number; resuming: boolean };
type Note = [delay: number, pitch: number, duration: number, gain: number];

// A short C major motif. Times are in seconds, scheduled on the audio clock.
const notes: Record<Cue, Note[]> = {
  tick: [[0, 392, .054, .020]],
  select: [[0, 523.25, .15, .045]],
  next: [[0, 392, .13, .036], [.068, 523.25, .17, .040]],
  success: [[0, 392, .19, .040], [.09, 523.25, .20, .046],
    [.18, 659.25, .22, .040], [.29, 784, .32, .037]],
};

function strike(audio: AudioContext, start: number, pitch: number, length: number, gain: number) {
  const voice = audio.createOscillator();
  const envelope = audio.createGain();
  voice.frequency.value = pitch;
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(gain, start + .004);
  envelope.gain.exponentialRampToValueAtTime(.0001, start + length);
  voice.connect(envelope).connect(audio.destination);
  voice.onended = () => { voice.disconnect(); envelope.disconnect(); };
  voice.start(start);
  voice.stop(start + length);
}

function audioType() {
  if (typeof window === 'undefined') return undefined;
  return window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

export function useSetupSound() {
  const current = useRef<Session | null>(null);
  const [enabled, setEnabled] = useState(false);
  const stop = useCallback(() => {
    const session = current.current;
    current.current = null;
    try { void session?.audio.close().catch(() => {}); } catch { /* Already closed. */ }
  }, []);
  useEffect(() => stop, [stop]);

  const play = useCallback((cue: Cue) => {
    const session = current.current;
    if (!session || document.hidden || session.resuming) return;
    const { audio } = session;
    const now = performance.now();
    if (cue === 'tick' && now - session.last < 90) return;
    const unavailable = () => {
      if (current.current === session) { stop(); setEnabled(false); }
    };
    const start = () => {
      session.resuming = false;
      if (current.current !== session || document.hidden || performance.now() - now > 300) return;
      session.last = now;
      const at = audio.currentTime + .005;
      for (const [delay, pitch, length, gain] of notes[cue]) {
        strike(audio, at + delay, pitch, length, gain);
        // A faint, fast-decaying partial gives the soft attack of a wooden bar.
        strike(audio, at + delay, pitch * 4, .036, gain * .095);
      }
    };
    try {
      if (audio.state === 'running') start();
      else {
        session.resuming = true;
        void audio.resume().then(start).catch(unavailable);
      }
    } catch { unavailable(); }
  }, [stop]);

  const label = enabled ? 'Turn sound off' : 'Turn sound on';
  const Icon = enabled ? Volume2 : VolumeX;
  const Audio = audioType();
  const toggleButton = <button className="gs-sound" type="button" aria-label={label} aria-pressed={enabled}
    title={Audio ? label : 'Sound unavailable in this browser'} disabled={!Audio} onClick={event => {
      event.stopPropagation();
      if (current.current) { stop(); setEnabled(false); return; }
      if (!Audio) return;
      try {
        current.current = {audio:new Audio(), last:-Infinity, resuming:false};
        setEnabled(true);
        play('select');
      } catch { stop(); setEnabled(false); }
    }}>
    <Icon size={21} aria-hidden="true"/>
  </button>;
  return {play, toggleButton};
}
