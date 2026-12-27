import { addDays, nutritionDayStart, validDay } from './nutritionModel.ts';
import type { StepsDay } from './stepsApi';

export type StepStory = {
  result: 'winner' | 'tie' | 'addition' | 'comparison';
  phone: number;
  ring: number;
  winner: 'galaxy_a55' | 'ringconn' | null;
  extra: number;
  total: number;
  /** Absolute difference between device totals. This cannot measure overlap. */
  gap: number;
};

function isCount(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100_000;
}

function instant(value: string): number {
  return typeof value === 'string' && validDay(value.slice(0, 10)) && /(?:Z|[+-]\d\d:\d\d)$/.test(value)
    ? Date.parse(value) : NaN;
}

// Older snapshots may have only an end or no times. Any supplied boundaries
// must fit the same local day, which can last 23 or 25 hours.
function validWindow({ date, windowStart, windowEnd }: StepsDay): boolean {
  if (typeof date !== 'string' || !validDay(date)) return false;
  if (windowStart === undefined && windowEnd === undefined) return true;
  const start = nutritionDayStart(date);
  if (windowStart !== undefined && instant(windowStart) !== start) return false;
  if (windowEnd === undefined) return true;
  const end = instant(windowEnd);
  return end > start && end <= nutritionDayStart(addDays(date, 1));
}

/** Explain only a complete Galaxy and RingConn pair. The server owns the
 * total. Its owner-reported sample repeats that total and is never a delta. */
export function stepStory(day: StepsDay): StepStory | null {
  const { count: total, source, winningSource, sources, sourcesCount, stepRevision, deviceSteps, untrackedSteps } = day;
  const reported = source === 'owner-reported';
  if (!isCount(total) || !validWindow(day) || day.windowBasis !== (reported ? 'reported_day' : 'calendar_day') ||
      (winningSource !== undefined && winningSource !== source) ||
      (stepRevision !== undefined && (!Number.isSafeInteger(stepRevision) || stepRevision < 1)) ||
      !Array.isArray(sources) || sources.length !== (reported ? 3 : 2) ||
      (sourcesCount !== undefined && sourcesCount !== sources.length)) return null;

  const phone = sources.find(s => s?.source === 'galaxy_a55')?.count;
  const ring = sources.find(s => s?.source === 'ringconn')?.count;
  if (!isCount(phone) || !isCount(ring)) return null;
  const higher = Math.max(phone, ring);
  const winner: StepStory['winner'] = phone === ring ? null : phone > ring ? 'galaxy_a55' : 'ringconn';
  const pair = { phone, ring, total, gap: Math.abs(phone - ring) };
  if (!reported) {
    if ((source !== 'galaxy_a55' && source !== 'ringconn') || (winner && winner !== source) ||
        total !== higher || untrackedSteps !== undefined ||
        (deviceSteps !== undefined && deviceSteps !== higher)) return null;
    return { ...pair, winner, extra: 0, result: winner ? 'winner' : 'tie' };
  }

  if (stepRevision === undefined || deviceSteps !== higher ||
      sources.find(s => s?.source === 'owner-reported')?.count !== total) return null;
  if (untrackedSteps !== undefined) {
    if (!isCount(untrackedSteps) || !untrackedSteps || higher + untrackedSteps > total) return null;
    if (higher + untrackedSteps === total) return { ...pair, winner, extra: untrackedSteps, result: 'addition' };
  }
  // A manual replacement or a higher saved floor takes precedence over both
  // devices. Leave its explanation to the separately verified step receipt.
  return { ...pair, winner: null, extra: 0, result: 'comparison' };
}

/** A single upload can be replayed without implying that a ring was present. */
export function singleGalaxy(day: StepsDay): boolean {
  return day.source === 'galaxy_a55' && (day.winningSource ?? day.source) === day.source &&
    day.windowBasis === 'calendar_day' && validWindow(day) && isCount(day.count) &&
    day.untrackedSteps === undefined && (day.deviceSteps ?? day.count) === day.count &&
    (day.sourcesCount ?? 1) === 1 && (!day.sources || (day.sources.length === 1 &&
      day.sources[0]?.source === day.source && day.sources[0]?.count === day.count));
}
