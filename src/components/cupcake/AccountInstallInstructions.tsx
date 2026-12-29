import { useState } from 'react';
import { ChevronDown, Share } from 'lucide-react';
import { ACCOUNT_INSTALL_URL, CUPCAKE_ACCOUNT_INSTALL_URL, accountInstallIcon, CUPCAKE_ACCOUNT_INSTALL_ICON, isCupcakeAccountInstall, isInstalledApp, isMatthieuAccountInstall } from './accountInstall';
import { detectPlatform, isNativeIPhone } from './accountDeviceChoice';
import { readAccountPersonaCache } from './assistantAppearance';

function accountHomeScreenBrand() {
  const cupcake = isCupcakeAccountInstall();
  const matthieu = isMatthieuAccountInstall();
  const persona = cupcake ? 'cupcake' : matthieu ? 'matthieu' : readAccountPersonaCache().persona;
  return {
    name: persona === 'matthieu' ? 'Matthieu' : 'Cupcake',
    url: persona === 'matthieu' ? ACCOUNT_INSTALL_URL : CUPCAKE_ACCOUNT_INSTALL_URL,
    namedLink: cupcake || matthieu,
  };
}

export function AndroidInstallInstructions({ onAndroid, standalone, canInstall, onInstall }: {
  onAndroid: boolean; standalone: boolean; canInstall: boolean; onInstall: () => void;
}) {
  const brand = accountHomeScreenBrand();
  return <div className="nx-connect-steps">
    <p>This shortcut opens the web app. For phone steps, use Health Connect with the Google Play app.</p>
    {!standalone && (onAndroid && brand.namedLink && canInstall
      ? <button type="button" className="nx-connect-cta" onClick={onInstall}>Install {brand.name} web shortcut</button>
      : <ol>
        {(!onAndroid || !brand.namedLink) && <li>On your Android phone, open <a className="cc-text-button" href={brand.url}>{brand.name}’s web install page</a> in Chrome.</li>}
        <li>In Chrome’s menu, choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
      </ol>)}
    <p>Press and hold the installed icon for <strong>Scan food or receipt</strong>, <strong>Talk</strong>, or <strong>Message</strong>.</p>
  </div>;
}

export function AccountInstallInstructions() {
  const { name, url } = accountHomeScreenBrand();
  return <section className="cc-account-controls" aria-label="Add to iPhone Home Screen">
    <h3>iPhone Home Screen</h3>
    {name === 'Cupcake' && <p><a className="cc-text-button" href="/cupcake-widget/index.html" target="_blank" rel="noopener noreferrer">Set up the Cupcake Shortcuts widget</a> for Today, Camera, Quick Note and Talk.</p>}
    <p>For a {name} Home Screen icon, open <a className="cc-text-button" href={url}>Add {name} to iPhone</a> in Safari.</p>
    <SafariInstructions name={name}/>
    <p className="cc-muted cc-small">An internet connection is required. Adding the icon does not connect Apple Health. Record or import audio on this device, then choose Save audio to account to keep a private account copy. Meeting audio sharing needs a compatible desktop browser; phone-call recording is not supported.</p>
  </section>;
}

function SafariInstructions({name}:{name:string}) {
  return <ol style={{listStyle:'decimal',paddingLeft:20}}>
    <li>In Safari, tap <Share size={16} aria-hidden="true" style={{display:'inline',verticalAlign:'text-bottom'}}/> <strong>Share</strong>. Look under <strong>More (…)</strong> if needed.</li>
    <li>Choose <strong>Add to Home Screen</strong>. Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
    <li>After setup, tap the {name} icon on your Home Screen. Sign in if asked.</li>
  </ol>;
}

// A link opened in a messenger may lack Safari's install menu. Copy only the
// fixed public launch URL, never the invitation, current address or session.
function CopyInstallURL({url}:{url:string}) {
  const [result,setResult] = useState<'pending'|'copied'|'manual'>('pending');
  const clean = new URL(url, window.location.origin).href;
  async function copy() {
    try { await navigator.clipboard.writeText(clean); setResult('copied'); }
    catch { setResult('manual'); }
  }
  return <>
    <p>Copy the app link, then paste it into Safari on your iPhone.</p>
    <button type="button" className="cc-secondary" onClick={copy}>Copy app link</button>
    <div role="status">
      {result === 'copied' && 'Link copied. Open Safari and paste it in the address bar.'}
      {result === 'manual' && <label>Press and hold to copy the app link
        <input type="text" readOnly value={clean} onFocus={e=>e.currentTarget.select()}/>
      </label>}
    </div>
  </>;
}

export function FirstVisitIPhone() {
  if (detectPlatform() !== 'ios') return null;
  const native = isNativeIPhone();
  const standalone = native || isInstalledApp();
  const matthieu = isMatthieuAccountInstall();
  const name = matthieu ? 'Matthieu' : 'Cupcake';
  const url = matthieu ? ACCOUNT_INSTALL_URL : CUPCAKE_ACCOUNT_INSTALL_URL;
  const safari = /Version\/[\d.]+.*Safari\//.test(navigator.userAgent);
  const clean = window.location.pathname + window.location.search + window.location.hash === url;
  return <details className="cc-iphone-first">
    <summary>
      <img alt="" width={42} height={42} src={accountInstallIcon() ?? CUPCAKE_ACCOUNT_INSTALL_ICON}/>
      <span>{standalone ? 'Apple Health' : 'Add to Home Screen'}
        <small>{standalone ? 'Optional iPhone connection' : 'iPhone setup and Apple Health'}</small>
      </span>
      <ChevronDown size={20} aria-hidden="true"/>
    </summary>
    <div>
      {!standalone && <>
        {(!safari || !clean) && <CopyInstallURL url={url}/>}
        <SafariInstructions name={name}/>
      </>}
      {native
        ? <p><strong>Apple Health is optional.</strong> After setup, tap <strong>Health</strong> in Cupcake. Choose what to read, then review the records before sending them to your account.</p>
        : <>
          <p><strong>Apple Health is optional.</strong> Direct sync requires the separate Cupcake Health app and your permission. It’s in private testing.</p>
          <p>Already have Cupcake Health? After setup, go to <strong>Settings → Connections → Apple Health</strong> in Cupcake.</p>
        </>}
    </div>
  </details>;
}
