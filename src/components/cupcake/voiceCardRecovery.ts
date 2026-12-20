import { assertStorageScope, captureStorageScope, personalStorage } from './personalStorage';

export type VoiceCardTurn = { id: string; text?: string; status: string; error?: string; response?: { reply: string } };
export type VoiceCardThread = { id: string; turns: VoiceCardTurn[] };
type Intent = { version: 2; threadId: string; turnId: string; text: string | null };
type Request = (body: Record<string, unknown>) => Promise<{ thread: VoiceCardThread }>;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/** One durable paid-reply intent per saved talk. Account changes abort the
 * captured operation; uncertain requests never turn into a new thread/turn. */
export class VoiceCardRecovery {
  private readonly scope = captureStorageScope();
  private readonly storage = personalStorage('localStorage');
  private readonly key: string;
  private running = false;

  constructor(sessionId: string, private readonly request: Request) {
    this.key = `cupcake-voice-cards-${sessionId}`;
  }

  private check() { assertStorageScope(this.scope); }

  private read(): Intent | null {
    this.check();
    const raw = this.storage.getItem(this.key);
    if (!raw) return null;
    // Earlier releases saved just the thread UUID. Keep that conversation.
    if (UUID.test(raw)) return { version: 2, threadId: raw, turnId: '', text: null };
    let value: Intent;
    try { value = JSON.parse(raw); } catch { throw Error('The saved cards request could not be read. No new request was sent.'); }
    if (value?.version !== 2 || !UUID.test(value.threadId) || !UUID.test(value.turnId)
      || !(value.text === null || (typeof value.text === 'string' && value.text.length <= 8000))) {
      throw Error('The saved cards request could not be read. No new request was sent.');
    }
    return value;
  }

  private save(intent: Intent) {
    this.check();
    this.storage.setItem(this.key, JSON.stringify(intent));
  }

  private thread(intent: Intent, data: { thread: VoiceCardThread }) {
    this.check();
    const thread = data?.thread;
    if (thread?.id !== intent.threadId || !Array.isArray(thread.turns)) throw Error('The saved cards response was not confirmed.');
    // Follow-up answers in Assistant are separate turns. Never attach their
    // proposals or save IDs to the original call.
    const turn = intent.turnId ? thread.turns.find(turn => turn.id === intent.turnId) : thread.turns[0];
    if (!turn && thread.turns.length) throw Error('The original review was not found. No new request was sent.');
    if (turn && intent.text !== null && turn.text !== intent.text) throw Error('The saved cards request has changed. No new request was sent.');
    return { ...thread, turns: turn ? [turn] : [] };
  }

  async load(): Promise<VoiceCardThread | null> {
    const intent = this.read();
    return intent ? this.thread(intent, await this.request({ action: 'quick_chat_get', threadId: intent.threadId })) : null;
  }

  async ask(message: () => Promise<string>): Promise<VoiceCardThread | null> {
    if (this.running) return null;
    this.running = true;
    try {
      let intent = this.read();
      if (!intent) {
        intent = { version: 2, threadId: crypto.randomUUID(), turnId: crypto.randomUUID(), text: null };
        this.save(intent); // BEFORE network; storage failure prevents dispatch.
      }
      const thread = this.thread(intent, await this.request({ action: 'quick_chat_create', threadId: intent.threadId, title: 'Save cards from a voice conversation' }));
      // Existing, queued, failed and uncertain turns are read-only recovery.
      // The normal Assistant offers an explicitly labelled paid regeneration.
      if (thread.turns.length) return thread;
      if (!intent.turnId) {
        intent = { ...intent, turnId: crypto.randomUUID() };
        this.save(intent);
      }
      if (intent.text === null) {
        const text = await message();
        this.check();
        if (!text.trim() || text.length > 8000) throw Error('The cards request could not be prepared.');
        intent = { ...intent, text };
        this.save(intent); // Exact snapshot and message survive a lost reply.
      }
      this.check();
      return this.thread(intent, await this.request({ action: 'quick_chat_begin', threadId: intent.threadId,
        turnId: intent.turnId, text: intent.text, parentTurnId: null }));
    } finally { this.running = false; }
  }
}
