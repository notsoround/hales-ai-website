import type { DashboardEntry } from './DashboardView';
export function weightMeasurements(entries: DashboardEntry[]) {
  const points = entries.flatMap(entry => {
    const detail = entry.details;
    const ledger = entry.type === 'activity' && detail?.weightKind === 'measurement';
    const apple = entry.type === 'weight' && entry.id.startsWith('apple-health:') && detail?.weightKind === 'apple_snapshot';
    if ((!ledger && !apple) || typeof detail?.measuredAt !== 'string' || typeof detail.weightLb !== 'number' || !Number.isFinite(detail.weightLb)) return [];
    const at = Date.parse(detail.measuredAt);
    return Number.isFinite(at) ? [{entry, at, lb: detail.weightLb}] : [];
  });
  // Keep the ledger record when the same reading is also mirrored via Apple.
  const key = (p: typeof points[number]) => p.at + '/' + p.lb.toFixed(1);
  const direct = new Set(points.filter(p => p.entry.type === 'activity').map(key));
  return points.filter(p => p.entry.type !== 'weight' || !direct.has(key(p)))
    .sort((a,b)=>a.at-b.at || a.entry.id.localeCompare(b.entry.id));
}
export function weightTime(value: string | number) { return new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(value)); }
