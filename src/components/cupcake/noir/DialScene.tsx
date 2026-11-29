import fastingScene from './scenes/fasting.webp';
import glucoseScene from './scenes/glucose.webp';
import sleepScene from './scenes/sleep.webp';
import type { MealArtState } from './useSavedMealIllustration';
import type { DialMetric } from './MultiDial';
import './dial-scene.css';

const illustrations = { fast: fastingScene, glucose: glucoseScene, sleep: sleepScene };

export function DialScene({ tone, photos, illustration, customArt }: { tone: DialMetric['tone']; photos: string[]; illustration?: string | null; customArt?: MealArtState }) {
  const mealArt = tone === 'cal' ? illustration : null;
  const sources = tone === 'cal' ? (mealArt ? [mealArt, ...photos] : photos) : [illustrations[tone]];
  let credit = '';
  if (mealArt) credit = photos.length ? 'Photo + meal illustration' : 'Meal illustration';
  if (tone === 'cal') {
    if (customArt === 'ready') credit = photos.length ? 'Photo + AI meal illustration' : 'AI meal illustration';
    if (customArt === 'pending') credit = 'Creating meal illustration…';
    if (customArt === 'unavailable') credit = mealArt ? 'Built-in meal illustration' : 'Meal illustration unavailable';
  }
  if (!sources.length && !credit) return null;
  return <>{sources.length > 0 && <div key={tone} aria-hidden="true" className="nx-dial-scene" data-scene={tone} data-count={sources.length}>
    <div className="nx-scene-images">
      {sources.map((src, index) => <img key={index} src={src} alt="" draggable={false} decoding="async" />)}
    </div>
  </div>}
    {credit && <small className="nx-meal-art-credit">{credit}</small>}
  </>;
}
