import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { CheckCircle2, ChevronRight, Phone, RefreshCw } from 'lucide-react';
import { accountData, assertGeneration, sessionSnapshot, subscribeSession } from '../accountSession';
import { useDataChanged } from '../dataChanges';
import { exerciseReceiptId, formatExerciseItem, parseExerciseEntry, type ExerciseEntry } from '../exerciseApi';
import type { Conversation } from '../library';
import { addDays, nutritionDayStart, NUTRITION_TIME_ZONE } from '../nutritionModel';
import { mentionsUnresolvedWorkout, phoneActivityDrafts, validPhoneActivity, PHONE_SETTLE_MS } from '../phoneActivityDrafts';
import { isCount, parseJournalCard } from '../journalCard';
import { openPhoneResult, phoneResultDocumentId } from '../phoneCallHistory';
import { validStepReading, type StepReading } from '../quickLogActions';
import { stepsDayLabel } from '../stepsApi';
import { useVisibleStepsRefresh } from './useVisibleStepsRefresh';
import './fitness-activity.css';

type CallLink = { id: string; at: number; title: string; detail: string };
const clock = new Intl.DateTimeFormat('en-US', {timeZone:NUTRITION_TIME_ZONE,hour:'numeric',minute:'2-digit'});
const name = (activity: string) => activity.replace(/^(push|sit|pull)ups$/,'$1-ups');
const count = (n: number, activity: string) => n.toLocaleString('en-US') + ' ' +
  (n === 1 ? name(activity).replace(/s$/, '') : name(activity));

// Listing metadata is never the evidence for a proposal. Read the current
// signed source and compare the same stable request IDs used by the recap.
async function recentCalls(day: string, start: number, end: number, generation: number, signal: AbortSignal,
    workouts: Promise<ExerciseEntry[]>) {
  const {documents} = await accountData<{documents:Conversation[]}>({action:'list',sourceFilter:'phone-calls'},signal);
  if (!Array.isArray(documents)) throw Error('Missing calls');
  const seen = new Set<string>();
  const selected = documents.filter(call => {
    const at = Date.parse(call?.provenance?.occurredAt || '');
    if (!(at >= start && at < end && at <= Date.now()) || call.phoneActivity?.version !== 1 ||
        call.provenance?.attribution?.participantIdentity !== 'owner' || !phoneResultDocumentId('phone-'+call.id)
        || seen.has(call.id)) return false;
    seen.add(call.id);
    return true;
  }).slice(0,3);
  let reading: Promise<StepReading> | undefined;
  const calls = await Promise.all(selected.map(async (source): Promise<CallLink | null> => {
    const id = source.id, at = Date.parse(source.provenance!.occurredAt!);
    const checking = {id,at,title:'Checking phone activity',detail:'Open call recap'};
    if (source.phoneActivity?.status === 'checking') return checking;
    const {document:call} = await accountData<{document:Conversation}>({action:'fetch',id},signal);
    assertGeneration(generation);
    if (call.id !== id || !call.phoneActivity || call.sourceVersion !== source.sourceVersion ||
        call.provenance?.sourceObjectId !== source.provenance?.sourceObjectId ||
        call.provenance?.occurredAt !== source.provenance?.occurredAt || !validPhoneActivity(call,call.phoneActivity))
      throw Error('Call changed');
    if (call.journalCard !== undefined) {
      const card = parseJournalCard(call.journalCard);
      if (!card) throw Error('Could not verify review');
      if (card.status === 'checking') return checking;
      const pending = card.items.filter(item=>isCount(item.kind));
      if (pending.length && card.status==='review')
        return {id,at,title:'Review call updates',detail:'Check activity and other items together'};
      if (call.phoneActivity.status==='saved' || (card.status==='saved' && pending.length))
        return {id,at,title:'Phone recap',detail:'View saved activity'};
      return null;
    }
    const drafts = await phoneActivityDrafts(call);
    const pending: string[] = [];
    for (const {steps,exercise} of drafts) {
      if (steps) {
        assertGeneration(generation);
        reading ??= accountData<StepReading>({action:'clock_steps_get',day},signal);
        const row = await reading;
        if (!validStepReading(row,day)) throw Error('Missing step reading');
        if (row.requestId !== steps.requestId) pending.push(steps.count === null ? 'Check step count' : count(steps.count,'steps'));
      }
      if (exercise) {
        const rows = await workouts;
        const key = await exerciseReceiptId(exercise.requestId);
        if (rows.length >= 100) throw Error('Partial log');
        if (!rows.some(e => e.id === key)) pending.push(count(exercise.reps,exercise.activity));
      }
    }
    if (pending.length) return {id,at,detail:pending.join(' · '),
      title:Date.now() < at + PHONE_SETTLE_MS ? 'Checking · heard on call' : 'Review before saving'};
    if (call.phoneActivity.status === 'saved')
      return {id,at,title:'Phone recap',detail:call.phoneActivity.stepsAdded
        ? '+'+count(call.phoneActivity.stepsAdded,'steps')+' recorded' : 'Check saved activity'};
    if (!drafts.length && mentionsUnresolvedWorkout(call))
      return Date.now() < at + PHONE_SETTLE_MS ? checking
        : {id,at,title:'Review workout call',detail:'Open the recap to check unverified counts'};
    return null;
  }));
  return calls.filter((call): call is CallLink => !!call);
}

async function dayWorkouts(start: number, end: number, signal: AbortSignal) {
  const {entries} = await accountData<{entries:unknown[]}>({action:'exercise_list',start:new Date(start).toISOString(),
    end:new Date(end).toISOString(),limit:100},signal);
  if (!Array.isArray(entries)) throw Error('Workouts unavailable');
  const rows = entries.map(parseExerciseEntry);
  if (rows.some(e => !e) || new Set(rows.map(e => e?.id)).size !== rows.length) throw Error('Incomplete workout');
  return rows.filter((e): e is ExerciseEntry => !!e && e.at >= start && e.at < end).sort((a,b)=>b.at-a.at);
}

function ActivityDay({day,today,generation}: {day:string;today:string;generation:number}) {
  const [workouts,setWorkouts] = useState<ExerciseEntry[] | null>();
  const [calls,setCalls] = useState<CallLink[] | null>();
  const [version,setVersion] = useState(0);
  const reload = useCallback(()=>setVersion(n=>n+1),[]);
  useVisibleStepsRefresh(reload,true,'today');
  useDataChanged(['exercise','diary','call-review'],reload);
  useEffect(()=>{
    if (today !== day) return;
    const timer = window.setTimeout(()=>{
      if (document.visibilityState === 'visible' && navigator.onLine) reload();
    },15000);
    return ()=>clearTimeout(timer);
  },[day,today,reload]);
  useEffect(()=>{
    const controller = new AbortController();
    const {signal} = controller;
    const current = () => !signal.aborted && generation === sessionSnapshot().generation;
    if (!current()) return;
    const start = nutritionDayStart(day), end = nutritionDayStart(addDays(day,1));
    const entries = dayWorkouts(start,end,signal);
    void entries.then(rows=>{if(current()) setWorkouts(rows);}).catch(()=>{if(current()) setWorkouts(null);});
    void recentCalls(day,start,end,generation,signal,entries)
      .then(rows=>{if(current()) setCalls(rows);}).catch(()=>{if(current()) setCalls(null);});
    return ()=>controller.abort();
  },[day,generation,version]);
  const row = (entry:ExerciseEntry) => <div className="nx-workout-line" key={entry.id}>
    <CheckCircle2 size={16} aria-hidden="true"/>
    <strong>{entry.items.length ? entry.items.map(i=>formatExerciseItem({...i,activity:name(i.activity)})).join(' · ') : entry.description}</strong>
    <time dateTime={entry.performedAt}>{clock.format(entry.at)}</time>
  </div>;
  return <section className="cc-card nx-fitness-activity" aria-label="Workouts and phone activity">
    <div className="cc-heading-row">
      <h3 className="cc-card-title">Workouts · {day === today ? 'Today' : stepsDayLabel(day)}</h3>
      <button type="button" className="cc-text-button" aria-label="Refresh workouts and phone activity" onClick={reload}>
        <RefreshCw size={15} aria-hidden="true"/></button>
    </div>
    {calls?.map(call=><button type="button" key={call.id} className="nx-workout-call"
      onClick={()=>{if(sessionSnapshot().generation === generation) openPhoneResult('phone-'+call.id);}}>
      <Phone size={17} aria-hidden="true"/><span><strong>{call.title}</strong><small>{call.detail}</small>
      <small>Phone call · {clock.format(call.at)} CT</small></span><ChevronRight size={18} aria-hidden="true"/>
    </button>)}
    {workouts?.length ? <>
      <small>Saved workouts · CT</small>
      {workouts.slice(0,3).map(row)}
      {workouts.length>3 && <details><summary>Show {workouts.length-3} more</summary>{workouts.slice(3).map(row)}</details>}
      {workouts.length===100 && <small>Showing up to 100 workouts.</small>}
    </> : workouts && <small>No workouts saved for this day.</small>}
    {(calls === undefined || workouts === undefined) && <small role="status">Checking activity…</small>}
    {(calls === null || workouts === null) && <small role="alert">Couldn’t verify {calls === null && workouts === null
      ? 'activity' : calls === null ? 'phone activity' : 'workouts'}. <button type="button" className="cc-text-button" onClick={reload}>Retry</button></small>}
  </section>;
}

export function FitnessActivity({day,today}: {day:string;today:string}) {
  const {identity,generation} = useSyncExternalStore(subscribeSession,sessionSnapshot);
  return identity ? <ActivityDay key={generation+':'+day} day={day} today={today} generation={generation}/> : null;
}
