/* eslint-disable react-refresh/only-export-components -- Synthetic browser fixture. */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import CompactVoiceOrb from '../src/components/cupcake/CompactVoiceOrb';
import LiveCallCamera, { LiveCallCameraUnavailableError } from '../src/components/cupcake/LiveCallCamera';
import { aiSharing } from '../src/components/cupcake/accountMode';
import { invalidateSession, restoreSession } from '../src/components/cupcake/accountSession';
import '../src/index.css';
import '../src/components/cupcake/assistant-appearance.css';
import '../src/components/cupcake/account-menu.css';
import '../src/components/cupcake/noir/noir-light.css';

if (!import.meta.env.DEV) throw Error('This fixture is available only in a local test build.');

const params = new URLSearchParams(location.search);
const limit = params.has('limit') ? Number(params.get('limit')) : undefined;
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  if (url.origin === location.origin) return nativeFetch(input, init);
  if (url.href === 'https://automate.hales.ai/api/account/session') {
    return Response.json({ ok: true, identity: { account_id: 'acc_camera_fixture', name: 'Synthetic test', email: 'camera@example.invalid' } });
  }
  throw Error('This camera fixture forbids external calls.');
};

const canvas = document.createElement('canvas');
canvas.width = 1440;
canvas.height = 1080;
const context = canvas.getContext('2d')!;
let speakerRoom: AudioContext | undefined;
let microphone: MediaStreamTrack | undefined;
let lastColor = '#357787';
const frames: { size: number; type: string; at: number; width?: number; height?: number; signal: AbortSignal; manual:boolean; last:boolean; applied?: boolean }[] = [];
const fixture = {
  frames,
  constraints: [] as MediaStreamConstraints[],
  tracks: [] as MediaStreamTrack[],
  sharingEvents: [] as boolean[],
  holdPermission: false,
  rejectPermission: false,
  holdAnalysis: false,
  permanent: false,
  releasePermission: () => {},
  releaseAnalysis: () => {},
  paint(color: string) {
    lastColor = color;
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#fff';
    context.font = '64px system-ui';
    context.fillText('Synthetic camera image', 96, 350);
    for (const track of this.tracks) (track as CanvasCaptureMediaStreamTrack).requestFrame?.();
  },
  microphoneState: () => microphone?.readyState,
};
Object.assign(window, { cameraFixture: fixture });
fixture.paint(lastColor);
const devices = navigator.mediaDevices;
Object.defineProperty(navigator, 'mediaDevices', { value: devices });
Object.defineProperty(devices, 'getUserMedia', { value: async (constraints: MediaStreamConstraints) => {
  fixture.constraints.push(constraints);
  if (fixture.rejectPermission) throw new DOMException('Synthetic permission denial.', 'NotAllowedError');
  if (fixture.holdPermission) await new Promise<void>(resolve => { fixture.releasePermission = resolve; });
  const stream = canvas.captureStream(12);
  fixture.tracks.push(...stream.getVideoTracks());
  fixture.paint(lastColor);
  window.setTimeout(() => fixture.paint(lastColor), 80);
  if (!microphone) {
    // This unrelated synthetic audio track must stay out of the preview and under its existing owner's control.
    speakerRoom = new AudioContext();
    microphone = speakerRoom.createMediaStreamDestination().stream.getAudioTracks()[0];
  }
  if (microphone) stream.addTrack(microphone);
  return stream;
} });

async function analyze(jpeg: Blob, signal: AbortSignal, manual:boolean, last:boolean) {
  const captured: typeof frames[number] = { size: jpeg.size, type: jpeg.type, at: performance.now(), signal, manual, last };
  frames.push(captured);
  const image = await createImageBitmap(jpeg);
  captured.width = image.width; captured.height = image.height; image.close();
  if (fixture.permanent) throw new LiveCallCameraUnavailableError('Camera analysis is unavailable for this call.');
  // Deliberately delay the consumer to test that stopping is safe even while it drains.
  if (fixture.holdAnalysis) await new Promise<void>(resolve => { fixture.releaseAnalysis = resolve; });
  if (!signal.aborted) captured.applied = true;
  return { observation: 'Image ' + frames.length + ': a simulated covered plate.',
    dispatch: manual || frames.length === 1 ? 'submitted' : 'context' } as const;
}

await restoreSession();
if (!aiSharing) throw Error('The browser permission guard is required in this fixture.');
if (!aiSharing.allowed('voice')) {
  aiSharing.review('voice');
  aiSharing.allowOnDevice('voice');
}
if (!params.has('review') && !aiSharing.allowed('camera')) {
  aiSharing.review('camera');
  aiSharing.allowOnDevice('camera');
}
Object.assign(window, { syntheticGuard: aiSharing });
function FixtureCall() {
  const [active, setActive] = useState(true);
  const [mounted, setMounted] = useState(true);
  return <div className="cc-app" data-entry="account" data-appearance="caribbean" style={{ minHeight: '100dvh' }}>
    <button onClick={() => setActive(false)}>Minimize</button><button onClick={() => setActive(true)}>Show call</button>
    <button onClick={() => setMounted(false)}>Unmount call</button>
    <button onClick={() => invalidateSession('', false)}>Lock account</button>
    {mounted && <section className="cc-call-overlay cc-call-overlay--orb" aria-label="Simulated live call">
      <CompactVoiceOrb phase="listening" assistantName="Cupcake" muted={false} idleMessage="" remaining={null} wrappingUp={false}
        onMute={() => {}} onEnd={() => setMounted(false)}
        camera={<LiveCallCamera active={active} onFrame={analyze} frameLimit={limit}
          onSharingChange={value => { fixture.sharingEvents.push(value); }}/>} />
    </section>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><FixtureCall /></StrictMode>);
