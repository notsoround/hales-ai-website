import { useEffect, useRef, useState } from 'react';
import { BarChart3, Check, ChevronDown, Circle, Pause, Play, Smartphone, X } from 'lucide-react';
import { accountData, sessionSnapshot } from '../accountSession';
import { isNativeIPhone } from '../accountDeviceChoice';
import { nutritionDay } from '../nutritionModel';
import { cue } from '../feedback';
import { stepReplay, type StepReplay } from '../stepReplay';
import { replaySnapshot, singleGalaxy, stepReadings, stepStory, type StepStory } from '../stepStory';
import { parseStepsDay, stepReadingTime, stepsSourceLabel, type StepsDay } from '../stepsApi';
import './step-story.css';

const fmt = (n: number) => n.toLocaleString('en-US');
const ct = new Intl.DateTimeFormat('en-US', { timeZone:'America/Chicago', hour:'numeric', minute:'2-digit' });
const time = (ms: number) => ct.format(ms);
const amount = (n: number) => fmt(n) + (n === 1 ? ' step' : ' steps');

function ReplayChart({ replay, phone }: { replay: StepReplay; phone: number }) {
  const { segments, peak, total, complete } = replay;
  const [index, select] = useState(peak);
  const [playing, setPlaying] = useState(false);
  const fromPeak = useRef(true);
  const current = segments[index]!;
  const top = segments[peak]!.steps;
  const last = segments.length - 1;
  const range = time(current.start) + ' – ' + time(current.end) + ' CT';
  const gap = index > 0 && current.start !== segments[index - 1]!.end;
  useEffect(() => {
    if (!playing) return;
    const stop = () => setPlaying(false);
    if (index === last || document.hidden) { stop(); return; }
    const tick = window.setTimeout(() => select(index + 1), Math.max(140, Math.min(620, 11500 / segments.length)));
    document.addEventListener('visibilitychange', stop);
    window.addEventListener('pagehide', stop);
    return () => {
      window.clearTimeout(tick);
      document.removeEventListener('visibilitychange', stop);
      window.removeEventListener('pagehide', stop);
    };
  }, [playing, index, last, segments.length]);
  return <>
    <div className="nx-replay-reading">
      <div><b>{fmt(current.steps)}</b> {current.steps === 1 ? 'step' : 'steps'}</div>
      <small>{range}</small>
    </div>
    <div className="nx-replay-chart">
      <div className="nx-replay-bars" aria-hidden="true">
        {segments.map((s,i) => <i key={s.end} data-active={i === index || undefined} data-past={i < index || undefined}
          data-gap={i > 0 && segments[i-1]!.end !== s.start || undefined}
          style={{ height: Math.max(3, 100 * s.steps / (top || 1)) + '%' }} />)}
      </div>
      {last > 0 && <input aria-label="Galaxy step interval" aria-valuetext={range + ', ' + amount(current.steps)}
        type="range" min={0} max={last} step={1} value={index}
        onPointerDown={() => setPlaying(false)}
        onChange={event => { fromPeak.current = false; setPlaying(false); select(Number(event.currentTarget.value)); }}/>}
    </div>
    <div className="nx-replay-scale" aria-hidden="true"><span>{time(segments[0]!.start)}</span>
      <span>{gap ? 'After a gap' : top && current.steps === top ? 'Most steps' : 'Interval ' + (index + 1)}</span>
      <span>{time(segments[last]!.end)}</span></div>
    {last > 0 && <div className="nx-replay-controls">
      <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={() => {
        cue('tap');
        if (!playing && (index === last || fromPeak.current)) select(0);
        fromPeak.current = false;
        setPlaying(!playing);
      }}>{playing ? <Pause size={15}/> : <Play size={15}/>}{playing ? 'Pause' : 'Play'}</button>
      <button type="button" onClick={() => { fromPeak.current = true; setPlaying(false); select(peak); cue('tap'); }}>Jump to peak</button>
    </div>}
    <p><b>{complete ? 'Through ' + time(segments[last]!.end) : 'Partial replay'}</b> · {amount(total)} in {segments.length} {last === 0 ? 'interval' : 'intervals'}.
      {total < phone && ' ' + amount(phone - total) + ' outside the replay still count toward the Galaxy total.'}
      {!complete && total === phone && ' Some time intervals are missing.'}
      {last > 0 && ' Drag across the bars to explore.'}</p>
  </>;
}

export function ReplayButton({ day, phone }: { day: StepsDay; phone: number }) {
  const [state, setState] = useState<StepReplay | 'loading' | 'empty' | 'failed' | 'changed' | null>(null);
  const seq = useRef(0);
  const launch = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => () => { seq.current++; }, []);
  const open = state !== null;
  const ready = typeof state === 'object' && !!state;
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll:true });
  }, [open]);
  useEffect(() => {
    if (open && state !== 'loading') panel.current?.scrollIntoView({ block:'nearest', behavior:'instant' });
  }, [state, open]);
  async function read() {
    const generation = sessionSnapshot().generation;
    const id = ++seq.current;
    const current = () => seq.current === id && sessionSnapshot().generation === generation;
    setState('loading');
    try {
      const data = await accountData<{ entries?:unknown; a55Replay?:unknown; a55Intervals?:unknown }>({
        action:'steps_list', start:day.date, end:day.date, includeA55Intervals:true,
      });
      if (!current()) return;
      const result = Array.isArray(data.entries) && data.entries.length === 1 ? parseStepsDay(data.entries[0]) : null;
      const candidate = result && stepStory(result);
      const freshPhone = candidate?.phone ?? (result && singleGalaxy(result) ? result.count : null);
      if (!result || freshPhone !== phone || replaySnapshot(result) !== replaySnapshot(day)) {
        setState('changed'); return;
      }
      // The iPhone can win with an earlier (or later) cutoff than the Galaxy.
      const observedAt = result.deviceReadings
        ? result.deviceReadings.find(d => d.source === 'galaxy_a55')?.observedAt : result.windowEnd;
      if (result.deviceReadings && !observedAt) { setState('empty'); return; }
      const end = observedAt ? Math.min(Date.now(), Date.parse(observedAt)) : Date.now();
      const series = stepReplay(data.a55Replay ?? data.a55Intervals, day.date, phone, end);
      setState(series ?? 'empty');
    } catch { if (current()) setState('failed'); }
  }
  function close() {
    seq.current++;
    setState(null);
    launch.current?.focus({ preventScroll:true });
  }
  return <>
    <button className="nx-replay-launch" type="button" ref={launch} aria-expanded={open}
      onClick={() => { cue('tap'); if (open) close(); else void read(); }}>
      <BarChart3 aria-hidden="true" size={17}/>Replay steps
    </button>
    {open && <div className="nx-replay" role="region" aria-label="Galaxy step replay" tabIndex={-1}
      ref={panel} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
      <div className="nx-replay-head"><strong>Galaxy A55 · Step replay</strong>
        <button type="button" aria-label="Close replay" onClick={close}><X size={17}/></button></div>
      {ready ? <ReplayChart replay={state} phone={phone}/> : <p role="status">
        {state === 'loading' ? 'Checking timed readings…' : state === 'changed' ? 'The reading changed. Refresh steps to see the latest count.'
          : state === 'failed' ? 'Couldn’t load the replay. Your total is unchanged.'
          : 'No timed readings to replay for this date. Your daily total is still here.'}
        {state === 'failed' && <button type="button" onClick={() => void read()}>Retry replay</button>}
      </p>}
    </div>}
  </>;
}

export function DeviceStory({ day, story }: { day: StepsDay; story: StepStory }) {
  const { result, phone, total, extra, winner, gap } = story;
  const readings = stepReadings(day);
  const eligible = readings.filter(r => r.status === 'verified');
  const max = Math.max(0, ...eligible.map(r => r.count ?? 0));
  const comparison = result === 'comparison';
  const tie = !comparison && !winner;
  const allMatch = eligible.every(r => r.count === max);
  const headline = comparison ? 'Device comparison'
    : eligible.length === 1 ? 'One verified reading'
    : !winner ? !allMatch ? 'Two devices tied for highest' : eligible.length === 3 ? 'All three devices agree' : 'Both devices agree'
    : stepsSourceLabel(winner) + ' counted ' + fmt(gap) + ' more' + (eligible.length === 3 ? ' than the next device' : '');
  const needsUpload = day.date === nutritionDay() && day.deviceReadings?.some(r =>
    r.source === 'iphone' && r.status === 'missing');
  const excluded = readings.some(d => d.status === 'partial' || d.status === 'review');
  return <div className="nx-step-story" data-result={result} data-total={total} data-extra={extra}>
    <div role="group" aria-label="Synced devices" className="nx-step-lanes">
      {readings.map(reading => {
        const { source, count, status } = reading;
        const verified = status === 'verified';
        const selected = source === winner;
        const tied = verified && tie && count === max;
        const observed = stepReadingTime(reading);
        return <div className={'nx-step-lane' + (selected ? ' is-winner' : '')} key={source}
          data-source={source} data-status={status} data-tied={tied || undefined}>
          <div className="nx-step-lane-head">
            {source === 'ringconn' ? <Circle size={15} aria-hidden="true"/> : <Smartphone size={16} aria-hidden="true"/>}
            <span>{stepsSourceLabel(source)}{count !== null && <> · <b>{fmt(count)}</b></>}</span>
            {selected && <small><Check size={13} aria-hidden="true"/> Counted</small>}
            {tied && <small>Tied</small>}
            {!verified && <small>{status === 'missing' ? 'No reading' : status === 'partial' ? 'Partial · excluded' : 'Review · excluded'}</small>}
          </div>
          {source === 'iphone' && needsUpload && isNativeIPhone() &&
            <a className="nx-step-health" href="ai.hales.cupcake.health.preview.ios:/connect"
              rel="noreferrer" referrerPolicy="no-referrer">Open Health in Cupcake</a>}
          {(verified || observed) && <div className="nx-step-lane-detail">
            {verified && <div className="nx-step-track" aria-hidden="true"><i className="nx-step-fill"
              style={{ width:(max && count ? 100 * count / max : 0) + '%' }}/></div>}
            {observed ? <time dateTime={reading.observedAt!}>{observed}</time>
              : day.deviceReadings && <small>No time</small>}
          </div>}
        </div>;
      })}
    </div>
    <div className="nx-step-actions">
      <details>
        <summary>How it counted <ChevronDown size={14} aria-hidden="true"/></summary>
        <div className="nx-step-proof">
          <strong>{headline}</strong>
          <p>{comparison ? 'Your saved report sets the total. Device readings are shown for comparison.'
            : eligible.length === 1 ? 'Cupcake uses only the verified daily count.'
            : 'Devices can record the same walk. Cupcake counts ' + (tie && allMatch ? 'the matching total' : 'the highest verified reading') + ' once.'}</p>
          {extra > 0 && <p>{fmt(max)} device steps + {fmt(extra)} extra = <b>{fmt(total)}</b>.</p>}
          {needsUpload && <p>Open Health in Cupcake. If shown, tap <strong>Send iPhone steps now</strong> or turn on <strong>Sync when Cupcake opens</strong>. Otherwise, choose <strong>All records → Step records</strong>.
            {' '}Under <strong>Send to Cupcake</strong>, set up uploads if asked. Read the past 24 hours,
            then tap <strong>Review upload → Upload this preview</strong>. A preview stays on your phone until you send it.</p>}
          {excluded && <p>Partial readings and readings under review stay out of the total.</p>}
          {!comparison && gap > 0 && <p>The difference can’t tell us which individual steps overlapped.</p>}
        </div>
      </details>
      {phone !== undefined && <ReplayButton day={day} phone={phone}/>}
    </div>
  </div>;
}
