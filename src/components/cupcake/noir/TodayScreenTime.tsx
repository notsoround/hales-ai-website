import { useEffect, useReducer, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Smartphone } from 'lucide-react';
import { accountData, sessionSnapshot, subscribeSession } from '../accountSession';
import { useDataChanged } from '../dataChanges';
import { useLab } from '../labsFlags';
import { formatScreenTimeMinutes, loadScreenTimeReport, screenTimeDayLabel, type ScreenTimeReport } from '../screenTimeReport';
import { durationLabel } from './dialReadings';
import './today-screen-time.css';

export function TodayScreenTime({ refreshDay }: { refreshDay: string }) {
  const enabled = useLab('today-screen-time');
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return enabled && session.identity ? <ScreenTimeReading key={session.generation} refreshDay={refreshDay} /> : null;
}

function ScreenTimeReading({ refreshDay }: { refreshDay: string }) {
  const [report, setReport] = useState<ScreenTimeReport | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refresh, reload] = useReducer(value => value + 1, 0);
  useEffect(() => {
    let current = true;
    setState('loading');
    loadScreenTimeReport(accountData).then(latest => {
      if (!current) return;
      setReport(latest);
      setState('ready');
    }).catch(() => {
      if (current) setState('error');
    });
    return () => { current = false; };
  }, [refresh, refreshDay]);
  useDataChanged([], reload);

  const icon = <Smartphone className="nx-screen-time-icon" size={19} aria-hidden="true" />;
  const retry = <button type="button" className="nx-screen-time-retry" onClick={reload}>Retry</button>;
  if (!report) {
    const status = state === 'ready' ? 'No report in the last 7 days' : state === 'error' ? 'Couldn’t load report' : 'Loading report…';
    return <div className="nx-screen-time nx-screen-time-empty">
      {icon}<span><strong>Screen time</strong><small role="status">{status}</small></span>
      {state === 'error' && retry}
    </div>;
  }

  const total = report.totalMinutes;
  const measured = report.apps.filter((app): app is typeof app & { minutes: number } => app.minutes !== null);
  const unreported = report.apps.filter(app => app.status === 'not_reported').map(app => app.name);
  const absent = report.apps.filter(app => app.status === 'not_installed').map(app => app.name);
  return <details className="nx-screen-time">
    <summary>
      {icon}
      <span className="nx-screen-time-title"><strong>Screen time</strong><small><time dateTime={report.date}>{screenTimeDayLabel(report.date)}</time> · Tracked apps</small></span>
      <b className="nx-screen-time-total">{total === null ? '—' : total > 0 && total < 1 ? '<1 min' : durationLabel(total)}</b>
      <ChevronDown className="nx-screen-time-chevron" size={16} aria-hidden="true" />
    </summary>
    <div className="nx-screen-time-breakdown">
      {measured.length > 0 ? <ul aria-label="Screen time by app">
        {measured.map(app => <li key={app.packageName}>
          <span>{app.name}</span>
          <span className="nx-screen-time-track" aria-hidden="true"><i style={{ width: `${total ? Math.min(100, 100 * app.minutes / total) : 0}%` }} /></span>
          <b>{formatScreenTimeMinutes(app.minutes)}</b>
        </li>)}
      </ul> : <p>No tracked app reported minutes.</p>}
      {unreported.length > 0 && <p><strong>No report</strong> · {unreported.join(', ')}</p>}
      {absent.length > 0 && <p><strong>Not installed</strong> · {absent.join(', ')}</p>}
      {state === 'error' && <p>Couldn’t check for a newer report. {retry}</p>}
    </div>
  </details>;
}
