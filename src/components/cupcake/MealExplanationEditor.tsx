import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, Loader2, PencilLine, Sparkles } from 'lucide-react';
import type { FoodMeal } from './DashboardView';
import { accountData, AccountRequestError, assertGeneration, invalidateNutritionReads, sessionSnapshot } from './accountSession';
import { aiSharing } from './accountMode';
import { personalStorage } from './personalStorage';
import { RepeatOrderReview } from './RepeatOrderReview';
import { repeatOrderIntent } from './repeatOrder';
import { nutritionDay } from './nutritionModel';
import { MealPhotoDetails } from './MealPhotoDetails';
import { MealPortionReview } from './MealPortionReview';
import { completePortions, isPortionDraft, samePortionItems, validPortionRows,
  matchesPortions, type PortionChoice, type PortionDraft, type Proposal, type Result, type Change } from './mealPortionReviewModel';
import { samePhotoMeal } from './photoClarification';
import './meal-explanation.css';

// A pending save must be checked against the food log before another write.
// The empty string means a receipt has not yet reached this client.
type Job = { requestId:string; note:string; revision:string; verifyRevision?:string;
  selection?:PortionDraft[]; portions?:PortionChoice[] };
const MAX_POLLS = 20;
const portionFields = (job:Job) => job.portions ? {portions:job.portions} : {};
const labels = [['calories','Calories','kcal'],['protein_g','Protein','g'],['carbs_g','Carbs','g'],['fat_g','Fat','g']] as const;
const amount = (value:number|null|undefined,unit:string) => value==null ? 'Unknown' : `${Number(value.toFixed(1)).toLocaleString()} ${unit}`;
const includedInPlate = (change:Change) => change.fraction===0 && change.includedInBundle===true;
const fraction = (value:number) => value===0 ? 'Skipped' : value===1 ? 'All of it' : `${Math.round(value*100)}% of original`;
const message = (cause:unknown) => cause instanceof AccountRequestError && /budget/.test(cause.code)
  ? 'Meal recalculation is outside your current AI allowance. Your saved meal is unchanged.'
  : cause instanceof AccountRequestError && cause.code==='meal_adjustment_invalid_portions'
  ? 'Check the portions you selected. Your saved meal is unchanged.'
  : cause instanceof AccountRequestError && (cause.code==='meal_adjustment_source_changed'||cause.code==='meal_adjustment_request_conflict')
  ? 'This meal changed since the preview. Close this note and reopen the meal for the latest totals.'
  : cause instanceof AccountRequestError && cause.code==='meal_adjustment_not_saved'
  ? 'The saved meal still has its original totals. Try saving this preview again.'
  : cause instanceof AccountRequestError && cause.code==='account_action_not_ready'
  ? 'Meal notes are not available on the server yet. Your saved meal is unchanged.'
  : 'Couldn’t confirm the result. Check the same request before trying a different explanation.';

export function MealExplanationEditor({meal,locked,onLock,onSaved,onBack,onPause,onBusy,direct=false}: {
  meal:FoodMeal;locked:boolean;onLock?:(value:boolean)=>void;onSaved:(meal:FoodMeal,notice?:string)=>void;
  onBack?:()=>void; onPause?:()=>void; direct?:boolean; onBusy?:(value:boolean)=>void;
}) {
  const capability=meal.adjustment;
  const noteId=useId();
  const [generation]=useState(()=>sessionSnapshot().generation);
  const [storage]=useState(()=>personalStorage('sessionStorage'));
  const key='meal-explanation-'+meal.id;
  const [restored]=useState(()=>{
    try {
      const value=JSON.parse(storage.getItem(key)||'null');
      if(value && typeof value.note==='string' && value.note.length<=1000 &&
          (!value.job || typeof value.job.requestId==='string' && /^[a-f0-9-]{36}$/i.test(value.job.requestId) &&
           typeof value.job.note==='string' && value.job.note.length<=1000 && typeof value.job.revision==='string' &&
           (value.job.selection===undefined || isPortionDraft(value.job.selection)) &&
           (value.job.portions===undefined || completePortions(value.job.portions)) &&
           (value.job.verifyRevision===undefined || typeof value.job.verifyRevision==='string'))) {
        // A pre-upgrade draft can use the compact review, except after a
        // write where we must verify precisely the original preview.
        if(value.job?.portions && value.job.verifyRevision===undefined)
          value.job={...value.job,selection:value.job.portions,portions:undefined};
        return value as {note:string;job?:Job;paused?:boolean};
      }
    } catch { /* A fresh draft remains available when a saved draft cannot be read. */ }
    return null;
  });
  // A pending review from another tab or phone is only an invitation.
  // Never accept save/verification state from it or send the note again.
  const [dismissed,setDismissed]=useState(false);
  const remote=capability?.pendingReview;
  const offered:Job|null=!restored && !dismissed && meal.source==='account-photo-estimate' &&
    remote && remote.revision===capability?.revision && typeof remote.requestId==='string' &&
    /^[a-f0-9-]{36}$/i.test(remote.requestId) && typeof remote.note==='string' &&
    remote.note.trim() && remote.note.length<=1000
    ? {requestId:remote.requestId,revision:remote.revision,note:remote.note} : null;
  // Inside a quick question the editor opens in place.
  const [open,setOpen]=useState(!!onBack || !!restored && restored.paused!==true);
  const [note,setNote]=useState(restored?.note??(onBack && offered ? offered.note : capability?.note)??'');
  const [job,setJob]=useState<Job|null>(restored?.job??(onBack ? offered : null));
  const [result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [checking,setChecking]=useState(false),[checks,setChecks]=useState(0),[failures,setFailures]=useState(0);
  const [saved,setSaved]=useState(false),[missing,setMissing]=useState(false);
  const [followup,setFollowup]=useState<{question:string; previous:string}|null>(null);
  const alive=useRef(true),sending=useRef(false),timer=useRef<ReturnType<typeof setTimeout>>();
  const textarea=useRef<HTMLTextAreaElement>(null),review=useRef<HTMLHeadingElement>(null);
  const active=()=>{assertGeneration(generation);if(!alive.current)throw new DOMException('Meal closed','AbortError');};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;clearTimeout(timer.current);};},[]);
  useLayoutEffect(()=>{onLock?.(open||!!job);return()=>onLock?.(false);},[open,job,onLock]);
  useEffect(()=>{onBusy?.(busy);},[busy,onBusy]);
  useEffect(()=>{if(!open&&!job)setNote(capability?.note||'');},[capability?.note,open,job]);
  useEffect(()=>{if(open&&!job&&!direct)textarea.current?.focus();},[open,job,direct]);
  const store=(text:string,pending:Job|null)=>{active();storage.setItem(key,JSON.stringify({note:text,...(pending?{job:pending}:{})}));};
  function updateDraft(text:string) {
    setNote(text);setSaved(false);
    try { store(text,null);setError(''); } catch { setError('This browser could not keep your draft.'); }
  }
  const accept=(value:Result,pending:Job)=>{
    active();
    if(value.request?.request_id!==pending.requestId || !['queued','running','completed','failed','uncertain'].includes(value.request.status)
        || value.request.status==='completed' && (!value.proposal || value.proposal.mealId!==meal.id || value.proposal.sourceRevision!==pending.revision))
      throw Error('Incomplete preview');
    if(value.request.status==='completed' && value.proposal) {
      if(pending.portions ? meal.source!=='account-photo-estimate' || !matchesPortions(value.proposal,pending.portions) : value.proposal.portionOnly)
        throw Error('Incomplete portion preview');
    }
    setResult(value);setError('');setMissing(false);setFailures(0);
  };
  // A status read never resends the answer or applies a preview. Let the
  // user leave during a slow read without unlocking a write in progress.
  async function check(pending:Job,manual=false) {
    if(sending.current)return;
    sending.current=true;setChecking(true);
    if(manual){setChecks(0);setFailures(0);setError('');}
    else setChecks(count=>count+1);
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    try{
      active();
      accept(await accountData<Result>({action:'food_adjustment_status',request_id:pending.requestId,...portionFields(pending)},controller.signal),pending);
    }catch(cause){
      if(alive.current&&sessionSnapshot().generation===generation){
        const absent=pending.verifyRevision===undefined && cause instanceof AccountRequestError &&
          cause.code==='meal_adjustment_not_found';
        setMissing(absent);
        if(absent)setError('Cupcake found no preview. Send the same explanation again or edit your note.');
        else if(manual||failures>=2||cause instanceof AccountRequestError)
          setError(pending.verifyRevision!==undefined
            ? 'The preview is unavailable. Check the saved meal without sending your answer again.'
            : message(cause));
        else setFailures(count=>count+1);
      }
    }
    finally{clearTimeout(timeout);sending.current=false;if(alive.current)setChecking(false);}
  }
  const pending=result?.request.status==='queued'||result?.request.status==='running';
  const autoCheck=open&&!!job&&!busy&&!checking&&!error&&checks<MAX_POLLS&&(!result||pending);
  useEffect(()=>{
    if(!autoCheck||!job)return;
    const delay=failures ? 2000*failures : result ? 2500 : 0;
    timer.current=setTimeout(()=>void check(job),delay);
    return()=>clearTimeout(timer.current);
    // A check is scoped to this meal, account generation and durable request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[autoCheck,job,result,failures]);
  useEffect(()=>{
    const heading=review.current;
    if(result?.request.status!=='completed' || !heading)return;
    const dialog=heading.closest<HTMLElement>('.cc-meal-dialog');
    const editor=heading.closest<HTMLElement>('[data-portions]');
    if(dialog && editor) {
      // Reopened estimates sit below the original photo and its time stamp.
      // Bring the answer and amount controls up under the sticky header.
      heading.focus({preventScroll:true});
      const head=dialog.querySelector('.cc-meal-dialog-head');
      if(head) {
        const top=dialog.getBoundingClientRect().top+head.getBoundingClientRect().height+6;
        dialog.scrollTop+=editor.getBoundingClientRect().top-top;
      }
    }else heading.focus();
  },[result]);
  // The original AI request stays fixed. Only a read computes these totals.
  // Save the selection first so a reload can resume the exact same review.
  function selectPortions(selection:PortionDraft[]) {
    if(!job || sending.current || job.verifyRevision!==undefined)return;
    const next:Job={...job, selection, portions:undefined};
    try {
      store(note,next);setJob(next);setError('');
      if(job.portions) {
        setChecks(0);setFailures(0);setResult(null);
      }
    } catch { setError('This browser could not keep your selection.'); }
  }
  async function preview(resend=false) {
    if(sending.current||!capability)return;
    // A declined sharing prompt creates no request. Keep the editable note.
    active();
    if(aiSharing&&!aiSharing.check('meals')){
      setError('Your answer is here. Allow meal analysis, then try again.');
      return;
    }
    sending.current=true;setBusy(true);setError('');setSaved(false);setMissing(false);
    setChecks(0);setFailures(0);
    try{
      active();
      const pending:Job=resend&&job?{requestId:job.requestId,note:job.note,revision:job.revision}
        :{requestId:crypto.randomUUID(),note:note.trim(),revision:capability.revision};
      store(note,pending);setJob(pending);setResult(null);
      try {
        accept(await accountData<Result>({action:'food_adjustment_preview',request_id:pending.requestId,mealId:meal.id,note:pending.note,expectedRevision:pending.revision}),pending);
      } catch(cause) {
        active();
        if(cause instanceof AccountRequestError)throw cause;
        // The server may already have the answer. Look up this exact ID.
        setFailures(1);
      }
    } catch(cause){if(alive.current&&sessionSnapshot().generation===generation)setError(message(cause));}
    finally{sending.current=false;if(alive.current)setBusy(false);}
  }
  async function readSavedMeal() {
    active();
    // A food_get already in flight may have started before this change.
    invalidateNutritionReads();
    const {meal:current}=await accountData<{meal:FoodMeal}>({action:'food_get',mealId:meal.id});
    active();
    return current;
  }
  // An expired preview cannot prove whether an interrupted write landed.
  // Leave verification mode only after reading the actual owned meal.
  async function showSavedMeal() {
    if(sending.current || job?.verifyRevision===undefined || meal.source!=='account-photo-estimate')return;
    sending.current=true;setBusy(true);
    try {
      const latest=await readSavedMeal();
      active();
      if(!samePhotoMeal(meal,latest) || !latest.adjustment?.revision)throw Error('Invalid readback');
      storage.removeItem(key);
      setDismissed(true);setOpen(false);setSaved(false);setJob(null);setResult(null);setError('');
      setFollowup(null);setNote(latest.adjustment.note||'');
      onSaved(latest,'Showing the latest saved meal.');
    } catch {
      if(alive.current&&sessionSnapshot().generation===generation)
        setError('Couldn’t load the saved meal. Your previous request is still here.');
    } finally {sending.current=false;if(alive.current)setBusy(false);}
  }
  async function applyPhoto(pending:Job, preview:Proposal) {
    let revision=pending.verifyRevision;
    if(revision===undefined) {
      const checking={...pending,verifyRevision:''};
      store(note,checking);setJob(checking);
      try {
        const receipt=await accountData<{meal:FoodMeal}>({action:'food_adjustment_apply',mealId:meal.id,request_id:pending.requestId,...portionFields(pending)});
        active();
        if(!samePhotoMeal(meal,receipt.meal) || !receipt.meal.adjustment?.revision)
          throw new AccountRequestError('Invalid meal receipt','meal_adjustment_source_changed');
        revision=receipt.meal.adjustment.revision;
        const withReceipt={...pending,verifyRevision:revision};
        store(note,withReceipt);setJob(withReceipt);
      } catch (cause) {
        // A dropped response is ambiguous. Read back the original meal, never resend it here.
        active();
        if(cause instanceof AccountRequestError && cause.code==='meal_adjustment_invalid_portions') {
          store(note,pending);setJob(pending);
          throw cause;
        }
        if(cause instanceof AccountRequestError && ['meal_adjustment_source_changed','meal_adjustment_request_conflict'].includes(cause.code))throw cause;
      }
    }
    const current=await readSavedMeal();
    if(!samePhotoMeal(meal,current)||!current.adjustment?.revision) throw Error('Invalid meal readback');
    if(current.adjustment.revision===pending.revision) {
      if(!revision) {
        const retry={...pending,verifyRevision:undefined};
        store(note,retry);setJob(retry);
        throw new AccountRequestError('No change yet','meal_adjustment_not_saved');
      }
      throw Error('Waiting for saved revision');
    }
    if((revision && current.adjustment.revision!==revision) || !current.adjustment.adjusted ||
        current.adjustment.note!==pending.note || current.adjustment.summary!==preview.summary ||
        pending.portions && !samePortionItems(preview.items,current.items) ||
        !preview.total || !current.total || !Object.entries(preview.total).every(([k,v])=>current.total?.[k]===v)) {
      throw new AccountRequestError('Meal changed','meal_adjustment_source_changed');
    }
    return current;
  }
  async function save(restore=false, portions?:PortionChoice[], estimate?:Proposal) {
    if(sending.current||!capability||!restore&&!job)return;
    sending.current=true;setBusy(true);setError('');
    try{
      active();
      let confirmed:FoodMeal;
      if(!restore && meal.source==='account-photo-estimate' && job && proposal) {
        if(portions && (!estimate || !matchesPortions(estimate,portions) || estimate.mealId!==meal.id ||
          estimate.sourceRevision!==job.revision))throw Error('Incomplete selection');
        confirmed=await applyPhoto(portions?{...job,portions}:job,estimate??proposal);active();
      } else {
        const value=await accountData<{meal:FoodMeal}>(restore?{action:'food_adjustment_restore',mealId:meal.id,expectedRevision:capability.revision}
          :{action:'food_adjustment_apply',mealId:meal.id,request_id:job!.requestId});active();
        if(value.meal?.id!==meal.id)throw Error('Wrong meal');
        confirmed=await readSavedMeal();active();
        if(confirmed?.id!==meal.id || !confirmed.adjustment || confirmed.adjustment.revision!==value.meal.adjustment?.revision ||
            (restore?confirmed.adjustment.adjusted:confirmed.adjustment.note!==job!.note))throw Error('Save unconfirmed');
      }
      storage.removeItem(key);setDismissed(true);setJob(null);setResult(null);setOpen(false);setNote(confirmed.adjustment?.note||'');setSaved(true);setFollowup(null);onSaved(confirmed);
    }catch(cause){if(alive.current&&sessionSnapshot().generation===generation)setError(message(cause));}
    finally{sending.current=false;if(alive.current)setBusy(false);}
  }
  function edit(){
    active();
    setFollowup(proposal?.needsClarification && !proposal.portionReview && job
      ? {question:proposal.clarification || 'What else should Cupcake know about this meal?',previous:job.note}
      : null);
    setJob(null);setResult(null);setMissing(false);updateDraft(note);
  }
  function pause(pending:Job){
    active();
    try{storage.setItem(key,JSON.stringify({note,job:pending,paused:true}));}
    catch{setError('Couldn’t keep this request in this tab. Leave it open to finish.');return;}
    setOpen(false);onPause?.();
  }
  function cancel(){active();storage.removeItem(key);setDismissed(true);setOpen(false);setJob(null);setResult(null);setError('');setFollowup(null);setNote(capability?.note||'');onBack?.();}
  if(!capability?.editable)return null;
  const proposal=result?.request.status==='completed'?result.proposal:null;
  const portionRows=proposal?.needsClarification && meal.source==='account-photo-estimate' &&
    validPortionRows(proposal.portionReview) ? proposal.portionReview : null;
  const additions=proposal?.items?.filter(item=>!proposal.changes?.some(change=>change.id===item.id));
  const plateEstimate=additions?.length===1 && proposal?.changes?.some(includedInPlate);
  const terminal=result?.request.status==='failed'||result?.request.status==='uncertain';
  const verificationOnly=job?.verifyRevision!==undefined && meal.source==='account-photo-estimate';
  const invalidReply=!verificationOnly && terminal && result?.request.error==='invalid_reply';
  const paused=checks>=MAX_POLLS;
  const photoDetails=!!onBack && meal.source==='account-photo-estimate' && meal.total?.calories==null;
  return <section className="cc-meal-explanation" data-direct={direct||undefined} data-portions={portionRows || proposal?.portionOnly ? true : undefined} aria-label="What you actually ate">
    {!onBack && open && <div className="cc-meal-explanation-heading"><PencilLine size={18} aria-hidden="true"/><h4>What I actually ate</h4></div>}
    {!open ? <>
      {capability.note && capability.note !== capability.summary && <p className="cc-meal-explanation-note">{capability.note}</p>}
      <div className="cc-meal-explanation-actions"><button type="button" className="cc-secondary" disabled={locked||busy} onClick={()=>{
        if(!job && offered){setJob(offered);setNote(offered.note);setDismissed(true);}
        setSaved(false);setOpen(true);setChecks(0);
      }}>{job||offered?'Review pending estimate':capability.note?'Update meal note':'Add a meal note'}</button>
      {capability.adjusted&&!job&&!offered&&<button type="button" className="cc-text-button" disabled={busy||locked} onClick={()=>void save(true)}>Restore original plate</button>}</div>
      {saved&&<p role="status" className="cc-meal-explanation-saved"><Check size={16} aria-hidden="true"/>Meal updated. Food and Today use these totals.</p>}
    </>:<>
      {!job && !busy && !note && !capability.adjusted && meal.source==='manual-entry' &&
        meal.total?.calories==null && meal.nutritionEstimateStatus!=='pending' && meal.consumedAt && meal.description &&
        repeatOrderIntent(meal.description) && <RepeatOrderReview text={meal.description} day={nutritionDay(meal.consumedAt)}
          generation={generation} savedId={meal.id} choose={item=>{
            const value='Replace the original placeholder with just these items I ate. '+item.description;
            setNote(value); setSaved(false);
            try { store(value,null); } catch { setError('This browser could not keep your draft.'); }
            textarea.current?.focus();
          }}/>}
      {!job ? <>
      <label htmlFor={noteId}>{followup ? followup.question : (direct || photoDetails && !meal.photoClarification) ? 'Your answer' : 'Tell Cupcake what changed'}</label>
      <textarea id={noteId} ref={textarea} rows={direct?2:3} maxLength={1000} value={note} disabled={busy}
        placeholder={direct ? "Add the filling or portion…" : onBack ? "What was in it? How much did you eat?" : "I ate all the chicken and vegetables, but none of the rice. I also had another piece of chicken."}
        aria-describedby={noteId+'-hint'} onChange={event=>updateDraft(event.target.value)}/>
      {photoDetails&&!busy&&<MealPhotoDetails note={note} onChange={text=>{
        updateDraft(text);
        requestAnimationFrame(()=>{if(textarea.current)textarea.current.scrollTop=textarea.current.scrollHeight;});
      }}/>}
      <p id={noteId+'-hint'} className="cc-muted cc-small">{direct?'Preview before saving.':onBack?'Tap Recalculate meal to send your answer. You’ll review it before saving.':'You’ll preview the new estimate before saving.'}</p>
      <div className="cc-meal-explanation-actions"><button type="button" className="cc-primary" disabled={busy||!note.trim()||note.trim()===followup?.previous} onClick={()=>void preview()}><Sparkles size={16} aria-hidden="true"/>Recalculate meal</button><button type="button" className="cc-text-button" onClick={cancel}>Cancel</button></div>
      </> : <>
        <p className="cc-meal-explanation-note"><strong>{onBack?'Your answer':'Your note'}</strong>{job.note}</p>
        {!proposal&&<>
          {!error&&<div role="status" className="cc-meal-progress">
            {(checking||busy||autoCheck)&&<Loader2 size={18} aria-hidden="true"/>}
            <p>{busy?'Sending your answer…'
              :verificationOnly&&terminal?'Preview unavailable. Open the saved meal to see the latest total.'
              :job.portions?'Checking your selected portions…'
              :invalidReply?'Answer received. Cupcake couldn’t use the estimate. Your saved meal is unchanged.'
              :terminal?'Cupcake couldn’t confirm an estimate. Your saved meal is unchanged.'
              :paused?'This is taking longer than usual. Check the same request now or reopen this meal later.'
              :failures?'Checking whether Cupcake received your answer…'
              :pending?'Answer received. Cupcake is recalculating your meal…'
              :'Checking your saved request…'}</p>
          </div>}
          {invalidReply&&<p className="cc-muted cc-small">A new estimate uses your AI allowance. Your answer stays the same.</p>}
          {!job.portions&&!terminal&&!error&&!paused&&<p className="cc-muted cc-small">You’ll review the estimate before saving. You can reopen this meal in this tab.</p>}
          <div className="cc-meal-explanation-actions">
            {verificationOnly && !checking && (error||terminal||paused) &&
              <button type="button" className="cc-primary" disabled={busy} onClick={()=>void showSavedMeal()}>Show saved meal</button>}
            {!verificationOnly&&!busy&&!checking&&(invalidReply
              ? <button type="button" className="cc-primary" onClick={()=>void preview()}>Try a new estimate</button>
              : !terminal&&!autoCheck&&<button type="button" className="cc-secondary" onClick={()=>void (missing?preview(true):check(job,true))}>{missing?'Send same explanation':onBack?'Check request status':'Check estimate'}</button>)}
            {!verificationOnly&&!busy&&!checking&&(missing||terminal)&&<button type="button" className="cc-text-button" onClick={edit}>Edit explanation</button>}
            {error&&job.portions&&job.verifyRevision===undefined&&!checking&&<button type="button" className="cc-secondary"
              onClick={()=>selectPortions(job.portions!)}>Change portions</button>}
            <button type="button" className="cc-text-button" disabled={busy} onClick={()=>pause(job)}>Review later</button>
          </div>
        </>}
      </>}
      {proposal&&<div className="cc-meal-explanation-preview">
        <h5 ref={review} tabIndex={-1}>{portionRows?'Check your portions':proposal.needsClarification?'One detail to clarify':'Review your revised meal'}</h5>
        {portionRows && job ? <MealPortionReview key={job.requestId} rows={portionRows} selection={job.selection}
          generation={generation} requestId={job.requestId} revision={job.revision} meal={meal}
          onChange={selectPortions} busy={busy||checking} verifying={job.verifyRevision!==undefined}
          onSave={(portions,estimate)=>void save(false,portions,estimate)} onEdit={edit} onCancel={cancel}/>
          : <p>{proposal.needsClarification?proposal.clarification:proposal.summary}</p>}
        {!proposal.needsClarification&&<>
          <table><caption>Estimated nutrition · {job?.verifyRevision!==undefined?'save unconfirmed':'not saved yet'}{proposal.totalIsPartial?' · partial':''}</caption><thead><tr><th scope="col">Nutrient</th><th scope="col">Saved</th><th scope="col">Revised</th></tr></thead>
            <tbody>{labels.filter(([key])=>!proposal.portionOnly || key==='calories' || meal.total?.[key]!=null || proposal.total?.[key]!=null).map(([key,label,unit])=><tr key={key}><th scope="row">{label}</th><td>{amount(meal.total?.[key],unit)}</td><td>{amount(proposal.total?.[key],unit)}</td></tr>)}</tbody></table>
          <ul className="cc-meal-explanation-items">{proposal.changes?.map(change=><li key={change.id}><span>{change.name}</span><strong>{includedInPlate(change)?'Included in plate':fraction(change.fraction)}</strong>{!proposal.portionOnly && change.reason&&<small>{change.reason}</small>}</li>)}
            {additions?.map(item=><li key={item.id}><span>{item.name}</span><strong>{plateEstimate?'Plate estimate':'Added · estimate'}</strong><small>{item.portionAssumption}</small></li>)}</ul>
        </>}
        {!portionRows&&<div className="cc-meal-explanation-actions">{!proposal.needsClarification&&<button type="button" className="cc-primary" disabled={busy} onClick={()=>void save()}>{job?.verifyRevision!==undefined ? (busy?'Checking…':'Check saved meal') : (busy?'Saving…':'Save revised meal')}</button>}
          {job?.portions && job.verifyRevision===undefined && <button type="button" className="cc-secondary"
            disabled={busy} onClick={()=>selectPortions(job.portions!)}>Change portions</button>}
          {job?.verifyRevision===undefined&&<button type="button" className="cc-secondary" disabled={busy} onClick={edit}>{photoDetails&&proposal.needsClarification&&!portionRows?'Answer question':'Edit explanation'}</button>}
          <button type="button" className="cc-text-button" disabled={busy} onClick={cancel}>{job?.verifyRevision!==undefined?'Close preview':'Discard preview'}</button></div>}
      </div>}
    </>}
    {error && verificationOnly && proposal &&
      <button type="button" className="cc-secondary" disabled={busy} onClick={()=>void showSavedMeal()}>Show saved meal</button>}
    {error&&<p role="alert" className="cc-error">{error}</p>}
  </section>;
}
