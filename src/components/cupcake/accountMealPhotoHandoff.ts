import type { ReceiptPhotoIntent } from './accountReceiptDraft';
import { assertStorageScope, captureStorageScope } from './personalStorage';

export type CaptureKind = 'meal' | 'receipt' | 'other';
export type CaptureIntent = 'auto' | 'meal' | 'receipt';
export type PreviewKind = CaptureKind | 'package';
export type LabelPortion = 'half' | 'one' | 'two' | 'whole';
const labelAmounts = {
  half: 'half a labeled serving', one: '1 labeled serving', two: '2 labeled servings', whole: 'the whole package',
};
// Only explicit taps can create this note. Never pass OCR output as user instructions.
export function portionNote(portion: LabelPortion) {
  return `Packaged food. I ate ${labelAmounts[portion]}. Use Nutrition Facts per serving.`;
}
type Scope = ReturnType<typeof captureStorageScope>;
const labels = new WeakMap<File, { kind: CaptureKind; reviewId?: string; snack?: boolean; portion?: LabelPortion }>();
export function labelCapture(file: File, kind: CaptureKind, reviewId?: string, snack = false, portion?: LabelPortion) {
  labels.set(file, { kind, reviewId, ...(kind === 'meal' ? { snack, portion } : {}) });
}
export const captureLabel = (file: File) => labels.get(file);
export const MEAL_PHOTO_QUEUED = 'cc-account-meal-photo-queued';
export const RECEIPT_PHOTO_QUEUED = 'cc-account-receipt-photo-queued';
export const LOCAL_PHOTOS_CHANGED = 'cc-local-camera-photos-changed';
type Capture = { file: File; kind: CaptureKind; scope: Scope } | { prepared: ReceiptPhotoIntent; kind: 'receipt'; scope: Scope };
const pending: Capture[] = [];

export function queuePreparedReceipt(prepared: ReceiptPhotoIntent) {
  pending.push({prepared, kind:'receipt', scope:captureStorageScope()});
  window.dispatchEvent(new Event(RECEIPT_PHOTO_QUEUED));
}

export function pendingCaptureKind(): CaptureKind | undefined {
  while (pending.length) {
    try { assertStorageScope(pending[0].scope); return pending[0].kind; }
    catch { pending.shift(); }
  }
}
export function isCaptureReviewRoute() {
  const params = new URLSearchParams(location.search);
  return params.get('tab') === 'snap' && params.get('view') === 'review';
}

export function openCaptureReview() {
  const url = new URL(location.href);
  url.searchParams.set('tab', 'snap');
  url.searchParams.set('view', 'review');
  for (const key of ['receipt', 'receiptTab', 'transaction', 'mealDraft']) url.searchParams.delete(key);
  url.hash = '';
  if (url.href !== location.href) {
    history.replaceState({ ...history.state, scroll: window.scrollY }, '');
    history.pushState({ scroll: 0 }, '', url);
  }
  window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
}

/** Also used by Today's existing camera button before switching to Food. */
export function queueAccountMealPhoto(file: File) {
  const kind = captureLabel(file)?.kind || 'meal';
  if (kind === 'other') {
    openCaptureReview();
    window.dispatchEvent(new Event(LOCAL_PHOTOS_CHANGED));
    return;
  }
  pending.push({ file, kind, scope: captureStorageScope() });
  const url = new URL(location.href);
  if (url.searchParams.get('tab') === 'library' && kind !== 'receipt') {
    url.searchParams.set('tab', 'snap');
    for (const key of ['view','receipt','receiptTab','transaction']) url.searchParams.delete(key);
    history.pushState({ scroll: 0 }, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
  window.dispatchEvent(new Event(kind === 'meal' ? MEAL_PHOTO_QUEUED : RECEIPT_PHOTO_QUEUED));
}
function take(kind: CaptureKind) {
  pendingCaptureKind();
  const index = pending.findIndex(row => row.kind === kind);
  if (index < 0) return null;
  const [row] = pending.splice(index,1);
  try { assertStorageScope(row.scope); return row; } catch { return null; }
}
export const takeQueuedAccountMealPhoto = () => {
  const row = take('meal');
  return row && 'file' in row ? row.file : null;
};
export const takeQueuedReceiptPhoto = () => take('receipt');

export const FOOD_CAMERA_REQUESTED = 'cc-account-food-camera-requested';
let requested: CaptureIntent | null = null;
export function requestFoodCamera(intent: CaptureIntent = 'auto') {
  requested = intent;
  const url = new URL(location.href);
  if (url.searchParams.get('view') === 'receipts') {
    // The camera lives in Food log. Preserve the receipt or bank detail in
    // browser history and enter Food without its sibling panel's deep link.
    url.searchParams.set('tab', 'snap');
    for (const key of ['view', 'receipt', 'transaction', 'receiptTab']) url.searchParams.delete(key);
    const state = { scroll: 0 };
    history.pushState(state, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
  }
  window.dispatchEvent(new Event(FOOD_CAMERA_REQUESTED));
}
export function takeFoodCameraRequest() {
  const value = requested; requested = null;
  return value;
}
