// A receipt launcher can be remounted when the bank detail or match deck returns.
export function receiptControlKey(control: HTMLElement | null) {
  return control?.dataset.receiptControl || control?.getAttribute('href') || null;
}

export function restoreReceiptControl(workspace: HTMLElement, key: string) {
  const restore = () => {
    const target = Array.from(workspace.querySelectorAll<HTMLElement>('button[data-receipt-control], a[href]'))
      .find(element => receiptControlKey(element) === key && element.getClientRects().length && !element.matches(':disabled'));
    if (!target) return false;
    target.focus();
    return true;
  };
  if (restore()) return;
  // A bank link may arrive with its purchase. Stop waiting if the user starts doing something else.
  const observer = new MutationObserver(() => { if (restore()) stop(); });
  const stop = () => {
    observer.disconnect();
    document.removeEventListener('pointerdown', stop, true);
    document.removeEventListener('keydown', stop, true);
  };
  observer.observe(workspace, { childList: true, subtree: true });
  document.addEventListener('pointerdown', stop, true);
  document.addEventListener('keydown', stop, true);
  return stop;
}
