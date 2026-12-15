import { assertStorageScope, captureStorageScope, type StorageScope } from './personalStorage';

export type PhotoIntent = { request_id: string; image: string; consumed_at: string; photo_taken_at: string | null; photo_time_basis: 'file_last_modified' | 'user_entered' | 'unknown'; confirm_consumed: true; estimate_visible_portion: true; note?: string; attach_to_meal_id?: string; same_meal_as?: string; meal_kind?: 'snack' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mealId = /^meal_[a-f0-9]{32}$/;
export function validPhotoIntent(value: unknown): value is PhotoIntent {
  const row = value as PhotoIntent;
  return !!row && uuid.test(row.request_id) && typeof row.image === 'string' && row.image.length <= 1_700_000 && /^data:image\/(jpeg|png|webp);base64,/.test(row.image)
    && typeof row.consumed_at === 'string' && Number.isFinite(Date.parse(row.consumed_at)) && /(Z|[+-]\d\d:\d\d)$/.test(row.consumed_at)
    && (row.attach_to_meal_id === undefined || mealId.test(row.attach_to_meal_id))
    && (row.same_meal_as === undefined || row.attach_to_meal_id === undefined && mealId.test(row.same_meal_as))
    && (row.meal_kind === undefined || row.meal_kind === 'snack' && row.same_meal_as === undefined && row.attach_to_meal_id === undefined)
    && row.confirm_consumed === true && row.estimate_visible_portion === true && (row.note === undefined || typeof row.note === 'string' && row.note.length <= 1000)
    && (row.photo_time_basis === 'unknown' ? row.photo_taken_at === null : ['file_last_modified', 'user_entered'].includes(row.photo_time_basis) && typeof row.photo_taken_at === 'string' && Number.isFinite(Date.parse(row.photo_taken_at)));
}
const choiceKey = (id: string) => 'choice:' + id;
type PendingChoice = { request_id: string; choice: PhotoIntent };
function isPendingChoice(value: unknown): value is PendingChoice {
  const row = value as PendingChoice | undefined;
  return !!row && validPhotoIntent(row.choice) && row.request_id === choiceKey(row.choice.request_id) && !row.choice.attach_to_meal_id && !row.choice.same_meal_as;
}
/** Browser recovery is bound to the account captured when the component mounted. */
export function photoDraftStore() {
  const scope: StorageScope = captureStorageScope();
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    assertStorageScope(scope);
    const request = indexedDB.open(scope.namespace + 'cupcake-food-photos-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'request_id' });
    request.onerror = () => reject(Error('Browser photo recovery is unavailable. No upload was started.'));
    request.onblocked = () => reject(Error('Close other photo windows and try again. No upload was started.'));
    request.onsuccess = () => { try { assertStorageScope(scope); resolve(request.result); } catch (error) { request.result.close(); reject(error); } };
  });
  async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, done: (value: T) => void) => void) {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      let value: T;
      const tx = db.transaction('drafts', mode);
      tx.oncomplete = () => { db.close(); try { assertStorageScope(scope); resolve(value); } catch (error) { reject(error); } };
      tx.onerror = tx.onabort = () => { db.close(); reject(Error('Your photo recovery could not be saved. No new upload was started.')); };
      try { assertStorageScope(scope); run(tx.objectStore('drafts'), result => { value = result; }); } catch (error) { tx.abort(); reject(error); }
    });
  }
  const recover = () => transaction<{ uploads: PhotoIntent[]; choices: PhotoIntent[] }>('readonly', (store, done) => {
    const query = store.getAll();
    query.onsuccess = () => done({
      uploads: query.result.filter(validPhotoIntent),
      choices: query.result.filter(isPendingChoice).map(row => row.choice),
    });
  });
  return {
    recover,
    listRequestIds: () => transaction<string[]>('readonly', (store, done) => {
      const query = store.getAllKeys();
      query.onsuccess = () => done(query.result.filter((key): key is string => typeof key === 'string' && uuid.test(key)));
    }),
    list: async () => (await recover()).uploads,
    // Preserve the prepared bytes before looking for nearby meals. The wrapped row is
    // deliberately not a valid upload until the owner or the normal no-match path files it.
    stage: (photo: PhotoIntent) => transaction<{ photo: PhotoIntent; submitted: boolean }>('readwrite', (store, done) => {
      if (!validPhotoIntent(photo) || photo.meal_kind || photo.attach_to_meal_id || photo.same_meal_as) throw Error('Invalid meal capture.');
      const uploaded = store.get(photo.request_id);
      const waiting = store.get(choiceKey(photo.request_id));
      waiting.onsuccess = () => {
        const existing = uploaded.result ?? waiting.result;
        if (existing !== undefined) {
          const submitted = validPhotoIntent(existing);
          const prior = submitted ? existing : isPendingChoice(existing) ? existing.choice : undefined;
          if (!prior || prior.image !== photo.image) { store.transaction.abort(); return; }
          done({photo: prior, submitted});
          return;
        }
        const count = store.count();
        count.onsuccess = () => {
          if (count.result >= 20) { store.transaction.abort(); return; }
          store.add({request_id: choiceKey(photo.request_id), choice: photo});
          done({photo, submitted: false});
        };
      };
    }),
    save: (intent: PhotoIntent) => transaction<void>('readwrite', (store, done) => {
      if (!validPhotoIntent(intent)) throw Error('The photo request could not be confirmed.');
      const uploaded = store.get(intent.request_id);
      const waiting = store.get(choiceKey(intent.request_id));
      waiting.onsuccess = () => {
        if (uploaded.result !== undefined) {
          if (JSON.stringify(uploaded.result) !== JSON.stringify(intent)) { store.transaction.abort(); return; }
          store.delete(choiceKey(intent.request_id));
          done(undefined);
          return; // Identical retry uses the existing immutable intent.
        }
        const capture = { ...intent };
        delete capture.meal_kind;
        delete capture.attach_to_meal_id;
        delete capture.same_meal_as;
        if (!isPendingChoice(waiting.result) || JSON.stringify(capture) !== JSON.stringify(waiting.result.choice)) {
          store.transaction.abort(); return;
        }
        store.add(intent);
        store.delete(choiceKey(intent.request_id));
        done(undefined);
      };
    }),
    reopenRejectedCourse: (intent: PhotoIntent) => transaction<PhotoIntent>('readwrite', (store, done) => {
      const uploaded = store.get(intent.request_id);
      uploaded.onsuccess = () => {
        if (!intent.same_meal_as || JSON.stringify(uploaded.result) !== JSON.stringify(intent)) { store.transaction.abort(); return; }
        const capture = { ...intent };
        delete capture.same_meal_as;
        store.delete(intent.request_id);
        store.add({ request_id: choiceKey(intent.request_id), choice: capture });
        done(capture);
      };
    }),
    discardChoice: (id: string) => transaction<void>('readwrite', (store, done) => {
      store.delete(choiceKey(id)); done(undefined);
    }),
    remove: (id: string) => transaction<void>('readwrite', (store, done) => {
      store.delete(id); store.delete(choiceKey(id)); done(undefined);
    }),
  };
}
