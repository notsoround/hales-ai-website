import { CloudSun, Minus, Moon, Smartphone, Sun } from 'lucide-react';
import type { SchemeChoice } from './accountScheme';
import { useAccountSky, type SkyPreference } from './accountSkyPreference';
import { FeedbackSettings } from './FeedbackSettings';
import {
  useTodayGuidance, writeTodayGuidance, useNextStepVisible, writeNextStepVisible, useSimpleToday, writeSimpleToday,
  useTodayScore, writeTodayScore, useMorningWeighReminder, writeMorningWeighReminder,
} from './todayGuidancePreference';
import './account-scheme.css';

const CHOICES: { value: SchemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'system', label: 'Auto', Icon: Smartphone },
];

const SKY_CHOICES: { value: SkyPreference; label: string; Icon: typeof Sun }[] = [
  { value: 'living', label: 'Living', Icon: CloudSun },
  { value: 'static', label: 'Static', Icon: Minus },
];

/** Light, dark or follow the device, plus Living vs Static sky atmosphere. Account app only; saved on this device. */
export function AccountSchemeSettings({ choice, onChange }: { choice: SchemeChoice; onChange: (choice: SchemeChoice) => void }) {
  const [skyPref, setSkyPref] = useAccountSky();
  const guidance=useTodayGuidance();
  const nextStep = useNextStepVisible();
  const simpleToday = useSimpleToday();
  const score = useTodayScore();
  const weighReminder = useMorningWeighReminder();
  return <div className="cc-scheme">
    <span className="cc-scheme-label" id="cc-scheme-label">Theme</span>
    <div className="cc-scheme-options" role="group" aria-labelledby="cc-scheme-label">
      {CHOICES.map(({ value, label, Icon }) => <button key={value} type="button" aria-pressed={choice === value} onClick={() => onChange(value)}><Icon size={15} aria-hidden="true"/>{label}</button>)}
    </div>
    <p className="cc-scheme-note">Saved on this device. Auto follows your phone’s light or dark setting.</p>
    <FeedbackSettings />
    <span className="cc-scheme-label" id="cc-sky-label" style={{ marginTop: 14 }}>Sky atmosphere</span>
    <div className="cc-scheme-options cc-scheme-options-2" role="group" aria-labelledby="cc-sky-label">
      {SKY_CHOICES.map(({ value, label, Icon }) => <button key={value} type="button" aria-pressed={skyPref === value} onClick={() => setSkyPref(value)}><Icon size={15} aria-hidden="true"/>{label}</button>)}
    </div>
    <p className="cc-scheme-note">Matches local time of day and brightens as you commit and log progress.</p>
    <label className="cc-today-guidance-switch"><span>Today meal feedback</span><input type="checkbox" role="switch" checked={guidance} onChange={event=>writeTodayGuidance(event.target.checked)}/></label>
    <p className="cc-scheme-note">Acknowledge your latest logged meal and open it from Today. Saved for this account on this device.</p>
    <label className="cc-today-guidance-switch"><span>Next right step</span><input type="checkbox" role="switch" checked={nextStep} onChange={event => writeNextStepVisible(event.target.checked)}/></label>
    <p className="cc-scheme-note">Show one optional action on Today.</p>
    <label className="cc-today-guidance-switch"><span>Today scores</span><input type="checkbox" role="switch" checked={score} onChange={event => writeTodayScore(event.target.checked)}/></label>
    <p className="cc-scheme-note">Show your Clock score and progress on your daily commitment.</p>
    <label className="cc-today-guidance-switch"><span>Morning weigh-in reminder</span><input type="checkbox" role="switch" checked={weighReminder} onChange={event => writeMorningWeighReminder(event.target.checked)}/></label>
    <p className="cc-scheme-note">Show one reminder on Today between 5 a.m. and noon Central if no weigh-in is logged.</p>
    <label className="cc-today-guidance-switch"><span>Simplified Today</span><input type="checkbox" role="switch" checked={simpleToday} onChange={event => writeSimpleToday(event.target.checked)}/></label>
    <p className="cc-scheme-note">Keep your readings, latest meal and goal up front. Find charts, quick steps and history under More on Today. Saved for this account in this browser.</p>
  </div>;
}
