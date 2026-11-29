import { ChevronRight, Clock3 } from 'lucide-react';
import { mealDialColor, type MealClockBandData } from './mealClockDial';
import './meal-clock-dial-band.css';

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
  const estimate = band.remaining === null ? 'Estimate unavailable' : `${label} · ≈${calories} kcal`;
  const words = band.remaining === null ? 'Estimated balance unavailable.' : `${label} with an estimated balance of ${calories} kilocalories.`;
  const grouped = band.count > 8 ? ` The final segment combines ${band.count - 7} meals.` : '';
  const description = `View meal clock. ${words}${band.partial ? ' Based on available amounts.' : ''}${grouped}`;
  const content = <><Clock3 size={14} aria-hidden="true"/><span>Meal clock</span><strong>{estimate}</strong>{(onOpen || href) && <ChevronRight size={14} aria-hidden="true"/>}</>;
  if (onOpen) return <button id={id} type="button" className="cc-clock-band-link" aria-label={description} onClick={onOpen}>{content}</button>;
  if (href) return <a id={id} className="cc-clock-band-link" aria-label={description} href={href}>{content}</a>;
  return <span id={id} className="cc-clock-band-summary">{content}</span>;
}
