import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ArrowRight, MessageCircle, X } from 'lucide-react';
import { personalStorage } from '../personalStorage';
import type { TodayGuidance } from './todayGuidance';
import './bell-message.css';

const GOAL_INVITATION = 'Ready to pick a goal for today?';

type MessageProps = {
  message: TodayGuidance;
  assistant: string;
  onAction: () => void;
  onPickGoal?: () => void;
  goalText?: string;
  onClose?: () => void;
};

export function BellMessage({ message, assistant, onAction, onClose, onPickGoal, goalText }: MessageProps) {
  return <section className="nx-bell-message" aria-label={`Message from ${assistant}`}>
    <span className="nx-bell-author"><MessageCircle size={14} aria-hidden="true" />{assistant}</span>
    <h3>{message.title}</h3>
    <p>{message.detail}</p>
    {goalText && <p className="nx-bell-current-goal">Today’s goal · {goalText}</p>}
    <div className="nx-bell-actions">
      <button type="button" className="nx-bell-action" onClick={onPickGoal ?? onAction}>
        {onPickGoal ? GOAL_INVITATION : message.actionLabel}<ArrowRight size={14} aria-hidden="true" />
      </button>
      {onPickGoal && <button type="button" className="nx-bell-review" onClick={onAction}>{message.actionLabel}</button>}
    </div>
    {onClose && <button type="button" className="nx-bell-dismiss" aria-label="Dismiss message" onClick={onClose}><X size={16} aria-hidden="true" /></button>}
  </section>;
}

const STORAGE_KEY = 'cupcake-bell-messages-seen';
function seenMessages(day: string): string[] {
  try {
    const stored = JSON.parse(personalStorage('localStorage').getItem(STORAGE_KEY) || 'null');
    return stored?.day === day && Array.isArray(stored.ids) ? stored.ids.filter((id: unknown) => typeof id === 'string') : [];
  } catch { return []; }
}

function foregroundIsBusy() {
  return document.hidden || Array.from(document.querySelectorAll<HTMLElement>(
    'dialog[open], [role="dialog"], [aria-modal="true"], #cupcake-live-call:not([hidden]), #cupcake-menu:not([hidden])',
  )).some(el => el.getClientRects().length > 0);
}

/** Nonmodal preview. The matching action remains available when the bell is opened. */
export function BellMessagePreview({ message, assistant, onAction, onPickGoal, anchor, day, eligible, centerOpen }: MessageProps & {
  anchor: RefObject<HTMLButtonElement>; day: string; eligible: boolean; centerOpen: boolean;
}) {
  const id = message.mealId || `${message.state}/${message.actionLabel}`;
  const key = `${day}/${id}`;
  const offered = useRef(new Set<string>());
  const [visible, setVisible] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const active = eligible && !centerOpen && visible === key;
  const remember = useCallback(() => {
    offered.current.add(key);
    try {
      const ids = new Set(seenMessages(day));
      ids.add(id);
      personalStorage('localStorage').setItem(STORAGE_KEY, JSON.stringify({ day, ids: [...ids].slice(-64) }));
    } catch { /* The current visit still remembers this message. */ }
  }, [day, id, key]);
  useEffect(() => {
    setVisible(null);
    setPaused(false);
    if (centerOpen) { remember(); return; }
    if (!eligible || offered.current.has(key) || seenMessages(day).includes(id)) return;
    // Saving a meal can finish while its camera or review sheet is still in front.
    // Offer the new step when that sheet closes without interrupting the photo flow.
    let observer: MutationObserver | undefined;
    const offer = () => {
      if (document.hidden || offered.current.has(key) || seenMessages(day).includes(id)) return;
      if (foregroundIsBusy()) {
        if (!observer) {
          observer = new MutationObserver(offer);
          observer.observe(document.body, { subtree: true, childList: true, attributes: true,
            attributeFilter: ['hidden', 'open', 'aria-modal'] });
        }
        return;
      }
      observer?.disconnect();
      remember();
      setVisible(key);
    };
    const timer = window.setTimeout(offer, 550);
    document.addEventListener('visibilitychange', offer);
    return () => { clearTimeout(timer); observer?.disconnect(); document.removeEventListener('visibilitychange', offer); };
  }, [eligible, centerOpen, day, id, key, remember]);

  const hide = useCallback(() => {
    if (box.current?.contains(document.activeElement)) anchor.current?.focus({ preventScroll: true });
    setVisible(null);
  }, [anchor]);
  useLayoutEffect(() => {
    if (!active || !box.current || !anchor.current) return;
    const position = () => {
      if (!anchor.current || !box.current) return;
      const trigger = anchor.current.getBoundingClientRect();
      const container = box.current.offsetParent;
      if (!(container instanceof HTMLElement)) return;
      const parent = container.getBoundingClientRect();
      const width = box.current.offsetWidth;
      const left = Math.max(12, Math.min(trigger.right - width + 12, document.documentElement.clientWidth - width - 12));
      box.current.style.setProperty('--bubble-right', `${parent.right - left - width}px`);
      box.current.style.top = `${trigger.bottom - parent.top + 10}px`;
      box.current.style.setProperty('--bubble-tip', `${trigger.left + trigger.width / 2 - left}px`);
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [active, anchor]);
  useEffect(() => {
    if (!active || paused) return;
    const timer = window.setTimeout(hide, 10000);
    return () => window.clearTimeout(timer);
  }, [active, paused, hide]);
  useEffect(() => {
    if (!active) return;
    const outside = (event: MouseEvent) => {
      if (event.target instanceof Node && !box.current?.contains(event.target)) setVisible(null);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hide(); };
    const visibility = () => { if (document.hidden) setVisible(null); };
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', escape);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [active, hide]);
  return <><span className="cc-account-nav-sr-only" role="status">{active ? `${assistant}. ${message.title} ${message.detail}${onPickGoal ? ' ' + GOAL_INVITATION : ''}` : ''}</span>
    {active && <div className="nx-bell-preview" ref={box} onPointerEnter={e => { if (e.pointerType === 'mouse') setPaused(true); }}
    onPointerLeave={() => setPaused(!!box.current?.contains(document.activeElement))}
    onFocus={() => setPaused(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false); }}>
    <BellMessage message={message} assistant={assistant} onClose={hide} onPickGoal={onPickGoal && (() => { hide(); onPickGoal(); })} onAction={() => { hide(); onAction(); }} />
  </div>}</>;
}
