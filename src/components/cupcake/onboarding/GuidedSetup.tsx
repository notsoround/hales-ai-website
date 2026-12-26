import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, LockKeyhole, X } from 'lucide-react';
import { AccountRequestError, assertGeneration } from '../accountSession';
import { saveVerifiedIntake, type Intake } from '../useAccountIntake';
import { MeetCupcake } from '../MeetCupcake';
import { CalendarLink, Celebration, MealScan, Spot } from './Scenes';
import { Membership } from './Membership';
import { useSetupSound } from './Sound';
import { Questions } from './Questions';
import { actions, blank, clean, featured, engagementMode, guides, normalized, picture, pounds, sequence, shelf, order, type Answers, type Guided, type Step } from './model';
import { coachDisplay } from '../coachDisplay';
import './guided.css';

const headings: Record<Step,[string,string?]> = {
  welcome:['Big heart. Sharp tongue.'],
  name:['What should we call you?', 'Your first name is enough.'],
  guide:['Who’s in your corner?', 'Swipe to meet your AI coaches. Tap again to clear.'],
  engagement:['What coaching tone works for you?', 'Pick a starting style. Ask me to be gentler or firmer anytime.'],
  goal:['What brings you here?', 'Pick all that fit. Your first pick sets your main focus.'],
  age:['How old are you?', 'Scroll to your age or leave this blank.'],
  height:['How tall are you?', 'Slide the ruler or enter your height.'],
  activity:['How do you spend your day?', 'Choose what feels closest on a typical day.'],
  weight:['What’s your current weight?', 'Drag the scale or tap the number to edit.'],
  direction:['Do you have a weight goal?', 'Leave weight out to clear your weight answers.'],
  target:['What’s your target weight?', 'Use a goal you’ve already chosen, or skip this step.'],
  difference:['Your starting point', 'Here’s the change you chose to track.'],
  days:['How often will you check in?', 'Slide to set a goal for your first week.'],
  week:['See your month take shape', 'A preview of your check-ins if you hit your weekly goal.'],
  meals:['Which meals matter to you?', 'Pick as many as you like.'],
  avoid:['Any foods to avoid?', 'Choose your preferences. Always check ingredients for allergies.'],
  diet:['What’s your food style?', 'Mix and match, or add your own.'],
  fridge:['What’s in the fridge?', 'Try the sample scan. Tap ingredients to include them or leave them out.'],
  ideas:['What could you make?', 'Compare the ingredients with your needs. These examples can’t verify allergens or portions.'],
  reminder:['When’s a good time?', 'You can add a check-in to your calendar at the end.'],
  details:['Anything else to add?', 'Share a detail about your routine, if you like.'],
  notes:['What makes it easier?', 'Swipe for ideas and tap to add one.'],
  chat:['Try a conversation', 'Sample replies based on your choices. Tap a question.'],
  action:['Where will you start?', 'You’ll choose when to open the camera or microphone.'],
  review:['Does this feel like you?', 'Tap any answer to change it.'],
  access:['Your Cupcake account'],
  finish:['You’re all set!'],
};
const art: Partial<Record<Step,number>> = {
  goal:8,age:10,activity:11,weight:9,direction:8,target:9,days:10,
  week:14,meals:15,avoid:15,diet:1,reminder:12,details:13,notes:13,action:4,
};
type Props = {
  profile?: Intake; generation?: number; membership?: boolean; coachOnly?: boolean; startWithTone?: boolean;
  onDone: (action?:Guided['firstAction'], saved?: Intake)=>void;
  onQuick?: ()=>void;
};
const clearKeys = {age:'age',height:'heightIn',weight:'weightLb',target:'targetWeightLb'} as const;

// Browsing the welcome samples must never select a coach or grant access.
function MeetCoaches() {
  const [peek, setPeek] = useState<'roxy'|'knox'|'meal'>('roxy');
  return <div className="gs-meet">
    <div className="gs-peek" aria-live="polite">
      {peek==='meal' ? <MealScan/> :
        <div key={peek} className="gs-duet">
          <div className="gs-lead"><img alt="" src={picture(peek)}/></div>
          <div className="gs-reply">
            <b>{peek==='roxy'?'Cupcake':'Matthieu'}</b>
            {peek==='roxy' ? '“I’m your biggest fan. But putting ‘take a break’ on tomorrow’s to-do list? Seriously?”' :
              '“The coffee’s still brewing. Give me one thing that would make today feel like a win.”'}
          </div>
        </div>}
    </div>
    <div className="gs-tabs" role="group" aria-label="Preview features">
      {(['roxy','knox','meal'] as const).map(id=>
        <button type="button" key={id} onClick={()=>setPeek(id)} aria-pressed={peek===id}>
          {id==='meal' ? 'Meal scan' : guides.find(g=>g[0]===id)?.[1]}
        </button>)}
    </div>
  </div>;
}

export default function GuidedSetup({profile=blank, generation, membership=false, coachOnly=false, startWithTone=false, onDone, onQuick}: Props) {
  const {play, toggleButton, touchButton} = useSetupSound(!coachOnly && !membership && profile.status !== 'complete');
  const preview = generation===undefined;
  const initial = profile.answers.guided || {};
  const [picks, setPicks] = useState(shelf);
  const [a, set] = useState<Answers>(()=>{
    // A quick or voice edit may have changed the tone since this guide was selected.
    const avatar = guides.find(([id,,,tone])=>id===initial.avatar && tone===profile.answers.coachingStyle)?.[0];
    const staleMode = engagementMode(initial)==='coach' && (initial.engagementFor || (initial.engagement && initial.engagement!=='coach'));
    if (initial.avatar===avatar && !staleMode) return profile.answers;
    return {...profile.answers, guided:{...initial,avatar,engagement:undefined,engagementFor:undefined}};
  });
  const [extra, setExtra] = useState(!!initial.notes || initial.step==='notes');
  // The short editor only opens for a previously confirmed profile.
  const switching = coachOnly && !preview && profile.status==='complete';
  const firstCoachStep = startWithTone && featured(a.guided?.avatar) ? 'engagement' : 'guide';
  const [step, setStep] = useState<Step>(switching?firstCoachStep:membership?'access':'welcome');
  const [back, setBack] = useState(false);
  const [returning, setReturning] = useState(false);
  const [closing, setClosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [conflict, setConflict] = useState(false);
  const saved = useRef<Intake>();
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const busy = useRef(false);
  const request = useRef<{payload:string;id:string}>();
  const g = a.guided || {};
  const steps = sequence(g,extra);
  const index = steps.indexOf(step);
  const progress = order.indexOf(step);
  const section = progress<=order.indexOf('goal')?'About you':
    progress<=order.indexOf('difference')?'Your profile':progress<=order.indexOf('diet')?'Your routine':
      step==='review'?'Review':'Finishing touches';
  const started = step!=='welcome';
  const done = step==='finish';
  const access = step==='access';
  const committed = access || done;
  const resume = profile.status==='draft' && steps.find(s=>s===initial.step && !['finish','access','welcome'].includes(s));
  const first = g.firstAction || 'today';
  const chooseMode = step==='guide' && featured(g.avatar);
  const canDraft = !preview && profile.status!=='complete' && !committed && started && !conflict;
  const unitMetric = g.units==='metric';
  const invalid = g.targetWeightLb && g.weightLb &&
    (pounds(g.targetWeightLb,unitMetric)===pounds(g.weightLb,unitMetric) ? 'Choose a different weight or clear your target.' :
      g.direction==='gain' && g.targetWeightLb<=g.weightLb ? 'Choose a target above your starting weight, or change your goal.' :
      g.direction==='lose' && g.targetWeightLb>=g.weightLb ? 'Choose a target below your starting weight, or change your goal.' : '');
  const edit = (patch:Partial<Answers>)=>{if (busy.current) return; set(prev=>({...prev,...patch})); setFailure('');};
  const go = (next:Step)=>{
    const forward = steps.indexOf(next) > index;
    if (forward) play(next === 'finish' ? 'success' :
      ['age', 'days', 'fridge', 'review'].includes(next) ? 'milestone' : 'next');
    setBack(steps.indexOf(next)<index);setStep(next);setFailure('');setClosing(false);
  };
  const leave = ()=>onDone(undefined,saved.current);
  const reviewAfterEdit = ()=>{
    if (!clean(a.goal)) {go('goal');return;}
    if (invalid) {go('target');return;}
    setReturning(false);go('review');
  };
  const close = ()=>{
    if (busy.current) return;
    if (closing) setClosing(false);
    else if (switching || !started || committed) leave();
    else setClosing(true);
  };
  useLayoutEffect(()=>{
    const el = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow='hidden';
    el.showModal();
    const viewport = window.visualViewport;
    function adjust() {
      if (!viewport || viewport.scale!==1) return;
      // Keep the action visible over mobile keyboards without overriding pinch zoom.
      const keyboard = innerHeight-viewport.height>90;
      el.style.height=keyboard?viewport.height+'px':'';
      el.style.top=keyboard?viewport.offsetTop+'px':'';
      el.style.bottom=keyboard?'auto':'';
    }
    viewport?.addEventListener('resize',adjust);
    viewport?.addEventListener('scroll',adjust);
    return ()=>{
      viewport?.removeEventListener('resize',adjust);
      viewport?.removeEventListener('scroll',adjust);
      el.close();document.body.style.overflow=overflow;
    };
  },[]);
  useLayoutEffect(()=>{
    main.current?.scrollTo(0,0);
    main.current?.querySelector('h1')?.focus({preventScroll:true});
  },[step,closing]);

  async function save(draft:boolean) {
    if (busy.current || conflict) return;
    if (preview) {go('access');return;}
    busy.current=true;setSaving(true);setFailure('');
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),15000);
    try {
      // Short edits send the untouched saved fields alongside only the coach and tone change.
      const answers=switching ? a : normalized(a,draft?step:undefined);
      const payload=JSON.stringify({answers,draft});
      if (request.current?.payload!==payload) request.current={payload,id:crypto.randomUUID()};
      const receipt=await saveVerifiedIntake({answers,requestId:request.current.id,
        status:draft?'draft':'complete',expectedRevision:profile.revision},generation,controller.signal);
      assertGeneration(generation);
      saved.current=receipt;
      if(draft || switching) onDone(undefined,receipt); else go('access');
    } catch(e) {
      if (e instanceof AccountRequestError && e.code==='intake_changed') setConflict(true);
      else setFailure('Couldn’t confirm your save. Your answers are still here. Check your connection and try again.');
    } finally {clearTimeout(timeout);busy.current=false;setSaving(false);}
  }

  const next = ()=>{
    if (done) { onDone(first,saved.current); return; }
    if (access && membership) {leave();return;}
    if (chooseMode) {go('engagement');return;}
    if (switching || step==='review') {void save(false);return;}
    if (!started && resume) {
      if(!clean(a.goal) && steps.indexOf(resume)>steps.indexOf('goal')) go('goal');
      else go(resume);
      return;
    }
    if (step==='days' && !g.days) edit({guided:{...g,days:3}});
    if (step==='action' && !g.firstAction) edit({guided:{...g,firstAction:first}});
    if (returning) {
      if (step==='direction' && (g.direction==='lose'||g.direction==='gain')) go('target');
      else reviewAfterEdit();
      return;
    }
    go(steps[index+1]);
  };
  const optional = (step==='name' && !clean(g.firstName) && !g.pronouns) || (step==='guide' && !g.avatar)
    || (step==='activity' && !g.activity) || (step==='direction' && !g.direction)
    || (step==='reminder' && !g.reminder) || (step==='ideas' && !g.mealIdea)
    || (step==='meals' && !g.meals?.length) || (step==='notes' && !clean(g.notes))
    || (step in clearKeys && !g[clearKeys[step as keyof typeof clearKeys]]);
  const picked = guides.find(([id])=>id===g.avatar);
  const cta = chooseMode ? 'Continue' : switching ? (picked ? 'Save '+picked[1]+' as my coach' : 'Use my usual assistant') : done ? (preview?'Go to sign in':actions[first][1]) :
    !started ? (resume?'Resume setup':'Get started') : step==='review' ? (preview?'Preview my setup':'Save my setup') :
      returning && step!=='direction' ? 'Back to review' : access && membership?'Done' : optional?'Skip for now':'Continue';
  const [title,sub] = headings[step];
  const unchanged = initial.avatar===g.avatar && (!g.avatar ||
    (a.coachingStyle===profile.answers.coachingStyle && engagementMode(initial)===engagementMode(g)));
  const blocked = switching ? conflict || (!chooseMode && unchanged) :
    (step==='goal'||step==='review') && !clean(a.goal) || (step==='target'||step==='review') && !!invalid;
  const issue = conflict ? 'Your setup changed elsewhere. Close and reopen setup to see the latest answers.' : failure;
  const showIntro = !started && !closing;
  return createPortal(<dialog className="gs" ref={dialog} aria-label="Guided setup" onCancel={e=>{e.preventDefault();close();}}>
    <div className="gs-page" data-step={step}>
      <header className="gs-top" data-touch={!!touchButton} data-center={switching || showIntro || membership || closing}>
        {started && (!switching || step==='engagement') && !committed && !closing
          ? <button aria-label="Back" disabled={saving} onClick={()=>{if(returning && !invalid && clean(a.goal)){setReturning(false);go('review');}else {setReturning(false);go(steps[index-1]);}}}><ArrowLeft/></button>
          : <span/>}
        {switching || showIntro || membership || closing ? <div className="gs-brand">{switching
            ? picked ? <><span className="gs-coach-face"><img src={picture(picked[0])} alt=""/></span>{picked[1]}</> : 'Coach'
            : <><img width="36" height="36" src="/cupcake-mascot-v1-192.png" alt=""/>Cupcake</>}</div>
          : <div className="gs-track" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={order.length-1}
              aria-valuenow={progress}><div style={{width:100*progress/(order.length-1)+'%'}}/></div>}
        <div className="gs-tools">{touchButton}{toggleButton}
        <button aria-label={closing?'Keep editing':'Close setup'} disabled={saving} onClick={close}><X size={21}/></button></div>
      </header>
      <main ref={main} className="gs-main"
        onChange={e=>{if(e.target instanceof HTMLInputElement && e.target.type==='range') play('tick');}}
        onClick={e=>{
          if(e.target instanceof Element && e.target.closest('button:not(.gs-review button,.cmp-step,.cmp-confirm),summary')) play('select');
        }}>
        <div key={closing?'exit':step} className="gs-frame" data-back={back}>
          {closing ? <><h1 tabIndex={-1}>{canDraft?'Pick this up later?':'Leave setup?'}</h1>
            <p>{canDraft?'Save a private draft and resume in Settings → Personal setup.':'If you leave now, you’ll lose your unsaved changes.'}</p>
          </> : showIntro ? <>
            {preview && <span className="gs-kicker">Preview · Answers won’t be saved</span>}
            <h1 tabIndex={-1}>Big heart.<br/><em>Sharp tongue.</em></h1>
            <MeetCoaches/>
            <p>Meet the AI coaches who cheer you on and call your bluff.</p>
          </> : done ? <>
            <Celebration/>
            <h1 tabIndex={-1}>{preview?'That’s the tour!':clean(g.firstName)?'You’re all set, '+clean(g.firstName)+'!':title}</h1>
            <p>{preview ? 'Sign in to save a setup of your own.' :
              g.avatar==='roxy' ? 'Look at you making plans. Now let’s give tomorrow something to brag about.' :
              g.avatar==='knox' ? 'Voilà. The plan is yours. Before life gets loud, take that first step.' : actions[first][0]+' whenever you’re ready.'}</p>
            {!preview && g.reminder && <CalendarLink reminder={g.reminder}/>}
            {!preview && saved.current?.status==='complete' && saved.current.answers.guided?.avatar==='roxy' &&
              <MeetCupcake generation={generation} profile={saved.current}
                onSaved={receipt=>{saved.current=receipt;set(receipt.answers);}}/>}
            <img className="gs-hero" alt="" src={picture(g.avatar||'jade',engagementMode(g))}/>
          </> : <>
            <div className="gs-head">
              {art[step]!==undefined && <Spot id={art[step]}/>}
              <span className="gs-kicker">{preview?'Preview · ':''}{['fridge','ideas','chat'].includes(step)?'Example':
                access ? (saved.current ? '✓ Setup saved' : 'Membership') : section}</span>
              <h1 tabIndex={-1}>{title}</h1>
              {sub && <p>{sub}</p>}
              {picked && (step==='guide' || step==='engagement') &&
                <p aria-live="polite">{picked[1]} · Talk voice {coachDisplay[picked[0]].voice}</p>}
            </div>
            <div className="gs-body" aria-busy={saving}>
              {access ? <Membership generation={generation}/> :
                <Questions onTick={()=>play('tick')} preview={preview} picks={picks} setPicks={setPicks} step={step} a={a} edit={edit} extra={extra} setExtra={setExtra}
                  go={target=>{if (!busy.current) {setReturning(true);go(target);}}}/>}
            </div>
          </>}
        </div>
      </main>
      <footer className="gs-foot">
        {issue && <p role="alert">{issue}</p>}
        {!closing && (step==='target'||step==='review') && !!invalid && <p role="alert">{invalid}</p>}
        {closing ? <>
          {canDraft && <button className="gs-next" disabled={saving} onClick={()=>void save(true)}>{saving?'Saving…':'Save draft and exit'}</button>}
          <button className="gs-link" disabled={saving} onClick={()=>setClosing(false)}>Keep editing</button>
          <button className="gs-link" disabled={saving} onClick={leave}>Leave without saving</button>
        </> : <>
          {showIntro && profile.status==='complete' && !!initial.days && <button className="gs-link" onClick={()=>go('review')}>Review saved setup</button>}
          {showIntro && !preview && <span className="gs-private"><LockKeyhole size={14}/> Private to your account · No report shared</span>}
          {saving && <div className="gs-saving" role="status"><Check size={18}/> Checking your saved answers…</div>}
          <button type="button" className="gs-next" disabled={saving||blocked||(conflict&&step==='review')} onClick={next}>
            {saving?'Saving…':cta}<ArrowRight size={21}/></button>
          {showIntro && (preview ? <p>Already have an account? <button className="gs-link" onClick={leave}>Sign in</button></p>
            : <div className="gs-links">{onQuick && <button className="gs-link" onClick={onQuick}>Quick setup</button>}
              <button className="gs-link" onClick={leave}>Skip for now</button></div>)}
          {done && preview && <button className="gs-link" onClick={()=>location.reload()}>Replay preview</button>}
        </>}
      </footer>
    </div>
  </dialog>,document.body);
}
