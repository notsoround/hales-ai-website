import type { LibraryRequest } from './glucoseApi';
import { addDays, dayLabel, nutritionDay, validDay } from './nutritionModel.ts';

type AppStatus = 'reported' | 'not_reported' | 'not_installed';
export type ScreenTimeApp = { packageName: string; name: string; minutes: number | null; status: AppStatus };
export type ScreenTimeReport = {
  date: string; totalMinutes: number | null; apps: ScreenTimeApp[];
  windowStart: string; windowEnd: string; capturedAt: string; receivedAt: string;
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

function parseReport(item: unknown): ScreenTimeReport | null {
  if (!isRecord(item) || item.type !== 'phone_usage' || !isRecord(item.details)) return null;
  const d = item.details;
  if (d.source !== 'tasker' || d.measurement_kind !== 'android_usage_report' || typeof d.date !== 'string'
    || !validDay(d.date) || item.date !== d.date || !isRecord(d.screen_time) || !isRecord(d.app_status)
    || !isMinutes(d.total_minutes) || !isTimestamp(d.window_start) || !isTimestamp(d.window_end)
    || !isTimestamp(d.captured_at) || !isTimestamp(d.received_at)) return null;
  if (Date.parse(d.window_start) >= Date.parse(d.window_end) || Date.parse(d.window_end) > Date.parse(d.captured_at)) return null;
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
    date:d.date, apps, totalMinutes:apps.some(app => app.status === 'reported') ? d.total_minutes : null,
    windowStart:d.window_start, windowEnd:d.window_end, capturedAt:d.captured_at, receivedAt:d.received_at,
  };
}

export async function loadScreenTimeReport(request: LibraryRequest, now = new Date()): Promise<ScreenTimeReport | null> {
  const today = nutritionDay(now);
  // Most loads need just the two newest dates. A delayed phone can still show its actual report date.
  async function latest(start: string, end: string): Promise<ScreenTimeReport | null> {
    const response = await request<{ items?: unknown }>({action:'phone_daily_list', start, end});
    if (!Array.isArray(response?.items)) throw new Error('Screen-time reports could not be read.');
    const reports = response.items.map(parseReport).filter((r): r is ScreenTimeReport => r !== null && r.date >= start && r.date <= end);
    reports.sort((a,b) => b.date.localeCompare(a.date) || Date.parse(b.capturedAt) - Date.parse(a.capturedAt)
      || Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
    return reports[0] ?? null;
  }
  return (await latest(addDays(today, -1), today)) ?? latest(addDays(today, -6), addDays(today, -2));
}
