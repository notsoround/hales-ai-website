import { useId, useLayoutEffect, useRef, useState } from 'react';
import { coachDisplay, type CoachPicker } from '../coachDisplay';
import { AssistantPortrait } from '../AssistantPersona';
import { ChevronDown, ChevronRight, Activity, BarChart3, Check, ChevronsDownUp, Footprints, SlidersHorizontal, Utensils, Wallet } from 'lucide-react';
import { useBackClose } from '../nativeFeel';
import {
  useNextStepVisible, useSimpleToday, useTodaySection, writeNextStepVisible, writeSimpleToday,
  writeTodaySection, type TodaySection,
} from '../todayGuidancePreference';

export function TodayLayout({ coach, onDone }: { coach?: CoachPicker; onDone: () => void }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  function collapse() {
    setOpen(false);
    trigger.current?.focus();
  }
  useBackClose(open, collapse);
  useLayoutEffect(() => {
    // Show the first controls on short screens without moving the page beneath the menu.
    const button = trigger.current;
    const menu = button?.closest('#cupcake-menu');
    if (open && button && menu) {
      menu.scrollTop += button.getBoundingClientRect().top - menu.getBoundingClientRect().top - 8;
    }
  }, [open]);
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

  return <div className="cc-menu-today" onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.preventDefault();
      collapse();
    }
  }}>
    <button ref={trigger} type="button" id={id} aria-expanded={open} aria-controls={id + '-options'}
      onClick={() => { setError(false); setOpen(value => !value); }}>
      <SlidersHorizontal size={19} aria-hidden="true"/>Customize Today<ChevronDown size={18} aria-hidden="true"/>
    </button>
    <div className="nx-layout-options" role="group" id={id + '-options'} aria-labelledby={id} hidden={!open}>
      {coach && <button className="nx-coach-picker" type="button" aria-haspopup="dialog" disabled={coach.busy}
        onClick={() => { onDone(); coach.open(); }}>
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
      <button className="nx-layout-done" type="button" onClick={onDone}><Check size={16} aria-hidden="true"/>Done</button>
    </div>
  </div>;
}
