import { ACCOUNT_INSTALL_URL, CUPCAKE_ACCOUNT_INSTALL_URL, isCupcakeAccountInstall, isMatthieuAccountInstall } from './accountInstall';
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
    {!standalone && (onAndroid && brand.namedLink && canInstall
      ? <button type="button" className="nx-connect-cta" onClick={onInstall}>Install {brand.name}</button>
      : <ol>
        {(!onAndroid || !brand.namedLink) && <li>On your Android phone, open <a className="cc-text-button" href={brand.url}>{brand.name}’s install page</a> in Chrome.</li>}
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
    <ol style={{ listStyle: 'decimal', paddingLeft: 20 }}>
      <li>Tap Safari’s Share button (in the Page Menu if needed).</li>
      <li>Choose Add to Home Screen. If shown, leave Open as Web App on, then tap Add.</li>
      <li>Open {name} from your Home Screen. Sign in to your account if asked.</li>
    </ol>
    <p className="cc-muted cc-small">An internet connection is required. Adding the icon does not connect Apple Health. Record or import audio on this device, then choose Save audio to account to keep a private account copy. Meeting audio sharing needs a compatible desktop browser; phone-call recording is not supported.</p>
  </section>;
}
