import { useEffect, useState, useSyncExternalStore } from 'react';
import { accountData, sessionSnapshot, subscribeSession } from './accountSession';
import { DescriptionNutrition, type MealReview, type MealTotals } from './DescriptionNutrition';
import { notifyMealLogged } from './dataChanges';
import { MealDialog } from './MealDialog';
import { mealTimeLabel } from './nutritionModel';

type Draft = { requestId:string; status:'pending'|'saved'|'expired'; description?:string; consumedAt?:string; total?:MealTotals; mealId?:string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const routeDraft = () => new URLSearchParams(location.search).get('mealDraft') ?? '';
const subscribeRoute = (changed:()=>void) => {
  window.addEventListener('popstate', changed);
  return () => window.removeEventListener('popstate', changed);
};
function closeReview() {
  const url = new URL(location.href);
  url.searchParams.delete('mealDraft');
  history.replaceState(history.state, '', url);
  window.dispatchEvent(new PopStateEvent('popstate', {state:history.state}));
}

function Review({requestId}:{requestId:string}) {
  const [draft, setDraft] = useState<Draft|null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setFailed(false);
      try {
        const {draft} = await accountData<{draft:Draft}>({action:'recap_meal_draft_get', requestId},controller.signal);
        if (draft?.requestId !== requestId || !['pending','saved','expired'].includes(draft.status)) throw Error('Invalid draft');
        if (draft.status === 'pending' && (!draft.description?.trim() || draft.description.length > 300 ||
          !draft.consumedAt || !/(?:Z|[+-]\d\d:\d\d)$/.test(draft.consumedAt) || !Number.isFinite(Date.parse(draft.consumedAt)))) throw Error('Incomplete draft');
        if (!controller.signal.aborted) setDraft(draft);
      } catch { if (!controller.signal.aborted) setFailed(true); }
    }
    void load();
    return () => controller.abort();
  }, [requestId, revision]);
  async function save({description,estimateId,autoApplyEstimate,generateIllustration}:MealReview & {generateIllustration?:true}) {
    const result = await accountData<{draft:Draft;mealId:string}>({
      action:'recap_meal_draft_save', requestId, description,
      ...(estimateId ? {descriptionEstimateId:estimateId} : {}),
      ...(autoApplyEstimate ? {autoApplyEstimate} : {}),
      ...(generateIllustration ? {generateIllustration} : {}),
    });
    if (result.draft?.requestId !== requestId || result.draft.status !== 'saved' || !result.mealId ||
        (result.draft.mealId && result.mealId !== result.draft.mealId)) throw Error('Save unconfirmed. Check meal save to try again.');
    setDraft(result.draft);
    notifyMealLogged(result.mealId);
  }
  return <MealDialog open onClose={closeReview} heading="Review meal" closeLabel="Close meal review">
    {failed ? <p role="alert">This meal draft couldn’t be opened in this account. <button type="button" className="cc-text-button" onClick={()=>retry(n=>n+1)}>Try again</button></p>
      : !draft ? <p role="status">Opening meal draft…</p>
      : draft.status === 'expired' ? <p>This meal draft has expired.</p>
      : draft.status === 'saved' ? <><p role="status">This meal is saved in Food.</p><button type="button" className="cc-secondary" onClick={closeReview}>Done</button></>
      : <><p className="cc-muted cc-small">Eaten {mealTimeLabel(draft.consumedAt)}</p>
        <DescriptionNutrition seed={'recap-meal-'+requestId} description={draft.description!} reported={draft.total} editable remoteDraft onSave={save} onDismiss={closeReview}/></>}
  </MealDialog>;
}

/** An opaque link opens the signed-in account's saved draft. Opening it only reads. */
export function RemoteMealReview() {
  const id = useSyncExternalStore(subscribeRoute, routeDraft, ()=>'');
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return session.identity && id && uuid.test(id) ? <Review key={session.generation+':'+id} requestId={id}/> : null;
}
