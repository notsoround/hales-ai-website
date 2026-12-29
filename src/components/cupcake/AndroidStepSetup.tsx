import { ExternalLink, Smartphone } from 'lucide-react';
import { detectPlatform } from './accountDeviceChoice';
import './android-step-setup.css';

// Generic, list-restricted Play opt-in. Never append a Cupcake invite, account or return URL.
const play = 'https://play.google.com/apps/internaltest/4700293362169694661';
// Play 0.1.5 exports DeviceSettingsActivity. Its health activity is private.
const settings = 'intent://device/settings#Intent;scheme=cupcake-app;package=ai.hales.cupcake;end';

export function AndroidStepSetup() {
  const android = detectPlatform() === 'android';
  return <div className="cc-step-setup" role="group" aria-label="Android step setup">
    <p>Health Connect needs the Google Play app. Keep your existing Cupcake login.</p>
    <a className="cc-step-play" href={play} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      Join the test on Google Play <ExternalLink size={16} aria-hidden/>
    </a>
    <p className="cc-step-login">Use the invited Google account to install Cupcake. Your Cupcake email can be different.</p>
    {android && <a className="cc-step-native" href={settings} referrerPolicy="no-referrer">
      <Smartphone size={17} aria-hidden/> Open Android app settings
    </a>}
    <p>{!android && 'On Android, open this page and tap “Open Android app settings”. '}Choose <strong>Account &amp; Health Connect</strong>.</p>
    <details className="cc-step-guide">
      <summary>Link and send steps</summary>
      <ol>
        <li>Tap <b>Link my Cupcake account</b> if needed. In the browser on this phone, match your Cupcake account and the last 8 characters. After each approval, tap <b>Return to Android app</b>, then <b>Return to Cupcake</b>.</li>
        <li>Select <b>Step records</b> and <b>Allow reading in Android</b>. Turn on Steps and tap Allow. Choose <b>Approve sharing in browser</b> if asked. Return to Cupcake.</li>
        <li>Tap <b>Send last 24 hours</b>. Wait for <b>Last upload confirmed</b>, then tap <b>Done · Back to Cupcake</b> and check Today. Preview alone stays on your phone.</li>
      </ol>
      <p>Missing the link button? Finish any pending browser request or check <b>Wrong account?</b> → <b>Check profile</b> in the Play app.</p>
      <p>Send again when you want to update. If Play says you’re ineligible, check which Google account is selected. Your web shortcut still works for other features.</p>
    </details>
  </div>;
}
