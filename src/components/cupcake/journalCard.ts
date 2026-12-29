import { repActivities } from './accountVoicePostCall';

export const journalLabels = {
  steps:'Extra steps', pushups:'Push-ups', situps:'Sit-ups', pullups:'Pull-ups', 'jumping jacks':'Jumping jacks',
  squats:'Squats', lunges:'Lunges', burpees:'Burpees', other:'Other activity', meal:'Meal', win:'Win', loss:'Loss',
};
export const savedLabels = {workout:'Activity', meal:'Meal', win:'Win', loss:'Loss'};
export type Kind = keyof typeof journalLabels;
export type Item = {kind:Kind; quantity?:number; text?:string; calories?:number};
export type Card = {
  version:1; revision:string; status:'review'|'checking'|'saved'|'dismissed'|'expired';
  reviewDay?:string; mealEnergy?:{status:'pending'} | {status:'known';calories:number};
  items:Item[]; loggedKinds?: (keyof typeof savedLabels)[];
};
export const isCount = (kind:Kind) => kind === 'steps' || repActivities.includes(kind);
export const limit = (kind:Kind) => kind === 'steps' ? 100000 : kind === 'meal' || kind === 'other' ? 300 : isCount(kind) ? 1000 : 2000;

export function parseJournalCard(value:unknown): Card | undefined {
  if (!value || typeof value !== 'object') return;
  const card = value as Card;
  if (card.version !== 1 || typeof card.revision !== 'string' || !/^[0-9a-f]{64}$/.test(card.revision)
      || !['review','checking','saved','dismissed','expired'].includes(card.status)
      || !Array.isArray(card.items) || (card.status === 'review' && !card.items.length)
      || (card.items.length && !['review','saved'].includes(card.status))) return;
  if (card.loggedKinds !== undefined && (!Array.isArray(card.loggedKinds)
      || card.loggedKinds.some(k=>typeof k !== 'string' || !Object.prototype.hasOwnProperty.call(savedLabels,k))
      || new Set(card.loggedKinds).size !== card.loggedKinds.length)) return;
  if (card.reviewDay !== undefined && (typeof card.reviewDay !== 'string' ||
      !/^\d{4}-\d\d-\d\d$/.test(card.reviewDay) || !Number.isFinite(Date.parse(card.reviewDay)))) return;
  const energy = card.mealEnergy;
  if (energy !== undefined && (!energy || !(energy.status === 'pending' ||
      (energy.status === 'known' && Number.isFinite(energy.calories) && energy.calories >= 0 && energy.calories <= 20000)))) return;
  const seen = new Set<Kind>();
  for (const item of card.items) {
    if (!item || typeof item.kind !== 'string' || !Object.prototype.hasOwnProperty.call(journalLabels,item.kind) || seen.has(item.kind)) return;
    const {kind,quantity,text} = item;
    if (item.calories !== undefined && (kind !== 'meal' || !Number.isSafeInteger(item.calories) ||
        item.calories < 0 || item.calories > 20000)) return;
    seen.add(kind);
    if (isCount(kind)) {
      if (text !== undefined || (quantity === undefined ? card.status !== 'review' :
          !Number.isSafeInteger(quantity) || quantity < 1 || quantity > limit(kind))) return;
    } else if (quantity !== undefined || (text === undefined ? card.status !== 'review' :
        typeof text !== 'string' || !text.trim() || Array.from(text).length > limit(kind))) return;
  }
  return card;
}
