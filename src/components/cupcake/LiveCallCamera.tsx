import { useCallback, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Camera, CameraOff } from 'lucide-react';
import { aiSharing } from './accountMode';
import { sessionSnapshot, subscribeSession } from './accountSession';
import './live-call-camera.css';

const SAMPLE_MS = 1000;
const FRAME_GAP_MS = 8000;
const PREVIEW_TIMEOUT_MS = 10000;
const MAX_JPEG_BYTES = 180 * 1024;
const SCENE_WIDTH = 32;
const SCENE_HEIGHT = 24;
const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 },
    height: { ideal: 960 }, frameRate: { ideal: 12, max: 15 } },
};

type PreviewState = 'off' | 'starting' | 'live';
type Sharing = {
  controller: AbortController;
  generation: number;
  tracks: MediaStreamTrack[];
  preview?: HTMLVideoElement;
  finish?: () => void;
  reported: boolean;
};
const newHistory = () => ({ hashes: new Set<number>(), near: [] as Uint8ClampedArray[], lastSent: -Infinity, attempted: 0 });

/** Throw for a permanent failure of the current call's image analysis. */
export class LiveCallCameraUnavailableError extends Error {
  constructor(message = 'Camera analysis is unavailable for this call.') {
    super(message);
    this.name = 'LiveCallCameraUnavailableError';
  }
}

function cameraError(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Allow camera access in your browser, then try again.';
  if (name === 'NotFoundError') return 'There is no camera available on this device.';
  if (name === 'NotReadableError') return 'Your camera is busy. Close other camera apps and try again.';
  return 'The camera could not open. Try sharing again.';
}

function sceneMatches(left: Uint8ClampedArray, right: Uint8ClampedArray) {
  let total = 0, changed = 0;
  for (let i = 0; i < left.length; i += 4) {
    const difference = Math.abs(left[i] - right[i]) + Math.abs(left[i + 1] - right[i + 1]) + Math.abs(left[i + 2] - right[i + 2]);
    total += difference;
    if (difference > 78) changed++;
  }
  const cells = SCENE_WIDTH * SCENE_HEIGHT;
  return total < cells * 36 && changed < cells * .1;
}

function sceneHash(pixels: Uint8ClampedArray) {
  let hash = 2166136261;
  for (let i = 0; i < pixels.length; i += 4) {
    const color = (pixels[i] >> 3) << 10 | (pixels[i + 1] >> 3) << 5 | (pixels[i + 2] >> 3);
    hash = Math.imul(hash ^ color, 16777619);
  }
  return hash >>> 0;
}

function scaledFrame(source: CanvasImageSource, width: number, height: number, edge: number) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, edge / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw Error('Could not prepare a camera image.');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const jpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
const validJpeg = (blob: Blob | null): blob is Blob =>
  !!blob && blob.type === 'image/jpeg' && blob.size > 0 && blob.size <= MAX_JPEG_BYTES;

async function captureJpeg(video: HTMLVideoElement, signal: AbortSignal) {
  const frame = scaledFrame(video, video.videoWidth, video.videoHeight, 1024);
  const full = await jpeg(frame, .8);
  if (signal.aborted || validJpeg(full)) return full;
  const smaller = scaledFrame(frame, frame.width, frame.height, 960);
  return jpeg(smaller, .65);
}

export default function LiveCallCamera({
  active, frameLimit, onFrame, onSharingChange,
}: {
  active: boolean;
  frameLimit?: number;
  onFrame: (jpeg: Blob, signal: AbortSignal) => Promise<void>;
  onSharingChange?: (sharing: boolean) => void;
}) {
  const [state, setState] = useState<PreviewState>('off');
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const description = useId();
  const video = useRef<HTMLVideoElement>(null);
  const mounted = useRef(false);
  const share = useRef<Sharing | null>(null);
  const processing = useRef<Sharing | null>(null);
  const history = useRef(newHistory());
  // The parent keys this component by call. Polls return the remaining server
  // balance, while attempted below counts from mount, including any in-flight view.
  const limit = useRef(frameLimit !== undefined && Number.isSafeInteger(frameLimit) && frameLimit >= 0
    ? frameLimit : undefined).current;
  const callbacks = useRef({ active, limit, onFrame, onSharingChange });
  callbacks.current = { active, limit, onFrame, onSharingChange };

  const stop = useCallback(() => {
    const current = share.current;
    if (!current) return;
    share.current = null;
    current.controller.abort();
    current.finish?.();
    current.tracks.forEach(track => track.stop());
    if (current.preview) current.preview.srcObject = null;
    if (mounted.current) setState('off');
    if (current.reported) callbacks.current.onSharingChange?.(false);
  }, []);

  useLayoutEffect(() => {
    mounted.current = true;
    const visibility = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', stop);
    const unsubscribe = subscribeSession(() => {
      stop();
      history.current = newHistory();
      setUnavailable(false);
      setError('');
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [stop]);

  useLayoutEffect(()=>aiSharing?.subscribe(()=>{
    if (aiSharing && !aiSharing.allowed('camera') && share.current) stop();
  }),[stop]);
  useLayoutEffect(() => { if (!active || limit === 0) stop(); }, [active, limit, stop]);

  async function toggle(event: MouseEvent<HTMLButtonElement>) {
    if (share.current) { stop(); return; }
    const owner = sessionSnapshot();
    if (!event.nativeEvent.isTrusted || !active || document.hidden || unavailable || limit === 0 || !owner.identity) return;
    if (aiSharing && !aiSharing.check('camera')) return;
    setError('');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Camera sharing needs a browser with camera access over HTTPS.');
      return;
    }

    const current: Sharing = { controller: new AbortController(), generation: owner.generation, tracks: [], reported: false };
    const { signal } = current.controller;
    share.current = current;
    setState('starting');
    const isCurrent = () => share.current === current && !signal.aborted && callbacks.current.active
      && !document.hidden && sessionSnapshot().generation === current.generation;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
      const tracks = stream.getVideoTracks();
      if (!isCurrent()) { tracks.forEach(track => track.stop()); return; }
      current.tracks = tracks;
      const preview = video.current;
      if (!preview || !tracks.some(track => track.readyState === 'live')) throw Error('Camera has no video.');
      current.preview = preview;
      preview.srcObject = new MediaStream(tracks);

      const scene = document.createElement('canvas');
      scene.width = SCENE_WIDTH;
      scene.height = SCENE_HEIGHT;
      const context = scene.getContext('2d', { willReadFrequently: true });
      if (!context) throw Error('Camera frames are unavailable.');
      const frames = history.current;
      let lastUsable = performance.now();
      const failPreview = () => {
        if (!isCurrent()) return;
        stop();
        setError('The camera preview stopped. Try sharing again.');
      };
      const sample = async () => {
        if (!isCurrent()) return;
        const ready = preview.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && preview.videoWidth > 0 && preview.videoHeight > 0
          && tracks.some(track => track.readyState === 'live' && !track.muted);
        if (!ready) {
          if (performance.now() - lastUsable >= PREVIEW_TIMEOUT_MS) failPreview();
          return;
        }
        lastUsable = performance.now();
        if (!current.reported) {
          current.reported = true;
          setState('live');
          callbacks.current.onSharingChange?.(true);
        }
        if (!isCurrent() || processing.current || lastUsable - frames.lastSent < FRAME_GAP_MS) return;
        const exhausted = () => callbacks.current.limit !== undefined && frames.attempted >= callbacks.current.limit;
        const finishAtLimit = () => {
          stop();
          setUnavailable(true);
          setError('Camera image limit reached. Your voice call can continue.');
        };
        if (exhausted()) { finishAtLimit(); return; }
        processing.current = current;
        try {
          context.drawImage(preview, 0, 0, SCENE_WIDTH, SCENE_HEIGHT);
          const pixels = context.getImageData(0, 0, SCENE_WIDTH, SCENE_HEIGHT).data;
          const hash = sceneHash(pixels);
          if (frames.hashes.has(hash) || frames.near.some(previous => sceneMatches(pixels, previous))) return;
          const frame = await captureJpeg(preview, signal);
          if (!isCurrent()) return;
          if (!validJpeg(frame)) throw Error('Camera image is unavailable or too large.');
          if (exhausted()) { finishAtLimit(); return; }
          // Remember attempts too so a failed scene does not retry on every sample.
          frames.hashes.add(hash);
          frames.near.push(pixels);
          if (frames.near.length > 8) frames.near.shift();
          frames.lastSent = performance.now();
          frames.attempted++;
          await callbacks.current.onFrame(frame, signal);
          if (isCurrent()) {
            if (exhausted()) finishAtLimit();
            else setError('');
          }
        } catch (cause) {
          if (!isCurrent()) return;
          if (cause instanceof LiveCallCameraUnavailableError) {
            stop();
            setUnavailable(true);
            setError(cause.message);
          } else if (exhausted()) {
            finishAtLimit();
          } else {
            frames.lastSent = performance.now();
            setError('Couldn’t share a camera image. Your voice call can continue.');
          }
        } finally {
          if (processing.current === current) processing.current = null;
        }
      };
      const tick = () => { void sample(); };
      const timer = window.setInterval(tick, SAMPLE_MS);
      tracks.forEach(track => track.addEventListener('ended', failPreview));
      preview.addEventListener('loadeddata', tick);
      preview.addEventListener('error', failPreview);
      current.finish = () => {
        window.clearInterval(timer);
        tracks.forEach(track => track.removeEventListener('ended', failPreview));
        preview.removeEventListener('loadeddata', tick);
        preview.removeEventListener('error', failPreview);
      };
      void preview.play().catch(() => { /* A ready muted stream can still supply frames. */ });
      tick();
    } catch (cause) {
      if (!isCurrent()) return;
      stop();
      setError(cameraError(cause));
    }
  }

  const sharing = state !== 'off';
  const limitText = limit === undefined ? '' : limit === 0 ? 'No camera images are available for this call.'
    : `Up to ${limit} camera ${limit === 1 ? 'image' : 'images'} this call.`;
  return <div className="cc-live-camera">
    <button type="button" className="cc-voice-orb__control cc-live-camera__toggle"
      aria-label={sharing ? 'Stop sharing camera' : 'Share camera'} aria-describedby={description}
      disabled={!active || (!sharing && (unavailable || limit === 0))} onClick={event => void toggle(event)}>
      <span aria-hidden="true">{sharing ? <CameraOff size={21} /> : <Camera size={21} />}</span>
      {sharing ? 'Stop camera' : 'Share camera'}
    </button>
    <span className="cc-live-camera__description" id={description}>Shares an image when the camera opens and when the scene changes during this call. {limitText}</span>
    <div className="cc-live-camera__panel" hidden={!sharing && !error && limit !== 0}>
      <video className="cc-live-camera__preview" ref={video} autoPlay muted playsInline aria-label="Your camera preview" hidden={!sharing} />
      {sharing && <p role="status">{state === 'live' ? 'Sharing camera' : 'Opening camera…'}</p>}
      {(sharing || limit === 0) && limitText && <p>{limitText}</p>}
      {error && <p className="cc-live-camera__error" role="alert">{error}</p>}
    </div>
  </div>;
}
