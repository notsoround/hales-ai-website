import type { LibraryRequest } from './glucoseApi';
import { addDays, dayLabel, NUTRITION_TIME_ZONE, nutritionDay, validDay } from './nutritionModel.ts';

type WindowKind = 'day_to_now' | 'full_day' | 'legacy';
type AppStatus = 'reported' | 'not_reported' | 'not_installed';
export type ScreenTimeApp = { packageName: string; name: string; minutes: number | null; status: AppStatus };
export type ScreenTimeReport = {
  date: string; totalMinutes: number | null; apps: ScreenTimeApp[];
  windowStart: string; windowEnd: string; capturedAt: string; receivedAt: string;
  windowKind: WindowKind; timeZone: string;
};

const appNames: Record<string, string> = {
  'com.google.android.youtube': 'YouTube',
  'com.instagram.android': 'Instagram',
  'com.facebook.katana': 'Facebook',
  'com.snapchat.android': 'Snapchat',
  'com.zhiliaoapp.musically': 'TikTok',
  'com.tiktok.android': 'TikTok (alternate package)',
};
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isMinutes = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isTimestamp = (v: unknown): v is string => typeof v === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
const minuteFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function formatScreenTimeMinutes(minutes: number): string {
  return `${minuteFormat.format(minutes)} min`;
}

export function screenTimeDayLabel(date: string, now = new Date()): string {
  const today = nutritionDay(now);
  return dayLabel(date, {weekday:'short', month:'short', day:'numeric', ...(date.slice(0, 4) !== today.slice(0, 4) && {year:'numeric'})});
}

// Check civil midnight in the phone's timezone. A full day can be 23 or 25 hours.
function localBoundary(timestamp: string, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit',
    hourCycle:'h23', hour:'2-digit', minute:'2-digit', second:'2-digit'}).formatToParts(new Date(timestamp));
  const fields = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return {date:fields.year + '-' + fields.month + '-' + fields.day,
    midnight:fields.hour === '00' && fields.minute === '00' && fields.second === '00' && Date.parse(timestamp) % 1000 === 0};
}

export function reportTime(report: ScreenTimeReport, timestamp: string, includeDate = false) {
  return new Intl.DateTimeFormat('en-US', {timeZone:report.timeZone, hour:'numeric', minute:'2-digit',
    ...(includeDate && {month:'short', day:'numeric', timeZoneName:'short'})}).format(new Date(timestamp));
}

function parseReport(item: unknown, now: Date): ScreenTimeReport | null {
  if (!isRecord(item) || item.type !== 'phone_usage' || !isRecord(item.details)) return null;
  const d = item.details;
  if (d.source !== 'tasker' || typeof d.date !== 'string'
    || !validDay(d.date) || item.date !== d.date || !isRecord(d.screen_time) || !isRecord(d.app_status)
    || !isMinutes(d.total_minutes) || !isTimestamp(d.window_start) || !isTimestamp(d.window_end)
    || !isTimestamp(d.captured_at) || !isTimestamp(d.received_at)) return null;
  if (Date.parse(d.window_start) >= Date.parse(d.window_end) || Date.parse(d.window_end) > Date.parse(d.captured_at)) return null;
  let windowKind: WindowKind = 'legacy';
  const timeZone = typeof d.timezone === 'string' ? d.timezone : NUTRITION_TIME_ZONE;
  try {
    const start = localBoundary(d.window_start, timeZone);
    if (d.measurement_kind === 'android_usage_events') {
      if (typeof d.timezone !== 'string' || !start.midnight || start.date !== d.date || Date.parse(d.window_end) > now.getTime()) return null;
      const end = localBoundary(d.window_end, timeZone);
      if (d.usage_window === 'day_to_now' && end.date === d.date) windowKind = 'day_to_now';
      else if (d.usage_window === 'full_day' && end.midnight && end.date === addDays(d.date, 1)) windowKind = 'full_day';
      else return null;
    } else if (d.measurement_kind !== 'android_usage_report' || d.usage_window !== undefined) return null;
  } catch { return null; } // An unknown IANA zone cannot prove a local-day interval.
  const apps: ScreenTimeApp[] = [];
  let reportedTotal = 0;
  for (const [packageName, minutes] of Object.entries(d.screen_time)) {
    const status = d.app_status[packageName];
    if (!isMinutes(minutes) || (status !== 'reported' && status !== 'not_reported' && status !== 'not_installed')) return null;
    if (status === 'reported') reportedTotal += minutes;
    apps.push({packageName, name:appNames[packageName] ?? packageName, minutes:status === 'reported' ? minutes : null, status});
  }
  // Unreported packages carry zero placeholders on the wire. Only a reported zero is a measurement.
  if (!apps.length || Object.keys(d.app_status).length !== apps.length || Math.abs(reportedTotal - d.total_minutes) > 0.05) return null;
  apps.sort((a, b) => (b.minutes ?? -1) - (a.minutes ?? -1) || a.name.localeCompare(b.name));
  return {
    date:d.date, windowKind, timeZone, apps, totalMinutes:apps.some(app => app.status === 'reported') ? d.total_minutes : null,
    windowStart:d.window_start, windowEnd:d.window_end, capturedAt:d.captured_at, receivedAt:d.received_at,
  };
}

export async function loadScreenTimeReports(request: LibraryRequest, now?: Date) {
  const today = nutritionDay(now), first = addDays(today, -6);
  async function read(start: string, end: string, usageOnly: boolean) {
    const response = await request<{items?: unknown}>({action:'phone_daily_list', start, end, ...(usageOnly && {kind:'usage'})});
    if (!Array.isArray(response?.items)) throw new Error('Screen-time reports could not be read.');
    const rank = {full_day:2, day_to_now:1, legacy:0};
    const receivedAt = now ?? new Date();
    return response.items.map(row => parseReport(row, receivedAt))
      .filter((r): r is ScreenTimeReport => r !== null && r.date >= start && r.date <= end)
      .sort((a,b) => b.date.localeCompare(a.date) || rank[b.windowKind] - rank[a.windowKind]
        || Date.parse(b.windowEnd) - Date.parse(a.windowEnd) || Date.parse(b.capturedAt) - Date.parse(a.capturedAt)
        || Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
  }
  try {
    return {reports:await read(first, today, true), usageOnly:true};
  } catch (error) {
    if (!isRecord(error) || error.code !== 'usage_filter_unsupported') throw error;
    // Older receivers can only list all phone records. Keep their normal two-day read bounded.
    const recent = await read(addDays(today, -1), today, false);
    return {reports:recent.length ? recent : await read(first, addDays(today, -2), false), usageOnly:false};
  }
}
