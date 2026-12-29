import { usePopupViewport } from './usePopupViewport';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { accountData, accountFoodPhoto, AccountRequestError, assertGeneration, invalidateAccountReads, invalidateNutritionReads, sessionSnapshot } from './accountSession';
import { aiSharing } from './accountMode';
import { receiptWorkspaceUrl } from './receiptNavigation';
import { receiptDraftStore } from './accountReceiptDraft';
import { photoDraftStore, type PhotoIntent } from './accountFoodPhotoDraft';
import { eligibleMealCourse, type AccountMealCourse } from './accountMealCourse';
import { nearbyMealsWithoutPhoto } from './mealOverlap';
import { mealTimeLabel, type FoodHistoryMeal } from './nutritionModel';
import { prepareFoodImage } from './prepareFoodImage';
import { MealTimeInput } from './MealTimeInput';
import { MealCamera } from './MealCamera';
import { MealPhotoScan, PhotoScanMark } from './MealPhotoScan';
import { captureLabel, labelCapture, portionNote, FOOD_CAMERA_REQUESTED, MEAL_PHOTO_QUEUED, queuePreparedReceipt, queueAccountMealPhoto, takeFoodCameraRequest, takeQueuedAccountMealPhoto, type CaptureIntent } from './accountMealPhotoHandoff';
import { CapturePreview } from './camera/CapturePreview';
import { captureStorageScope } from './personalStorage';
import { removeReviewPhoto } from './camera/localCaptureReview';
import { cue } from './feedback';
import { notifyMealLogged, notifyDataChanged } from './dataChanges';
import { photoPrompt, photoDetailQuestion, subscribePhotoReadback } from './photoClarification';
import { shortMealTitle } from './presentationText';
import { PhotoClarificationSheet } from './PhotoClarificationSheet';
import type { FoodMeal } from './DashboardView';
import { useNutritionSnapshot } from './nutritionApi';
import { mealCourses } from './mealCourses';
import './meal-courses.css';
import './account-photo-meal.css';

type PhotoRequest = { request_id: string; attempt: string; meal_id: string; status: 'queued' | 'running' | 'completed' | 'failed' | 'uncertain'; error: string | null; dispatched: boolean };
type ReceiptCorrection = { kind: 'receipt'; receiptId: string; mealId: string };
type PhotoResult = { request: PhotoRequest; meal?: FoodMeal; correction?: ReceiptCorrection };
const states = new Set(['queued', 'running', 'completed', 'failed', 'uncertain']);
const statusRecheckDelays = [1800, 5000, 12000];
function interrupted(cause: unknown) {
  return cause instanceof TypeError || (cause instanceof DOMException && ['AbortError', 'TimeoutError'].includes(cause.name))
    || (cause instanceof AccountRequestError && ['account_read_unavailable', 'photo_upload_unconfirmed'].includes(cause.code));
}
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The photo save could not be confirmed. Check the same request again.';
function validTime(value: string) { const now = Date.now(), time = Date.parse(value); return Number.isFinite(time) && time >= now - 400 * 86400000 && time <= now + 300000; }

type PhotoChoice = { photo: PhotoIntent; meals: FoodHistoryMeal[] | null; course: AccountMealCourse | null };
type PickedPrint = { file: File; kind: 'package' | 'receipt' | 'meal' | null };

/** File picker only. Reuse the same review controls without starting a camera. */
function PickedPrintReview({ photo, close, choose }: { photo: PickedPrint; close: () => void; choose: (file: File) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={dialog} className="cc-cam" aria-label="Review food photo"
    onCancel={event => { event.preventDefault(); close(); }}>
    <CapturePreview file={photo.file} intent="auto" replaceReceipt={false} paused initialKind={photo.kind}
      initialSnack={photo.kind === 'package'} retakeText="Cancel" onRetake={close}
      onChoose={(kind, snack, portion) => {
        labelCapture(photo.file, kind, undefined, snack, portion);
        close(); choose(photo.file);
      }}/>
  </dialog>;
}

// This decision blocks submission. Keep the original staged locally even if the
// person dismisses the sheet, then check the candidates again when they resume.
function PhotoChoiceSheet({ choice, busy, error, onChoose, onDismiss, onDiscard }: {
  choice: PhotoChoice; busy: boolean; error: string;
  onChoose: (photo: PhotoIntent) => void; onDismiss: () => void; onDiscard: () => void;
}) {
  const { photo, meals, course } = choice;
  const label = useId(), description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  usePopupViewport(dialog, true);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    title.current?.focus({ preventScroll: true });
    return () => node.close();
  }, []);
  return <dialog className="cc-photo-clarification cc-photo-choice" ref={dialog} aria-labelledby={label}
    aria-describedby={description} onCancel={event => {
      event.preventDefault(); event.stopPropagation();
      if (!busy) onDismiss();
    }}>
    <div className="cc-photo-clarification__top">
      <img src={photo.image} alt="Selected meal photo"/>
      <button type="button" className="cc-photo-clarification__close" aria-label="Close and keep draft"
        disabled={busy} onClick={onDismiss}><X size={20} aria-hidden="true"/></button>
    </div>
    <h2 ref={title} id={label} tabIndex={-1}>{course ? 'Part of the same meal?' : meals === null ? 'Couldn’t check for a recent meal.' : meals.length ? 'Photo of a meal you already logged?' : 'Ready to log this saved photo?'}</h2>
    <p id={description} className="cc-photo-clarification__meal">
      {course && <><strong>{shortMealTitle(course.description || 'Previous meal')}</strong> · {mealTimeLabel(course.consumedAt, false)}<br/>A new course adds to this meal’s totals.</>}
      {!course && !meals?.length && 'This photo is still a draft on this device.'}
      {!!meals?.length && ' Attaching a photo keeps the original calories.'}
    </p>
    {error && <p role="alert" className="cc-error">{error}</p>}
    <div className="cc-photo-choice-actions">
      {course && <button type="button" className="cc-primary" disabled={busy}
        onClick={() => onChoose({ ...photo, same_meal_as: course.id })}>Add as another course</button>}
      {meals?.map(meal => <button key={meal.id} type="button" className="cc-secondary" disabled={busy}
        onClick={() => onChoose({ ...photo, attach_to_meal_id: meal.id })}>Attach to {shortMealTitle(meal.description)} · {mealTimeLabel(meal.consumedAt, false)}</button>)}
      <div className="cc-photo-new-kind">
        <button type="button" className="cc-secondary" disabled={busy} onClick={() => onChoose(photo)}>Log as a new meal</button>
        <button type="button" className="cc-secondary" disabled={busy}
          onClick={() => onChoose({ ...photo, meal_kind: 'snack' })}>Log as a snack</button>
      </div>
    </div>
    <div className="cc-photo-choice-footer">
      <button type="button" className="cc-text-button" disabled={busy} onClick={onDismiss}>Keep draft</button>
      <button type="button" className="cc-text-button" disabled={busy} onClick={onDiscard}>Discard this draft</button>
    </div>
  </dialog>;
}

function PhotoAllowanceNotice() {
  const [reset, setReset] = useState('');
  useEffect(() => {
    const read = new AbortController();
    void accountData<{ enabled?: boolean; resetsAt?: number }>({ action: 'ai_budget_status' }, read.signal)
      .then(value => {
        if (read.signal.aborted || !value.enabled || typeof value.resetsAt !== 'number') return;
        const date = new Date(value.resetsAt * 1000);
        if (date.getTime() > Date.now()) setReset(date.toLocaleString(undefined, { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' }));
      }).catch(() => { /* A missing allowance summary must never block status or retry. */ });
    return () => read.abort();
  }, []);
  return <div className="cc-photo-allowance" role="status">
    <strong>Photo saved. No calories added.</strong>
    <p>Your AI allowance couldn’t cover the estimate. {reset && <>The allowance resets {reset}. </>}
      Retry this photo later without uploading it again.</p>
  </div>;
}

function SavedPhotoTotals({ receipt }: { receipt: FoodMeal }) {
  const { history, stale } = useNutritionSnapshot();
  const rows = history?.meals || [];
  const entry = stale ? receipt : rows.find(row => row.id === receipt.id) ?? receipt;
  const group = mealCourses(entry, rows, !history?.complete || stale);
  // History is a compact summary. Only the saved record has the question.
  const detail = entry.total?.calories === receipt.total?.calories ? photoDetailQuestion(receipt) : null;
  return <>
    <strong>{entry.description}</strong>
    <p>{(entry.sameMealAs || group) && <span>This course · </span>}{entry.total?.calories == null ? 'Calories unknown' : `${entry.total.calories} kcal (estimate)`}</p>
    {group && <div className="cc-course-receipt"><span>Meal · {group.count}</span><b>{group.amount}</b></div>}
    {detail ? <p className="cc-muted">{detail}</p> : entry.totalIsPartial && <p className="cc-muted">Some nutrition is unknown. Open meal details for the estimate.</p>}
  </>;
}

export function AccountPhotoMeal({ onSaved, onOpenMeal, compact = false, followupActive = true }: {
  compact?: boolean; followupActive?: boolean; onSaved?: () => void; onOpenMeal?: (mealId: string) => void;
}) {
  const [store] = useState(photoDraftStore), [generation] = useState(() => sessionSnapshot().generation);
  const [drafts, setDrafts] = useState<PhotoIntent[]>([]), [intent, setIntent] = useState<PhotoIntent | null>(null);
  const [savedChoices, setSavedChoices] = useState<PhotoIntent[]>([]);
  const [request, setRequest] = useState<PhotoRequest | null>(null), [receipt, setReceipt] = useState<FoodMeal | null>(null);
  const [filedReceipt,setFiledReceipt] = useState<{requestId:string; receiptId:string} | null>(null);
  const [note, setNote] = useState(''), [fileTime, setFileTime] = useState(true), [consumedAt, setConsumedAt] = useState('');
  const [backgroundTick, setBackgroundTick] = useState(0);
  const [recheck, setRecheck] = useState<{id:string; delay:number} | null>(null);
  const rechecks = useRef(new Map<string, number>()), checking = useRef(new Set<string>());
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState(''), [missing, setMissing] = useState(false);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [choice,setChoice] = useState<PhotoChoice | null>(null);
  const [pickedPrint,setPickedPrint] = useState<PickedPrint | null>(null);
  const readingPrint = useRef<AbortController | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [followupMeal, setFollowupMeal] = useState<string | null>(null);
  const [followupNotice, setFollowupNotice] = useState('');
  useEffect(() => {
    if (receipt?.source !== 'account-photo-estimate') return;
    return subscribePhotoReadback(generation, receipt, updated => {
      if (sessionSnapshot().generation !== generation) return;
      setReceipt(previous => previous === receipt ? updated : previous);
      setFollowupNotice('');
    });
  }, [generation, receipt]);
  const [cameraIntent, setCameraIntent] = useState<CaptureIntent>('meal');
  const picker = useRef<HTMLInputElement>(null), sending = useRef(false), alive = useRef(true);
  const completed = useRef(new Set<string>()), terminal = useRef(new Set<string>());
  const offerQuestionFor = useRef<string | null>(null);
  const canOpenFollowup = useRef(followupActive);
  canOpenFollowup.current = followupActive;
  const keptDraft = useRef<string | null>(null), progress = useRef<HTMLDivElement>(null);
  const questionButton = useRef<HTMLButtonElement>(null), receiptHeading = useRef<HTMLHeadingElement>(null);
  const current = useRef<PhotoIntent | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(), onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const active = useCallback(() => { assertGeneration(generation); if (!alive.current) throw new DOMException('The food screen was closed.', 'AbortError'); }, [generation]);
  const reloadDrafts = useCallback(async () => { const saved = await store.recover(); active(); setDrafts(saved.uploads); setSavedChoices(saved.choices); }, [store, active]);

  // Once store.remove commits, both rows are gone. Don't read every other
  // draft (including its photo bytes) before notifying Food about a verified save.
  const dropRemovedDraft = useCallback((id: string) => {
    setDrafts(rows => rows.filter(row => row.request_id !== id));
    setSavedChoices(rows => rows.filter(row => row.request_id !== id));
  }, []);

  const accept = useCallback(async (result: PhotoResult, original: PhotoIntent, foreground = true) => {
    active();
    if (completed.current.has(original.request_id)) return;
    const row = result.request;
    if (!row || row.request_id !== original.request_id || !states.has(row.status) || typeof row.attempt !== 'string' || !row.attempt || typeof row.meal_id !== 'string' || !row.meal_id) throw Error('The photo receipt did not match your request. Check its status again.');
    if (foreground && current.current?.request_id !== original.request_id) return;
    if (['failed', 'uncertain'].includes(row.status)) terminal.current.add(original.request_id);
    if (current.current?.request_id === original.request_id) { setRequest(row); setMissing(false); }
    if (row.status !== 'completed') return;
    if (result.correction) {
      const correction=result.correction;
      if (correction.kind!=='receipt' || correction.mealId!==row.meal_id || !/^receipt_[a-f0-9]{32}$/.test(correction.receiptId))
        throw Error('The receipt correction could not be verified. Check the saved photo again.');
      invalidateAccountReads(['receipt_get']);
      const verified=await accountData<{receipt:{id:string}}>({action:'receipt_get',receiptId:correction.receiptId}); active();
      if (verified.receipt?.id!==correction.receiptId) throw Error('The corrected receipt could not be opened.');
      if (foreground && current.current?.request_id!==original.request_id) return;
      await store.remove(original.request_id); active();
      void removeReviewPhoto(original.request_id,captureStorageScope()).catch(()=>undefined);
      completed.current.add(original.request_id);
      if (current.current?.request_id===original.request_id) setFiledReceipt({requestId:original.request_id,receiptId:correction.receiptId});
      dropRemovedDraft(original.request_id); notifyDataChanged('food'); return;
    }
    if (result.meal?.id !== row.meal_id) throw Error('The completed photo returned no matching meal. Check the saved request again.');
    invalidateNutritionReads();
    const saved = await accountData<{ meal: FoodMeal }>({ action: 'food_get', mealId: row.meal_id }); active();
    if (foreground && current.current?.request_id !== original.request_id) return;
    if (saved.meal?.id !== row.meal_id || saved.meal.source !== 'account-photo-estimate' || saved.meal.logDestination !== 'account-local' || !saved.meal.accountLoggedAt || saved.meal.logState !== 'logged' || saved.meal.countedInTotals !== true || Date.parse(saved.meal.consumedAt || '') !== Date.parse(original.consumed_at)) throw Error('The meal is not yet confirmed in your food log. Check the same request again.');
    if (saved.meal.mealKind !== original.meal_kind || saved.meal.sameMealAs !== original.same_meal_as || (original.same_meal_as && !saved.meal.mealGroupId)) {
      throw Error('The saved course does not match your choice. Check the same request again.');
    }
    await store.remove(original.request_id); active();
    void removeReviewPhoto(original.request_id, captureStorageScope()).catch(() => undefined);
    if (foreground && current.current?.request_id !== original.request_id || completed.current.has(original.request_id)) return;
    completed.current.add(original.request_id);
    if (current.current?.request_id === original.request_id) {
      setReceipt(saved.meal);
      if (foreground && offerQuestionFor.current === original.request_id) {
        offerQuestionFor.current = null;
        if (canOpenFollowup.current && photoPrompt(saved.meal) && document.visibilityState === 'visible'
          && !document.querySelector('dialog[open], [aria-modal="true"]')) setFollowupMeal(saved.meal.id);
      }
    }
    dropRemovedDraft(original.request_id); notifyMealLogged(saved.meal.id); onSavedRef.current?.();
  }, [active, store, dropRemovedDraft]);
  // A lost response can follow a committed upload. Only read the original status.
  // Keep the retry budget per photo even if several successive polls lose connection.
  const recoverConnection = useCallback((original: PhotoIntent, cause: unknown) => {
    const id = original.request_id;
    if (!interrupted(cause) || original.attach_to_meal_id || current.current?.request_id !== id ||
        terminal.current.has(id) || completed.current.has(id)) return false;
    const attempt = rechecks.current.get(id) ?? 0;
    const delay = statusRecheckDelays[attempt];
    setRequest(null);
    if (delay) {
      rechecks.current.set(id, attempt + 1);
      setRecheck({id, delay});
      setError('Photo kept on this device. Rechecking your food log…');
    } else setError('Photo kept on this device. Check it again when you’re connected.');
    return true;
  }, []);
  const check = useCallback(async (original: PhotoIntent) => {
    const id = original.request_id;
    if (!alive.current || sessionSnapshot().generation !== generation || current.current?.request_id !== id ||
        completed.current.has(id) || checking.current.has(id)) return;
    checking.current.add(id);
    setRecheck(null); setError(''); setMissing(false);
    try { await accept(await accountData<PhotoResult>({ action: 'food_photo_status', request_id: original.request_id }), original); }
    catch (cause) {
      if (!alive.current || sessionSnapshot().generation !== generation || current.current?.request_id !== id || completed.current.has(id)) return;
      if (cause instanceof AccountRequestError && cause.code === 'photo_request_not_found') { setRequest(null); setMissing(true); }
      else if (!recoverConnection(original, cause)) setError(errorText(cause));
    } finally { checking.current.delete(id); }
  }, [accept, generation, recoverConnection]);

  useEffect(() => {
    alive.current = true;
    void reloadDrafts().catch(cause => { if (alive.current) setError(errorText(cause)); }).finally(() => { if (alive.current) setLoading(false); });
    return () => { alive.current = false; readingPrint.current?.abort(); clearTimeout(timer.current); };
  }, [reloadDrafts]);
  useEffect(() => { if (!followupActive) setFollowupMeal(null); }, [followupActive]);
  // Only move focus for a new foreground submission. Never scroll a waiting
  // decision, an open conversation or a background completion into view.
  useEffect(() => {
    if (!intent?.request_id || !canOpenFollowup.current || document.hidden ||
        document.querySelector('dialog[open], [aria-modal="true"]')) return;
    progress.current?.focus({ preventScroll: true });
    progress.current?.scrollIntoView({ block: 'center' });
  }, [intent?.request_id]);
  useEffect(() => {
    if (intent && ['queued', 'running'].includes(request?.status || '') && !busy && !error) timer.current = setTimeout(() => { void check(intent); }, 2500);
    return () => clearTimeout(timer.current);
  }, [intent, request, busy, error, check]);

  useEffect(() => {
    if (!intent || !recheck || intent.request_id !== recheck.id || busy) return;
    const resumeCheck = () => {
      if (!document.hidden && navigator.onLine && !sending.current) void check(intent);
    };
    const scheduled = window.setTimeout(resumeCheck, recheck.delay);
    window.addEventListener('online', resumeCheck);
    document.addEventListener('visibilitychange', resumeCheck);
    return () => {
      window.clearTimeout(scheduled);
      window.removeEventListener('online', resumeCheck);
      document.removeEventListener('visibilitychange', resumeCheck);
    };
  }, [intent, recheck, busy, check]);

  // Other photos continue to finish when the owner starts the next meal.
  useEffect(() => {
    const pending = drafts.filter(row => !row.attach_to_meal_id && row.request_id !== intent?.request_id && !terminal.current.has(row.request_id));
    if (!pending.length) return;
    let cancelled = false;
    const scheduled = setTimeout(() => { void (async () => {
      // A long-running request must not keep later saved photos from being checked.
      const start = (backgroundTick * 2) % pending.length;
      for (let offset = 0; offset < Math.min(2, pending.length); offset++) {
        if (cancelled) return;
        const original = pending[(start + offset) % pending.length];
        try { await accept(await accountData<PhotoResult>({ action: 'food_photo_status', request_id: original.request_id }), original, false); }
        catch (cause) { if (cause instanceof AccountRequestError && cause.code === 'photo_request_not_found') terminal.current.add(original.request_id); }
      }
      if (!cancelled && alive.current) setBackgroundTick(value => value + 1);
    })(); }, 10000);
    return () => { cancelled = true; clearTimeout(scheduled); };
  }, [drafts, intent, backgroundTick, accept]);

  const upload = async (original: PhotoIntent) => {
    if (sending.current) return;
    sending.current = true; setBusy(true); setError(''); setMissing(false);
    try {
      active(); await store.save(original); active();
      // Reserve the scan frame before the existing focus effect positions the photo.
      if (!original.attach_to_meal_id) setUploadingId(original.request_id);
      current.current = original; setIntent(original); setChoice(null); await reloadDrafts();
      if (original.attach_to_meal_id) {
        const result = await accountFoodPhoto<{request_id:string; attachedMealId:string}>({...original}); active();
        if (result.request_id !== original.request_id || result.attachedMealId !== original.attach_to_meal_id)
          throw Error('The photo attachment could not be confirmed. Check it again.');
        invalidateNutritionReads();
        const saved = await accountData<{meal:FoodMeal}>({action:'food_get',mealId:result.attachedMealId}); active();
        if (saved.meal?.id !== result.attachedMealId || !saved.meal.imageStored) throw Error('The original photo is not available yet. Check it again.');
        await store.remove(original.request_id); active();
        void removeReviewPhoto(original.request_id,captureStorageScope()).catch(()=>undefined);
        completed.current.add(original.request_id); setReceipt(saved.meal); dropRemovedDraft(original.request_id); notifyDataChanged('food'); onSavedRef.current?.();
      } else await accept(await accountFoodPhoto<PhotoResult>({ ...original }), original);
    }
    catch (cause) {
      if (!alive.current || sessionSnapshot().generation !== generation) return;
      if (cause instanceof AccountRequestError && cause.code === 'photo_course_unavailable' && original.same_meal_as) {
        try {
          const staged = await store.reopenRejectedCourse(original); active();
          current.current = null; setIntent(null);
          await reloadDrafts();
          await checkNearby(staged, false);
          setError(cause.message);
          return;
        } catch (recoveryError) {
          if (alive.current && sessionSnapshot().generation === generation) setError(errorText(recoveryError));
          return;
        }
      }
      if (recoverConnection(original, cause)) return;
      cue('oops');
      setError(errorText(cause)); setMissing(false);
    }
    finally { sending.current = false; if (alive.current) { setUploadingId(null); setBusy(false); } }
  };
  const checkNearby = async (photo: PhotoIntent, allowAutomaticUpload: boolean, snack = false) => {
    let meals: FoodHistoryMeal[] | null = null;
    let course: AccountMealCourse | null = null;
    try {
      const history = await accountData<{meals: FoodHistoryMeal[]; sameMealCandidate?: AccountMealCourse}>({action:'food_history',limit:80});
      if (Array.isArray(history.meals)) meals = nearbyMealsWithoutPhoto(history.meals, Date.parse(photo.consumed_at));
      course = snack ? null : eligibleMealCourse(history.sameMealCandidate, photo.consumed_at);
    } catch { /* The owner can still decide to log a new meal after a failed lookup. */ }
    active();
    if (!meals || meals.length || course || !allowAutomaticUpload) { setChoice({photo, meals, course}); return; }
    sending.current = false;
    await upload(snack ? { ...photo, meal_kind: 'snack' } : photo);
  };
  const reviewChoice = async (photo: PhotoIntent) => {
    if (sending.current) return;
    sending.current = true; setBusy(true); setError('');
    try { await checkNearby(photo, false); }
    catch (cause) { if (alive.current) setError(errorText(cause)); }
    finally { sending.current = false; if (alive.current) setBusy(false); }
  };
  const discardChoice = async (photo: PhotoIntent) => {
    if (sending.current) return;
    sending.current = true; setBusy(true);
    try { await store.discardChoice(photo.request_id); active(); setChoice(null); await reloadDrafts(); }
    catch (cause) { if (alive.current) setError(errorText(cause)); }
    finally { sending.current = false; if (alive.current) setBusy(false); }
  };
  const chooseFile = async (file: File, fromPicker = false) => {
    if (sending.current || choice) return;
    // A direct camera handoff can bypass the receipt's normal dismiss action.
    // Hide controls for the finished photo even if the new file needs review.
    if (receipt) { current.current = null; setIntent(null); }
    setError(''); setReceipt(null); setRequest(null); setMissing(false);
    setFollowupMeal(null); setFollowupNotice(''); offerQuestionFor.current = null;
    const hasFileTime = Number.isFinite(file.lastModified) && file.lastModified >= 946684800000 && file.lastModified <= Date.now() + 300000;
    const photoAt = hasFileTime ? new Date(file.lastModified).toISOString() : null;
    const eatenAt = fileTime ? photoAt || '' : consumedAt;
    if (!validTime(eatenAt)) { setError('Choose when you ate this meal, then select the photo again. Its file time is missing or outside the last 400 days.'); return; }
    sending.current = true; setBusy(true);
    try {
      if (fromPicker && /^image\/(jpeg|png|webp)$/.test(file.type)) {
        // The direct picker skips the camera. Keep a local review when sharing needs approval.
        const abort = new AbortController();
        readingPrint.current = abort;
        const timeout = setTimeout(() => abort.abort(), 20_000);
        try {
          const result = await Promise.race([
            import('./camera/classifyCapture').then(m => m.classifyCapture(file, abort.signal, true)).catch(() => null),
            new Promise<null>(resolve => abort.signal.addEventListener('abort', () => resolve(null), {once:true})),
          ]);
          active();
          if (result === 'package' || result === 'receipt' || result === null) {
            setPickedPrint({file, kind:result});
            return;
          }
          if (aiSharing && !aiSharing.allowed('meals')) {
            setPickedPrint({file, kind:'meal'});
            return;
          }
        } finally { clearTimeout(timeout); readingPrint.current = null; }
      }
      const image = await prepareFoodImage(file); active();
      const label = captureLabel(file);
      const mealNote = [label?.portion && portionNote(label.portion), note.trim()].filter(Boolean).join(' ');
      if (mealNote.length > 1000) throw Error('Shorten the meal note so the serving size fits, then select the photo again.');
      const original: PhotoIntent = { request_id: label?.reviewId || crypto.randomUUID(), image, consumed_at: eatenAt, photo_taken_at: photoAt, photo_time_basis: photoAt ? 'file_last_modified' : 'unknown', confirm_consumed: true, estimate_visible_portion: true, ...(mealNote ? { note: mealNote } : {}) };
      const staged = await store.stage(original); active();
      if (label?.portion && (staged.photo.note !== original.note || (staged.submitted && !!label.snack !== (staged.photo.meal_kind === 'snack')))) {
        throw Error('This photo already has a saved request. Review it in Food before changing the serving. Nothing new was sent.');
      }
      // The draft owns its note and meal time now. A second photo may arrive
      // through the center camera without tapping "Log another photo" first.
      setNote(''); setFileTime(true); setConsumedAt('');
      if (staged.submitted) {
        const previous = staged.photo;
        if (previous.attach_to_meal_id) { sending.current = false; await upload(previous); }
        else { current.current=previous; setIntent(previous); await check(previous); }
        return;
      }
      offerQuestionFor.current = staged.photo.request_id;
      await checkNearby(staged.photo, true, !!label?.snack);
    } catch (cause) { if (alive.current) setError(errorText(cause)); }
    finally { sending.current = false; if (alive.current) setBusy(false); }
  };
  // A photo taken from Today's one-tap camera continues here with the default file time.
  const chooseRef = useRef(chooseFile); chooseRef.current = chooseFile;
  // Food opened from the tab bar starts in the live camera.
  useEffect(() => { if (loading || busy || choice || pickedPrint) return; const open = () => { const intent = takeFoodCameraRequest(); if (intent) { setCameraIntent(intent); setCameraOpen(true); } }; open(); window.addEventListener(FOOD_CAMERA_REQUESTED, open); return () => window.removeEventListener(FOOD_CAMERA_REQUESTED, open); }, [loading, busy, choice, pickedPrint]);
  // The live camera can also hand over a photo while Food is already open.
  useEffect(() => { if (loading || busy || choice || pickedPrint) return; const take = () => { if (sending.current) return; const file = takeQueuedAccountMealPhoto(); if (file) void chooseRef.current(file); }; take(); window.addEventListener(MEAL_PHOTO_QUEUED, take); return () => window.removeEventListener(MEAL_PHOTO_QUEUED, take); }, [loading, busy, choice, pickedPrint]);
  const resume = (original: PhotoIntent) => {
    terminal.current.delete(original.request_id);
    current.current = original;
    setIntent(original); setRequest(null); setReceipt(null); setMissing(false);
    setFollowupNotice(''); setFollowupMeal(null);
    if (original.attach_to_meal_id) void upload(original);
    else void check(original);
  };
  const another = () => { current.current = null; offerQuestionFor.current = null; setFollowupMeal(null); setFollowupNotice(''); setIntent(null); setRequest(null); setReceipt(null); setError(''); setMissing(false); setNote(''); setFileTime(true); setConsumedAt(''); };
  const unsent = !!intent && request?.request_id === intent.request_id && request.status === 'failed' && request.dispatched === false;
  const allowanceBlocked = unsent && request?.error === 'account_budget_exceeded';
  const retry = async () => {
    if (!intent || !unsent || sending.current || checking.current.has(intent.request_id)) return;
    offerQuestionFor.current = intent.request_id;
    sending.current = true; terminal.current.delete(intent.request_id); setBusy(true); setError('');
    try { await accept(await accountData<PhotoResult>({ action: 'food_photo_retry', request_id: intent.request_id }), intent); }
    catch (cause) { if (alive.current && sessionSnapshot().generation === generation && !recoverConnection(intent, cause)) setError(errorText(cause)); }
    finally { sending.current = false; if (alive.current) setBusy(false); }
  };
  const sendReceipt = async () => {
    if (!intent || request?.error !== 'photo_receipt_only' || sending.current) return;
    sending.current = true; setBusy(true); setError('');
    try {
      active();
      const original = { request_id: intent.request_id, image: intent.image, localOnly: true as const };
      await receiptDraftStore().save(original); active();
      await store.remove(intent.request_id); active();
      await reloadDrafts();
      another();
      queuePreparedReceipt(original);
    } catch (cause) {
      if (alive.current && sessionSnapshot().generation === generation) setError(errorText(cause));
    } finally {
      sending.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const receiptOnly = request?.status === 'failed' && request.error === 'photo_receipt_only';
  const nonfood = request?.status === 'failed' && request.error === 'photo_nonfood';
  const input = (ref: typeof picker) => <input ref={ref} aria-label="Choose meal photo file" type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ''; if (file) void chooseFile(file, true); }}/>;
  const isActive = !!(intent || receipt || choice || pickedPrint || busy || error || savedChoices.length);
  const deliver = (file: File) => {
    active();
    if (captureLabel(file)?.kind && captureLabel(file)?.kind !== 'meal') queueAccountMealPhoto(file);
    else void chooseFile(file);
  };
  const resumable = drafts.filter(row => row.request_id !== intent?.request_id);
  const keepChoice = () => {
    if (!choice || sending.current) return;
    const draft = choice.photo;
    keptDraft.current = draft.request_id;
    setSavedChoices(rows => [draft, ...rows.filter(row => row.request_id !== draft.request_id)]);
    setChoice(null); setError('');
  };
  const question = photoPrompt(receipt);
  // Only show the scanner for a live upload or a matching estimate. Attaching a photo,
  // restoring a draft or recovering a lost response must never imply a second estimate.
  const phase = !intent || receipt || error || missing || intent.attach_to_meal_id || filedReceipt?.requestId === intent.request_id
    ? null : request?.request_id === intent.request_id
      ? request.status === 'failed' || request.status === 'uncertain' ? null : request.status
      : uploadingId === intent.request_id ? 'uploading' : null;
  return <section className="cc-card cc-account-photo" data-compact={compact || undefined} data-active={isActive ? 'true' : undefined} aria-label="Photo meal logging">
    {(!compact || intent) && <div className="cc-account-photo-head"><h3>Log a food photo</h3>{!intent && !receipt && <p className="cc-muted cc-small">Snap your plate for an estimate. If there’s a recent meal, you can add a course.</p>}</div>}
    {choice && followupActive && <PhotoChoiceSheet key={choice.photo.request_id} choice={choice} busy={busy} error={error}
      onChoose={photo => void upload(photo)} onDismiss={keepChoice} onDiscard={() => void discardChoice(choice.photo)}/>}
    {!choice && !intent && !receipt && <>
      <div className="cc-snap-actions">{!compact && <button type="button" className="cc-primary" disabled={busy || loading || !fileTime && !validTime(consumedAt)} onClick={() => setCameraOpen(true)}><Camera size={17}/>Take meal photo</button>}<button type="button" className="cc-secondary" disabled={busy || loading || !fileTime && !validTime(consumedAt)} onClick={() => picker.current?.click()}>Choose meal photo</button></div>
      <details className="cc-account-photo-adjustments"><summary>{compact ? 'Portion & meal time' : 'Portions, meal time & how it works'}</summary><div>
        <p className="cc-muted cc-small">For packaged food, tap Food label in the camera or include the serving amount below. Nutrition is estimated. The photo’s file time is used by default.</p>
        <label className="cc-account-photo-option"><input type="checkbox" checked={fileTime} disabled={busy} onChange={event => setFileTime(event.target.checked)}/>Use photo file time for when I ate</label>
        <p className="cc-muted cc-small">File metadata is a time suggestion, not verified capture time.</p>
        {!fileTime && <MealTimeInput value={consumedAt} onChange={setConsumedAt} disabled={busy}/>}
        <label>Portion or meal note (optional)<textarea maxLength={1000} value={note} disabled={busy} rows={2} onChange={event => setNote(event.target.value)} placeholder="For example: half the rice, unsweetened drink…"/></label>
      </div></details>
    </>}
    {pickedPrint && followupActive && <PickedPrintReview photo={pickedPrint} close={() => setPickedPrint(null)} choose={deliver}/>}
    {input(picker)}<MealCamera open={cameraOpen} intent={cameraIntent} onOpenFoodLog={() => undefined} onClose={() => { setCameraOpen(false); setCameraIntent('meal'); }} onPhoto={deliver}/>
    {loading && <p role="status">Checking this device’s saved photo requests…</p>}
    {busy && !phase && !receipt && <p role="status"><PhotoScanMark/>{receiptOnly ? 'Preparing your receipt…' : 'Preparing your photo…'}</p>}
    {intent && <div className="cc-account-photo-progress" data-allowance-blocked={allowanceBlocked || undefined} tabIndex={-1} ref={progress} role="group" aria-label="Meal photo status">
      {phase ? <MealPhotoScan image={intent.image} phase={phase}/> : <img src={intent.image} alt="Selected meal photo"/>}
      <p className="cc-muted">Meal time: {new Date(intent.consumed_at).toLocaleString()}</p>
      {filedReceipt?.requestId===intent.request_id ? <div role="status">Filed as a receipt. No meal counted.{' '}
        <a href={receiptWorkspaceUrl({receipt:filedReceipt.receiptId})}>Open receipt</a></div> : receipt ? <div className="cc-account-photo-receipt">
          <div role="status"><h4 ref={receiptHeading} tabIndex={-1}>{intent.attach_to_meal_id ? 'Photo attached to your logged meal' : intent.same_meal_as ? 'Course added to the same meal' : receipt.mealKind === 'snack' ? 'Snack saved to your food log' : 'Meal saved to your food log'}</h4>
            <SavedPhotoTotals receipt={receipt}/>
            {followupNotice && <p>{followupNotice}</p>}
          </div>
          {followupActive && question && <button ref={questionButton} type="button" className="cc-text-button cc-photo-question-trigger" aria-haspopup="dialog" onClick={() => setFollowupMeal(receipt.id)}>Quick question</button>}
          {onOpenMeal && <button type="button" className="cc-text-button" onClick={() => onOpenMeal(receipt.id)}>Meal details &amp; photo →</button>}
        </div> : <>
        {intent.attach_to_meal_id ? <button type="button" className="cc-secondary" disabled={busy} onClick={()=>void upload(intent)}>Check photo attachment</button> : <>
        {receiptOnly && <><p role="status">This photo shows a receipt. No calories added.</p>
          <button type="button" className="cc-primary" disabled={busy} onClick={() => void sendReceipt()}>Send to Receipts</button></>}
        {nonfood && <p role="status">No food was visible. No calories added.</p>}
        {allowanceBlocked && <PhotoAllowanceNotice/>}
        {request && (request.status === 'failed' || request.status === 'uncertain') && !receiptOnly && !nonfood && !allowanceBlocked && <p role="status">{
          request.status === 'uncertain' ? 'The estimate outcome is uncertain. Check your saved photo without requesting another estimate.'
          : unsent ? 'Photo kept. No calories added. The estimate never started.'
          : 'No calories added. Check the saved photo before trying another estimate.'
        }</p>}
        {missing && <p role="status">The server has no matching request. Send the original photo again using the same request key.</p>}
        {!receiptOnly && !nonfood && <div className="cc-snap-actions">
          {unsent && <button type="button" className="cc-primary" disabled={busy} onClick={() => void retry()}>Retry unsent estimate</button>}
          <button type="button" className="cc-secondary" disabled={busy} onClick={() => void check(intent)}>Check saved photo</button>
          {missing && <button type="button" className="cc-primary" disabled={busy} onClick={() => void upload(intent)}>Retry same upload</button>}
        </div>}</>}
      </>}
      {receipt ? <div className="cc-course-actions">
        <button type="button" className="cc-secondary" disabled={busy} onClick={() => { setCameraIntent('meal'); setCameraOpen(true); }}>
          <Camera size={17} aria-hidden="true"/>Log another photo
        </button>
        <button type="button" className="cc-text-button" disabled={busy} onClick={another}>Done</button>
      </div> : <button type="button" className="cc-secondary" disabled={busy} onClick={another}>{filedReceipt?.requestId===intent.request_id ? 'Log another photo' : allowanceBlocked ? 'Keep for later' : 'Keep this request and log another photo'}</button>}
    </div>}
    {!choice && error && <p role="alert" className="cc-error">{error}</p>}
    {followupActive && receipt && question && followupMeal === receipt.id && <PhotoClarificationSheet meal={receipt} prompt={question}
      onClose={() => setFollowupMeal(null)} returnFocus={() => canOpenFollowup.current ? questionButton.current || receiptHeading.current : null}
      onReadback={(updated, message) => {
        setReceipt(previous => previous?.id === updated.id ? updated : previous);
        setFollowupNotice(message || ''); notifyDataChanged('food'); onSavedRef.current?.();
      }}/>}
    {savedChoices.filter(row => row.request_id !== choice?.photo.request_id).map(row =>
      <button key={row.request_id} type="button" className="cc-secondary" disabled={busy || !!choice} onClick={() => void reviewChoice(row)}
        ref={node => {
          if (node && keptDraft.current === row.request_id) {
            keptDraft.current = null;
            node.focus();
          }
        }}>
        Review unsent meal photo · {mealTimeLabel(row.consumed_at)}
      </button>)}
    {resumable.length > 0 && <details className="cc-account-photo-adjustments">
      <summary>Resume saved photo requests ({resumable.length})</summary>
      <p className="cc-muted cc-small">Check the original request before uploading again. You can retry an unsent estimate here.</p>
      {resumable.map(row => <button key={row.request_id} className="cc-text-button" disabled={busy} onClick={() => resume(row)}>Check meal photo · {new Date(row.consumed_at).toLocaleString()}</button>)}
    </details>}
  </section>;
}
