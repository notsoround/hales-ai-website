import { Activity, Camera, Clock, Home, Phone, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { openQuickLog } from './quickLog';
import './AccountNavigation.css';

export type AccountNavPage = 'feed' | 'clock' | 'snap' | 'fitness';
export type AccountNavVoiceState = 'idle' | 'connecting' | 'live' | 'ending';

type Destination = {
  page: AccountNavPage;
  label: string;
  Icon: LucideIcon;
  accessibleLabel?: string;
};

const beforeTalk: Destination[] = [
  { page: 'feed', label: 'Today', Icon: Home },
  { page: 'clock', label: 'Clock', Icon: Clock },
  { page: 'snap', label: 'Camera', Icon: Camera, accessibleLabel: 'Camera and food log' },
];

const fitness: Destination = { page: 'fitness', label: 'Fitness', Icon: Activity };

const voiceLabels: Record<AccountNavVoiceState, string> = {
  idle: '',
  connecting: 'Connecting',
  live: 'Live',
  ending: 'Ending',
};

type Props = {
  assistantName: string;
  coachName?: string;
  activePage?: AccountNavPage;
  onPage: (page: AccountNavPage) => void;
  onTalk: (event: MouseEvent<HTMLButtonElement>) => void;
  talkOpen: boolean;
  talkDisabled?: boolean;
  talkDescriptionId?: string;
  voiceState: AccountNavVoiceState;
  voiceNotice?: ReactNode;
};

const noticeId = 'cupcake-voice-terms';
const holdMs = 400;

// A touch can start on the dock but end over a *new* dialog action. Suppress
// its compatibility click before it can hit the backdrop, Cancel or even Save.
function suppressReleaseClick() {
  const guard = new AbortController();
  const options = { capture: true, signal: guard.signal };
  window.addEventListener('click', event => {
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    guard.abort();
  }, options);
  window.addEventListener('pointerdown', () => guard.abort(), options);
  window.setTimeout(() => guard.abort(), 600);
}

function useTalkGesture(canHold: boolean, onTalk: Props['onTalk']) {
  const cancelPress = useRef<(() => void) | null>(null);
  const skipClick = useRef(false);
  useEffect(() => () => cancelPress.current?.(), [canHold]);

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!event.isTrusted || !event.isPrimary || event.button !== 0) return;
    cancelPress.current?.();
    skipClick.current = false;
    if (!canHold) return;
    const { pointerId, currentTarget: trigger, clientX, clientY } = event;
    const startedAt = performance.now();
    const events = new AbortController();
    let release: ReturnType<typeof openQuickLog>;
    const timer = window.setTimeout(() => {
      // Even a denied or unsupported microphone must never fall through to Live.
      skipClick.current = true;
      if (trigger.isConnected && !trigger.disabled && !document.hidden) release = openQuickLog(trigger, {}, 'hold');
    }, holdMs);
    const finish = (cancelled: boolean) => {
      window.clearTimeout(timer);
      events.abort();
      cancelPress.current = null;
      if (cancelled || performance.now() - startedAt >= holdMs) skipClick.current = true;
      if (!cancelled && skipClick.current) suppressReleaseClick();
      release?.(cancelled);
    };
    const cancel = () => finish(true);
    cancelPress.current = cancel;
    // The new modal can take focus and pointer capture away from the dock.
    const options = { capture: true, signal: events.signal };
    window.addEventListener('pointerup', e => { if (e.pointerId === pointerId) finish(false); }, options);
    window.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) cancel(); }, options);
    window.addEventListener('pointermove', e => {
      if (e.pointerId === pointerId && !skipClick.current && Math.hypot(e.clientX - clientX, e.clientY - clientY) > 14) cancel();
    }, options);
    window.addEventListener('blur', e => { if (e.target === window) cancel(); }, options);
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, options);
  }

  function onClick(event: MouseEvent<HTMLButtonElement>) {
    if (skipClick.current && event.detail > 0) { event.preventDefault(); return; }
    onTalk(event);
  }
  return { onPointerDown, onClick };
}

export function AccountNavigation({ assistantName, coachName, activePage, onPage, onTalk, talkOpen, talkDisabled, talkDescriptionId, voiceState, voiceNotice }: Props) {
  const talkStatusId = useId();
  const hintId = useId();
  const canHold = voiceState === 'idle' && !talkOpen && !talkDisabled;
  const gesture = useTalkGesture(canHold, onTalk);
  const voiceLabel = voiceLabels[voiceState];
  const talkDescription = [
    talkDescriptionId,
    voiceNotice && talkDescriptionId !== noticeId && noticeId,
    voiceLabel && talkStatusId,
    canHold && hintId,
  ].filter(Boolean).join(' ') || undefined;
  const renderDestination = ({ page, label, Icon, accessibleLabel }: Destination) => (
    <button key={page} type="button" className={page === 'snap' ? 'cc-account-nav-button cc-account-nav-camera' : 'cc-account-nav-button'} data-nav={page}
      aria-current={activePage === page ? 'page' : undefined} onClick={() => onPage(page)}
      aria-label={accessibleLabel}>
      <span className="cc-account-nav-icon"><Icon size={21} aria-hidden="true" /></span>
      <span>{label}</span>
    </button>
  );

  return (
    <nav className="cc-nav cc-account-nav" aria-label={assistantName}>
      <div className="cc-account-nav-items">
        {beforeTalk.map(renderDestination)}
        <button type="button" className="cc-account-nav-button cc-account-nav-talk" data-nav="talk"
          aria-label={`Talk to ${coachName || assistantName}`} aria-controls="cupcake-live-call" aria-expanded={talkOpen}
          aria-describedby={talkDescription} disabled={talkDisabled} {...gesture}
          title={canHold ? 'Tap to call · Hold to log' : undefined}
          aria-keyshortcuts={canHold ? 'Shift+Enter' : undefined}
          onContextMenu={event => { if (canHold) event.preventDefault(); }}
          onKeyDown={event => {
            if (canHold && event.isTrusted && event.shiftKey && event.key === 'Enter') {
              event.preventDefault();
              if (!event.repeat) openQuickLog(event.currentTarget, {}, 'type');
            }
          }}>
          <span className="cc-account-nav-icon"><Phone size={21} aria-hidden="true" /></span>
          <span className="cc-account-nav-talk-copy">
            <span>Talk</span>
            {voiceLabel && <span className="cc-account-nav-state" aria-hidden="true">{voiceLabel}</span>}
          </span>
        </button>
        {renderDestination(fitness)}
      </div>
      {canHold && <span className="cc-account-nav-sr-only" id={hintId}>Tap to call. Hold to dictate a quick log. Shift Enter to type.</span>}
      {voiceNotice && <p className="cc-account-nav-notice" id={noticeId}>{voiceNotice}</p>}
      <span className="cc-account-nav-sr-only" id={talkStatusId} role="status">
        {voiceLabel && `Voice call: ${voiceLabel}`}
      </span>
    </nav>
  );
}
