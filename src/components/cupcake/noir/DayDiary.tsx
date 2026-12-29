import { useEffect, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, Dumbbell, Mic, NotebookPen, RefreshCw, Utensils } from 'lucide-react';
import { accountData } from '../accountSession';
import { cupcakeHref } from '../accountMode';
import { useDataChanged, subscribeDataChanges } from '../dataChanges';
import { parseExerciseEntry, type ExerciseEntry } from '../exerciseApi';
import { addDays, dayLabel, nutritionDay, nutritionDayStart, NUTRITION_TIME_ZONE, type NutritionDay } from '../nutritionModel';
import { openQuickLog } from '../quickLog';
import { shortMealTitle } from '../presentationText';
import './day-diary.css';

type SavedNote = {id: string; title: string; createdAt: string; sourceIds: string[]};
type QuickEntry = {id:string; title:string; date:string; note:string; outcome:string; source?:{type?:string;reference?:string}};
type NoteDay = {day: string; notes: SavedNote[]; more: boolean};
const clock = new Intl.DateTimeFormat('en-US', { timeZone: NUTRITION_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
const validId = (v: unknown) => typeof v === 'string' && /^doc_[a-f0-9]{32}$/.test(v);

// A call summary, suggestion or calorie figure in a note is never an extra food entry.
function checkedNotes(result: NoteDay, day: string) {
  if (result?.day !== day || !Array.isArray(result.notes) || result.notes.length > 40 || typeof result.more !== 'boolean'
    || !result.notes.every(n => n && validId(n.id) && typeof n.title === 'string' && n.title.trim()
      && typeof n.createdAt === 'string' && Number.isFinite(Date.parse(n.createdAt)) && nutritionDay(n.createdAt) === day
      && Array.isArray(n.sourceIds) && n.sourceIds.length === 1 && validId(n.sourceIds[0]) && n.sourceIds[0] !== n.id)) {
    throw Error('Unverified call notes');
  }
  return result;
}

function useEntries(day: string) {
  const [notes, setNotes] = useState<NoteDay | null>();
  const [quick, setQuick] = useState<{entries:QuickEntry[];more:boolean} | null>();
  const [exercise, setExercise] = useState<ExerciseEntry[] | null>();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion(v => v + 1);
  useDataChanged(['exercise','outcome'], refresh);
  // Post-call analysis can finish just after hang-up. One bounded recheck
  // covers that gap without polling a closed diary or writing anything.
  useEffect(() => {
    let timer: number | undefined;
    const finished = () => {
      window.clearTimeout(timer);
      setVersion(v => v + 1);
      timer = window.setTimeout(() => setVersion(v => v + 1), 9000);
    };
    const unsubscribe = subscribeDataChanges(event => {
      if ((event as CustomEvent<string>).detail === 'diary') finished();
    });
    return () => { unsubscribe(); window.clearTimeout(timer); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setNotes(undefined);
    setExercise(undefined);
    setQuick(undefined);
    void accountData<{entries:QuickEntry[];nextCursor?:string|null}>({action:'outcome_list',start:day,end:day,limit:100}, signal)
      .then(data => {
        if (signal.aborted) return;
        if (!Array.isArray(data?.entries)) throw Error('No note record');
        const entries = data.entries.filter(item => item?.date === day && item.outcome === 'unscored'
          && typeof item.id === 'string' && item.id && typeof item.title === 'string' && typeof item.note === 'string'
          && item.source?.type === 'owner-request' && item.source.reference === 'cupcake-quick-log:'+item.id);
        setQuick({entries,more:!!data.nextCursor});
      }).catch(() => { if (!signal.aborted) setQuick(null); });
    void accountData<NoteDay>({action:'diary_day', day}, signal)
      .then(data => { if (!signal.aborted) setNotes(checkedNotes(data, day)); })
      .catch(() => { if (!signal.aborted) setNotes(null); });
    const start = nutritionDayStart(day), end = nutritionDayStart(addDays(day,1));
    void accountData<{entries:unknown[]}>({ action:'exercise_list',start:new Date(start).toISOString(),
      end:new Date(end).toISOString(),limit:100 }, signal).then(data => {
        if (signal.aborted) return;
        if (!Array.isArray(data?.entries)) throw Error('No exercise record');
        const workouts = data.entries.map(parseExerciseEntry);
        if (workouts.some(w => !w)) throw Error('Unverified exercise');
        setExercise(workouts.filter((w): w is ExerciseEntry => !!w && w.at >= start && w.at < end));
      }).catch(() => { if (!signal.aborted) setExercise(null); });
    return () => controller.abort();
  },[day,version]);
  return {notes,exercise,quick,refresh};
}

type Props = {
  today: string; days: NutritionDay[] | null; foodBusy: boolean; foodStale: boolean;
  pending?: Record<string,number>; disabled?: boolean;
  onMeal:(id:string)=>void; onFood:()=>void; onRetryFood?:()=>void; onFitness?:()=>void;
};
type Row = {key:string; at:number; title:string; detail:string; text?:string; icon:typeof Mic; href?:string; open?:()=>void};

export function DayDiary(props:Props) {
  const [offset, setOffset] = useState(0);
  const date = addDays(props.today,offset);
  return <section className="nx-diary" aria-label="Daily diary">
    <div className="nx-diary-date">
      <button type="button" aria-label="Previous day" disabled={offset <= -13} onClick={()=>setOffset(offset-1)}><ChevronLeft size={18}/></button>
      <strong aria-live="polite">{offset === 0 ? 'Today' : offset === -1 ? 'Yesterday' : dayLabel(date,{weekday:'short'})}
        <small>{dayLabel(date,{month:'short',day:'numeric'})}</small></strong>
      <button type="button" aria-label="Next day" disabled={!offset} onClick={()=>setOffset(offset+1)}><ChevronRight size={18}/></button>
      <button type="button" className="nx-diary-quick" disabled={props.disabled} onClick={e=>{
        if (e.isTrusted) openQuickLog(e.currentTarget, {day:date}, 'note');
      }}><Mic size={15} aria-hidden="true"/>Quick note</button>
    </div>
    <DiaryRows key={date} {...props} date={date}/>
  </section>;
}

function DiaryRows({date,days,foodStale,foodBusy,pending,onMeal,onFood,onFitness,onRetryFood}:Props & {date:string}) {
  const {notes,exercise,quick,refresh} = useEntries(date);
  const day = days?.find(d=>d.day===date);
  const uncounted = pending?.[date] || 0;
  const list = new Map<string,Row>();
  const add = (r:Row) => { if (!list.has(r.key)) list.set(r.key,r); };
  for (const meal of day?.meals ?? []) {
    const kcal = meal.total?.calories;
    const amount = meal.nutritionEstimateStatus === 'pending' ? 'Estimating…'
      : typeof kcal === 'number' && Number.isFinite(kcal) ? Math.round(kcal).toLocaleString()+' kcal'+(meal.totalIsPartial ? ' · Partial' : '') : 'Check amount';
    const what = meal.sameMealAs ? 'Course' : meal.mealKind === 'snack' ? 'Snack' : 'Meal';
    add({key:'food-'+meal.id, at:Date.parse(meal.consumedAt || '') || 0, title:shortMealTitle(meal.displayTitle || meal.description || what),
      detail:what+' · '+amount, icon:meal.imageStored || meal.source==='account-photo-estimate' ? Camera : Utensils, open:()=>onMeal(meal.id)});
  }
  for (const note of notes?.notes ?? []) {
    add({key:'note-'+note.id,at:Date.parse(note.createdAt),title:note.title.replace(/^Call note\s*·\s*/i,'') || 'Saved note',
      icon:NotebookPen,detail:'Call note · Library',href:cupcakeHref('/cupcake?tab=library&document='+encodeURIComponent(note.id))});
  }
  for (const ex of exercise ?? []) {
    add({key:'workout-'+ex.id,at:ex.at,title:ex.description || 'Workout',icon:Dumbbell,open:onFitness,
      detail:ex.minutes ? 'Exercise · '+Math.round(ex.minutes)+' min' : 'Exercise'});
  }
  for (const saved of quick?.entries ?? []) {
    add({key:'quick-'+saved.id,at:0,icon:NotebookPen,title:saved.title,detail:'Quick note',text:saved.note});
  }
  const loading = quick === undefined || exercise === undefined || notes === undefined || foodBusy;
  const missing = [notes===null && 'Call notes',quick===null && 'Quick notes',exercise===null && 'Exercise',(!day && !foodBusy || foodStale && !foodBusy) && 'Food'].filter(Boolean);
  return <>
        {uncounted>0 && <button type="button" className="nx-diary-pending" onClick={onFood}>
        {uncounted} {uncounted===1?'photo':'photos'} to check · Open Food<ChevronRight size={15}/></button>}
    <div className="nx-diary-roll" aria-label="Diary entries" role="list">
      {[...list.values()].sort((a,b)=>b.at-a.at).map(({key,at,title,icon:Icon,detail,href,open,text})=>{
        const item = <><Icon size={18} aria-hidden="true"/><span><b>{title}</b><small>{detail}</small></span>
          {at>0 && <time dateTime={new Date(at).toISOString()}>{clock.format(at)}</time>}<ChevronRight size={15} aria-hidden="true"/></>;
        return <div role="listitem" key={key}>{text !== undefined ?
          <details><summary>{item}</summary><p>{text}</p></details> : href ? <a href={href}>{item}</a> :
          <button type="button" onClick={open} disabled={!open}>{item}</button>}</div>;
      })}
    </div>
    {!list.size && !loading && !missing.length && !uncounted && <p>{date===nutritionDay() ? 'Take a photo or say what you did in Quick note.' : 'No saved entries for this day.'}</p>}
    {!!missing.length && <p role="status">{missing.join(' · ')} unavailable. Refresh to check again.</p>}
    {(notes?.more || quick?.more || exercise?.length===100) && <p>Showing recent entries. Open Library or Fitness for more.</p>}
    <div className="nx-diary-foot">
      <small aria-live="polite">{day?.knownCalorieCount ?
        Math.round(day.calories).toLocaleString()+' kcal logged'+(day.partial || uncounted || foodStale ? ' · Partial' : '') : 'Daily diary'}</small>
      <button type="button" aria-label="Refresh diary" onClick={()=>{refresh();onRetryFood?.();}}>
        <RefreshCw size={14} aria-hidden="true"/>{loading?'Checking…':'Refresh'}</button>
    </div>
  </>;
}
