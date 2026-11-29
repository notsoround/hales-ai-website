import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { accountData, AccountRequestError } from './accountSession';
import { notifyDataChanged } from './dataChanges';
import { INITIAL_SCHEDULE, plannedFastOn, readSchedule, WEEK, type FastingSchedule } from './fastingScheduleModel';
import { addDays, dayLabel, nutritionDay } from './nutritionModel';
import { useFastingSchedule } from './useFastingSchedule';
import './fasting-schedule.css';

type ScheduleRead = ReturnType<typeof useFastingSchedule>;
export function FastingScheduleSettings({now}: {now:number}) {
  const read = useFastingSchedule();
  return read.enabled ? <Editor key={read.generation} read={read} now={now} /> : null;
}

function WeekCalendar({plan,today}: {plan:FastingSchedule;today:string}) {
  const [choice,choose] = useState<string|null>(null);
  const date = choice ?? today;
  const weekdayIndex = (new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
  const monday = addDays(date,-weekdayIndex);
  const period = plannedFastOn(plan,date);
  return <div className="cc-fast-calendar">
    <div className="cc-fast-week-nav"><button type="button" aria-label="Previous fasting week" onClick={()=>choose(addDays(date,-7))}><ChevronLeft size={18}/></button>
      <span>Week of {dayLabel(monday,{month:'short',day:'numeric',year:'numeric'})}</span>
      <button type="button" aria-label="Next fasting week" onClick={()=>choose(addDays(date,7))}><ChevronRight size={18}/></button></div>
    <div className="cc-fast-week-grid" role="group" aria-label="Fasting calendar">{WEEK.map((d,i)=>{
      const day = addDays(monday,i), scheduled=plan.days.includes(d);
      return <button type="button" key={d} aria-pressed={day===date} aria-current={day===today?'date':undefined} data-planned={scheduled||undefined}
        aria-label={dayLabel(day,{weekday:'long',month:'long',day:'numeric'})+(scheduled?', planned fast':', no fast scheduled')} onClick={()=>choose(day)}>
        <span>{d}</span><strong>{Number(day.slice(-2))}</strong>
      </button>;
    })}</div>
    <p aria-live="polite">{period ? <>{period.label} CT · {plan.hours} hours</> : <>No fast scheduled to start on {dayLabel(date,{weekday:'long'})}.</>}</p>
  </div>;
}

function Editor({read,now}: {read:ScheduleRead;now:number}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [edit,setEdit] = useState<{base:FastingSchedule|null; draft:FastingSchedule}|null>(null);
  const [busy,setBusy] = useState(false), [message,setMessage] = useState('');
  const [conflict,setConflict] = useState(false);
  useEffect(() => {
    if (location.hash !== '#fasting-schedule' || !panel.current) return;
    panel.current.open = true;
    panel.current.querySelector('summary')?.focus({preventScroll:true});
    panel.current.scrollIntoView({block:'start'});
    const url = new URL(location.href); url.hash = '';
    history.replaceState(history.state,'',url);
  },[]);
  function start() {
    setEdit({base:read.plan,draft:read.plan ?? INITIAL_SCHEDULE}); setConflict(false); setMessage('');
  }
  async function save(value:FastingSchedule|null) {
    if (busy || !edit) return;
    setBusy(true); setMessage('');
    try {
      const response = await accountData<{fasting_schedule:unknown}>({action:'coach_plan_set',kind:'fasting_schedule',value,expected_value:edit.base});
      if (!('fasting_schedule' in response)) throw Error('Incomplete save response');
      readSchedule(response.fasting_schedule);
      setEdit(null); setMessage(value ? 'Schedule saved.' : 'Schedule turned off.');
      notifyDataChanged('plan');
    } catch (cause) {
      if (cause instanceof AccountRequestError && cause.code === 'plan_conflict') {
        setConflict(true); read.reload(); setMessage('The schedule changed on another screen. Reopen the latest schedule to edit it.');
      } else setMessage('Couldn’t save the schedule. Your edits are still here.');
    } finally { setBusy(false); }
  }
  function submit(event:FormEvent) { event.preventDefault(); if (edit?.draft.days.length) void save(edit.draft); }
  return <details className="cc-nutrition-settings cc-fasting-settings" id="fasting-schedule" ref={panel}>
    <summary><CalendarDays size={17} aria-hidden="true" /> Fasting schedule</summary>
    {read.error ? <p>Couldn’t load the saved schedule. <button type="button" onClick={read.reload}>Retry</button></p> :
      !read.ready ? <p role="status">Loading schedule…</p> : !edit && <>
        {read.plan ? <WeekCalendar plan={read.plan} today={nutritionDay(new Date(now))}/> : <p>Choose which evenings to start your fast.</p>}
        <button type="button" className="cc-secondary" onClick={start}>{read.plan ? 'Edit schedule' : 'Set a schedule'}</button>
      </>}
    {edit && <form className="cc-fast-form" onSubmit={submit}>
      <fieldset disabled={busy || conflict}><legend>Start a fast on</legend><div className="cc-fast-days">
        {WEEK.map(d => <label key={d}><input type="checkbox" checked={edit.draft.days.includes(d)} onChange={e=>{
          const days=WEEK.filter(day=>day===d ? e.target.checked : edit.draft.days.includes(day));
          setEdit({...edit,draft:{...edit.draft,days}});
        }}/><span>{d}</span></label>)}
      </div></fieldset>
      <div className="cc-fast-fields"><label>Finish eating by <input type="time" required disabled={busy || conflict} value={edit.draft.cutoff} onChange={e=>setEdit({...edit,draft:{...edit.draft,cutoff:e.target.value}})} /></label>
        <label>Fast length <select disabled={busy || conflict} value={edit.draft.hours} onChange={e=>setEdit({...edit,draft:{...edit.draft,hours:Number(e.target.value)}})}>
          {Array.from({length:23},(_,i)=>i+1).map(h=><option key={h} value={h}>{h} {h===1?'hour':'hours'}</option>)}</select></label></div>
      <p>Times follow your Food calendar in Central time. The elapsed timer starts with your last logged meal.</p>
      <div className="cc-fast-actions">{conflict ? <button type="button" className="cc-secondary" onClick={start} disabled={!read.ready}>Reopen latest schedule</button> :
        <button type="submit" className="cc-primary" disabled={busy || !edit.draft.days.length}>Save schedule</button>}
        <button type="button" className="cc-text-button" disabled={busy} onClick={()=>{setEdit(null);setMessage('');}}>Cancel</button>
        {edit.base && !conflict && <button type="button" className="cc-text-button" disabled={busy} onClick={()=>void save(null)}>Turn off schedule</button>}
      </div>
    </form>}
    {message && <p role="status">{message}</p>}
  </details>;
}
