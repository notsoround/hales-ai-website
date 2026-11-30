import { useEffect, useReducer, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowLeft, ChevronRight, RotateCw } from 'lucide-react';
import { accountData, sessionSnapshot, subscribeSession } from '../accountSession';
import { useDataChanged } from '../dataChanges';
import { useLab } from '../labsFlags';
import { addDays, validDay } from '../nutritionModel';
import { SignalSheet } from '../SignalSheet';
import { bankCheckLabel, checkedSummary, dateLabel, pendingActivity, spendMoney, type Period, type Summary } from '../spendingSummary';
import { CashEntries } from './CashEntries';
import { CashReceiptReview } from './CashReceiptReview';
import './today-spending.css';

export function TodaySpending({date, onOpenBank, children}: {date: string; onOpenBank: () => void; children: ReactNode}) {
  const enabled = useLab('spending-summary');
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return enabled && session.identity
    ? <SpendReading key={session.generation} today={date} onOpenBank={onOpenBank}/>
    : <>{children}</>;
}

function useSummary(date: string | null, period: Period, revision: number) {
  const [result, setResult] = useState<{key: string; summary: Summary | null; failed: boolean}>();
  const key = date + '/' + period + '/' + revision;
  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    accountData<{summary: Summary}>({action:'spending_summary', date, period}, controller.signal)
      .then(response => checkedSummary(response.summary, period, date))
      .then(summary => { if (!controller.signal.aborted) setResult({key,summary,failed:false}); })
      .catch(() => { if (!controller.signal.aborted) setResult({key,summary:null,failed:true}); });
    return () => controller.abort();
  }, [date, period, key]);
  return result?.key === key ? result : {summary:null, failed:false};
}

function SpendReading({today, onOpenBank}: {today: string; onOpenBank: () => void}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState<Period>('day');
  const [food, setFood] = useState(false);
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  useDataChanged(['purchase'], refresh);
  const day = useSummary(today, 'day', revision);
  const same = period === 'day' && date === today;
  const historical = useSummary(open && !same ? date : null, period, revision);
  const {summary, failed} = same ? day : historical;
  const amount = food ? summary?.foodNetCents : summary?.netCents;
  const covered = summary?.coverage;
  const pending = summary && pendingActivity(summary);
  const todayPending = day.summary && pendingActivity(day.summary).preview;
  const bankCheck = bankCheckLabel(covered?.bankCheckedAt);
  const label = day.failed ? 'Couldn’t load spending' : !day.summary ? 'Checking…' : day.summary.netCents === null ? 'No total available'
    : day.summary.coverage.status === 'complete' ? 'Net spending' : 'Recorded subtotal';
  const showDetails = () => { setDate(today); setPeriod('day'); setFood(false); setOpen(true); };
  const move = (delta: number) => setDate(current => {
    const next = addDays(current, delta * (period === 'week' ? 7 : 1));
    return next > today ? today : next;
  });
  return <>
    <div className="nx-spend" role="group" aria-label="Spent today">
      <button type="button" className="nx-spend-main" onClick={showDetails} aria-haspopup="dialog"
        aria-label={[`Spent today ${spendMoney(day.summary?.netCents)}`, label, todayPending, 'Open spending breakdown'].filter(Boolean).join('. ')}>
        <small>Spent today</small><b>{spendMoney(day.summary?.netCents)}</b><span>{label}</span>
        <ChevronRight size={16} className="nx-spend-chevron" aria-hidden="true"/>
        {todayPending && <span className="cc-spend-pending-preview">{todayPending}</span>}
      </button>
      <button type="button" className="nx-spend-refresh" onClick={refresh} aria-label="Refresh spending"><RotateCw size={15} aria-hidden="true"/></button>
    </div>
    <SignalSheet open={open} onClose={() => setOpen(false)} label="Spending breakdown">
      <div className="cc-spending">
        <div className="cc-detail-head"><button type="button" className="cc-text-button" onClick={() => setOpen(false)}><ArrowLeft size={16} aria-hidden="true"/>Back to Today</button></div>
        <h2>Spending</h2>
        <div className="cc-spend-switches">
          <div role="group" aria-label="Spending period">{(['day','week'] as const).map(p =>
            <button type="button" key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>{p === 'day' ? 'Day' : 'Week'}</button>)}</div>
          <div role="group" aria-label="Spending category">{(['All','Food'] as const).map(s =>
            <button type="button" key={s} aria-pressed={food === (s === 'Food')} onClick={() => setFood(s === 'Food')}>{s}</button>)}</div>
        </div>
        <div className="cc-spend-date">
          <button type="button" className="cc-text-button" aria-label={`Previous ${period}`} onClick={() => move(-1)}>‹</button>
          <input type="date" aria-label="Spending through date" value={date} max={today} onChange={e => { if (validDay(e.target.value) && e.target.value <= today) setDate(e.target.value); }}/>
          <button type="button" className="cc-text-button" aria-label={`Next ${period}`} disabled={date >= today} onClick={() => move(1)}>›</button>
        </div>
        <div role="status">
          {failed ? <p>Couldn’t load spending. <button type="button" className="cc-text-button" onClick={refresh}>Retry</button></p> : !summary ? <p>Checking spending…</p> : <>
            <p className="cc-spend-range">{period === 'week' ? dateLabel(summary.start) + ' – ' : ''}{dateLabel(summary.end)} · Chicago</p>
            <strong className="cc-spend-total">{spendMoney(amount)}</strong>
            <p>{amount === null ? 'No total available' : (food ? 'Food ' : '') + (covered?.status === 'complete' ? 'net spending' : 'recorded subtotal')}</p>
          </>}
        </div>
        {summary && <>
          {!food && <dl className="cc-spend-lines">{([['Posted charges',summary.postedCents],['Cash',summary.cashCents],['Refunds',summary.refundCents]] as const).map(([title,value]) =>
            <div key={title}><dt>{title}</dt><dd>{spendMoney(value)}</dd></div>)}</dl>}
          {!food && pending && pending.lines.length > 0 && <section aria-label="Pending activity">
            <h3>Pending activity</h3><p className="cc-muted cc-small">Excluded from net spending.</p>
            <dl className="cc-spend-lines">{pending.lines.map(({label,value}) =>
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {pending.note && <p>{pending.note}.</p>}
          </section>}
          {food && pending?.preview && <p className="cc-muted cc-small">See All for pending activity.</p>}
          {bankCheck && <p className="cc-muted cc-small"><time dateTime={covered?.bankCheckedAt || undefined}>{bankCheck}</time></p>}
          <details className="cc-spend-coverage"><summary>What’s included</summary>
            <p>{food ? 'Food uses purchases classified as food, including reported cash and refunds.' : 'Net spending counts posted charges and reported cash, less refunds.'} Pending charges are shown separately.</p>
            <p>{covered?.bankComplete ? 'Bank records cover these dates as of the last check.' : 'Bank coverage is incomplete for these dates.'} Cash includes saved entries and confirmed cash receipts.</p>
            {!!covered?.unclassifiedCount && <p>{covered.unclassifiedCount} uncategorized {covered.unclassifiedCount === 1 ? 'purchase' : 'purchases'}.</p>}
            {!!covered?.unresolvedCount && <p>{covered.unresolvedCount} unresolved.</p>}
            {!!covered?.excludedNonUsdCount && <p>{covered.excludedNonUsdCount} outside USD.</p>}
            {!!covered?.possibleDuplicateCashCount && <p>{spendMoney(summary.provisionalCashCents)} in possible duplicate cash receipts awaits review. Open Compare receipt photos to review retakes, or attach a first receipt under Cash entries.</p>}
            {!!covered?.unverifiedCurrencyCount && <p>{covered.unverifiedCurrencyCount} with unverified currency.</p>}
          </details>
        </>}
        <CashEntries key={date} date={date} />
        <CashReceiptReview key={'receipts/'+date} date={date} />
        <button type="button" className="cc-secondary" onClick={() => { setOpen(false); onOpenBank(); }}>Open bank purchases</button>
      </div>
    </SignalSheet>
  </>;
}
