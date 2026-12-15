import { assertStorageScope, captureStorageScope } from './personalStorage';

export const RECEIPT_DRAFTS_CHANGED = 'cc-account-receipt-drafts-changed';
export type ReceiptPhotoIntent = { request_id: string; image: string; localOnly?: true; savedAt?: number; archivedAt?: number; revision?: number };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validIntent(value: unknown): value is ReceiptPhotoIntent {
  const intent = value as ReceiptPhotoIntent;
  return !!intent && uuid.test(intent.request_id) && typeof intent.image === 'string'
    && intent.image.length <= 1_700_000 && /^data:image\/(jpeg|png|webp);base64,/.test(intent.image);
}

/** Keep the exact pending photo with its original account until its save is confirmed. */
export function receiptDraftStore() {
  const scope = captureStorageScope();
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    assertStorageScope(scope);
    const request = indexedDB.open(scope.namespace + 'cupcake-receipt-photos-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'request_id' });
    request.onerror = () => reject(Error('Receipt photo recovery is unavailable. The upload did not start.'));
    request.onblocked = () => reject(Error('Close other receipt windows and try again.'));
    request.onsuccess = () => {
      try { assertStorageScope(scope); resolve(request.result); }
      catch (error) { request.result.close(); reject(error); }
    };
  });
  async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, done: (value: T) => void) => void) {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      let result: T;
      const tx = db.transaction('drafts', mode);
      tx.oncomplete = () => { db.close(); try { assertStorageScope(scope); resolve(result); } catch (error) { reject(error); } };
      tx.onerror = tx.onabort = () => { db.close(); reject(Error('The receipt photo could not be saved on this device.')); };
      try { assertStorageScope(scope); run(tx.objectStore('drafts'), value => { result = value; }); }
      catch (error) { tx.abort(); reject(error); }
    });
  }
  const changed = () => { window.dispatchEvent(new Event(RECEIPT_DRAFTS_CHANGED)); };
  const stale = 'This photo changed in another window. Reopen Receipts to refresh.';
  const limit = 20;
  function same(current: unknown, expected: ReceiptPhotoIntent): current is ReceiptPhotoIntent {
    return validIntent(current) && current.request_id === expected.request_id && current.image === expected.image &&
      current.localOnly === expected.localOnly && current.archivedAt === expected.archivedAt &&
      (current.revision ?? 0) === (expected.revision ?? 0);
  }
  function snapshot() {
    return transaction<ReceiptPhotoIntent[]>('readonly', (store, done) => {
      const request = store.getAll();
      request.onsuccess = () => done(request.result.filter(validIntent)
        .sort((a, b) => (a.savedAt ?? 0) - (b.savedAt ?? 0)));
    });
  }
  // One transaction for the reviewed set. A capture made after confirmation stays active.
  async function setArchived(expected: ReceiptPhotoIntent[], archived: boolean) {
    if (!expected.length || new Set(expected.map(row => row.request_id)).size !== expected.length) throw Error(stale);
    const message = await transaction<string>('readwrite', (store, done) => {
      const all = store.getAll();
      all.onsuccess = () => {
        const rows: ReceiptPhotoIntent[] = all.result.filter(validIntent);
        if (!archived && rows.filter(row => !row.archivedAt).length + expected.length > limit) {
          done('Review a pending photo first. There’s room for 20 at a time.'); return;
        }
        for (const photo of expected) {
          const current = rows.find(row => row.request_id === photo.request_id);
          if (!same(current, photo) || !!current.archivedAt === archived) { done(stale); return; }
        }
        const now = Date.now();
        for (const photo of expected) {
          const next = { ...photo, revision: (photo.revision ?? 0) + 1 };
          if (archived) next.archivedAt = now;
          else delete next.archivedAt;
          store.put(next);
        }
        done('');
      };
    });
    if (message) throw Error(message);
    changed();
  }
  // Serialize retakes and uploads across tabs. Old drafts and ambiguous requests may already exist on the server.
  async function claimOrReplace(expected: ReceiptPhotoIntent, newImage?: string) {
    const next: ReceiptPhotoIntent = newImage === undefined
      ? { request_id: expected.request_id, image: expected.image }
      : { request_id: expected.request_id, image: newImage, localOnly: true };
    if (!validIntent(next)) throw Error('The receipt photo is invalid.');
    const updated = await transaction<boolean>('readwrite', (store, done) => {
      const request = store.get(expected.request_id);
      request.onsuccess = () => {
        const current = request.result;
        if (!same(current, expected) || current.archivedAt || (newImage !== undefined && current.localOnly !== true)) {
          done(false); return;
        }
        next.savedAt = current.savedAt ?? Date.now();
        next.revision = (current.revision ?? 0) + 1;
        store.put(next); done(true);
      };
    });
    if (!updated) throw Error('This receipt changed in another window. Reopen the pending photo before continuing.');
    return next;
  }
  return {
    snapshot, setArchived,
    count: async () => (await snapshot()).filter(row => !row.archivedAt).length,
    list: async () => (await snapshot()).filter(row => !row.archivedAt),
    claimUpload: (intent: ReceiptPhotoIntent) => claimOrReplace(intent),
    replaceLocal: (intent: ReceiptPhotoIntent, image: string) => claimOrReplace(intent, image),
    save: (intent: ReceiptPhotoIntent) => transaction<void>('readwrite', (store, done) => {
      if (!validIntent(intent) || intent.archivedAt) throw Error('The receipt photo request is invalid.');
      const existing = store.get(intent.request_id);
      existing.onsuccess = () => {
        if (existing.result) {
          if (validIntent(existing.result) && !existing.result.archivedAt && existing.result.image === intent.image) { done(undefined); return; }
          store.transaction.abort(); return;
        }
        const request = store.getAll();
        request.onsuccess = () => {
          if (request.result.filter(row => !row.archivedAt).length >= limit) { store.transaction.abort(); return; }
          store.put({ ...intent, savedAt: Date.now() }); done(undefined);
        };
      };
    }).then(changed),
    removeConfirmed: async (expected: ReceiptPhotoIntent) => {
      const removed = await transaction<boolean>('readwrite', (store, done) => {
        const request = store.get(expected.request_id);
        request.onsuccess = () => {
          if (!same(request.result, expected) || request.result.archivedAt || request.result.localOnly) { done(false); return; }
          store.delete(expected.request_id); done(true);
        };
      });
      if (!removed) throw Error(stale);
      changed();
    },
  };
}
