import { type StepsDay, stepsSourceLabel } from '../stepsApi';
import { useStepReading } from '../useQuickSteps';

const count = (n: number) => n.toLocaleString('en-US');
const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour:'numeric', minute:'2-digit' });
const total = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100000;

// Only structured increments from the authenticated call routes qualify. A
// typed reason may mention a call and can contain private free text.
function eventLine(value: unknown, date: string, revision: number) {
  if (!value || typeof value !== 'object') return;
  const e = value as Record<string, unknown>;
  if (e.day !== date || e.revision !== revision || revision < 1 ||
      typeof e.at !== 'string' || !Number.isFinite(Date.parse(e.at))) return;
  const time = clock.format(new Date(e.at)) + ' CT';
  if (e.source === 'restore') return { line: 'Device reading restored · ' + time, restored:true };
  if (!total(e.steps) || (e.source !== 'quick-log' && e.source !== 'quick-log-reclassified')) return;
  if (e.delta === undefined) return { line: 'Manual total · ' + time, steps:e.steps };
  const before = e.previous === null ? 0 : e.previous;
  if (!total(before) || !total(e.delta) || !e.delta || before + e.delta !== e.steps || e.source !== 'quick-log') return;
  const channel = e.channel === 'phone' ? 'Phone call' : e.channel === 'talk' ? 'In-app Talk'
    : e.channel === 'quick-log' ? 'Manual entry' : null;
  if (!channel) return;
  const { untrackedSteps, deviceFloor } = e;
  if (untrackedSteps !== undefined && (!total(untrackedSteps) || !untrackedSteps || !total(deviceFloor)
    || e.trackDevice !== true || untrackedSteps + deviceFloor > e.steps)) return;
  return { untrackedSteps, deviceFloor, line: channel + ' · +' + count(e.delta) + ' steps · ' + time, voice:e.channel !== 'quick-log',
    steps:e.steps, tracks:e.trackDevice === true };
}

// Keyed by session generation, day and revision. Device syncs can advance
// the winning count without changing the immutable receipt for that revision.
export function StepSourceDetails({day}: {day: StepsDay}) {
  const { entry, refresh } = useStepReading(day.date);
  if (entry === undefined) return <div className="nx-step-report" role="status">Checking your step report…</div>;
  const events = entry && entry.revision === day.stepRevision && Array.isArray(entry.history)
    ? entry.history.slice(0, 25).map((event, index) => eventLine(event, day.date, entry.revision - index)) : [];
  const head = events[0];
  const reported = day.source === 'owner-reported';
  // A device correction can move the live count in either direction while
  // the manual receipt still shows the total at the time of entry.
  const matching = day.untrackedSteps !== undefined || head?.untrackedSteps !== undefined
    ? reported && day.untrackedSteps !== undefined && head?.untrackedSteps === day.untrackedSteps && total(head.deviceFloor)
      && day.deviceSteps !== undefined && Math.max(day.deviceSteps ?? 0, head.deviceFloor) + head.untrackedSteps === day.count
    : reported ? head?.steps === day.count
      : head?.restored || (head?.tracks && head.steps !== undefined && day.count >= head.steps);
  if (!entry || !head || !matching) return <div className="nx-step-report" role="status">
    Couldn’t verify this report. Refresh steps to check the total.
    <button type="button" className="cc-text-button" onClick={refresh}>Retry report</button>
  </div>;
  const voice = events.find(event => event?.voice);
  const device = reported ? (day.deviceSteps === undefined ? entry.deviceSteps : day.deviceSteps) : day.count;
  const source = reported ? day.sources?.find(sample => sample.source !== 'owner-reported' && sample.count === device)?.source
    : day.winningSource || day.source;
  const deviceName = source ? stepsSourceLabel(source) : 'Device';
  const reading = device === null ? 'No device reading yet.' : deviceName + ' · ' + count(device) + ' steps.';
  const rule = head.restored ? 'Only the device total counts.'
    : !reported ? 'Device caught up. Only its total counts.'
    : head.tracks ? 'Using your report until the device catches up.' : 'Your report sets the total. Reset in Clock to use device steps.';
  return <div className="nx-step-report" role="group" aria-label="Step source details" aria-live="polite">
    <strong>{head.line}</strong>
    {voice && voice !== head && <span>Earlier · {voice.line}</span>}
    {day.untrackedSteps && total(head.deviceFloor) ? <>
      {head.deviceFloor > (device ?? 0) ? <>
        <span>{reading} Using {count(head.deviceFloor)} until the device catches up.</span>
        <span>{count(head.deviceFloor)} + {count(day.untrackedSteps)} untracked = {count(day.count)} steps.</span>
      </> : device === null ? <span>{reading} All {count(day.untrackedSteps)} steps came from your entries.</span>
        : <span>{deviceName} · {count(device)} + {count(day.untrackedSteps)} untracked = {count(day.count)} steps.</span>}
      <span>Untracked steps stay in your total as devices sync.</span>
    </> : <span>{reading} {rule}</span>}
  </div>;
}
