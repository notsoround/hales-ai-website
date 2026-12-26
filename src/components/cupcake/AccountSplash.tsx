import { useEffect, useState } from 'react';
import { CUPCAKE_LAUNCH_ICON } from './accountInstall';
import { launchGuide } from './coachDisplay';
import { picture } from './onboarding/model';
import { publicAssistantBrand } from './assistantBrand';
import { loadSchemeChoice, resolveScheme } from './accountScheme';
import './account-launch.css';

type LaunchProps = { checkingSession?: boolean; unavailable?: boolean; onRetry?: () => void };

/** Public presentation only. Never read a saved identity or render private data before the session check. */
export function AccountSplash({ checkingSession = false, unavailable = false, onRetry }: LaunchProps) {
  const { name: brand, persona } = publicAssistantBrand();
  const guide = launchGuide(window.location.search);
  const name = guide?.[1] || brand;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (unavailable) return;
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [unavailable]);

  const status = unavailable ? `Couldn’t open ${name}`
    : checkingSession ? 'Checking your sign-in…' : `Opening ${name}…`;
  return <main className="cc-account-launch" data-account-splash="" data-persona={persona} data-scheme={resolveScheme(loadSchemeChoice())}>
    <div className="cc-account-launch-content">
      <div className="cc-account-launch-portrait" aria-hidden="true">
        {guide ? <span className="cc-launch-face"><img src={picture(guide[0])} alt="" width="84" height="84" /></span>
          : <img src={CUPCAKE_LAUNCH_ICON} alt="" width="84" height="84" />}
      </div>
      <p role="status" aria-atomic="true">{status}</p>
      {(slow || unavailable) && <button type="button" onClick={onRetry ?? (() => window.location.reload())}>
        {checkingSession ? 'Retry connection' : 'Reload app'}
      </button>}
    </div>
  </main>;
}
