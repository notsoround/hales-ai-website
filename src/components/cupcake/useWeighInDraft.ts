import { useEffect, useRef } from 'react';
import { sessionSnapshot } from './accountSession';
import { recordQuickWeight } from './weightApi';

// One logical request per open weigh-in. A network failure can occur *after*
// the write, so retry the exact request, including its original observation time.
// Only retain it in memory and discard it on success, cancel or a different draft.
export function useWeighInDraft(open=true) {
  const pending = useRef<{ id: string; at: string; lb: number; owner?: string } | null>(null);
  const inFlight = useRef(false);
  useEffect(() => { if (!open) pending.current = null; }, [open]);
  return {
    reset() { pending.current = null; },
    async save(lb: number) {
      if (inFlight.current) return false;
      const owner = sessionSnapshot().identity?.account_id;
      if (!pending.current || pending.current.lb !== lb || pending.current.owner !== owner) {
        pending.current = {id: crypto.randomUUID(), at: new Date().toISOString(), lb, owner};
      }
      const attempt = pending.current;
      inFlight.current = true;
      try {
        await recordQuickWeight(lb, attempt.at, attempt.id);
        if (pending.current === attempt) pending.current = null;
        return true;
      } finally {
        inFlight.current = false;
      }
    },
    get saving() { return inFlight.current; },
  };
}
