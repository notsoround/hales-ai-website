import { useEffect, useRef, useState } from 'react';
import { photoDraftStore } from '../accountFoodPhotoDraft';
import { accountData, AccountRequestError, sessionSnapshot } from '../accountSession';
import { notifyDataChanged } from '../dataChanges';
import type { NutritionHistory } from '../nutritionModel';

type PhotoStatus = { request: { request_id: string; meal_id: string; status: string } };

/** Food can unmount before its worker finishes. Today follows the original request without uploading a photo. */
export function useSubmittedMealPhotos(history: NutritionHistory | null) {
  const [processingFor, setProcessingFor] = useState<number | null>(null);
  const latest = useRef(history);
  latest.current = history;
  const { generation, identity } = sessionSnapshot();
  const owner = identity?.account_id;
  useEffect(() => {
    if (!owner) return;
    const store = photoDraftStore();
    const controller = new AbortController();
    const finished = new Set<string>();
    const missing = new Set<string>();
    let timer = 0, busy = false, delay = 2500, deadline = 0;

    async function check() {
      if (document.hidden || busy || controller.signal.aborted) return;
      busy = true;
      let again = false, refresh = false, processing = false;
      try {
        // Only keys are needed here; original photos stay in IndexedDB.
        const ids = await store.listRequestIds();
        for (const id of ids) {
          if (document.hidden || controller.signal.aborted) break;
          if (finished.has(id)) continue;
          try {
            const { request } = await accountData<PhotoStatus>(
              { action: 'food_photo_status', request_id: id }, controller.signal);
            if (request?.request_id !== id || !request.meal_id) continue;
            if (request.status === 'queued' || request.status === 'running') {
              again = true;
              processing = true;
            } else {
              finished.add(id);
              if (request.status === 'completed' && !latest.current?.meals.some(meal => meal.id === request.meal_id)) {
                refresh = true;
              }
            }
          } catch (error) {
            // A draft is durable just before upload. Allow that first status read to race acceptance.
            if (error instanceof AccountRequestError && error.code === 'photo_request_not_found') {
              if (missing.has(id)) finished.add(id);
              else { missing.add(id); again = true; }
            } else {
              again = true;
            }
          }
        }
      } catch { /* Private storage can be unavailable. Normal account history still loads. */ }
      finally { busy = false; }
      if (controller.signal.aborted || generation !== sessionSnapshot().generation) return;
      setProcessingFor(processing && Date.now() < deadline ? generation : null);
      if (refresh) notifyDataChanged('food');
      if (again && !document.hidden && Date.now() < deadline) {
        timer = window.setTimeout(check, delay);
        delay = Math.min(15000, delay * 2);
      }
    }

    function resume() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      // A reconnect may have delivered a previously missing request.
      for (const id of missing) finished.delete(id);
      missing.clear();
      deadline = Date.now() + 150000;
      delay = 2500;
      timer = window.setTimeout(check, 750);
    }
    resume();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [owner, generation]);
  return !!owner && processingFor === generation;
}
