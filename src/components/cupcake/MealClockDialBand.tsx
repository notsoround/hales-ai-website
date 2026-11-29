import { ChevronDown, ChevronRight } from 'lucide-react';
import { mealDialColor, type MealClockBandData } from './mealClockDial';
import { clockDuration } from './mealEnergyClock';
import './meal-clock-dial-band.css';

export function ClockMeter({ fraction }: { fraction: number }) {
  return <svg className="cc-clock-meter" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" strokeWidth="2.5">
    <circle cx="12" cy="12" r="8.5" stroke="currentColor" opacity=".22"/>
    {fraction > 0 && <circle cx="12" cy="12" r="8.5" pathLength="1" stroke="currentColor" strokeLinecap="round" transform="rotate(-90 12 12)" strokeDasharray={Math.min(1,fraction) + ' 1'} />}
  </svg>;
}

export function MealClockDialBand({ band, size, radius, strokeWidth }: {
  band: MealClockBandData; size: number; radius: number; strokeWidth: number;
}) {
  if (!band.segments.length) return null;
  const center = size / 2, span = 270 / band.segments.length, gap = band.segments.length === 1 ? 0 : 4;
  const point = (deg: number) => {
    const angle = (deg - 90) * Math.PI / 180;
    return [center + radius * Math.cos(angle), center + radius * Math.sin(angle)].join(' ');
  };
  return <g className="cc-clock-band" aria-hidden="true" fill="none" strokeWidth={strokeWidth}>
    {band.segments.map((segment, index) => {
      const start = 225 + span * index + gap / 2;
      const sweep = span - gap;
      const d = `M ${point(start)} A ${radius} ${radius} 0 ${sweep > 180 ? 1 : 0} 1 ${point(start + sweep)}`;
      const fraction = Math.min(1, segment.remaining / segment.kcal);
      return <g key={segment.id ?? 'group'} data-meal-id={segment.id ?? undefined} data-remaining-kcal={segment.remaining}
        stroke={segment.id === null ? 'var(--nx-ink-2)' : mealDialColor(segment.id)}>
        <path className="cc-clock-band-track" d={d}/>
        <path className="cc-clock-band-fill" d={d} pathLength={1} strokeDasharray={`${fraction} 1`}/>
      </g>;
    })}
  </g>;
}

export function MealClockDialSummary({ band, id, onOpen, href }: {
  band: MealClockBandData; id: string; onOpen?: () => void; href?: string;
}) {
  const label = band.count === 1 ? '1 meal' : `${band.count} meals`;
  const calories = band.remaining !== null && band.remaining > 0 && band.remaining < 1 ? '<1' : Math.round(band.remaining ?? 0).toLocaleString();
  const estimate = band.remaining === null ? 'Estimate unavailable' : `${band.partial ? 'Known balance' : label} · ≈${calories} kcal`;
  const words = band.remaining === null ? 'Estimated balance unavailable.' : `${label} with an estimated balance of ${calories} kilocalories.`;
  const grouped = band.count > 8 ? ` The final segment combines ${band.count - 7} meals.` : '';
  const description = `View meal clock. ${words}${band.partial ? ' Based on available amounts.' : ''}${grouped}`;
  const duration = band.finish && !band.finish.clipped ? ` · ~${clockDuration(band.finish.inMs)} left` : '';
  const content = <><ClockMeter fraction={band.fraction}/><span>Meal clock</span><strong>{estimate}{duration}</strong></>;
  if (onOpen) return <details className="cc-dial-clock-disclosure">
    <summary id={id} className="cc-clock-band-link" aria-label={description + duration}>{content}<ChevronDown size={14} aria-hidden="true"/></summary>
    <div className="cc-dial-clock-panel">
      {band.preview.length > 0 && <ul aria-label="Recent meals on the clock">{band.preview.map(row => <li key={row.id}>
        <span>{row.name}</span><strong>{row.remaining !== null ? `~${row.remaining > 0 && row.remaining < 1 ? '<1' : Math.round(row.remaining).toLocaleString()} kcal` : row.caloriesKnown ? 'Burn unavailable' : row.estimating ? 'Estimating calories' : 'Calories needed'}</strong>
      </li>)}</ul>}
      {band.finish?.clipped && <p>16-hour view clears in {clockDuration(band.finish.inMs)}.</p>}
      <button type="button" className="cc-clock-band-link" onClick={onOpen}>Open meal clock in Food <ChevronRight size={14} aria-hidden="true"/></button>
    </div>
  </details>;
  if (href) return <a id={id} className="cc-clock-band-link" aria-label={description + duration} href={href}>{content}<ChevronRight size={14} aria-hidden="true"/></a>;
  return <span id={id} className="cc-clock-band-summary">{content}</span>;
}
