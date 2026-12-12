import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import './compact-voice-receipt.css';

const VISIBLE_MS = 15000;

export type CompactVoiceReceiptHost = {
  element: HTMLElement | null;
  openHistory: () => void;
  restoreFocus: () => void;
};

export default function CompactVoiceReceipt({ sessionId, message, action, onOpen, onDismiss, onExpire }: {
  sessionId?: string;
  message?: string;
  action?: string;
  onOpen: () => void;
  onDismiss: () => void;
  onExpire: (sessionId: string) => void;
}) {
  const [focusedSession, setFocusedSession] = useState<string>();
  const [hoveredSession, setHoveredSession] = useState<string>();
  const dismissButton = useRef<HTMLButtonElement>(null);
  const paused = focusedSession === sessionId || hoveredSession === sessionId;
  useLayoutEffect(() => {
    // A focused status action can disappear if the provider returns no speech.
    if (sessionId && !action && focusedSession === sessionId && document.activeElement === document.body) {
      dismissButton.current?.focus({ preventScroll: true });
    }
  }, [sessionId, action, focusedSession]);
  useEffect(() => {
    if (!sessionId || paused) return;
    const timer = window.setTimeout(() => onExpire(sessionId), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [sessionId, paused, onExpire]);

  return <div className={sessionId ? 'cc-voice-receipt' : 'cc-account-nav-sr-only'}
    aria-label={sessionId ? 'Call update' : undefined} role={sessionId ? 'region' : undefined}
    onFocus={() => setFocusedSession(sessionId)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedSession(undefined); }}
    onPointerEnter={event => { if (event.pointerType === 'mouse') setHoveredSession(sessionId); }}
    onPointerLeave={() => setHoveredSession(undefined)}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onDismiss();
    }}>
    <p role="status">{message}</p>
    {action && <button type="button" className="cc-voice-receipt__action" onClick={onOpen}>{action}</button>}
    {sessionId && <button type="button" className="cc-voice-receipt__dismiss" ref={dismissButton} onClick={onDismiss} aria-label="Dismiss call update"><X size={18} aria-hidden="true"/></button>}
  </div>;
}
