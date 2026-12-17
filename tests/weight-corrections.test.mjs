// Synthetic weights only; no owner health records.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {weightMeasurements,weightTime} from '../src/components/cupcake/weightHistoryModel.ts';

const element=(type,props)=>({type,props});
const jsx={jsx:element,jsxs:element};
const walk=e=>!e||typeof e!=='object'?[]:Array.isArray(e)?e.flatMap(walk):[e,...walk(e.props?.children)];
const text=e=>e==null?'':typeof e!=='object'?String(e):Array.isArray(e)?e.map(text).join(''):text(e.props?.children);
function moduleAt(path,imports){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:id=>imports[id]||{},Date,Intl});return exports;}
const api=moduleAt('src/components/cupcake/weightApi.ts',{'./library':{libraryRequest(){}}});
test('Apple Health uses the latest scale instant without becoming an editable manual entry',()=>{
 const page={measurements:[{id:'manual',weightLb:170,measuredAt:'2026-11-06T11:00:00Z'}]};
 const weight={source:'apple_health',label:'Apple Health',date:'2026-11-06',value:169,measuredAt:'2026-11-06T15:30:00Z'};
 const result=api.resolveHeadlineWeight(page,{weight});
 assert.equal(result.valueLb,169);
 assert.equal(result.measuredAtMs,Date.parse(weight.measuredAt));
 assert.equal(result.scaleRecord,null);
 assert.equal(api.resolveHeadlineWeight(page,{weight:{...weight,measuredAt:'2026-11-06T10:00:00Z'}}).valueLb,170);
});
const record=(id,changes={})=>({id,kind:'measurement',weightLb:175.2,measuredAt:'2026-09-20T19:00:00Z',source:'fixture.scale',recordId:'record-'+id,basis:'health_connect',...changes});
const corrected=record('corrected',{weightLb:173.6,basis:'owner_corrected',correction:{operation:'replace',originalLb:178.46,reportedLb:173.6,reason:'Owner clarified clothing affected the scale reading.',recordedAt:'2026-09-21T02:00:00Z'}});
const excluded=record('excluded',{weightLb:179.36,correction:{operation:'exclude',originalLb:179.36,reason:'Clothing affected this reading.',recordedAt:'2026-09-21T02:00:00Z'}});
const props={range:{preset:'week',start:'2026-09-14',end:'2026-09-20'},loading:false,error:'',onRange(){},onBack(){},onRefresh(){},onSelect(){}};

test('correction keeps original measurement time and explains provenance in detail body',()=>{
 const entry=api.weightEntry(corrected);
 assert.equal(entry.amount,173.6);assert.equal(entry.details.measuredAt,corrected.measuredAt);
 assert.equal(entry.details.weightBasis,'owner_corrected');assert.equal(entry.details.originalWeightLb,178.46);
 assert.match(entry.body,/173\.6 lb · corrected by you/);assert.match(entry.body,/Original scale reading: 178\.5 lb/);
 assert.match(entry.body,/original measurement time is unchanged/);assert.match(entry.body,/Owner clarified clothing/);
 assert.equal(entry.date,'2026-09-20');
});

test('excluded original remains available but cannot enter measurements or their trend',()=>{
 const entries=[api.weightEntry(record('normal')),api.weightEntry(corrected),api.weightEntry(excluded)];
 const points=weightMeasurements(entries);
 assert.equal(points.length,2);assert.deepEqual(points.map(p=>p.lb).sort(),[173.6,175.2]);
 const original=entries.at(-1);assert.equal(original.details.weightKind,'excluded');assert.equal(original.amount,179.36);
 assert.match(original.body,/excluded by you/);assert.match(original.body,/does not affect your weight graph or totals/);
});

test('weight history labels owner correction and keeps exclusions in a closed disclosure',()=>{
 const mod=moduleAt('src/components/cupcake/WeightHistory.tsx',{'react':{useState:()=>['',()=>{}]},'react/jsx-runtime':jsx,'./weightHistoryModel':{weightMeasurements,weightTime},'./weightApi':api});
 let selected;
 const tree=mod.WeightHistory({...props,entries:[api.weightEntry(corrected)],excludedEntries:[api.weightEntry(excluded)],excludedTotal:1,onSelect:e=>{selected=e;}});
 assert.match(text(tree),/Corrected by you/);
 const disclosure=walk(tree).find(e=>e.type==='details');assert.ok(disclosure);assert.equal(disclosure.props.open,undefined);
 assert.match(text(disclosure),/Excluded readings \(1\)/);assert.match(text(disclosure),/179\.4 lb · excluded by you/);
 walk(disclosure).find(e=>e.type==='button').props.onClick();assert.equal(selected.id,'weight:excluded');
 const chart=walk(tree).find(e=>e.type==='svg');assert.match(chart.props['aria-label'],/^1 timestamped/);
 assert.equal(walk(chart).filter(e=>e.type==='circle').length,1);
});

test('connected history separates canonical exclusions from chart and stale feed measurements',()=>{
 const page={measurements:[corrected],latestMeasurement:corrected,excludedMeasurements:[excluded],excludedTotal:1,nextCursor:null,total:1,coverage:{initialSince:null,lastSyncAt:null,lastObservedAt:null,resetCount:0}};
 let stateIndex=0;
 const react={useState:initial=>[stateIndex++===0?page:initial,()=>{}],useCallback:fn=>fn,useEffect(){},useRef:value=>({current:value})};
 function History(){}
 const mod=moduleAt('src/components/cupcake/WeightHistoryConnected.tsx',{'react':react,'react/jsx-runtime':jsx,'./WeightHistory':{WeightHistory:History},'./weightApi':api,'./dataChanges':{useDataChanged(areas,reload){assert.deepEqual(Array.from(areas),['weight']);assert.equal(typeof reload,'function');}}});
 const tree=mod.WeightHistoryConnected({...props,entries:[api.weightEntry(record('stale-feed')),api.weightEntry(excluded),{id:'aggregate',type:'activity',details:{weightKind:'aggregate'}}]});
 const view=walk(tree).find(e=>e.type===History);
 assert.deepEqual(Array.from(view.props.entries,e=>e.id),['weight:corrected','aggregate']);
 assert.deepEqual(Array.from(view.props.excludedEntries,e=>e.id),['weight:excluded']);
 assert.equal(view.props.excludedTotal,1);
});

test('old weight responses without correction metadata remain readable',()=>{
 const {basis,...legacy}=record('legacy');void basis;
 const entry=api.weightEntry(legacy);assert.equal(entry.details.weightBasis,'health_connect');assert.equal(entry.title,'Weight measurement');
 assert.equal(weightMeasurements([entry]).length,1);assert.doesNotMatch(entry.body,/corrected|excluded/);
});

test('manual weights remain plotted and are labeled as owner reports in detail and history',()=>{
 const manual=record('manual',{basis:'owner_reported',source:'owner-reported-weight',note:'Synthetic owner note'});
 const entry=api.weightEntry(manual);
 assert.equal(entry.title,'Owner-reported weight');assert.match(entry.body,/reported by you/);
 assert.match(entry.body,/entered manually, not synced from Health Connect/);assert.match(entry.body,/Synthetic owner note/);
 assert.equal(weightMeasurements([entry]).length,1);
 assert.equal(api.weightProvenanceLabel(manual.basis,manual.source),'Reported by you');
 const mod=moduleAt('src/components/cupcake/WeightHistory.tsx',{'react':{useState:()=>['',()=>{}]},'react/jsx-runtime':jsx,'./weightHistoryModel':{weightMeasurements,weightTime},'./weightApi':api});
 const tree=mod.WeightHistory({...props,entries:[entry]});
 assert.match(text(tree),/Reported by you/);assert.doesNotMatch(text(tree),/Scale measurement|original scale reading/);
});

test('corrected manual weights preserve their original owner-reported provenance',()=>{
 const manual=record('corrected-manual',{...corrected,source:'owner-reported-weight'});
 const entry=api.weightEntry(manual);
 assert.match(entry.body,/Original owner-reported weight/);assert.doesNotMatch(entry.body,/Original scale reading/);
 assert.equal(api.weightProvenanceLabel(manual.basis,manual.source),'Corrected by you · owner-reported');
 assert.equal(api.weightProvenanceLabel('health_connect','fixture.scale'),'Scale measurement');
});

test('Apple source day controls commitment credit, even on a secondary reading',()=>{
 const now=Date.parse('2026-11-07T06:45:00Z');
 const weight={source:'apple_health',date:'2026-11-06',value:165.25,measuredAt:'2026-11-07T06:15:00Z'};
 assert.equal(api.hasAppleWeighIn({weight},'2026-11-06',now),true);
 assert.equal(api.hasAppleWeighIn({weight},'2026-11-07',now),false);
 assert.equal(api.hasAppleWeighIn({weight:null,weight_others:[weight]},weight.date,now),true);
 for(const changes of [{measuredAt:'bad'},{measuredAt:'2026-11-07T06:59:00Z'},{date:'2026-11-08'},{value:NaN}]){
   const w={...weight,...changes};
   assert.equal(api.hasAppleWeighIn({weight:w},w.date,now),false);
   assert.equal(api.resolveHeadlineWeight(null,{weight:w},now),null);
 }
 const reading=api.resolveHeadlineWeight(null,{weight:{...weight,previous:{date:'2026-11-05',change:-1}}},now);
 assert.equal(reading.deltaRef,'since Nov 5');
 assert.equal(reading.scaleRecord,null);
});

test('history uses one latest source snapshot per day and never exposes an editable Apple record',()=>{
 const now=Date.parse('2026-11-06T19:00:00Z');
 const range={preset:'week',start:'2026-10-31',end:'2026-11-06'};
 const row=(id,at,day='2026-11-06')=>({id,type:'weight',date:day,time:'',details:{metric:'weight_body_mass',weightLb:164.5,
   observedAt:at,dateOnly:true,recordId:'cannot-propagate',reported:{source:'private'}}});
 const recent=row('apple-health:second','2026-11-06T17:00:00Z');
 const snapshots=api.appleWeightSnapshots([
   recent,row('apple-health:first','2026-11-06T14:00:00Z'),recent,
   row('apple-health:future','2026-11-06T21:00:00Z'),row('weight:second','2026-11-06T18:00:00Z'),
   row('apple-health:before','2026-10-29T14:00:00Z','2026-10-29'),row('apple-health:bad','invalid'),
 ],range,now);
 assert.equal(snapshots.length,1);
 const native=[recent,row('apple-health:another','2026-11-06T14:00:00Z'),recent]
   .map(item=>({...item,details:{...item.details,coverage:'healthkit_weight_sample'}}));
 assert.equal(api.appleWeightSnapshots(native,range,now).length,2);
 const [point]=weightMeasurements(snapshots);
 assert.equal(point.at,Date.parse(recent.details.observedAt));
 assert.equal(point.entry.id,recent.id);
 assert.equal(point.entry.type,'weight');
 assert.equal(point.entry.details.recordId,undefined);
 assert.equal(point.entry.details.reported,undefined);
 assert.equal(api.weightProvenanceLabel(point.entry.details.weightBasis),'Apple Health · read-only');
 const direct=api.weightEntry(record('second',{measuredAt:recent.details.observedAt,weightLb:164.5}));
 assert.deepEqual(weightMeasurements([direct,...snapshots]).map(p=>p.entry.id),['weight:second']);
});

test('history loads remaining Apple feed pages even after weight_list is exhausted',()=>{
 const page={measurements:[],latestMeasurement:null,excludedMeasurements:[],excludedTotal:0,nextCursor:null,total:0,coverage:{}};
 let i=0,more=0;
 const react={useState:initial=>[i++===0?page:initial,()=>{}],useCallback:fn=>fn,useEffect(){},useRef:value=>({current:value})};
 function History(){}
 const mod=moduleAt('src/components/cupcake/WeightHistoryConnected.tsx',{'react':react,'react/jsx-runtime':jsx,'./WeightHistory':{WeightHistory:History},'./weightApi':api,'./dataChanges':{useDataChanged(){}}});
 const tree=mod.WeightHistoryConnected({...props,entries:[],hasMore:true,onMore:()=>more++});
 const view=walk(tree).find(e=>e.type===History);
 assert.equal(view.props.hasMore,true);
 assert.match(text(tree),/older pages/);
 view.props.onMore();
 assert.equal(more,1);
});
