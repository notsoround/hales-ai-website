import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { accountData, accountReceiptPhoto, assertGeneration, sessionSnapshot } from './accountSession';
import { receiptDraftStore, type ReceiptPhotoIntent } from './accountReceiptDraft';
import { prepareFoodImage } from './prepareFoodImage';
import { MealCamera } from './MealCamera';
import { ReceiptPhotoScan } from './MealPhotoScan';
import { captureLabel, queueAccountMealPhoto, RECEIPT_PHOTO_QUEUED, takeQueuedReceiptPhoto } from './accountMealPhotoHandoff';
import { removeReviewPhoto } from './camera/localCaptureReview';
import { Archive, RotateCcw } from 'lucide-react';
import './receipt-photo-recovery.css';
import { flushSync } from 'react-dom';
import { captureStorageScope } from './personalStorage';
import { purchaseLinkClick, receiptWorkspaceUrl } from './receiptNavigation';
import type { Receipt } from './receiptMatching';

type SavedReceipt = { id: string; status: string };
type PhotoResponse = { ok: boolean; receipt: SavedReceipt; duplicate: boolean };

const receiptIdFor = (requestId: string) => 'receipt_' + requestId.replace(/-/g, '').toLowerCase();
/** Same history shape as the receipt workspace's own navigation, so its Back returns here. */
function showReceipt(receiptId: string) {
  const href = receiptWorkspaceUrl({ receipt: receiptId });
  if (location.pathname + location.search === href) return;
  history.replaceState({ ...history.state, scroll: window.scrollY }, '');
  history.pushState({ scroll: 0, ccReceiptParent: location.pathname + location.search, ccReceiptPage: href }, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** compact: once the account has saved receipts, start as one "Add receipt" button so the list stays above the fold. */
export function AccountReceiptPhoto({ onSaved, compact = false, focusUpload = false, onExpand }: {
  onSaved: (receiptId: string, receipt: Receipt, image: string) => void;
  compact?: boolean;
  focusUpload?: boolean;
  onExpand?: (expanded: boolean) => void;
}) {
  const [store] = useState(receiptDraftStore);
  const [generation] = useState(() => sessionSnapshot().generation);
  const [drafts, setDrafts] = useState<ReceiptPhotoIntent[]>([]);
  const [archived, setArchived] = useState<ReceiptPhotoIntent[]>([]);
  const [confirmBatch, setConfirmBatch] = useState<ReceiptPhotoIntent[] | null>(null);
  const [recoveryNote, setRecoveryNote] = useState('');
  const [intent, setIntent] = useState<ReceiptPhotoIntent | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadImage, setUploadImage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ id: string; image: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [replacing, setReplacing] = useState<ReceiptPhotoIntent | null>(null);
  const [expanded, setExpanded] = useState(false);
  const optionsId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const recovery = useRef<HTMLElement>(null);
  const takePhoto = useRef<HTMLButtonElement>(null);
  const sending = useRef(false);
  const alive = useRef(true);
  const savedCallback = useRef(onSaved);
  savedCallback.current = onSaved;
  const active = useCallback(() => {
    assertGeneration(generation);
    if (!alive.current) throw new DOMException('The receipt screen was closed.', 'AbortError');
  }, [generation]);
  const reloadDrafts = useCallback(async () => {
    const photos = await store.snapshot();
    active();
    const rows = photos.filter(row => !row.archivedAt);
    setArchived(photos.filter(row => row.archivedAt).sort((a,b) => b.archivedAt! - a.archivedAt!));
    setConfirmBatch(null);
    setDrafts(rows);
    return rows;
  }, [active, store]);

  useEffect(() => {
    alive.current = true;
    void reloadDrafts().then(rows => { if (rows.length) setIntent(rows[rows.length - 1]); })
      .catch(cause => { if (alive.current) setError(cause instanceof Error ? cause.message : 'Receipt photo recovery is unavailable.'); })
      .finally(() => { if (alive.current) setLoading(false); });
    return () => { alive.current = false; };
  }, [reloadDrafts]);

  useEffect(() => {
    if (loading || !focusUpload) return;
    recovery.current?.focus({ preventScroll: true });
    takePhoto.current?.scrollIntoView({ block: 'center' });
  }, [focusUpload, loading]);

  async function finishSavedDraft(original: ReceiptPhotoIntent, receiptId: string, compareOriginal = false) {
    // A direct upload has server-side hash verification. A lost response needs independent evidence.
    const { receipt, image } = await accountData<{ receipt: Receipt; image?: string }>({
      action: 'receipt_get', receiptId, ...(compareOriginal ? { includeImage: true } : {}),
    });
    active();
    if (compareOriginal && (!image || image.split(',')[1] !== original.image.split(',')[1])) {
      throw Error('The saved original differs from this photo.');
    }
    if (receipt?.id !== receiptId || !['saved_unread', 'extracting', 'extraction_failed', 'extracted', 'matched'].includes(receipt.status)) {
      throw Error('The saved receipt could not be confirmed.');
    }
    // Hand the verified account row to the reader before local cleanup. A
    // recovered upload can also be waiting for its first read.
    setSaved({ id: receiptId, image: original.image });
    if (!compareOriginal || receipt.status === 'saved_unread') savedCallback.current(receiptId, receipt, original.image);
    else showReceipt(receiptId);
    await store.removeConfirmed(original);
    active();
    void removeReviewPhoto(original.request_id, captureStorageScope()).catch(() => undefined);
    const remaining = await reloadDrafts();
    setIntent(remaining[remaining.length - 1] || null);
  }

  async function upload(original: ReceiptPhotoIntent) {
    if (sending.current) return;
    sending.current = true; setBusy(true); setError(''); setSaved(null); setUploadImage(original.image);
    try {
      active();
      if (navigator.onLine === false) throw Error('You’re offline. Your photo is kept on this device.');
      const claimed = await store.claimUpload(original);
      active(); setIntent(claimed);
      setDrafts(rows => rows.map(row => row.request_id === claimed.request_id ? claimed : row));
      const response = await accountReceiptPhoto<PhotoResponse>({ request_id: claimed.request_id, image: claimed.image }); active();
      const requestedId = receiptIdFor(original.request_id);
      const receiptId = response.receipt?.id;
      if (response.ok !== true || !/^receipt_[a-f0-9]{32}$/.test(receiptId || '') ||
          (response.duplicate !== true && (receiptId !== requestedId || response.receipt.status !== 'saved_unread'))) {
        throw Error('The saved receipt could not be confirmed. Retry this same photo.');
      }
      await finishSavedDraft(claimed, receiptId);
    } catch (cause) {
      if (alive.current && sessionSnapshot().generation === generation) {
        setError(cause instanceof Error ? cause.message : 'The photo save could not be confirmed. Retry this same photo.');
      }
    } finally { sending.current = false; if (alive.current) { setBusy(false); setUploadImage(''); } }
  }
  async function choose(file?: File, replace?: ReceiptPhotoIntent) {
    if (!file || busy || sending.current) return;
    sending.current = true; setBusy(true); setError(''); setSaved(null);
    try {
      const image = await prepareFoodImage(file); active();
      const original: ReceiptPhotoIntent = replace ? await store.replaceLocal(replace, image)
        : { request_id: captureLabel(file)?.reviewId || crypto.randomUUID(), image, localOnly: true };
      if (!replace) await store.save(original);
      const rows = await reloadDrafts();
      const stored = rows.find(row => row.request_id === original.request_id);
      if (!stored || stored.image !== original.image) throw Error('Reopen the pending photo to see its current version.');
      setIntent(stored);
      sending.current = false;
      await upload(stored);
    } catch (cause) {
      if (alive.current && sessionSnapshot().generation === generation) setError(cause instanceof Error ? cause.message : 'The receipt photo could not be prepared.');
    } finally { sending.current = false; if (alive.current) setBusy(false); }
  }

  // The pending photo may already be saved if only the response was lost; check before opening it.
  async function openPending(original: ReceiptPhotoIntent) {
    if (checking || busy || sending.current) return;
    sending.current = true;
    const receiptId = receiptIdFor(original.request_id);
    setChecking(true); setError('');
    try {
      await finishSavedDraft(original, receiptId, true);
    } catch {
      if (alive.current && sessionSnapshot().generation === generation) setError('Couldn’t confirm this receipt. Your pending photo is kept on this device. Check your connection or retry this same photo.');
    } finally { sending.current = false; if (alive.current) setChecking(false); }
  }

  async function filePhotos(rows: ReceiptPhotoIntent[], archive: boolean) {
    if (!rows.length || sending.current || busy || checking) return;
    sending.current = true;
    setChecking(true); setError(''); setRecoveryNote('');
    try {
      active();
      await store.setArchived(rows, archive);
      active();
      const pending = await reloadDrafts();
      const focus = archive ? intent?.request_id : rows[0].request_id;
      setIntent(pending.find(row => row.request_id === focus) || pending[pending.length - 1] || null);
      setSaved(null);
      setRecoveryNote(archive
        ? (rows.length === 1 ? 'Photo archived on this device.' : rows.length + ' photos archived on this device.')
        : 'Restored to pending. Nothing uploaded.');
    } catch (e) {
      if (alive.current && sessionSnapshot().generation === generation) {
        setError(e instanceof Error ? e.message : 'Could not update these photos.');
        setConfirmBatch(null);
      }
    } finally { sending.current = false; if (alive.current) setChecking(false); }
  }
  const chooseRef = useRef(choose); chooseRef.current = choose;
  const uploadRef = useRef(upload); uploadRef.current = upload;
  useEffect(() => {
    if (busy || loading) return;
    const take = () => {
      if (sending.current) return;
      const captured = takeQueuedReceiptPhoto();
      if (captured && 'prepared' in captured) {
        setIntent(captured.prepared);
        void uploadRef.current(captured.prepared);
      } else if (captured) void chooseRef.current(captured.file);
    };
    take(); window.addEventListener(RECEIPT_PHOTO_QUEUED, take);
    return () => window.removeEventListener(RECEIPT_PHOTO_QUEUED, take);
  }, [busy, loading]);
  // Restored drafts stay recoverable without pushing the filters offscreen. Never hide a live upload or an error.
  const canCollapse = compact && !busy && !checking && !error && !cameraOpen;
  const collapsed = canCollapse && !focusUpload && !expanded && !saved;
  const toggle = (open: boolean) => {
    setConfirmBatch(null); setRecoveryNote('');
    flushSync(() => {
      if (!open) setSaved(null);
      (onExpand ?? setExpanded)(open);
    });
    (open ? takePhoto : addButton).current?.focus();
  };
  return <section ref={recovery} tabIndex={-1} aria-label="Add a receipt">
    {collapsed ? <div className="cc-action-row">
      <button type="button" className="cc-primary" ref={addButton} aria-expanded="false" aria-controls={optionsId} disabled={loading}
        onClick={() => toggle(true)}>Add receipt{drafts.length > 0 && <span>{drafts.length} pending</span>}</button>
    </div> : <>
    <div className="cc-receipt-upload-heading">
      <strong>Add a receipt photo</strong>
      {canCollapse && <button type="button" className="cc-text-button" aria-expanded="true" aria-controls={optionsId} onClick={() => toggle(false)}>Hide</button>}
    </div>
    {!busy && <>
      <p className="cc-muted">Cupcake saves the photo to your account. If you allow AI sharing, Cupcake reads it so you can compare it with bank purchases.</p>
      <div className="cc-action-row" id={optionsId}>
        <button type="button" className="cc-primary" aria-label="Take receipt photo" ref={takePhoto} disabled={busy || checking || loading} onClick={() => { setReplacing(null); setCameraOpen(true); }}>Take photo</button>
        <label className="cc-secondary cc-file">Choose image<input aria-label="Choose receipt image" disabled={busy || checking || loading} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ''; void choose(file); }}/></label>
      </div>
    </>}
    </>}
    <MealCamera open={cameraOpen} intent="receipt" replaceReceipt={!!replacing} onClose={() => { setCameraOpen(false); setReplacing(null); }} onPhoto={file => {
      if (replacing) void choose(file, replacing);
      else if (captureLabel(file)?.kind === 'receipt') void choose(file);
      else queueAccountMealPhoto(file);
    }}/>
    {loading && <p role="status">Checking saved photo requests…</p>}
    {busy && !saved && (uploadImage ? <ReceiptPhotoScan phase="uploading" image={uploadImage} />
      : <p role="status">Preparing your receipt photo…</p>)}
    {saved && <div className="cc-receipt-photo-saved">
      <p role="status">Receipt photo saved to your account.</p>
      <img className="cc-receipt-photo" src={saved.image} alt="Saved receipt photo" />
      <p className="cc-muted">Open this receipt to check the reading. Once it’s read, you can match a bank purchase.</p>
      <div className="cc-action-row">
        <a className="cc-primary" href={receiptWorkspaceUrl({ receipt: saved.id })} onClick={event => purchaseLinkClick(event, () => showReceipt(saved.id))}>Open receipt</a>
      </div>
    </div>}
    {error && <p role="alert" className="cc-error">{error}</p>}
    {!collapsed && recoveryNote && <p className="cc-muted" role="status">{recoveryNote}</p>}
    {!collapsed && !busy && intent && <div className="cc-photo-pending">
      <div className="cc-photo-actions">
        <strong>{drafts.length} pending</strong>
        <button type="button" className="cc-text-button" disabled={checking || busy} onClick={() => void filePhotos([intent], true)}>
          <Archive size={15} aria-hidden="true"/>Archive photo
        </button>
      </div>
      <details className="cc-photo-pending-preview">
        <summary><img className="cc-receipt-photo" src={intent.image} alt="Receipt photo waiting to save" /><span>Tap to zoom</span></summary>
      </details>
      <p className="cc-muted">{intent.localOnly ? 'On this device · ready to send.' : 'Save unconfirmed. Open receipt to check before retrying.'}</p>
      <div className="cc-action-row">
        <button className="cc-secondary" type="button" disabled={busy || checking} onClick={() => void upload(intent)}>{intent.localOnly ? 'Send receipt photo' : 'Retry this photo'}</button>
        {intent.localOnly
          ? <button className="cc-secondary" type="button" disabled={busy || checking} onClick={() => { setReplacing(intent); setCameraOpen(true); }}>Retake receipt photo</button>
          : <button className="cc-secondary" type="button" disabled={busy || checking} onClick={() => void openPending(intent)}>{checking ? 'Checking…' : 'Open receipt'}</button>}
      </div>
    </div>}
    {!collapsed && drafts.length > 1 && <>
      <details className="cc-photo-shelf">
        <summary>Other pending receipt photos ({drafts.length - 1})</summary>
        <div className="cc-photo-tiles">{drafts.filter(row => row.request_id !== intent?.request_id).map((row, index) =>
          <button key={row.request_id} type="button" disabled={busy || checking} onClick={() => {
            setIntent(row); setError(''); setSaved(null); setRecoveryNote(''); setConfirmBatch(null);
            recovery.current?.scrollIntoView({ block: 'start' });
          }}>
            <img src={row.image} alt="" loading="lazy"/>
            <span>Photo {index + 1}</span>
          </button>)}</div>
      </details>
      {confirmBatch ? <div className="cc-photo-batch" role="group" aria-label="Archive pending photos">
        <p>Keep {confirmBatch.length} photos on this device? Restore them anytime under Archived photos. Nothing will be sent.</p>
        <div className="cc-action-row">
          <button type="button" className="cc-secondary" onClick={() => setConfirmBatch(null)} disabled={checking || busy}>Cancel</button>
          <button type="button" className="cc-primary" onClick={() => void filePhotos(confirmBatch, true)} disabled={checking || busy}>Archive {confirmBatch.length} photos</button>
        </div>
      </div> : <button type="button" className="cc-text-button" disabled={busy || checking} onClick={() => setConfirmBatch(drafts)}>Archive all pending photos</button>}
    </>}
    {!collapsed && archived.length > 0 && <details className="cc-photo-shelf">
      <summary>Archived photos ({archived.length})</summary>
      <p className="cc-muted">Only on this device. Restoring a photo won’t upload it.</p>
      <div className="cc-photo-tiles">{archived.map((row, index) =>
        <button key={row.request_id} type="button" aria-label={'Restore photo ' + (index+1)} disabled={busy || checking}
          onClick={() => void filePhotos([row], false)}>
          <img src={row.image} loading="lazy" alt=""/>
          <span><RotateCcw size={13} aria-hidden="true"/>Restore</span>
        </button>)}</div>
    </details>}
  </section>;
}
