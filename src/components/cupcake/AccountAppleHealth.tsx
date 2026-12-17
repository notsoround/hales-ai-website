import { useRef, useState, type FormEvent } from 'react';
import { accountHealth } from './accountSession';
import { friendlyError } from './friendlyError';
import { healthMetricLabel, validateHealthStatus, type HealthDeviceStatus as Device, type HealthSyncStatus as Sync } from './accountHealthStatus';

type Setup = { request_id: string; label: string; timezone: string; preferred_source: string; expires_in_days: number };
type Created = { device: Device; upload_credential?: string; credential_shown: boolean; upload_url: string };
const UPLOAD_URL = 'https://automate.hales.ai/api/health-auto-export';
const received = (epoch: number | null) => epoch == null ? 'No upload received' : new Date(epoch * 1000).toLocaleString();
const names = (metrics: string[]) => [...new Set(metrics.map(healthMetricLabel))].join(', ');

function observation(device: Device) {
  if (!device.last_observed_at) return null;
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: device.timezone, dateStyle: 'medium' }).format(new Date(device.last_observed_at)) + ' (' + device.timezone + ')';
  } catch { return 'Date unavailable'; }
}

function UploadAddress({ setup = false }: { setup?: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(UPLOAD_URL);
      setNotice('URL copied.');
    } catch {
      field.current?.focus(); field.current?.select();
      setNotice('Select Copy to copy the URL.');
    }
  }
  return <div className="cc-export-copy">
    <input ref={field} aria-label={setup ? 'REST API URL' : 'Upload endpoint'} readOnly value={UPLOAD_URL} onFocus={e => e.currentTarget.select()}/>
    <button type="button" className="cc-text-button" onClick={copy}>Copy URL</button>
    <span className="cc-export-note" role="status">{notice}</span>
  </div>;
}

function PrivateCredential({ value, hide }: { value: string; hide: () => void }) {
  const reveal = useRef<HTMLElement>(null);
  const [notice, setNotice] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText('Bearer ' + value);
      setNotice('Header copied. Paste it into Value.');
    } catch {
      // Copying while screen sharing must never reveal the credential as a side effect.
      reveal.current?.focus();
      setNotice('Clipboard unavailable. In private, open the credential below and copy it. In Value, type Bearer and one space, then paste.');
    }
  }
  return <div className="cc-account-credential">
    <p><strong>Shown once.</strong> Keep this private. Paste into Health Auto Export before hiding, reloading or signing out.</p>
    <UploadAddress/>
    <p>Health Auto Export → HTTP Headers<br/>Key · <code>Authorization</code><br/>Value · includes <code>Bearer</code> and a space</p>
    <button type="button" className="cc-secondary" onClick={copy}>Copy header value</button>
    <span className="cc-export-note" role="status">{notice}</span>
    <details>
      <summary ref={reveal}>Show upload credential</summary>
      <label className="cc-label">Upload credential<textarea aria-label="Upload credential" onFocus={e => e.currentTarget.select()} readOnly autoComplete="off" spellCheck={false} rows={3} value={value}/></label>
    </details>
    <button type="button" className="cc-text-button" onClick={hide}>Hide credential</button>
  </div>;
}

function UploadResult({ device }: { device: Device }) {
  const upload = device.last_upload;
  if (!upload) return device.last_received_at == null ? null : <p>No result available for this upload.</p>;
  const reasons = new Set(Object.values(upload.ignored));
  const hints: string[] = [];
  if (['missing_source', 'nonpreferred_source', 'missing_or_nonpreferred_source'].some(reason => reasons.has(reason))) {
    hints.push('Source missing or different. In Health Auto Export, select “' + device.preferred_source + '” under Preferred Sources and turn it off under Excluded Sources.');
  }
  if (reasons.has('daily_past_day_required')) hints.push('For daily totals, choose Yesterday and group by Daily.');
  if (reasons.has('older_weight')) hints.push('A newer weight for the day is already saved.');
  if (reasons.has('unsupported_metric_or_units')) hints.push('Some measurements or units are unsupported.');
  if (reasons.has('no_samples') || (!upload.accepted_points && !reasons.size)) hints.push('Check Apple Health for readings on that date and allow Health Auto Export to read them.');
  if (reasons.size && !hints.length) hints.push('Check the activity log in Health Auto Export.');
  return <div className="cc-export-result">
    <strong>{upload.accepted_points ? `${upload.accepted_points} reading${upload.accepted_points === 1 ? '' : 's'} saved · ${names(upload.metrics)}` : 'No readings saved from this upload'}</strong>
    {!!hints.length && <details open={!upload.accepted_points}>
      <summary>{upload.accepted_points ? 'Some readings skipped' : 'What to check'}</summary>
      {hints.map(hint => <p className="cc-muted cc-small" key={hint}>{hint}</p>)}
    </details>}
  </div>;
}

export function AccountAppleHealth() {
  const [label, setLabel] = useState('My iPhone');
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || '');
  const [source, setSource] = useState('');
  const [expiry, setExpiry] = useState('30');
  const [devices, setDevices] = useState<Device[]>([]), [sync, setSync] = useState<Sync | null>(null);
  const [pending, setPending] = useState<Setup | null>(null);
  const [credential, setCredential] = useState<{ value: string; device: string } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [errorDetail, setErrorDetail] = useState('');

  const refresh = async () => {
    if (busy) return;
    setBusy(true); setError(''); setErrorDetail(''); setMessage('');
    try {
      const [list, status] = await Promise.all([
        accountHealth<{ devices: Device[] }>('devices/list', {}), accountHealth<Sync>('sync', {}),
      ]);
      const checked = validateHealthStatus({ ...status, devices: list.devices });
      setDevices(checked.devices); setSync(checked);
    } catch (reason) {
      setSync(null); setDevices([]);
      const shown = friendlyError(reason, 'Apple Health connection status couldn’t load right now.');
      setError(shown.text); setErrorDetail(shown.raw);
    }
    finally { setBusy(false); }
  };
  const create = async (event: FormEvent) => {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(''); setErrorDetail(''); setMessage(''); setCredential(null);
    try {
      let request = pending;
      if (!request) {
        const days = Number(expiry);
        if (/^(all|auto|\*)$/i.test(source.trim())) throw Error('Choose one named source in Health Auto Export.');
        if (!label.trim() || !source.trim() || !Number.isInteger(days) || days < 1 || days > 90) throw Error('Enter a device label, Apple Health source name and expiry from 1 to 90 days.');
        try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { throw Error('Enter a valid IANA timezone.'); }
        if (!timezone.trim()) throw Error('Enter a valid IANA timezone.');
        request = { request_id: crypto.randomUUID(), label: label.trim(), timezone, preferred_source: source.trim(), expires_in_days: days };
        setPending(request);
      }
      const result = await accountHealth<Created>('devices/create', request);
      if (!result.device?.id || result.upload_url !== UPLOAD_URL || typeof result.credential_shown !== 'boolean') throw Error('The upload setup was not confirmed. Check devices before starting another setup.');
      if (result.credential_shown) {
        if (!/^ah_[A-Za-z0-9_-]{43}$/.test(result.upload_credential || '')) throw Error('The upload credential was not confirmed. Check devices before starting another setup.');
        setCredential({ value: result.upload_credential!, device: result.device.id });
        setMessage('Connection created. Finish setup in Health Auto Export to send your first reading.');
      } else setMessage('This connection already exists. Its credential cannot be shown again. If you did not save it, revoke this device and create a new connection.');
      setDevices(current => [result.device, ...current.filter(device => device.id !== result.device.id)]);
      setPending(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Setup was not confirmed. Retry the same request, then check devices.'); }
    finally { setBusy(false); }
  };
  const revoke = async (device: Device) => {
    if (busy) return;
    setBusy(true); setError(''); setErrorDetail(''); setMessage('');
    try {
      const result = await accountHealth<{ revoked: boolean }>('devices/revoke', { device_id: device.id });
      if (result.revoked !== true) throw Error('Revocation was not confirmed. Check connection status.');
      setDevices(current => current.map(row => row.id === device.id ? { ...row, status: 'revoked' } : row));
      if (credential?.device === device.id) setCredential(null);
      setMessage('Upload authorization revoked. Previously saved observations stay unchanged.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Revocation was not confirmed.'); }
    finally { setBusy(false); }
  };

  return <section className="cc-account-controls" aria-label="Health Auto Export">
    <h3>Health Auto Export</h3>
    <p className="nx-connect-note">Scheduled uploads may require a paid plan. Use a separate connection and automation for each watch or scale.</p>
    <details className="nx-connect-steps">
      <summary>Set up Health Auto Export</summary>
      <a href="https://apps.apple.com/us/app/health-auto-export-json-csv/id1115567069" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">View on the App Store</a>
      <ol>
        <li>In Health Auto Export, open <strong>Export → Automated → New Automation</strong>. Choose <strong>REST API</strong> and <strong>JSON v2</strong>.</li>
        <li>Paste the Cupcake URL. Set <strong>Timeout Interval</strong> to <strong>60 seconds</strong>. You can add the header later in Edit.
          {!credential && <UploadAddress setup/>}
        </li>
        <li>For a scale, in Health Auto Export → <strong>Health Metrics</strong>, select only <strong>Weight</strong> (lb or kg). Turn <strong>Summarize Data</strong> off to send each weigh-in with its time. Today works.</li>
        <li>In Health Auto Export → <strong>Preferred Sources</strong>, select the source for each metric, such as Hume for Weight. Leave it off in <strong>Excluded Sources</strong>.</li>
        <li>For a watch, use a separate Health Auto Export automation. Select steps, heart rate or sleep. Choose <strong>Yesterday</strong>, turn on <strong>Summarize Data</strong> and set <strong>Time Grouping</strong> to <strong>Daily</strong>.</li>
        <li>Pause screen sharing. In Cupcake, enter the exact source name below and tap <strong>Create Apple Health connection</strong>. Use one connection per source.</li>
        <li>In Health Auto Export → <strong>HTTP Headers</strong>, use <strong>Authorization</strong> as the key. Paste the copied header value. For manual entry, use <strong>Bearer</strong>, a space and your upload credential.</li>
        <li>In Health Auto Export, turn on <strong>Enabled</strong> and save. Test with <strong>Manual Upload</strong> for a day with readings. In Cupcake, tap <strong>Check connection</strong> to see what was saved.</li>
      </ol>
    </details>
    <button type="button" className="cc-secondary" disabled={busy} onClick={() => void refresh()}>Check connection</button>
    {sync && <div role="status" className="cc-export-status">
      <p>{sync.last_received_at == null ? 'No upload received' : 'Last upload received · ' + received(sync.last_received_at)}</p>
      <details>
        <summary>About saved readings</summary>
        <p className="cc-muted cc-small">{sync.metrics.length ? 'Saved across uploads · ' + names(sync.metrics) : 'No supported readings saved yet.'}</p>
        <p className="cc-muted cc-small">{sync.coverage_note}</p>
      </details>
    </div>}
    {message && <p role="status">{message}</p>}
    {credential && <PrivateCredential value={credential.value} hide={() => { setCredential(null); setMessage(''); }}/>}
    {devices.length > 0 && <ul aria-label="Apple Health devices" className="cc-export-devices">{devices.map(device => <li key={device.id}>
      <strong>{device.label}</strong> · {device.preferred_source}
      <span className="cc-export-note">{device.last_received_at == null ? 'No upload received' : 'Received · ' + received(device.last_received_at)}</span>
      <UploadResult device={device}/>
      {device.last_observed_at && <span className="cc-export-note">Latest observation · {observation(device)}</span>}
      <span className="cc-export-note">{device.status === 'active' ? 'Upload authorization active' : device.status} · expires {new Date(device.expires_at * 1000).toLocaleDateString()}</span>
      {device.status === 'active' && <button type="button" className="cc-text-button" disabled={busy} aria-label={`Revoke ${device.label}`} onClick={() => void revoke(device)}>Revoke connection</button>}
    </li>)}</ul>}
    {error && <p role="alert">{error}</p>}
    {error && errorDetail && <div className="cc-friendly-error">
      <button type="button" className="cc-secondary" disabled={busy} onClick={() => void refresh()}>Retry</button>
      <details><summary>Technical details</summary><code>{errorDetail}</code></details>
    </div>}
    {!credential && <form onSubmit={event => void create(event)}>
      <label className="cc-label">Device label<input required maxLength={80} value={label} disabled={busy || !!pending} onChange={event => setLabel(event.target.value)}/></label>
      <label className="cc-label">IANA Timezone<input required maxLength={100} value={timezone} disabled={busy || !!pending} onChange={event => setTimezone(event.target.value)}/></label>
      <label className="cc-label">Apple Health source name<input required maxLength={200} value={source} disabled={busy || !!pending} onChange={event => setSource(event.target.value)}/></label>
      <p className="cc-muted cc-small">Match the exact name under Health Auto Export → Preferred Sources, such as Hume for a scale. Keep that source off under Excluded Sources.</p>
      <label className="cc-label">Connection expiry (days)<input required type="number" min={1} max={90} step={1} value={expiry} disabled={busy || !!pending} onChange={event => setExpiry(event.target.value)}/></label>
      <button className="cc-secondary" disabled={busy}>{pending ? 'Retry same connection request' : 'Create Apple Health connection'}</button>
    </form>}
    {pending && <p className="cc-muted cc-small">This setup is awaiting confirmation. Retry keeps the same request. If its credential was lost, check devices, revoke that authorization and create a new connection.</p>}
  </section>;
}
