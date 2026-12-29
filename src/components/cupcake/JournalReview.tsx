import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ClipboardCheck } from 'lucide-react';
import { accountData, assertGeneration, invalidateAccountReads, sessionSnapshot } from './accountSession';
import type { Conversation } from './library';
import { currentOwnerCall, savedPhoneSets, validPhoneActivity } from './phoneActivityDrafts';
import { type Card, type Item, type Kind, isCount, journalLabels, limit, parseJournalCard, savedLabels } from './journalCard';
import { nutritionDay } from './nutritionModel';
import { useStepReading } from './useQuickSteps';
import { notifyDataChanged } from './dataChanges';
import './journal-review.css';

type Props = {call:Conversation; onChange:(doc:Conversation)=>void};
type Row = {kind:Kind; value:string; included:boolean; calories?:string};
const count = (n:number) => n.toLocaleString('en-US');
const invalidEnergy = (calories?:string) => !!calories && (!/^\d{1,5}$/.test(calories) || Number(calories)>20000);
const displayDay = (day:string) => new Date(day+'T12:00:00Z').toLocaleDateString('en-US',
  {weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const rowItem = ({kind,value,calories}:Row): Item|null => {
  if (!isCount(kind)) {
    const text = value.trim().replace(/\s+/g,' ');
    if (!text || Array.from(text).length > limit(kind) || invalidEnergy(calories)) return null;
    return kind==='meal' && calories ? {kind,text,calories:Number(calories)} : {kind,text};
  }
  return /^[1-9]\d{0,5}$/.test(value) && Number(value)<=limit(kind) ? {kind,quantity:Number(value)} : null;
};
function refreshViews(card:Card) {
  invalidateAccountReads(['list','fetch']);
  const kinds = card.items.map(item=>item.kind);
  const logged = card.loggedKinds || [];
  if (kinds.some(isCount) || kinds.includes('other') || logged.includes('workout')) notifyDataChanged('exercise');
  if (kinds.includes('meal') || logged.includes('meal')) notifyDataChanged('food');
  if ([...kinds,...logged].some(k=>k==='win' || k==='loss')) notifyDataChanged('outcome');
  notifyDataChanged('call-review');
}

function StepNote({at}:{at:string}) {
  const {entry} = useStepReading(nutritionDay(new Date(at)));
  return <small>{entry?.steps != null && count(entry.steps)+' recorded. '}Only include steps your devices missed.</small>;
}

function Summary({card,call}:{card:Card;call:Conversation}) {
  const status = call.phoneActivity;
  const automatic = (card.loggedKinds || []).map(k=>savedLabels[k]);
  if (status && status.status === 'saved' && validPhoneActivity(call,status)) {
    const values = [
      ...(status.stepsAdded ? ['+'+count(status.stepsAdded)+' steps'] : []),
      ...savedPhoneSets(status).map(i=>count(i.reps)+' '+i.activity),
    ];
    if (values.length && !card.items.some(i=>isCount(i.kind))) {
      if (automatic.includes('Activity')) automatic.splice(automatic.indexOf('Activity'),1);
      automatic.unshift(...values);
    }
  }
  return <>
    {!!automatic.length && <p className="cc-journal-saved"><CheckCircle2 aria-hidden="true" size={16}/>
      <span>Already logged · {automatic.join(' · ')}</span></p>}
    {card.mealEnergy?.status==='pending' && <p>Meal saved. Calories still need an estimate. Open the meal in Food to update it.</p>}
    {card.mealEnergy?.status==='known' && <p>Meal total · {count(card.mealEnergy.calories)} kcal</p>}
    {card.status==='saved' && card.items.length>0 && <div role="status">
      <strong>Saved from this call</strong>
      <ul>{card.items.map(item=><li key={item.kind}>
        {journalLabels[item.kind]} · {item.quantity ? count(item.quantity) : item.text}
      </li>)}</ul>
    </div>}
    {card.status==='saved' && !card.items.length && !automatic.length && <p role="status">Call review complete. Check your log for saved entries.</p>}
    {card.status==='dismissed' && <p role="status">You skipped the remaining items.</p>}
    {card.status==='expired' && <p role="status">This review is closed. Check your log before adding anything.</p>}
  </>;
}

function Review({call,card,onChange}:Props & {card:Card}) {
  const [generation] = useState(()=>sessionSnapshot().generation);
  const [rows,setRows] = useState<Row[]>(()=>card.items.map(i=>({
    kind:i.kind, calories:i.calories?.toString(), value:i.quantity?.toString() ?? i.text ?? '', included:i.kind!=='steps',
  })));
  const [error,setError] = useState<''|'retry'|'unverified'>('');
  const [busy,setBusy] = useState(false);
  const [skip,setSkip] = useState(false);
  const lock = useRef(false);
  const [polls,setPolls] = useState(0);

  // After a lost reply, read the signed receipt before offering another
  // explicit save. Never replay a mutation automatically.
  const reload = useCallback(async () => {
    if (lock.current) return;
    lock.current=true; setBusy(true);
    try {
      assertGeneration(generation);
      invalidateAccountReads(['fetch']);
      const {document} = await accountData<{document:Conversation}>({action:'fetch',id:call.id});
      const latest = parseJournalCard(document.journalCard);
      if (!latest || !currentOwnerCall(document) || document.id!==call.id ||
          document.provenance?.sourceObjectId!==call.provenance?.sourceObjectId ||
          document.sourceVersion!==call.sourceVersion) throw Error('Call changed');
      if (latest.status==='saved' || latest.status==='dismissed') refreshViews(latest);
      onChange(document);
      setError(latest.status==='review' && card.status==='review' && latest.revision===card.revision
        ? 'retry' : '');
      setPolls(p=>p+1);
    } catch { setError('unverified'); }
    finally { lock.current=false;setBusy(false); }
  },[generation,call,card,onChange]);
  useEffect(()=>{
    if (card.status!=='checking' || polls>=6 || error) return;
    const timer = window.setTimeout(()=>void reload(), 8000);
    return ()=>clearTimeout(timer);
  },[card.status,polls,error,reload]);
  const included=rows.filter(row=>row.included);
  const selected=included.map(rowItem).filter((i):i is Item=>!!i);
  const skipped=rows.length-included.length;
  function edit(kind:Kind, patch:Partial<Pick<Row,'included'|'value'|'calories'>>) {
    setRows(before=>before.map(row=>row.kind===kind?{...row,...patch}:row));
    setSkip(false);
  }
  async function submit(items:Item[]) {
    if (lock.current || card.status!=='review') return;
    lock.current=true; setBusy(true); setError('');
    try {
      assertGeneration(generation);
      const result = await accountData<{journalCard:unknown}>({action:'journal_card_save',
        documentId:call.id,revision:card.revision,confirmed:true,items});
      const saved = parseJournalCard(result.journalCard);
      if (!saved || saved.revision!==card.revision || saved.status!==(items.length?'saved':'dismissed')
          || saved.items.length!==items.length || !items.every(item=>saved.items.some(r=>
            r.kind===item.kind && r.quantity===item.quantity && r.text===item.text && r.calories===item.calories))) throw Error('Unverified receipt');
      refreshViews(saved);
      onChange({...call,journalCard:saved});
      lock.current=false; setBusy(false);
    } catch {
      lock.current=false;
      await reload();
    }
  }
  const unavailable=error==='unverified';
  return <section className="cc-journal" aria-label="Call updates">
    <Summary card={card} call={call}/>
    {card.status==='checking' && <p role="status">Checking what reached your log…</p>}
    {card.status==='review' && <>
      <h4><ClipboardCheck aria-hidden="true" size={19}/>Review before saving</h4>
      {card.reviewDay && <p>Saving to <strong>{displayDay(card.reviewDay)}</strong></p>}
      <p>Edit anything I missed and uncheck what you want to skip.</p>
      {rows.map(row=>{
        const {kind,included,value}=row;
        const name=journalLabels[kind];
        const invalid=included && !rowItem(row);
        return <div className="cc-journal-row" data-included={included} key={kind}>
          <label><input type="checkbox" checked={included} disabled={busy || unavailable}
            onChange={e=>edit(kind,{included:e.target.checked})}/>{name}</label>
          {isCount(kind) ? <input type="text" inputMode="numeric" aria-label={name+' count'} autoComplete="off"
            aria-invalid={invalid} disabled={busy || !included || unavailable} value={value}
            onChange={e=>edit(kind,{value:e.target.value})} placeholder={kind==='steps'?'Steps':'Reps'}/>
          : <textarea rows={2} aria-label={name+' description'} aria-invalid={invalid && !invalidEnergy(row.calories)}
            disabled={busy || !included || unavailable} value={value} maxLength={limit(kind)} autoComplete="off"
            onChange={e=>edit(kind,{value:e.target.value})} placeholder={kind==='meal'?'Food and portion':'What happened?'}/>}
          {kind==='steps' && <StepNote at={call.provenance!.occurredAt!}/>}
          {kind==='other' && included && <small>Saves to Exercise without estimating calories.</small>}
          {kind==='meal' && included && <>
            <span>Calories (optional)</span>
            <input type="text" inputMode="numeric" aria-label="Meal calories" autoComplete="off"
              aria-invalid={invalidEnergy(row.calories)} disabled={busy || unavailable} placeholder="kcal"
              value={row.calories ?? ''} onChange={e=>edit(kind,{calories:e.target.value})}/>
            {!row.calories && <small>Leave blank to save the meal with calories pending.</small>}
          </>}
          {invalid && <small className="cc-journal-invalid">{invalidEnergy(row.calories)
            ? 'Enter 0 to 20,000 whole calories or leave blank.' : isCount(kind)
            ? 'Enter a whole number from 1 to '+count(limit(kind))+'.' : 'Add a description or skip this item.'}</small>}
        </div>;
      })}
      {!unavailable && (included.length ? <button className="cc-primary" type="button"
        disabled={busy || selected.length!==included.length} onClick={()=>void submit(selected)}>
        {busy?'Checking…':'Save '+included.length+(skipped?' · skip '+skipped:included.length===1?' item':' items')}
      </button> : skip ? <>
        <p>Skip all remaining items? This closes the review.</p>
        <button className="cc-secondary" type="button" disabled={busy} onClick={()=>void submit([])}>Confirm skip</button>
        <button type="button" className="cc-text-button" disabled={busy} onClick={()=>setSkip(false)}>Go back</button>
      </> : <button type="button" className="cc-secondary" disabled={busy} onClick={()=>setSkip(true)}>Skip all</button>)}
    </>}
    {error && <p role="alert">{unavailable ? 'Couldn’t verify this call. Check again before trying to save.'
      : 'Still awaiting review. Check your edits before saving again.'}</p>}
    {(unavailable || card.status==='checking') && <button type="button" className="cc-text-button" disabled={busy} onClick={()=>void reload()}>Check again</button>}
  </section>;
}

export default function JournalReview({call,onChange}:Props) {
  const card=parseJournalCard(call.journalCard);
  if (!card || !currentOwnerCall(call) || !Number.isFinite(Date.parse(call.provenance?.occurredAt || ''))) return <p role="alert">Couldn’t verify these updates. Reopen the call to check.</p>;
  return <Review key={card.revision+card.status} card={card} call={call} onChange={onChange}/>;
}
