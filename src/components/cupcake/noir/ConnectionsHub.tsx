import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Smartphone, HeartPulse, Droplet, Landmark } from 'lucide-react';
import { HealthUploadCheck } from '../NativeHealthControls';
import { AccountBankConnection } from '../AccountBankConnection';
import { useCGMSupported } from '../accountCGMVisibility';
import { AndroidInstallInstructions } from '../AccountInstallInstructions';
import { isInstalledApp } from '../accountInstall';
import { detectPlatform, isNativeIPhone, type DeviceChoice } from '../accountDeviceChoice';
import './connections.css';
import './noir-connect.css';

type Row = { key: string; icon: ReactNode; title: string; note: string; detail: ReactNode };

function StepSyncHelp() {
  return <details className="nx-connect-steps"><summary>How step sync works</summary>
      <p>If Health offers “Sync when Cupcake opens”, you can turn it on for iPhone steps. Otherwise, review and send each preview. Your Health connection stays separate from the account open here.</p>
    </details>;
}

function IPhoneHealthSetup({ onIPhone, exporter }: { onIPhone: boolean; exporter: ReactNode }) {
  if (isNativeIPhone()) return <section id="account-health-connection" tabIndex={-1} className="nx-iphone-health" aria-label="Apple Health connection">
    <p className="nx-connect-note">For a smart scale, allow its app to write weight to Apple Health. Check that your latest reading appears there.</p>
    <p>Tap Health in Cupcake to preview your records. If asked to sign in again, use the same Cupcake email. Check the account before sending.</p>
    <a className="nx-connect-cta" href="ai.hales.cupcake.health.preview.ios:/connect" rel="noreferrer" referrerPolicy="no-referrer">Open Health in Cupcake</a>
    <HealthUploadCheck source="ios_healthkit"/>
    <StepSyncHelp/>
    <details className="nx-connect-steps"><summary>Other export options</summary>{exporter}</details>
  </section>;
  return <section id="account-health-connection" tabIndex={-1} className="nx-iphone-health" aria-label="Apple Health connection">
    <h3>Cupcake Health <span className="nx-connect-badge">iOS 17+</span></h3>
    <p className="nx-connect-note">For testers who already have the iPhone app. No public download yet. No paid exporter needed.</p>
    <details className="nx-connect-steps">
      <summary>I have the iPhone app</summary>
      <ol>
        <li>In Cupcake Health, pick your records and tap <strong>Choose access &amp; read</strong> for a private preview.</li>
        <li>Tap <strong>Connect account in secure browser</strong>. Check the codes match, then <strong>Set up selected health uploads</strong>.</li>
        <li>Tap <strong>Review upload</strong>. If the details look right, tap <strong>Upload this preview</strong>.</li>
      </ol>
      {onIPhone && <a className="nx-open-health" href="ai.hales.cupcake.health.preview.ios:/connect" rel="noreferrer" referrerPolicy="no-referrer">Open Cupcake Health</a>}
    </details>
    <HealthUploadCheck source="ios_healthkit"/>
    <StepSyncHelp/>
    {exporter}
  </section>;
}

export function ConnectionsHub({ appleHealth, iphoneInstall, canInstall, onInstall, choice, onChoice, openRequest }: {
  appleHealth: ReactNode; iphoneInstall: ReactNode; canInstall: boolean; onInstall: () => void;
  choice: DeviceChoice; onChoice: (value: DeviceChoice) => void; openRequest: number;
}) {
  const [browserPlatform] = useState(detectPlatform);
  const native = isNativeIPhone();
  const cgmSupported = useCGMSupported();
  const [narrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  const platform = native || choice === 'auto' ? browserPlatform : choice;
  const androidFirst = platform === 'android';
  const firstInstall = native ? 'apple-health' : androidFirst ? 'install-android' : 'install-ios';
  const firstHealth = androidFirst ? 'health-connect' : 'apple-health';
  const standalone = isInstalledApp();
  const startOpen = (key: string) => (platform === 'desktop' && !narrow)
    || key === firstHealth || (key === firstInstall && !(standalone && platform === browserPlatform));
  const installRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!openRequest) return;
    const frame = requestAnimationFrame(() => {
      if (!installRef.current) return;
      installRef.current.open = true;
      installRef.current.querySelector('summary')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [openRequest]);
  const installAndroid: Row = { key: 'install-android', icon: <Smartphone size={18} aria-hidden="true" />, title: 'Android Home screen', note: 'Install from Chrome',
    detail: <AndroidInstallInstructions onAndroid={browserPlatform === 'android'} standalone={browserPlatform === 'android' && standalone} canInstall={canInstall} onInstall={onInstall}/> };
  const installIphone: Row = { key: 'install-ios', icon: <Smartphone size={18} aria-hidden="true" />, title: 'iPhone Home Screen', note: 'Add from Safari', detail: iphoneInstall };
  const health: Row = { key: 'apple-health', icon: <HeartPulse size={18} aria-hidden="true" />, title: 'Apple Health', note: 'iPhone · sleep, heart rate, steps and weight',
    detail: <IPhoneHealthSetup onIPhone={browserPlatform === 'ios'} exporter={appleHealth}/> };
  const android: Row = { key: 'health-connect', icon: <HeartPulse size={18} aria-hidden="true" />, title: 'Health Connect', note: 'Android · sleep, heart rate, steps and weight',
    detail: <><p className="nx-connect-note">In Cupcake by Hales on Android, open Sign in &amp; Health Connect and choose what to share.</p><HealthUploadCheck source="android_health_connect"/></> };
  const cgm: Row = { key: 'cgm', icon: <Droplet size={18} aria-hidden="true" />, title: 'Libre glucose sensor', note: 'Shown on Today when connected', detail: <p className="nx-connect-note">Your latest saved sensor reading appears on Today. Manual readings always work alongside it.</p> };
  const bank: Row = { key: 'bank', icon: <Landmark size={18} aria-hidden="true" />, title: 'Bank connection', note: 'Connect transactions for receipt matching', detail: <AccountBankConnection/> };
  const rows = native ? [health] : androidFirst ? [installAndroid, android, installIphone, health] : [installIphone, health, installAndroid, android];
  if (cgmSupported) rows.push(cgm);
  rows.push(bank);
  return <section className="nx-connect" aria-label="Connections">
    {!native && <div className="nx-device-choice">
      <label htmlFor="account-setup-device">Phone setup instructions</label>
      <select id="account-setup-device" value={choice} onChange={event => {
        const value = event.currentTarget.value;
        if (value === 'auto' || value === 'android' || value === 'ios') onChoice(value);
      }}>
        <option value="auto">Automatic ({browserPlatform === 'android' ? 'Android' : browserPlatform === 'ios' ? 'iPhone or iPad' : 'computer'})</option>
        <option value="android">Android</option>
        <option value="ios">iPhone</option>
      </select>
      <p>Saved for this account in this browser. This only changes which setup instructions appear first.</p>
    </div>}
    <ul>{rows.map(row => <li key={row.key}><details ref={row.key === firstInstall ? installRef : undefined} className="nx-connect-item" open={startOpen(row.key)}>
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
