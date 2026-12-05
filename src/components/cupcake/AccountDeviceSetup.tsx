import { detectPlatform, type DeviceChoice } from './accountDeviceChoice';
import './account-device-setup.css';

export function AccountDeviceSetup({ onChoose, onSkip }: {
  onChoose: (choice: Exclude<DeviceChoice, 'auto'>) => void;
  onSkip: () => void;
}) {
  const phones = detectPlatform() === 'ios' ? ['ios', 'android'] as const : ['android', 'ios'] as const;
  return <section className="nx-device-welcome" aria-labelledby="device-welcome-heading">
    <h3 id="device-welcome-heading">Set up your phone</h3>
    <p>Use Cupcake in this browser, or see how to add it to your phone and set up optional health uploads.</p>
    <div className="cc-action-row">
      {phones.map(phone => <button key={phone} type="button" className="cc-secondary" onClick={() => onChoose(phone)}>{phone === 'ios' ? 'iPhone setup' : 'Android setup'}</button>)}
      <button type="button" className="cc-text-button" onClick={onSkip}>Skip for now</button>
    </div>
  </section>;
}
