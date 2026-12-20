import { activity, availableIdeas, pounds, shelf, stature, type Answers, type Guided } from './model.ts';

// This reducer proposes edits to an in-memory draft. It has no save, consent,
// voice transport, or account actions. Only a reviewed draft may leave the UI.
export const interviewFields = [
  'goal', 'diet', 'avoid', 'style', 'age', 'height', 'activity', 'weight',
  'direction', 'target', 'days', 'meals', 'reminder', 'notes',
] as const;
export type InterviewField = typeof interviewFields[number];
type Page = InterviewField | 'review';
export type InterviewState = {
  answers: Answers;
  field: Page;
  completed: InterviewField[];
  skipped: InterviewField[];
  needsReview?: InterviewField[];
  seen: string[];
  last?: InterviewField;
  clarify?: string;
  paused?: boolean;
  returnTo?: Page;
};
export type InterviewTurn = {
  sessionId: string;
  turnId: string;
  field: InterviewField;
  text: string;
  final?: boolean;
};

export const interviewQuestions: Record<InterviewField, string> = {
  goal: 'What’s one thing you want to make easier?',
  diet: 'What food style works for you?',
  avoid: 'Any foods you want me to leave out?',
  style: 'How should I coach you, gentle, direct or practical?',
  age: 'How old are you?',
  height: 'How tall are you, in feet and inches or centimeters?',
  activity: 'How active are you on a typical day?',
  weight: 'What’s your current weight, in pounds or kilos?',
  direction: 'Would you like to lose, maintain or gain weight?',
  target: 'What’s your target weight, in pounds or kilos?',
  days: 'How many days a week would you like to check in?',
  meals: 'Which meals do you want to track?',
  reminder: 'What check-in time works best, morning, midday or evening?',
  notes: 'Anything else you’d like to tell me about your routine?',
};
export const interviewLabels: Record<InterviewField, string> = {
  goal: 'Goal', diet: 'Food style', avoid: 'Foods to avoid', style: 'Coaching style',
  age: 'Age', height: 'Height', activity: 'Daily activity', weight: 'Current weight',
  direction: 'Weight goal', target: 'Target weight', days: 'Check-ins per week',
  meals: 'Meals', reminder: 'Check-in time', notes: 'Routine notes',
};
const options = (...items: string[]) => items.map(label => ({label, text:label}));
export const interviewChoices: Partial<Record<InterviewField, {label:string; text:string}[]>> = {
  goal: options('Log my meals', 'Move more often', 'Sleep better', 'Build a routine'),
  diet: options('Higher protein', 'Balanced', 'Quick to cook', 'No preference'),
  avoid: options('Nothing to avoid', 'Dairy', 'Peanuts', 'Gluten'),
  style: options('Gentle', 'Direct', 'Practical'),
  activity: options('Mostly seated', 'Lightly active', 'On the move', 'Very active'),
  direction: options('Lose', 'Maintain', 'Gain', 'Leave weight out'),
  days: options('1', '2', '3', '4', '5', '6', '7'),
  meals: options('Breakfast', 'Lunch', 'Dinner', 'Snacks', 'All meals and snacks'),
  reminder: options('Morning', 'Midday', 'Evening', 'No reminder'),
  notes: options('I work nights', 'I cook for two', 'I like spicy food'),
};

const title = (text?: string) => text ? text[0].toUpperCase() + text.slice(1) : '';
export function interviewValue(a: Answers, field: InterviewField): string {
  const g = a.guided || {}, metric = g.units === 'metric';
  switch (field) {
    case 'goal': return a.goal || '';
    case 'diet': return a.dietaryPreferences.join(', ');
    case 'avoid': return a.foodsToAvoid.join(', ');
    case 'style': return title(a.coachingStyle || '');
    case 'age': return g.age ? String(g.age) : '';
    case 'height': return g.heightIn ? stature(g.heightIn, metric) : '';
    case 'activity': return g.activity ? activity[g.activity][0] : '';
    case 'weight': return g.weightLb ? pounds(g.weightLb, metric) : '';
    case 'direction': return g.direction === 'skip' ? 'Leave weight out' : title(g.direction);
    case 'target': return g.targetWeightLb ? pounds(g.targetWeightLb, metric) : '';
    case 'days': return g.days ? String(g.days) : '';
    case 'meals': return g.meals?.map(item => title(item)).join(', ') || '';
    case 'reminder': return g.reminder === 'none' ? 'No reminder' : title(g.reminder);
    case 'notes': return g.notes || '';
  }
}

const words = (text:string) => text.toLowerCase().replace(/[’‘′]/g,"'").replace(/[“”″]/g,'"')
  .replace(/[.! ,]+$/g,'').trim();
const fieldHints: Record<InterviewField, RegExp> = {
  goal: /\b(?:main goal|first goal|focus on|make easier|brings you here)\b/,
  diet: /\b(?:food style|dietary preferences?|diet|prefer to eat|like to eat|eating style)\b/,
  avoid: /\b(?:avoid|leave out|steer clear of|skip any foods)\b/,
  style: /\b(?:coach you|coaching style|gentle.+direct.+practical)\b/,
  age: /\b(?:how old|your age)\b/,
  height: /\b(?:how tall|your height|feet and inches|centimeters)\b/,
  activity: /\b(?:how active|activity level|daily activity)\b/,
  weight: /\b(?:current weight|starting weight|do you weigh|weigh right now)\b/,
  direction: /\b(?:lose|maintain|gain)\b.*\b(?:maintain|gain|lose)\b/,
  target: /\b(?:target weight|goal weight|weight target)\b/,
  days: /\b(?:how often|how many days|times a week)\b/,
  meals: /\b(?:which|what)\s+meals\b/,
  reminder: /\b(?:check.in time|what time|reminder|morning.+evening)\b/,
  notes: /\b(?:anything else|other details|more details)\b/,
};

// A caption may include an acknowledgement from the previous turn. Only use
// the final question. An ambiguous assistant cue must never advance the form.
export function interviewQuestionFromText(text: string): InterviewField | undefined {
  // Some transcribers put a period (or a second question mark) before
  // the units. Treat the trailing options as part of the same question.
  const joined = text.replace(/(weight|height|tall)[.?!]\s+(in (?:pounds|kilos|feet|inches|centimeters)\b)/ig, '$1, $2')
    .replace(/(lose|maintain|gentle|direct)[.?!]\s+((?:or )?(?:maintain|gain|direct|practical)\b)/ig, '$1, $2');
  const question = words(joined).replace(/\?$/,'').split(/[.?!]\s+/).pop() || '';
  if (!question || question.length > 500) return;
  const canonical = interviewFields.find(f=>question.endsWith(words(interviewQuestions[f]).slice(0,-1)));
  if (canonical) return canonical;
  // An acknowledgement like "I heard your age" is not a question.
  if (!/\?\s*$/.test(text) && !/^(?:how|what|which|when|would you|do you|any)\b/.test(question)) return;
  const candidates = interviewFields.filter(f=>fieldHints[f].test(question));
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function startInterview(answers: Answers, field: Page='goal', completed: InterviewField[]=[]): InterviewState {
  return { answers, field, completed: [...new Set(completed)], skipped: [], seen: [] };
}

export function editInterview(state: InterviewState, field: InterviewField): InterviewState {
  return { ...state, field, returnTo:state.returnTo ?? state.field, clarify:undefined, paused:false };
}

const digits = ['zero','one','two','three','four','five','six','seven','eight','nine'];
const small = [...digits, 'ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
const tens = ['twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];

// Parse a whole phrase, never the first number in a range or a sentence.
function whole(text:string): number {
  if (/^\d{1,4}$/.test(text)) return Number(text);
  const parts = text.split(' ');
  let result = 0;
  if (parts[0] === 'one' && parts[1] === 'thousand') {
    result = 1000;
    parts.splice(0,2);
  }
  if (digits.indexOf(parts[0])>0 && parts[1]==='hundred') {
    result += digits.indexOf(parts[0])*100;
    parts.splice(0,2);
  }
  if (!parts.length) return result;
  if (result && parts[0]==='and') parts.shift();
  if (parts.length===1 && small.includes(parts[0])) return result+small.indexOf(parts[0]);
  if (!tens.includes(parts[0]) || parts.length>2) return NaN;
  const unit = parts.length===1 ? 0 : digits.indexOf(parts[1]);
  return unit<0 ? NaN : result+10*(2+tens.indexOf(parts[0]))+unit;
}
function quantity(text:string): number {
  const n=text.trim().replace(/([a-z])-([a-z])/g,'$1 $2');
  if (/^\d{1,4}\.\d{1,2}$/.test(n)) return Number(n);
  const parts=n.split(' point ');
  if (parts.length===1) return whole(n);
  if (parts.length!==2 || !parts[1]) return NaN;
  const decimals=parts[1].split(' ').map(d=>digits.indexOf(d));
  if (decimals.length>2 || decimals.includes(-1)) return NaN;
  return whole(parts[0])+Number('0.'+decimals.join(''));
}

type Measure = { value:number; units: Guided['units'] };
function height(text:string): Measure | undefined {
  const value=text.replace(/^(?:(?:my )?height (?:is |of )?|i'm |i am |i stand )/,'').replace(/ tall$/,'');
  const feet=value.match(/^(.+?)\s*(?:feet|foot|ft\.?|'),?\s*(?:and )?(.*)$/);
  if (feet) {
    const ft=quantity(feet[1]), inches=feet[2] ? quantity(feet[2].replace(/\s*(?:inches|inch|in|")$/,'')) : 0;
    if (Number.isInteger(ft) && inches>=0 && inches<12) return { value:ft*12+inches,units:'imperial' };
    return;
  }
  const m=value.match(/^(.+?)\s*(centimet(?:ers?|res?)|cm|met(?:ers?|res?)|m|inches|inch|in|")$/);
  if (!m) return;
  const n=quantity(m[1]);
  if (/^(in|")/.test(m[2])) return {value:n, units:'imperial'};
  return {value:n*(m[2][0]==='m'?100:1)/2.54,units:'metric'};
}
const weightPrefix=/^(?:i(?:'m| am| currently weigh| weigh| want to weigh)|(?:my )?(?:(?:current|target|goal|starting) )?weight(?: is)?|currently|at) /;
function weight(text:string): Measure | undefined {
  const value=text.replace(weightPrefix,'').replace(/[.,]\s+(?=(?:kg|lb|kilo|pound))/,' ');
  const m=value.match(/^(.+?)\s*(kg|kgs|kilos?|kilograms?|lbs?|pounds?)$/);
  if (!m) return;
  const n=quantity(m[1]);
  return m[2][0]==='k' ? {value:n/0.45359237,units:'metric'} : {value:n,units:'imperial'};
}

const none = /^(?:no|none|nothing|nope|nothing to avoid|no restrictions|no preferences?|none at all|no,? thanks)$/;
const ambiguous = /\?|…|\.{3}|\b(?:maybe|perhaps|not sure|i don't know|i guess|sometimes|it depends|can't remember|i think|approximately|roughly|about \d|around \d|between \d)\b/i;
const privateDetails = /\b(?:pass(?:word|code)|credit card|confirmation code|verification code|social security|account number|sign me up|give permission|i consent|change my coach|(?:(?:girl|boy)friend|partner|challenge|playful) (?:mode|experience)|my pronouns)\b|@|(?:\d[\s().+-]*){7}/i;
export function privateInterviewDetails(text:string):boolean {
  return /[\p{C}]/u.test(text) || privateDetails.test(text.replace(/\s+/g,' '));
}
// A unitless weight is never an answer. Keep only a single, clear number
// in this call until an explicit unit arrives, never a range or raw speech.
export function pendingWeightNumber(text:string, field:'weight'|'target'): number | undefined {
  if(text.length>100 || privateInterviewDetails(text) || ambiguous.test(text))return;
  // A unit button or voice follow-up must never move the other measurement into this one.
  const phrase=words(text);
  if(field==='weight' ? /\b(?:goal|target|want to)\b/.test(phrase) :
    /\b(?:current|currently|starting|i weigh)\b/.test(phrase))return;
  const number=quantity(phrase.replace(weightPrefix,''));
  if(number>0 && number<=1500)return number;
}
const dietAliases = new Map([
  ['high protein','Higher protein'], ['higher protein','Higher protein'], ['high-protein','Higher protein'],
  ['quick meals','Quick to cook'], ['quick to cook','Quick to cook'], ['raw','Raw food'],
  ['keto','Keto'], ['mediterranean','Mediterranean'], ['plant forward','Plant-forward'],
  ['intermittent fasting','Intermittent fasting'], ['vegan','Vegan'], ['vegetarian','Vegetarian'],
]);
function foodList(text:string, avoid:boolean): string[] | undefined {
  // A hesitation is never a food. Remove spoken list separators before
  // splitting, without dropping negations or qualifying exceptions.
  text=text.replace(/\b(?:u+h+|u+m+|erm+|let['’]s see)\b[,.]?/gi,' ')
    .replace(/\s+/g,' ').trim().replace(/^(?:well[, ]+)?probably[, ]+/i,'')
    .replace(/\band\s*,\s*/gi,'and ').replace(/,\s*,/g,',').trim();
  if (!text || /(?:[,;&]|\band)\s*$/i.test(text)) return;
  if (none.test(words(text)) || (!avoid && /^(?:anything|i'm flexible|i am flexible)$/.test(words(text)))) return [];
  const list=text.replace(/[’‘]/g,"'").replace(/[.!]+$/,'').replace(/,? please$/i,'')
    .replace(avoid ? /^(?:(?:please )?(?:i |i'm |i am )?(?:avoid|avoiding|skip|allergic to|can't have|don't eat|leave out)|no|just) /i
      : /^(?:i(?:'m| am| like| eat| prefer| follow)|mostly|just) /i,'');
  // Never turn "some nuts", "anything but milk", or a question into a
  // definitive exclusion. Preserve specific user wording for review.
  if (/\b(?:or|but|except|anything|everything|some|not|actually|instead|i meant|i'm flexible|i (?:am flexible|can eat|don't mind|like))\b/i.test(list)
      || (avoid && /^(?:allergies|allergy|foods|fine|all good|restrictions|preferences|nothing else)$/i.test(list))
      || /^(?:yes|yeah|sure|mostly|ok(?:ay)?|nuts|some nuts|no|none|skip|nothing)$/i.test(list)) return;
  const items=list.split(/\s*(?:[,;]|&)\s*(?:and\s+)?|\s+and\s+/i).map(v=>v.trim());
  const chosen=new Map<string,string>();
  for (let item of items) {
    if (avoid) item=item.replace(/^no /i,'').replace(/ (?:only|for me)$/i,'');
    if (!item || item.length>80 || !/\p{L}/u.test(item) || none.test(words(item)) ||
        /^(?:nuts|some nuts|a few|yes|wait)$/i.test(item)) return;
    const answer=(!avoid && dietAliases.get(words(item))) || title(item);
    if (!chosen.has(answer.toLowerCase())) chosen.set(answer.toLowerCase(),answer);
  }
  if (chosen.size && chosen.size<=12) return [...chosen.values()];
}

const incompatible = (g:Guided) => {
  if (g.targetWeightLb===undefined) return false;
  if (!g.weightLb || !['gain','lose'].includes(g.direction || '')) return true;
  if (pounds(g.targetWeightLb,g.units==='metric')===pounds(g.weightLb,g.units==='metric')) return true;
  return g.direction==='lose' ? g.targetWeightLb>=g.weightLb : g.targetWeightLb<=g.weightLb;
};
const mealNames = ['breakfast','lunch','dinner','snack'] as const;
type Meal = typeof mealNames[number];
const validMeal = (s:string): s is Meal=>mealNames.some(m=>m===s);

function parse(a:Answers, field:InterviewField, raw:string): Answers | string {
  const text=words(raw).replace(/,? please$/,'');
  const g={...a.guided};
  const guided=(patch:Partial<Guided>)=>({...a,guided:{...g,...patch}});
  const help='Try a shorter answer, or skip this question.';
  if (privateInterviewDetails(raw))
    return 'Keep private details and permissions out of setup. Try a different answer.';
  if (/^(?:uh|um|hmm|ok|okay|yes|sure|yeah|yep|nah|what|repeat|say that again|repeat (?:that|the question))$/.test(text)
      || (field!=='notes' && ambiguous.test(raw.replace(/’/g,"'"))))
    return field==='avoid'?'Which foods exactly? I’ll wait for you to confirm.':help;
  switch(field) {
    case 'goal': case 'notes':
      if (raw.length>(field==='goal'?300:500) || !/[\p{L}\p{N}]/u.test(raw)) return help;
      return field==='goal' ? {...a,goal:raw} : guided({notes:raw});
    case 'diet': case 'avoid': {
      const foods=foodList(raw,field==='avoid');
      if (!foods) return field==='avoid'?'Which foods exactly? Name them one by one, or skip.':'Try a food style or a short list, or skip.';
      const next={...a,[field==='avoid'?'foodsToAvoid':'dietaryPreferences']:foods};
      if (g.mealIdea && !availableIdeas(shelf,next).includes(g.mealIdea)) {
        delete g.mealIdea;
        next.guided=g;
      }
      return next;
    }
    case 'style': {
      // A style choice may be the first part of a longer reply. Only
      // match an explicit positive choice, never infer a tone selection.
      const simple=text.replace(/\b(?:uh+|um+|you know)\b,?/g,' ').replace(/\s+/g,' ').trim()
        .replace(/^(?:coach me|i like it) (?:like |to be )?(?:really |real |very )?/,'')
        .replace(/^(direct|gentle|practical),? (?:and |but )(?:also )?(?:very |a little )?(?:playful|funny|fun)\b(?:[,.].*)?$/,(_,tone:string)=>
          /\b(?:not|instead|actually|rather|or|except|prefer)\b/.test(text) || (text.match(/\b(?:direct|practical|gentle)\b/g)||[]).length!==1 ? text : tone);
      const style=simple.replace(/^(?:i prefer|i want|let's do|i'd like|be|keep it|please be) (?:a )?/,'').replace(/(?: coaching(?: style)?| please| with me| coach)$/,'');
      if (/^(?:gentle|kind|soft|supportive)$/.test(style)) return {...a,coachingStyle:'gentle'};
      if (/^(?:direct|tough love|straight talk|blunt|firm)$/.test(style)) return {...a,coachingStyle:'direct'};
      if (/^(?:practical|pragmatic|actionable)$/.test(style)) return {...a,coachingStyle:'practical'};
      return 'Choose gentle, direct or practical.';
    }
    case 'age': {
      const age=quantity(text.replace(/^(?:i'm |i am |my age is )/,'').replace(/ (?:years?(?: old)?|yrs?|year-old)$/,''));
      return Number.isInteger(age) && age>=18 && age<=120 ? guided({age}) : 'Adult setup accepts ages 18 to 120 in whole years.';
    }
    case 'height': {
      const h=height(text);
      if (!h || !(h.value>=24 && h.value<=108)) return 'Include units, like 5 ft 11 in or 180 cm.';
      return guided({heightIn:+h.value.toFixed(2),units:h.units});
    }
    case 'activity': {
      const day=text.replace(/^(?:i'm usually |i am usually |i'm |i am |i work )/,'');
      if (/^(?:mostly seated|seated|sedentary|at (?:a |my )?desk|desk(?: job)?|mostly sitting)$/.test(day)) return guided({activity:'desk'});
      if (/^(?:light|lightly active|a little active|short walks)$/.test(day)) return guided({activity:'light'});
      if (/^(?:moderate|moderately|moderately active|on the move|on my feet|often walking)$/.test(day)) return guided({activity:'moderate'});
      if (/^(?:high|very active|physical work|extremely active|highly active)$/.test(day)) return guided({activity:'high'});
      return 'Try mostly seated, lightly active, on the move or very active.';
    }
    case 'weight': case 'target': {
      const w=weight(text);
      if (!w || !(w.value>=30 && w.value<=1500)) return 'Include units, like 165 lb or 75 kg.';
      const n=+w.value.toFixed(2);
      g.units=w.units;
      if (field==='target') {
        if (!g.weightLb || (g.direction!=='gain' && g.direction!=='lose'))
          return 'Choose a starting weight and a goal first.';
        g.targetWeightLb=n;
        if (incompatible(g)) return 'Choose a target '+(g.direction==='lose'?'below':'above')+' your starting weight or change your goal.';
      } else {
        g.weightLb=n;
        if (g.direction==='skip') delete g.direction;
        if (incompatible(g)) delete g.targetWeightLb;
      }
      return {...a,guided:g};
    }
    case 'direction': {
      const choice=text.replace(/\. weight$/, ' weight').replace(/^(?:i want to |i'd like to |i would like to |i'm trying to |i want )/,'');
      if (/^(?:leave (?:my )?weight out|remove (?:my )?weight|skip weight)$/.test(choice)) {
        delete g.weightLb;
        g.direction='skip';
      } else if (/^(?:lose(?: weight)?|weight loss|loss)$/.test(choice)) g.direction='lose';
      else if (/^(?:gain(?: weight)?|weight gain)$/.test(choice)) g.direction='gain';
      else if (/^(?:maintain(?: (?:my )?weight)?|stay the same|keep it steady)$/.test(choice)) g.direction='maintain';
      else return 'Choose lose, maintain, gain or leave weight out.';
      if (incompatible(g)) delete g.targetWeightLb;
      return {...a,guided:g};
    }
    case 'days': {
      const value=text.replace(/^(?:i'd like to check in |i want to check in )/,'').replace(/(?: (?:days?|times?))?(?: (?:per |a |each )?week| weekly)?$/,'');
      const days=/^(?:daily|every day|everyday)$/.test(text)?7:value==='weekdays'?5:
        value==='once'?1:value==='twice'?2:quantity(value);
      return Number.isInteger(days)&&days>=1&&days<=7 ? guided({days}) : 'Choose one to seven days.';
    }
    case 'meals': {
      const list=text.replace(/^(?:i want to track |just |only )/,'').replace(/ only$/,'');
      if (list==='all meals and snacks') return guided({meals:[...mealNames]});
      const meals=list.split(/\s*(?:[,;]|&)\s*(?:and\s+)?|\s+and\s+/).map(v=>v.trim().replace(/^snacks$/,'snack'));
      if (meals.every(validMeal)) return guided({meals:[...new Set(meals)]});
      return 'Choose breakfast, lunch, dinner or snacks. You can pick several.';
    }
    case 'reminder': {
      const time=text.replace(/^(?:in the |at )/,'').replace(/^(morning|evening|reminder|no reminder)s$/,'$1');
      if (['morning','evening','midday'].includes(time)) return guided({reminder:time as Guided['reminder']});
      if (time==='noon') return guided({reminder:'midday'});
      if (/^(?:none|no|no reminder|no,? thanks|never)$/.test(time)) return guided({reminder:'none'});
      return 'Choose morning, midday, evening or no reminder.';
    }
  }
}

// A list can be split at a pause even when the first caption ends in a period.
// Only extend a confirmed nonempty list with an explicit additive phrase.
export function appendInterviewFood(s:InterviewState,field:'diet'|'avoid',text:string):InterviewState|undefined {
  const key=field==='diet'?'dietaryPreferences':'foodsToAvoid';
  const prior=s.answers[key];
  if(!prior.length || text.length>100)return;
  const addition=text.trim().match(/^(?:and(?: also)?|also|plus)\s+([\p{L} -]+)[.!]?$/iu)?.[1];
  if(!addition || interviewControlWord(addition) ||
    /\b(?:no|none|skip|pass|stop|pause|wait|next|done|finish|review|cancel|i|me|my|you|your|change|update|correct|please|thanks|yes|okay|actually|instead)\b/i.test(addition))return;
  const parsed=parse(s.answers,field,addition);
  if(typeof parsed==='string'||!parsed[key].length)return;
  const names=new Map(prior.map(item=>[item.toLowerCase(),item]));
  for(const item of parsed[key])if(!names.has(item.toLowerCase()))names.set(item.toLowerCase(),item);
  if(names.size<=12)return {...s,answers:{...parsed,[key]:[...names.values()]}};
}

// Corrections can replace one named field or the immediately previous answer.
// A correction must never be interpreted as the next (unrelated) value.
const names: Record<string, InterviewField> = {
  goal:'goal', diet:'diet', 'food style':'diet', 'foods to avoid':'avoid',
  'coaching style':'style', age:'age', height:'height', activity:'activity',
  weight:'weight', 'current weight':'weight', 'target weight':'target', 'goal weight':'target',
  'weight goal':'direction', days:'days', meals:'meals', reminder:'reminder', notes:'notes',
};
function correction(s:InterviewState, raw:string, current:InterviewField) {
  const change = raw.match(/^(?:(?:actually|wait|sorry|no|correction)[,.:]?\s+)?(?:change |correct |update )?(?:my )?([a-z ]+?) (?:to|is|should be) (.+)$/i);
  if (change && Object.hasOwnProperty.call(names,change[1].toLowerCase())) {
    const field=names[change[1].toLowerCase()];
    // Allow an explicit previous answer to change. Keep a later field's
    // answer out of the active one rather than guessing what it belongs to.
    if (field===current||s.completed.includes(field)) return { field, value:change[2] };
    return;
  }
  const earlier=raw.match(/^(?:(?:no|actually)[,. ]+)?(?:i meant|make that|change that to|correction[:,]?) (.+)$/i);
  if (earlier) return {field:!s.clarify && !s.returnTo && s.last ? s.last : current,value:earlier[1]};
  // "Actually, keto" may be a reply to the current food question. Never
  // overwrite an unrelated earlier field on "actually" alone.
  if (/^actually[,.]? /i.test(raw) && s.last && !s.returnTo && !s.clarify) {
    const value=raw.replace(/^actually[,.]? /i,'');
    if ((s.last==='height' && height(words(value))) ||
        ((s.last==='weight' || s.last==='target') && weight(words(value)))) return {field:s.last,value};
  }
  raw=raw.replace(/^actually[,.]? /i,'');
  const parts=raw.split(/[,; ]+(?:no[,]? i meant|i meant|actually|make that|scratch that[,])\s+/i);
  return {field:current,value:parts[parts.length-1]};
}

function applicable(field:Page, a:Answers) {
  const g=a.guided;
  if (field==='direction') return !!g?.weightLb;
  if (field==='target') return !!g?.weightLb && (g.direction==='lose'||g.direction==='gain');
  return true;
}

export function interviewControlWord(text:string): 'pause'|'review'|undefined {
  const command=words(text).replace(/^please[,]? /,'').replace(/,? please$/,'');
  if (/^(?:done|finish|finish up|that's (?:it|all)|i'm done|i am done|review|review (?:my )?answers|end (?:the )?interview|skip the rest)$/.test(command))
    return 'review';
  if (/^(?:hold on|wait|take a break|let's pause|(?:pause|stop|cancel)(?: (?:the |this )?(?:interview|recording|call|listening|now|here))?|turn (?:the )?(?:mic|microphone) off|turn off (?:the )?(?:mic|microphone))$/.test(command))
    return 'pause';
}

export function answerInterview(s:InterviewState, turn:InterviewTurn): InterviewState {
  if (s.field==='review'||s.paused||turn.field!==s.field||turn.final===false||
      !turn.sessionId?.trim()||!turn.turnId?.trim()||!turn.text?.trim()) return s;
  // Text is not a turn ID. “No” can legitimately answer consecutive questions.
  const id=JSON.stringify([turn.sessionId,turn.turnId]);
  if (s.seen.includes(id)) return s;
  const next:InterviewState={...s,seen:[...s.seen,id],clarify:undefined};
  if (turn.text.length>1000) return {...next,clarify:'Try a shorter answer.'};
  const raw=turn.text.trim().replace(/\s+/g,' ');
  const control=interviewControlWord(raw);
  if (control==='review') return {...next,field:'review',returnTo:undefined};
  if (control==='pause') return {...next,paused:true};
  const command=words(raw).replace(/^please,? /,'').replace(/,? please$/,'');
  const skip=/^(?:skip(?: (?:it|this|that|this one|that one))?|pass|next(?: question)?|prefer not to (?:say|answer)|rather not say)$/.test(command)
    || (/^(?:no|nope|none|no thanks|nothing|no preference)$/.test(command) && !['diet','avoid','reminder'].includes(s.field));
  const proposed=skip ? {field:s.field,value:raw} : correction(s,raw,s.field);
  if (!proposed) return {...next,clarify:'Let’s finish this question first, or say skip.'};
  const {field,value}=proposed;
  const answers=skip ? s.answers : parse(s.answers,field,value);
  if (typeof answers==='string') return {...next,field,returnTo:field!==s.field?s.field:s.returnTo,clarify:answers};

  const skipped=skip && !s.completed.includes(field) ? [...s.skipped,field] :
    skip ? s.skipped : s.skipped.filter(f=>f!==field);
  const completed=s.completed.includes(field) ? s.completed : [...s.completed,field];
  const index=interviewFields.indexOf(field);
  const following=skip && field==='weight' ? 'days' :
    interviewFields.slice(index+1).find(f=>!completed.includes(f)&&applicable(f,answers)) ?? 'review';
  const destination=field!==s.field?s.field:s.returnTo;
  return {...next,answers,completed,skipped,needsReview:s.needsReview?.filter(f=>f!==field),last:field,returnTo:undefined,
    field:destination && destination!==field && applicable(destination,answers) ? destination : following};
}
