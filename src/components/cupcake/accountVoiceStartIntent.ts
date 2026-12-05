import { sessionSnapshot } from './accountSession';

export type VoiceStartIntent = Readonly<{ generation: number; expiresAt: number }>;

const issued = new WeakSet<VoiceStartIntent>();
const INTENT_LIFETIME_MS = 10_000;

/** Call only from a deliberate Talk click. The intent stays in memory. */
export function createVoiceStartIntent(event: Pick<Event, 'isTrusted'>): VoiceStartIntent | null {
  const { identity, generation } = sessionSnapshot();
  if (!event.isTrusted || !identity) return null;
  const intent = Object.freeze({ generation, expiresAt: performance.now() + INTENT_LIFETIME_MS });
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
