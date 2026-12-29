import { useCallback, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Camera, CameraOff, RefreshCw } from 'lucide-react';
import { aiSharing } from './accountMode';
import { sessionSnapshot, subscribeSession } from './accountSession';
import { MAX_VOICE_FRAME_BYTES, VOICE_FRAME_GAP_MS as FRAME_GAP_MS } from './voiceCameraFrame';
import './live-call-camera.css';

const SAMPLE_MS = 500;
const PREVIEW_TIMEOUT_MS = 10000;
const SETTLE_TIMEOUT_MS = 2000;
const SCENE_WIDTH = 32;
const SCENE_HEIGHT = 24;
const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 },
    height: { ideal: 960 }, frameRate: { ideal: 12, max: 15 } },
};

type PreviewState = 'off' | 'starting' | 'live';
type CameraResult = { observation: string; dispatch: 'waiting' | 'submitted' | 'context' | 'failed' };
const dispatchLabel = {
  waiting: 'Waiting for Cupcake to finish speaking…',
  submitted: 'Reply requested',
  context: 'Submitted for your next question',
  failed: 'Voice handoff failed. You can keep talking.',
};
type Sharing = {
  controller: AbortController;
  generation: number;
  tracks: MediaStreamTrack[];
  preview?: HTMLVideoElement;
  finish?: () => void;
  refresh?: () => void;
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
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const jpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
const validJpeg = (blob: Blob | null): blob is Blob =>
  !!blob && blob.type === 'image/jpeg' && blob.size > 0 && blob.size <= MAX_VOICE_FRAME_BYTES;

async function captureJpeg(video: HTMLVideoElement, signal: AbortSignal) {
  const frame = scaledFrame(video, video.videoWidth, video.videoHeight, 1024);
  // Keep the whole view. Detailed textures often miss the byte limit even at
  // 960px. Try progressively smaller encodings of the *same* local capture.
  for (const [size, quality] of [[1024,.88],[1024,.72],[880,.68],[720,.61],[512,.55]]) {
    if (signal.aborted) return null;
    const candidate = size === 1024 ? frame : scaledFrame(frame, frame.width, frame.height, size);
    const blob = await jpeg(candidate, quality);
    if (validJpeg(blob)) return blob;
  }
  return null;
}

export default function LiveCallCamera({
  active, frameLimit, onFrame, onSharingChange,
}: {
  active: boolean;
  frameLimit?: number;
  onFrame: (jpeg: Blob, signal: AbortSignal, manual: boolean, last: boolean,
    onWaiting: (observation: string) => void) => Promise<CameraResult>;
  onSharingChange?: (sharing: boolean) => void;
}) {
  const [state, setState] = useState<PreviewState>('off');
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<CameraResult | null>(null);
  const cancelReview = useRef<(() => void) | null>(null);
  const [remaining, setRemaining] = useState(frameLimit);
  const [cooldown, setCooldown] = useState(0);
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
    const cancel = cancelReview.current;
    cancelReview.current = null;
    cancel?.();
    // A last-frame caption can outlive the stream. Clear that as well on lock,
    // account changes, withdrawal, hide, call end and explicit stop.
    if (mounted.current) setResult(null);
    const current = share.current;
    if (!current) return;
    share.current = null;
    current.controller.abort();
    current.finish?.();
    current.tracks.forEach(track => track.stop());
    if (current.preview) current.preview.srcObject = null;
    if (mounted.current) {
      setState('off');
      setReading(false);
      setCooldown(0);
    }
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
    if (aiSharing && !aiSharing.allowed('camera') && !cancelReview.current) stop();
  }),[stop]);
  useLayoutEffect(() => { if (!active || limit === 0) stop(); }, [active, limit, stop]);

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    if (share.current) { stop(); return; }
    const owner = sessionSnapshot();
    if (!event.nativeEvent.isTrusted || !active || document.hidden || unavailable || limit === 0 || !owner.identity) return;
    const start = () => {
      cancelReview.current = null;
      if (!mounted.current || share.current || !callbacks.current.active || document.hidden ||
          owner.generation !== sessionSnapshot().generation || (aiSharing && !aiSharing.allowed('camera'))) return;
      void startCamera(owner.generation);
    };
    if (aiSharing && !aiSharing.allowed('camera')) {
      cancelReview.current?.();
      cancelReview.current = aiSharing.reviewCamera(start);
      return;
    }
    start();
  }

  async function startCamera(generation: number) {
    setError('');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Camera sharing needs a browser with camera access over HTTPS.');
      return;
    }

    const current: Sharing = { controller: new AbortController(), generation, tracks: [], reported: false };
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
      let candidate: Uint8ClampedArray | undefined;
      let candidateAt = 0;
      const failPreview = () => {
        if (!isCurrent()) return;
        stop();
        setError('The camera preview stopped. Try sharing again.');
      };
      const sample = async (manual = false) => {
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
        const wait = Math.ceil((frames.lastSent + FRAME_GAP_MS - lastUsable) / 1000);
        setCooldown(Math.max(0,wait));
        if (!isCurrent() || processing.current || wait > 0) return;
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
          if (!manual) {
            if (frames.hashes.has(hash) || frames.near.some(previous => sceneMatches(pixels, previous))) {
              candidate = undefined;
              return;
            }
            // Let autofocus settle on opening or a changed scene. Never block
            // indefinitely if the hand holding the phone keeps moving.
            if (!candidate) candidateAt = lastUsable;
            if (!candidate || (!sceneMatches(pixels, candidate) && lastUsable - candidateAt < SETTLE_TIMEOUT_MS)) {
              candidate = pixels;
              return;
            }
          }
          candidate = undefined;
          setReading(true);
          setResult(null);
          setError('');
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
          setCooldown(FRAME_GAP_MS / 1000);
          if (limit !== undefined) setRemaining(limit - frames.attempted);
          const response = await callbacks.current.onFrame(frame, signal, manual, exhausted(), observation => {
            if (isCurrent()) setResult({ observation, dispatch: 'waiting' });
          });
          if (isCurrent()) {
            if (exhausted()) finishAtLimit();
            setResult(response);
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
            setResult(null);
            setError('No description received. Hold still and tap Look again.');
          }
        } finally {
          if (processing.current === current) processing.current = null;
          if (isCurrent()) setReading(false);
        }
      };
      current.refresh = () => { void sample(true); };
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
      disabled={!active || (!sharing && (unavailable || limit === 0))} onClick={toggle}>
      <span aria-hidden="true">{sharing ? <CameraOff size={21} /> : <Camera size={21} />}</span>
      {sharing ? 'Stop camera' : 'Share camera'}
    </button>
    <span className="cc-live-camera__description" id={description}>Shares an image when the camera opens and when the scene changes during this call. {limitText}</span>
    <div className="cc-live-camera__panel" hidden={!sharing && !error && limit !== 0}>
      <video className="cc-live-camera__preview" ref={video} autoPlay muted playsInline aria-label="Your camera preview" hidden={!sharing} />
      {result ? <div className="cc-live-camera__result" role="status">
        <p className="cc-live-camera__caption" key={history.current.attempted} tabIndex={0}>{result.observation}</p>
        <p className={result.dispatch === 'failed' ? 'cc-live-camera__error' : undefined}>{dispatchLabel[result.dispatch]}</p>
      </div> : sharing && <p role="status">{state === 'starting' ? 'Opening camera…' :
        reading ? 'Checking this view…' : 'Sharing camera'}</p>}
      {state === 'live' && <button type="button" className="cc-live-camera__refresh"
        disabled={reading || cooldown > 0 || remaining === 0}
        onClick={event => { if (event.nativeEvent.isTrusted) share.current?.refresh?.(); }}>
        <RefreshCw size={15} aria-hidden/>
        {cooldown > 0 ? 'Look again in ' + cooldown + 's' : 'Look again'}
      </button>}
      {sharing && remaining !== undefined && <p>{remaining} {remaining === 1 ? 'view' : 'views'} left · New scenes use a view.</p>}
      {limit === 0 && <p>{limitText}</p>}
      {error && <p className="cc-live-camera__error" role="alert">{error}</p>}
    </div>
  </div>;
}
