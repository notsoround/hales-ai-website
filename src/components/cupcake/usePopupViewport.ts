import { useLayoutEffect, type RefObject } from 'react';

// Software keyboards can pan or reduce the visible rectangle while 100dvh
// still includes the area behind them. Only adjust an open, fixed overlay.
export function usePopupViewport(ref: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    const viewport = window.visualViewport;
    if (!open || !el || !viewport) return;
    let frame = 0;
    const update = () => {
      const {height, width, offsetLeft, offsetTop} = viewport;
      if (height < 1 || width < 1) return;
      const style = el.style;
      style.setProperty('--popup-top', offsetTop + 'px');
      style.setProperty('--popup-left', offsetLeft + 'px');
      style.setProperty('--popup-height', height + 'px');
      style.setProperty('--popup-width', width + 'px');
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || !el.contains(focused) ||
          !focused.matches('input, textarea, select, [contenteditable=true]')) return;
      const box = el.getBoundingClientRect();
      const field = focused.getBoundingClientRect();
      // Scroll the sheet only. Moving the underlying page also pans iOS.
      if (field.top < box.top + 12) el.scrollTop += field.top - box.top - 12;
      else if (field.bottom > box.bottom - 12) el.scrollTop += field.bottom - box.bottom + 12;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    viewport.addEventListener('resize', schedule);
    viewport.addEventListener('scroll', schedule);
    el.addEventListener('focusin', schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', schedule);
      viewport.removeEventListener('scroll', schedule);
      el.removeEventListener('focusin', schedule);
      for (const edge of ['top', 'left', 'height', 'width']) el.style.removeProperty('--popup-' + edge);
    };
  }, [ref, open]);
}
