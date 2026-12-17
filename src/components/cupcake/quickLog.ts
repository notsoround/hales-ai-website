/** A Clock action carries the displayed period and, when selected, the exact charge. */
export type QuickLogContext = {
  start?: string;
  end?: string;
  transactionId?: string;
  merchant?: string | null;
  amountCents?: number;
  day?: string;
};

type Mode = 'note' | 'record' | 'hold' | 'type';
type FinishHold = (cancelled: boolean) => void;
type Opener = (trigger: HTMLElement, context: QuickLogContext, mode: Mode) => FinishHold | undefined;

// Only a mounted, signed-in account shell can accept these gestures. No transcript,
// action or microphone request is queued across a lock or a change of account.
let opener: Opener | undefined;
export function bindQuickLog(handler: Opener) {
  opener = handler;
  return () => { if (opener === handler) opener = undefined; };
}

export function openQuickLog(trigger: HTMLElement, context: QuickLogContext = {}, mode: Mode = 'record') {
  if (!context.day && !context.start && !context.end) {
    // A dock hold from historical Clock must retain the same period as the score button.
    const clock = trigger.closest('.cc-app')?.querySelector<HTMLElement>('[data-quick-log-start][data-quick-log-end]');
    const {quickLogStart: start, quickLogEnd: end} = clock?.dataset ?? {};
    if (start && end) context = { ...context, start, end };
  }
  return opener?.(trigger, context, mode);
}
