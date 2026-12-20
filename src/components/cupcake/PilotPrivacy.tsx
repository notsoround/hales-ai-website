import { usePopupViewport } from './usePopupViewport';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './pilot-privacy.css';

type Page = 'privacy' | 'delete-account';

// The iPhone account web view only permits the account URL as its main frame.
// Read the exact public HTML in a script-free subframe without forwarding account URLs.
export function PilotPrivacy({ start = 'privacy', label }: { start?: Page; label?: string }) {
  const [page, setPage] = useState<Page | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  usePopupViewport(dialog, !!page);
  const open = () => {
    setPage(start);
    dialog.current?.showModal();
  };
  const title = page === 'privacy' ? 'Privacy policy' : 'Delete account';
  return <>
    <button ref={trigger} className="cc-privacy-trigger" type="button" onClick={open} aria-haspopup="dialog">
      {label || (start === 'privacy' ? 'Privacy policy' : 'Delete account and data')}
    </button>
    {createPortal(
      <dialog ref={dialog} className="cc-privacy-sheet" aria-label="Cupcake privacy and deletion"
        onClose={() => { setPage(null); trigger.current?.focus({ preventScroll: true }); }}>
        <div className="cc-privacy-actions">
          <button type="button" aria-pressed={page === 'privacy'} onClick={() => setPage('privacy')}>Privacy policy</button>
          <button type="button" aria-pressed={page === 'delete-account'} onClick={() => setPage('delete-account')}>Delete account</button>
          <button type="button" onClick={() => dialog.current?.close()}>Done</button>
        </div>
        {page && <iframe key={page} title={title} referrerPolicy="no-referrer" sandbox=""
          src={`/cupcake-${page}.html#inside-cupcake`} />}
        <p>Privacy help · matt@hales.ai</p>
      </dialog>, document.body)}
  </>;
}
