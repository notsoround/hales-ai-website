import { addDays } from '../nutritionModel';
import { stepsDayLabel, stepsSourceLabel, type StepsDay } from '../stepsApi';
import { STEP_DEVICES } from '../stepStory';
import './step-device-week.css';

const number = (n: number) => n.toLocaleString('en-US');
const names = ['Galaxy', 'RingConn', 'iPhone'];

export function StepDeviceWeek({ today, days, selectedDate, onSelect }: {
  today: string; days: StepsDay[]; selectedDate: string; onSelect: (day: StepsDay) => void;
}) {
  const byDate = new Map(days.map(day => [day.date, day]));
  const rows = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, -index);
    return { date, day: byDate.get(date) };
  });
  return <div className="nx-device-week">
    <p className="nx-step-history-note">Today and the previous six days. The highest verified reading counts once. Tap a day for details.</p>
    <div aria-hidden="true" className="nx-week-labels"><span>Day</span>{names.map(n => <span key={n}>{n}</span>)}</div>
    <ol aria-label="Seven days by device">
      {rows.map(({date, day}) => {
        const short = date === today ? 'Today' : stepsDayLabel(date).split(',')[0];
        const devices = STEP_DEVICES.map(source => day?.deviceReadings?.find(r => r.source === source));
        const best = Math.max(-1, ...devices.map(r => r?.status === 'verified' ? r.count ?? -1 : -1));
        const reported = day?.source === 'owner-reported';
        const included = day && (reported ? best + (day.untrackedSteps ?? 0) === day.count &&
          !!day.untrackedSteps && day.deviceSteps === best : best === day.count);
        const labels = devices.map((r,i) => {
          const value = r?.status === 'verified' && r.count !== null ? number(r.count) :
            r?.status === 'partial' ? 'Partial' : r?.status === 'review' ? 'Review' : 'No reading';
          return stepsSourceLabel(STEP_DEVICES[i]) + ' ' + value;
        });
        const cells = <>
          <span>{short}</span>
          {devices.map((r,i) => {
            const verified = r?.status === 'verified' && r.count !== null;
            const show = verified ? number(r.count!) :
              r?.status === 'partial' ? 'Partial' : r?.status === 'review' ? 'Check' : '—';
            return <span key={STEP_DEVICES[i]} data-device={STEP_DEVICES[i]}
              data-best={included && verified && r.count === best || undefined}
              data-value={verified || undefined}>{show}</span>;
          })}
          {day && (reported || !day.deviceReadings) && <small>
            {number(day.count)} total · {included && day.untrackedSteps
              ? '+' + number(day.untrackedSteps) + ' extra' : stepsSourceLabel(day.source)}
          </small>}
        </>;
        return <li key={date}>{day
          ? <button type="button" data-date={date} aria-pressed={date === selectedDate}
              aria-label={stepsDayLabel(date) + ', ' + number(day.count) + ' total steps. ' + labels.join('. ')}
              onClick={() => onSelect(day)}>{cells}</button>
          : <div aria-label={stepsDayLabel(date) + ', no reading'}>{cells}</div>}</li>;
      })}
    </ol>
  </div>;
}
