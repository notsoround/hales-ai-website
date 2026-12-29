import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Headphones, BookOpen, Check, ChevronDown, Footprints, HeartPulse, Moon, PhoneCall, Sparkles, Utensils } from 'lucide-react';
import { AccountRequestError, assertGeneration } from './accountSession';
import { saveVerifiedIntake, type Intake } from './useAccountIntake';
import { createFirstNote, saveFirstNote } from './firstNote';
import { AccountAiControls } from './AccountAiControls';
import { aiSharing } from './accountMode';
import { AndroidStepSetup } from './AndroidStepSetup';
import { FirstVisitIPhone } from './AccountInstallInstructions';
import { MeetCupcake } from './MeetCupcake';
import { detectPlatform } from './accountDeviceChoice';
import { useSetupSound } from './onboarding/Sound';
import GuidedSetup from './onboarding/GuidedSetup';
import { blank, coachOpening, engagementMode, featured, guides, modeLabels, picture, reasons, targetTab, type Engagement, type Featured } from './onboarding/model';
import './first-visit.css';
import { InterviewSetup } from './onboarding/InterviewSetup';

const goals = [
  { label:'Meals', goal:reasons.meals, icon:Utensils, prompt:'What did you last eat? I want the good stuff, right down to the sauce.', hint:'A taco on the way home…' },
  { label:'Activity', goal:reasons.movement, icon:Footprints, prompt:'How did you move today? Yes, dancing in the kitchen counts.', hint:'Walked the dog after lunch…' },
  { label:'Sleep', goal:reasons.sleep, icon:Moon, prompt:'How did you sleep last night? Give me the honest version.', hint:'Slept well until the alarm…' },
];
const modes: Engagement[] = ['coach','spark','partner'];
const applause: Record<Featured, Record<Engagement,string>> = {
  roxy: {
    coach:'Look at you, already making “I’ll start Monday” look ridiculous.',
    spark:'Plot twist. “I’ll get around to it” just became “done.”',
    partner:'You showed up. Now pick a time for the next check-in and make it two.',
  },
  knox: {
    coach:'You kept your word. That’s the part that matters.',
    spark:'The first check-in is history. Your to-do list is getting nervous.',
    partner:'One promise kept. Take a moment to choose tomorrow’s.',
  },
  jade: {
    coach:'You made a little room for yourself today. That counts.',
    spark:'One tiny win spotted. No magnifying glass needed.',
    partner:'You took a moment for yourself. When can you make room for another?',
  },
  miles: {
    coach:'One honest check-in. That’s how we build a rhythm.',
    spark:'That one goes on the highlight reel.',
    partner:'That’s the first one done. Keep the next one just as simple.',
  },
  belle: {
    coach:'That deserves a tiny victory dance. I’ll go first.',
    spark:'Cue the confetti. I’ll handle cleanup.',
    partner:'First one in the books. What’s the next win we’re chasing?',
  },
};

// Only rendered after a successful new account redemption and matching sign-in.
// The profile and the diary note are separate, explicitly confirmed writes.
export function FirstVisitSetup({ generation, name, preset, onDone }: {
  generation:number; name:string; preset:'cupcake'|'matthieu'; onDone:()=>void;
}) {
  const [avatar, setAvatar] = useState<Featured>(preset === 'cupcake' ? 'roxy' : 'knox');
  const [mode, setMode] = useState<Engagement>('coach');
  const [goal, setGoal] = useState('');
  const [interview, setInterview] = useState(false);
  const [interviewSaved, setInterviewSaved] = useState(false);
  const [choosingTone, setChoosingTone] = useState(false);
  const [profile, setProfile] = useState<Intake>();
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [expand, setExpand] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'conflict'|'unconfirmed'|'note'|'invalid'|null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef<AbortController|null>(null);
  const setup = useRef<{ payload:string; id:string }>();
  const attempt = useRef<ReturnType<typeof createFirstNote>>();
  const {play, toggleButton, touchButton} = useSetupSound(true);
  const guide = guides.find(([id]) => id === avatar)!;
  const displayGuide = guides.find(([id]) => id === profile?.answers.guided?.avatar) || guide;
  const currentTone = featured(displayGuide[0]) ? modeLabels[mode] : 'Coach';
  const active = goals.find(item => goal === item.goal);
  const guided = mode === 'coach' ? {avatar, engagement:mode} : {avatar, engagement:mode, engagementFor:avatar};
  const first = name.trim().split(/\s+/)[0];
  const greeting = first && first.length <= 26 && !first.includes('@') ? 'Hey, '+first+'.' : 'Hey, you.';
  const step = confirmed ? 'done' : profile ? 'note' : 'pick';
  const headline = confirmed ? 'First note saved.' : profile ? 'One quick note.' : greeting;
  const line = confirmed ? (featured(displayGuide[0]) ? applause[displayGuide[0]][mode] :
    'There it is. One real note we can build on.') :
    profile ? (active?.prompt || 'What’s one thing worth remembering about today?') :
    avatar==='roxy' && mode==='coach' ? 'I’m in your corner. Your excuses can find their own. Pick one thing we can do today.' :
    coachOpening(guide, guided);

  function updateCoach(saved:Intake) {
    const id = saved.answers.guided?.avatar;
    setAvatar(featured(id) ? id : preset==='cupcake' ? 'roxy' : 'knox');
    setMode(engagementMode(saved.answers.guided));
    setProfile(saved);
  }

  useEffect(() => () => inFlight.current?.abort(), []);
  useLayoutEffect(() => {
    if (!expand) {
      heading.current?.focus({preventScroll:true});
      window.scrollTo(0,0);
    }
  }, [step, expand]);

  async function submit() {
    if (inFlight.current || confirmed || error === 'conflict' || !(profile ? note : goal).trim()) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setSaving(true);
    setError(null);
    const timer = window.setTimeout(() => controller.abort(), 12_000);
    try {
      assertGeneration(generation);
      if (!profile) {
        const answers = { goal:goal.trim(), coachingStyle:guide[3], dietaryPreferences:[], foodsToAvoid:[], guided };
        const payload = JSON.stringify(answers);
        if (setup.current?.payload !== payload) setup.current = {payload, id:crypto.randomUUID()};
        play('select');
        const saved = await saveVerifiedIntake({ expectedRevision:0, status:'complete', answers,
          requestId:setup.current.id }, generation, controller.signal);
        assertGeneration(generation);
        controller.signal.throwIfAborted();
        setProfile(saved);
      } else {
        // An ambiguous response freezes the original note for safe retry.
        attempt.current ??= createFirstNote(note);
        play('select');
        await saveFirstNote(attempt.current, generation, controller.signal);
        assertGeneration(generation);
        controller.signal.throwIfAborted();
        setConfirmed(true);
        play('success');
      }
    } catch (reason) {
      setError(profile ? attempt.current ? 'note' : 'invalid' :
        reason instanceof AccountRequestError && reason.code === 'intake_changed' ? 'conflict' : 'unconfirmed');
    } finally {
      window.clearTimeout(timer);
      inFlight.current = null;
      setSaving(false);
    }
  }

  if (profile && expand) return <GuidedSetup profile={profile} generation={generation} onDone={action=>{
    if (action) window.history.replaceState(history.state,'','/cupcake/account?tab='+targetTab[action]);
    onDone();
  }}/>;

  return <main className="cc-app cc-account-gate cc-hello" data-appearance={avatar === 'knox' ? 'rose' : 'caribbean'}>
    <section className="cc-unlock cc-invitation-entry" data-first-visit={step} aria-label="Welcome to Cupcake">
      <div className="fv-bar">
        <span><Sparkles size={15} aria-hidden/> {confirmed ? 'In your diary' : profile ? '2 of 2 · First entry' : '1 of 2 · Meet your coach'}</span>
        {touchButton}{toggleButton}
      </div>
      <div className="fv-stage" key={step}>
        <div className="fv-hello">
          <div>
            <h1 ref={heading} tabIndex={-1}>{headline}</h1>
            <div aria-live="polite" aria-atomic="true">
              <span className="fv-name">{displayGuide[1]} · AI coach</span>
              <p>{line}</p>
            </div>
          </div>
          <div className="fv-portrait">
            <img key={displayGuide[0]+mode} src={picture(displayGuide[0],mode)} alt=""/>
            {confirmed && <span><Check size={26} strokeWidth={3} aria-hidden/></span>}
          </div>
        </div>
        {!profile ? <form aria-label="Optional personal setup" onSubmit={e=>{e.preventDefault(); void submit();}}>
          <button type="button" className="fv-interview" disabled={saving || !!error}
            onClick={()=>setInterview(true)}>
            <Headphones size={21} aria-hidden/><span><b>Interview me, Cupcake</b>
            <small>Talk it through or tap your answers</small></span><ArrowRight size={19} aria-hidden/>
          </button>
          <fieldset disabled={saving || error==='conflict'}>
            <legend className="fv-sr">Choose your coach</legend>
            <div className="fv-guides">
              {guides.map(([id,label])=>featured(id) && <button type="button" key={id} aria-label={label}
                aria-pressed={avatar===id} onClick={()=>{
                  if (id!==avatar) {setAvatar(id); setMode('coach'); play('select');}
                }}>
                <span><img alt="" src={picture(id)}/></span>{label}
              </button>)}
            </div>
          </fieldset>
          <fieldset disabled={saving || error==='conflict'}>
            <legend>Coaching tone</legend>
            <div className="fv-trio fv-tone">
              {modes.map(id=><button type="button" key={id} aria-pressed={mode===id}
                onClick={()=>{setMode(id);play('select');}}>{modeLabels[id]}</button>)}
            </div>
          </fieldset>
          <fieldset disabled={saving || error==='conflict'}>
            <legend>What’s your first goal?</legend>
            <div className="fv-trio fv-goal">
              {goals.map(({label,goal:value,icon:Icon})=><button type="button" key={label}
                aria-pressed={goal===value} onClick={()=>{setGoal(value);play('tick');}}>
                <Icon size={19} aria-hidden/>{label}
              </button>)}
            </div>
            <input aria-label="Your goal" type="text" autoComplete="off" maxLength={300}
              value={goal} onChange={e=>setGoal(e.target.value)} placeholder="Or write your own goal"/>
          </fieldset>
          {error && <p role="alert">{error==='conflict' ? 'Your setup changed on another device. Open Cupcake to see it.' :
            'Couldn’t verify your setup. Try again with the same choices or check Settings → Personal setup.'}</p>}
          <button className="cc-primary" disabled={saving || !goal.trim() || error==='conflict'}>
            {saving?'Checking your setup…':'Save and continue'} <ArrowRight size={19} aria-hidden/>
          </button>
          <button type="button" className="fv-skip" disabled={saving} onClick={onDone}>{error?'Open my Cupcake':'Skip for now'}</button>
        </form> : !confirmed ? <form aria-label="First Quick note" onSubmit={e=>{e.preventDefault();void submit();}}>
          {interviewSaved && <button type="button" className="fv-coach-tone" disabled={saving || !!attempt.current}
            onClick={()=>setChoosingTone(true)}>
            <Sparkles size={19} aria-hidden/>
            <span><strong>Choose coach &amp; tone</strong>
              <small>{displayGuide[1]} · {currentTone} · Optional</small>
            </span><ArrowRight size={17} aria-hidden/>
          </button>}
          <label htmlFor="fv-note">Your Quick note</label>
          <textarea id="fv-note" autoComplete="off" rows={4} maxLength={500} value={note}
            placeholder={active?.hint || 'One thing I did for myself today…'} readOnly={saving||!!attempt.current}
            onChange={e=>setNote(e.target.value)}/>
          <p className="fv-caption">Saves a diary note only. Your nutrition and step totals stay the same.</p>
          {error && <p role="alert">{error==='invalid'?'Check the text and try again.':
            'Couldn’t verify this note. Retry this same entry or check your diary before writing it again.'}</p>}
          <button className="cc-primary" disabled={saving || !note.trim()}>
            <BookOpen size={19} aria-hidden/>{saving?'Checking your diary…':attempt.current?'Retry same note':'Save my first note'}
          </button>
          <button type="button" className="fv-skip" disabled={saving} onClick={onDone}>{attempt.current?'Open my Cupcake':'Skip this note'}</button>
        </form> : <>
          <div className="fv-receipt">
            <span className="fv-name"><BookOpen size={16} aria-hidden/> Quick note · {attempt.current && new Date(attempt.current.date+'T12:00:00').toLocaleDateString(undefined, {month:'short', day:'numeric'})}</span>
            <p dir="auto">{note.trim()}</p>
          </div>
          <p className="fv-caption">Find it again in Today → Diary. Tomorrow, try Note on the Cupcake widget.</p>
          <button type="button" className="cc-primary" onClick={onDone}>Open Today <ArrowRight size={19} aria-hidden/></button>
          <button type="button" className="fv-skip" onClick={()=>setExpand(true)}>Personalize my full plan</button>
        </>}
      </div>
      {/* Keep phone verification mounted while the separate first note is saved. */}
      {profile?.status==='complete' && profile.answers.guided?.avatar==='roxy' &&
        <MeetCupcake generation={generation} profile={profile} onSaved={updateCoach}/>}
      {confirmed && <div className="fv-extras cc-phone">
        <FirstVisitIPhone/>
        {aiSharing && <details className="cc-iphone-first">
          <summary><Headphones size={18} aria-hidden/><span>Talk &amp; AI permissions<small>Set up once on this device</small></span><ChevronDown size={20} aria-hidden/></summary>
          <div><AccountAiControls guard={aiSharing}/></div>
        </details>}
        {detectPlatform()==='android' && <details className="cc-iphone-first">
          <summary><HeartPulse size={18} aria-hidden/><span>Health Connect<small>Android steps · Google Play</small></span><ChevronDown size={20} aria-hidden/></summary>
          <AndroidStepSetup/>
        </details>}
        <details className="cc-iphone-first">
          <summary><PhoneCall size={18} aria-hidden/><span>Phone check-ins<small>Optional · Manage in Settings</small></span><ChevronDown size={20} aria-hidden/></summary>
          <div>Talk works in the app without a phone number. Go to Settings → Phone check-ins to manage your number. Calls require separate permission and verification. If a welcome call is available, you choose when to request it.</div>
        </details>
      </div>}
    </section>
    {interview&&<InterviewSetup generation={generation}
      profile={{...blank,answers:{...blank.answers,goal:goal.trim()||null,coachingStyle:guide[3],guided:{avatar}}}}
      onClose={()=>setInterview(false)}
      onSaved={saved=>{
        setInterview(false);
        if(saved.status==='draft'){onDone();return;}
        const id=saved.answers.guided?.avatar;
        if(featured(id))setAvatar(id);
        setInterviewSaved(true);
        setMode('coach'); setGoal(saved.answers.goal||''); setProfile(saved);
      }}/>}
    {choosingTone && profile && <GuidedSetup profile={profile} generation={generation} coachOnly startWithTone
      onDone={(_,saved)=>{
        setChoosingTone(false);
        if(saved)updateCoach(saved);
      }}/>}
  </main>;
}
