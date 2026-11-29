import { addDays, nutritionDay, validDay } from './nutritionModel.ts';

type ScaleCheckin = { date?: string; source?: string; weight_lb?: number; extra?: { bmr_kcal?: number }; flags?: Record<string, unknown> };
type WeighIn = { measuredAt?: string; weightLb?: number };
export type ClockBody = { restingKcalPerDay: number | null; restingSource: 'scale' | 'weight' | null; weightKg: number | null };

/** Only a recent reading from this account can set a rate. Never substitute a default adult. */
export function clockBody(now: number, checkins: ScaleCheckin[], weights: WeighIn[]): ClockBody {
  const today = nutritionDay(new Date(now)), oldest = addDays(today, -30);
  const recent = checkins.filter(row => validDay(row?.date ?? '') && row.date! >= oldest && row.date! <= today)
    .sort((a, b) => b.date!.localeCompare(a.date!));
  const scale = recent.find(row => row.source === 'ihome_scale' && !row.flags?.bmr_kcal
    && Number.isFinite(row.extra?.bmr_kcal) && row.extra!.bmr_kcal! >= 300 && row.extra!.bmr_kcal! <= 6000);
  const validLb = (lb: unknown): lb is number => typeof lb === 'number' && Number.isFinite(lb) && lb > 0;
  // Use the corrected ledger reading on a same-day tie. The scale check-in
  // is date-only and may precede it.
  const weighIn = weights.filter(row => validLb(row?.weightLb) && row.measuredAt && Number.isFinite(Date.parse(row.measuredAt))
    && Date.parse(row.measuredAt) <= now && nutritionDay(row.measuredAt) >= oldest)
    .sort((a,b) => Date.parse(b.measuredAt!) - Date.parse(a.measuredAt!))[0];
  const scaleWeight = recent.find(row => row.source === 'ihome_scale' && !row.flags?.weight_lb && validLb(row.weight_lb));
  const lb = weighIn && (!scaleWeight || nutritionDay(weighIn.measuredAt!) >= scaleWeight.date!) ? weighIn.weightLb : scaleWeight?.weight_lb;
  const weightKg = lb ? lb * 0.45359237 : null;
  if (scale) return { restingSource:'scale', restingKcalPerDay:scale.extra!.bmr_kcal!, weightKg };
  if (weightKg) return { restingSource:'weight', restingKcalPerDay:24 * weightKg, weightKg };
  return { restingSource:null, restingKcalPerDay:null, weightKg:null };
}

export type WalkingInterval = { startAt: number; endAt: number; kcal: number };
/** Net (above one resting MET), using the same 3.5-MET walking intensity as exerciseEstimate. */
export function clockWalking(rows: unknown, weightKg: number | null, now: number): WalkingInterval[] {
  if (!Array.isArray(rows) || !weightKg || !Number.isFinite(weightKg) || weightKg <= 0) return [];
  return rows.flatMap(row => {
    if (!row || typeof row.start !== 'string' || typeof row.end !== 'string' || !Number.isInteger(row.steps) || row.steps < 0 || row.steps > 100000) return [];
    const startAt = Date.parse(row.start), endAt = Date.parse(row.end);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt > now || endAt <= startAt || endAt - startAt > 35 * 60000) return [];
    const assumedWalkingMinutes = row.steps / 100;
    return [{ startAt, endAt, kcal: (3.5 - 1) * weightKg * assumedWalkingMinutes / 60 }];
  });
}
