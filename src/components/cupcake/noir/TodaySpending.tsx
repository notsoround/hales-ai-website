import { useReducer, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowLeft, ChevronRight, RotateCw, Wallet } from 'lucide-react';
import { sessionSnapshot, subscribeSession } from '../accountSession';
import type { ClockSpending } from '../clockPeriod';
import { useDataChanged } from '../dataChanges';
import { useLab } from '../labsFlags';
import { addDays, validDay } from '../nutritionModel';
import { SignalSheet } from '../SignalSheet';
import { alertExclusion, bankCheckLabel, dateLabel, pendingActivity, spendMoney, waitingOnAlerts, type Period, type Summary } from '../spendingSummary';
import { useSpendingSummary } from '../useSpendingSummary';
import { CashEntries } from './CashEntries';
import { CashReceiptReview } from './CashReceiptReview';
import './today-spending.css';

type SpendClock = { spending?: ClockSpending | null; retryClock: () => void };
type SpendButton = {
  spending?: ClockSpending | null; onOpen: () => void; value: string; label: string;
  detail: ReactNode; breakdown?: boolean; summary?: Summary | null;
};

function AlertNotice({label}: {label: string}) {
  return <span className="cc-spend-uccu">{label}<i>{alertExclusion}</i></span>;
}

// Only signed-in, date-checked Clock readings drive this comparison. In particular,
// incoming card alerts may precede posting and cannot be added to net spend.
export function TodaySpendButton({spending, onOpen, value, label, detail, breakdown, summary}: SpendButton) {
  const week = spending?.weeklyPay;
  const guide = spending?.periodBudget;
  const daily = guide?.budgetCents;
  const pct = week?.spentPercent;
  const over = (week?.remainingCents ?? 0) < 0;
  const partial = !!(week?.partial || guide?.partial);
  const refund = (week?.spendCents ?? 0) < 0;
  const ratio = pct == null || refund ? '' : over && pct === 100 ? '>100%' :
    pct === 0 && week?.spendCents ? '<0.1%' : pct.toLocaleString('en-US', {maximumFractionDigits:1}) + '%';
  const estimate = week?.basis === 'recentMedian';
  const show = guide != null && daily != null;
  const clockDay = spending && {...spending, period:'day' as const};
  const clockActivity = clockDay && pendingActivity(clockDay);
  const useClock = clockActivity?.alertLabel || (show && clockActivity?.preview);
  const activity = useClock ? clockActivity : summary && pendingActivity(summary);
  const preview = activity?.preview;
  const alertLabel = activity?.alertLabel;
  const waiting = alertLabel && waitingOnAlerts((useClock ? clockDay : summary) ?? null);
  const feedNote = show && !breakdown && guide.spendCents === null && !preview && value !== '—' && value !== '$0.00'
    ? value + (/notifications/i.test(label) ? ' in card alerts' : ' in feed') : '';
  const amount = waiting ? 'Pending' : !show ? value : guide.spendCents === null && preview ? 'Pending' : spendMoney(guide.spendCents);
  const source = waiting ? 'Waiting for bank details' : !show ? label : guide.partial ? 'Recorded subtotal' : 'Net spending';
  const help = [`Spent today ${amount}`, source, preview, feedNote,
    show && refund && 'Net refund this week',
    show && ratio && `${ratio} of ${estimate ? 'estimated ' : ''}weekly pay spent`,
    show && `${guide.estimated ? 'Estimated daily' : 'Daily'} guide ${spendMoney(daily)}`,
    show && partial && 'Partial data', breakdown ? 'Open spending breakdown' : 'Open bank purchases'];
  return <button type="button" className="nx-spend-main" onClick={onOpen} aria-haspopup={breakdown ? 'dialog' : undefined}
    aria-label={help.filter(Boolean).join('. ')} data-pay={show || undefined} data-over={over || undefined}>
    {show && <i className="nx-pay-gauge" aria-hidden="true">
      {pct != null && <svg width="34" height="34" viewBox="0 0 34 34">
        <circle className="nx-steps-mini-track" cx="17" cy="17" r="14.5"/>
        {pct > 0 && <circle cx="17" cy="17" r="14.5" pathLength="100" strokeDasharray={Math.min(pct,100) + ' 100'}
          transform="rotate(-90 17 17)" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"/>}
      </svg>}
      <Wallet size={15}/>
    </i>}
    <small>Spent today</small><b>{amount}</b>
    {show && partial && <em>Partial</em>}
    {show ? <span className="nx-pay-guide">
      {refund && <strong>Net refund this week</strong>}
      {ratio && <strong>{estimate ? '≈' : ''}{ratio} weekly pay</strong>}
      <i>{guide.estimated ? '≈' : ''}{spendMoney(daily)}/day</i>
    </span> : <span>{waiting ? source : detail}</span>}
    <ChevronRight size={16} className="nx-spend-chevron" aria-hidden="true"/>
    {alertLabel ? <>
      {activity.verified && <span className="cc-spend-pending-preview">{activity.verified}</span>}
      <AlertNotice label={alertLabel}/>
    </> : (preview || feedNote) && <span className="cc-spend-pending-preview">{preview || feedNote}</span>}
  </button>;
}

export function TodaySpending({date, onOpenBank, children, spending, retryClock}: SpendClock & {date: string; onOpenBank: () => void; children: ReactNode}) {
  const enabled = useLab('spending-summary');
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return enabled && session.identity
    ? <SpendReading key={session.generation} today={date} onOpenBank={onOpenBank} spending={spending} retryClock={retryClock}/>
    : <>{children}</>;
}

function SpendReading({today, onOpenBank, spending, retryClock}: SpendClock & {today: string; onOpenBank: () => void}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState<Period>('day');
  const [food, setFood] = useState(false);
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  useDataChanged(['purchase'], refresh);
  const day = useSpendingSummary(today, 'day', revision);
  const same = period === 'day' && date === today;
  const historical = useSpendingSummary(open && !same ? date : null, period, revision);
  const {summary, failed} = same ? day : historical;
  const awaiting = !food && waitingOnAlerts(summary);
  const amount = food ? summary?.foodNetCents : summary?.netCents;
  const covered = summary?.coverage;
  const pending = summary && pendingActivity(summary);
  const bankCheck = bankCheckLabel(covered?.bankCheckedAt);
  const waiting = waitingOnAlerts(day.summary);
  const todayValue = waiting ? 'Pending' : spendMoney(day.summary?.netCents);
  const label = waiting ? 'Waiting for bank details' : day.failed ? 'Couldn’t load spending' : !day.summary ? 'Checking…' : day.summary.netCents === null ? 'No total available'
    : day.summary.coverage.status === 'complete' ? 'Net spending' : 'Recorded subtotal';
  const showDetails = () => { setDate(today); setPeriod('day'); setFood(false); setOpen(true); };
  const move = (delta: number) => setDate(current => {
    const next = addDays(current, delta * (period === 'week' ? 7 : 1));
    return next > today ? today : next;
  });
  return <>
    <div className="nx-spend" role="group" aria-label="Spent today">
      <TodaySpendButton spending={spending} onOpen={showDetails} value={todayValue}
        label={label} detail={label} breakdown summary={day.summary}/>
      <button type="button" className="nx-spend-refresh" onClick={() => { refresh(); retryClock(); }} aria-label="Refresh spending"><RotateCw size={15} aria-hidden="true"/></button>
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
            <strong className="cc-spend-total">{awaiting ? 'Pending' : spendMoney(amount)}</strong>
            <p>{awaiting ? 'Waiting for bank details' : amount === null ? 'No total available' : (food ? 'Food ' : '') + (covered?.status === 'complete' ? 'net spending' : 'recorded subtotal')}</p>
            {!food && pending?.alertLabel && <AlertNotice label={pending.alertLabel}/>}
          </>}
        </div>
        {summary && <>
          {!food && <dl className="cc-spend-lines">{([['Posted charges',summary.postedCents],['Cash',summary.cashCents],['Refunds',summary.refundCents]] as const).map(([title,value]) =>
            <div key={title}><dt>{title}</dt><dd>{spendMoney(value)}</dd></div>)}</dl>}
          {!food && pending && pending.lines.length > 0 && <section aria-label="Pending activity">
            <h3>Pending activity</h3><p className="cc-muted cc-small">Excluded from net spending.</p>
            <dl className="cc-spend-lines">{pending.lines.map(({label,value}) =>
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {!pending.alertLabel && pending.note && <p>{pending.note}.</p>}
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
