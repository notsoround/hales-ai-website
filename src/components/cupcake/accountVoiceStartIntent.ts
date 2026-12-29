import { sessionSnapshot } from './accountSession';
import { voiceQuoteBelongsTo, voiceQuoteCanStart, type VoiceClockPeriod, type VoiceConfig } from './accountVoice';

export type VoiceStartIntent = Readonly<{ generation: number; expiresAt: number; displayedQuote: Readonly<VoiceConfig>; clockPeriod?: VoiceClockPeriod }>;

const issued = new WeakSet<VoiceStartIntent>();
export const VOICE_QUOTE_FRESHNESS_MS = 10_000;

/** Call only from an explicitly labeled live call button displaying this quote. */
export function createVoiceStartIntent(event: Event, displayedQuote?: Readonly<VoiceConfig>): VoiceStartIntent | null {
  const { identity, generation } = sessionSnapshot();
  if (!(event instanceof Event) || !event.isTrusted || !identity || !displayedQuote
    || !voiceQuoteBelongsTo(displayedQuote, generation) || !voiceQuoteCanStart(displayedQuote)) return null;
  // Capture only the visible Clock selection at the trusted tap. The server
  // resolves every metric through the authenticated account, even after mic setup.
  const clock = event.target instanceof Element
    ? event.target.closest('.cc-app')?.querySelector<HTMLElement>('.cc-time-workspace[data-quick-log-start][data-quick-log-end]')
    : null;
  const {quickLogStart: start, quickLogEnd: end} = clock?.dataset ?? {};
  const clockPeriod = start && end && clock?.getClientRects().length ? Object.freeze({start,end}) : undefined;
  const intent = Object.freeze({ generation, ...(clockPeriod && {clockPeriod}), expiresAt: performance.now() + VOICE_QUOTE_FRESHNESS_MS,
    displayedQuote: Object.freeze({ ...displayedQuote }) });
  issued.add(intent);
  return intent;
}

export function voiceStartIntentHasOwner(intent: VoiceStartIntent): boolean {
  const { identity, generation } = sessionSnapshot();
  return Boolean(identity && generation === intent.generation);
}

export function voiceStartIntentIsCurrent(intent: VoiceStartIntent): boolean {
  return voiceStartIntentHasOwner(intent) && performance.now() < intent.expiresAt;
}

export function claimVoiceStartIntent(intent: VoiceStartIntent): boolean {
  return issued.delete(intent) && voiceStartIntentIsCurrent(intent);
}
