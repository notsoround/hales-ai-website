import { useState, type FormEvent } from 'react';
import { accountHealth } from './accountSession';
import { friendlyError } from './friendlyError';

type Device = {
  id: string; label: string; timezone: string; preferred_source: string;
  created_at: number; expires_at: number; revoked_at: number | null;
  status: 'active' | 'expired' | 'revoked'; last_received_at: number | null;
  last_observed_at: string | null; metrics: string[];
};
type Sync = { devices: Device[]; last_received_at: number | null; last_observed_at: string | null; metrics: string[]; coverage_note: string };
type Setup = { request_id: string; label: string; timezone: string; preferred_source: string; expires_in_days: number };
type Created = { device: Device; upload_credential?: string; credential_shown: boolean; upload_url: string };
const UPLOAD_URL = 'https://automate.hales.ai/api/health-auto-export';
const received = (epoch: number | null) => epoch == null ? 'No upload received' : new Date(epoch * 1000).toLocaleString();
const observed = (iso: string | null) => iso == null ? 'No supported observation received' : new Date(iso).toLocaleString();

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
    setBusy(true); setError(''); setErrorDetail('');
    try {
      const [list, status] = await Promise.all([
        accountHealth<{ devices: Device[] }>('devices/list', {}), accountHealth<Sync>('sync', {}),
      ]);
      setDevices(list.devices); setSync(status);
    } catch (reason) {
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
        setMessage('Upload authorization created. This does not confirm an Apple Health upload.');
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
    <p className="nx-connect-note">An alternative for scheduled uploads. This third-party app may require a paid plan.</p>
    <details className="nx-connect-steps">
      <summary>Set up Health Auto Export</summary>
      <a href="https://apps.apple.com/us/app/health-auto-export-json-csv/id1115567069" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">View on the App Store</a>
      <ol>
        <li>In Health Auto Export, open <strong>Export → Automated → New Automation</strong>. Choose <strong>REST API</strong> and <strong>JSON v2</strong>.</li>
        <li>Paste the URL below in Health Auto Export. Leave <strong>Timeout Interval</strong> at <strong>60 seconds</strong>. You can add the header in Edit after you choose your source.
          <input type="text" aria-label="REST API URL" value={UPLOAD_URL} readOnly onFocus={event => event.currentTarget.select()} />
        </li>
        <li>Select only the steps, heart rate or summarized sleep you want to share. Choose a preferred source and enter its exact name below.</li>
        <li>Set <strong>Date Range</strong> to <strong>Yesterday</strong>, turn on <strong>Summarize Data</strong> and set <strong>Time Grouping</strong> to <strong>Daily</strong>.</li>
        <li>Pause screen sharing. Tap <strong>Create Apple Health connection</strong> below to get your private upload credential. It appears once. In <strong>HTTP Headers</strong>, use <strong>Authorization</strong> as the key. Enter <strong>Bearer</strong>, a space and your upload credential as the value. Keep it private.</li>
        <li>Save, run <strong>Manual Upload</strong> on the iPhone and tap <strong>Check connection</strong> here.</li>
      </ol>
    </details>
    <button type="button" className="cc-secondary" disabled={busy} onClick={() => void refresh()}>Check connection</button>
    {!sync && <p className="cc-muted cc-small">No successful connection check yet. No sync is confirmed by this screen.</p>}
    {sync && <div role="status"><p><strong>Last upload received:</strong> {received(sync.last_received_at)}<br/><strong>Latest observation:</strong> {observed(sync.last_observed_at)}</p><p className="cc-muted cc-small">{sync.coverage_note} {sync.metrics.length ? `Received metrics: ${sync.metrics.join(', ')}.` : 'No supported metrics received yet.'}</p></div>}
    {error && <p role="alert">{error}</p>}
    {error && errorDetail && <div className="cc-friendly-error">
      <button type="button" className="cc-secondary" disabled={busy} onClick={() => void refresh()}>Retry</button>
      <details><summary>Technical details</summary><code>{errorDetail}</code></details>
    </div>}
    {message && <p role="status">{message}</p>}
    <form onSubmit={event => void create(event)}>
      <label className="cc-label">Device label<input required maxLength={80} value={label} disabled={busy || !!pending} onChange={event => setLabel(event.target.value)}/></label>
      <label className="cc-label">IANA Timezone<input required maxLength={100} value={timezone} disabled={busy || !!pending} onChange={event => setTimezone(event.target.value)}/></label>
      <label className="cc-label">Apple Health source name<input required maxLength={200} value={source} disabled={busy || !!pending} onChange={event => setSource(event.target.value)}/></label>
      <p className="cc-muted cc-small">Enter the exact source shown in Health Auto Export’s Preferred Sources. Select one source for each enabled metric. “All” does not establish verified daily step totals.</p>
      <label className="cc-label">Connection expiry (days)<input required type="number" min={1} max={90} step={1} value={expiry} disabled={busy || !!pending} onChange={event => setExpiry(event.target.value)}/></label>
      <button className="cc-secondary" disabled={busy}>{pending ? 'Retry same connection request' : 'Create Apple Health connection'}</button>
    </form>
    {pending && <p className="cc-muted cc-small">This setup is awaiting confirmation. Retry keeps the same request. If its credential was lost, check devices, revoke that authorization and create a new connection.</p>}
    {credential && <div className="cc-account-credential">
      <p><strong>Shown once.</strong> Keep this private. Copy it into Health Auto Export now. After you hide it, reload or sign out, it cannot be retrieved here.</p>
      <label className="cc-label">Upload endpoint<input aria-label="Upload endpoint" readOnly value={UPLOAD_URL}/></label>
      <label className="cc-label">Upload credential<textarea aria-label="Upload credential" onFocus={event => event.currentTarget.select()} readOnly autoComplete="off" spellCheck={false} rows={3} value={credential.value}/></label>
      <p className="cc-muted cc-small">Use one row in HTTP Headers.<br/><strong>Key</strong> — <code>Authorization</code><br/><strong>Value</strong> — type <code>Bearer</code>, press space once and paste the upload credential above.</p>
      <p className="cc-muted cc-small">Use JSON v2 · Yesterday · Summarize Data on · Daily. Only share steps, heart rate and summarized sleep. Only daily steps from the exact preferred source can count as verified totals. Save and run <strong>Manual Upload</strong> to test.</p>
      <button type="button" className="cc-text-button" onClick={() => setCredential(null)}>Hide credential</button>
    </div>}
    {devices.length > 0 && <ul aria-label="Apple Health devices" style={{ paddingLeft: 0, listStyle: 'none' }}>{devices.map(device => <li key={device.id} style={{ marginTop: 16 }}>
      <strong>{device.label}</strong> · {device.status === 'active' ? 'Upload authorization active' : device.status}<br/>
      <small>{device.timezone} · source: {device.preferred_source} · expires {new Date(device.expires_at * 1000).toLocaleDateString()}</small><br/>
      <small>{received(device.last_received_at)} · latest observation: {observed(device.last_observed_at)}</small>
      {device.status === 'active' && <button type="button" className="cc-text-button" disabled={busy} aria-label={`Revoke ${device.label}`} onClick={() => void revoke(device)}>Revoke connection</button>}
    </li>)}</ul>}
  </section>;
}
