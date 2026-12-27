/** Today's multi-ring instrument. Several readings share one 270° dial: the selected one is the wide outer arc with its scale
 *  and the big number; the others stay as thin arcs just inside it. Tap the dial to move to the next reading, or pick one from
 *  the row beneath. Touching an arc is different from tapping the middle: the arc swells under the finger, comes to the front if it
 *  was a thin one, and opens a tray of facts with the way into its full page. Each arc shows progress on its own scale. Unavailable readings have a separate details disclosure. */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { cue } from '../feedback';
import type { DialState } from './metricProgress';
import type { MealEnergyClock } from '../mealEnergyClock';
import { mealClockBand } from '../mealClockDial';
import { MealClockDialBand, MealClockDialSummary } from '../MealClockDialBand';
import './noir-multidial.css';

type DialTone = 'cal' | 'fast' | 'glucose' | 'sleep';
export type DialMetric = {
  key: DialTone; label: string; tone: DialTone;
  /** 0..1 of the arc to light. null = no data: the ring stays a faint track. */
  fraction: number | null;
  state: DialState;
  highlight?: 'near' | 'sparkle' | 'balance';
  /** Overshoot arc from zero (calories over target). */
  over?: number;
  /** 0..1 position of a pace notch outside the arc. */
  notch?: number | null;
  scale: string[]; eyebrow: string; value: ReactNode; unit?: string; detail: ReactNode; chip: string;
  /** Small words under the chip's number: its unit, and its age or source where the reading has one. */
  chipNote?: string;
  spoken: string; drill: { label: string; run: () => void };
  scheduleLink?: () => void;
  /** A few plain facts shown in the tray when the arc is touched. */
  facts: { k: string; v: string }[];
};

const START = 225, SWEEP = 270;
// Positions along the same 270° arc, independent of the selected duration.
const glints = [.034,.082,.136,.203,.256,.319,.378,.433,.5,.567,.622,.681,.744,.797,.864,.918];
const star = 'M0 -1 Q.1 -.14 .85 0 Q.1 .14 0 1 Q-.1 .14 -.85 0 Q-.1 -.14 0 -1Z';
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type MultiDialProps = {
  fastingFocus?: boolean; metrics: DialMetric[]; selected: DialTone; onSelect: (key: DialTone) => void; size?: number;
  mealClock?: MealEnergyClock | null; onOpenMealClock?: () => void; onOpenMeal: (id: string) => void;
};

export function MultiDial({ metrics, selected, onSelect, separateUnavailable, ...props }: MultiDialProps & { separateUnavailable?: boolean }) {
  const available = metrics.filter(metric => metric.state !== 'empty');
  const active = available.find(metric => metric.key === selected) ?? available[0];
  const activeKey = active?.key;

  useEffect(() => {
    if (activeKey && activeKey !== selected) onSelect(activeKey);
  }, [activeKey, selected, onSelect]);

  return <div className="nx-md" data-tone={active?.tone} data-highlight={active?.highlight} data-state={active?.state ?? 'empty'}>
    {active ? <AvailableDial {...props} metrics={available} active={active} onSelect={onSelect} /> :
      <p className="nx-md-no-readings" role="status">No readings available</p>}
    {!separateUnavailable && <UnavailableReadings metrics={metrics}/>}
  </div>;
}

export function UnavailableReadings({ metrics }: { metrics: DialMetric[] }) {
  const unavailable = metrics.filter(metric => metric.state === 'empty');
  if (!unavailable.length) return null;
  return <details className="nx-md-unavailable">
      <summary onClick={event => { if (event.currentTarget.parentElement?.hasAttribute('open') === false) cue('empty'); }}>Unavailable readings <span aria-hidden="true">{unavailable.length}</span></summary>
      {unavailable.map(metric => <section key={metric.key} className="nx-md-unavailable-reading" aria-label={metric.label}>
        <strong>{metric.label}</strong>
        <p>{metric.detail}</p>
        <ReadingFacts metric={metric} omitRepeatedDetail />
      </section>)}
  </details>;
}

function ReadingFacts({ metric, omitRepeatedDetail = false }: { metric: DialMetric; omitRepeatedDetail?: boolean }) {
  const facts = omitRepeatedDetail ? metric.facts.filter(fact => fact.v !== metric.detail) : metric.facts;
  return <>
    {facts.length > 0 && <dl>{facts.map(fact => <div key={fact.k}><dt>{fact.k}</dt><dd>{fact.v}</dd></div>)}</dl>}
    <button type="button" className="nx-md-open" onClick={metric.drill.run}>Open {metric.drill.label.toLowerCase()}<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg></button>
    {metric.scheduleLink && <button type="button" className="nx-md-open" onClick={metric.scheduleLink}>Fasting schedule</button>}
  </>;
}

function AvailableDial({ metrics, active, fastingFocus, onSelect, size = 300, mealClock, onOpenMealClock, onOpenMeal }:
  Omit<MultiDialProps, 'selected'> & { active: DialMetric }) {
  const id = useId().replace(/:/g, '');
  const R = size * 0.385, cx = size / 2, cy = size / 2, wide = size * 0.032, thin = size * 0.011;
  const mealRadius = R - size * .043;
  const index = metrics.indexOf(active);
  const band = active.key === 'cal' && mealClock ? mealClockBand(mealClock) : null;
  const pt = (a: number, r = R) => { const rad = (a - 90) * Math.PI / 180; return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)] as const; };
  const arc = useMemo(() => { const [x0, y0] = pt(START), [x1, y1] = pt(START + SWEEP); return `M${x0.toFixed(2)},${y0.toFixed(2)}A${R},${R} 0 1 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);
  // Put major ticks at the same angles as the printed scale. In the fasting
  // view each interval is one hour, including odd-length goals such as 15 h.
  const intervals = Math.max(1, active.scale.length - 1);
  const marks = active.scale.map(label => label ? '1' : '0').join('');
  const ticks = useMemo(() => {
    const subdivisions = active.key === 'fast' ? (intervals <= 12 ? 6 : 4) : 20;
    return Array.from({ length: intervals * subdivisions + 1 }, (_, i) => {
      const mark = i % subdivisions === 0;
      const kind = mark && marks[i / subdivisions] === '1' ? 'is-major'
        : mark || (active.key !== 'fast' && i % 5 === 0) ? 'is-mid' : '';
      const a = START + SWEEP * i / (intervals * subdivisions), r0 = R + size * 0.03;
      const [x0, y0] = pt(a, r0), [x1, y1] = pt(a, r0 + size * (kind === 'is-major' ? 0.022 : kind ? 0.015 : 0.008));
      return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className={`nx-tick ${kind}`} />;
    });
  // pt and R depend only on size.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, intervals, marks, active.key]);
  /** Slot 0 is the wide outer arc; the rest keep their order on the thin inner slots. */
  const slotOf = (i: number) => i === index ? 0 : 1 + metrics.filter((_, j) => j !== index).indexOf(metrics[i]!);
  const radius = (slot: number) => slot === 0 ? R : R - size * (0.02 + slot * 0.027);
  const next = metrics.length > 1 ? metrics[(index + 1) % metrics.length] : null;
  const [open, setOpen] = useState(false), [pressed, setPressed] = useState<string | null>(null), [touched, setTouched] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  /** Which ring is under the pointer, or null for the middle of the dial. */
  const ringAt = (clientX: number, clientY: number): DialMetric | null => {
    const box = svg.current?.getBoundingClientRect(); if (!box || !box.width) return null;
    const unit = size / box.width, x = (clientX - box.left) * unit, y = (clientY - box.top) * unit, r = Math.hypot(x - cx, y - cy);
    const inner = radius(metrics.length - 1) - size * 0.03;
    if (r < inner || r > R + size * 0.075) return null;
    const deg = (Math.atan2(y - cy, x - cx) * 180 / Math.PI + 90 + 360) % 360; if (deg > 140 && deg < 220) return null;
    if (band?.segments.length) return r >= mealRadius ? active : null;
    let best = 0; metrics.forEach((_, i) => { if (Math.abs(radius(slotOf(i)) - r) < Math.abs(radius(slotOf(best)) - r)) best = i; });
    return r > R - size * 0.025 ? active : metrics[best]!;
  };
  const tap = (e: MouseEvent) => {
    const ring = e.detail === 0 ? null : ringAt(e.clientX, e.clientY);
    cue('open');
    if (!ring) {
      if (next) onSelect(next.key);
      else setOpen(value => !value);
      return;
    }
    if (ring.key !== active.key) onSelect(ring.key);
    setOpen(true); setTouched(n => n + 1);
  };
  const press = (e: PointerEvent) => setPressed(ringAt(e.clientX, e.clientY)?.key ?? null);
  function selectWithKeyboard(event: KeyboardEvent<HTMLButtonElement>, position: number) {
    const positions: Record<string, number> = { ArrowRight: (position + 1) % metrics.length, ArrowLeft: (position + metrics.length - 1) % metrics.length, Home: 0, End: metrics.length - 1 };
    const target = positions[event.key];
    if (target === undefined) return;
    event.preventDefault();
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target]?.focus();
    onSelect(metrics[target]!.key);
  }
  const [hx, hy] = pt(START + SWEEP * clamp(active.fraction ?? 0, 0, 1));
  const notch = active.notch !== null && active.notch !== undefined ? START + SWEEP * clamp(active.notch, 0, 1) : null;

  return <>
    <div className="nx-md-dial">
    <button type="button" className="nx-md-face" data-meal-rings={band?.segments.length || undefined} onClick={tap} onPointerDown={press} onPointerUp={() => setPressed(null)} onPointerLeave={() => setPressed(null)} onPointerCancel={() => setPressed(null)} aria-label={`${active.spoken}. ${next ? `Show ${next.label.toLowerCase()}` : 'Reading details'}`} aria-expanded={next ? undefined : open} aria-controls={next ? undefined : `${id}t`} aria-describedby={band ? `${id}meal` : undefined}>
      <svg ref={svg} viewBox={`0 0 ${size} ${size * 0.86}`} aria-hidden="true">
        <defs>
          <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1={size * 0.12} y1={size * 0.85} x2={size * 0.88} y2={size * 0.12}><stop offset="0" stopColor="var(--nx-a2)" /><stop offset="1" stopColor="var(--nx-a)" /></linearGradient>
          <filter id={`${id}b`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={size * 0.028} /></filter>
          <linearGradient id={id + 'rim'} x1="0" y1="0" x2="0.24" y2="1">
            <stop offset="0" stopColor="white" stopOpacity=".56" />
            <stop offset=".42" stopColor="white" stopOpacity=".06" />
            <stop offset="1" stopColor="black" stopOpacity=".28" />
          </linearGradient>
        </defs>
        {ticks}
        <g key={`scale-${active.key}`} className="nx-md-scale">{active.scale.map((text, i) => { const [x, y] = pt(START + SWEEP * i / Math.max(1, active.scale.length - 1), R + size * 0.078); return <text key={i} x={x} y={y + 3} textAnchor="middle" className="nx-dial-scale">{text}</text>; })}</g>
        {metrics.map((m, i) => {
          if (band?.segments.length && m.key !== active.key) return null;
          const slot = slotOf(i), k = radius(slot) / R, w = (slot === 0 ? wide : thin) * (pressed === m.key ? (slot === 0 ? 1.35 : 2.4) : 1) / k, f = clamp(m.fraction ?? 0, 0, 1), stroke = m.tone === 'cal' ? `url(#${id}g)` : undefined;
          return <g key={m.key} data-state={m.state} data-highlight={m.highlight} className={`nx-md-ring is-${m.tone}${slot === 0 ? ' is-primary' : ''}${m.fraction === null ? ' is-empty' : ''}${pressed === m.key ? ' is-pressed' : ''}`} style={{ transform: `scale(${k})`, transformOrigin: `${cx}px ${cy}px` }}>
            <path d={arc} className="nx-md-track" strokeWidth={w} />
            {slot === 0 && f > 0.004 && <path key={`glow-${touched}`} d={arc} pathLength={1} stroke={stroke} strokeWidth={w} strokeDasharray={`${f} 1`} className={`nx-md-glow${touched ? ' is-touched' : ''}`} filter={`url(#${id}b)`} />}
            {f > 0.004 && <path d={arc} pathLength={1} stroke={stroke} strokeWidth={w} strokeDasharray={`${f} 1`} className="nx-md-fill" />}
            {m.over && m.over > 0.004 ? <path d={arc} pathLength={1} strokeWidth={w} strokeDasharray={`${clamp(m.over, 0, 1)} 1`} className="nx-md-over" /> : null}
            {slot === 0 && m.key === 'fast' && f > .004 && <path d={arc} pathLength={1}
              stroke={`url(#${id}rim)`} strokeWidth={1.6} strokeDasharray={`${f} 1`}
              transform={`translate(${cx} ${cy}) scale(${1 + .33 * w / R}) translate(${-cx} ${-cy})`} />}
          </g>;
        })}
        {active.key === 'fast' && active.highlight === 'sparkle' && active.fraction === 1 &&
          // One short sweep on each minute change, then a still, illuminated ring.
          <g key={active.chip} className="nx-rhythm-arc" pointerEvents="none">
            <path d={arc} className="nx-rhythm-sheen" pathLength={1} strokeWidth={wide * .7} strokeDasharray=".12 1.1" />
            {glints.map((position, i) => {
              const [x, y] = pt(START + SWEEP * position, R + (i % 3 - 1) * wide * .16);
              const major = i % 2 === 1;
              return <g key={position} transform={`translate(${x} ${y}) scale(${wide * (major ? .82 : .4)})`}>
                <path d={star} style={{ animationDelay: position * 3 + 's' }} />
                {major && <circle cx=".88" cy="-.59" r=".14"/>}
              </g>;
            })}
          </g>}
        {band && <MealClockDialBand band={band} size={size} radius={mealRadius} onOpenMeal={onOpenMeal}/>}
        {notch !== null && (() => { const [x0, y0] = pt(notch, R + size * 0.024), [x1, y1] = pt(notch, R + size * 0.058); return <line x1={x0} y1={y0} x2={x1} y2={y1} className="nx-dial-pace" />; })()}
        {active.fraction !== null && <g key={`head-${active.key}`} className="nx-md-headg"><circle cx={hx} cy={hy} r={size * 0.027} className="nx-dial-head-ring" /><circle cx={hx} cy={hy} r={size * 0.015} className="nx-dial-head" /></g>}
        {active.highlight === 'sparkle' && <g className="nx-rhythm-stars" transform={`translate(${hx} ${hy})`}>
          <path d="M-13 -10 Q-13 -4 -8 -4 Q-13 -4 -13 2 Q-13 -4 -18 -4 Q-13 -4 -13 -10"/>
          <path d="M8 -22 Q8 -15 14 -15 Q8 -15 8 -8 Q8 -15 2 -15 Q8 -15 8 -22"/>
          <path d="M-6 -21 Q-6 -17 -2 -17 Q-6 -17 -6 -13 Q-6 -17 -10 -17 Q-6 -17 -6 -21"/>
        </g>}
      </svg>
      <span key={active.key} className="nx-md-centre">
        <small>{active.eyebrow}</small>
        <strong className="nx-big">{active.value}{active.unit ? <sub>{active.unit}</sub> : null}</strong>
        <span className="nx-md-detail">{active.detail}</span>
      </span>
    </button>
    <button type="button" className="nx-md-drill" aria-expanded={open} aria-controls={`${id}t`} onClick={() => setOpen(o => !o)}>{open ? 'Less' : 'Details'}<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
    </div>
    {band && <MealClockDialSummary id={`${id}meal`} band={band} onOpen={onOpenMealClock} onOpenMeal={onOpenMeal}/>}
    {!(fastingFocus && active.key === 'fast' && metrics.length === 1) && <div className="nx-md-keys" data-count={metrics.length} role="tablist" aria-label="Reading on the dial">
      {metrics.map((m,i) => <button key={m.key} type="button" role="tab" tabIndex={m.key === active.key ? 0 : -1} onKeyDown={event => selectWithKeyboard(event,i)} data-state={m.state} data-highlight={m.highlight} aria-selected={m.key === active.key} className={`nx-md-key is-${m.tone}${m.fraction === null ? ' is-empty' : ''}`} onClick={() => { cue('open'); onSelect(m.key); }}>
        <i aria-hidden="true" /><span>{m.label}</span><b>{m.chip}</b>{m.chipNote ? <small>{m.chipNote}</small> : null}
      </button>)}
    </div>}
    <div id={`${id}t`} className="nx-md-tray" data-open={open || undefined} role="region" aria-label={`${active.label} details`} hidden={!open}>
      <div key={active.key} className="nx-md-tray-in">
        <ReadingFacts metric={active} />
      </div>
    </div>
  </>;
}
