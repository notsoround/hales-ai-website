import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import './noir/noir-pages.css';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { MealCaloriesEditor } from './MealCaloriesEditor';
import { QuickWorkoutRecovery } from './QuickWorkoutRecovery';
import { MealExplanationEditor } from './MealExplanationEditor';
import { DescriptionNutrition } from './DescriptionNutrition';
import { notifyDataChanged, useDataChanged } from './dataChanges';
import { MealDialog } from './MealDialog';
import { shortMealTitle, sourceLabel } from './presentationText';
import type { FoodMeal } from './DashboardView';
import { libraryRequest } from './library';
import { MealCourseBreakdown } from './MealCourseBreakdown';
import { mealCourses } from './mealCourses';
import { dayLabel, mealIsCounted, mealNeighbors, mealTimeLabel, type FoodHistoryMeal } from './nutritionModel';
import { PhotoViewer } from './PhotoViewer';
import { ACCOUNT_SESSIONS } from './accountMode';
import { accountData, AccountRequestError, sessionSnapshot, subscribeSession } from './accountSession';

import { useSavedMealIllustration } from './noir/useSavedMealIllustration';
import { mealIllustration } from './noir/mealIllustration';
import { useLab } from './labsFlags';
import { photoPrompt, photoDetailQuestion, publishPhotoReadback, samePhotoMeal } from './photoClarification';
import { PhotoClarificationSheet } from './PhotoClarificationSheet';

function SavedMealArtwork({ mealId, description }: { mealId: string; description: string }) {
  const { generation } = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const saved = useSavedMealIllustration(mealId, generation);
  const showStock = useLab('meal-illustrations');
  const [open, setOpen] = useState(false);
  const [marker] = useState(() => crypto.randomUUID());
  const thumbnail = useRef<HTMLButtonElement>(null);
  const closing = useRef(false);
  const viewerUrl = useRef('');

  useEffect(() => {
    function onPop(event: PopStateEvent) {
      if (viewerUrl.current !== location.href) { setOpen(false); return; }
      if (event.state?.ccMealArt === marker) {
        event.stopImmediatePropagation();
        closing.current = false;
        setOpen(true);
      } else if (open) {
        // This same-URL entry belongs to the image; leave its meal and scroll position in place.
        event.stopImmediatePropagation();
        closing.current = false;
        setOpen(false);
      }
    }
    window.addEventListener('popstate', onPop, true);
    return () => window.removeEventListener('popstate', onPop, true);
  }, [marker, open]);
  function openViewer() {
    viewerUrl.current = location.href;
    history.pushState({ ...history.state, ccMealArt: marker }, '', location.href);
    closing.current = false;
    setOpen(true);
  }
  function closeViewer() {
    if (closing.current) return;
    if (history.state?.ccMealArt === marker && viewerUrl.current === location.href) {
      closing.current = true;
      history.back();
    } else setOpen(false);
  }
  const image = saved?.url || (showStock ? mealIllustration(description) : null);
  if (!image) return null;
  const label = saved?.url ? 'AI meal illustration' : 'Meal illustration';
  return <><button ref={thumbnail} type="button" className="cc-saved-meal-art" aria-haspopup="dialog"
    aria-label={`Open full ${label}`} onClick={openViewer}>
    <img src={image} alt={label} width="76" height="76" decoding="async" />
    <span>{saved?.url ? 'AI illustration' : 'Illustration'}</span>
  </button>
  {open && <PhotoViewer photoUrl={image} title={description} illustrationLabel={label} returnFocus={thumbnail} onClose={closeViewer}/>}</>;
}

type Portion = { editable: boolean; blockedReason: null | 'not_logged' | 'sheet_backed' | 'no_items' | 'unavailable'; fraction: number; ratio?: { numerator: number; denominator: number }; label: string; choices: number[]; setAt?: string | null; originalTotal?: { calories?: number | null } | null; adjusted: boolean };
const PORTION_TEXT: Record<string, [string, string]> = { '0.25': ['¼', 'A quarter'], '0.5': ['½', 'Half'], '0.75': ['¾', 'Three quarters'], '1': ['Full', 'The full plate'] };
const PORTION_BLOCKED: Record<string, string> = { not_logged: 'Log this meal first, then you can change its portion.', sheet_backed: 'This older meal lives in the original app’s food log, so its portion can only be changed there.', no_items: 'This estimate has no items to scale.', unavailable: 'Portion changes aren’t available for this meal yet.' };
const PORTION_CHOICES = [0.25, 0.5, 0.75, 1];

export function SavedMealDialog({ mealId, meals, onSelect, onClose, returnFocus, onUpdated }: {
  mealId: string | null; meals: FoodHistoryMeal[]; onSelect: (id: string) => void; onClose: () => void; onUpdated?: () => void;
  returnFocus?: { current: HTMLElement | null };
}) {
  const [meal, setMeal] = useState<FoodMeal | null>(null);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoRetry, setPhotoRetry] = useState(0);
  const [retry, setRetry] = useState(0);
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const [portionBusy, setPortionBusy] = useState(false), [portionError, setPortionError] = useState('');
  const [explanationOpen,setExplanationOpen] = useState(false);
  const [followupMeal, setFollowupMeal] = useState<string | null>(null);
  const mealHeading = useRef<HTMLHeadingElement>(null), followupButton = useRef<HTMLButtonElement>(null);
  const historical = meals.find(m => m.id === mealId && m.source === 'food_sheet');
  const legacy = historical && !historical.id.startsWith('meal_') ? historical : undefined;
  const currentMeal = meal?.id === mealId ? meal : null;
  const manual = currentMeal?.source === 'manual-entry' || !!currentMeal?.manualLoggedAt;
  const estimatedDescription = !!currentMeal?.descriptionEstimateId || currentMeal?.estimateSource==='AI description estimate';
  const [editNotice,setEditNotice]=useState('');
  useEffect(()=>{setEditNotice(''); setFollowupMeal(null);},[mealId]);
  useDataChanged(['food'],()=>{ if(currentMeal?.nutritionEstimateStatus==='pending') setRetry(v=>v+1); });
  const analysis = currentMeal?.descriptionAnalysis;
  const reportedCalories = analysis?.reportedNutrients?.includes('calories') ?? false;
  const evidenceItems = analysis?.items ?? currentMeal?.items;
  const noPhoto = currentMeal?.imageStored === false || (manual && currentMeal?.imageStored !== true);
  const logged = !!currentMeal && mealIsCounted(currentMeal);
  const question = ACCOUNT_SESSIONS ? photoPrompt(currentMeal) : null;
  const detailQuestion = ACCOUNT_SESSIONS ? photoDetailQuestion(currentMeal) : null;
  useEffect(() => {
    let current = true;
    setMeal(previous=>previous?.id===mealId ? previous : null); setError('');
    if (legacy) setMeal({ ...legacy, consumedAt: legacy.consumedAt || undefined, status: 'ready' });
    else if (mealId) void libraryRequest<{ meal: FoodMeal }>({ action: 'food_get', mealId })
      .then(data => { if (current) setMeal({...historical,...data.meal,consumedAt:data.meal.consumedAt||historical?.consumedAt||undefined}); })
      .catch(e => { if (current) {if(historical)setMeal({...historical,consumedAt:historical.consumedAt||undefined,status:'ready'});else setError(e instanceof Error ? e.message : 'Meal details unavailable.');} });
    return () => { current = false; };
  }, [mealId, retry, legacy, historical]);
  useEffect(() => {
    setPhoto(''); setPhotoError(''); setPhotoBusy(false);
    if (!mealId || legacy || !currentMeal || noPhoto) return;
    let current = true; let objectUrl = '';
    setPhotoBusy(true); setPhotoError('');
    void libraryRequest<{ photo: { dataUrl: string } }>({ action: 'food_photo', mealId })
      .then(data => {
        const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data.photo.dataUrl);
        if (!match) throw new Error('The saved photo could not be opened.');
        const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: match[1] }));
        if (current) setPhoto(objectUrl); else URL.revokeObjectURL(objectUrl);
      }).catch(e => { if (current) setPhotoError(e instanceof Error ? e.message : 'Photo unavailable.'); })
      .finally(() => { if (current) setPhotoBusy(false); });
    return () => { current = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [mealId, legacy, photoRetry, currentMeal, noPhoto]);
  const adjacent = mealNeighbors(meals, mealId || '');
  const courses = currentMeal ? mealCourses(currentMeal, meals) : null;
  const navigationNoun = meals.some(row => row.sameMealAs) ? 'entry' : 'meal';
  // Portion is always a fraction of the original estimate; the server rescales and returns the saved meal.
  // Chips always show in the account app so the feature is discoverable; a meal the server did not
  // describe (older Food Sheet rows, or a details fallback) shows them disabled with the reason.
  const served = (currentMeal as (FoodMeal & { portion?: Portion }) | null)?.portion;
  const portion: Portion | undefined = !ACCOUNT_SESSIONS || !currentMeal ? undefined : served
    || { editable: false, blockedReason: historical || currentMeal.source === 'food_sheet' ? 'sheet_backed' : logged ? 'unavailable' : 'not_logged', fraction: 1, label: 'full', choices: PORTION_CHOICES, adjusted: false };
  const setPortion = async (fraction: number) => {
    if (!currentMeal || portionBusy || explanationOpen) return;
    setPortionBusy(true); setPortionError('');
    try {
      const result = await accountData<{ meal: FoodMeal; unchanged?: boolean }>({ action: 'food_portion_set', mealId: currentMeal.id, fraction });
      setMeal(previous => previous && previous.id === currentMeal.id ? { ...previous, ...result.meal } : previous);
      if (!result.unchanged) { notifyDataChanged('food'); onUpdated?.(); }
    } catch (cause) {
      setPortionError(cause instanceof AccountRequestError && cause.code === 'account_action_not_ready' ? 'Portion changes aren’t switched on yet. Your meal is unchanged.' : cause instanceof Error ? cause.message : 'The portion could not be saved. Your meal is unchanged.');
    } finally { setPortionBusy(false); }
  };
  const readbackGeneration = sessionSnapshot().generation;
  function acceptMealReadback(updated: FoodMeal, notice = '') {
    if (!currentMeal || currentMeal.id !== updated.id || readbackGeneration !== sessionSnapshot().generation) return;
    // A verified photo read is the complete record. Merging it into the old
    // meal would retain an omitted question that the user already answered.
    const verifiedPhoto = currentMeal.source === 'account-photo-estimate' && samePhotoMeal(currentMeal, updated);
    setMeal(previous => {
      if (previous?.id !== updated.id) return previous;
      return verifiedPhoto ? updated : { ...previous, ...updated };
    });
    if (verifiedPhoto) publishPhotoReadback(readbackGeneration, updated);
    setEditNotice(notice);
    notifyDataChanged('food');
    onUpdated?.();
  }
  const originalPhoto = currentMeal && photo && <figure className="cc-meal-photo"><button className="cc-meal-photo-btn" onClick={() => setPhotoViewerOpen(true)}><img src={photo} alt={`Saved photo: ${currentMeal.description || 'meal'}`}/><span>View full photo</span></button></figure>;
  return <MealDialog open={!!mealId} onClose={onClose} returnFocus={returnFocus}>
    <nav className="cc-meal-navigation" aria-label={navigationNoun === 'entry' ? 'Browse food entries' : 'Browse saved meals'}>
      <button className="cc-secondary" disabled={!adjacent.previous} onClick={() => adjacent.previous && onSelect(adjacent.previous.id)}><ArrowLeft size={16}/>Previous {navigationNoun}</button>
      <span>{adjacent.position ? `${navigationNoun === 'entry' ? 'Entry' : 'Meal'} ${adjacent.position} of ${adjacent.total}` : 'Saved meal'}</span>
      <button className="cc-secondary" disabled={!adjacent.next} onClick={() => adjacent.next && onSelect(adjacent.next.id)}>Next {navigationNoun}<ArrowRight size={16}/></button>
    </nav>
    {error ? <div role="alert"><p className="cc-error">{error}</p><button className="cc-secondary" onClick={() => setRetry(n => n + 1)}>Retry</button></div> : !currentMeal ? <p role="status">Loading saved meal…</p> : <>
      {ACCOUNT_SESSIONS && logged && manual && noPhoto && currentMeal.description &&
        <SavedMealArtwork key={'art-'+currentMeal.id} mealId={currentMeal.id} description={currentMeal.description} />}
      {ACCOUNT_SESSIONS && originalPhoto}
      <h3 ref={mealHeading} tabIndex={-1}>{shortMealTitle(currentMeal.description || 'Food photo')}</h3>{currentMeal.description && shortMealTitle(currentMeal.description) !== currentMeal.description && <details className="cc-meal-description"><summary>Full meal description</summary><p>{currentMeal.description}</p></details>}
      <p><strong>{currentMeal.mealKind === 'snack' && 'Snack · '}{currentMeal.consumedAt ? `Eaten ${mealTimeLabel(currentMeal.consumedAt)}` : historical?.date ? `Eaten ${dayLabel(historical.date)} · time not recorded` : 'Eaten time not recorded'}</strong><br/><small className="cc-muted">America/Chicago · {logged ? 'In your food log' : 'Not in calorie totals yet'}</small></p>
      {ACCOUNT_SESSIONS && logged && currentMeal.adjustment?.summary &&
        <p className="cc-meal-explanation-note" role="note"><strong>Meal update</strong><br/>{currentMeal.adjustment.summary}</p>}
      {courses && <MealCourseBreakdown key={currentMeal.id} group={courses} currentId={currentMeal.id}
        locked={portionBusy || explanationOpen} onSelect={onSelect}/>}
      {ACCOUNT_SESSIONS && manual && logged && <QuickWorkoutRecovery key={currentMeal.id} meal={currentMeal}/>}
      {portion && <div className="cc-portion" role="group" aria-label="Portion you ate" aria-describedby={!portion.editable && portion.blockedReason ? 'cc-portion-note' : undefined}>
        <span className="cc-portion-label">{portion.ratio?.numerator === 2 && portion.ratio.denominator === 3 && portion.label === 'two_thirds'
          ? 'Portion eaten · ⅔ of the plate'
          : courses || currentMeal.sameMealAs ? 'Portion of this course only'
          : currentMeal.adjustment?.adjusted ? 'Portion of your revised meal' : 'Quick portion · same fraction of every food'}</span>
        <div className="cc-portion-chips">{portion.choices.map(choice => { const [short, long] = PORTION_TEXT[String(choice)] || [`${Math.round(choice * 100)}%`, `${Math.round(choice * 100)} percent`]; return <button key={choice} type="button" aria-label={long} aria-pressed={portion.fraction === choice} disabled={!portion.editable || portionBusy || explanationOpen} onClick={() => void setPortion(choice)}>{short}</button>; })}</div>
        {portionBusy && <p role="status" className="cc-muted cc-small">Saving portion…</p>}
        {portion.adjusted && portion.originalTotal?.calories != null && <p className="cc-muted cc-small">Original estimate: {Math.round(portion.originalTotal.calories).toLocaleString()} kcal</p>}
        {!portion.editable && portion.blockedReason && <p id="cc-portion-note" className="cc-muted cc-small">{PORTION_BLOCKED[portion.blockedReason]}</p>}
        {portionError && <p role="alert" className="cc-error">{portionError}</p>}
      </div>}
      {detailQuestion && !explanationOpen && <p className="cc-muted">{detailQuestion}</p>}
      {/* The question and this editor share one per-meal draft. Re-read it when
          the sheet closes so a pending answer cannot start a competing job. */}
      {ACCOUNT_SESSIONS && logged && followupMeal!==currentMeal.id && <MealExplanationEditor key={'meal-explanation-'+currentMeal.id} meal={currentMeal} locked={portionBusy} onLock={setExplanationOpen}
        onSaved={acceptMealReadback}/>}
      {!courses && currentMeal.sameMealAs && <p className="cc-muted cc-small">Logged as another course.</p>}
      {question && <button ref={followupButton} type="button" className="cc-text-button cc-photo-question-trigger" aria-haspopup="dialog"
        disabled={portionBusy || explanationOpen} onClick={() => setFollowupMeal(currentMeal.id)}>Quick question</button>}
      {question && followupMeal === currentMeal.id && <PhotoClarificationSheet meal={currentMeal} prompt={question}
        onClose={() => setFollowupMeal(null)} returnFocus={() => followupButton.current || mealHeading.current}
        onReadback={acceptMealReadback}/>}
      {currentMeal.photoTakenAt && currentMeal.photoTakenAt !== currentMeal.consumedAt && <p className="cc-muted cc-small">Photo file time: {mealTimeLabel(currentMeal.photoTakenAt)}</p>}
      {photoBusy && <p role="status">Opening private photo…</p>}
      {photoError && <div role="alert"><p className="cc-error">{photoError}</p><button className="cc-secondary" onClick={() => setPhotoRetry(n => n + 1)}>Retry photo</button></div>}
      {!ACCOUNT_SESSIONS && originalPhoto}
      {photoViewerOpen && photo && (
        <PhotoViewer
          photoUrl={photo}
          title={currentMeal.description || 'Food photo'}
          onClose={() => setPhotoViewerOpen(false)}
          onPrevious={adjacent.previous ? () => { setPhotoViewerOpen(false); onSelect(adjacent.previous!.id); } : undefined}
          onNext={adjacent.next ? () => { setPhotoViewerOpen(false); onSelect(adjacent.next!.id); } : undefined}
          hasPrevious={!!adjacent.previous}
          hasNext={!!adjacent.next}
        />
      )}
      <div className="cc-meal-macros">
        {[[currentMeal.calorieSource==='user_corrected' ? 'Calories (edited)' : manual && (!estimatedDescription || reportedCalories) ? 'Calories (entered)' : courses || currentMeal.sameMealAs ? 'This course · est. calories' : 'Est. calories', currentMeal.total?.calories, 'kcal'], ['Protein', currentMeal.total?.protein_g, 'g'], ['Total carbs', currentMeal.total?.carbs_g, 'g'], ['Fat', currentMeal.total?.fat_g, 'g'], ['Fiber', currentMeal.total?.fiber_g, 'g'], ['Sugar', currentMeal.total?.sugar_g, 'g']].map(([label, value, unit]) => <div key={String(label)}><small>{label}</small><strong>{value == null ? 'Unknown' : `${Number(value).toLocaleString()} ${unit}`}</strong></div>)}
      </div>
      {currentMeal.calorieRange && <p className="cc-muted">Estimated range: {currentMeal.calorieRange.low}–{currentMeal.calorieRange.high} kcal.</p>}
      {ACCOUNT_SESSIONS && currentMeal.source==='manual-entry' && logged && <MealCaloriesEditor key={'calories-'+currentMeal.id} meal={currentMeal}
        onSaved={updated=>{ setMeal(previous=>previous?.id===updated.id ? {...previous,...updated} : previous);setEditNotice('Calories updated.');notifyDataChanged('food');onUpdated?.(); }}
        onConflict={()=>{setEditNotice('This meal changed. Check the latest calories before editing again.');setRetry(v=>v+1);}}/>}
      {editNotice && <p role="status" className="cc-small">{editNotice}</p>}
      {currentMeal.nutritionEstimateStatus==='pending' && <p role="status" className="cc-small">Estimating calories. Today and Food will update automatically.</p>}
      {currentMeal.nutritionEstimateStatus==='unavailable' && currentMeal.total?.calories==null && <p className="cc-small">Calorie estimate unavailable. You can enter the calories here.</p>}
      {ACCOUNT_SESSIONS && manual && logged && !currentMeal.nutritionEstimateStatus && !estimatedDescription && currentMeal.total?.calories==null && currentMeal.description && <DescriptionNutrition
        key={'nutrition-estimate-'+currentMeal.id} seed={currentMeal.id} description={currentMeal.description} reported={currentMeal.total}
        onSave={async ({estimateId,generateIllustration})=>{
          if(!estimateId) throw Error('An estimate is required to update this meal.');
          const result=await accountData<{meal:FoodMeal}>({action:'food_description_estimate_apply',mealId:currentMeal.id,request_id:estimateId,...(generateIllustration ? {generateIllustration} : {})});
          if(result.meal?.id!==currentMeal.id || result.meal.descriptionEstimateId!==estimateId) throw Error('The saved estimate could not be confirmed.');
          setMeal(previous=>previous?.id===result.meal.id ? {...previous,...result.meal} : previous);
          notifyDataChanged('food'); onUpdated?.();
        }}/>}
      {currentMeal.totalIsPartial && <p className="cc-error">{manual && !estimatedDescription ? 'Partial entry' : 'Partial estimate'}: some nutrition is missing. This is not a complete meal total.</p>}
      {manual && !estimatedDescription && <p className="cc-muted">Manually entered meal{noPhoto ? ' · no photo' : ''}. Nutrition values were entered by you; missing values remain unknown.</p>}
      {legacy && <p className="cc-muted cc-small">This older food-log entry has no linked original photo.</p>}
      <details className="cc-meal-estimate-details"><summary>{manual && !estimatedDescription ? 'Entry details & sources' : 'Estimate details & sources'}</summary>
        {[...(currentMeal.lookupWarnings || []), ...(currentMeal.warnings || [])].map(warning => <p className="cc-muted" key={warning}>{warning}</p>)}
        {evidenceItems?.map(item => <div className="cc-meal-estimate-item" key={item.id}><strong>{item.name}</strong><p>{item.nutrition?.calories == null ? 'Calories unknown' : `${item.nutrition.calories} kcal`}{item.quantity != null ? ` · ${item.quantity} ${item.unit || 'portion(s)'}` : ''}</p><small>{item.provenance==='description_estimate' ? 'From the meal description' : sourceLabel(item.provenance || 'Estimate provenance unavailable')}{item.calculation ? ` · ${item.calculation}` : ''}{item.portionAssumption ? ` · ${item.portionAssumption}` : ''}{item.variantWarning ? ` · ${item.variantWarning}` : ''}</small>{item.sourceCitations?.filter(source => /^https?:\/\//.test(source.url)).map(source => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a>)}</div>)}
        {estimatedDescription && !!analysis?.reportedNutrients?.length && <p className="cc-muted cc-small">Provided nutrition · {analysis.reportedNutrients.map(n=>n.replace(/_g$/,'')).join(', ')}</p>}
        <p className="cc-muted cc-small">{estimatedDescription ? 'Nutrition was estimated from the meal description. Any nutrition you supplied was kept.' : manual ? 'Owner-entered nutrition, saved with your explicit eaten confirmation and actual meal time.' : historical ? 'Nutrition comes from the saved food-log estimate.' : 'Nutrition is estimated from the saved food photo and identified portions.'}</p>
      </details>
    </>}
  </MealDialog>;
}
