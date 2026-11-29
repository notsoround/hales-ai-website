import type { MealEnergyClock } from './mealEnergyClock';

// The same meal keeps its hue on both dials and in its Food detail row as other meals come and go.
export function mealDialColor(id: string): string {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  const hues = [166, 43, 259, 195, 335, 96, 218, 20];
  const hue = hues[(hash >>> 0) % hues.length] + (hash >>> 8) % 19 - 9;
  return `hsl(${hue} 66% var(--cc-clock-lightness, 64%))`;
}

type BandSegment = { id: string; kcal: number; remaining: number };
export function mealClockBand(clock: MealEnergyClock) {
  const active: BandSegment[] = [];
  for (const row of clock.rows) {
    if (row.kcal !== null && row.kcal > 0 && row.remainingKcal !== null && row.remainingKcal > 0) {
      active.push({ id: row.meal.id, kcal: row.kcal, remaining: row.remainingKcal });
    }
  }
  // Preserve both ends of the timeline on a crowded phone dial. The list includes every meal.
  const segments = active.length > 8 ? [active[0]!, ...active.slice(-7)] : active;
  const original = active.reduce((sum, row) => sum + row.kcal, 0);
  const fraction = original > 0 ? (clock.remainingKcal ?? 0) / original : 0;
  const preview = clock.rows.slice().reverse().map(({ meal, kcal, remainingKcal }) => ({
    id: meal.id, name: meal.description || 'Logged meal', caloriesKnown: kcal !== null, estimating: meal.nutritionEstimateStatus==='pending', remaining: remainingKcal,
  }));
  return { preview, segments, count: active.length, remaining: clock.remainingKcal, partial: clock.partial, finish: clock.finish, fraction };
}
export type MealClockBandData = ReturnType<typeof mealClockBand>;
