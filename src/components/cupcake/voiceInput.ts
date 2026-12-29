import { detectPlatform, isNativeIPhone } from './accountDeviceChoice';
import { personalStorage } from './personalStorage';
export type MicFailure = { name?: string; message?: string };

function microphoneHelp() {
  if (isNativeIPhone()) return 'On your iPhone, check Settings → Privacy & Security → Microphone → Cupcake. If locked, check with your device administrator.';
  if (detectPlatform() === 'ios') return 'On your iPhone, allow the microphone for hales.ai in your browser’s website settings.';
  if (detectPlatform() === 'android') return 'Allow microphone access for Cupcake or your browser in Android Settings → Apps → Permissions.';
  return 'Check the microphone permission for hales.ai and your browser’s microphone access in System Settings.';
}

export function microphoneMessage(error: MicFailure) {
  if (error?.name === 'MicrophoneTimeoutError') return 'Microphone permission or startup did not finish. ' + microphoneHelp();
  if (error?.name === 'NotAllowedError' || /permission denied|permission dismissed/i.test(error?.message || '')) return 'Microphone is blocked. ' + microphoneHelp();
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') return 'That microphone is unavailable. Connect it or choose another input.';
  if (error?.name === 'NotReadableError' || error?.name === 'AbortError') return 'The microphone is allowed but could not start. Close another app using it, reconnect it, or choose another input.';
  return error?.message || 'The microphone could not start.';
}

export async function acquireMicrophone(getUserMedia:(constraints:MediaStreamConstraints)=>Promise<MediaStream>,constraints:MediaStreamConstraints,timeoutMs=12000,signal?:AbortSignal) {
  const cancelled=()=>{const error=new Error('Audio startup cancelled');error.name='MicrophoneCancelledError';return error;};
  if(signal?.aborted)throw cancelled();
  let abandoned=false;let timer:ReturnType<typeof setTimeout>|undefined;let rejectCancellation:(reason:Error)=>void=()=>{};
  const cancellation=new Promise<MediaStream>((_,reject)=>{rejectCancellation=reject;});
  const abort=()=>{abandoned=true;rejectCancellation(cancelled());};
  signal?.addEventListener('abort',abort,{once:true});
  try {
    const pending=getUserMedia(constraints).then(stream=>{if(abandoned||signal?.aborted){stream.getTracks().forEach(track=>track.stop());throw cancelled();}return stream;});
    return await Promise.race([pending,cancellation,new Promise<MediaStream>((_,reject)=>{timer=setTimeout(()=>{abandoned=true;const error=new Error('Microphone acquisition timed out');error.name='MicrophoneTimeoutError';reject(error);},timeoutMs);})]);
  } finally {if(timer)clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}

export function microphoneConstraints(deviceId?: string): MediaStreamConstraints {
  return { audio: deviceId ? { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true } : true };
}

export function readInputDevice() { try { return personalStorage('localStorage').getItem('cupcake-voice-input') || ''; } catch { return ''; } }
export function saveInputDevice(deviceId: string) { try { personalStorage('localStorage').setItem('cupcake-voice-input', deviceId); } catch { /* Selection still works for this page. */ } }

export function hasAudibleSignal(samples: Uint8Array, threshold = 0.003) {
  const rms = Math.sqrt(samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / Math.max(1, samples.length));
  return { rms, heard: rms > threshold };
}
