import { useState } from 'react';
import { coachDisplay, type CoachPicker } from '../coachDisplay';
import { AssistantPortrait } from '../AssistantPersona';
import { ChevronRight, Activity, BarChart3, Check, ChevronsDownUp, Footprints, SlidersHorizontal, Utensils, Wallet } from 'lucide-react';
import { SignalSheet } from '../SignalSheet';
import {
  useNextStepVisible, useSimpleToday, useTodaySection, writeNextStepVisible, writeSimpleToday,
  writeTodaySection, type TodaySection,
} from '../todayGuidancePreference';
import './today-layout.css';

export function TodayLayout({ coach }: { coach?: CoachPicker }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const close = () => setOpen(false);
  const options = [
    { label: 'Next right step', Icon: Footprints, shown: useNextStepVisible(), write: writeNextStepVisible },
    { label: 'Latest meal & macros', Icon: Utensils, shown: useTodaySection('meals'), write: change('meals') },
    { label: 'Steps & weight', Icon: Activity, shown: useTodaySection('activity'), write: change('activity') },
    { label: 'Spending', Icon: Wallet, shown: useTodaySection('spending'), write: change('spending') },
    { label: 'Trend charts', Icon: BarChart3, shown: useTodaySection('trends'), write: change('trends') },
    { label: 'Simplified Today', Icon: ChevronsDownUp, shown: useSimpleToday(), write: writeSimpleToday },
  ];
  function change(section: TodaySection) {
    return (on: boolean) => writeTodaySection(section, on);
  }

  return <>
    <button className="nx-edit-layout" type="button" aria-haspopup="dialog" aria-label="Customize Today"
      onClick={() => { setError(false); setOpen(true); }}><SlidersHorizontal size={16} aria-hidden="true"/>Customize</button>
    <SignalSheet open={open} onClose={close} label="Customize Today">
      <div className="nx-layout-options">
        <div className="cc-detail-head">
          <h2>Customize Today</h2>
          <button type="button" onClick={close}><Check size={16} aria-hidden="true"/> Done</button>
        </div>
        {coach && <button className="nx-coach-picker" type="button" aria-haspopup="dialog" disabled={coach.busy}
          onClick={() => { close(); coach.open(); }}>
          {coach.guide && <span aria-hidden="true"><AssistantPortrait small persona="cupcake" guide={coach.guide} name={coach.guide[1]}/></span>}
          <span>{coach.guide ? `Change coach · ${coach.guide[1]}` : 'Choose a coach'}
            <small>{coach.busy ? 'Finish your conversation or recording first.' : coach.guide
              ? `Chat & Talk · ${coachDisplay[coach.guide[0]].voice} voice` : 'Personalize Chat and Talk'}</small>
          </span>
          <ChevronRight size={18} aria-hidden="true"/>
        </button>}
        <p>Choose what you see on this device. Hiding a card keeps your data and connected services in place.</p>
        {options.map(({label, Icon, shown, write}) =>
          <label key={label}>
            <Icon size={18} aria-hidden="true"/>{label}
            <input type="checkbox" role="switch" checked={shown} onChange={event => setError(!write(event.target.checked))}/>
          </label>)}
        <p>Simplified Today tucks the extra cards under More on Today.</p>
        {error && <p role="alert">This browser couldn’t save that change.</p>}
      </div>
    </SignalSheet>
  </>;
}
