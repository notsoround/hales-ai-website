import { personalStorage } from './personalStorage';

export type DeviceChoice = 'auto' | 'android' | 'ios';
export type BrowserPlatform = 'desktop' | Exclude<DeviceChoice, 'auto'>;
const KEY = 'cupcake-device-setup';

export function detectPlatform(): BrowserPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return 'desktop';
}

export function readDeviceChoice(): DeviceChoice | null {
  try {
    const value = personalStorage('localStorage').getItem(KEY);
    return value === 'auto' || value === 'android' || value === 'ios' ? value : null;
  } catch { return null; }
}

export function saveDeviceChoice(choice: DeviceChoice): boolean {
  try { personalStorage('localStorage').setItem(KEY, choice); return true; }
  catch { return false; }
}
