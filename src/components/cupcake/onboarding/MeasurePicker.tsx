import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Minus, Pencil, Plus } from 'lucide-react';
import './measure-picker.css';

type Props = {
  kind: 'age' | 'height' | 'weight' | 'target';
  /** Inches, pounds or years. An example is never emitted on mount or unit changes. */
  value: number | undefined;
  preview?: number;
  onChange: (value: number) => void;
  metric: boolean;
  onMetric: (metric: boolean) => void;
  avatar: string;
};

const specs = {
  age:    { label: 'Age',            min: 18, max: 120,  example: 30 },
  height: { label: 'Height',         min: 24, max: 108,  example: 66 },
  weight: { label: 'Current weight', min: 30, max: 1500, example: 150 },
  target: { label: 'Target weight',  min: 30, max: 1500, example: 150 },
};
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function scaleFor(kind: Props['kind'], metric: boolean) {
  const { label, min, max, example } = specs[kind];
  const age = kind === 'age';
  const height = kind === 'height';
  const horizontal = !height && !age;
  const factor = metric && !age ? (height ? 2.54 : 0.45359237) : 1;
  const unit = age ? 'years' : height ? (metric ? 'cm' : 'in') : (metric ? 'kg' : 'lb');
  const divisions = horizontal ? 10 : height && !metric ? 2 : 1;
  const start = Math.round(min * factor * divisions);
  const end = Math.round(max * factor * divisions);
  const step = age ? 50 : height ? 16 : 11;
  // Work in integer ticks. A change in display units never rewrites the stored answer.
  const toTick = (n: number) => clamp(Math.round(n * factor * divisions), start, end);
  const fromTick = (tick: number) => clamp(+(tick / divisions / factor).toFixed(2), min, max);
  const format = (tick: number) => {
    const amount = tick / divisions;
    if (height && !metric) return Math.floor(amount / 12) + ' ft ' + (amount % 12) + ' in';
    return (horizontal ? amount.toFixed(1) : amount) + ' ' + unit;
  };
  return { label, example, unit, divisions, start, end, step, age, height, horizontal, toTick, fromTick, format };
}
type Scale = ReturnType<typeof scaleFor>;

// Hairline and sole at 50% opacity in each 340 × 680 portrait.
const portraitBounds: Record<string,[number,number]> = {
  'cupcake-tennis-v2.webp':[1,678], 'cupcake-lilac-v2.webp':[1,678], 'cupcake-morning-v2.webp':[1,680],
  'miles-coach.webp':[0,680], 'miles-spark.webp':[0,680], 'miles-partner.webp':[0,680],
  'jade-spark.webp':[0,680], 'jade-partner.webp':[0,680],
  'cupcake-coach.webp':[2,677], 'cupcake.webp':[2,679], 'cupcake-partner.webp':[2,678],
  'matthieu-coach.webp':[1,673], 'matthieu-spark.webp':[1,674], 'matthieu.webp':[3,675],
  'sunny.webp':[34,671], 'sam.webp':[10,670], 'jade.webp':[10,671],
};

function heightScene(inches: number, avatar: string) {
  // Give half-inch changes more room near the middle while keeping the full
  // 24–108 inch range on stage. The numeric ruler remains linear.
  const offset = inches - 63;
  const stature = 0.64 + 0.2 * Math.tanh(offset / 20) + 0.001 * offset;
  // Anchor the shoes so every coach meets the same head line.
  const file = avatar.slice(avatar.lastIndexOf('/')+1);
  const [hair,sole] = portraitBounds[file] || portraitBounds['jade.webp'];
  const occupied = (sole-hair)/680;
  return {
    '--cmp-head': (0.98 - stature) * 100 + '%',
    '--cmp-scale': stature / occupied,
    '--cmp-sole': (sole/680*100)+'%',
  } as CSSProperties;
}

function Ruler({ scale, tick, selected, avatar, choose }: {
  scale: Scale; tick: number; selected: boolean; avatar: string; choose: (tick: number) => void;
}) {
  const { age, height, horizontal, label, start, end, step, divisions, format } = scale;
  const rail = useRef<HTMLDivElement>(null);
  const mouse = useRef<{ origin: number; scroll: number; moved: boolean } | null>(null);
  const touching = useRef(false);
  const timer = useRef<number>();
  const property = horizontal ? 'scrollLeft' : 'scrollTop';
  const size = horizontal ? 'width' : 'height';
  const offset = horizontal ? 'left' : 'top';
  const heightMarks = useRef<HTMLDivElement>(null);
  const position = (n: number) => (height ? end - n : n - start) * step;
  const nearest = (pos: number) => clamp(height ? end - Math.round(pos / step) : start + Math.round(pos / step), start, end);
  const index = height ? end - tick : tick - start;

  useLayoutEffect(() => {
    // Reposition for keyboard, numeric entry and unit switches, but don't interrupt touch momentum.
    const el = rail.current;
    if (el && Math.round(el[property] / step) !== index) el[property] = index * step;
  }, [index, step, property]);
  useLayoutEffect(() => () => window.clearTimeout(timer.current), []);

  function scroll(el: HTMLDivElement) {
    const next = nearest(el[property]);
    if (next !== tick) choose(next);
    // Snap the sub-tick remainder only once the native scroll settles.
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!mouse.current && !touching.current) el[property] = position(nearest(el[property]));
    }, 145);
  }

  // The weight rail can cover 14,701 tenths. Only paint the visible ticks plus some overscan.
  const marks = [];
  for (let n = Math.max(start, tick - 42); n <= Math.min(end, tick + 42); n++) {
    const amount = n / divisions;
    const major = age || n % (height ? (divisions === 2 ? 6 : 5) : 10) === 0;
    const middle = !major && n % (height ? divisions : 5) === 0;
    const text = height && divisions === 2 ? Math.floor(amount / 12) + '′ ' + amount % 12 + '″' : amount;
    marks.push(<span key={n} data-size={major ? 'major' : middle ? 'mid' : 'minor'}
      data-current={tick === n} style={{ [offset]: height ? position(n) : 'calc(50% + ' + position(n) + 'px)' }}>
      {major && <b>{text}</b>}
    </span>);
  }

  return <div className="cmp-stage">
    {height && <div className="cmp-portrait" aria-hidden="true">
      <img alt="" draggable={false} src={avatar} />
    </div>}
    <div ref={rail} className="cmp-rail" role="slider" tabIndex={0} aria-label={label}
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-valuemin={start / divisions} aria-valuemax={end / divisions} aria-valuenow={tick / divisions}
      aria-valuetext={format(tick) + (selected ? '' : ', example only')}
      onKeyDown={e => {
        const page = age ? 5 : height ? (divisions === 2 ? 12 : 10) : 50;
        const keys: Record<string, number> = {
          ArrowLeft: tick - 1, ArrowRight: tick + 1, ArrowDown: tick - 1, ArrowUp: tick + 1,
          PageDown: tick - page, PageUp: tick + page, Home: start, End: end, Enter: tick, ' ': tick,
        };
        if (!Object.prototype.hasOwnProperty.call(keys, e.key)) return;
        e.preventDefault();
        choose(clamp(keys[e.key], start, end));
      }}
      onScroll={e => scroll(e.currentTarget)}
      onTouchStart={() => { touching.current = true; }}
      onTouchEnd={e => { touching.current = false; scroll(e.currentTarget); }}
      onTouchCancel={() => { touching.current = false; }}
      onPointerDown={e => {
        mouse.current = null;
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        mouse.current = { origin: horizontal ? e.clientX : e.clientY, scroll: e.currentTarget[property], moved: false };
      }}
      onPointerMove={e => {
        if (!mouse.current || !e.buttons) return;
        const drift = mouse.current.origin - (horizontal ? e.clientX : e.clientY);
        if (Math.abs(drift) > 3) mouse.current.moved = true;
        if (mouse.current.moved) e.currentTarget[property] = mouse.current.scroll + drift;
      }}
      onPointerCancel={() => { mouse.current = null; }}
      onPointerUp={e => {
        if (mouse.current?.moved) {
          const el = e.currentTarget;
          el[property] = position(nearest(el[property]));
        }
      }}
      onClick={e => {
        const dragged = mouse.current?.moved;
        mouse.current = null;
        if (dragged) return;
        const rect = e.currentTarget.getBoundingClientRect();
        // Use the rendered marks for hit testing even during a height transition.
        const pos = heightMarks.current
          ? e.clientY - heightMarks.current.getBoundingClientRect().top
          : e.currentTarget[property] + (horizontal ? e.clientX : e.clientY) - rect[offset] - rect[size] / 2;
        choose(e.detail ? nearest(pos) : tick);
      }}>
      <div aria-hidden="true" className="cmp-marks">
        <div style={{ [size]: 'calc(100% + ' + (end - start) * step + 'px)' }} />
        {height ? <div className="cmp-height-marks" ref={heightMarks}>{marks}</div> : marks}
      </div>
    </div>
    {!age && <div className="cmp-needle" aria-hidden="true" />}
  </div>;
}

function Entry({ scale, tick, selected, choose, close }: {
  scale: Scale; tick: number; selected: boolean; choose: (tick: number) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const { label, unit, divisions, start, end, format } = scale;
  const feet = unit === 'in';
  const amount = tick / divisions;
  const [value, setValue] = useState(selected ? String(feet ? amount % 12 : amount) : '');
  const [ft, setFt] = useState(selected ? String(Math.floor(amount / 12)) : '');
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector('input')?.select();
    return () => el.close();
  }, []);
  function submit() {
    const n = Number(value.replace(',', '.'));
    const result = (feet ? Number(ft) * 12 + n : n) * divisions;
    if ((feet && (!/^\d+$/.test(ft) || n >= 12)) || !/^\d+([.,]\d+)?$/.test(value || (feet ? '0' : ''))
      || result < start || result > end || !Number.isInteger(result)) {
      setError(feet ? 'Enter feet and 0 to 11.5 inches, in half-inch steps.' :
        divisions === 1 ? 'Use a whole number in this range.' : 'Use a number in this range with up to one decimal place.');
      return;
    }
    choose(result);
    close();
  }

  return <dialog ref={dialog} className="cmp-entry" aria-labelledby={id} onCancel={close}>
    <h3 id={id}>Enter your {label.toLowerCase()}</h3>
    <p>{format(start)} – {format(end)}</p>
    <div className="cmp-fields" onKeyDown={e => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    }}>
      {feet && <label>ft<input inputMode="numeric" autoComplete="off" value={ft} onChange={e => setFt(e.target.value)} /></label>}
      <label>{unit}<input inputMode={divisions === 1 ? 'numeric' : 'decimal'} autoComplete="off" placeholder={feet ? '0' : undefined}
        value={value} onChange={e => setValue(e.target.value)} /></label>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="cmp-actions">
      <button type="button" onClick={close}>Cancel</button>
      <button type="button" className="cmp-confirm" onClick={submit}><Check size={17} aria-hidden/>Use value</button>
    </div>
  </dialog>;
}

function Picker({ kind, metric, onMetric, value, preview, onChange, avatar }: Props) {
  const [editing, setEditing] = useState(false);
  const scale = scaleFor(kind, metric);
  const { label, age, height, start, end, toTick, fromTick, format, example } = scale;
  const tick = toTick(value ?? preview ?? example);
  const selected = value != null;
  const choose = (next: number) => onChange(fromTick(next));
  const readout = format(tick);
  const adjust = (up: boolean) => <button type="button" className="cmp-step"
    aria-label={(up ? 'Increase ' : 'Decrease ') + label.toLowerCase()}
    disabled={tick === (up ? end : start)} onClick={() => choose(tick + (up ? 1 : -1))}>
    {up ? <Plus size={20} aria-hidden /> : <Minus size={20} aria-hidden />}
  </button>;

  return <div className="cc-measure" data-kind={kind} data-selected={selected}
    style={height ? heightScene(value ?? preview ?? example, avatar) : undefined}>
    {!age && <div className="cmp-units" role="group" aria-label={label + ' units'}>
      <button type="button" aria-pressed={!metric} onClick={() => onMetric(false)}>{height ? 'ft / in' : 'lb'}</button>
      <button type="button" aria-pressed={metric} onClick={() => onMetric(true)}>{height ? 'cm' : 'kg'}</button>
    </div>}
    {!age && <div className="cmp-readout">
      {adjust(false)}
      <button type="button" className="cmp-value" aria-label={'Edit ' + label.toLowerCase() + ', ' + readout} onClick={() => setEditing(true)}>
        {readout}
      </button>
      {adjust(true)}
    </div>}
    <Ruler scale={scale} tick={tick} selected={selected} avatar={avatar} choose={choose} />
    <div className="cmp-help">{!selected && 'Example · '}{age ? 'Scroll to your age' : height ? 'Slide the ruler up or down' : 'Swipe the ruler left or right'}</div>
    <div className="cmp-actions">
      <button type="button" onClick={() => setEditing(true)}><Pencil size={15} aria-hidden/>Type instead</button>
      {!selected && <button type="button" className="cmp-confirm" onClick={() => choose(tick)}>
        <Check size={17} aria-hidden/>Use {readout}
      </button>}
    </div>
    {editing && <Entry scale={scale} tick={tick} selected={selected} choose={choose} close={() => setEditing(false)}/>}
  </div>;
}

export function MeasurePicker(props: Props) {
  return <Picker key={props.kind + String(props.metric)} {...props} />;
}
