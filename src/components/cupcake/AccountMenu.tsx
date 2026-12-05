import { useEffect, useRef, useState } from 'react';
import { History, Library, Menu, MessageCircle, Settings } from 'lucide-react';
import './account-menu.css';

export function AccountMenu({ onChat, onHistory, onLibrary, onSettings }: {
  onChat: () => void; onHistory: () => void; onLibrary: () => void; onSettings: () => void;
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
      if (event.key !== 'Escape') return;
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
  function choose(action: () => void) {
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
    action();
  }
  return <div ref={root} className="cc-account-menu">
    <button id="cupcake-menu-button" type="button" aria-expanded={open} aria-controls="cupcake-menu"
      aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(value => !value)}>
      <Menu size={21} aria-hidden="true"/><span>Menu</span>
    </button>
    <section hidden={!open} id="cupcake-menu" aria-label="Cupcake menu">
      <button type="button" onClick={() => choose(onChat)}><MessageCircle size={19}/>Text chat</button>
      <button type="button" onClick={() => choose(onHistory)}><History size={19}/>Voice history</button>
      <button type="button" onClick={() => choose(onLibrary)}><Library size={19}/>Library</button>
      <button type="button" onClick={() => choose(onSettings)}><Settings size={19}/>Settings</button>
    </section>
  </div>;
}
