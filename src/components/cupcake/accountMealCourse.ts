export type AccountMealCourse = { id: string; description: string; loggedAt: string; consumedAt: string };

const HOUR = 60 * 60 * 1000;

export function eligibleMealCourse(candidate: AccountMealCourse | undefined, consumedAt: string, now = Date.now()): AccountMealCourse | null {
  if (!candidate || !/^meal_[a-f0-9]{32}$/.test(candidate.id) || typeof candidate.description !== 'string') return null;
  const sincePhoto = now - Date.parse(candidate.loggedAt);
  const consumedGap = Math.abs(Date.parse(consumedAt) - Date.parse(candidate.consumedAt));
  return sincePhoto >= 0 && sincePhoto <= HOUR && consumedGap <= HOUR ? candidate : null;
}
