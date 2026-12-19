import type { CoachingStyle, Intake } from '../useAccountIntake';

export const reasons = {
  meals:'Log my meals', movement:'Move more often', sleep:'Keep a steady bedtime',
  weight:'Track my weight', energy:'Feel more energized', consistency:'Build a steady routine',
} as const;
export type Reason = keyof typeof reasons;
// Stable wire IDs keep completed profiles and old drafts readable.
export type Featured = 'roxy' | 'knox' | 'belle' | 'miles' | 'jade';
export type Engagement = 'coach' | 'spark' | 'partner';
export const pronouns = {she:'She/her', he:'He/him', they:'They/them'} as const;
export type Guided = {
  pronouns?: keyof typeof pronouns;
  engagement?: Engagement;
  engagementFor?: Featured;
  reasons?: Reason[];
  step?: string;
  firstName?: string;
  avatar?: 'sam' | 'sunny' | Featured;
  age?: number;
  heightIn?: number;
  weightLb?: number;
  targetWeightLb?: number;
  units?: 'metric' | 'imperial';
  activity?: 'desk' | 'light' | 'moderate' | 'high';
  direction?: 'lose' | 'maintain' | 'gain' | 'skip';
  days?: number;
  meals?: ('breakfast' | 'lunch' | 'dinner' | 'snack')[];
  notes?: string;
  firstAction?: 'camera' | 'type' | 'talk' | 'today';
  mealIdea?: 'bowl' | 'salad' | 'skillet';
  reminder?: 'morning' | 'midday' | 'evening' | 'none';
};
export type Answers = Intake['answers'];
export const blank: Intake = {
  status: 'not_started', revision: 0, schemaVersion: 1,
  answers: { coachingStyle: null, goal: null, foodsToAvoid: [], dietaryPreferences: [] },
};
// Saved engagement keys are stable across app versions. They change the
// coaching tone only. Every mode uses the same athletic portrait.
const sportswear = (portrait:string) => ({coach:portrait, spark:portrait, partner:portrait});
const outfits = {
  roxy:sportswear('cupcake-tennis-v2'),
  miles:sportswear('miles-coach'),
  jade:sportswear('jade'),
  belle:sportswear('cupcake-coach'),
  knox:sportswear('matthieu-coach'),
};
export const picture = (name:string, mode:Engagement='coach') =>
  '/cupcake-setup/' + (Object.prototype.hasOwnProperty.call(outfits,name) ? outfits[name as Featured][mode] : name) + '.webp';
export const featured = (id?: Guided['avatar']): id is Featured => !!id && Object.prototype.hasOwnProperty.call(outfits,id);
export const modeLabels = {coach:'Coach', spark:'Playful', partner:'Challenge'} as const;
export function engagementMode(g?: Guided): Engagement {
  return featured(g?.avatar) && g.engagementFor===g.avatar && (g.engagement==='spark'||g.engagement==='partner')
    ? g.engagement : 'coach';
}
export type TodayTone = CoachingStyle | 'roxy' | 'knox' | `${'roxy'|'knox'}-${Exclude<Engagement,'coach'>}`;
export function todayTone(a: Answers): TodayTone | null {
  const id = a.guided?.avatar, mode = engagementMode(a.guided);
  if ((id!=='roxy' && id!=='knox') || a.coachingStyle!=='direct') return a.coachingStyle;
  return mode==='coach' ? id : `${id}-${mode}`;
}

export const guides = [
  ['roxy', 'Cupcake', 'Sugar & spice', 'direct', 'Hey, you. I’m in your corner. Your excuses, on the other hand, are on their own. What’s up?'],
  ['knox', 'Matthieu', 'Tough love', 'direct', 'There you are. Tell me the thing you keep putting off. We’ll make the first move embarrassingly small.'],
  ['jade', 'Jade', 'Gentle', 'gentle', 'Let’s start with one small win. What felt good today?'],
  ['miles', 'Miles', 'Quiet confidence', 'direct', 'What’s the thing you almost talked yourself out of today? Let’s start there.'],
  ['belle', 'Belle', 'Big energy', 'direct', 'Tell me one thing you did today that deserves a little applause. I’ll handle the applause.'],
  ['sam', 'Sam', 'Direct', 'direct', 'Pick one meal. Log it now, while it’s fresh.'],
  ['sunny', 'Sunny', 'Practical', 'practical', 'Start with lunch. A photo or a short note works.'],
] as const;
export type Guide = typeof guides[number];
export function selectedCoach(profile?: Intake | null): Guide | undefined {
  if (profile?.status !== 'complete') return;
  const a = profile.answers;
  return guides.find(([id,,, style]) => a.guided?.avatar === id && a.coachingStyle === style);
}

export function coachOpening(guide: Guide, g?: Guided) {
  const mode = engagementMode(g);
  if (guide[0]!==g?.avatar || mode==='coach') return guide[4];
  if (guide[0]==='jade') return mode==='partner'
    ? 'Let’s put a time on one small promise to yourself. What feels doable today?'
    : 'Let’s count tiny wins today. Even the ones you need a magnifying glass to see. Got one?';
  if (guide[0]==='belle') return mode==='partner'
    ? 'I’ve got the stopwatch and the applause. What can you start in two minutes?'
    : 'I’m warming up the confetti cannon. Give me one thing worth celebrating today.';
  if (guide[0]==='miles') return mode==='partner'
    ? 'Pick one thing you can finish today. What’s the first move, and when will you make it?'
    : 'If today had a highlight reel, what would make the cut?';
  if (guide[0]==='roxy') return mode==='partner'
    ? 'I’m rooting for you. I’m also calling your bluff on “later.” What can you start right now?'
    : 'Give me the unedited version of your day. I’m particularly interested in the plot twist.';
  return mode==='partner'
    ? 'Pick the thing you’ve been putting off. What’s the smallest part you can do right now?'
    : 'Let’s give your to-do list a little less to brag about. Where should we start?';
}

export const actions = {
  camera: ['Take a food photo', 'Open Food'], type: ['Write a message', 'Open chat'],
  talk: ['Talk it through', 'Open voice'], today: ['Explore my day', 'Open Today'],
} as const;
export const activity = {
  desk: ['Mostly seated', 'A desk or a quiet day at home'],
  light: ['Lightly active', 'Errands and short walks'],
  moderate: ['On the move', 'Often walking or cycling'],
  high: ['Very active', 'Physical work or frequent training'],
} as const;
export const ideas = {
  bowl: ['Lemon rice bowl', 'Warm rice, crisp cucumbers and chickpeas with fresh lemon.', '10 min'],
  salad: ['Tomato & basil salad', 'Slice tomatoes and cucumber. Toss with torn basil and lemon.', '5 min'],
  skillet: ['Crispy chickpea skillet', 'Pan-toast chickpeas, fold in tomatoes and finish with basil.', '15 min'],
} as const;
export const reminderHours = {morning: 8, midday: 12, evening: 18};
export const reminderTimes = {morning: '8 am', midday: 'Noon', evening: '6 pm', none: 'No reminder'};
export const targetTab = {camera:'snap', type:'chat', talk:'talk', today:'feed'} as const;
export const order = [
  'welcome', 'name', 'guide', 'engagement', 'goal', 'age', 'height', 'activity', 'weight',
  'direction', 'target', 'difference', 'days', 'week', 'meals', 'avoid', 'diet',
  'fridge', 'ideas', 'reminder', 'details', 'notes', 'chat', 'action', 'review',
  'access', 'finish',
] as const;
export type Step = typeof order[number];

export function sequence(g: Guided, extra: boolean) {
  return order.filter(step => {
    if (step === 'engagement') return featured(g.avatar);
    if (step === 'notes') return extra;
    if (step === 'target') return g.direction === 'lose' || g.direction === 'gain';
    if (step === 'difference') return !!g.weightLb && !!g.targetWeightLb && (g.direction === 'lose' || g.direction === 'gain');
    return true;
  });
}
export const clean = (v?: string | null) => v?.trim() || undefined;
export function normalized(a: Answers, step?: Step): Answers {
  const g = a.guided || {};
  return { ...a, goal: clean(a.goal) ?? null,
    guided: { ...g, firstName: clean(g.firstName), notes: clean(g.notes), step } };
}
export const pounds = (n: number, metric: boolean) => metric
  ? +(n * 0.45359237).toFixed(1) + ' kg' : +n.toFixed(1) + ' lb';
export const stature = (n: number, metric: boolean) => metric
  ? Math.round(n * 2.54) + ' cm' : Math.floor(Math.round(n*2) / 24) + ' ft ' + Math.round(n*2) % 24 / 2 + ' in';

export function review(a: Answers): [Step, string, string | undefined | null][] {
  const g = a.guided || {}, metric = g.units === 'metric';
  return [
    ['name','First name',g.firstName || 'Add a name'], ['name','Pronouns',g.pronouns ? pronouns[g.pronouns] : 'Optional'],
    ['guide','Guide',guides.find(t=>t[0]===g.avatar)?.[1] || 'Usual assistant'],
    ['engagement','Conversation',featured(g.avatar) ? modeLabels[engagementMode(g)] : undefined],
    ['goal','Focus',a.goal], ['goal','Also here for',g.reasons?.map(id=>reasons[id]).filter(v=>v!==a.goal).join(', ')],
    ['guide','Tone',guides.find(t=>t[0]===g.avatar)?.[2] || a.coachingStyle], ['age','Age',g.age?.toString()],
    ['height','Height',g.heightIn && stature(g.heightIn,metric) || undefined],
    ['activity','Activity',g.activity && activity[g.activity][0]],
    ['weight','Starting weight',g.weightLb && pounds(g.weightLb,metric) || undefined],
    ['direction','Weight goal',g.direction === 'skip' ? undefined : g.direction],
    ['target','Target',g.targetWeightLb && pounds(g.targetWeightLb,metric) || undefined],
    ['days','Check-ins',g.days ? g.days + ' of 7 days' : undefined],
    ['meals','Meals',g.meals?.join(', ')], ['avoid','Avoid',a.foodsToAvoid.join(', ')],
    ['diet','Food style',a.dietaryPreferences.join(', ')], ['ideas','Sample meal',g.mealIdea && ideas[g.mealIdea][0]],
    ['reminder','Check-in time',g.reminder && reminderTimes[g.reminder]], ['notes','Notes',g.notes],
    ['action','First step',g.firstAction && actions[g.firstAction][0]],
  ];
}
export const shelf = ['Tomatoes','Chickpeas','Cucumber','Rice'];
export const ingredients = {bowl:['Cucumber','Chickpeas','Rice'], salad:['Tomatoes','Cucumber'], skillet:['Chickpeas','Tomatoes']};
const additions = {bowl:['Lemon'], salad:['Basil','Lemon'], skillet:['Basil']};
const aliases:Record<string,string[]> = {
  Tomatoes:['tomato','nightshade','nightshades'], Chickpeas:['chickpea','garbanzo','garbanzo beans','legumes'],
  Cucumber:['cucumbers'], Rice:['grains'], Lemon:['lemons','citrus'], Basil:['herbs'],
};
// Only compare known ingredients. This local example cannot verify allergies or portions.
const normalizeFood = (v:string)=>v.trim().toLowerCase();
const labels = (item:string)=>[normalizeFood(item),...aliases[item]];
const knownFoods = new Set([...shelf,'Lemon','Basil'].flatMap(labels).concat(
  ['dairy','gluten','peanuts','tree nuts','eggs','shellfish','fish','soy','red meat']));
export function availableIdeas(items:string[], a:Answers) {
  const avoid = a.foodsToAvoid.map(normalizeFood);
  if(avoid.some(label=>!knownFoods.has(label))) return [];
  const style = a.dietaryPreferences.map(normalizeFood);
  const uncooked = style.includes('raw food');
  const noGrainOrPulse = style.includes('keto');
  const available = (Object.keys(ideas) as (keyof typeof ideas)[]).filter(key=>{
    if ((uncooked || noGrainOrPulse) && key!=='salad') return false;
    return ingredients[key].every(item=>items.includes(item)) &&
      [...ingredients[key],...additions[key]].every(item=>!labels(item).some(label=>avoid.includes(label)));
  });
  if(style.includes('quick to cook')) available.sort((a,b)=>parseInt(ideas[a][2])-parseInt(ideas[b][2]));
  return available;
}
