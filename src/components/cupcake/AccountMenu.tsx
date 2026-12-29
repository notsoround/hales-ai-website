import { useEffect, useRef, useState } from 'react';
import { BookOpen, CalendarCheck, History, Library, Menu, MessageCircle, Mic, PhoneIncoming, Settings, UsersRound, Wallet } from 'lucide-react';
import type { CoachPicker } from './coachDisplay';
import { TodayLayout } from './noir/TodayLayout';
import { openQuickLog } from './quickLog';
import './account-menu.css';

type Destination = 'food' | 'planning' | 'calls' | 'spending' | 'context';

function openDestination(destination: Destination) {
  const url = new URL(location.href);
  const isFood = destination === 'food';
  url.hash = '';
  for (const key of ['call', 'callFilter', 'view', 'document', 'analysis', 'receipt', 'transaction', 'receiptTab',
    'meal', 'mealDraft', 'thread', 'recording', 'shortcut']) url.searchParams.delete(key);
  url.searchParams.set('tab', isFood ? 'snap' : 'library');
  if (destination === 'spending') {
    url.searchParams.set('view', 'receipts');
    url.searchParams.set('receiptTab', 'bank');
  } else if (!isFood) url.searchParams.set('view', destination);
  const state = { scroll: 0, foodSection: 'log', fromCupcakeMenu: true };
  if (url.href !== location.href || history.state?.foodSection === 'plan' || history.state?.foodSection === 'groceries') {
    history.replaceState({ ...history.state, scroll: window.scrollY }, '');
    history.pushState(state, '', url);
  } else history.replaceState(state, '', url);
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
  window.scrollTo({ top: 0, behavior: 'instant' });
}

export function QuickNoteButton({ disabled }: { disabled: boolean }) {
  return <button type="button" className="cc-header-note" title="Quick note" aria-label="Quick note"
    aria-haspopup="dialog" disabled={disabled} onClick={event => {
      if (event.isTrusted) openQuickLog(event.currentTarget, {}, 'note');
    }}>
    <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 2.5h11a4 4 0 0 1 4 4V15L15 21.5H6.5a4 4 0 0 1-4-4v-11a4 4 0 0 1 4-4Z"/>
      <path d="M15 21.5V18a3 3 0 0 1 3-3h3.5"/>
      <path className="cc-header-wave" d="M6.6 10v2m3.5-5v8m3.5-6.5v5m3.5-3.5v2"/>
    </svg>
  </button>;
}

export function AccountMenu({ onChat, onHistory, onSettings, onCharacter, coachPicker, logDisabled }: {
  coachPicker?: CoachPicker;
  onChat: () => void; onHistory: () => void; onSettings: () => void; onCharacter: () => void; logDisabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent | FocusEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      event.preventDefault(); setOpen(false); trigger.current?.focus({preventScroll:true});
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  function choose(action?: () => void) {
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
    action?.();
  }
  return <div ref={root} className="cc-account-menu">
    <button ref={trigger} id="cupcake-menu-button" type="button" aria-expanded={open} aria-controls="cupcake-menu"
      aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(value => !value)}>
      <Menu size={21} aria-hidden="true"/><span>Menu</span>
    </button>
    <section hidden={!open} id="cupcake-menu" aria-label="Cupcake menu">
      <button type="button" disabled={logDisabled} aria-label="Quick log" onClick={() => choose(() => {
        if (trigger.current) openQuickLog(trigger.current);
      })}><Mic size={19}/>Quick log <small>Hold Talk</small></button>
      <button type="button" onClick={() => choose(onChat)}><MessageCircle size={19}/>Text chat</button>
      <button type="button" onClick={() => choose(onHistory)}><History size={19}/>Voice history</button>
      <button type="button" onClick={() => choose(() => openDestination('calls'))}><PhoneIncoming size={19}/>Phone calls</button>
      <hr/>
      <button type="button" onClick={() => choose(() => openDestination('food'))}><BookOpen size={19}/>Food log</button>
      <button type="button" onClick={() => choose(() => openDestination('spending'))}><Wallet size={19}/>Spending &amp; receipts</button>
      <button type="button" onClick={() => choose(() => openDestination('planning'))}><CalendarCheck size={19}/>Saved reviews</button>
      <hr/>
      <button type="button" onClick={() => choose(() => openDestination('context'))}><Library size={19}/>Library</button>
      {open && <TodayLayout coach={coachPicker} onDone={() => choose()}/>}
      <button type="button" aria-haspopup="dialog" onClick={() => choose(onCharacter)}><UsersRound size={19} aria-hidden="true"/>Character &amp; coach</button>
      <button type="button" onClick={() => choose(onSettings)}><Settings size={19}/>Settings</button>
    </section>
  </div>;
}
