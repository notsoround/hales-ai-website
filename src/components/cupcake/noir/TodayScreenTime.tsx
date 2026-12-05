import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Smartphone } from 'lucide-react';
import { accountData, sessionSnapshot, subscribeSession } from '../accountSession';
import { useDataChanged } from '../dataChanges';
import { useLab } from '../labsFlags';
import { formatScreenTimeMinutes, loadScreenTimeReports, reportTime, screenTimeDayLabel, type ScreenTimeReport } from '../screenTimeReport';
import { addDays } from '../nutritionModel';
import { useVisibleStepsRefresh } from './useVisibleStepsRefresh';
import { durationLabel } from './dialReadings';
import './today-screen-time.css';

export function TodayScreenTime({ refreshDay }: { refreshDay: string }) {
  const enabled = useLab('today-screen-time');
  return enabled ? <AccountScreenTime refreshDay={refreshDay} /> : null;
}

export type ScreenTimeCoverage = 'checking' | 'recorded' | 'no_report' | 'unavailable';

export function AccountScreenTime({ refreshDay, expanded = false, compact = false, onCoverage }: {
  refreshDay: string; expanded?: boolean; compact?: boolean; onCoverage?: (coverage: ScreenTimeCoverage) => void;
}) {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return session.identity ? <ScreenTimeReading key={session.generation} refreshDay={refreshDay} initiallyExpanded={expanded} compact={compact} onCoverage={onCoverage} /> : null;
}

function timeTotal(report: ScreenTimeReport) {
  const total = report.totalMinutes;
  return total === null ? '—' : total > 0 && total < 1 ? '<1 min' : durationLabel(total);
}

function reportCaption(report: ScreenTimeReport, today: string) {
  const day = report.date === today ? 'Today' : report.date === addDays(today, -1) ? 'Yesterday' : screenTimeDayLabel(report.date);
  if (report.windowKind === 'day_to_now') return day + ' · as of ' + reportTime(report, report.windowEnd);
  return screenTimeDayLabel(report.date) + (report.windowKind === 'full_day' ? ' · Full day' : ' · Saved report');
}

function AppBreakdown({ report }: { report: ScreenTimeReport }) {
  const total = report.totalMinutes;
  const coverage = report.windowKind === 'legacy'
    ? 'Reported window · ' + reportTime(report, report.windowStart, true) + ' – ' + reportTime(report, report.windowEnd, true)
    : report.windowKind === 'full_day' ? 'Tracked apps · Full day' : 'Tracked apps · Midnight to ' + reportTime(report, report.windowEnd);
  const measured = report.apps.filter((app): app is typeof app & { minutes: number } => app.minutes !== null);
  const unreported = report.apps.filter(app => app.status === 'not_reported').map(app => app.name);
  const absent = report.apps.filter(app => app.status === 'not_installed').map(app => app.name);
  return <>
    <p className="nx-screen-time-window">{coverage}</p>
      {measured.length > 0 ? <ul aria-label="Screen time by app">
        {measured.map(app => <li key={app.packageName}>
          <span>{app.name}</span>
          <span className="nx-screen-time-track" aria-hidden="true"><i style={{ width: `${total ? Math.min(100, 100 * app.minutes / total) : 0}%` }} /></span>
          <b>{formatScreenTimeMinutes(app.minutes)}</b>
        </li>)}
      </ul> : <p>No tracked app reported minutes.</p>}
      {unreported.length > 0 && <p><strong>No report</strong> · {unreported.join(', ')}</p>}
      {absent.length > 0 && <p><strong>Not installed</strong> · {absent.join(', ')}</p>}
  </>;
}

function ScreenTimeReading({ refreshDay, initiallyExpanded, compact, onCoverage }: {
  refreshDay: string; initiallyExpanded: boolean; compact: boolean; onCoverage?: (coverage: ScreenTimeCoverage) => void;
}) {
  const [reports, setReports] = useState<ScreenTimeReport[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refresh, reload] = useReducer(value => value + 1, 0);
  const lastLegacyRead = useRef(0);
  const refreshVisible = useCallback(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastLegacyRead.current >= 30 * 60_000) reload();
  }, []);
  useVisibleStepsRefresh(refreshVisible);
  useDataChanged([], refreshVisible);
  useEffect(() => {
    if (document.visibilityState !== 'visible') return;
    const controller = new AbortController();
    loadScreenTimeReports(body => accountData(body, controller.signal)).then(result => {
      if (controller.signal.aborted) return;
      lastLegacyRead.current = result.usageOnly ? 0 : Date.now();
      setReports(result.reports);
      setState('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setState('error');
    });
    return () => controller.abort();
  }, [refresh, refreshDay]);

  const icon = <Smartphone className="nx-screen-time-icon" size={19} aria-hidden="true" />;
  const retry = <button type="button" className="nx-screen-time-retry" onClick={reload}>Retry</button>;
  const report = compact ? reports.find(row => row.totalMinutes !== null) : reports[0];
  const coverage = state === 'error' ? 'unavailable' : report ? 'recorded' : state === 'ready' ? 'no_report' : 'checking';
  useEffect(() => { onCoverage?.(coverage); }, [coverage, onCoverage]);
  if (!report) {
    if (compact) return null;
    const status = state === 'ready' ? 'No report in the last 7 days' : state === 'error' ? 'Couldn’t load report' : 'Loading report…';
    return <div className="nx-screen-time nx-screen-time-empty">
      {icon}<span><strong>Screen time</strong><small role="status">{status}</small></span>
      {state === 'error' && retry}
    </div>;
  }
  const yesterdayDay = addDays(refreshDay, -1);
  const yesterday = reports.find(row => row.date === yesterdayDay);
  const hasToday = report.date === refreshDay && report.windowKind === 'day_to_now';
  return <details className={compact ? "nx-screen-time cc-time-reading-panel" : "nx-screen-time"} open={initiallyExpanded}>
    <summary>
      {icon}
      <span className="nx-screen-time-title"><strong>Screen time</strong><small><time dateTime={report.date}>{reportCaption(report, refreshDay)}</time></small></span>
      <b className="nx-screen-time-total">{timeTotal(report)}</b>
      <ChevronDown className="nx-screen-time-chevron" size={16} aria-hidden="true" />
    </summary>
    <div className="nx-screen-time-breakdown">
      {!hasToday && <p>No midnight-to-now report for today yet.</p>}
      <AppBreakdown report={report} />
      {yesterday && yesterday !== report && <details className="nx-screen-time-yesterday">
        <summary><span>Yesterday · {screenTimeDayLabel(yesterday.date)}</span><b>{timeTotal(yesterday)}</b><ChevronDown size={15} aria-hidden="true"/></summary>
        <AppBreakdown report={yesterday}/>
      </details>}
      {!yesterday && <p>No report for yesterday.</p>}
      {state === 'error' && <p>Couldn’t check for a newer report. {retry}</p>}
    </div>
  </details>;
}
