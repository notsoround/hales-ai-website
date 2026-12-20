import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, ChevronRight, Mic, Pencil, X } from 'lucide-react';
import { AccountRequestError, assertGeneration, sessionSnapshot, subscribeSession } from '../accountSession';
import { AccountVoiceClient, type InterviewTurn, type VoiceSession } from '../accountVoice';
import { saveVerifiedIntake, type Intake } from '../useAccountIntake';
import { aiSharing } from '../accountMode';
import AccountLiveVoice from '../AccountLiveVoice';
import { guides, picture, type Answers } from './model';
import { ReadQuestion } from './ReadQuestion';
import { MeasurePicker } from './MeasurePicker';
import { useSetupSound } from './Sound';
import { answerInterview, editInterview, interviewChoices, interviewFields, interviewLabels, interviewQuestions,
  interviewValue, pendingWeightNumber, privateInterviewDetails, type InterviewField, type InterviewState } from './interview';
import { beginDialogue, hear, initialInterview, interviewPayload, verifiedDialogue, type Dialogue } from './interviewSession';
import './interview.css';

type Props = {
  profile: Intake; generation:number; onSaved:(value:Intake)=>void; onClose:()=>void;
};
type Mode='audio'|'manual'|'review';
const prompts: Partial<Record<InterviewField,string>> = {
  goal:'One thing you’d love to make easier', diet:'High protein, quick meals…', avoid:'Name specific foods or say none',
  age:'Age in years', height:'5 ft 11 in or 180 cm', weight:'160 lb or 72 kg', target:'155 lb or 70 kg',
  meals:'Breakfast and lunch', notes:'A detail about your routine',
};
function valueOf(s:InterviewState,f:InterviewField) {
  return interviewValue(s.answers,f) || (s.skipped.includes(f)?'Skipped':
    s.completed.includes(f)&&f==='avoid'?'Nothing to avoid':s.completed.includes(f)&&f==='diet'?'No preference':'Not answered');
}
function Measure({field,answers,submit}:{field:InterviewField;answers:Answers;submit:(text:string)=>void}) {
  const g=answers.guided;
  const [metric,setMetric]=useState(g?.units==='metric');
  const [picked,setPicked]=useState<number>();
  if(field!=='height'&&field!=='weight'&&field!=='target'&&field!=='age')return null;
  const saved=field==='age'?g?.age:field==='height'?g?.heightIn:field==='weight'?g?.weightLb:g?.targetWeightLb;
  const send=()=>{
    if(picked===undefined)return;
    submit(field==='age'?String(picked):field==='height'?
      (metric?Math.round(picked*2.54)+' cm':picked+' inches'):
      (metric?(picked*.45359237).toFixed(1)+' kg':picked.toFixed(1)+' lb'));
  };
  return <div className="iv-picker">
    <MeasurePicker kind={field} metric={metric} onMetric={setMetric} avatar={picture('roxy')} value={picked??saved} onChange={setPicked}/>
    {picked!==undefined&&<button type="button" className="cc-primary" onClick={send}>Use this {field==='target'?'target':field}</button>}
  </div>;
}
function Question({s,submit}:{s:InterviewState;submit:(text:string)=>InterviewState|undefined}) {
  const [text,setText]=useState('');
  const [editing,setEditing]=useState(false);
  const entry=useRef<HTMLFormElement>(null);
  const feedback=editing?undefined:s.clarify;
  useLayoutEffect(()=>{
    if(feedback)entry.current?.scrollIntoView({block:'nearest'});
  },[feedback,s.seen.length]);
  if(s.field==='review')return null;
  const field=s.field;
  const pending=field==='weight'||field==='target'?pendingWeightNumber(text,field):undefined;
  const send=(value:string)=>{
    const next=submit(value);
    setEditing(false);
    // Only the current question can retain a failed attempt, never a blocked private answer.
    setText(next?.clarify && next.field===field && !privateInterviewDetails(value)?value:'');
  };
  return <div className="iv-entry">
    <Measure key={field} field={field} answers={s.answers} submit={send}/>
    {interviewChoices[field]&&<div className="iv-chips">{interviewChoices[field]?.map(choice=>
      <button type="button" key={choice.label} onClick={()=>send(choice.text)}>{choice.label}</button>)}</div>}
    <form ref={entry} onSubmit={e=>{e.preventDefault();if(text.trim())send(text);}}>
      <label htmlFor="iv-input">Type or use your keyboard’s microphone</label>
      <div><input id="iv-input" value={text} type="text" enterKeyHint="next" autoComplete="off" maxLength={field==='notes'?500:300}
        aria-invalid={!!feedback} aria-describedby={feedback?'iv-feedback':undefined}
        placeholder={prompts[field]||'Your answer'} onChange={e=>{setEditing(true);setText(e.target.value);}}/>
        <button type="submit" className="cc-primary" disabled={!text.trim()}>Next</button></div>
      {feedback&&<p id="iv-feedback" className="iv-alert" role="status">{feedback}</p>}
      {pending!==undefined&&<div className="iv-actions" role="group" aria-label="Choose a weight unit">
        {['lb','kg'].map(unit=><button key={unit} type="button" className="cc-secondary"
          onClick={()=>send(pending+' '+unit)}>{pending} {unit}</button>)}
      </div>}
    </form>
    <div className="iv-actions">
      <button type="button" className="cc-text-button" onClick={()=>send('skip')}>{s.returnTo?'Keep previous answer':'Skip this question'}</button>
    </div>
  </div>;
}
function LiveAnswer({s}:{s:InterviewState}) {
  if(!s.last)return null;
  const h=s.last==='height'&&s.answers.guided?.heightIn;
  const number=h||s.last==='weight'||s.last==='target'||s.last==='age';
  return <div className="iv-reply" key={s.seen.length}>
    <div><small>{interviewLabels[s.last]} · Preview</small><strong>{valueOf(s,s.last)}</strong></div>
    {number&&<div className={'iv-ruler'+(h?' iv-tall':'')} aria-hidden="true">
      {h&&<img src={picture('roxy')} alt="" style={{height:(40+55*(h-24)/84)+'%'}}/>}</div>}
  </div>;
}

export function InterviewSetup({profile,generation,onSaved,onClose}:Props) {
  const [state,setState]=useState(()=>initialInterview(profile));
  const [short,setShort]=useState(state.field==='goal'&&!state.completed.length);
  const [mode,setMode]=useState<Mode>(state.field==='review'?'review':'audio');
  const [audio,setAudio]=useState<'idle'|'connecting'|'live'|'ending'>('idle');
  const [preview,setPreview]=useState<InterviewState>();
  const [source,setSource]=useState<string>();
  const [notice,setNotice]=useState('');
  const [saveError,setSaveError]=useState('');
  const [confirmClose,setConfirmClose]=useState(false);
  const [saving,setSaving]=useState(false);
  const [conflict,setConflict]=useState(false);
  const [retry,setRetry]=useState<'draft'|'complete'>();
  const [looking,setLooking]=useState(false);
  const [history,setHistory]=useState<VoiceSession[]>();
  const [repeat,setRepeat]=useState(0);
  const {play,toggleButton,touchButton}=useSetupSound(false);
  const dialog=useRef<HTMLDialogElement>(null),top=useRef<HTMLDivElement>(null);
  const active=useRef<Dialogue>(), stop=useRef<(()=>void)|null>(null);
  const steer=useRef<((field:string,repeat?:boolean)=>void)|null>(null);
  const working=useRef<InterviewState>(state);
  const fallback=useRef(false), dirty=useRef(false);
  const locked=useRef(false),lastSave=useRef<{id:string;payload:string}>();
  const life=useRef<AbortController>();
  const s=preview??state;
  const count=short?3:interviewFields.length;
  const lastQuick=short&&s.field==='style';
  const field=s.field;
  const current=()=>life.current&&!life.current.signal.aborted&&sessionSnapshot().generation===generation;
  const busy=audio!=='idle';
  const live=audio==='live';

  const back=()=>{
    if(locked.current)return;
    if(busy){fallback.current=true;stop.current?.();return;}
    if(confirmClose||!dirty.current)onClose();else setConfirmClose(true);
  };
  useLayoutEffect(()=>{
    const c=new AbortController();life.current=c;
    const el=dialog.current!, was=document.body.style.overflow;
    document.body.style.overflow='hidden'; el.showModal();
    const off=subscribeSession(()=>{if(sessionSnapshot().generation!==generation){c.abort();stop.current?.();el.close();}});
    return ()=>{c.abort();off();el.close();document.body.style.overflow=was;};
  },[generation]);
  useLayoutEffect(()=>{
    if(!busy)top.current?.scrollTo(0,0);
  },[mode,field,busy,confirmClose]);
  useEffect(()=>{
    if(!aiSharing)return;
    return aiSharing.subscribe(()=>{if(!aiSharing?.allowed('voice'))steer.current=null;});
  },[]);
  const update=(next:InterviewState)=>{
    working.current=next;setState(next);setPreview(undefined);setSaveError('');setConfirmClose(false);
  };
  const switchTo=(next:InterviewState,view:Mode)=>{
    update({...next,paused:false});setMode(next.field==='review'?'review':view);
  };
  function start(session:VoiceSession) {
    if(!current()||session.purpose!=='intake'||session.intakeStep!==working.current.field){
      stop.current?.();return;
    }
    fallback.current=false;setPreview(undefined);setNotice('');setHistory(undefined);
    active.current=beginDialogue(working.current,session.sessionId);
  }
  function caption(t:InterviewTurn) {
    const before=active.current;
    if(!current()||!before||fallback.current||(short&&before.state.field==='style')||before.sessionId!==t.sessionId)return;
    const next=hear(before,t);
    if(next===before)return;
    active.current=next;setPreview(next.state);
    const q=next.state.field;
    if(q==='review'||next.state.paused||(short&&q==='style')){stop.current?.();return;}
    if(t.role==='user'){
      // Vapi already answers each speech turn. A second model trigger here
      // races that response, including when a caption is only half a list.
      setNotice(next.missed>before.missed?'Check this answer at review.':'');
    }
  }
  function receive(call:VoiceSession,fromHistory=false) {
    if(!current()||(!fromHistory&&call.sessionId!==active.current?.sessionId))return;
    const base=working.current;
    const proof=verifiedDialogue(base,call,!fromHistory&&short);
    if(!proof)return;
    const changed=active.current&&JSON.stringify(active.current.state.answers)!==JSON.stringify(proof.state.answers);
    active.current=undefined;setHistory(undefined);
    dirty.current=true;setSource(call.sessionId);
    if(fromHistory||proof.state.field==='style')setShort(false);
    const manual=fallback.current;
    fallback.current=false;
    const next={...proof.state,paused:false};
    if(next.clarify && next.field!=='review'){
      next.needsReview=[...new Set([...(next.needsReview||[]),next.field])];
    }
    update(next);setMode(manual&&next.field!=='review'?'manual':'review');
    setNotice(changed||proof.missed?'Some speech didn’t match the live preview. Check the answers below.':
      (next.field==='review'||(short&&next.field==='style'))?'Interview finished. Check your answers before saving.':'Your microphone is off. Finish here or pick up where you left off.');
  }
  function tapping(){
    fallback.current=true;
    if(busy)return;
    fallback.current=false;
    if(active.current)setNotice('I couldn’t verify that conversation yet. Only earlier confirmed answers are shown. You can check recent interviews later.');
    active.current=undefined;switchTo(working.current,'manual');
  }
  // A cancelled permission prompt can settle without a voice receipt.
  // A verified end is delivered synchronously before this effect and takes priority.
  useEffect(()=>{
    if(audio!=='idle'||mode!=='audio'||!fallback.current)return;
    fallback.current=false;
    if(active.current)setNotice('No verified speech yet. Check recent interviews later or continue here.');
    active.current=undefined;
    setPreview(undefined);setMode('manual');
  },[audio,mode]);
  async function recent() {
    const client=new AccountVoiceClient();setLooking(true);setNotice('');
    try{
      const list=await client.list();
      if(!current())return;
      const matches=list.filter(r=>r.intakeStep===working.current.field&&r.purpose==='intake'&&r.result?.messages.some(m=>m.role==='user')).slice(0,3);
      setHistory(matches);
      if(!matches.length)setNotice('No finished interview found for this question yet. You can still use the form.');
    }catch{if(current())setNotice('Couldn’t check voice history. Your answers here are unchanged.');}
    finally{client.dispose();if(current())setLooking(false);}
  }
  function submit(text:string) {
    const prev=working.current;
    if(prev.field==='review'||locked.current||busy)return;
    if(prev.returnTo&&text==='skip'){changeMode('review');return;}
    const next=answerInterview(prev,{text,field:prev.field,turnId:crypto.randomUUID(),sessionId:'manual'});
    if(next===prev)return;
    dirty.current=true;setNotice('');
    if(!next.clarify)play(next.field==='review'?'milestone':'next');
    if(short&&next.field==='style'&&!prev.returnTo){
      setShort(false);switchTo(next,'review');return;
    }
    switchTo(next,next.paused||(prev.returnTo&&!next.clarify)?'review':'manual');
    return next;
  }
  function edit(f:InterviewField){
    setShort(false);setNotice('');switchTo(editInterview(state,f),'manual');
  }
  async function save(status:'draft'|'complete'){
    if(locked.current||busy||conflict||!current()||mode!=='review'||(status==='complete'&&!state.answers.goal))return;
    const answers=interviewPayload(state,status==='draft');
    const body={answers,expectedRevision:profile.revision,status,...(source?{voiceSessionId:source}:{})};
    const payload=JSON.stringify(body);
    if(lastSave.current?.payload!==payload)lastSave.current={id:crypto.randomUUID(),payload};
    const request={...body,requestId:lastSave.current.id};
    locked.current=true;setSaving(true);setSaveError('');
    const controller=new AbortController();
    const cancel=()=>controller.abort();
    const outer=life.current!.signal;
    outer.addEventListener('abort',cancel);
    const timer=setTimeout(cancel,15000);
    try{
      assertGeneration(generation);
      const saved=await saveVerifiedIntake(request,generation,controller.signal);
      if(!current())return;
      play('success');onSaved(saved);
    }catch(err){
      if(!current())return;
      if(err instanceof AccountRequestError&&err.code==='intake_changed'){
        setConflict(true);setSaveError('Your profile changed elsewhere. Close this and reopen setup to see the latest version.');
      }else if(err instanceof AccountRequestError&&err.code==='intake_invalid_answers'){
        setSaveError('Please check your answers. Try changing the last answer or clearing a repeated food.');
      }else{
        setRetry(status);setSaveError('I couldn’t verify the save. Retry the same answers or check Personal setup before starting again.');
      }
    }finally{
      clearTimeout(timer);outer.removeEventListener('abort',cancel);locked.current=false;
      if(current())setSaving(false);
    }
  }
  const resume=state.field!=='review';
  const coach=guides.find(([id])=>id===interviewPayload(state,false).guided?.avatar)!;
  const changeMode=(m:Mode)=>{
    if(mode==='review')setShort(false);
    setNotice('');setHistory(undefined);setRepeat(r=>r+1);
    const answer=working.current;
    if(answer.returnTo&&m==='review')switchTo({...answer,field:answer.returnTo,returnTo:undefined,clarify:undefined},m);
    else switchTo(answer,m);
  };
  const reviewButton=(f:InterviewField)=><button key={f} type="button" className="iv-edit" onClick={()=>edit(f)}>
    <span><small>{interviewLabels[f]}{state.needsReview?.includes(f) ? ' · Check answer' : ''}</small>{valueOf(state,f)}</span><Pencil size={16} aria-hidden/></button>;
  return createPortal(<dialog className="iv-modal cc-app" ref={dialog} aria-label="Cupcake interview"
    data-appearance="caribbean" onCancel={e=>{e.preventDefault();back();}}>
    <header>
      <button type="button" aria-label="Close interview" disabled={saving} onClick={back}><X size={21}/></button>
      <span>Cupcake · AI coach</span>
      {!busy&&<>{touchButton}{toggleButton}</>}
    </header>
    <div ref={top} className="iv-scroll">
      {confirmClose?<div className="iv-stack">
        <h2>Leave this setup?</h2>
        <p>You’ll lose unsaved changes. Your voice history is separate.</p>
        <button type="button" className="cc-primary" onClick={()=>setConfirmClose(false)}>Keep working</button>
        <button type="button" className="cc-text-button" onClick={onClose}>Leave without saving</button>
      </div>:<>
        <div className="iv-track" aria-hidden="true"><span style={{width:((mode==='review'&&!state.returnTo?1:Math.min(s.completed.length,count)/count)*100)+'%'}}/></div>
        <div className="iv-hero">
          <div aria-live="polite" aria-atomic="true" key={mode+'-'+field}>
            <small>{mode==='review'?'Review · Not saved yet':field==='review'||lastQuick?'Wrapping up':interviewLabels[field]+' · '+(interviewFields.indexOf(field)+1)+' of '+count}</small>
            <h2>{mode==='review'?'Did I get it right?':field!=='review'&&!lastQuick?interviewQuestions[field]:'Let’s check your answers.'}</h2>
            {mode==='audio'&&!busy&&<p>You talk, I’ll take notes. Say “skip,” “pause” or “done” anytime.</p>}
          </div>
          <img src={picture('roxy')} alt=""/>
        </div>
        {mode==='audio'&&s.clarify&&<p className="iv-alert" role="status">{s.clarify}</p>}
        {notice&&<p className="iv-note" role="status">{notice}</p>}
        {mode==='audio'&&<>
          {!busy&&field==='goal'&&!s.completed.length&&<div className="iv-length" role="group" aria-label="Interview length">
            <button type="button" aria-pressed={short} onClick={()=>setShort(true)}>Quick · 3 questions</button>
            <button type="button" aria-pressed={!short} onClick={()=>setShort(false)}>Full · Up to 14</button>
          </div>}
          {preview&&<LiveAnswer s={preview}/>}
          {!busy&&<p>{short?'We’ll cover your goal, food style and foods to avoid. You can add more after.':'Includes food, age, measurements and routine. You can pause and finish later.'} Keep medical and account details private.</p>}
          <AccountLiveVoice key={repeat} assistantName="Cupcake" active keepMediaOnHide={false} disabled={looking}
            embeddedInterview intakeInterview interviewStartField={state.field}
            onInterviewStart={start} onInterviewTurn={caption} onReviewIntake={call=>receive(call)}
            onInterviewGuideReady={fn=>{steer.current=fn;}} onStateChange={setAudio}
            onStopReady={fn=>{stop.current=fn;}} onExitInterview={tapping}/>
          {live&&field!=='review'&&<button type="button" className="cc-text-button" onClick={()=>steer.current?.(field,true)}>Repeat the question</button>}
          {!busy&&<div className="iv-stack">
            {active.current&&<button type="button" className="cc-secondary" onClick={tapping}>Continue without unverified speech</button>}
            <button type="button" className="cc-text-button" disabled={looking} onClick={()=>void recent()}>{looking?'Checking…':'Recover a previous interview'}</button>
            {history?.map(r=><button key={r.sessionId} type="button" className="cc-secondary" onClick={()=>receive(r,true)}>
              Review {r.createdAt?new Date(r.createdAt*1000).toLocaleString():'recent interview'}<ChevronRight size={16}/></button>)}
          </div>}
        </>}
        {mode==='manual'&&field!=='review'&&<>
          <ReadQuestion question={interviewQuestions[field]}/>
          {s.last&&!s.returnTo&&<LiveAnswer s={s}/>}
          <Question key={field} s={s} submit={submit}/>
          <div className="iv-actions">
            {!s.returnTo&&<button type="button" className="cc-text-button" onClick={()=>changeMode('audio')}><Mic size={16}/>Use voice</button>}
            <button type="button" className="cc-secondary" onClick={()=>changeMode('review')}>{s.returnTo?'Back to review':'Review or pause'}</button>
          </div>
        </>}
        {mode==='review'&&<div className="iv-stack">
          {saveError&&<p role="alert" className="iv-alert">{saveError}</p>}
          {retry&&!conflict&&<button type="button" className="cc-primary" disabled={saving} onClick={()=>void save(retry)}>Retry same save</button>}
          {!(retry||conflict)&&<fieldset className="iv-stack" disabled={saving}>
            {resume&&<div className="iv-actions">
              <button type="button" className="cc-secondary" onClick={()=>changeMode('manual')}>Continue by tapping</button>
              <button type="button" className="cc-secondary" onClick={()=>changeMode('audio')}><Mic size={15}/>Continue by voice</button>
            </div>}
            <details className="iv-note iv-coach">
              <summary><img src={picture(coach[0])} alt=""/><span><small>Your coach · {coach[2]}</small><strong>{coach[1]}</strong></span>
                <span>Change</span><ChevronRight size={16} aria-hidden/></summary>
              <p>Each coach starts in Coach mode. After saving, tap Choose coach &amp; tone on the welcome screen or Coach in Chat or Talk to try other tones.</p>
              {guides.filter(([id])=>id!=='sam').map(([id,name,label,style])=>
                <button key={id} type="button" className="cc-secondary" aria-pressed={id===coach[0]} onClick={e=>{
                  const group=e.currentTarget.closest('details');
                  if(group){group.open=false;group.querySelector('summary')?.focus();}
                  dirty.current=true;
                  update({...state,skipped:state.skipped.filter(f=>f!=='style'),answers:{
                    ...state.answers,coachingStyle:style,guided:{...state.answers.guided,avatar:id}}});
                }}><img src={picture(id)} alt=""/>{name} · {label}{id===coach[0]&&<Check size={15} aria-hidden/>}</button>)}
            </details>
             {!!state.needsReview?.length && <p className="iv-alert" role="status">I missed part of an answer. Check the marked rows before saving.</p>}
            <div>{interviewFields.filter(f=>state.needsReview?.includes(f)||state.completed.includes(f)||interviewValue(state.answers,f)||f==='goal'||f==='style').map(reviewButton)}</div>
            {source&&<p>Check spoken answers carefully, especially units and foods to avoid.</p>}
            <p>These are profile preferences. They won’t log a measurement, schedule a call or turn on reminders.</p>
            <button type="button" className="cc-primary" disabled={!state.answers.goal?.trim()} onClick={()=>void save('complete')}>
              <Check size={18}/>{saving?'Checking your answers…':'Save my preferences'}</button>
            {!state.answers.goal?.trim()&&<p>Choose a goal to finish, or save a draft.</p>}
            {profile.status!=='complete'&&<button type="button" className="cc-secondary" onClick={()=>void save('draft')}>Save draft and exit</button>}
            {profile.status!=='complete'&&<p>Resume in Settings → Personal setup → Continue setup.</p>}
          </fieldset>}
          <button type="button" className="cc-text-button" disabled={saving} onClick={back}><ArrowLeft size={16}/>Back to setup</button>
        </div>}
      </>}
    </div>
  </dialog>,document.body);
}
