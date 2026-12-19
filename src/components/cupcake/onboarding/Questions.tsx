import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, Clock3, Footprints, CalendarCheck, Zap, MessageCircle, RefreshCw,
  Equal, Heart, Moon, Pencil, Plus, Scale, Sparkles, Sun, Sunrise, Utensils, X } from 'lucide-react';
import { MeasurePicker } from './MeasurePicker';
import { Fridge, Spot, Tile, Timeline, Week } from './Scenes';
import { actions, activity, availableIdeas, shelf, clean, guides, ideas, picture, pounds, reasons, reminderTimes, review,
  coachOpening, featured, pronouns, modeLabels, engagementMode, type Engagement, type Featured,
  type Answers, type Guided, type Step, type Reason } from './model';

const groups = {
  foodsToAvoid: [
    ['Dairy','Milk, yogurt, butter and cheese.'],['Gluten','Foods with wheat, barley or rye.'],
    ['Peanuts','Peanuts and ingredients made from them.'],['Tree nuts','For example, almonds, cashews or walnuts.'],
    ['Eggs','Eggs and egg-based ingredients.'],['Shellfish','Includes shrimp, crabs and mussels.'],
    ['Fish','Includes salmon and tuna.'],['Soy','Includes tofu and soy milk.'],['Red meat','Includes pork, beef and lamb.'],
  ],
  dietaryPreferences: [
    ['Balanced','A mix of different foods across the week.'],['Plant-forward','Mostly plants, with room for other foods.'],
    ['Vegetarian','Meat-free meals that can include eggs or dairy.'],['Vegan','Meals made entirely with plants.'],
    ['Keto','A very low-carb, higher-fat eating style.'],
    ['Raw food','A preference for mostly uncooked foods.'],
    ['Intermittent fasting','An eating schedule with a preferred window for meals. This choice won’t start a timer.'],
    ['Higher protein','Emphasize protein-rich ingredients.'],['Mediterranean','Vegetables, grains, beans and olive oil.'],
    ['Quick to cook','Simple dishes with short prep times.'],['Budget-friendly','Favor pantry staples and reusable ingredients.'],
  ],
};
const goals = [
  ['meals',Utensils],['movement',Footprints],['sleep',Moon],
  ['weight',Scale],['energy',Zap],['consistency',CalendarCheck],
] as const;
const suggestions = ['I cook for two.', 'Lunch in 15 minutes.', 'I work nights.', 'I like spicy food.', 'Use leftovers.'];
const measures = {age:'age',height:'heightIn',weight:'weightLb',target:'targetWeightLb'} as const;
const entries = <T extends object>(v:T)=>Object.entries(v) as [keyof T,T[keyof T]][];
const toggle = <T,>(a:T[], x:T)=>a.includes(x) ? a.filter(t=>t!==x) : [...a,x];
type Props = {
  step: Step; onTick:()=>void; a: Answers; preview:boolean; edit:(answers:Partial<Answers>)=>void;
  picks:string[]; setPicks:(items:string[])=>void;
  extra:boolean; setExtra:(v:boolean)=>void; go:(step:Step)=>void;
};
function IconBox({children}:{children:ReactNode}) { return <span className="gs-iconbox" aria-hidden>{children}</span>; }
function FoodList({field, a, edit}: Pick<Props,'a'|'edit'> & {field:keyof typeof groups}) {
  const [text,setText] = useState('');
  const values = a[field];
  const choices = groups[field];
  const added = values.filter(v=>!choices.some(([label])=>label.toLowerCase()===v.toLowerCase()));
  const update = (next:string[])=>{
    const changed={...a,[field]:next};
    const g=a.guided;
    const remove=g?.mealIdea && !availableIdeas(shelf,changed).includes(g.mealIdea);
    edit({[field]:next,...(remove ? {guided:{...g,mealIdea:undefined}} : {})});
  };
  const next = text.trim().replace(/\s+/g,' ');
  const canAdd = next && !values.some(v=>v.toLowerCase()===next.toLowerCase()) && values.length<12;
  return <div className="gs-stack">
    <Tile selected={!values.length} onClick={()=>update([])}>{field==='foodsToAvoid' ? 'Nothing to avoid' : 'I’m flexible'}</Tile>
    {[...added.map(v=>[v,'']), ...choices].map(([label,help])=>{
      const key = values.find(v=>v.toLowerCase()===label.toLowerCase());
      return <Tile key={label} label={label} detail={help} selected={!!key}
        onClick={()=>{if (key || values.length < 12) update(toggle(values,key || label));}}>{label}</Tile>;
    })}
    {values.length>=12 ? <p role="status">Remove a selection to add another.</p> :
      <form className="gs-add" onSubmit={e=>{e.preventDefault(); if(canAdd){update([...values,next]);setText('');}}}>
        <input aria-label="Add your own" value={text} maxLength={80} placeholder="Add your own" onChange={e=>setText(e.target.value)}/>
        <button aria-label="Add" disabled={!canAdd}><Plus/></button>
      </form>}
  </div>;
}

function Reasons({a, edit}:Pick<Props,'a'|'edit'>) {
  const original = goals.find(([id])=>reasons[id]===a.goal);
  const selected: Reason[] = a.guided?.reasons ?? (original ? [original[0]] : []);
  const lead = selected[0] && reasons[selected[0]];
  // Keep typed text independent of the lead while editing. A prefix can match a preset.
  const [custom,setCustom] = useState(()=>a.goal===lead ? '' : a.goal || '');
  return <div className="gs-stack gs-reasons">
    {goals.map(([id,Icon])=>
      <Tile selected={selected.includes(id)} key={id} art={<IconBox><Icon/></IconBox>} onClick={()=>{
        const changed=toggle(selected,id);
        edit({guided:{...a.guided,reasons:changed},goal:clean(custom) || reasons[changed[0]] || null});
      }}>{reasons[id]}{selected[0]===id && !clean(custom) && <small>Main focus</small>}</Tile>)}
    <label className="gs-custom">Or set your own main focus
      <input value={custom} onChange={e=>{
        setCustom(e.target.value);
        edit({goal:clean(e.target.value)||lead||null, guided:{...a.guided,reasons:selected}});
      }}
        maxLength={300} placeholder="Write your own goal"/>
    </label>
  </div>;
}

function CoachPicker({a,edit}: Pick<Props,'a'|'edit'>) {
  const current = a.guided?.avatar;
  const guide = guides.find(t=>t[0]===current);
  const row = useRef<HTMLDivElement>(null);
  const [position,setPosition] = useState(0);
  const [end,setEnd] = useState(false);
  const move = (by:number)=>{
    const el=row.current;
    if(!el) return;
    const size=el.children[0].clientWidth+12;
    el.scrollBy({left:by*size,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  };
  useLayoutEffect(()=>{
    const el=row.current!;
    const selected = el.querySelector<HTMLElement>('[aria-pressed=true]');
    if(selected) selected.scrollIntoView({block:'nearest',inline:'center', behavior:'instant'});
    const update=()=>{
      setPosition(el.scrollLeft);
      setEnd(el.scrollLeft+el.clientWidth>=el.scrollWidth-2);
    };
    update();
    const observer=new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener('scroll',update);
    return ()=>{observer.disconnect();el.removeEventListener('scroll',update);};
  },[]);
  return <div className="gs-coaches">
    <div ref={row} className="gs-portraits" role="group" aria-label="Choose a coach">
      {guides.map(([id,name,tone,style])=>
        <Tile selected={id===current} key={id} label={name+' · '+tone}
          onClick={()=>edit({coachingStyle:id===current?null:style,guided:{...a.guided,avatar:id===current?undefined:id,engagement:undefined,engagementFor:undefined}})}>
          <img src={picture(id, id===current ? engagementMode(a.guided) : 'coach')} alt=""/>{name}<small>{tone}</small>
        </Tile>)}
    </div>
    <div className="gs-browse">
      <button aria-label="Previous coach" disabled={position<2} onClick={()=>move(-1)}><ChevronLeft/></button>
      <span>{guide ? guide[1]+' · '+guide[2] : '5 featured · 2 more'}</span>
      <button aria-label="Next coach" disabled={end} onClick={()=>move(1)}><ChevronRight/></button>
    </div>
    <p className="gs-quote" aria-live="polite">{guide ? '“'+guide[4]+'”' : 'Leave this blank to use your usual assistant.'}</p>
    <details className="gs-disclosure gs-coach-privacy">
      <summary>What does my coach see?</summary>
      <p>When you send a chat or start Talk, AI providers receive your coach’s name, conversation style and any pronouns you choose along with your message or audio and relevant account context, such as Library excerpts or feed entries.</p>
      <p>Your saved goal and setup style for Talk are a separate opt-in for each call. Choosing a coach starts no call and grants no new permissions.</p>
    </details>
  </div>;
}

// These are local examples. Changing the setting never starts a provider request.
const monday: Record<Featured,Record<Engagement,string>> = {
  jade:{
    coach:'What’s one small thing that would make Monday a little easier?',
    spark:'I like the ambition. How about a little head start, just between us?',
    partner:'Love, let’s make Monday jealous. One song and a walk with me?',
  },
  belle:{
    coach:'Cute plan. Counteroffer. Two minutes now, and I’ll bring the applause.',
    spark:'You had me at “I’ll start.” You lost me at “Monday.”',
    partner:'Babe, I adore you. But you’ve stood up Monday twice. Give me one minute today.',
  },
  miles:{
    coach:'Let’s give Monday less work. What’s one move you can make now?',
    spark:'Smooth. Almost worked on me. How about a two-minute head start?',
    partner:'Hey, love. Monday can have the big plan. Give me one slow lap today.',
  },
  roxy:{
    coach:'Monday’s a day of the week, not a fairy godmother. What can we do in two minutes today?',
    spark:'You’re cute when you negotiate. Still a no. Pick one tiny thing we can do before Monday.',
    partner:'Love you. But who the hell’s taking care of you till Monday? Shoes on, babe. Around the block.',
  },
  knox:{
    coach:'Monday has enough on its plate. Give me one thing you can start before the kettle boils.',
    spark:'That smile might buy you five minutes. It won’t buy you Monday. Shall we take a walk?',
    partner:'Mon amour, I love you. Your plan to wait for Monday is bullshit. One song. Dance with me.',
  },
};
const walked: typeof monday = {
  jade:{
    coach:'You made time for yourself. What did you notice on the way?',
    spark:'A walk and a good story, I hope. What caught your eye?',
    partner:'I love that you showed up for you. Come tell me the best part.',
  },
  belle:{
    coach:'There it is. I’m giving that walk a standing ovation.',
    spark:'Well, look at you making good on a promise. I like it.',
    partner:'Love you. You turned “maybe later” into a walk. I’m doing my happy dance.',
  },
  miles:{
    coach:'You kept your word. Let’s give that a second to sink in.',
    spark:'Follow-through looks good on you. What was the best part?',
    partner:'I’m proud of you, love. Even on a busy day you made room for yourself.',
  },
  roxy:{
    coach:'Hold on. You said “around the block” and actually went? I’m making a very big deal out of this.',
    spark:'Well, damn. You follow through and you tell me about it? That’s dangerously charming.',
    partner:'Love you. You left the couch on read. That’s my kind of plot twist.',
  },
  knox:{
    coach:'You walked out the door. That’s the part people skip in the story. What got you moving?',
    spark:'That little victory lap suits you. Give me the best sixty seconds of the walk.',
    partner:'Mon amour, I’m proud of you. You took that walk when the sofa had an excellent case.',
  },
};
function EngagementPicker({id,mode,choose}:{id:Featured;mode:Engagement;choose:(v:Engagement)=>void}) {
  const [win,setWin] = useState(false);
  const name = guides.find(t=>t[0]===id)![1];
  const labels = modeLabels(id);
  const options = [
    ['coach', MessageCircle, 'Straight talk. No flirting.'],
    ['spark', Sparkles, 'Playful, cheeky teasing.'],
    ['partner', Heart, id==='roxy' ? 'Sugar & Side-Eye · Affection and tough love.' : 'Affection, banter and tough love.'],
  ] as const;
  return <div className="gs-engagement">
    <div className="gs-sample" data-mode={mode}>
      <div className="gs-outfit" aria-hidden="true">
        {options.map(([key])=><img key={key} src={picture(id,key)} data-active={mode===key} alt=""/>)}
      </div>
      <div className="gs-cue">{win?'“I took that walk.”':'“I’ll start Monday.”'}</div>
      <div className="gs-scene" aria-live="polite" aria-atomic="true">
        <b>{name} <small>· AI sample</small></b>
        <p key={mode+String(win)}>{(win?walked:monday)[id][mode]}</p>
      </div>
      <button type="button" className="gs-try" aria-label="Try another line" title="Try another line"
        onClick={()=>setWin(!win)}><RefreshCw size={16}/><span>Try another line</span></button>
    </div>
    <div className="gs-stack" role="group" aria-label="Conversation style">
      {options.map(([key,Icon,description])=>
        <Tile key={key} selected={mode===key} label={labels[key]} art={<IconBox><Icon/></IconBox>}
          onClick={()=>choose(key)}>
          {labels[key]}<small>{description}</small>
        </Tile>)}
    </div>
    <p className="gs-boundary">AI roleplay may include swearing. Change or turn it off in Chat or Talk → Coach.</p>
  </div>;
}

export function Questions({step, onTick, a, preview, edit, extra, setExtra, go, picks, setPicks}: Props) {
  const g = a.guided || {};
  const set = (patch:Partial<Guided>)=>edit({guided:{...g,...patch}});
  const metric = g.units==='metric';
  const avatar = picture(g.avatar || 'jade',engagementMode(g));
  const guide = guides.find(t=>t[0]===g.avatar);
  const [prompt, setPrompt] = useState(0);
  switch(step){
    case 'name': return <div className="gs-name">
      <img src="/cupcake-mascot-v1-192.png" alt=""/>
      <input aria-label="First name" placeholder="First name" autoComplete="off" maxLength={40} value={g.firstName||''}
        onChange={e=>set({firstName:e.target.value})}/>
      <p role="status">{clean(g.firstName) ? 'Nice to meet you, '+clean(g.firstName)+'!' : 'A nickname works, too.'}</p>
      <div className="gs-pronouns">
        <b>Pronouns <small>· optional</small></b>
        <div role="group" aria-label="Pronouns">
          {entries(pronouns).map(([key,label])=>
            <button key={key} type="button" aria-pressed={g.pronouns===key}
              onClick={()=>set({pronouns:g.pronouns===key ? undefined : key})}>{label}</button>)}
        </div>
        <p>Shared with your AI coach in Chat and Talk. Tap again to clear.</p>
      </div>
    </div>;
    case 'guide': return <CoachPicker a={a} edit={edit}/>;
    case 'engagement': {
      const id = g.avatar;
      return featured(id) && <EngagementPicker id={id} mode={engagementMode(g)}
        choose={engagement=>set({engagement,engagementFor:engagement==='coach'?undefined:id})}/>;
    }
    case 'goal': return <Reasons a={a} edit={edit}/>;
    case 'age': case 'height': case 'weight': case 'target': {
      const key = measures[step];
      return <div className="gs-measure">
        <MeasurePicker kind={step} value={g[key]} preview={step==='target'?g.weightLb:undefined}
          onChange={v=>{onTick();set({[key]:v});}} metric={metric} onMetric={v=>set({units:v?'metric':'imperial'})} avatar={avatar}/>
        <button className="gs-link" style={{visibility:g[key]===undefined?'hidden':'visible'}} onClick={()=>set({[key]:undefined})}>Clear answer</button>
      </div>;
    }
    case 'activity': return <div className="gs-stack">{entries(activity).map(([key,[title,sub]])=>
      <Tile key={key} selected={g.activity===key} art={<img alt="" src={picture(key)}/>}
        onClick={()=>set({activity:g.activity===key?undefined:key})}>{title}<small>{sub}</small></Tile>)}</div>;
    case 'direction': return <div className="gs-stack">
      {([['lose','Lose weight',ArrowDownRight],['maintain','Maintain weight',Equal],['gain','Gain weight',ArrowUpRight],
        ['skip','Leave weight out',Heart]] as const).map(([key,label,Icon])=>
        <Tile key={key} selected={g.direction===key} art={<IconBox><Icon/></IconBox>}
          onClick={()=>set({direction:key,targetWeightLb:key===g.direction ? g.targetWeightLb : undefined,
            weightLb:key==='skip'?undefined:g.weightLb})}>{label}</Tile>)}
    </div>;
    case 'difference': return <div className="gs-change">
      <span>Difference</span><strong>{pounds(Math.abs(g.weightLb! - g.targetWeightLb!),metric)}</strong>
      <svg viewBox="0 0 300 104" aria-hidden style={{transform:g.direction==='gain'?'scaleY(-1)':undefined}}>
        <path d="M10 20 H290 M10 84 H290" stroke="#b6d8cd" strokeDasharray="5 5"/>
        <path className="gs-path" pathLength="1" d="M10 20 C145 20 135 84 290 84" fill="none" stroke="currentColor" strokeWidth="4"/>
        <circle cx="10" cy="20" r="7" fill="currentColor"/><circle cx="290" cy="84" r="7" fill="currentColor"/>
      </svg>
      <div><span>Start<b>{pounds(g.weightLb!,metric)}</b></span><span>Target<b>{pounds(g.targetWeightLb!,metric)}</b></span></div>
      <p>These are the two weights you chose. There’s no deadline.</p>
    </div>;
    case 'days': return <Week days={g.days??3} change={days=>set({days})}/>;
    case 'week': return <Timeline days={g.days??3}/>;
    case 'meals': return <div className="gs-stack">
      {(['breakfast','lunch','dinner','snack'] as const).map((key,i)=>
        <Tile key={key} selected={!!g.meals?.includes(key)} art={<Spot id={i}/>}
          onClick={()=>set({meals:toggle(g.meals||[],key)})}>{key==='snack'?'Snacks':key[0].toUpperCase()+key.slice(1)}</Tile>)}
    </div>;
    case 'avoid': case 'diet': return <FoodList field={step==='avoid'?'foodsToAvoid':'dietaryPreferences'} a={a} edit={edit}/>;
    case 'fridge': return <Fridge picks={picks} setPicks={items=>{
      setPicks(items);
      if (g.mealIdea && !availableIdeas(items,a).includes(g.mealIdea)) set({mealIdea:undefined});
    }}/>;
    case 'ideas': {
      const matches=availableIdeas(picks,a);
      const canRestore=picks.length<shelf.length && availableIdeas(shelf,a).length>0;
      const styles=a.dietaryPreferences.map(x=>x.toLowerCase());
      return <div className="gs-stack">
        <img className="gs-shelf" alt="Sample ingredients" src={picture('fridge')}/>
        {!matches.length ? <p role="status">{canRestore ? 'No match with these ingredients. Try restoring the full shelf.' :
          'We can’t match these samples to your food choices. Skip this example and keep your preferences.'}</p> :
          styles.includes('raw food') || styles.includes('keto') ? <p>We left out the cooked rice and chickpeas for your food style.</p> :
          styles.includes('quick to cook') ? <p>Quickest ideas first</p> : null}
        {canRestore && <button className="gs-link" onClick={()=>setPicks(shelf)}>Restore all ingredients</button>}
        {matches.map(key=>{
          const [name,recipe,time]=ideas[key];
          return <Tile key={key} selected={g.mealIdea===key} onClick={()=>set({mealIdea:g.mealIdea===key?undefined:key})}>
            {name}<small>{recipe}</small><small className="gs-clock"><Clock3 size={14}/>{time}</small>
          </Tile>;
        })}
      </div>;
    }
    case 'reminder': return <div className="gs-stack">
      {entries(reminderTimes).map(([key,v],i)=>{
        const Icon = [Sunrise,Sun,Moon,X][i];
        return <Tile key={key} selected={g.reminder===key} art={<IconBox><Icon/></IconBox>} onClick={()=>set({reminder:key})}>
          {['Morning','Midday','Evening','No reminder'][i]}{key!=='none'&&<small>{v} · local time</small>}
        </Tile>;
      })}
    </div>;
    case 'details': return <div className="gs-stack">
      <Tile selected={!extra} art={<IconBox><Check/></IconBox>} onClick={()=>{setExtra(false);set({notes:undefined});}}>
        I’m all set{g.notes && <small>Remove my note</small>}</Tile>
      <Tile selected={extra} art={<IconBox><Pencil/></IconBox>} onClick={()=>setExtra(true)}>Add a personal note</Tile>
    </div>;
    case 'notes': return <div className="gs-notes">
      <div>{suggestions.map(text=><button key={text} disabled={(g.notes||'').includes(text) || (g.notes||'').length+text.length+1>500}
        onClick={()=>set({notes:[clean(g.notes),text].filter(Boolean).join(' ')})}><Plus size={16}/>{text}</button>)}</div>
      <textarea aria-label="Personal note" value={g.notes||''} maxLength={500} rows={5} onChange={e=>set({notes:e.target.value})}
        placeholder="What works for you on a busy day?"/>
      <small>{g.notes?.length||0} / 500</small>
    </div>;
    case 'chat': return <div className="gs-chat">
      <div className="gs-face"><img alt="" src={avatar}/></div>
      <p>{clean(g.firstName)?'Hi, '+clean(g.firstName)+'! ':''}You picked “{a.goal}”. {guide ? coachOpening(guide,g) : 'What would you like to try first?'}</p>
      <div>{['How do I start?', 'What if I miss a day?'].map((t,i)=>
        <button key={t} aria-pressed={prompt===i} onClick={()=>setPrompt(i)}>{t}</button>)}</div>
      <p key={prompt} aria-live="polite">{g.avatar==='knox' ? (prompt ? 'We miss a day. We don’t give it the whole week. Put a two-minute check-in on today’s calendar.' :
        'Tell me one thing your future self would thank you for. Now take two minutes to get it moving.') :
        g.avatar==='roxy' ? (prompt ? 'I checked. The sky’s still up there. Send me one line about today and we’re back in business.' :
        'Give me your messiest Tuesday. What usually goes sideways first? That’s where we start.') :
        prompt ? 'Just pick up with the next check-in. There’s no need to fill in every gap.' :
        'Try a quick note '+(g.reminder && g.reminder!=='none'?'at '+reminderTimes[g.reminder].toLowerCase():'when you have a moment')+
        '. Tell me one thing you did today.'}</p>
    </div>;
    case 'action': return <div className="gs-stack">{entries(actions).map(([key,[label]],i)=>{
      return <Tile selected={g.firstAction===key} key={key} art={<Spot id={i+4}/>}
        onClick={()=>set({firstAction:key})}>{label}</Tile>;
    })}</div>;
    case 'review': return <div className="gs-review">
      <div className="gs-focus"><Sparkles size={22}/><span>{g.days} {g.days===1?'check-in':'check-ins'} this week<small>{a.goal}</small></span></div>
      {review(a).map(([id,label,value])=>value && <button key={label} onClick={()=>go(id)}>
        <span>{label}</span><b>{value}</b><ChevronRight size={17}/></button>)}
      <details className="gs-disclosure"><summary>How your answers are used</summary>
        {preview ? <p>This preview keeps your choices on this page. Leaving or refreshing clears them.</p> :
          <><p>Saving adds a version of your answers to your Cupcake account. You can change them in Settings → Personal setup.</p>
          <p>Your coach’s style and optional pronouns go to AI providers when you use Chat or Talk. Including your saved goal in Talk is optional. Food choices filter the sample recipes. Measurements won’t create diary entries.
            Saving doesn’t share a report or start a subscription.</p></>}
      </details>
    </div>;
    default: return null;
  }
}
