import { addDays, nutritionDay, nutritionDayStart } from './nutritionModel.ts';
// Daily Health Connect / Apple Health / multi-device steps from the private library (owner-only steps_list).
// Multi-device uploads report the daily maximum across sources (never summed across phones).
// Until the library supports steps_list every call reports `unavailable`.
import type { LibraryRequest } from './glucoseApi';
import { isUnknownAction } from './exerciseApi.ts';

export const DAILY_STEP_GOAL = 8000;

export type StepsSourceSample = { source: string; count: number };

export type StepsDay = {
  date: string;
  count: number;
  windowBasis: string;
  windowStart?: string;
  windowEnd?: string;
  source: string;
  winningSource?: string;
  sourcesCount?: number;
  updatedAt?: string;
  capturedAt?: string;
  sources?: StepsSourceSample[];
  stepRevision?: number;
  deviceSteps?: number | null;
  untrackedSteps?: number;
};

export class StepsUnavailableError extends Error {
  constructor() { super('Steps are not available from the library yet.'); this.name = 'StepsUnavailableError'; }
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function parseSources(value: unknown): StepsSourceSample[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: StepsSourceSample[] = [];
  for (const item of value) {
    if (!record(item)) continue;
    const source = nonEmptyString(item.source);
    const count = item.count;
    if (!source || typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > 100000) continue;
    out.push({ source, count });
  }
  return out.length ? out : undefined;
}

export function parseStepsDay(value: unknown): StepsDay | null {
  if (!record(value) || typeof value.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return null;
  const count = value.count;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > 100000) return null;
  const source = nonEmptyString(value.source) ?? 'health_connect';
  const winningSource = nonEmptyString(value.winningSource);
  const sourcesCount = typeof value.sourcesCount === 'number' && Number.isInteger(value.sourcesCount) && value.sourcesCount >= 1
    ? value.sourcesCount
    : undefined;
  const capturedAt = nonEmptyString(value.capturedAt);
  const updatedAt = nonEmptyString(value.updatedAt) ?? capturedAt ?? nonEmptyString(value.receivedAt);
  const sources = parseSources(value.sources);
  const { stepRevision, deviceSteps, untrackedSteps } = value;
  const hasReport = typeof stepRevision === 'number' && Number.isSafeInteger(stepRevision) && stepRevision > 0;
  const validDevice = deviceSteps === null || (typeof deviceSteps === 'number' && Number.isInteger(deviceSteps)
    && deviceSteps >= 0 && deviceSteps <= 100000);
  // The service has already included these steps in count. Never stack them
  // again, or describe an invalid breakdown as a legacy manual total.
  if (untrackedSteps !== undefined && (!hasReport || !validDevice || source !== 'owner-reported'
    || typeof untrackedSteps !== 'number' || !Number.isInteger(untrackedSteps) || untrackedSteps < 1
    || untrackedSteps + (deviceSteps ?? 0) > count)) return null;
  const windowStart = nonEmptyString(value.windowStart);
  const windowEnd = nonEmptyString(value.windowEnd);
  return {
    date: value.date,
    count,
    windowBasis: typeof value.windowBasis === 'string' ? value.windowBasis : 'unknown',
    source,
    ...(windowStart ? { windowStart } : {}),
    ...(windowEnd ? { windowEnd } : {}),
    ...(winningSource ? { winningSource } : {}),
    ...(sourcesCount !== undefined ? { sourcesCount } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(capturedAt ? { capturedAt } : {}),
    ...(sources ? { sources } : {}),
    ...(hasReport ? { stepRevision } : {}),
    ...(hasReport && validDevice ? { deviceSteps } : {}),
    ...(untrackedSteps !== undefined ? { untrackedSteps } : {}),
  };
}

/** All uploaded days in [start, end] (YYYY-MM-DD, Chicago days), sorted newest first. */
export async function stepsHistory(request: LibraryRequest, start: string, end: string) {
  let data: { entries?: unknown; averageSource?: string };
  try { data = await request<typeof data>({ action: 'steps_list', start, end }); }
  catch (error) { if (isUnknownAction(error)) throw new StepsUnavailableError(); throw error; }
  if (!Array.isArray(data.entries)) throw new Error('Invalid step history response.');
  const days = data.entries.map(parseStepsDay).filter((d): d is StepsDay => d !== null);
  if (start === end && data.entries.length && (days.length !== 1 || days[0].date !== start)) {
    throw new Error('Could not verify the current step reading.');
  }
  days.sort((a, b) => b.date.localeCompare(a.date));
  return { days, phoneAverage: data.averageSource === 'galaxy_a55' || days.some(day =>
    day.source === 'galaxy_a55' || (day.source === 'ringconn' && day.sources?.some(s => s.source === 'galaxy_a55'))) };
}

export async function listStepsDays(request: LibraryRequest, start: string, end: string): Promise<StepsDay[]> {
  return (await stepsHistory(request, start, end)).days;
}

/**
 * The daily winner and the phone average answer different questions.
 * Only a shared calendar window proves that a second device covered
 * the same Chicago midnights. Preserve DST boundaries and reported zero.
 */
export function completeA55Count(day: StepsDay): number | null {
  if (day.windowBasis !== 'calendar_day' ||
      Date.parse(day.windowStart ?? '') !== nutritionDayStart(day.date) ||
      Date.parse(day.windowEnd ?? '') !== nutritionDayStart(addDays(day.date, 1))) return null;
  if (day.source === 'galaxy_a55') return day.count;
  if (day.source !== 'ringconn') return null;
  const phones = day.sources?.filter(sample => sample.source === 'galaxy_a55');
  return phones?.length === 1 && phones[0].count <= day.count ? phones[0].count : null;
}

export function isCompleteA55Day(day: StepsDay): boolean {
  return completeA55Count(day) !== null;
}

/** Newest uploaded day in [start, end] (YYYY-MM-DD, Chicago days), or null. */
export async function latestSteps(request: LibraryRequest, start: string, end: string): Promise<StepsDay | null> {
  const days = await listStepsDays(request, start, end);
  return days[0] || null;
}

/** "Mon, Oct 19" for a YYYY-MM-DD day. */
export function stepsDayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
}

/** Human-friendly display label for a steps source identifier. */
export function stepsSourceLabel(source?: string): string {
  const raw = (source || '').trim();
  if (!raw) return 'Device sync';
  const low = raw.toLowerCase();
  if (low === 'owner-reported') return 'Your entry';
  if (low === 'apple_health' || low.includes('apple')) return 'Apple Health';
  if (low.includes('shealth') || low.includes('samsung')) return 'Samsung Health';
  if (low.includes('google.android.apps.fitness') || low.includes('google_fit')) return 'Google Fit';
  if (low.includes('ringconn')) return 'RingConn';
  if (low.includes('fitbit')) return 'Fitbit';
  if (low.includes('garmin')) return 'Garmin';
  if (low.includes('whoop')) return 'WHOOP';
  if (low === 'health_connect') return 'Health Connect';
  if (low === 'phone_daily') return 'Phone sync';
  if (low.startsWith('native_health:')) {
    const pkg = raw.slice('native_health:'.length).trim();
    const parts = pkg.split('.').filter(Boolean);
    const tail = parts[parts.length - 1];
    if (tail && tail.length >= 2) return tail.charAt(0).toUpperCase() + tail.slice(1);
    return 'Health Connect';
  }
  return raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
}

const stepClock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });

function validStepTime(day: string, nowMs: number, ...stamps: (string | undefined)[]) {
  for (const stamp of stamps) {
    const ms = Date.parse(stamp ?? '');
    if (Number.isFinite(ms) && ms <= nowMs && nutritionDay(new Date(ms)) === day) return ms;
  }
}

function shortStepAge(ms: number, nowMs: number) {
  const minutes = Math.floor((nowMs - ms) / 60000);
  return minutes < 1 ? 'just now' : minutes < 60 ? minutes + 'm ago'
    : minutes < 24 * 60 ? Math.floor(minutes / 60) + 'h ago' : null;
}

export function stepsUpdatedLabel(day: Pick<StepsDay, 'date' | 'updatedAt' | 'windowEnd' | 'capturedAt' | 'source'>, nowMs = Date.now(), precise = false): string {
  const today = nutritionDay(new Date(nowMs));
  const device = day.source !== 'owner-reported';
  // A late upload or a fresh server read does not make a sensor reading newer.
  const observed = device && day.date === today ? validStepTime(day.date, nowMs, day.windowEnd, day.capturedAt) : undefined;
  const ms = observed ?? Date.parse(day.updatedAt ?? '');
  if (!Number.isFinite(ms) || ms > nowMs) return day.date === today ? 'Time unavailable' : stepsDayLabel(day.date);
  const age = shortStepAge(ms, nowMs);
  if (precise && observed !== undefined) return 'Through ' + stepClock.format(observed) + ' CT' + (age ? ' · ' + age : '');
  if (age) return (precise ? 'Updated ' : '') + age;
  return 'Updated ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' }).format(ms);
}

// On a combined day the overall winner is "owner-reported". Match the
// separate sensor total without silently breaking ties by array order.
export function stepsDeviceSource(day: StepsDay, device = day.deviceSteps): string | undefined {
  if (day.source !== 'owner-reported') return day.winningSource || day.source;
  if (device == null) return;
  const sensors = day.sources?.filter(s => s.source !== 'owner-reported') ?? [];
  if (sensors.some(s => s.count > device)) return;
  const matching = sensors.filter(s => s.count === device);
  return matching.length === 1 ? matching[0].source : undefined;
}

export function stepsDaySource(day: StepsDay): string {
  if (!day.untrackedSteps) return stepsSourceLabel(day.winningSource || day.source);
  if (day.deviceSteps == null || day.deviceSteps + day.untrackedSteps !== day.count) return 'Your entries';
  const device = stepsDeviceSource(day);
  return (device ? stepsSourceLabel(device) : 'Device') + ' + entries';
}

/** Keep Today's counter as returned. Only explain a comparison backed by both samples. */
export function stepsTodayCaption(day: StepsDay, nowMs = Date.now()): string {
  const label = stepsDaySource(day);
  if (day.date !== nutritionDay(new Date(nowMs))) return label + ' · ' + stepsDayLabel(day.date);
  if (day.source === 'owner-reported') {
    // The report timestamp may be newer than the winning sensor window.
    if (day.untrackedSteps && day.deviceSteps != null && day.deviceSteps + day.untrackedSteps === day.count) {
      const end = validStepTime(day.date, nowMs, day.windowEnd);
      const age = end === undefined ? null : shortStepAge(end, nowMs);
      return label + (age ? ' · Device ' + age : ' · Device time unknown');
    }
    return label + ' · ' + stepsUpdatedLabel(day, nowMs);
  }
  const observed = validStepTime(day.date, nowMs, day.windowEnd, day.capturedAt);
  const stamp = observed ?? validStepTime(day.date, nowMs, day.updatedAt);
  const age = stamp === undefined ? null : shortStepAge(stamp, nowMs);
  const time = age ? (observed === undefined ? 'Synced ' : '') + age : 'Time unavailable';
  const caption = label + ' · ' + time;
  if (day.windowBasis !== 'calendar_day' || day.sources?.length !== 2 ||
      (day.sourcesCount !== undefined && day.sourcesCount !== 2)) return caption;
  const phone = day.sources.find(s => s.source === 'galaxy_a55');
  const ring = day.sources.find(s => s.source === 'ringconn');
  const winner = day.sources.find(s => s.source === (day.winningSource || day.source));
  if (!phone || !ring || winner?.count !== day.count || Math.max(phone.count, ring.count) !== day.count) return caption;
  return caption + (phone.count === ring.count ? ' · Both match' : ' · Higher of 2');
}

/** Concise provenance summary for a multi-device steps record (e.g. "Samsung Health · higher of 2 devices"). */
export function stepsSourceSummary(day: StepsDay): string {
  if (day.source === 'owner-reported') return stepsDaySource(day);
  const winner = stepsSourceLabel(day.winningSource || day.source);
  if (day.sourcesCount && day.sourcesCount > 1) return `${winner} · max of ${day.sourcesCount} devices`;
  return winner;
}

/** Explain what the selected daily reading actually covers, including older rolling reports. */
export function stepsWindowLabel(day: StepsDay): string | null {
  if (day.untrackedSteps) return day.untrackedSteps.toLocaleString('en-US') + ' untracked steps included';
  if (day.source === 'owner-reported') return 'Daily total · Reset in Clock to use device readings';
  if (day.windowBasis === 'calendar_day') return 'Calendar day · Chicago time';
  if (day.windowBasis === 'reported_past_day_snapshot') return 'Reported past-day snapshot';
  if (day.windowBasis !== 'trailing_24h_previous_day') return null;
  const start = Date.parse(day.windowStart ?? ''), end = Date.parse(day.windowEnd ?? '');
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 'Rolling 24-hour count';
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  return `Rolling 24 hours · ${format.format(start)} – ${format.format(end)} CT`;
}
