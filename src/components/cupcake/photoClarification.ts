import type { FoodMeal } from './DashboardView';

export type PhotoQuestion = { status: 'pending'; revision: number; question: string; options: Array<{ id: string; label: string }> };
// Text-only follow-ups use the normal meal adjustment preview. They never
// become an option ID or a decline on the structured-choice endpoint.
export type PhotoPrompt = PhotoQuestion | { status: 'detail'; question: string };
export type PhotoDeclineReason = 'other' | 'skip';
export type PhotoResolution =
  | { status: 'applied'; revision: number; selectedOptionId: string }
  | { status: 'skipped'; revision: number; selectedOptionId: null; declineReason: PhotoDeclineReason };
export type PhotoClarification = PhotoQuestion | PhotoResolution;

const optionId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(value);
const visibleText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value === value.trim() && value.length > 0 && [...value].length <= max && !/\p{Cc}/u.test(value);

export function readPhotoClarification(value: unknown): PhotoClarification | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision) || row.revision < 0) return null;
  if (row.status === 'applied' && optionId(row.selectedOptionId)) {
    return { status: row.status, revision: row.revision, selectedOptionId: row.selectedOptionId };
  }
  if (row.status === 'skipped' && row.selectedOptionId === null && (row.declineReason === 'other' || row.declineReason === 'skip')) {
    return { status: row.status, revision: row.revision, selectedOptionId: null, declineReason: row.declineReason };
  }
  if (row.status !== 'pending' || !visibleText(row.question, 100) || !Array.isArray(row.options)
    || row.options.length < 2 || row.options.length > 4) return null;
  const ids = new Set<string>(), labels = new Set<string>();
  const options: PhotoQuestion['options'] = [];
  for (const choice of row.options) {
    if (!choice || typeof choice !== 'object' || !optionId(choice.id) || !visibleText(choice.label, 40)) return null;
    const label = choice.label.toLocaleLowerCase();
    if (ids.has(choice.id) || labels.has(label) || label === 'other' || label === 'skip') return null;
    ids.add(choice.id); labels.add(label); options.push({ id: choice.id, label: choice.label });
  }
  return { status: 'pending', revision: row.revision, question: row.question, options };
}

export function pendingPhotoQuestion(meal: FoodMeal | null | undefined) {
  if (meal?.source !== 'account-photo-estimate' || meal.logState !== 'logged' || meal.countedInTotals !== true) return null;
  const clarification = readPhotoClarification(meal.photoClarification);
  return clarification?.status === 'pending' ? clarification : null;
}

/** Only display a short, plain question. Never offer another question on
 * a previously answered, skipped, adjusted or malformed choice. */
export function photoDetailQuestion(meal: FoodMeal | null | undefined) {
  if (meal?.source !== 'account-photo-estimate' || meal.logState !== 'logged' || meal.countedInTotals !== true
    || (meal.needsClarification !== true && meal.total?.calories !== null) || meal.photoClarification || meal.adjustment?.adjusted) return null;
  const text = meal.clarification;
  if (visibleText(text, 140) && /^(?:how|what|which|did|was|were|is|are)\b[^?<>@/:]*\?$/i.test(text)
    && !/\p{Cf}|\w\.\w/u.test(text)) return text;
  return 'What was in it, and how much did you eat?';
}

export function photoPrompt(meal: FoodMeal | null | undefined): PhotoPrompt | null {
  const choice = pendingPhotoQuestion(meal);
  if (choice) return choice;
  const detail = photoDetailQuestion(meal);
  return detail && meal?.adjustment?.editable === true ? { status: 'detail', question: detail } : null;
}

export function samePhotoMeal(original: FoodMeal, returned: FoodMeal | undefined): returned is FoodMeal {
  return !!returned && returned.id === original.id && returned.source === original.source
    && returned.sameMealAs === original.sameMealAs && returned.mealGroupId === original.mealGroupId
    && returned.logState === 'logged' && returned.countedInTotals === true;
}

// Share the already verified food_get with the mounted receipt only. No
// persistent copy, DOM event carrying private data, or second network read.
type PhotoReadback = (generation: number, meal: FoodMeal) => void;
const listeners = new Set<PhotoReadback>();
export function subscribePhotoReadback(generation: number, receipt: FoodMeal, apply: (meal: FoodMeal) => void) {
  const accept: PhotoReadback = (owner, updated) => {
    if (generation === owner && samePhotoMeal(receipt, updated)) apply(updated);
  };
  listeners.add(accept);
  return () => { listeners.delete(accept); };
}
export function publishPhotoReadback(generation: number, updated: FoodMeal) {
  for (const accept of listeners) accept(generation, updated);
}
