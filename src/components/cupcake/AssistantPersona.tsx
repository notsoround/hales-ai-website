import { useId, useState } from 'react';
import { coachArt, coachDisplay, coachImage, type CoachPicker, type PublicArt } from './coachDisplay';
import type { Guide } from './onboarding/model';
import type { AssistantAppearanceState, Persona } from './assistantAppearance';
import { assertGeneration, sessionSnapshot } from './accountSession';
import { detectPlatform } from './accountDeviceChoice';
import { savePortrait, usePortrait, portrait } from './assistantArtwork';

type PortraitProps = { guide?: Guide; persona: Persona; name: string; small?: boolean; busy?: boolean };

const icon = '/cupcake-mark-v1.svg';

function AssistantImage({ guide }: { guide?: Guide }) {
  const photo = usePortrait(!!guide);
  const image = guide ? coachImage(guide, photo) : photo ? portrait : undefined;
  return <span className={image ? 'cc-assistant-photo' : 'cc-assistant-photo is-mark'}>
    <img className={guide && 'cc-coach-avatar'} src={image || icon} alt="" draggable={false} decoding="async" />
  </span>;
}

function CupcakeImageSetting({ coached }: { coached: boolean }) {
  const photo = usePortrait(coached);
  const generation = sessionSnapshot().generation;
  const [error, setError] = useState(false);
  function select(showPhoto: boolean) {
    try {
      assertGeneration(generation);
      savePortrait(showPhoto);
      setError(false);
    } catch { setError(true); }
  }
  return <fieldset>
    <legend>Cupcake image · This device</legend>
    <div className="cc-cupcake-art">
      <button type="button" aria-pressed={!photo} onClick={() => select(false)}>
        <img src={icon} alt="" width="28" height="28" />Icon
      </button>
      <button type="button" aria-pressed={photo} onClick={() => select(true)}>
        <span className="cc-portrait-preview"><img src={portrait} alt="" width="28" height="28" loading="lazy" /></span>Portrait
      </button>
    </div>
    {error && <p role="status">Couldn’t save your image choice on this device.</p>}
  </fieldset>;
}

export function AssistantPortrait({ guide, persona, name, small = false, busy = false }: PortraitProps) {
  const label = name.trim() || (persona === 'matthieu' ? 'Matthieu' : 'Cupcake');
  return <span className={`cc-assistant-portrait${guide || persona === 'cupcake' ? ' is-photo' : ''}${small ? ' is-small' : ''}${busy ? ' is-busy' : ''}`} role="img" aria-label={`${label} assistant character`}>
    {guide || persona === 'cupcake' ? <AssistantImage guide={guide} /> : <svg viewBox="0 0 100 112" aria-hidden="true" focusable="false">
        <ellipse cx="50" cy="105" rx="27" ry="4" fill="#120f1f" opacity=".3" />
        <path d="M17 106 21 85q3-14 21-18h17q18 5 21 18l4 21" fill="var(--assistant-art-jacket)" />
        <path d="m39 69 11 18 11-18-5 37H44Z" fill="var(--assistant-art-light)" />
        <path d="m32 74 11 32h-9l-9-25 9-2-3-4Zm36 0-11 32h9l9-25-9-2 3-4Z" fill="var(--assistant-art-trim)" />
        <path d="M42 59v17q8 8 16 0V58" fill="#cf9b88" />
        <path d="M28 38q-2-25 22-25 24-1 24 25l-4 19q-5 14-20 17-15-4-20-18Z" fill="#e6b7a0" />
        <path d="M26 43q-7-14 3-26 6-12 26-9 13 0 19 12l-2 24-6-18q-13 6-26 0l-10 21Z" fill="#34232c" />
        <path d="M30 20q15-21 37-5" fill="none" stroke="#62414b" strokeWidth="5" strokeLinecap="round" />
        <path d="m34 39 10-1m12 0 10 1" stroke="#50343b" strokeWidth="2.8" strokeLinecap="round" />
        <g className="cc-assistant-eyes" fill="#48303d"><ellipse cx="40" cy="44" rx="2" ry="2.4" /><ellipse cx="61" cy="44" rx="2" ry="2.4" /></g>
        <path d="m50 43-2 9 4 1m-9 7q7 4 14-1" fill="none" stroke="#ac6f68" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M32 57q6 13 18 15 12-3 19-16l-3 9q-7 12-17 13-12-5-17-15Z" fill="#684246" opacity=".5" />
        <path d="m68 83 7 7m-43-7-8 7" stroke="var(--assistant-art-hair)" strokeWidth="1.5" /><circle cx="68" cy="94" r="2" fill="var(--assistant-art-spark)" />
    </svg>}
    {busy && <span className="cc-assistant-portrait-dot" aria-hidden="true" />}
  </span>;
}

// Explicit taps only. The Play app previews the public artwork before applying it.
export function AndroidArtwork({ persona, guide }: { persona: Persona; guide?: Guide }) {
  const photo = usePortrait(!!guide);
  const artwork = guide ? coachArt(guide, photo) : persona === 'matthieu' ? 'matthieu' : photo ? 'portrait' : 'mascot';
  const intent = (target: 'settings' | PublicArt) =>
    `intent://device/${target}#Intent;scheme=cupcake-app;package=ai.hales.cupcake;end`;
  const extended = !['portrait', 'mascot', 'matthieu'].includes(artwork);
  return <div className="cc-android-artwork">
    <a className="cc-secondary" href={intent(artwork)} referrerPolicy="no-referrer">Use on Android icon &amp; widget</a>
    <a className="cc-text-button" href={intent('settings')} referrerPolicy="no-referrer">Android app settings</a>
    <p>Review the icon, then tap Apply. {extended
      ? 'This portrait needs Android app 0.1.3 or later. Earlier versions support Cupcake and Matthieu.'
      : 'Requires Android app 0.1.2 or later. You can also hold the app icon and choose App settings.'}</p>
  </div>;
}

type AppearanceProps = AssistantAppearanceState & { coach?: CoachPicker };

export function AssistantAppearanceSettings({ appearance, setAppearance, persona, setPersona, name, setName, persistence, coach }: AppearanceProps) {
  const id = useId();
  const guide = coach?.guide;
  const fallback = <>
    <fieldset disabled={!persistence.editable}><legend>Character</legend><div className="cc-assistant-persona-options">{(['cupcake', 'matthieu'] as const).map(value => <button key={value} type="button" aria-pressed={persona === value} onClick={() => setPersona(value)}><AssistantPortrait persona={value} name={value === 'cupcake' ? 'Cupcake' : 'Matthieu'} /><span>{value === 'cupcake' ? 'Cupcake' : 'Matthieu'}</span></button>)}</div></fieldset>
    <label className="cc-assistant-preference">Assistant name<input aria-label="Assistant name" disabled={!persistence.editable} value={name} maxLength={24} autoComplete="off" onChange={e => setName(e.target.value)} onBlur={() => { if (!name.trim()) setName(persona === 'matthieu' ? 'Matthieu' : 'Cupcake'); }} /></label>
  </>;
  return <section className="cc-assistant-appearance-settings" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>Make it feel like you</h3>
    {coach && <>
      <button type="button" className="cc-secondary" aria-haspopup="dialog" disabled={coach.busy} onClick={coach.open}>
        {guide ? `Change coach · ${guide[1]}` : 'Choose a coach'}
      </button>
      <p>{guide ? `${guide[1]} guides Chat and uses ${coachDisplay[guide[0]].voice} for in-app Talk.` : 'Pick the coach you want in Chat and Talk.'} {coach.busy && 'Finish your conversation or recording to switch coaches.'}</p>
    </>}
    {!guide && <p>Choose the character and name you see in Cupcake. Your account and access stay the same.</p>}
    <label className="cc-assistant-preference">Appearance<select aria-label="Assistant appearance" disabled={!persistence.editable} value={appearance} onChange={e => setAppearance(e.target.value === 'rose' ? 'rose' : 'caribbean')}><option value="caribbean">Caribbean · turquoise & ocean</option><option value="rose">Violet · lilac & amethyst</option></select></label>
    {guide ? <details>
      <summary>Usual assistant when no coach is selected</summary>
      <p>These settings take effect if you clear your coach. They won’t change {guide[1]}.</p>
      {fallback}
    </details> : fallback}
    {(guide ? guide[0] === 'roxy' : persona === 'cupcake') && <CupcakeImageSetting coached={!!guide}/>}
    {persistence.mode === 'account' && detectPlatform() === 'android' && <AndroidArtwork guide={guide} persona={persona}/>}
    <p className="cc-assistant-preference-note" role={persistence.mode === 'account' ? 'status' : undefined}>{persistence.message}</p>
    {persistence.retry&&<button type="button" className="cc-text-button" onClick={persistence.retry}>Retry assistant preferences</button>}
    <p className="cc-assistant-preference-note">Colors and character are independent choices. Your system’s Reduce Motion setting is respected.</p>
  </section>;
}
