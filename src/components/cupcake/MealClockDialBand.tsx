import { ChevronDown, ChevronRight } from 'lucide-react';
import { clockKcal, mealDialColor, type MealClockBandData } from './mealClockDial';
import { clockDuration } from './mealEnergyClock';
import { mealTimeLabel } from './nutritionModel';
import './meal-clock-dial-band.css';

/** The compact Today button and expandable Food/Clock rows show the same estimate. */
export function MealClockEntrySummary({ entry }: { entry: MealClockBandData['preview'][number] }) {
  const amount = entry.remaining !== null ? `Est. ${clockKcal(entry.remaining)} kcal left`
    : entry.kcal !== null ? 'Burn estimate unavailable' : entry.estimating ? 'Estimating calories' : 'Calories needed';
  return <span className="cc-clock-item" data-meal-id={entry.id}>
    <strong className="cc-clock-item-name">{entry.name}</strong>
    <span className="cc-meal-clock-meta">
      <time dateTime={entry.consumedAt ?? undefined}>{mealTimeLabel(entry.consumedAt, false)}</time>
      <span>{amount}</span>
    </span>
    {entry.fraction !== null && <span className="cc-meal-clock-track" aria-hidden="true">
      <span style={{ backgroundColor: mealDialColor(entry.id), width: `${entry.fraction * 100}%` }}/>
    </span>}
  </span>;
}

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
      return <g key={meal.id} data-meal-id={meal.id} data-radius={r} data-remaining-kcal={meal.remaining} stroke={mealDialColor(meal.id)}>
        <path className="cc-clock-band-track" d={d}/>
        <path className="cc-clock-band-fill" d={d} opacity={count < 2 ? 1 : .64 + .36 * index / (count - 1)} pathLength={1} strokeDasharray={`${meal.fraction} 1`}/>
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
  const calories = clockKcal(band.remaining ?? 0);
  const estimate = band.remaining === null ? 'Estimate unavailable' : `${band.partial ? 'Known balance' : label} · ≈${calories} kcal`;
  const words = band.remaining === null ? 'Estimated balance unavailable.' : `${label} with an estimated balance of ${calories} kilocalories.`;
  const ringHint = band.count ? ` Tap a meal ring or choose a meal from the clock.${band.count > band.segments.length ? ` Showing ${band.segments.length} of ${band.count} rings.` : ''}` : '';
  const description = `View meal clock. ${words}${band.partial ? ' Based on available amounts.' : ''}${ringHint}`;
  const duration = band.finish && !band.finish.clipped ? ` · ~${clockDuration(band.finish.inMs)} left` : '';
  const content = <><ClockMeter fraction={band.fraction}/><span>Meal clock</span><strong>{estimate}{duration}</strong></>;
  if (onOpen) return <details className="cc-dial-clock-disclosure">
    <summary id={id} className="cc-clock-band-link" aria-label={description + duration}>{content}<ChevronDown size={14} aria-hidden="true"/></summary>
    <div className="cc-dial-clock-panel">
      {band.count > band.segments.length && <p>Showing {band.segments.length} of {band.count} rings.</p>}
      {band.preview.length > 0 && <ul aria-label="Recent meals on the clock">{band.preview.map(row => <li key={row.id}>
        <button type="button" className="cc-clock-meal-choice" onClick={() => onOpenMeal?.(row.id)}>
          <MealClockEntrySummary entry={row}/>
          <ChevronRight size={15} aria-hidden="true"/>
        </button>
      </li>)}</ul>}
      {band.finish?.clipped && <p>16-hour view clears in {clockDuration(band.finish.inMs)}.</p>}
      <button type="button" className="cc-clock-band-link" onClick={onOpen}>Open meal clock in Food <ChevronRight size={14} aria-hidden="true"/></button>
    </div>
  </details>;
  if (href) return <a id={id} className="cc-clock-band-link" aria-label={description + duration} href={href}>{content}<ChevronRight size={14} aria-hidden="true"/></a>;
  return <span id={id} className="cc-clock-band-summary">{content}</span>;
}
