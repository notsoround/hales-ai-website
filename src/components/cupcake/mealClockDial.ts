import type { MealClockRow, MealEnergyClock } from './mealEnergyClock';

export function clockKcal(value: number) {
  return value > 0 && value < 1 ? '<1' : Math.round(value).toLocaleString();
}

// The same meal keeps its hue on both dials and in its Food detail row as other meals come and go.
export function mealDialColor(id: string): string {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  const hues = [166, 43, 259, 195, 335, 96, 218, 20];
  const hue = hues[(hash >>> 0) % hues.length] + (hash >>> 8) % 19 - 9;
  return `hsl(${hue} 66% var(--cc-clock-lightness, 64%))`;
}

export function mealClockEntry({ meal, kcal, remainingKcal }: MealClockRow) {
  const name = meal.description || 'Logged meal';
  return {
    id: meal.id, name: meal.mealKind === 'snack' ? `Snack · ${name}` : meal.sameMealAs ? `Another course · ${name}` : name,
    consumedAt: meal.consumedAt, estimating: meal.nutritionEstimateStatus === 'pending',
    kcal, remaining: remainingKcal,
    fraction: kcal !== null && kcal > 0 && remainingKcal !== null ? Math.min(1, Math.max(0, remainingKcal / kcal)) : null,
  };
}

/** Use the same denominator on every surface, including meals omitted from a crowded dial. */
export function mealClockFraction(clock: MealEnergyClock) {
  const original = clock.rows.reduce((sum, row) => sum + (row.remainingKcal === null ? 0 : row.kcal ?? 0), 0);
  return original > 0 ? Math.min(1, Math.max(0, (clock.remainingKcal ?? 0) / original)) : 0;
}

export function mealClockBand(clock: MealEnergyClock) {
  const entries = clock.rows.map(mealClockEntry);
  const active = entries.filter(row => row.fraction !== null && row.fraction > 0);
  // Preserve both ends of the timeline on a crowded phone dial. The list includes every meal.
  const segments = active.length > 8 ? [active[0]!, ...active.slice(-7)] : active;
  return { preview: entries.reverse(), segments, count: active.length, remaining: clock.remainingKcal,
    partial: clock.partial, finish: clock.finish, fraction: mealClockFraction(clock) };
}
export type MealClockBandData = ReturnType<typeof mealClockBand>;
