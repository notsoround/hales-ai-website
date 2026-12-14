import { ChevronDown, Radio, RotateCw } from 'lucide-react';
import { nutritionDay } from './nutritionModel';
import { bankCheckLabel, pendingActivity } from './spendingSummary';
import { useSpendingSummary } from './useSpendingSummary';

export type AlertHistory = { alerts: { receivedAt: string; merchant: string | null }[]; more: boolean };
const local = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour:'numeric', minute:'2-digit' });

function received(stamp: string, today: string) {
  const value = new Date(stamp);
  return (nutritionDay(value) === today ? '' : 'Yesterday · ') + local.format(value);
}

function validHistory(value?: AlertHistory): value is AlertHistory {
  return !!value && typeof value.more === 'boolean' && Array.isArray(value.alerts) && value.alerts.length <= 8 &&
    value.alerts.every(a => typeof a?.receivedAt === 'string' && Number.isFinite(Date.parse(a.receivedAt))
      && (a.merchant === null || typeof a.merchant === 'string'));
}

export function CardActivity({ activity, revision, loading, refresh }: {
  activity?: AlertHistory; revision: number; loading: boolean; refresh: () => void;
}) {
  const today = nutritionDay();
  const { summary, failed } = useSpendingSummary(today, 'day', revision);
  const bank = bankCheckLabel(summary?.coverage.bankCheckedAt);
  const pending = summary && pendingActivity(summary).preview;
  const alerts = validHistory(activity) ? activity.alerts : [];
  const newest = alerts[0];
  return <>
    <div className="cc-bank-heading">
      <div><h3>Saved bank purchases</h3>
        <small role="status">{failed ? 'Bank check time unavailable' : !summary ? 'Checking saved activity…'
          : bank.replace('Cupcake checked bank data ', 'Bank checked ') || 'No bank check time available'}</small>
      </div>
      <button type="button" className="cc-text-button" aria-label="Reload saved activity" disabled={loading}
        onClick={refresh}><RotateCw size={17} aria-hidden="true" /></button>
    </div>
    {newest ? <details className="cc-card-alerts">
      <summary>
        <Radio size={19} aria-hidden="true" />
        <span><strong>{alerts.length}{activity?.more ? '+' : ''} card alert{alerts.length === 1 ? '' : 's'}</strong>
          <small>Last 24 hours · Latest {received(newest.receivedAt, today)}</small>
        </span>
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      <div>
        <p>Times show when Cupcake received each alert, in Central time. The bank updates separately.</p>
        <ul>{alerts.map((a, i) => <li key={a.receivedAt + i}>
          <span>{a.merchant || 'Card alert'}</span><time dateTime={a.receivedAt}>{received(a.receivedAt, today)}</time>
        </li>)}</ul>
        {activity?.more && <p>Showing the eight most recent alerts.</p>}
        {pending && <p>Today · {pending}</p>}
      </div>
    </details> : pending ? <small>{pending}</small> : null}
  </>;
}
