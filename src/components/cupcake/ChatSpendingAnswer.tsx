import { useEffect, useState } from 'react';
import type { SpendingQuestion } from './chatSpending';
import { accountData } from './accountSession';
import { checkedSummary, dateLabel, spendMoney, type Summary } from './spendingSummary';
import { ReadAloudButton } from './ReadAloudButton';
import { useDataChanged } from './dataChanges';

export function ChatSpendingAnswer({request, prompt}: {request: SpendingQuestion; prompt: string}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(n => n + 1);
  useDataChanged(['purchase'],refresh);
  useEffect(() => {
    const controller = new AbortController();
    setSummary(null); setFailed(false);
    accountData<{summary: Summary}>({action:'spending_summary',date:request.date,period:request.period},controller.signal)
      .then(data => checkedSummary(data.summary,request.period,request.date))
      .then(value => { if (!controller.signal.aborted) setSummary(value); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[request,revision]);
  const scope = request.food ? 'Food spending' : 'Spending';
  const dateRange = summary && summary.start !== summary.end ? dateLabel(summary.start) + ' – ' + dateLabel(summary.end) : dateLabel(request.date);
  const amount = request.food ? summary?.foodNetCents : summary?.netCents;
  const net = amount == null ? 'No total available.' : spendMoney(amount) + (summary?.coverage.status === 'complete' ? ' net.' : ' recorded subtotal.');
  const details = summary && !request.food && summary.netCents !== null
    ? `Posted ${spendMoney(summary.postedCents)} · Cash ${spendMoney(summary.cashCents)} · Refunds ${spendMoney(summary.refundCents)} · Pending ${spendMoney(summary.pendingCents)} (excluded).` : '';
  const coverage = !summary || summary.coverage.status === 'complete' ? '' : 'Coverage is incomplete.';
  return <section className="cc-chat-reply mr-4 rounded-2xl p-4" aria-label="Account spending answer">
    {!request.overview && <p className="cc-muted cc-small">{prompt}</p>}
    <strong>{scope} · {dateRange} · Chicago</strong>
    <div role="status">{failed ? <p>Couldn’t read your spending. <button type="button" className="cc-text-button" onClick={refresh}>Retry spending</button></p>
      : summary ? <><p>{net}</p>{details && <p className="cc-small">{details}</p>}
          {coverage && <p className="cc-muted cc-small">{coverage}</p>}
          {request.food && summary.coverage.unclassifiedCount > 0 && <p className="cc-muted cc-small">{summary.coverage.unclassifiedCount} uncategorized.</p>}</> : <p>Checking account spending…</p>}</div>
    {summary && <ReadAloudButton label="Play spending answer" text={[scope,dateRange,net,details,coverage].filter(Boolean).join(' ')}/>}
  </section>;
}
