import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mealTimer, dayBalance, rhythmTime } from '../src/components/cupcake/mealRhythm.ts';
import { nutritionDay, nutritionDays } from '../src/components/cupcake/nutritionModel.ts';

const hour = 3600000;
const t = Date.parse('2026-12-09T10:36:03-06:00');
function meal(id, when, calories=300) {
  return { id, consumedAt:new Date(when).toISOString(), source:'manual-entry', countedInTotals:true,
    logState:'logged', total:{calories}, description:'Test' };
}
const latest = meal('plate', t-16*hour);
const history = {meals:[latest],complete:true,undatedLoggedCount:0,pendingCount:0};
test('last counted course wins once and timestamp is not rounded up before goal',()=>{
  const log = { ...history, meals:[latest,meal('starter', t-17*hour),latest,
    {...meal('discarded', t-15*hour),countedInTotals:false}] };
  assert.equal(mealTimer(log,t-1,16).phase,'near');
  assert.equal(mealTimer(log,t-1,16).minutes,959);
  assert.equal(mealTimer(log,t,16).phase,'reached');
  assert.equal(mealTimer(log,t,16).end,t);
  assert.equal(mealTimer(log,t,17).phase,'near');
  assert.equal(mealTimer(log,t+8*hour,16).phase,'paused');
  assert.equal(mealTimer(log,t,16,true).phase,'paused');
  assert.equal(mealTimer({...log,meals:[...log.meals,meal('snack',t-60000)]},t,16).minutes,1);
});
test('time past a chosen goal counts only complete minutes within the verified interval',()=>{
  assert.equal(mealTimer(history,t-1,16).pastGoalMinutes,null);
  assert.equal(mealTimer(history,t,16).pastGoalMinutes,0);
  assert.equal(mealTimer(history,t+59_999,16).pastGoalMinutes,0);
  assert.equal(mealTimer(history,t+60_000,16).pastGoalMinutes,1);
  assert.equal(mealTimer(history,t+7*hour,16).pastGoalMinutes,420);
  assert.equal(mealTimer(history,t,14).pastGoalMinutes,120);
  assert.equal(mealTimer(history,t,18).pastGoalMinutes,null);
  assert.equal(mealTimer(history,t,16,true).pastGoalMinutes,null);
  assert.equal(mealTimer(history,t+8*hour,16).pastGoalMinutes,null);
  assert.equal(mealTimer({...history,meals:[latest,meal('snack',t)]},t+hour,16).pastGoalMinutes,null);
});
test('partial, future and uncertain logs pause progress without allowing old pending photos to block today',()=>{
  for (const unsafe of [
    null,{...history,complete:false},{...history,pendingCount:1},{...history,undatedLoggedCount:1},
    {...history,meals:[latest,meal('future',t+hour)]},
    {...history,meals:[latest,{id:'unknown',date:'2026-12-08',sheetLoggedAt:'saved'}]},
    {...history,pendingCount:1,pendingByDay:{'2026-12-08':1}}
  ]) assert.equal(mealTimer(unsafe,t,16).phase,'paused');
  assert.equal(mealTimer({...history,pendingCount:1,pendingByDay:{'2026-10-10':1}},t,16).phase,'reached');
  assert.doesNotMatch(rhythmTime(t-72*hour,t),/yesterday/);
});
test('duration crosses daylight saving with the same elapsed hours, regardless of browser timezone',()=>{
  const start = Date.parse('2026-03-07T19:00:00-06:00');
  const end = mealTimer({...history,meals:[meal('dst',start)]},start+4*hour,16).end;
  assert.equal(end,start+16*hour);
  assert.match(rhythmTime(end,start),/12:00\s*PM CT tomorrow/);
});

const settings={calorieTarget:2000,expenditureEstimate:2400,effectiveFrom:'2025-01-01'};
function balance(now,meals,extra={},burn=settings.expenditureEstimate) {
  const [today]=nutritionDays(meals,[nutritionDay(new Date(now))],{...settings,expenditureEstimate:burn},new Date(now));
  return dayBalance({...history,meals,...extra},today,now);
}
test('today rolls forward without adding wearable calories or projecting into tomorrow',()=>{
  const midday=Date.parse('2026-12-09T12:00:00-06:00');
  const food=[meal('plate',midday-hour,1300)];
  assert.equal(balance(midday,food).balance,100);
  assert.equal(balance(midday,food).crossing,midday+hour);
  assert.equal(balance(midday+hour,food).balance,0);
  assert.equal(balance(midday+2*hour,food).balance,-100);
  assert.equal(balance(midday+2*hour,food).crossing,null);
  assert.equal(balance(midday,[meal('later',midday-hour,2400)]).crossing,null);
  assert.equal(balance(midday,food,{},null).balance,null);
  assert.equal(balance(midday,food,{},null).targetLeft,700);
  assert.equal(balance(midday,[]).empty,true);
  assert.equal(balance(midday,[]).balance,null);
  assert.equal(balance(midday,food,{pendingCount:1}).balance,null);
  assert.equal(balance(midday,[meal('future',midday+hour)]).crossing,null);
  assert.equal(balance(midday,[meal('unknown',midday-hour,null)]).balance,null);
});
test('balance uses Chicago day length on a 23h day',()=>{
  const start = Date.parse('2026-03-08T00:00:00-06:00');
  const data = balance(start+9*hour,[meal('dst',start+2*hour,1200)]);
  assert.equal(data.crossing,start+11.5*hour);
});
