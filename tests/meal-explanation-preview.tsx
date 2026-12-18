/* Isolated fictional records. No external requests or inference. */
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {SavedMealDialog} from '../src/components/cupcake/SavedMealDialog';
import {restoreSession} from '../src/components/cupcake/accountSession';
import type {FoodMeal} from '../src/components/cupcake/DashboardView';
import '../src/index.css';
import '../src/components/cupcake/studio.css';
import '../src/components/cupcake/design/tokens.css';
import '../src/components/cupcake/design/cupcake-theme.css';
import '../src/components/cupcake/assistant-appearance.css';
import '../src/components/cupcake/account-food.css';
import '../src/components/cupcake/noir/noir-light.generated.css';
import '../src/components/cupcake/noir/noir-light.css';

if(!import.meta.env.DEV)throw Error('Development only');
const params=new URLSearchParams(location.search);
document.documentElement.dataset.ccScheme=params.has('light')?'light':'dark';
const identity={account_id:'acc_fictional_meal_notes',email:'preview@example.invalid',name:'Meal preview'};
const base={calories:650,protein_g:67,carbs_g:54,fat_g:12};
const originalItems=[{id:'chicken',name:'Chicken',nutrition:{calories:400,protein_g:60,carbs_g:0,fat_g:10}},
  {id:'rice',name:'Rice',nutrition:{calories:200,protein_g:4,carbs_g:44,fat_g:1}},
  {id:'broccoli',name:'Broccoli',nutrition:{calories:50,protein_g:3,carbs_g:10,fat_g:1}}];
const initial:FoodMeal={id:'meal_'+'e'.repeat(32),status:'ready',source:'account-photo-estimate',imageStored:false,
  description:'Chicken, rice and broccoli',consumedAt:new Date().toISOString(),sheetLoggedAt:new Date().toISOString(),accountLoggedAt:new Date().toISOString(),
  logState:'logged',countedInTotals:true,total:Object.fromEntries(Object.entries(base).map(([key,v])=>[key,v*.5])),items:originalItems,
  adjustment:{editable:true,blockedReason:null,revision:'fictional-v1',note:'',summary:'',adjusted:false}};
const repeat=params.has('repeat');
const requests:Record<string,unknown>[]=[];
if(repeat){
  Object.assign(window,{repeatRequests:requests});
  const description='I had the same order from Clover Tacos tonight';
  const stamp='2026-12-17T19:30:00-06:00';
  Object.assign(initial,{description,source:'manual-entry',consumedAt:stamp,sheetLoggedAt:stamp,manualLoggedAt:stamp,
    accountLoggedAt:undefined,nutritionEstimateStatus:'unavailable',total:{calories:null},
    items:[{id:'placeholder',name:description,nutrition:{calories:null}}]});
}
const storageKey=repeat?'fictional-repeat-order':'fictional-meal-note';
let meal:FoodMeal=JSON.parse(sessionStorage.getItem(storageKey+'-record')||'null')||structuredClone(initial);
type Job={note:string;request: {request_id:string;status:string};proposal:Record<string,unknown>};
const jobs:Record<string,Job>=JSON.parse(sessionStorage.getItem(storageKey+'-jobs')||'{}');
let changed=0;
const persist=()=>{sessionStorage.setItem(storageKey+'-record',JSON.stringify(meal));sessionStorage.setItem(storageKey+'-jobs',JSON.stringify(jobs));};
const nativeFetch=window.fetch.bind(window);
window.fetch=async(input,init)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);
  if(url.origin===location.origin)return nativeFetch(input,init);
  if(!url.href.startsWith('https://automate.hales.ai/api/account/'))throw Error('External request blocked');
  const ok=(value:object)=>Response.json({ok:true,identity,...value});
  if(url.pathname.endsWith('/session'))return ok({});
  const body=JSON.parse(String(init?.body||'{}'));
  if(repeat){
    requests.push(body);
    if(body.action==='food_meal_illustration')return ok({illustration:{status:'none'}});
    if(body.action==='food_history')return ok({meals:[meal]});
    if(body.action==='receipt_list')return ok({receipts:[{id:'fictional-receipt',merchant:'Clover Taco',date:'2026-12-10',
      status:'matched',paymentMethod:'Visa ending 4242',grandTotal:18.75,lineItems:[
        {description:'Roasted corn taco',quantity:2,amount:14.25},{description:'Delivery fee',amount:4.50}]}]});
  }
  if(body.action==='food_get')return ok({meal:{...meal,portion:{editable:true,blockedReason:null,fraction:meal.total?.calories===325?.5:1,label:meal.total?.calories===325?'half':'full',choices:[.25,.5,.75,1],adjusted:!meal.adjustment?.adjusted}}});
  if(body.action==='food_adjustment_preview'){
    const unclear=String(body.note).toLowerCase().includes('some');
    jobs[body.request_id]={note:body.note,request:{request_id:body.request_id,status:'completed'},proposal:{mealId:meal.id,sourceRevision:body.expectedRevision,
      summary:'Kept all the chicken and broccoli. Left the rice.',needsClarification:unclear,clarification:unclear?'Which food did you leave, and roughly how much?':null,
      total:{calories:450,protein_g:63,carbs_g:10,fat_g:11},items:originalItems,
      changes:originalItems.map(item=>({id:item.id,name:item.name,fraction:item.id==='rice'?0:1,reason:item.id==='rice'?'Left on the plate':'Ate the full serving'}))}};
    if(repeat)jobs[body.request_id].proposal={mealId:meal.id,sourceRevision:body.expectedRevision,needsClarification:false,
      summary:'Two roasted corn tacos.',total:{calories:480},items:[{id:'tacos',name:'Roasted corn taco',quantity:2,nutrition:{calories:480}}]};
    persist();return ok(jobs[body.request_id]);
  }
  if(body.action==='food_adjustment_status')return jobs[body.request_id]?ok(jobs[body.request_id]):Response.json({ok:false,error:'meal_adjustment_not_found'},{status:404});
  if(body.action==='food_adjustment_apply'){
    const job=jobs[body.request_id];if(!job||job.proposal.needsClarification)throw Error('No ready preview');
    if(params.has('conflict'))return Response.json({ok:false,error:'meal_adjustment_source_changed'},{status:409});
    meal={...meal,total:job.proposal.total as FoodMeal['total'],adjustment:{editable:true,blockedReason:null,revision:'fictional-v'+(++changed+1),
      note:'I ate all the chicken and broccoli, but none of the rice.',summary:String(job.proposal.summary),adjusted:true}};
    meal.adjustment!.note=job.note;
    if(repeat)meal.items=job.proposal.items as FoodMeal['items'];
    persist();return ok({meal});
  }
  if(body.action==='food_adjustment_restore'){
    meal={...structuredClone(initial),total:base,adjustment:{...initial.adjustment!,revision:'fictional-restored'}};persist();return ok({meal});
  }
  throw Error('Unexpected fictional action '+body.action);
};
await restoreSession();
function Preview(){const[open,setOpen]=useState(true);return <div className="cc-app" data-entry="account" data-appearance={params.has('rose')?'rose':'caribbean'}>
  <main style={{padding:24}}><h1>Meal note preview</h1><p>Fictional meal. No real food records or AI requests.</p><button className="cc-primary" onClick={()=>setOpen(true)}>Open meal</button></main>
  <SavedMealDialog mealId={open?meal.id:null} meals={[]} onSelect={()=>{}} onClose={()=>setOpen(false)}/></div>;}
createRoot(document.getElementById('root')!).render(<Preview/>);
