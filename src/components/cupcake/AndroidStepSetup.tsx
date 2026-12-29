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
    <p>Install or update Cupcake from Google Play. Send steps once or turn on automatic steps on supported phones.</p>
    <a className="cc-step-play" href={play} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      Join the test on Google Play <ExternalLink size={16} aria-hidden/>
    </a>
    <p className="cc-step-login">Use the invited Google account in Play. Keep your existing Cupcake login.</p>
    {android && <a className="cc-step-native" href={settings} referrerPolicy="no-referrer">
      <Smartphone size={17} aria-hidden/> Open Android app settings
    </a>}
    <p>{!android && 'On Android, open this page and tap “Open Android app settings”. '}Choose <strong>Account &amp; Health Connect</strong>.</p>
    <details className="cc-step-guide">
      <summary>Link and send steps</summary>
      <ol>
        <li>Tap <b>Link my Cupcake account</b> if needed. Match your account and the last 8 characters in this phone’s browser. After each approval, tap <b>Return to Android app</b>, then <b>Return to Cupcake</b>.</li>
        <li>Select <b>Step records</b> and <b>Allow reading in Android</b>. Allow Steps. If asked, tap <b>Approve sharing in browser</b> and include <b>Step records</b>.</li>
        <li>Choose one in the Play app.
          <ul>
            <li><b>Turn on automatic steps</b> · Available on supported phones from version 0.1.6 (8). Allow background reading to send the last 24 hours of steps about every 15 minutes, even while closed. Android can delay uploads.</li>
            <li><b>Send last 24 hours</b> · Send once. Use this on version 0.1.5 (7) or phones without background access. Preview alone stays on your phone.</li>
          </ul>
        </li>
      </ol>
      <p><b>Automatic steps on</b> confirms the setting. Check for <b>Upload verified</b> or <b>Last upload confirmed</b> to see if data arrived. Tap <b>Done · Back to Cupcake</b> to check Today.</p>
      <p>To return to manual, tap <b>Turn off automatic steps</b>. Sharing lasts up to 30 days. If it expires, you revoke sharing or you relink, approve step sharing and turn automatic steps on again.</p>
      <p>Missing the link button? Finish any pending browser request or check <b>Wrong account?</b> → <b>Check profile</b> in the Play app.</p>
      <p>If Play says you’re ineligible, check which Google account is selected. Your web shortcut still works for other features.</p>
    </details>
  </div>;
}
