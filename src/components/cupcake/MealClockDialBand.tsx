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

export function MealClockDialBand({ band, size, radius, onOpenMeal }: {
  band: MealClockBandData; size: number; radius: number; onOpenMeal?: (id: string) => void;
}) {
  const count = band.segments.length;
  if (!count) return null;
  const center = size / 2;
  const spacing = Math.min(size * .027, size * .086 / Math.max(1, count - 1));
  const stroke = Math.min(size * .013, spacing * .58);
  const endpoint = (r: number, angle: number) =>
    [center + r * Math.cos(angle), center + r * Math.sin(angle)].join(' ');

  return <g className="cc-clock-band" aria-hidden="true" fill="none" strokeWidth={stroke}>
    {band.segments.map((meal, index) => {
      const r = radius - (count - 1 - index) * spacing;
      const d = `M ${endpoint(r, 3 * Math.PI / 4)} A ${r} ${r} 0 1 1 ${endpoint(r, Math.PI / 4)}`;
      const fraction = Math.min(1, meal.remaining / meal.kcal);
      return <g key={meal.id} data-meal-id={meal.id} data-radius={r} data-remaining-kcal={meal.remaining} stroke={mealDialColor(meal.id)}>
        <path className="cc-clock-band-track" d={d}/>
        <path className="cc-clock-band-fill" d={d} opacity={count < 2 ? 1 : .64 + .36 * index / (count - 1)} pathLength={1} strokeDasharray={`${fraction} 1`}/>
        {onOpenMeal && <path className="cc-clock-ring-hit" d={d} stroke="transparent" strokeWidth={count === 1 ? size * .049 : spacing}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); onOpenMeal(meal.id); }}/>}
      </g>;
    })}
  </g>;
}

export function MealClockDialSummary({ band, id, onOpen, onOpenMeal, href }: {
  band: MealClockBandData; id: string; onOpen?: () => void; onOpenMeal?: (id: string) => void; href?: string;
}) {
  const label = band.count === 1 ? '1 meal' : `${band.count} meals`;
  const calories = band.remaining !== null && band.remaining > 0 && band.remaining < 1 ? '<1' : Math.round(band.remaining ?? 0).toLocaleString();
  const estimate = band.remaining === null ? 'Estimate unavailable' : `${band.partial ? 'Known balance' : label} · ≈${calories} kcal`;
  const words = band.remaining === null ? 'Estimated balance unavailable.' : `${label} with an estimated balance of ${calories} kilocalories.`;
  const ringHint = band.count ? ` Tap a meal ring or choose a meal from the clock.${band.count > band.segments.length ? ` Showing ${band.segments.length} of ${band.count} rings.` : ''}` : '';
  const description = `View meal clock. ${words}${band.partial ? ' Based on available amounts.' : ''}${ringHint}`;
  const duration = band.finish && !band.finish.clipped ? ` · ~${clockDuration(band.finish.inMs)} left` : '';
  const content = <><ClockMeter fraction={band.fraction}/><span>Meal clock</span><strong>{estimate}{duration}</strong></>;
  if (onOpen) return <details className="cc-dial-clock-disclosure">
    <summary id={id} className="cc-clock-band-link" aria-label={description + duration}>{content}<ChevronDown size={14} aria-hidden="true"/></summary>
    <div className="cc-dial-clock-panel">
      {band.count > 0 && <p>{band.count > band.segments.length ? `Showing ${band.segments.length} of ${band.count} rings. ` : ''}Oldest meal on the inside. Tap a ring or choose a meal.</p>}
      {band.preview.length > 0 && <ul aria-label="Recent meals on the clock">{band.preview.map(row => <li key={row.id}>
        <button type="button" className="cc-clock-meal-choice" onClick={() => onOpenMeal?.(row.id)}><i aria-hidden="true" style={{background: mealDialColor(row.id)}}/><span>{row.name}</span><strong>{row.remaining !== null ? `~${row.remaining > 0 && row.remaining < 1 ? '<1' : Math.round(row.remaining).toLocaleString()} kcal` : row.caloriesKnown ? 'Burn unavailable' : row.estimating ? 'Estimating calories' : 'Calories needed'}</strong><ChevronRight size={14} aria-hidden="true"/></button>
      </li>)}</ul>}
      {band.finish?.clipped && <p>16-hour view clears in {clockDuration(band.finish.inMs)}.</p>}
      <button type="button" className="cc-clock-band-link" onClick={onOpen}>Open meal clock in Food <ChevronRight size={14} aria-hidden="true"/></button>
    </div>
  </details>;
  if (href) return <a id={id} className="cc-clock-band-link" aria-label={description + duration} href={href}>{content}<ChevronRight size={14} aria-hidden="true"/></a>;
  return <span id={id} className="cc-clock-band-summary">{content}</span>;
}
