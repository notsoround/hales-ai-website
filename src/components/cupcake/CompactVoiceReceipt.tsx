import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './compact-voice-receipt.css';

const VISIBLE_MS = 15000;

export type CompactVoiceReceiptHost = {
  element: HTMLElement | null;
  result?: { sessionId: string; generation: number };
  consumeResult?: () => void;
  openHistory: () => void;
  restoreFocus: () => void;
};

export default function CompactVoiceReceipt({ target, sessionId, message, action, onOpen, onDismiss, onExpire }: {
  target: HTMLElement;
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
  const actionButton = useRef<HTMLButtonElement>(null);
  const focusedDismiss = useRef(false);
  // Moving the DOM between slots must not reset the expiry or leave a
  // phantom hover on a detached button.
  useLayoutEffect(() => { setHoveredSession(undefined); }, [target]);
  const paused = focusedSession === sessionId || hoveredSession === sessionId;
  useLayoutEffect(() => {
    if (!sessionId || focusedSession !== sessionId) return;
    if (document.activeElement === document.body) {
      // Preserve focus across portal changes and a status action disappearing.
      const next = focusedDismiss.current ? dismissButton.current : actionButton.current ?? dismissButton.current;
      next?.focus({ preventScroll: true });
    } else if (document.activeElement !== actionButton.current && document.activeElement !== dismissButton.current) {
      setFocusedSession(undefined);
    }
  }, [sessionId, action, focusedSession, target]);
  useEffect(() => {
    if (!sessionId || paused) return;
    const timer = window.setTimeout(() => onExpire(sessionId), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [sessionId, paused, onExpire, message]);

  return createPortal(<div className={sessionId ? 'cc-voice-receipt' : 'cc-account-nav-sr-only'}
    aria-label={sessionId ? 'Call update' : undefined} role={sessionId ? 'region' : undefined}
    onFocus={() => { focusedDismiss.current = document.activeElement === dismissButton.current; setFocusedSession(sessionId); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedSession(undefined); }}
    onPointerEnter={event => { if (event.pointerType === 'mouse') setHoveredSession(sessionId); }}
    onPointerLeave={() => setHoveredSession(undefined)}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onDismiss();
    }}>
    <p role="status">{message}</p>
    {action && <button type="button" className="cc-voice-receipt__action" ref={actionButton} onClick={onOpen}>{action}</button>}
    {sessionId && <button type="button" className="cc-voice-receipt__dismiss" ref={dismissButton} onClick={onDismiss} aria-label="Dismiss call update"><X size={18} aria-hidden="true"/></button>}
  </div>, target);
}
