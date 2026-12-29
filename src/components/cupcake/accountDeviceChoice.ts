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

// Display hint only. The app's user agent cannot establish a session or grant Health access.
export function isNativeIPhone() {
  return detectPlatform() === 'ios' && /(?:^|\s)CupcakeNative\/\d+\.\d+\.\d+(?:\s|$)/.test(navigator.userAgent);
}

// The marketing version is identical across TestFlight builds. Only wrappers
// with an updated camera purpose and media controls advertise this UI capability.
// The marker never grants camera access or authorizes a provider request.
export function hasNativeTalkMedia() {
  return isNativeIPhone() && /(?:^|\s)CupcakeTalkMedia\/1(?:\s|$)/.test(navigator.userAgent);
}

export function supportsTalkCamera() {
  return !isNativeIPhone() || hasNativeTalkMedia();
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
