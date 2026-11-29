import { addDays, nutritionDay, nutritionDayStart, NUTRITION_TIME_ZONE } from './nutritionModel.ts';

export const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = typeof WEEK[number];
export type FastingSchedule = { days: Weekday[]; cutoff: string; hours: number };
export const INITIAL_SCHEDULE: FastingSchedule = { days: [...WEEK], cutoff: '19:00', hours: 16 };
export function readSchedule(value: unknown): FastingSchedule | null {
  if (value == null) return null;
  const s = value as Partial<FastingSchedule>;
  if (!Array.isArray(s.days) || !s.days.length || s.days.some(day => !WEEK.includes(day))
      || new Set(s.days).size !== s.days.length || typeof s.cutoff !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s.cutoff)
      || typeof s.hours !== 'number' || !Number.isInteger(s.hours) || s.hours < 1 || s.hours > 23) {
    throw Error('Your saved fasting schedule could not be read.');
  }
  return { days: s.days, cutoff: s.cutoff, hours: s.hours };
}

const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: NUTRITION_TIME_ZONE, hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
const displayTime = new Intl.DateTimeFormat('en-US', { timeZone: NUTRITION_TIME_ZONE, weekday:'short', hour:'numeric', minute:'2-digit' });

/** Resolve a local cutoff using the offsets at both ends of its Chicago date. On a fold
 *  use the first occurrence. A nonexistent spring-forward time moves forward by the gap. */
function cutoffInstant(day: string, hhmm: string): number {
  const [h,m] = hhmm.split(':').map(Number);
  const minutes = 60*h + m;
  const candidates = [nutritionDayStart(day) + minutes*60000, nutritionDayStart(addDays(day,1)) - (1440-minutes)*60000].sort((a,b) => a-b);
  return candidates.find(at => localTime.format(at) === hhmm && nutritionDay(new Date(at)) === day) ?? candidates[1];
}

export function plannedFastOn(plan: FastingSchedule, day: string) {
  const weekday = WEEK[(new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7];
  if (!plan.days.includes(weekday)) return null;
  const start = cutoffInstant(day, plan.cutoff), end = start + plan.hours * 3600000;
  return {start, end, label: displayTime.format(start) + ' → ' + displayTime.format(end)};
}

export function fastingWindow(plan: FastingSchedule, now: number) {
  const today = nutritionDay(new Date(now));
  // Yesterday's cutoff can still be active this morning. Otherwise show the next selected weekday.
  for (let offset = -1; offset <= 7; offset++) {
    const day = addDays(today, offset);
    const period = plannedFastOn(plan,day);
    if (period && period.end > now) return { ...period, active: period.start <= now };
  }
  throw Error('No weekdays selected');
}
