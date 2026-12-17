import { useState, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronRight, Info, Minus, Plus, Sparkles } from 'lucide-react';
import { picture, shelf as items, reminderHours, type Guided } from './model';

export function Tick() {
  return <span className="gs-tick" aria-hidden><Check size={14} strokeWidth={3.3}/></span>;
}

export function Tile({children, selected, onClick, art, detail, label}: {
  children: ReactNode; selected: boolean; onClick: () => void; art?: ReactNode; detail?: string; label?: string;
}) {
  const [open, setOpen] = useState(false);
  return <div className="gs-choice" data-selected={selected}>
    <button type="button" aria-pressed={selected} aria-label={label} className="gs-option" onClick={onClick}>
      <span className="gs-word">{children}</span>{art}{selected ? <Tick/> : <span className="gs-empty" aria-hidden/>}
    </button>
    {detail && <><button className="gs-info" aria-expanded={open} aria-label={'About ' + label} onClick={()=>setOpen(!open)}><Info size={20}/></button>
      {open && <p className="gs-detail">{detail}</p>}</>}
  </div>;
}

export function MealScan() {
  const [pick, setPick] = useState(0);
  return <div className="gs-scan">
    <div className="gs-corners" aria-hidden><i/><i/><i/><i/></div>
    <img alt="Salmon, tomatoes, rice and avocado in a bowl" src={picture('bowl')}/>
    <div className="gs-beam" aria-hidden/>
    {['Salmon','Avocado','Rice'].map((v,i)=><button className="gs-tag" key={v} aria-pressed={i === pick}
      onClick={()=>setPick(i)}><span><i/>{v}</span></button>)}
  </div>;
}

export function Spot({id}: {id:number}) {
  return <span aria-hidden className="gs-spot" style={{backgroundPosition:
    ((id%4)*100/3)+'% '+(Math.floor(id/4)*100/3)+'%'}}/>;
}

export function Fridge({picks, setPicks}: {picks:string[];setPicks:(items:string[])=>void}) {
  return <>
    <div className="gs-fridge">
      <img src={picture('fridge')} alt="A sample fridge with two shelves of ingredients"/>
      <div className="gs-beam" aria-hidden/>
      {items.map(x=><button key={x} aria-pressed={picks.includes(x)} onClick={()=>
        setPicks(picks.includes(x) ? picks.filter(v=>v!==x) : [...picks,x])}>
        <span>{picks.includes(x) ? <Check size={14}/> : <Plus size={14}/>}{x}</span></button>)}
    </div>
    <p className="gs-caption" role="status">{picks.length === 4 ? 'Try tapping a label to change the sample.' :
      picks.length ? 'Your mix · ' + picks.join(' + ') : 'Tap an ingredient to add it back.'}</p>
  </>;
}

export function Week({days, change}: {days: number; change: (v: number)=>void}) {
  const amount = ((days-1)/6*100).toFixed(2)+'%';
  return <div className="gs-week">
    <div className="gs-ring">
      <svg viewBox="0 0 120 120" aria-hidden><circle cx="60" cy="60" r="53"/>
        <circle cx="60" cy="60" r="53" pathLength="7" strokeDasharray={days+' 7'}/></svg>
      <div><strong>{days}</strong><span>{days===1?'day':'days'} a week</span></div>
    </div>
    <div className="gs-dots">{Array.from({length:7},(_,i)=><button key={i} aria-label={'Set '+(i+1)+' days'}
      onClick={()=>change(i+1)}>{i < days ? <Tick/> : <span>{i+1}</span>}</button>)}</div>
    <div className="gs-slide">
      <button disabled={days===1} onClick={()=>change(days-1)} aria-label="Fewer days"><Minus/></button>
      <input aria-label="Days per week" type="range" min="1" max="7" step="1" value={days}
        style={{'--amount':amount} as CSSProperties} onChange={e=>change(Number(e.currentTarget.value))}/>
      <button disabled={days===7} onClick={()=>change(days+1)} aria-label="More days"><Plus/></button>
    </div>
  </div>;
}

export function Timeline({days}: {days:number}) {
  const [week, setWeek] = useState(1);
  return <div className="gs-time">
    <div className="gs-time-title"><Sparkles/>Week {week} <strong>{days*week} check-ins</strong></div>
    <div className="gs-bars">
      {[1,2,3,4].map(n=><button aria-pressed={n===week} key={n} onClick={()=>setWeek(n)}>
        <span style={{height: (n*days/28*76+12)+'%'}}>{days*n}</span>Wk {n}</button>)}
    </div>
    <input aria-label="Preview week" type="range" min="1" max="4" value={week}
      style={{'--amount':(week-1)/3*100+'%'} as CSSProperties} onChange={e=>setWeek(Number(e.currentTarget.value))}/>
    <p>Slide through four weeks to see how check-ins add up at your pace.</p>
  </div>;
}

export function Celebration() {
  return <div className="gs-burst" aria-hidden>
    {Array.from({length:30},(_,i)=> <i key={i} style={{'--angle': i*12+'deg','--delay':(i%5)*.045+'s',
      '--reach':(84+((i*37)%62))+'px'} as CSSProperties}/>)}
    <svg viewBox="0 0 140 140" fill="none">
      <circle cx="70" cy="70" r="70" fill="#d5fae9"/>
      <circle cx="70" cy="70" r="54" fill="#079962"/>
      <path d="M44 71L62 89L98 51" strokeWidth="10" stroke="white" strokeLinecap="round" strokeLinejoin="round" pathLength="1"/>
    </svg>
  </div>;
}

// A local, floating-time appointment, created only when explicitly downloaded.
// No name, health content, account identifiers or reminder service involved.
export function CalendarLink({reminder}: {reminder: NonNullable<Guided['reminder']>}) {
  if (reminder === 'none') return null;
  const date = new Date();
  date.setDate(date.getDate()+1);
  const two = (n:number)=>String(n).padStart(2,'0');
  const start = String(date.getFullYear())+two(date.getMonth()+1)+two(date.getDate())+'T'+two(reminderHours[reminder])+'0000';
  const text = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Cupcake//Setup//EN','BEGIN:VEVENT',
    'UID:'+crypto.randomUUID()+'@hales.ai','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z',
    'DTSTART:'+start,'DURATION:PT5M','SUMMARY:Cupcake check-in','BEGIN:VALARM','TRIGGER:PT0M',
    'ACTION:DISPLAY','DESCRIPTION:Cupcake check-in','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
  return <a className="gs-link" download="cupcake-check-in.ics" href={'data:text/calendar;charset=utf-8,'+encodeURIComponent(text)}>
    Add tomorrow’s check-in to Calendar <ChevronRight size={16}/></a>;
}
