import {useCallback,useEffect,useRef,useState,type ComponentProps} from 'react';
import {WeightHistory} from './WeightHistory';
import {useDataChanged} from './dataChanges';
import {appleWeightSnapshots,loadWeightPage,normalizeWeightMeasurements,weightEntry,type WeightPage} from './weightApi';
export function WeightHistoryConnected(props:ComponentProps<typeof WeightHistory>){
 const [page,setPage]=useState<WeightPage|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);const generation=useRef(0),flight=useRef(false);
 const load=useCallback(async()=>{const g=++generation.current;flight.current=false;setPage(null);setBusy(true);setError('');try{const next=await loadWeightPage(props.range);if(g===generation.current)setPage(next);}catch(e){if(g===generation.current)setError(e instanceof Error?e.message:'Weight history unavailable.');}finally{if(g===generation.current)setBusy(false);}},[props.range]);
 useEffect(()=>{void load();const current=generation.current;return()=>{generation.current=current+1;};},[load]);
 useDataChanged(['weight'],()=>{void load();});
 const more=async()=>{if(!page?.nextCursor||flight.current)return;flight.current=true;const g=generation.current;setBusy(true);setError('');try{const next=await loadWeightPage(props.range,page.nextCursor);if(g===generation.current)setPage(current=>current?{...next,measurements:[...current.measurements,...next.measurements.filter(n=>!current.measurements.some(p=>p.id===n.id))]}:next);}catch(e){if(g===generation.current)setError(e instanceof Error?e.message:'Could not load older weights.');}finally{if(g===generation.current){flight.current=false;setBusy(false);}}};
 const now=Date.now();
 const measurements=(props.range.preset==='all'?normalizeWeightMeasurements(page):page?.measurements||[])
   .filter(m=>m.correction?.operation!=='exclude'&&Date.parse(m.measuredAt)<=now);
 const apple=appleWeightSnapshots(props.entries,props.range,now);
 const other=props.entries.filter(e=>e.type==='activity'&&!['measurement','excluded'].includes(String(e.details?.weightKind)));
 const partialFeed=!!props.hasMore;
 return <>
   {partialFeed&&<p className="cc-muted cc-small">Earlier Apple Health readings may still be on older pages. Load more below to include them.</p>}
   <WeightHistory {...props} entries={[...measurements.map(weightEntry),...apple,...other]}
     excludedEntries={(page?.excludedMeasurements||[]).map(weightEntry)} excludedTotal={page?.excludedTotal}
     loading={busy&&!page||props.loading&&!measurements.length} error={error||props.error}
     hasMore={!!page?.nextCursor||partialFeed} loadingMore={busy||props.loadingMore}
     onMore={()=>{if(page?.nextCursor)void more();if(partialFeed)props.onMore?.();}}
     onRefresh={()=>{void load();props.onRefresh();}}/>
   {page&&<details className="cc-coverage-details"><summary>Weight sync details</summary>
     <p className="cc-muted cc-small">{measurements.length} of {page.total} individual measurements loaded. {apple.length>0&&<>Apple Health · {apple.length} daily {apple.length===1?'snapshot':'snapshots'} loaded. Each day uses the latest available report and may reflect an average. </>}
       {page.coverage.initialSince?`Phone history available since ${page.coverage.initialSince}.`:'Initial phone history has not been confirmed.'} {page.coverage.lastSyncAt?`Last phone sync: ${page.coverage.lastSyncAt}.`:'No phone sync recorded yet.'}</p>
   </details>}
 </>;
}
