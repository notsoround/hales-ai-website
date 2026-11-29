import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MealCamera } from './MealCamera';
import { captureLabel, openCaptureReview, queueAccountMealPhoto } from './accountMealPhotoHandoff';
import { haptic } from './nativeFeel';

function openFood(receipt = false) {
  const url = new URL(location.href);
  url.searchParams.set('tab', 'snap');
  for (const key of ['view', 'receipt', 'transaction', 'receiptTab']) url.searchParams.delete(key);
  if (receipt) url.searchParams.set('view', 'receipts');
  if (url.href !== location.href) {
    history.replaceState({ ...history.state, scroll: window.scrollY }, '');
    history.pushState({ scroll: 0 }, '', url);
  }
  // Also selects Food log when a different Food subtab shares this URL.
  window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
}

/** The account camera is an overlay. Only filing a capture or choosing Food log navigates. */
export function AccountNavCamera({ children }: { children: ReactNode }) {
  const boundary = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);

  useEffect(() => {
    if (!photo) return;
    // The destination has mounted, so only its photo listeners receive the handoff.
    queueAccountMealPhoto(photo);
    setPhoto(null);
  }, [photo]);

  useLayoutEffect(() => {
    const button = boundary.current?.querySelector<HTMLButtonElement>('.cc-app[data-entry="account"] > .cc-nav button[data-nav="snap"]');
    if (!button) return;
    button.setAttribute('aria-label', 'Camera and food log');
    button.title = 'Take a meal or receipt photo, or open the food log';
    return () => {
      button.removeAttribute('aria-label');
      button.removeAttribute('title');
    };
  }, []);

  useEffect(() => {
    if (!host) return;
    const leave = () => setHost(null);
    window.addEventListener('popstate', leave);
    return () => window.removeEventListener('popstate', leave);
  }, [host]);

  function open(event: MouseEvent<HTMLDivElement>) {
    const button = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>('.cc-nav button[data-nav="snap"]') : null;
    const app = button?.closest<HTMLElement>('.cc-app[data-entry="account"]');
    if (!app || !button) return;
    // The shared shell also uses this button as a Food tab. Account capture opens in place.
    event.stopPropagation();
    button.focus({ preventScroll: true });
    haptic();
    setHost(app);
  }

  function filePhoto(file: File) {
    const kind = captureLabel(file)?.kind;
    if (kind === 'other') { openCaptureReview(); return; }
    openFood(kind === 'receipt');
    setPhoto(file);
  }

  return <div ref={boundary} onClickCapture={open}>{children}
    {host && createPortal(<MealCamera open intent="auto" onClose={() => setHost(null)}
      onOpenFoodLog={() => openFood()} onPhoto={filePhoto} />, host)}
  </div>;
}
