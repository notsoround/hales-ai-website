import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { LABS, useLab, writeLab, type LabKey } from './labsFlags';
import './account-labs.css';

const labGroups: { title: string; keys: LabKey[] }[] = [
  { title: 'Camera & food', keys: ['custom-meal-illustrations', 'meal-illustrations', 'camera-quips', 'camera-autofile'] },
  { title: 'Daily readings', keys: ['fasting-schedule', 'spending-summary', 'today-screen-time', 'meal-energy-clock', 'daily-recap'] },
  { title: 'Plans & actions', keys: ['plan-builder', 'assistant-actions', 'workout-plan', 'web-search'] },
  { title: 'Calls & replies', keys: ['missed-call-review', 'voice-save-cards', 'reply-reports'] },
];

const switchNotes: Partial<Record<LabKey, string>> = {
  'custom-meal-illustrations': 'Sends the food description to the image provider and uses your AI allowance.',
  'assistant-actions': 'Shares recent account activity with the assistant. Changes need your approval.',
  'web-search': 'Sends your typed search to the web search provider.',
  'voice-save-cards': 'Requesting cards uses your reply allowance. Changes need your approval.',
  'camera-autofile': 'Files recognized meals and receipts after a countdown.',
};

function LabSwitch({ id, label, detail }: { id: LabKey; label: string; detail: string }) {
  const on = useLab(id);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const detailId = `cc-lab-${id}`;
  const note = switchNotes[id];
  return <li className="cc-labs-item" data-enabled={on}>
    <label className="cc-labs-toggle">
      <span>{label}</span>
      <span className="cc-labs-control">
        <input type="checkbox" role="switch" checked={on} aria-describedby={detailId}
          onChange={event => setError(writeLab(id, event.target.checked) ? '' : 'This browser could not save the change.')}/>
        <span className="cc-labs-track" aria-hidden="true"/>
      </span>
    </label>
    <button type="button" className="cc-labs-details" aria-label={`Details for ${label}`}
      aria-expanded={expanded} aria-controls={detailId} onClick={() => setExpanded(value => !value)}>
      <ChevronDown size={17} aria-hidden="true"/>
    </button>
    {note && !expanded && <p className="cc-labs-note cc-muted cc-small">{note}</p>}
    <p id={detailId} className="cc-labs-note cc-muted cc-small" hidden={!expanded}>{detail}</p>
    {error && <p role="alert" className="cc-labs-note cc-error cc-small">{error}</p>}
  </li>;
}

export function AccountLabsSettings() {
  return <div className="cc-labs">
    <p className="cc-muted cc-small">Early features are off by default. Switches are saved for your account in this browser.</p>
    {labGroups.map(({ title, keys }) => <div className="cc-labs-group" key={title}>
      <h3>{title}</h3>
      <ul>
        {LABS.filter(lab => keys.includes(lab.key)).map(lab =>
          <LabSwitch key={lab.key} id={lab.key} label={lab.label} detail={lab.detail}/>)}
      </ul>
    </div>)}
  </div>;
}
