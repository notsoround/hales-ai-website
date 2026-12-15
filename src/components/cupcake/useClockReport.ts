import { useEffect, useState } from 'react';
import { accountData } from './accountSession';
import { useDataChanged } from './dataChanges';
import { checkedPeriod, type ClockPeriod, type ClockReport } from './clockPeriod';

export function useClockReport(period:ClockPeriod, scope:string|null = '') {
  const {start,end} = period;
  const [revision,refresh] = useState(0);
  const key = scope === null ? null : [scope,start,end,revision].join('/');
  const [state,set] = useState<{key:string;report:ClockReport|null}>();
  const retry = () => refresh(n=>n+1);
  useDataChanged(['purchase','plan','exercise','weight','outcome'],retry);
  useEffect(()=>{
    if (key === null) return;
    const controller = new AbortController();
    accountData<ClockReport>({action:'clock_period',start,end},controller.signal)
      .then(reply=>checkedPeriod(reply,{start,end,kind:'custom'}))
      .then(report=>{if(!controller.signal.aborted) set({key,report});})
      .catch(()=>{if(!controller.signal.aborted) set({key,report:null});});
    return ()=>controller.abort();
  },[start,end,key]);
  return {report:state?.key===key ? state.report : undefined,retry};
}
