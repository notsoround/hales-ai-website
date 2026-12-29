import { foodDayCoverageReady, uncountedPhotoNotice, loggedMeals, mealDay, NUTRITION_TIME_ZONE, nutritionDay, type NutritionHistory } from '../nutritionModel.ts';
import { shortMealTitle } from '../presentationText.ts';

export type TodayGuidance = {
  title:string; detail:string; action:'meal'|'camera'|'food'|'retry'|null; actionLabel:string; mealId?:string;
  state:'loading'|'error'|'empty'|'saved'|'pending'|'partial';
};

/** Feedback comes from saved food evidence. A calorie target and a commitment are separate choices. */
export function todayGuidance({name,now,history,error,processing=false}: {
  name:string;now:number;history:NutritionHistory|null;error?:string;processing?:boolean;
}):TodayGuidance {
  const hourOf=(value:number)=>Number(new Intl.DateTimeFormat('en-US',{timeZone:NUTRITION_TIME_ZONE,hour:'numeric',hourCycle:'h23'}).format(new Date(value)));
  const hour=hourOf(now),today=nutritionDay(new Date(now));
  const mealName=hour<11?'breakfast':hour<16?'lunch':'dinner';
  const meals=loggedMeals(history?.meals??[]).filter(meal=>mealDay(meal)===today && (!meal.consumedAt || Date.parse(meal.consumedAt)<=now));
  const latest=meals[meals.length-1];
  if(!history)return error
    ? {state:'error',title:'Let’s check your food log.',detail:'Your meals couldn’t refresh. This does not mean nothing was logged.',action:'retry',actionLabel:'Retry food log'}
    : {state:'loading',title:'Checking your food log…',detail:'Your saved meals will appear here.',action:null,actionLabel:''};
  if(processing)return {state:'pending',title:'Your photo is being estimated.',detail:'It will appear in today’s totals once the meal is confirmed.',action:'food',actionLabel:'Check meal photo'};
  const pending = uncountedPhotoNotice(history,today);
  if(pending)return {state:'pending',title:'Check your meal photo.',detail:pending+'.',action:'food',actionLabel:'Open food log'};
  if(latest){
    const eatenHour=latest.consumedAt?hourOf(Date.parse(latest.consumedAt)):null;
    const occasion=eatenHour===null?'Meal':eatenHour>=5&&eatenHour<11?'Breakfast':eatenHour>=11&&eatenHour<16?'Lunch':eatenHour>=16&&eatenHour<22?'Dinner':'Meal';
    const title=latest.nutritionEstimateStatus==='pending'?`${occasion} saved. Estimating nutrition…`:`${occasion} logged.`;
    const protein=latest.total?.protein_g;
    const detail=[shortMealTitle(latest.displayTitle||latest.description||'Your meal'),typeof protein==='number'&&Number.isFinite(protein)?`${protein.toLocaleString()} g protein recorded`:null,
      error?'Showing saved data; refresh is unavailable.':null].filter(Boolean).join(' · ');
    return {state:'saved',title,detail,action:'meal',actionLabel:`Review ${occasion.toLowerCase()}`,mealId:latest.id};
  }
  if(error)return {state:'error',title:'Let’s check your food log.',detail:'Showing saved data. We couldn’t confirm today’s meals.',action:'retry',actionLabel:'Retry food log'};
  if(!foodDayCoverageReady(history,today))return {state:'partial',title:'Your food log is still catching up.',detail:'Some meals may be missing from this view.',action:'food',actionLabel:'Open food log'};
  return {state:'empty',title:`${hour<12?'Morning':hour<17?'Afternoon':'Evening'}, ${name}.`,
    detail:`Ready for ${mealName}? A photo or a quick description will start your food log.`,action:'camera',actionLabel:`Log ${mealName}`};
}
