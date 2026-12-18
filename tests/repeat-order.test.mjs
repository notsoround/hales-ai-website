// Fictional meals and receipts only. No network, audio, or provider requests.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
const server=await createServer({configFile:false,envDir:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false}});
try {
  const { repeatOrders,repeatOrderIntent }=await server.ssrLoadModule('/src/components/cupcake/repeatOrder.ts');
  const { quickLogRequest,saveQuickLog }=await server.ssrLoadModule('/src/components/cupcake/quickLogActions.ts');
  const day='2026-09-15';
  const text='I got the exact same tacos from Clover Tacos as last time via DoorDash';
  const receipt={id:'first',date:'2026-09-08',merchant:'Clover Taco',status:'matched',lineItems:[
    {description:'Lime taco',quantity:2,amount:16.58},{description:'Discount',kind:'discount'},{description:'Delivery fee',amount:3}]};
  const previous={...receipt,id:'second',date:'2026-08-11',lineItems:[{description:'Red salsa taco'}]};
  const meal={id:'third',description:'Clover Taco — one mushroom taco',consumedAt:'2026-08-20T02:30:00Z',
    countedInTotals:true, sheetLoggedAt:'2026-08-20T03:00:00Z', total:{calories:350,carbs_g:28,sugar_g:0,privateField:'no'}};
  const ignored=[{...receipt,merchant:'DoorDash'},{...receipt,merchant:'Tacos'},{...receipt,date:day},
    {...receipt,duplicateOf:'first'},{...receipt,status:'failed'},{...receipt,excludeFromTotals:true},
    {...receipt,date:'2026-09-28'},{...receipt,skippedLineItems:['unreadable']},{...receipt,merchant:'Silver Tacos'}];
  for (const query of [text,'I had another order of the same order of Clover Taco tonight and finished eating it at 7 p.m.',
    'I ordered the same thing from Clover Taco via DoorDash']) {
    assert.equal(repeatOrderIntent(query),true);
    assert.equal(repeatOrders(query,day,ignored,[]).choices.length,0);
    const result=repeatOrders(query,day,[previous,...ignored,receipt],[meal,{...meal,id:'fourth',countedInTotals:false}]);
    assert.deepEqual(result.choices.map(c=>c.day),['2026-09-08','2026-08-19','2026-08-11']);
    assert.deepEqual(result.choices[0],{day:receipt.date,source:'Receipt',description:'Clover Taco — 2 × Lime taco'});
    assert.deepEqual(result.choices[1].total,{calories:350,carbs_g:28,sugar_g:0});
  }
  for (const s of ['I did not eat the same tacos','I will order the same tacos tomorrow','I had pizza for dinner',
    'What did I have the last time at Clover Taco?', 'I walked the same steps after dinner','Did I order the same food?'])
    assert.equal(repeatOrderIntent(s),false,s);
  assert.deepEqual(repeatOrders('I had the same DoorDash order',day,[receipt],[meal]).choices,[]);
  assert.equal(repeatOrders(text,day,[],[{...meal,totalIsPartial:true}]).choices[0].total,undefined);
  const now={...meal,description:text,consumedAt:'2026-09-15T19:22:00Z'};
  assert.deepEqual(repeatOrders(text,day,[],[now]),{sameDay:true,choices:[]});
  assert.deepEqual(repeatOrders(text,day,[],[now],now.id),{sameDay:false,choices:[]});
  const [copied]=repeatOrders(text,day,[],[meal]).choices;
  const draft={kind:'meal',requestId:'new-key',text:copied.description,day,time:'13:45',copied};
  const at=Date.parse('2026-09-15T22:00:00Z');
  const request=quickLogRequest(draft,at);
  assert.equal(request.consumedAt,'2026-09-15T18:45:00.000Z');
  assert.equal(request.dedupeKey,'new-key');
  assert.equal(request.autoApplyEstimate,undefined);
  assert.equal(request.descriptionEstimateId,undefined);
  assert.deepEqual(request.total,copied.total);
  const edited=quickLogRequest({...draft,text:'half a lime taco'},at);
  assert.equal(edited.autoApplyEstimate,true);
  assert.deepEqual(edited.total,{});
  const saved={...request,id:'saved',manualLoggedAt:'2026-09-15T22:00:00Z',countedInTotals:true,logState:'logged'};
  const send=async r=>r.action==='food_get'?{meal:saved}:{matchesRequest:true,meal:{id:'saved'}};
  assert.equal((await saveQuickLog(request,send)).detail,'350 kcal saved.');
  saved.total={calories:100};
  await assert.rejects(saveQuickLog(request,send),/totals not confirmed/);
  console.log('PASS repeat order intent, receipt redaction, matching, date, partial and duplicate handling, edits and confirmed totals');
} finally {await server.close();}
