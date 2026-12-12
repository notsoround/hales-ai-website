import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { accountData, sessionSnapshot, subscribeSession } from '../accountSession';
import { useDataChanged } from '../dataChanges';
import { mealDay, mealIsCounted, validDay, type NutritionHistory } from '../nutritionModel';

import { useLab } from '../labsFlags';
import { useSavedMealIllustration } from './useSavedMealIllustration';
import { mealIllustration } from './mealIllustration';

type PhotoRead = { photo?: { dataUrl?: unknown } | null };
const MAX_PHOTOS = 3;
const MAX_THUMBNAIL_BYTES = 50 * 1024;
const NO_PHOTOS: string[] = [];
const NO_THUMBNAILS: ReadonlyMap<string, string> = new Map();

function thumbnailUrl(value: unknown): string | null {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof value !== 'string' || !value.startsWith(prefix)) return null;
  const length = value.length - prefix.length;
  if (length > 4 * Math.ceil(MAX_THUMBNAIL_BYTES / 3) || length % 4 !== 0) return null;
  return /^[a-z\d+/]+={0,2}$/i.test(value.slice(prefix.length)) ? value : null;
}

/** Keep genuine photos in eaten-time order. Only the newest confirmed meal may introduce an illustration. */
export function useDialMealBackdrop(history: NutritionHistory | null, day: string, enabled: boolean) {
  const illustrations = useLab('meal-illustrations');
  const custom = useLab('custom-meal-illustrations');
  const {identity, generation} = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const candidates = useMemo(() => (history?.meals ?? [])
    .filter(meal => meal.id && /(?:Z|[+-]\d\d:\d\d)$/.test(meal.consumedAt ?? '')
      && mealIsCounted(meal) && mealDay(meal) === day)
    .sort((a,b) => Date.parse(b.consumedAt!) - Date.parse(a.consumedAt!) || a.id.localeCompare(b.id)), [history,day]);
  const now = Date.now();
  const eligible = enabled && identity && validDay(day) ? candidates.filter(meal => Date.parse(meal.consumedAt!) <= now) : [];
  const latest = eligible[0];
  const described = latest?.source === 'manual-entry' && !latest.imageStored && latest.description?.trim() ? latest : null;
  const saved = useSavedMealIllustration(described && (described.illustrationRequested || custom) ? described.id : null, generation);
  const illustration = saved?.url ?? (illustrations && described ? mealIllustration(described.description!) : null);
  const selected = new Set<string>();
  for (const meal of eligible) {
    if (meal.imageStored === true) selected.add(meal.id);
    if (selected.size === MAX_PHOTOS - (illustration ? 1 : 0)) break;
  }
  const thumbnails = useMealThumbnails([...selected], enabled && !!history, day);
  const photos = useMemo(() => thumbnails.size ? [...new Set(thumbnails.values())] : NO_PHOTOS, [thumbnails]);
  return { photos, thumbnails, illustration, customArt: saved?.state };
}

/** Return only this session's JPEG previews, keyed by the meals they actually belong to. */
export function useMealThumbnails(ids: string[], enabled: boolean, view: string): ReadonlyMap<string, string> {
  const { generation, identity } = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const [revision, setRevision] = useState(0);
  useDataChanged(['food'], () => setRevision(value => value + 1));
  const selection = JSON.stringify(enabled && identity ? ids : []);
  const confirmedEmpty = enabled && !!identity && ids.length === 0;
  const scope = JSON.stringify([generation, identity?.account_id, view, revision]);
  const cache = useRef({ scope, urls: new Map<string, string>() });
  const [result, setResult] = useState<{ scope: string; selection: string; photos: Map<string, string> } | null>(null);

  useEffect(() => {
    if (cache.current.scope !== scope) {
      cache.current = { scope, urls: new Map() };
      setResult(null);
    }
    const ids: string[] = JSON.parse(selection);
    if (!ids.length) {
      if (confirmedEmpty) {
        cache.current.urls.clear();
        setResult(null);
      }
      return;
    }
    const urls = cache.current.urls;
    for (const id of urls.keys()) if (!ids.includes(id)) urls.delete(id);
    const controller = new AbortController();
    async function read(id: string) {
      if (urls.has(id)) return urls.get(id);
      try {
        const data = await accountData<PhotoRead>({ action: 'food_photo_thumbnail', mealId: id }, controller.signal);
        const url = thumbnailUrl(data.photo?.dataUrl);
        if (url && !controller.signal.aborted) urls.set(id, url);
        return url;
      } catch {
        return null; // Decoration is optional, including on servers without thumbnails.
      }
    }
    void Promise.all(ids.map(read)).then(() => {
      if (!controller.signal.aborted && sessionSnapshot().generation === generation) {
        const photos = new Map<string, string>();
        for (const id of ids) {
          const url = urls.get(id);
          if (url) photos.set(id, url);
        }
        setResult({ scope, selection, photos });
      }
    });
    return () => controller.abort();
  }, [generation, scope, selection, confirmedEmpty]);

  return enabled && identity && result?.scope === scope && result.selection === selection ? result.photos : NO_THUMBNAILS;
}
