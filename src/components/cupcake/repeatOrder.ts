import { mealIsCounted, nutritionDay, validDay, type FoodHistoryMeal } from './nutritionModel';

export type OrderReceipt = {
  id: string; merchant?: string; date?: string; status: string; duplicateOf?: string;
  excludeFromTotals?: boolean; skippedLineItems?: unknown[];
  lineItems?: { description?: string; quantity?: number; amount?: number; kind?: string }[];
};
export type RepeatChoice = {
  source: 'Meal'|'Receipt'; day: string; description: string; total?: FoodHistoryMeal['total'];
};

// Only explicit repeat-food reports warrant reading history. Ordering alone
// never confirms eating, and the delivery platform is not the restaurant.
export function repeatOrderIntent(text: string) {
  const s = text.toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ').trim();
  if (s.length > 2000 || /\b(?:didn't|don't|not|never|haven't|won't|no|tomorrow|planning|going to|gonna|should|might|remind|refund|charged?|reconcile|delete|steps|workout|skipped|paid|payment|bank|price|cost|cancelled|canceled)\b/.test(s)
    || /^(?:what|where|when|why|how|did|do|will|should|could i|can i|save a note|make a note)\b/.test(s)) return false;
  return /\b(?:same|usual|repeat|reordered|re-ordered|like last time)\b/.test(s)
    && /\b(?:order(?:ed)?|reordered|meal|dinner|breakfast|lunch|food|tacos?|pizza|burritos?|sandwich|salad|sushi|burger|ate|eating|restaurant|door ?dash|uber ?eats)\b/.test(s);
}

const common = new Set(('the and from was this that exact exactly again today tonight yesterday morning afternoon evening same usual last time place '
  + 'got just had another order ordered meal dinner lunch breakfast ate eating food restaurant repeat before via delivery doordash door dash ubereats uber eats '
  + 'grubhub takeaway takeout taco pizza burger burrito sandwich salad sushi please add duplicate look old want you have did what now about finished like').split(' '));
function words(text: string) {
  const tokens = text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  return tokens.map(t => t.length>4 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0,-1) : t);
}
const specific = (s:string) => s.length >= 3 && !common.has(s) && !/^\d+$/.test(s);
const clean = (s:unknown) => typeof s==='string' ? s.replace(/\s+/g,' ').trim() : '';
function receiptDescription(r: OrderReceipt) {
  if (!Array.isArray(r.lineItems) || r.skippedLineItems?.length) return '';
  const items: string[]=[];
  for (const row of r.lineItems) {
    const name=clean(row?.description);
    if (!name || row.kind==='discount' || (row.amount ?? 0)<0 ||
        /\b(?:subtotal|total|tax|tip|fees?|delivery|service charge|discount|promo|coupon|credit|gratuity)\b/i.test(name)) continue;
    if (/[$€£]|\b(?:USD|visa|mastercard|payment|card ending)\b/i.test(name)) return '';
    if (row.quantity!=null && (!Number.isFinite(row.quantity) || row.quantity<=0)) return '';
    items.push((row.quantity!=null && row.quantity!==1 ? row.quantity+' × ' : '')+name);
  }
  return items.length ? clean(r.merchant)+' — '+items.join(', ') : '';
}

// Match whole restaurant names, including singular/plural speech variants.
// Never pick by price, payment ID, or a generic word like "tacos".
export function repeatOrders(text:string, day:string, receipts: OrderReceipt[], meals: FoodHistoryMeal[], excludeId?:string) {
  const choices: RepeatChoice[]=[];
  const query=words(text);
  const phrase=' '+query.join(' ')+' ';
  const merchants=new Set<string>();
  let sameDay=false;
  if (!validDay(day) || !repeatOrderIntent(text)) return {choices,sameDay};
  for (const receipt of receipts) {
    if (!receipt?.id || !['extracted','matched'].includes(receipt.status) || receipt.excludeFromTotals || receipt.duplicateOf
        || !receipt.date || !validDay(receipt.date) || receipt.date>=day) continue;
    const merchant=words(clean(receipt.merchant));
    if (!merchant.some(specific) || !phrase.includes(' '+merchant.join(' ')+' ')) continue;
    merchants.add(' '+merchant.join(' ')+' ');
    const description=receiptDescription(receipt);
    if (description && description.length<=300) choices.push({day:receipt.date,source:'Receipt',description});
  }
  for (const meal of meals) {
    if (!meal?.id || meal.id===excludeId || !mealIsCounted(meal) || !meal.consumedAt) continue;
    const date=nutritionDay(meal.consumedAt);
    const description=clean(meal.description);
    if (!date || date>day || !description || description.length>300) continue;
    const saved=' '+words(description).join(' ')+' ';
    // Prefer the actual merchant when present. Otherwise require an exact
    // pair like "Clover Taco" with at least one distinctive word.
    const named=(word:string)=>specific(word) || /^(?:taco|pizza|burger|burrito|sandwich|salad|sushi)$/.test(word);
    const match=merchants.size ? [...merchants].some(name=>saved.includes(name)) :
      query.some((word,i)=>i>0 && named(word) && named(query[i-1]) && (specific(word)||specific(query[i-1]))
        && saved.includes(' '+query[i-1]+' '+word+' '));
    if (!match) continue;
    if (date===day) {sameDay=true;continue;}
    if (repeatOrderIntent(description) || meal.mealGroupId || meal.sameMealAs || meal.nutritionEstimateStatus==='pending'
      || /\$|\b(?:receipt|charged|transaction|USD)\b/i.test(description)) continue;
    const total: NonNullable<FoodHistoryMeal['total']>={};
    const bounds={calories:20000,protein_g:2000,fat_g:2000,carbs_g:3000,fiber_g:2000,sugar_g:2000};
    for (const key of Object.keys(bounds) as (keyof typeof bounds)[]) {
      const n=meal.total?.[key];
      if (typeof n==='number' && n>=0 && n<=bounds[key]) total[key]=Math.round(n*100)/100;
    }
    choices.push({source:'Meal',day:date,description,...(total.calories && !meal.totalIsPartial ? {total} : {})});
  }
  choices.sort((a,b)=>b.day.localeCompare(a.day) || a.source.localeCompare(b.source));
  const seen=new Set<string>();
  return {sameDay,choices:choices.filter(c=>{
    const key=c.description.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);return true;
  }).slice(0,3)};
}
