import {notifyDataChanged} from '../src/components/cupcake/dataChanges';
import {nutritionDay} from '../src/components/cupcake/nutritionModel';
if(!import.meta.env.DEV)throw Error('Development only');
await import('./a55-experience-preview');
const host=window as unknown as {syntheticReceiptNavigation:(owner:string,body:Record<string,unknown>)=>object|undefined};
const original=host.syntheticReceiptNavigation;
let saved=new URLSearchParams(location.search).has('saved'),failed=false;
const today=nutritionDay(),stamp=today+'T08:15:00-06:00';
const meal={id:'meal_'+'b'.repeat(32),status:'ready',source:'account-photo-estimate',description:'Protein shake',imageStored:false,
  consumedAt:stamp,createdAt:stamp,sheetLoggedAt:stamp,accountLoggedAt:stamp,logState:'logged',countedInTotals:true,
  total:{calories:210,protein_g:32,carbs_g:12,fat_g:4,fiber_g:2,sugar_g:5},calorieRange:{low:190,high:240},totalIsPartial:false,items:[]};
host.syntheticReceiptNavigation=(owner,body)=>{
  if(body.action==='food_history'){
    if(failed)throw Error('Fictional food refresh failure');
    return{meals:saved?[meal]:[],total:saved?1:0,nextCursor:null,pendingCount:0,pendingByDay:{},undatedLoggedCount:0};
  }
  if(body.action==='food_get'&&body.mealId===meal.id)return{meal};
  return original(owner,body);
};
const controls=document.createElement('aside');controls.setAttribute('aria-label','Fictional breakfast controls');
controls.style.cssText='position:fixed;right:8px;bottom:8px;z-index:200;display:flex;gap:6px;max-width:95vw;padding:8px;background:#14202a;color:white;border-radius:12px;flex-wrap:wrap;font:13px system-ui';
for(const[label,run]of [
  ['Empty day',()=>{saved=false;failed=false;}],['Save fictional breakfast',()=>{saved=true;failed=false;}],
  ['Fail food refresh',()=>{failed=true;}],['Recover food read',()=>{failed=false;}],
]as const){const button=document.createElement('button');button.textContent=label;button.style.cssText='padding:8px;border-radius:8px;background:#e8eff5;color:#13202a';button.onclick=()=>{run();notifyDataChanged('food');};controls.append(button);}
document.body.append(controls);
