import { Activity, Camera, Home, Library, Phone, type LucideIcon } from 'lucide-react';
import { useId, type MouseEvent } from 'react';
import './AccountNavigation.css';

export type AccountNavPage = 'feed' | 'snap' | 'fitness' | 'library';
export type AccountNavVoiceState = 'idle' | 'connecting' | 'live' | 'ending';

type Destination = {
  page: AccountNavPage;
  label: string;
  Icon: LucideIcon;
  accessibleLabel?: string;
  title?: string;
};

const beforeTalk: Destination[] = [
  { page: 'feed', label: 'Today', Icon: Home },
  { page: 'snap', label: 'Food', Icon: Camera, accessibleLabel: 'Camera and food log' },
];

const afterTalk: Destination[] = [
  { page: 'fitness', label: 'Fitness', Icon: Activity },
  { page: 'library', label: 'Library', Icon: Library, title: 'Saved calls, recordings and receipts' },
];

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
  voiceState: AccountNavVoiceState;
};

export function AccountNavigation({ assistantName, activePage, onPage, onTalk, talkOpen, voiceState }: Props) {
  const talkStatusId = useId();
  const voiceLabel = voiceLabels[voiceState];
  const renderDestination = ({ page, label, Icon, accessibleLabel, title }: Destination) => (
    <button key={page} type="button" className="cc-account-nav-button" data-nav={page}
      aria-current={activePage === page ? 'page' : undefined} onClick={() => onPage(page)}
      aria-label={accessibleLabel} title={title}>
      <span className="cc-account-nav-icon"><Icon size={21} aria-hidden="true" /></span>
      <span>{label}</span>
    </button>
  );

  return (
    <nav className="cc-nav cc-account-nav" aria-label={assistantName}>
      <div>
        {beforeTalk.map(renderDestination)}
        <button type="button" className="cc-account-nav-button cc-account-nav-talk" data-nav="talk"
          aria-label={`Talk to ${assistantName}`} aria-controls="cupcake-assistant" aria-expanded={talkOpen}
          aria-describedby={voiceLabel ? talkStatusId : undefined} onClick={onTalk}>
          <span className="cc-account-nav-icon"><Phone size={21} aria-hidden="true" /></span>
          <span className="cc-account-nav-talk-copy">
            <span>Talk</span>
            {voiceLabel && <span className="cc-account-nav-state" aria-hidden="true">{voiceLabel}</span>}
          </span>
        </button>
        {afterTalk.map(renderDestination)}
      </div>
      <span className="cc-account-nav-sr-only" id={talkStatusId} role="status">
        {voiceLabel && `Voice call: ${voiceLabel}`}
      </span>
    </nav>
  );
}
