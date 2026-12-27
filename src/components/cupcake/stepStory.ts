import { addDays, nutritionDayStart, validDay } from './nutritionModel.ts';
import type { StepDeviceReading, StepsDay } from './stepsApi';

export const STEP_DEVICES = ['galaxy_a55', 'ringconn', 'iphone'] as const;
export type StepDevice = typeof STEP_DEVICES[number];

export type StepStory = {
  result: 'winner' | 'tie' | 'addition' | 'comparison';
  phone?: number;
  ring?: number;
  iphone?: number;
  winner: StepDevice | null;
  extra: number;
  total: number;
  /** Lead over the next verified reading, never a measure of overlap. */
  gap: number;
};

export function isStepCount(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100_000;
}

export function stepInstant(value: unknown): number {
  return typeof value === 'string' && validDay(value.slice(0, 10)) && /(?:Z|[+-]\d\d:\d\d)$/.test(value)
    ? Date.parse(value) : NaN;
}

// Older snapshots may have only an end or no times. Any supplied boundaries
// must fit the same local day, which can last 23 or 25 hours.
function validWindow({ date, windowStart, windowEnd }: StepsDay): boolean {
  if (typeof date !== 'string' || !validDay(date)) return false;
  if (windowStart === undefined && windowEnd === undefined) return true;
  const start = nutritionDayStart(date);
  if (windowStart !== undefined && stepInstant(windowStart) !== start) return false;
  if (windowEnd === undefined) return true;
  const end = stepInstant(windowEnd);
  return end > start && end <= nutritionDayStart(addDays(date, 1));
}

/** Old days know only which devices contributed. Never infer another device or its time. */
export function stepReadings(day: StepsDay): StepDeviceReading[] {
  if (day.deviceReadings) return day.deviceReadings;
  return STEP_DEVICES.flatMap(source => {
    const sample = day.sources?.find(s => s?.source === source);
    return sample ? [{ source, count:sample.count, status:'verified', observedAt:null }] : [];
  });
}

/** Replay belongs to this exact set of readings, including a corrected lower count. */
export function replaySnapshot(day: StepsDay): string {
  return JSON.stringify([day.date, day.source, day.count, day.windowEnd, day.stepRevision, stepReadings(day)]);
}

/** The server owns the total. The reported sample repeats that total and is
 * never a delta. Only verified readings can match the eligible source list. */
export function stepStory(day: StepsDay): StepStory | null {
  const { count:total, source, winningSource, sources, sourcesCount, stepRevision, deviceSteps, untrackedSteps } = day;
  const reported = source === 'owner-reported';
  if (!isStepCount(total) || !validWindow(day) || day.windowBasis !== (reported ? 'reported_day' : 'calendar_day') ||
      (winningSource !== undefined && winningSource !== source) ||
      (stepRevision !== undefined && (!Number.isSafeInteger(stepRevision) || stepRevision < 1)) ||
      !Array.isArray(sources) || (sourcesCount !== undefined && sourcesCount !== sources.length)) return null;

  const eligible: { source:StepDevice; count:number }[] = [];
  const devices: Pick<StepStory, 'phone' | 'ring' | 'iphone' | 'total' | 'gap'> = { total, gap:0 };
  for (const reading of stepReadings(day)) {
    if (reading.status !== 'verified') continue;
    const { source, count } = reading;
    if (!isStepCount(count) || !sources.some(s => s?.source === source && s.count === count)) return null;
    eligible.push({ source, count });
    if (source === 'galaxy_a55') devices.phone = count;
    else if (source === 'ringconn') devices.ring = count;
    else devices.iphone = count;
  }
  if ((!day.deviceReadings && eligible.length < 2) || sources.length !== eligible.length + Number(reported)) return null;
  const [first, second] = eligible.sort((a,b) => b.count - a.count);
  const highest = first?.count ?? null;
  const tied = !!second && second.count === highest;
  const winner = tied ? null : first?.source ?? null;
  if (second) devices.gap = first.count - second.count;
  if (!reported) {
    if (total !== highest || !eligible.some(r => r.source === source && r.count === total) ||
        untrackedSteps !== undefined || (deviceSteps !== undefined && deviceSteps !== highest)) return null;
    return { ...devices, winner, extra:0, result:tied ? 'tie' : 'winner' };
  }

  if (stepRevision === undefined || deviceSteps !== highest ||
      sources.find(s => s?.source === 'owner-reported')?.count !== total) return null;
  if (untrackedSteps !== undefined) {
    if (!isStepCount(untrackedSteps) || !untrackedSteps || (highest ?? 0) + untrackedSteps > total) return null;
    if (highest !== null && highest + untrackedSteps === total) return { ...devices, winner, extra:untrackedSteps, result:'addition' };
  }
  // A manual replacement or a higher saved floor takes precedence. Leave
  // its explanation to the separately verified step receipt.
  return { ...devices, winner:null, extra:0, result:'comparison' };
}

/** A single upload can be replayed without implying that a ring was present. */
export function singleGalaxy(day: StepsDay): boolean {
  return !day.deviceReadings && day.source === 'galaxy_a55' && (day.winningSource ?? day.source) === day.source &&
    day.windowBasis === 'calendar_day' && validWindow(day) && isStepCount(day.count) &&
    day.untrackedSteps === undefined && (day.deviceSteps ?? day.count) === day.count &&
    (day.sourcesCount ?? 1) === 1 && (!day.sources || (day.sources.length === 1 &&
      day.sources[0]?.source === day.source && day.sources[0]?.count === day.count));
}
