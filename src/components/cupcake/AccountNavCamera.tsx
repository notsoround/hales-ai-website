import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AccountCameraContext } from './accountCameraContext';
import { MealCamera, type MealCameraContext } from './MealCamera';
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
  const [camera, setCamera] = useState<{host: HTMLElement; context?: MealCameraContext} | null>(null);
  const host = camera?.host;
  const launch = useCallback((source: HTMLElement, context?: MealCameraContext) => {
    const app = source.closest<HTMLElement>('.cc-app[data-entry="account"]');
    if (!app) return;
    source.focus({preventScroll:true});
    haptic();
    setCamera({host:app,context});
  }, []);
  const [photo, setPhoto] = useState<File | null>(null);

  useEffect(() => {
    if (!photo) return;
    // The destination has mounted, so only its photo listeners receive the handoff.
    queueAccountMealPhoto(photo);
    setPhoto(null);
  }, [photo]);

  useEffect(() => {
    if (!host) return;
    const leave = () => setCamera(null);
    window.addEventListener('popstate', leave);
    return () => window.removeEventListener('popstate', leave);
  }, [host]);

  function open(event: MouseEvent<HTMLDivElement>) {
    const button = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>('.cc-nav button[data-nav="snap"]') : null;
    if (!button) return;
    // The shared shell also uses this button as a Food tab. Account capture opens in place.
    event.stopPropagation();
    launch(button);
  }

  function filePhoto(file: File) {
    const kind = captureLabel(file)?.kind;
    if (kind === 'other') { openCaptureReview(); return; }
    openFood(kind === 'receipt');
    setPhoto(file);
  }

  return <AccountCameraContext.Provider value={launch}><div onClickCapture={open}>{children}
    {host && createPortal(<MealCamera open intent="auto" context={camera?.context} onClose={() => setCamera(null)}
      onOpenFoodLog={() => openFood()} onPhoto={filePhoto} />, host)}
  </div></AccountCameraContext.Provider>;
}
