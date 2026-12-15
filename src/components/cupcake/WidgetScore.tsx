import { useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { SignalSheet } from './SignalSheet';
import type { clockScore, ClockReport } from './clockPeriod';
import { stepCommitmentTarget } from './noir/todayProgress';
import type { ScoreShortcut, useWidgetScore } from './widgetScoreSync';
import './widget-score.css';

type Score = ReturnType<typeof clockScore>;

function steps(report:ClockReport, score:Score, meals:number) {
  const items:string[]=[];
  const open=report.spending?.reconciliation.open;
  if (open) items.push(`Review ${open} ${open===1?'charge':'charges'} in Clock.`);
  const goal=score.goals[0];
  const day=report.history.days[0];
  if (!goal && report.history.coverage.goals) items.push('Pick one goal on Today.');
  else if (goal && goal.credit!==1) {
    const target=stepCommitmentTarget({text:goal.text,day:goal.day,done:false,updatedAt:0},goal.day);
    if (target && day.steps===null) items.push('Check your step count in Fitness.');
    else if (target && day.steps!==null && day.steps<target) {
      const left=target-day.steps;
      items.push(`${left.toLocaleString('en-US')} more ${left===1?'step':'steps'} to reach your goal.`);
    } else if (goal.credit===null) items.push('Check the reading for today’s goal.');
    else items.push(`Finish your goal · ${goal.text}`);
  }
  if (!meals && !/^log (a|one|1) meal/i.test(goal?.text??'')) items.push('Log your next meal with the camera.');
  if (!items.length) items.push('Add a win with Quick note.');
  return items;
}

export function WidgetScore({launch,score,report,meals,sync,openClock,refresh,loading}:{
  launch:ScoreShortcut;score:Score|null;report:ClockReport|null|undefined;meals:number;
  sync:ReturnType<typeof useWidgetScore>;openClock:()=>void;refresh:()=>void;loading:boolean;
}) {
  const [code,setCode]=useState('');
  const {busy,notice,device,change}=sync;
  const {dismiss}=launch;
  const points=score?.points;
  const suggestions=score && report ? steps(report,score,meals) : [];
  const ready=points!=null;
  const status = !score ? (loading ? 'Checking Today…' : 'Score unavailable')
    : score.foodLogOnly ? 'Food log · '+score.foodLogOnly
    : score.fasting?.only ? 'Meal timing only'
    : score.provisional && points===100 ? 'On track' : score.rating;
  return <SignalSheet open onClose={dismiss} label="Today’s score">
    <div className="cc-widget-summary">
      <header className="cc-detail-head">
        <h2>Today’s score</h2>
        <button type="button" className="cc-text-button" aria-label="Close score" onClick={dismiss}><X size={21}/></button>
      </header>
      <div className="cc-widget-meter" role="status">
        <span className="cc-widget-score-value">
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="29"/>
            {ready && <circle cx="32" cy="32" r="29" pathLength="100" strokeDasharray={points+' 100'}/>}
          </svg>
          {points??'–'}
        </span>
        <div><strong>{status}</strong>
          {score?.foodLogOnly ? <small>Logging only · One meal or snack counts for today.</small>
            : ready && <small>{score?.provisional ? 'Provisional · ' : ''}Out of 100</small>}
          {!score && !loading && <button type="button" className="cc-text-button" onClick={refresh}>Try again</button>}
        </div>
      </div>
      {!!suggestions.length && <ul aria-label="Next steps" className="cc-widget-steps">
        {suggestions.map(item=><li key={item}>{item}</li>)}
      </ul>}
      <button type="button" className="cc-secondary" onClick={()=>{dismiss();openClock();}}>
        Open Clock <ArrowUpRight size={17} aria-hidden="true"/>
      </button>
      {!!(launch.device || device || notice) && <section className="cc-widget-connect">
        {device ? <details open={!!launch.device}>
          <summary>Widget settings</summary>
          {launch.device && device!==launch.device && <p>Unlink your previous widget to connect this one.</p>}
          <p>Widget linked. Your last synced Today score stays visible on the home screen for up to 2 hours. Updates can take a moment.</p>
          <button type="button" disabled={busy} className="cc-text-button" onClick={e=>{if(e.isTrusted) void change(device);}}>Unlink widget</button>
        </details> : launch.device && <>
          <p>Show your last synced Today score on the home screen for up to 2 hours. Anyone who sees it can see the score. No health or spending details.</p>
          <p>Enter the six digits from Cupcake Widget on this phone.</p>
          <input aria-label="Widget pairing code" type="text" inputMode="numeric" autoComplete="off" maxLength={6}
            value={code} disabled={busy} placeholder="6-digit code"
            onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/>
          <button type="button" className="cc-primary" disabled={busy || code.length!==6}
            onClick={e=>{if(e.isTrusted && launch.device){void change(launch.device,code);setCode('');}}}>
            Show score on widget
          </button>
        </>}
        {notice && <p role="status">{notice}</p>}
      </section>}
    </div>
  </SignalSheet>;
}
