import { Activity, Camera, Clock, Home, Phone, type LucideIcon } from 'lucide-react';
import { useId, type MouseEvent, type ReactNode } from 'react';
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

export function AccountNavigation({ assistantName, activePage, onPage, onTalk, talkOpen, talkDisabled, talkDescriptionId, voiceState, voiceNotice }: Props) {
  const talkStatusId = useId();
  const voiceLabel = voiceLabels[voiceState];
  const talkDescription = [
    talkDescriptionId,
    voiceNotice && talkDescriptionId !== noticeId && noticeId,
    voiceLabel && talkStatusId,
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
          aria-label={`Talk to ${assistantName}`} aria-controls="cupcake-assistant" aria-expanded={talkOpen}
          aria-describedby={talkDescription} disabled={talkDisabled} onClick={onTalk}>
          <span className="cc-account-nav-icon"><Phone size={21} aria-hidden="true" /></span>
          <span className="cc-account-nav-talk-copy">
            <span>Talk</span>
            {voiceLabel && <span className="cc-account-nav-state" aria-hidden="true">{voiceLabel}</span>}
          </span>
        </button>
        {renderDestination(fitness)}
      </div>
      {voiceNotice && <p className="cc-account-nav-notice" id={noticeId}>{voiceNotice}</p>}
      <span className="cc-account-nav-sr-only" id={talkStatusId} role="status">
        {voiceLabel && `Voice call: ${voiceLabel}`}
      </span>
    </nav>
  );
}
