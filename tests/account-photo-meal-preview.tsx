/* eslint-disable react-refresh/only-export-components -- Isolated synthetic fixture. */
import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Timeline } from '../src/components/cupcake/TodayPulse';
import { SavedMealDialog } from '../src/components/cupcake/SavedMealDialog';
import { useCupcakeViewport } from '../src/components/cupcake/useCupcakeViewport';
import { AccountReceiptPhoto } from '../src/components/cupcake/AccountReceiptPhoto';
import { AccountPhotoMeal } from '../src/components/cupcake/AccountPhotoMeal';
import { invalidateSession, restoreSession, sessionSnapshot, subscribeSession } from '../src/components/cupcake/accountSession';
import { photoDraftStore, type PhotoIntent } from '../src/components/cupcake/accountFoodPhotoDraft';
import { requestFoodCamera } from '../src/components/cupcake/accountMealPhotoHandoff';
import { applyScheme } from '../src/components/cupcake/accountScheme';
import type { PhotoQuestion } from '../src/components/cupcake/photoClarification';
import type { FoodMeal } from '../src/components/cupcake/DashboardView';
import '../src/index.css';
import '../src/components/cupcake/studio.css';
import '../src/components/cupcake/design/tokens.css';
import '../src/components/cupcake/design/cupcake-theme.css';
import '../src/components/cupcake/pulse.css';
import '../src/components/cupcake/assistant-appearance.css';
import '../src/components/cupcake/accountScheme';
import '../src/components/cupcake/noir/noir-light.generated.css';
import '../src/components/cupcake/noir/noir-light.css';

if (!import.meta.env.DEV) throw Error('Synthetic photo preview is development only.');
const params = new URLSearchParams(location.search);
const layout = params.has('layout');
const followup = params.has('followup');
if (params.has('light')) applyScheme('light');
const description = followup ? 'Lunch wrap' : params.has('long') ? 'SyntheticProductName'.repeat(15) : 'Synthetic photo meal';
const question: PhotoQuestion = { status: 'pending', revision: 0, question: 'What’s inside?',
  options: [{id:'choice_1',label:'Chicken'}, {id:'choice_2',label:'Black beans'}, {id:'choice_3',label:'Roasted vegetables'}] };
const statusCase = params.get('status');
const stamp = new Date().toISOString();
const portionCase = params.get('portion');
const labelMeal: FoodMeal | null = statusCase ? {
  id: 'meal_synthetic_label', status: 'ready', description: 'Synthetic status meal', createdAt: stamp, imageStored: false, total: { calories: null },
  ...(statusCase === 'legacy' ? { source: 'food_sheet', sheetLoggedAt: stamp, consumedAt: stamp } : { source: 'account-photo-estimate', logDestination: 'account-local', ...(statusCase !== 'unlogged' ? { accountLoggedAt: stamp } : {}), ...(['logged', 'missing-time'].includes(statusCase || '') ? { logState: 'logged', countedInTotals: true, ...(statusCase === 'logged' ? { consumedAt: stamp } : {}) } : { logState: 'awaiting_confirmation', countedInTotals: false }) }),
} : null;
// Synthetic portion overlay: the server describes the portion and rescales the one meal from its original.
const portionOriginal = { calories: 800, protein_g: 40, carbs_g: 90, sugar_g: 12 };
if (labelMeal && portionCase === 'call') Object.assign(labelMeal, {
  total: { calories: 533.33 }, items: [{ id: 'item_synthetic', name: 'Synthetic plate', nutrition: { calories: 533.33 } }],
  portion: { editable: true, blockedReason: null, fraction: 2/3, ratio: {numerator:2, denominator:3},
    label: 'two_thirds', choices: [0.25, 0.5, 0.75, 1], originalTotal: portionOriginal, adjusted: true },
});
if (labelMeal && portionCase === 'served') Object.assign(labelMeal, { total: { ...portionOriginal }, items: [{ id: 'item_synthetic', name: 'Synthetic plate', nutrition: { calories: 800 } }], portion: { editable: true, blockedReason: null, fraction: 1, label: 'full', choices: [0.25, 0.5, 0.75, 1], originalTotal: portionOriginal, adjusted: false } });
let owner = 'A';
const identities = { A: { account_id: 'acc_photo_a', email: 'a@example.invalid', name: 'Synthetic A' }, B: { account_id: 'acc_photo_b', email: 'b@example.invalid', name: 'Synthetic B' } };
type Entry = { body: PhotoIntent; status: 'queued' | 'running' | 'completed' | 'failed' | 'uncertain'; meal: FoodMeal };
const persisted = JSON.parse(sessionStorage.getItem('synthetic-photo-server') || '{}');
const saved: Record<string, Map<string, Entry>> = { A: new Map(persisted.A || []), B: new Map(persisted.B || []) };
const persist = () => sessionStorage.setItem('synthetic-photo-server', JSON.stringify({ A: [...saved.A], B: [...saved.B] }));
const manualPizza = {id:'meal_'+'1'.repeat(32),source:'manual-entry',description:'Two slices of synthetic pizza',logState:'logged',countedInTotals:true,
  consumedAt:new Date(Date.now()-15*60000).toISOString(),total:{calories:440},imageStored:false};
const previousPhoto = { id: 'meal_' + '7'.repeat(32), description: 'Synthetic soup course', loggedAt: stamp, consumedAt: stamp };
const revisions = new Map<string, { owner: string; mealId: string; note: string }>();
// The overlap fixture keeps the original four rows across a hard reload. Its
// request belongs to the same synthetic account and original meal revision.
const overlap = params.get('detail') === 'portions';
const originalFoods = [
  {id:'p1', name:'Tacos', calories:420},
  {id:'p2', name:'Empanadas', calories:260},
  {id:'p3', name:'Chips', calories:160},
  {id:'p4', name:'Salsa', calories:60},
];
const fixture = {
  mode: 'normal', requests: [] as { owner: string; route: string; body: Record<string, unknown> }[], persistedBeforeUpload: true, savedCallbacks: 0, release: () => {},
  answerMode: 'normal', held: null as 'upload' | 'get' | 'history' | 'answer' | 'portions' | null,
  async switchOwner(value: 'A' | 'B') { invalidateSession('', false); owner = value; await restoreSession(); },
  async drafts() { return await photoDraftStore().list(); },
  async choices() { return (await photoDraftStore().recover()).choices; },
  meals() { return [...saved[owner].values()].map(entry => entry.meal); },
};
async function hold(kind: NonNullable<typeof fixture.held>) {
  fixture.mode = 'normal';
  await new Promise<void>(resolve => { fixture.release = resolve; fixture.held = kind; });
  fixture.held = null;
}
(window as unknown as { photoFixture: typeof fixture }).photoFixture = fixture;
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.origin === location.origin) return nativeFetch(input, init);
  if (!url.href.startsWith('https://automate.hales.ai/api/account/')) throw Error('Unexpected network request blocked.');
  const scope = owner, identity = identities[owner as 'A' | 'B'];
  const response = (data: object) => Response.json({ ok: true, ...data, identity });
  if (url.pathname.endsWith('/session')) return response({});
  if (new Headers(init?.headers).get('X-Cupcake-Account-Context') !== identity.account_id) return Response.json({ ok: false, error: 'account_context_changed' }, { status: 409 });
  const body = JSON.parse(String(init?.body || '{}'));
  fixture.requests.push({ owner: scope, route: url.pathname, body });
  if (body.action === 'ai_budget_status') return response({ enabled:true, resetsAt:Math.floor(Date.now()/1000)+3600 });
  const envelope = (entry: Entry) => ({ request: { request_id: entry.body.request_id, attempt: 'attempt_' + entry.body.request_id, meal_id: entry.meal.id, status: entry.status, error: entry.status === 'failed' ? 'account_budget_exceeded' : null, dispatched: entry.status !== 'failed' }, ...(entry.status === 'completed' ? { meal: entry.meal } : {}) });
  if (url.pathname.endsWith('/receipts/photo')) return response({duplicate:false,receipt:{id:'receipt_'+body.request_id.replaceAll('-',''),status:'saved_unread'}});
  if (body.action === 'receipt_get') return response({receipt:{id:body.receiptId,status:'saved_unread'}});
  if (body.action === 'food_history') {
    const candidate = scope === 'A' && ['course', 'courseStale'].includes(fixture.mode) ? { sameMealCandidate: previousPhoto } : {};
    if (body.recentPhotoOnly) return response({ meals: [], ...candidate });
    if (fixture.mode === 'holdHistory') await hold('history');
    return response({ meals: fixture.mode === 'existing' ? [manualPizza] : [], ...candidate });
  }
  if (url.pathname.endsWith('/food/photo/analyze')) {
    fixture.persistedBeforeUpload &&= (await photoDraftStore().list()).some(item => JSON.stringify(item) === JSON.stringify(body));
    if (fixture.mode === 'beforeUpload') { fixture.mode = 'normal'; throw new TypeError('Synthetic upload lost before persistence'); }
    const intent = body as PhotoIntent;
    if (fixture.mode === 'courseStale' && intent.same_meal_as) {
      fixture.mode = 'normal';
      return Response.json({ ok: false, error: 'photo_course_unavailable' }, { status: 409 });
    }
    if (fixture.mode === 'corrected') {
      const mealId='meal_'+'c'.repeat(32);
      return response({request:{request_id:intent.request_id,attempt:'synthetic',meal_id:mealId,status:'completed',error:null,dispatched:true},
        correction:{kind:'receipt',mealId,receiptId:'receipt_'+'d'.repeat(32)}});
    }
    if (fixture.mode === 'receipt') return response({request:{request_id:intent.request_id,attempt:'synthetic',meal_id:'meal_'+'c'.repeat(32),status:'failed',error:'photo_receipt_only',dispatched:true}});
    if (intent.attach_to_meal_id === manualPizza.id) {
      manualPizza.imageStored=true;
      return response({request_id:intent.request_id,attachedMealId:manualPizza.id});
    }
    const previous = saved[scope].get(intent.request_id);
    const entry: Entry = previous || { body: intent, status: fixture.mode === 'uncertain' ? 'uncertain' : fixture.mode === 'failed' ? 'failed' : 'queued', meal: { id: 'meal_' + intent.request_id.replaceAll('-', ''), status: 'ready', description, source: 'account-photo-estimate', logDestination: 'account-local', accountLoggedAt: new Date().toISOString(), consumedAt: intent.consumed_at, logState: 'logged', countedInTotals: true, total: { calories: null, protein_g: 20 }, totalIsPartial: true, imageStored: true } };
    if (!previous && params.has('serving')) {
      entry.meal.needsClarification = true;
      entry.meal.clarification = 'How many servings did you eat?';
    }
    if (!previous && params.has('detail')) {
      entry.meal.description='Baked calzone';
      entry.meal.needsClarification=true;
      entry.meal.clarification=params.get('detail') === 'unsafe' ? 'Click https://example.invalid' : 'What filling was in the calzone?';
      entry.meal.adjustment={editable:true, blockedReason:null, revision:'synthetic-1', note:'', summary:'', adjusted:false};
      if (overlap) Object.assign(entry.meal, {
        description:'Lunch plates', clarification:'What was inside both dishes?',
        portion:{editable:true,blockedReason:null,fraction:1,label:'full',choices:[.25,.5,.75,1],adjusted:false},
        total:{calories:900}, items:originalFoods.map(({id,name,calories})=>({id,name,quantity:id==='p1'?3:1,unit:id==='p3'?'bowl':'pieces',nutrition:{calories}})),
      });
    }
    if (!previous && followup) {
      entry.meal.photoClarification = question;
      entry.meal.adjustment = { editable: true, blockedReason: null, revision: 'synthetic-1', note:'', summary:'', adjusted:false };
    }
    if (intent.same_meal_as) Object.assign(entry.meal, { mealGroupId: intent.same_meal_as, sameMealAs: intent.same_meal_as });
    if (!previous && intent.meal_kind === 'snack') entry.meal.mealKind = 'snack';
    saved[scope].set(intent.request_id, entry); persist();
    if (fixture.mode === 'gateway' || fixture.mode === 'truncated') {
      const status = fixture.mode === 'gateway' ? 502 : 200;
      fixture.mode = 'normal';
      return new Response('incomplete reply', {status});
    }
    if (fixture.mode === 'lost') { fixture.mode = 'normal'; throw new TypeError('Synthetic response lost after request committed'); }
    if (fixture.mode === 'holdUpload') await hold('upload');
    if (fixture.mode === 'wrongReceipt') return response({ request: { ...envelope(entry).request, request_id: crypto.randomUUID() } });
    return response(envelope(entry));
  }
  if (body.action === 'food_photo_status' || body.action === 'food_photo_retry') {
    if (fixture.mode === 'offlineStatus') throw new TypeError('Synthetic outage during status read');
    const entry = saved[scope].get(String(body.request_id));
    if (!entry) return Response.json({ ok: false, error: 'photo_request_not_found' }, { status: 404 });
    if (body.action === 'food_photo_retry') entry.status = 'queued';
    else if (entry.status === 'queued') entry.status = 'completed';
    persist();
    return response(envelope(entry));
  }
  if (body.action === 'food_photo') return response({ photo: { dataUrl: [...saved[scope].values()].find(entry => entry.meal.id === body.mealId)?.body.image } });
  if (overlap && ['food_adjustment_preview','food_adjustment_status','food_adjustment_apply'].includes(body.action)) {
    const key='synthetic-overlap-'+scope;
    const start=body.action==='food_adjustment_preview';
    const job=start ? body : JSON.parse(sessionStorage.getItem(key) || 'null');
    if (!job || body.request_id!==job.request_id) throw Error('Wrong portion review request');
    const meal=fixture.meals().find(entry=>entry.id===job.mealId);
    if (!meal?.adjustment || (body.mealId && body.mealId!==meal.id)) throw Error('Wrong portion review meal');
    if (start) sessionStorage.setItem(key,JSON.stringify(job));
    const request={request_id:job.request_id,status:'completed'};
    const source={mealId:meal.id,sourceRevision:job.expectedRevision};
    if (!body.portions) {
      if (body.action==='food_adjustment_apply') throw Error('Unsafe overlap write');
      const portionReview=originalFoods.map(row=>({...row,suggested:params.has('ambiguous') ? null :
        row.id==='p3' && job.note.includes('half') ? .5 : 1}));
      return response({request,proposal:{...source,needsClarification:true,summary:'',portionReview,
        clarification:'I may be counting part of this meal twice. Which foods were included in the dish, and which were extra servings?'}});
    }
    const changes=originalFoods.map(({id,name})=>{
      const fraction=body.portions.find((row:{id:string})=>row.id===id)?.fraction;
      if (![0,.25,.5,.75,1].includes(fraction)) throw Error('Unconfirmed portion');
      return {id,name,fraction};
    });
    const items=changes.map(({id,name,fraction},index)=>({id,name,nutrition:{calories:originalFoods[index].calories*fraction}}));
    const total={calories:items.reduce((sum,item)=>sum+item.nutrition.calories,0)};
    const summary='Used the saved photo estimates and kept your answer as a note.';
    if (body.action==='food_adjustment_status') {
      // A slow request may finish after the next choice, even if the client
      // aborted it. Test both response orders without timing sleeps.
      if (fixture.mode==='holdPortions') await hold('portions');
      if (fixture.mode==='wrongPortions') changes[2].fraction=.75;
      return response({request,proposal:{...source,portionOnly:true,needsClarification:false,changes,items,total,summary}});
    }
    if (job.expectedRevision!==meal.adjustment.revision || fixture.answerMode==='stale')
      return Response.json({ok:false,error:'meal_adjustment_source_changed'},{status:409});
    meal.adjustment={...meal.adjustment,adjusted:true,revision:'synthetic-2',note:job.note,summary};
    Object.assign(meal,{total,items,needsClarification:false,clarification:null});
    persist();
    if (fixture.answerMode==='lostSave') throw new TypeError('Lost response after portion save');
    return response({meal});
  }
  if (body.action === 'food_adjustment_preview' || body.action === 'food_adjustment_apply') {
    const meal = [...saved[scope].values()].find(entry => entry.meal.id === body.mealId && entry.status === 'completed')?.meal;
    if (!meal?.adjustment || !(meal.photoClarification || params.has('detail'))) throw Error('Unexpected synthetic correction');
    const summary = 'Mushroom filling', total = { calories:415, protein_g:16 };
    if (body.action === 'food_adjustment_preview') {
      if (body.expectedRevision !== meal.adjustment.revision) throw Error('Mismatched revision');
      if (params.get('detail')==='askSize' && !body.note.includes('The dish was')) {
        return response({request:{request_id:body.request_id,status:'completed'},
          proposal:{mealId:meal.id,sourceRevision:body.expectedRevision,summary:'',needsClarification:true,
            clarification:'How large was the dish?'}});
      }
      revisions.set(body.request_id, { owner:scope, mealId:meal.id, note:body.note });
      return response({request:{request_id:body.request_id,status:'completed'},
        proposal:{mealId:meal.id,sourceRevision:body.expectedRevision,summary,total,needsClarification:false}});
    }
    const preview = revisions.get(body.request_id);
    if (!preview || preview.owner !== scope || preview.mealId !== meal.id) throw Error('Unmatched preview');
    if (fixture.answerMode==='beforeSave') {
      fixture.answerMode='normal';
      throw new TypeError('Synthetic connection failure before save');
    }
    meal.adjustment = { ...meal.adjustment, adjusted:true, revision:'synthetic-2', summary, note:preview.note };
    meal.total = total;
    meal.needsClarification=false;
    meal.clarification=null;
    delete meal.photoClarification;
    persist();
    if (fixture.answerMode==='lostSave') {
      fixture.answerMode='normal';
      throw new TypeError('Synthetic response lost after save');
    }
    return response({meal});
  }
  if (body.action === 'food_photo_clarification_set') {
    const meal = [...saved[scope].values()].find(entry => entry.meal.id === body.mealId && entry.status === 'completed')?.meal;
    const clarification = meal?.photoClarification;
    if (!meal || !clarification || fixture.answerMode === 'unavailable') {
      return Response.json({ ok:false, error:'photo_clarification_not_found' }, {status:404});
    }
    if (clarification.status !== 'pending' && clarification.selectedOptionId === body.optionId && body.expectedRevision === 0
      && (clarification.status === 'applied' || clarification.declineReason === body.declineReason)) {
      return response({meal, unchanged:true});
    }
    if (clarification.status !== 'pending' || body.expectedRevision !== 0) return Response.json({ok:false,error:'photo_clarification_conflict'},{status:409});
    if (fixture.answerMode === 'beforeAnswer') {
      fixture.answerMode = 'normal';
      return Response.json({ok:false,error:'camera_fixture_unavailable'},{status:503});
    }
    const optionId = fixture.answerMode === 'conflict' ? 'choice_3' : body.optionId;
    if (optionId !== null && !question.options.some(option => option.id === optionId)) throw Error('Unexpected simulated option');
    if (typeof optionId === 'string') {
      meal.photoClarification = {status:'applied',revision:1,selectedOptionId:optionId};
      meal.total = {calories:520,protein_g:26};
    } else {
      if (body.declineReason !== 'other' && body.declineReason !== 'skip') throw Error('Unexpected simulated decline reason');
      meal.photoClarification = {status:'skipped',revision:1,selectedOptionId:null,declineReason:body.declineReason};
    }
    persist();
    if (fixture.answerMode === 'conflict') return Response.json({ok:false,error:'photo_clarification_conflict'},{status:409});
    if (fixture.answerMode === 'lostAnswer') throw Error('Synthetic answer response lost after persistence.');
    if (fixture.answerMode === 'holdAnswer') await hold('answer');
    return response({meal,unchanged:false});
  }
  if (body.action === 'food_portion_set' && labelMeal && body.mealId === labelMeal.id && portionCase === 'served') {
    const fraction = Number(body.fraction), current = (labelMeal as FoodMeal & { portion: { fraction: number } }).portion.fraction;
    Object.assign(labelMeal, { total: Object.fromEntries(Object.entries(portionOriginal).map(([key, value]) => [key, Math.round(value * fraction * 100) / 100])), portion: { editable: true, blockedReason: null, fraction, label: String(fraction), choices: [0.25, 0.5, 0.75, 1], originalTotal: portionOriginal, adjusted: fraction !== 1 } });
    return response({ meal: labelMeal, unchanged: current === fraction });
  }
  if (body.action === 'food_get') {
    if (overlap) {
      const meal=fixture.meals().find(entry=>entry.id===body.mealId);
      const job=JSON.parse(sessionStorage.getItem('synthetic-overlap-'+scope) || 'null');
      if (meal?.adjustment && job?.mealId===meal.id && job.expectedRevision===meal.adjustment.revision) {
        const pendingReview={requestId:job.request_id,note:job.note,revision:job.expectedRevision};
        return response({meal:{...meal,adjustment:{...meal.adjustment,pendingReview}}});
      }
    }
    if (overlap && fixture.answerMode==='wrongItems' && fixture.requests.some(row=>row.body.action==='food_adjustment_apply')) {
      const meal=fixture.meals().find(entry=>entry.id===body.mealId);
      // Same total and note, but the wrong food received the reduction.
      return response({meal:{...meal,items:meal?.items?.map(item=>item.id==='p2' ? {...item,nutrition:{calories:180}} :
        item.id==='p3' ? {...item,nutrition:{calories:160}} : item)}});
    }
    if (fixture.answerMode==='wrongSaveTotals' && fixture.requests.some(row=>row.body.action==='food_adjustment_apply')) {
      const meal=[...saved[scope].values()].find(entry=>entry.meal.id===body.mealId)?.meal;
      return response({meal:{...meal,total:{calories:207}}});
    }
    if (fixture.mode === 'offlineGet') return new Response(null,{status:502});
    if (fixture.mode === 'holdGet') await hold('get');
    if (fixture.mode === 'missingSnackTag') {
      const meal = [...saved[scope].values()].find(entry => entry.meal.id === body.mealId)?.meal;
      return response({ meal: meal && { ...meal, mealKind: undefined } });
    }
    if (fixture.answerMode === 'holdAnswerReadback'
      && fixture.requests.some(row => row.body.action === 'food_photo_clarification_set')) {
      fixture.answerMode = 'normal';
      await hold('get');
    }
    return response({ meal: body.mealId === manualPizza.id ? manualPizza : body.mealId === labelMeal?.id ? labelMeal : [...saved[scope].values()].find(entry => entry.meal.id === body.mealId)?.meal });
  }
  throw Error('Unexpected synthetic action blocked.');
};
await restoreSession();
function Preview() {
  useCupcakeViewport();
  const [followupActive, setFollowupActive] = useState(true);
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const [, savedVersion] = useState(0), [selectedMeal, setSelectedMeal] = useState<string | null>(labelMeal?.id || null), [opened, setOpened] = useState('');
  const meals = [...saved[owner].values()].filter(entry => entry.status === 'completed').map(entry => entry.meal);
  const count = params.get('count') === '0' ? 0 : params.get('count') === '1' ? 1 : 300;
  const items = Array.from({ length: count }, (_, index) => ({ id: 'synthetic_signal_' + index, type: 'food', date: '2026-11-08', time: '12:00', title: 'Synthetic signal ' + (index + 1), body: 'Retained timestamp and detail ' + (index + 1), calories: index + 1 }));
  return <div className="cc-app" data-entry={followup || params.has('detail') ? 'account' : undefined} data-appearance={params.get('theme') === 'caribbean' ? 'caribbean' : 'rose'}><main style={{ maxWidth: 900, padding: 16, margin: 'auto' }}><p>Isolated synthetic photo preview. No real uploads or provider calls.</p>
    {followup && <button type="button" className="cc-secondary" onClick={() => requestFoodCamera()}>Camera and food log</button>}
    {followup && <button type="button" className="cc-secondary" onClick={() => setFollowupActive(value => !value)}>{followupActive ? 'Open chat over Food' : 'Return to Food'}</button>}
    {session.identity && <AccountPhotoMeal key={session.generation} followupActive={followupActive} onSaved={() => { fixture.savedCallbacks += 1; savedVersion(value => value + 1); }}/>}
    {params.has('receipt') && <AccountReceiptPhoto compact onSaved={() => {}}/>}
    {layout && <>
      {meals.map(meal => <button type="button" className="cc-secondary" key={meal.id} onClick={() => setSelectedMeal(meal.id)}>View saved meal</button>)}
      <SavedMealDialog mealId={selectedMeal} meals={[]} onSelect={setSelectedMeal} onClose={() => setSelectedMeal(null)}/>
      <section className="cc-card" aria-label="Today timeline"><h3>Timeline</h3><Timeline items={items} onOpen={item => setOpened(item.title)} onAll={() => setOpened('All signals history')}/></section>
      <p role="status">{opened}</p>
    </>}
  </main></div>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
