import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, dayLabel } from './nutritionModel';
import { calendarRange, clockRangeValid, firstClockDate, lengthOf, rangeLabel, shiftPeriod, singleDay, type ClockPeriod } from './clockPeriod';

type Props = { period:ClockPeriod; today:string; onPick:(p:ClockPeriod)=>void; returnTo?:ClockPeriod|null };
export function ClockPeriodBar({period:p,today,onPick,returnTo}:Props) {
  const [open,setOpen] = useState(false);
  const [custom,setCustom] = useState(false);
  const [start,setStart] = useState(p.start), [end,setEnd] = useState(p.end);
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const back = shiftPeriod(p,-1,today), forward = shiftPeriod(p,1,today);
  const last = (kind:'week'|'month')=>calendarRange(addDays(calendarRange(today,kind,today).start,-1),kind,today);
  const presets: [string,ClockPeriod][] = [['Today',singleDay(today)],['Yesterday',singleDay(addDays(today,-1))],
    ['Last week',last('week')],['Last month',last('month')]];
  const range:ClockPeriod={kind:start===end?'day':'custom',start,end};
  const valid = clockRangeValid(range,today);
  const short = (d:string) => dayLabel(d,{month:'short',day:'numeric'});
  const pick = (next:ClockPeriod) => {
    if (open) trigger.current?.focus({preventScroll:true});
    setOpen(false);onPick(next);
  };
  useEffect(()=>{
    if (!open) return;
    const outside=(e:Event)=>{if (!box.current?.contains(e.target as Node)) setOpen(false);};
    const escape=(e:KeyboardEvent)=>{if (e.key==='Escape'){e.stopPropagation();setOpen(false);trigger.current?.focus();}};
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);document.removeEventListener('keydown',escape,true);};
  },[open]);
  return <header ref={box} className="cc-time-header cc-period-header">
    <div className="cc-period-title">
      <h1 id="cc-time-title">Clock</h1>
      {returnTo ? <button type="button" onClick={()=>pick(returnTo)}><ArrowLeft size={15}/> {rangeLabel(returnTo,today)}</button> :
        p.start!==today ? <button type="button" onClick={()=>pick(singleDay(today))}>Back to today</button> : <small>Central time</small>}
    </div>
    <div className="cc-period-nav">
      <button type="button" aria-label="Previous period" disabled={!back} onClick={()=>back && pick(back)}><ChevronLeft size={19}/></button>
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>{
        setCustom(false);setStart(p.start);setEnd(p.end);setOpen(!open);
      }}><CalendarDays size={16}/><time dateTime={p.start} aria-live="polite">{rangeLabel(p,today)}</time><ChevronDown size={16}/></button>
      <button type="button" aria-label="Next period" disabled={!forward} onClick={()=>forward && pick(forward)}><ChevronRight size={19}/></button>
    </div>
    {open && <div id={id} role="group" aria-label="Choose Clock dates" className="cc-period-picker cc-card">
      <div className="cc-period-choices">{presets.map(([label,period])=><button key={label} type="button"
        aria-pressed={period.start===p.start && period.end===p.end} onClick={()=>pick(period)}>
        <b>{label}</b><small>{period.kind==='day'?dayLabel(period.start,{weekday:'short',month:'short',day:'numeric'}):
        period.kind==='week'?short(period.start)+' – '+short(period.end):rangeLabel(period,today)}</small>
      </button>)}</div>
      <button className="cc-period-custom" type="button" aria-expanded={custom} onClick={()=>setCustom(!custom)}>Custom dates <ChevronDown size={15}/></button>
      {custom && <form onSubmit={e=>{e.preventDefault();if(valid)pick(range);}}>
        <label>Start<input required type="date" min={firstClockDate} max={today} value={start} onChange={e=>setStart(e.target.value)}/></label>
        <label>End<input required type="date" min={start||firstClockDate} max={today} value={end} onChange={e=>setEnd(e.target.value)}/></label>
        {!valid && <small role="alert">{start>end?'End on or after the start date.':lengthOf(range)>366?'Choose up to 366 days.':'Choose dates through today.'}</small>}
        <button className="cc-secondary" disabled={!valid}>Apply dates</button>
      </form>}
      <small>Central time · Both dates included</small>
    </div>}
  </header>;
}
