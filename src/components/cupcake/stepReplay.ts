import { addDays, nutritionDayStart, validDay } from './nutritionModel.ts';

type StepSegment = { start: number; end: number; steps: number };
export type StepReplay = {
  segments: StepSegment[];
  /** Index of the largest observed increment, earliest in case of a tie. */
  peak: number;
  total: number;
  /** Continuous from Chicago midnight through the last observation, matching the phone. */
  complete: boolean;
};

const validCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100_000;

function instant(value: unknown) {
  // Never let the browser assume a local offset or roll an impossible date into the next month.
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(value)
      || !validDay(value.slice(0, 10))) return NaN;
  return Date.parse(value);
}

/** Account-scoped Galaxy increments only. The phone total is a ceiling, never a
 * starting point. Gaps stay empty even if the daily count suggests a walk. */
export function stepReplay(rows: unknown, day: string, phone: number, now: number): StepReplay | null {
  if (!Array.isArray(rows) || !rows.length || rows.length > 1024 || typeof day !== 'string' ||
      !validDay(day) || !validCount(phone) || !Number.isFinite(now)) return null;

  const midnight = nutritionDayStart(day);
  const cutoff = Math.min(now, nutritionDayStart(addDays(day, 1)));
  const observed: StepSegment[] = [];
  for (const row of rows) {
    if (!row || !validCount(row.steps)) return null;
    const start = instant(row.start), end = instant(row.end);
    if (!(start >= midnight && start < end && end <= cutoff && end - start <= 35 * 60_000)) return null;
    observed.push({ start, end, steps: row.steps });
  }
  observed.sort((a, b) => a.start - b.start);
  const segments: StepSegment[] = [];
  let total = 0, peak = 0, continuous = true;
  for (const segment of observed) {
    const previous = segments[segments.length - 1];
    if (previous && segment.start === previous.start && segment.end === previous.end && segment.steps === previous.steps) continue;
    const boundary = previous?.end ?? midnight;
    if (segment.start < boundary) return null;
    if (segment.start > boundary) continuous = false;
    total += segment.steps;
    if (total > phone) return null;
    if (segments.length && segment.steps > segments[peak]!.steps) peak = segments.length;
    segments.push(segment);
  }
  return { segments, total, peak, complete: continuous && total === phone };
}
