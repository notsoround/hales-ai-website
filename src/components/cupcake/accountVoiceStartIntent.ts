import { sessionSnapshot } from './accountSession';
import { voiceQuoteBelongsTo, voiceQuoteCanStart, type VoiceConfig } from './accountVoice';

export type VoiceStartIntent = Readonly<{ generation: number; expiresAt: number; displayedQuote: Readonly<VoiceConfig> }>;

const issued = new WeakSet<VoiceStartIntent>();
const INTENT_LIFETIME_MS = 10_000;

/** Call only from an explicitly labeled live call button displaying this quote. */
export function createVoiceStartIntent(event: Event, displayedQuote?: Readonly<VoiceConfig>): VoiceStartIntent | null {
  const { identity, generation } = sessionSnapshot();
  if (!(event instanceof Event) || !event.isTrusted || !identity || !displayedQuote
    || !voiceQuoteBelongsTo(displayedQuote, generation) || !voiceQuoteCanStart(displayedQuote)) return null;
  const intent = Object.freeze({ generation, expiresAt: performance.now() + INTENT_LIFETIME_MS,
    displayedQuote: Object.freeze({ ...displayedQuote }) });
  issued.add(intent);
  return intent;
}

export function voiceStartIntentIsCurrent(intent: VoiceStartIntent): boolean {
  const { identity, generation } = sessionSnapshot();
  return Boolean(identity && generation === intent.generation && performance.now() < intent.expiresAt);
}

export function claimVoiceStartIntent(intent: VoiceStartIntent): boolean {
  return issued.delete(intent) && voiceStartIntentIsCurrent(intent);
}
