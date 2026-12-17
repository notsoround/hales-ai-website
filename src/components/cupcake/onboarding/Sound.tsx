import { useCallback, useEffect, useRef, useState } from 'react';
import { Vibrate, Volume2, VolumeX } from 'lucide-react';

import { hasHaptics, setupSoundAllowed, useFeedbackPreferences } from '../feedback';

type Cue = 'select' | 'tick' | 'next' | 'milestone' | 'success';
type Session = { audio: AudioContext; last: number; resuming: boolean };
type Note = [delay: number, pitch: number, duration: number, gain: number];

// A short C major motif. Times are in seconds, scheduled on the audio clock.
const notes: Record<Cue, Note[]> = {
  tick: [[0, 392, .054, .020]],
  select: [[0, 523.25, .15, .045]],
  next: [[0, 392, .13, .036], [.068, 523.25, .17, .040]],
  milestone: [[0, 523.25, .14, .037], [.082, 659.25, .18, .033], [.166, 784, .28, .036]],
  success: [[0, 392, .19, .040], [.09, 523.25, .20, .046],
    [.18, 659.25, .22, .040], [.29, 784, .32, .037], [.41, 1046.5, .38, .028]],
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

const pulses: Record<Cue, number | number[]> = {
  tick: 5, select: 8, next: 11, milestone: [9, 55, 14], success: [12, 66, 12, 76, 22],
};

function pulse(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern); } catch { /* Browser or hardware may block vibration. */ }
}

// A tour never writes preferences, including when opened without an account.
export function useSetupSound(fresh: boolean) {
  const preferences = useFeedbackPreferences();
  const current = useRef<Session | null>(null);
  const lastPulse = useRef(-Infinity);
  const Audio = audioType();
  const [enabled, setEnabled] = useState(() => !!Audio && (preferences.sound !== 'off' || (fresh && setupSoundAllowed())));
  const [touch, setTouch] = useState(() => preferences.haptics === 'on' && hasHaptics());
  const stop = useCallback(() => {
    const session = current.current;
    current.current = null;
    try { void session?.audio.close().catch(() => {}); } catch { /* Already closed. */ }
  }, []);
  useEffect(() => {
    const quiet = () => {
      stop();
      if (performance.now() - lastPulse.current < 220) pulse(0);
    };
    const onHidden = () => { if (document.hidden) quiet(); };
    document.addEventListener('visibilitychange', onHidden);
    return () => { document.removeEventListener('visibilitychange', onHidden); quiet(); };
  }, [stop]);

  // Construct audio only inside an interaction, never during page loading.
  const play = useCallback((cue: Cue, previewSound = false) => {
    if (document.hidden || window.speechSynthesis?.speaking) return;
    const now = performance.now();
    if (touch && !previewSound && (cue !== 'tick' || now - lastPulse.current >= 95)) {
      lastPulse.current = now;
      pulse(pulses[cue]);
    }
    if ((!enabled && !previewSound) || !Audio) return;
    if (!current.current) {
      try { current.current = {audio:new Audio(), last:-Infinity, resuming:false}; }
      catch { setEnabled(false); return; }
    }
    const session = current.current;
    if (session.resuming) return;
    const { audio } = session;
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
        const level = gain * (preferences.sound === 'playful' ? 1 : .68);
        strike(audio, at + delay, pitch, length, level);
        strike(audio, at + delay, pitch * 4, .036, level * .095);
      }
    };
    try {
      if (audio.state === 'running') start();
      else {
        session.resuming = true;
        void audio.resume().then(start).catch(unavailable);
      }
    } catch { unavailable(); }
  }, [Audio, enabled, preferences.sound, stop, touch]);

  const label = enabled ? 'Turn sound off' : 'Turn sound on';
  const Icon = enabled ? Volume2 : VolumeX;
  const toggleButton = <button className="gs-sound" type="button" aria-label={label} aria-pressed={enabled}
    title={Audio ? label : 'Sound unavailable in this browser'} disabled={!Audio} onClick={event => {
      event.stopPropagation();
      if (enabled) { stop(); setEnabled(false); }
      else { setEnabled(true); play('select', true); }
    }}>
    <Icon size={21} aria-hidden="true"/>
  </button>;
  const touchButton = hasHaptics() ? <button className="gs-sound" type="button" aria-pressed={touch}
    aria-label={touch ? 'Turn vibration off' : 'Turn vibration on'} onClick={() => {
      setTouch(!touch);
      pulse(touch ? 0 : pulses.select);
    }}>
    <Vibrate size={20} aria-hidden="true"/>
  </button> : null;
  return {play, toggleButton, touchButton};
}
