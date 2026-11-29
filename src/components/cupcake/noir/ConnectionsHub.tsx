/** Connections: one clean list that knows which phone you're on. Your phone's own steps come first; each row opens its detail.
 *  Only real connections are listed; nothing here creates a connection by itself. */
import { useState, type ReactNode } from 'react';
import { ChevronRight, Smartphone, HeartPulse, Droplet, Landmark } from 'lucide-react';
import { AccountBankConnection } from '../AccountBankConnection';
import { AndroidInstallInstructions } from '../AccountInstallInstructions';
import { isInstalledApp } from '../accountInstall';
import './connections.css';
import './noir-connect.css';

export type Platform = 'ios' | 'android' | 'desktop';
export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

type Row = { key: string; icon: ReactNode; title: string; note: string; detail: ReactNode };

export function ConnectionsHub({ appleHealth, iphoneInstall, canInstall, onInstall }: {
  appleHealth: ReactNode; iphoneInstall: ReactNode; canInstall: boolean; onInstall: () => void; assistantName: string;
}) {
  const [platform] = useState(detectPlatform);
  const [narrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  // Phones and narrow viewports open only the top relevant rows; a wide computer shows every detail.
  const standalone = isInstalledApp();
  const startOpen = (key: string) => (platform === 'desktop' && !narrow)
    || ((platform === 'ios' || (platform === 'desktop' && narrow)) && (key === 'apple-health' || (key === 'install' && !standalone)))
    || (platform === 'android' && key === 'install' && !standalone);
  const install: Row = platform === 'android'
    ? { key: 'install', icon: <Smartphone size={18} aria-hidden="true" />, title: 'Home screen', note: standalone ? 'Android · app shortcuts' : 'Android · install and shortcuts', detail: <AndroidInstallInstructions standalone={standalone} canInstall={canInstall} onInstall={onInstall}/> }
    : { key: 'install', icon: <Smartphone size={18} aria-hidden="true" />, title: 'Home screen', note: platform === 'ios' ? 'iPhone · add from Safari' : 'Add on your phone', detail: iphoneInstall };
  const health: Row = { key: 'apple-health', icon: <HeartPulse size={18} aria-hidden="true" />, title: 'Apple Health', note: platform === 'android' ? 'For iPhone users' : 'Steps, sleep, weight and more', detail: appleHealth };
  const android: Row = { key: 'health-connect', icon: <HeartPulse size={18} aria-hidden="true" />, title: 'Health Connect', note: 'Android · sleep, heart rate and steps',
    detail: <p className="nx-connect-note">In Cupcake Health Preview on Android, connect your account and choose which records to share. To check the last saved sync, open <strong>Settings → Account &amp; security → Mobile app connections → Health uploads</strong>.</p> };
  const cgm: Row = { key: 'cgm', icon: <Droplet size={18} aria-hidden="true" />, title: 'Libre glucose sensor', note: 'Shown on Today when connected', detail: <p className="nx-connect-note">Your latest saved sensor reading appears on Today. Manual readings always work alongside it.</p> };
  const bank: Row = { key: 'bank', icon: <Landmark size={18} aria-hidden="true" />, title: 'Bank connection', note: 'Connect transactions for receipt matching', detail: <AccountBankConnection/> };
  const rows = platform === 'android' ? [install, android, cgm, health, bank] : [install, health, cgm, android, bank];
  return <section className="nx-connect" aria-label="Connections">
    <p className="nx-connect-device">{platform === 'ios' ? 'On iPhone · iPhone steps first' : platform === 'android' ? 'On Android · Android steps first' : narrow ? 'Compact view · tap any connection for details' : 'On a computer · every option shown'}</p>
    <ul>{rows.map(row => <li key={row.key}><details className="nx-connect-item" open={startOpen(row.key)}>
      <summary className="nx-connect-row">
        <span className="nx-connect-icon">{row.icon}</span>
        <span className="nx-connect-text"><b>{row.title}</b><small>{row.note}</small></span>
        <ChevronRight size={16} className="nx-connect-chevron" aria-hidden="true" />
      </summary>
      <div className="nx-connect-detail">{row.detail}</div>
    </details>
    </li>)}</ul>
  </section>;
}
