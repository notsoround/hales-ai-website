/* eslint-disable react-refresh/only-export-components -- Isolated synthetic development fixture. */
import { useState, useSyncExternalStore } from 'react';
import VoiceSaveCards from '../src/components/cupcake/VoiceSaveCards';
import { SavedMealDialog } from '../src/components/cupcake/SavedMealDialog';
import { createRoot } from 'react-dom/client';
import { QuickChat } from '../src/components/cupcake/QuickChat';
import { AccountFoodPlan } from '../src/components/cupcake/AccountFoodPlan';
import { restoreSession, sessionSnapshot, subscribeSession } from '../src/components/cupcake/accountSession';
import { AccountLabsSettings } from '../src/components/cupcake/AccountLabsSettings';
import '../src/index.css';
import '../src/components/cupcake/design/tokens.css';
import '../src/components/cupcake/design/cupcake-theme.css';
import '../src/components/cupcake/account-base.css';

if (!import.meta.env.DEV) throw Error('Synthetic assistant suggestions preview is development only.');
const identity = { account_id: 'acc_suggest_a', email: 'a@example.invalid', name: 'Synthetic A' };
type Turn = { id: string; text: string; status: string; retryAfter: number; error?: string; response?: { reply: string; model: string } };
const threads = new Map<string, { id: string; title: string; turns: Turn[] }>();
const saved = { cash: new Map<string, Record<string, unknown>>(), meals: new Map<string, unknown>(), exercise: new Map<string, unknown>(), weights: new Map<string, unknown>(), outcomes: new Map<string, unknown>() };
const estimates = new Map<string, string>();
const describedMeal = {id:'meal_synthetic_blank',status:'ready',source:'manual-entry',logState:'logged',countedInTotals:true,
  description:'One small synthetic plum',consumedAt:'2026-01-01T13:00:00Z',imageStored:false,total:{calories:null,protein_g:0},
  sheetLoggedAt:'2026-01-01T13:05:00Z',manualLoggedAt:'2026-01-01T13:05:00Z',
  items:[{id:'meal_synthetic_blank_item_1',name:'One small synthetic plum',nutrition:{calories:null,protein_g:0}}],
  adjustment:{editable:true,blockedReason:null,revision:'synthetic-source-revision',note:'',summary:'',adjusted:false}} as Record<string,unknown>;
function syntheticEstimate(description:string) {
  return description==='Something' ? {total:{calories:null},needsClarification:true,clarification:'What food and portion did you have?'}
    : {total:{calories:180,protein_g:9,carbs_g:22},calorieRange:{low:140,high:210},items:[{name:'Synthetic food',portionAssumption:'One small serving.'}]};
}
const fixture = { loseCashAck:false, loseMealAck:false, describedMeal, requests: [] as Record<string, unknown>[], blocked: [] as string[], replies: [] as string[], failNext: '' as string,
  plan: { title: 'Synthetic week', meals: [{ name: 'Mon dinner', items: ['salmon', 'rice'] }], groceries: '- [ ] Oats\n- [x] Rice' } as Record<string, unknown> | null,
  answer() { for (const thread of threads.values()) for (const turn of thread.turns) if (turn.status === 'queued') { turn.status = 'completed'; turn.response = { reply: fixture.replies.shift() || 'Okay.', model: 'synthetic' }; } },
  saved, workoutPlan: null as unknown, settings: { calorieTarget: 2200, expenditureEstimate: 2600, effectiveFrom: '2026-01-01' } as Record<string, unknown>,
  meals: [{ id: 'meal_syn_a1', status: 'logged', description: 'Synthetic burrito bowl', consumedAt: new Date(Date.now() - 3 * 3600000).toISOString(), total: { calories: 900 }, portion: { editable: true, fraction: 1 } as Record<string, unknown> }, { id: 'meal_syn_old', status: 'logged', description: 'Synthetic sheet-era meal', consumedAt: new Date(Date.now() - 86400000).toISOString(), total: { calories: 400 }, portion: { editable: false } as Record<string, unknown> }] as Array<Record<string, unknown> & { id: string; portion: Record<string, unknown>; total: Record<string, unknown> }>,
  workouts: [{ id: 'ex_syn0001aaaa', description: 'Synthetic walk logged by mistake', performedAt: new Date(Date.now() - 7200000).toISOString(), minutes: 30, kcal: 150, basis: 'local-met' }] as Array<Record<string, unknown> & { id: string }>,
  links: [{ id: 'lnk_syn_77', day: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()), merchant: 'Synthetic Coffee Co', amount: 6.4, status: 'pending' }] as Array<Record<string, unknown> & { id: string }> };
(window as unknown as { suggestFixture: typeof fixture }).suggestFixture = fixture;
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.origin === location.origin) return nativeFetch(input, init);
  const body = JSON.parse(String(init?.body || '{}')), response = (data: object, status = 200) => Response.json({ ok: status < 400, ...data, identity }, { status });
  if (url.href === 'https://automate.hales.ai/api/account/session') return response({});
  if (url.href !== 'https://automate.hales.ai/api/account/data') { fixture.blocked.push(url.href); throw Error('External networking forbidden.'); }
  fixture.requests.push(body);
  if (fixture.failNext && body.action === fixture.failNext) { fixture.failNext = ''; return response({ error: 'synthetic_failure' }, 500); }
  switch (body.action) {
    case 'spending_summary': {
      const end = new Date(body.date + 'T12:00:00Z'), start = new Date(end);
      if (body.period === 'week') start.setUTCDate(start.getUTCDate() - (start.getUTCDay()+6)%7);
      return response({summary:{period:body.period,start:start.toISOString().slice(0,10),end:body.date,currency:'USD',
        postedCents:3612,cashCents:620,refundCents:100,pendingCents:400,netCents:4132,foodNetCents:1460,
        bankPendingCents:100,bankPendingCount:1,alertPendingCents:300,alertPendingCount:2,
        receiptBackedAlertPendingCents:175,receiptBackedAlertPendingCount:1,unverifiedPendingAlertCount:3,
        coverage:{status:'partial',bankComplete:false,bankCheckedAt:'2026-11-12T15:30:00Z',unclassifiedCount:1,unresolvedCount:0}}});
    }
    case 'cash_purchase_save': {
      const replayed = saved.cash.has(body.requestId), purchase={id:body.requestId,date:body.date,merchant:body.merchant,category:body.category,amountCents:body.amountCents};
      saved.cash.set(body.requestId,purchase);
      if(fixture.loseCashAck) { fixture.loseCashAck=false; throw Error('Lost synthetic cash receipt'); }
      return response({purchase,replayed});
    }
    case 'quick_chat_list': return response({ threads: [...threads.values()].map(t => ({ id: t.id, title: t.title })) });
    case 'quick_chat_create': threads.set(body.threadId, { id: body.threadId, title: body.title, turns: [] }); return response({ thread: structuredClone(threads.get(body.threadId)) });
    case 'quick_chat_begin': { const thread = threads.get(body.threadId)!; thread.turns.push({ id: body.turnId, text: body.text, status: 'queued', retryAfter: 0 }); return response({ thread: structuredClone(thread), acquired: true, execution: 'server' }); }
    case 'quick_chat_get': return response({ thread: structuredClone(threads.get(body.threadId)) });
    case 'coach_plan_get': return response({ plan: { ...(fixture.plan ? { meal_plan: fixture.plan } : {}), ...(fixture.workoutPlan ? { workout_template: fixture.workoutPlan } : {}) } });
    case 'coach_plan_set': {
      if (body.kind === 'meal_plan' && JSON.stringify(body.expected_value) !== JSON.stringify(fixture.plan)) return response({ error: 'plan_conflict' }, 409);
      if (body.kind === 'workout_template') { fixture.workoutPlan = body.value; return response({ workout_template: body.value }); }
      fixture.plan = body.value; return response({ meal_plan: body.value });
    }
    case 'food_description_estimate':
      estimates.set(body.request_id,body.description);
      return response({request:{request_id:body.request_id,status:'queued'}});
    case 'food_description_estimate_status':
      return response({request:{request_id:body.request_id,status:'completed'},estimate:syntheticEstimate(estimates.get(body.request_id)!)});
    case 'food_description_estimate_apply':
      if(body.mealId!==describedMeal.id || estimates.get(body.request_id)!==describedMeal.description) return response({error:'invalid'},400);
      Object.assign(describedMeal,{descriptionEstimateId:body.request_id,descriptionAnalysis:{reportedNutrients:['protein_g']},total:{calories:180,protein_g:0}});
      return response({meal:describedMeal,updated:true});
    case 'food_calories_correct': {
      const total=describedMeal.total as {calories:number|null};
      if(body.mealId!==describedMeal.id || total.calories!==body.expectedCalories) return response({error:'meal_calories_changed'},409);
      Object.assign(describedMeal,{total:{...total,calories:body.calories},calorieSource:'user_corrected'});
      return response({meal:describedMeal,updated:true});
    }
    case 'food_manual_log': {
      const replayed = saved.meals.has(body.dedupeKey);
      if (!replayed) saved.meals.set(body.dedupeKey,body);
      const first = saved.meals.get(body.dedupeKey) as typeof body;
      const estimate=first.descriptionEstimateId ? syntheticEstimate(estimates.get(first.descriptionEstimateId)!) : undefined;
      if(fixture.loseMealAck) {fixture.loseMealAck=false;throw new TypeError('Synthetic lost network response');}
      return response({meal:{id:'meal_'+body.dedupeKey,descriptionEstimateId:first.descriptionEstimateId,total:{...estimate?.total,...first.total}},matchesRequest:JSON.stringify(body)===JSON.stringify(first),replayed});
    }
    case 'exercise_log': { const replayed = saved.exercise.has(body.requestId); saved.exercise.set(body.requestId, body); return response({ entry: { id: body.requestId }, replayed }); }
    case 'weight_add': { const replayed = saved.weights.has(body.requestId); saved.weights.set(body.requestId, body); return response({ entry: { id: body.requestId }, replayed }); }
    case 'glucose_add': return response({ entry: { id: body.requestId }, replayed: false });
    case 'food_settings_get': return response({ settings: fixture.settings });
    case 'food_settings_save': { fixture.settings = { calorieTarget: body.calorieTarget, expenditureEstimate: body.expenditureEstimate, effectiveFrom: body.effectiveFrom }; return response({ settings: fixture.settings }); }
    case 'food_history':
    case 'food_list': return response({ meals: fixture.meals });
    case 'food_get': { const meal = body.mealId===describedMeal.id ? describedMeal : fixture.meals.find(m => m.id === body.mealId); return meal ? response({ meal }) : response({ error: 'meal_not_found' }, 404); }
    case 'food_portion_set': { const meal = fixture.meals.find(m => m.id === body.mealId)!; meal.portion = { editable: true, fraction: body.fraction }; meal.total = { calories: Math.round(900 * body.fraction) }; return response({ meal, unchanged: false }); }
    case 'exercise_list': return response({ entries: fixture.workouts });
    case 'exercise_delete': { const before = fixture.workouts.length; fixture.workouts = fixture.workouts.filter(w => w.id !== body.id); return response({ deleted: fixture.workouts.length < before, id: body.id }); }
    case 'reconcile_list': return response({ links: fixture.links, spend_total: 0 });
    case 'reconcile_resolve': { const link = fixture.links.find(l => l.id === body.id); if (!link) return response({ error: 'Link not found' }, 400); link.status = body.status; return response({ resolved: true }); }
    case 'outcome_record': { saved.outcomes.set(body.id, body); return response({ entry: { id: body.id } }); }
  }
  throw Error('Unexpected synthetic action ' + body.action);
};
await restoreSession();
const fixtureCallTime = new Date(Date.now() - 60000).toISOString();
const separateActivity = new URLSearchParams(location.search).has('separateActivity');
const reviewFixture=new URLSearchParams(location.search).has('descriptionReview');
function Preview() {
  const session = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const [selected,setSelected] = useState<string|null>(null);
  const [mount,setMount]=useState(0);
  if(reviewFixture && session.identity) return <div className="cc-app"><main>
    <button onClick={()=>setMount(n=>n+1)}>Reopen Assistant</button>
    <QuickChat key={mount} speak={false} mediaBusy={false}/><AccountLabsSettings/>
    <output hidden data-fixture-call-time={fixtureCallTime}/><VoiceSaveCards recordedAt={fixtureCallTime} sessionId="synthetic-phone-recap"
      suppressExercise={separateActivity} suppressSteps={separateActivity}
      transcriptText={separateActivity ? "User: I moved boxes for 15 minutes and ate a synthetic pear and some stew." : "User: I had a synthetic snack."}/>
    <button onClick={()=>setSelected(String(describedMeal.id))}>Open old snack</button>
    <SavedMealDialog mealId={selected} meals={[]} onSelect={setSelected} onClose={()=>setSelected(null)}/>
  </main></div>;
  return <div className="cc-app" data-appearance="rose" data-entry="account"><main style={{ maxWidth: 900, margin: 'auto', padding: 16 }}><p>Isolated synthetic assistant suggestions. No live chat, records or providers.</p>{session.identity && <><section aria-label="Labs settings"><AccountLabsSettings/></section><QuickChat speak={false} mediaBusy={false}/><section aria-label="Groceries preview"><AccountFoodPlan section="groceries" onPlan={() => {}}/></section></>}</main></div>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
