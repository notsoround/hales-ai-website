import { useEffect, useState } from 'react';
import { accountData } from './accountSession';
import { checkedSummary, type Period, type Summary } from './spendingSummary';

export function useSpendingSummary(date: string | null, period: Period, revision: number) {
  const [result, setResult] = useState<{key: string; summary: Summary | null; failed: boolean}>();
  const key = date + '/' + period + '/' + revision;
  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    accountData<{summary: Summary}>({action:'spending_summary', date, period}, controller.signal)
      .then(response => checkedSummary(response.summary, period, date))
      .then(summary => { if (!controller.signal.aborted) setResult({key,summary,failed:false}); })
      .catch(() => { if (!controller.signal.aborted) setResult({key,summary:null,failed:true}); });
    return () => controller.abort();
  }, [date, period, key]);
  return result?.key === key ? result : {summary:null, failed:false};
}
