import sampleMeal from '../src/components/cupcake/noir/scenes/meal-art/salad.webp?inline';
// Local development fixture. Never connects to production or uses a real record.
import { nutritionDay } from '../src/components/cupcake/nutritionModel';
if (!import.meta.env.DEV) throw Error('Development fixture only');
await import('./account-receipt-navigation-preview');
const today = nutritionDay();
const threadId = '10000000-0000-4000-8000-000000000077';
const longTitle = 'Save cards from a voice conversation';
const params = new URLSearchParams(location.search);
const state = { hasMeal: !params.has('emptyLog'), failFood: params.has('foodError'), reads: 0, actions: [] as string[] };
const host = window as unknown as {
  a55Fixture: typeof state;
  syntheticReceiptNavigation: (owner: string, body: Record<string, unknown>) => object | undefined;
  syntheticQuickChatServer: (owner: string, body: Record<string, unknown>) => Promise<object>;
};
const original = host.syntheticReceiptNavigation;
host.a55Fixture = state;
const description = 'A saved meal with vegetables, rice, beans and a long description that should never consume the whole phone screen before showing its nutrition. Full original wording is retained here.';
const mealTime = today + (params.has('breakfast') ? 'T08:00:00-06:00' : 'T12:00:00-06:00');
const meal = { id: 'meal_' + '7'.repeat(32), status: 'ready', source: 'account-photo-estimate', description,
  createdAt: mealTime, consumedAt: mealTime, sheetLoggedAt: mealTime,
  countedInTotals: true, total: { calories: 540, protein_g: 23, carbs_g: 67, fat_g: 17, fiber_g: 9 }, totalIsPartial: false, items: [] };
if (params.has('spokenDrink')) Object.assign(meal, {
  source: 'manual-entry', description: 'This is a quick note testing my can of soda water',
  displayTitle: 'Lime sparkling water · 12 oz', nutritionEstimateStatus: 'applied', total: { calories: 0 },
});
host.syntheticReceiptNavigation = (owner, body) => {
  state.actions.push(String(body.action));
  if (body.action === 'feed_get' && params.has('talkDeepDetail')) {
    const detail = Array.from({length: 20}, (_, index) =>
      `Section ${index + 1}. This fictional timeline note is long enough to revisit a deep reading position during a call.`).join('\n\n');
    return {items:[{id:'synthetic-deep-detail',type:'exercise',title:'Synthetic long timeline detail',body:detail,
      date:today,time:'08:00',ts:Date.now()-60_000}],nextCursor:null,
      coverage:{start:today,end:today,source:'owned-local-ledgers',localComplete:true,complete:true}};
  }
  if (params.has('appleWeighIn')) {
    const at = params.has('futureWeight') ? 'T20:15:00-07:00' : 'T07:15:00-07:00';
    const weight = { value: 165.5, source: 'apple_health', label: 'Apple Health', date: today, measuredAt: today + at,
      previous: { value: 166, date: '2026-12-04', change: -0.5 } };
    if (body.action === 'body_headline_get') return { body: { weight, weight_others: [] } };
    if (body.action === 'feed_get') return {
      items: [{id:'apple-health:synthetic', type:'weight', date:today, time:'', title:'Apple Health weight',
        body:'Synthetic weight', details:{metric:'weight_body_mass',weightLb:weight.value,observedAt:weight.measuredAt,dateOnly:true}}],
      nextCursor:null,coverage:{start:today,end:today,source:'owned-local-ledgers',localComplete:true,complete:true},
    };
  }
  if (body.action === 'weight_list' && params.has('weightReadFailure')) throw TypeError('Synthetic weight read unavailable');
  if (body.action === 'weight_list' && params.has('weighedToday')) {
    const reading = { id: 'synthetic-weigh-in', kind: 'measurement', weightLb: 180, measuredAt: today + 'T07:00:00-06:00',
      source: 'health-connect', recordId: 'synthetic-scale' };
    return { measurements: [reading], latestMeasurement: reading, total: 1, nextCursor: null, coverage: {} };
  }
  if (body.action === 'steps_list' && params.has('testedSteps')) {
    return { entries: [{ date: today, count: 500, source: 'galaxy_a55', windowBasis: 'calendar_day' }] };
  }
  if (body.action === 'clock_period' && body.start === today && body.end === today) {
    return { start:today, end:today, timeZone:'America/Chicago', spending:null,
      history:{ coverage:{goals:true}, days:[{date:today, sleepSource:null, asleepMinutes:null, sessionMinutes:null,
        screenMinutes:null, screenWindow:null, apps:[], steps:null, exerciseMinutes:null, goalDone:null, goalText:null, weighed:null}] } };
  }
  if (body.action === 'food_history' && params.has('overnightScore')) {
    const consumedAt = new Date(Date.now()-8*3600000).toISOString();
    return { meals:[{...meal, consumedAt, sheetLoggedAt:consumedAt}], total:1, nextCursor:null, pendingCount:0, undatedLoggedCount:0 };
  }
  const coverage = params.get('calorieCase');
  if (coverage && body.action === 'food_settings_get') {
    return { settings: { calorieTarget: 2000, expenditureEstimate: 2200, effectiveFrom: '2026-01-01', versions: [] } };
  }
  if (coverage && body.action === 'food_history') {
    state.reads++;
    if (state.failFood) throw TypeError('Synthetic refresh failed');
    const known = { ...meal, total: { calories: coverage === 'zero' ? 0 : 320 } };
    const missing = { ...meal, id: 'meal_' + '3'.repeat(32), description: 'Saved meal awaiting nutrition',
      total: { calories: null }, totalIsPartial: true, nutritionEstimateStatus: 'pending' };
    const records = coverage === 'missing' ? [missing] : coverage === 'mixed' ? [known, missing]
      : ['zero', 'known-pending'].includes(coverage) ? [known] : [];
    const pending = ['photo', 'known-pending'].includes(coverage) ? 1 : 0;
    return { meals: records, total: records.length, nextCursor: null, pendingCount: pending,
      pendingByDay: pending ? { [today]: 1 } : {}, undatedLoggedCount: 0 };
  }
  if (body.action === 'intake_get' && params.has('coach')) {
    return { intake: { schemaVersion: 1, revision: 1, status: 'complete',
      answers: { goal: null, dietaryPreferences: [], foodsToAvoid: [], coachingStyle: params.get('coach') } } };
  }
  if (body.action === 'food_history' && params.has('twoCourses')) {
    const course = { ...meal, id: 'meal_' + '5'.repeat(32), sameMealAs: meal.id, mealGroupId: meal.id,
      description: 'Lime sorbet', consumedAt: today + 'T08:20:00-06:00', total: { calories: 90, carbs_g: 22 } };
    return { meals: [meal, course], total: 2, nextCursor: null, pendingCount: 0, undatedLoggedCount: 0 };
  }
  if (body.action === 'food_history' && params.has('mixedMacros')) {
    return { meals: [{ ...meal, total: { calories: 540, protein_g: 23, fat_g: 0 } }],
      total: 1, nextCursor: null, pendingCount: 0, undatedLoggedCount: 0 };
  }
  if (body.action === 'food_history') {
    state.reads++;
    if (state.failFood) throw TypeError('Synthetic food read unavailable');
    return { meals: state.hasMeal ? [meal] : [], total: state.hasMeal ? 1 : 0, nextCursor: null, pendingCount: 0, undatedLoggedCount: 0 };
  }
  if (body.action === 'food_get') return { meal };
  if (body.action === 'food_photo') return { photo: { dataUrl: sampleMeal } };
  if (body.action === 'ringconn_night_list') return { entries: [] };
  if (body.action === 'daily_recap') return { recap: { date: body.date, timezone: 'America/Chicago',
    meals: { status:'recorded',entries:[],recordCount:1,loggedCalories:540 }, exercise: {status:'no_record',entries:[],recordCount:0},
    sleep: { status:'recorded',asleepMinutes:params.has('shortSleep')?327:428,estimated:true,source:'google_sleep_api_phone' }, steps: {status:'no_record'}, weight: {status:'no_record'} } };
  if (body.action === 'notifications_summary') return { staleSyncs:1,items:[{id:'weight-stale',kind:'stale_sync',count:1,title:'Weight needs a check',detail:'Review the last saved reading',targetTab:'fitness'}] };
  if (body.action === 'analysis_list') return { analyses: [{id:'saved-closeout',date:today,mode:'closeout',reply:'## A useful day\n\n**Saved evidence** remains available.',createdAt:new Date().toISOString()}] };
  if (body.action === 'analysis_get') return {analysis:{id:'saved-closeout',date:today,reply:'## A useful day\n\n**Saved evidence** remains available.'}};
  if (body.action === 'coach_plan_get') return {plan:{meal_plan:{title:'Fictional plan',groceries:'Groceries are handled by an external grocery bot; no shopping lists here.',meals:[]}}};
  return original(owner,body);
};
host.syntheticQuickChatServer = async (_owner, body) => {
  state.actions.push(String(body.action));
  if (body.action === 'quick_chat_list') return { status:200,value:{ok:true,threads:[{id:threadId,title:longTitle,createdAt:1796216400},{id:threadId+'b',title:longTitle,createdAt:1796302800}]} };
  if (body.action === 'quick_chat_get') return {status:200,value:{ok:true,thread:{id:threadId,title:longTitle,turns:[{id:'uncertain-turn',text:'My original unsent-again question',status:'uncertain',retryAfter:0}]}}};
  throw Error('The preview must not start AI work: '+body.action);
};
