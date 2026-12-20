import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { isNativeIPhone } from './accountDeviceChoice';
import { CUPCAKE_ACCOUNT_INSTALL_URL, isInstalledApp } from './accountInstall';
import './testflight-handoff.css';

// Set only after verifying the public link for Cupcake's approved external group.
// The address is fixed at build time. Invitation data cannot select it.
const TESTFLIGHT_JOIN_URL: string | null = 'https://testflight.apple.com/join/9DBmxeus';

function joinLink() {
  if (!TESTFLIGHT_JOIN_URL || !/^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]+$/.test(TESTFLIGHT_JOIN_URL)) return null;
  if (isNativeIPhone() || isInstalledApp() || !/\biPhone\b.*Version\/[\d.]+ Mobile\/\w+ Safari\/[\d.]+$/.test(navigator.userAgent)) return null;
  if (location.hash || (location.search && location.search !== '?assistant=cupcake')) return null;
  return TESTFLIGHT_JOIN_URL;
}

type Props = { token: string; expiresAt: number; eligible: boolean; children: ReactNode };

export function TestFlightHandoff({ token, expiresAt, eligible, children }: Props) {
  const [web, setWeb] = useState(false);
  const [copy, setCopy] = useState<'idle'|'copied'|'blocked'>('idle');
  const [expired, setExpired] = useState(false);
  const href = eligible && !web ? joinLink() : null;
  const deadline = expiresAt * 1000;
  useEffect(() => {
    if (!href) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [href, deadline]);

  if (!href) return <>{children}</>;
  if (expired || Date.now() >= deadline) return <p role="alert">This invitation expired. Ask your coach for a new link.</p>;
  async function copyInvite() {
    if (Date.now() >= deadline) { setExpired(true); return; }
    try {
      // Rebuild only for an explicit copy. Never put this in the DOM or Apple link.
      await navigator.clipboard.writeText('https://hales.ai' + CUPCAKE_ACCOUNT_INSTALL_URL + '#invite=' + token);
      setCopy('copied');
    } catch { setCopy('blocked'); }
  }
  return <section className="cc-flight" aria-label="Install Cupcake on iPhone">
    <h2>Get Cupcake on your iPhone</h2>
    <ol>
      <li>Copy your private invite. You’ll paste it into the Cupcake app after installation.
        <button className="cc-primary" type="button" onClick={copyInvite}>
          {copy === 'copied' ? <Check size={19} aria-hidden/> : <Copy size={19} aria-hidden/>}
          {copy === 'copied' ? 'Copy invite again' : 'Copy private invite'}
        </button>
        <span role="status">
          {copy === 'copied' && 'Invite copied. Keep it private.'}
          {copy === 'blocked' && 'In Messages, press and hold the original Cupcake link, then tap Copy.'}
        </span>
      </li>
      <li>Install Apple’s <strong>TestFlight</strong> from the App Store if needed. In TestFlight, accept the beta and install Cupcake.
        <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
          onClick={event => { if (Date.now() >= deadline) { event.preventDefault(); setExpired(true); } }}>
          Open TestFlight <ExternalLink size={17} aria-hidden/>
        </a>
      </li>
      <li>Open <strong>Cupcake</strong>. Under <strong>Have an invite?</strong>, tap <strong>Paste</strong> and sign up. If needed, tap <strong>Home</strong> first.</li>
    </ol>
    <button type="button" className="cc-text-button" onClick={() => setWeb(true)}>Continue in Safari</button>
  </section>;
}
