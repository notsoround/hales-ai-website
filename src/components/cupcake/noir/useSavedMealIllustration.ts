import { useEffect, useState } from 'react';
import { accountData, sessionSnapshot } from '../accountSession';
import { useDataChanged } from '../dataChanges';

type Illustration = { status?: string; dataUrl?: string };
export type MealArtState = 'ready' | 'pending' | 'unavailable';
type Result = { scope: string; url: string | null; state?: MealArtState };
const prefix = 'data:image/webp;base64,';
const maxEncodedLength = 4 * Math.ceil(192 * 1024 / 3);

function previewUrl(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith(prefix)) return null;
  const bytes = value.slice(prefix.length);
  return bytes.length > 0 && bytes.length <= maxEncodedLength && bytes.length % 4 === 0
    && /^[a-z0-9+/]+={0,2}$/i.test(bytes) ? value : null;
}

/** Both dashboards read the asset queued at Save. Reads never ask the provider for another image. */
export function useSavedMealIllustration(mealId: string | null, generation: number) {
  const [revision, setRevision] = useState(0);
  useDataChanged(['food'], () => setRevision(value => value + 1));
  const scope = JSON.stringify([generation, mealId, revision]);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!mealId) return;
    const controller = new AbortController();
    let timer = 0, reads = 0, errors = 0, busy = false, finished = false;
    async function refresh() {
      if (busy || finished || document.hidden || controller.signal.aborted) return;
      window.clearTimeout(timer);
      busy = true;
      try {
        const { illustration } = await accountData<{ illustration?: Illustration }>({ action:'food_meal_illustration', mealId }, controller.signal);
        if (controller.signal.aborted || sessionSnapshot().generation !== generation) return;
        const pending = illustration?.status === 'queued' || illustration?.status === 'running';
        const url = illustration?.status === 'ready' ? previewUrl(illustration.dataUrl) : null;
        const unavailable = ['failed','uncertain','ready'].includes(illustration?.status ?? '') && !url;
        setResult({ scope, url, state: url ? 'ready' : pending ? 'pending' : unavailable ? 'unavailable' : undefined });
        finished = !pending;
        errors = 0;
      } catch {
        errors++;
      } finally {
        busy = false;
        // Slow or interrupted jobs can resume when the person returns to the page.
        if (!finished && !controller.signal.aborted && errors < 3) {
          reads++;
          timer = window.setTimeout(refresh, Math.min(reads * 3000, 30000));
        }
      }
    }
    void refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [mealId, generation, scope]);
  return mealId && result?.scope === scope ? result : null;
}
