import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { interviewQuestions } from './interview';

const questions = new Set<string>(Object.values(interviewQuestions));

function deviceVoice() {
  try {
    if (typeof window.SpeechSynthesisUtterance !== 'function') return;
    const synth = window.speechSynthesis;
    if (!synth?.speak || !synth.cancel) return;
    const voice = synth.getVoices().find(v => v.localService === true && /^en(?:-|$)/i.test(v.lang));
    if (voice) return { synth, voice };
  } catch { /* Device speech is optional. Keep manual entry available. */ }
}

// Manual setup only. Never read a caption, answer, name, or other profile text.
// Opt-in lasts only while this component stays visible and mounted.
export function ReadQuestion({question}: {question:string}) {
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const current = useRef<SpeechSynthesisUtterance>();
  const stop = useCallback(() => {
    if (!current.current) return;
    current.current = undefined;
    try { window.speechSynthesis.cancel(); } catch { /* Page already closed. */ }
  }, []);
  const disable = useCallback(() => {
    stop();
    setEnabled(false);
  }, [stop]);

  useLayoutEffect(() => {
    const refresh = () => {
      const local = !!deviceVoice();
      if (!local) disable();
      setAvailable(local);
    };
    refresh();
    let synth: SpeechSynthesis | undefined;
    try { synth = window.speechSynthesis; } catch { return; }
    if (!synth) return;
    const hidden = () => { if (document.visibilityState !== 'visible') disable(); };
    synth.addEventListener?.('voiceschanged', refresh);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', disable);
    return () => {
      synth.removeEventListener?.('voiceschanged', refresh);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', disable);
      stop();
    };
  }, [disable, stop]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const local = deviceVoice();
    if (!local || !questions.has(question) || document.visibilityState !== 'visible') {
      if (!local) setAvailable(false);
      disable();
      return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(question);
      utterance.voice = local.voice;
      utterance.lang = local.voice.lang;
      if (utterance.voice?.localService !== true) { disable(); return; }
      current.current = utterance;
      utterance.onend = () => { if (current.current === utterance) current.current = undefined; };
      utterance.onerror = () => { if (current.current === utterance) disable(); };
      local.synth.speak(utterance);
    } catch { disable(); }
    return stop;
  }, [enabled, question, disable, stop]);

  if (!available || !questions.has(question)) return null;
  return <button type="button" className="cc-text-button" aria-pressed={enabled}
    onClick={enabled ? disable : () => setEnabled(true)}>
    {enabled ? <VolumeX size={16} aria-hidden/> : <Volume2 size={16} aria-hidden/>}
    {enabled ? 'Stop reading questions' : 'Read questions on this device'}
  </button>;
}
