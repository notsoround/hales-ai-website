import { quickLogKind, stepTotal, type QuickLogKind } from './quickLogActions';

type Suggestion = { kind: QuickLogKind; text: string };

// Remove only the dictation introduction for classification. A general "note"
// can contain plans or someone else's actions and must not be treated as a log.
const intro = /^(?:(?:hey|hi|ok|okay|cupcake)[,.! ]+)*(?:(?:i'm|i am) (?:just )?(?:recording|making|leaving) a (?:quick )?note[,.! :]+)?(?:i (?:just )?(?:want|wanted) to say (?:that )?)?/;
const unsafe = /\?|\b(?:not|never|no|\w+n't|didnt|dont|wont|havent|should|would|could|might|maybe|if|or|unless|tomorrow|later|plan(?:ning|ned)?|going to|gonna|will|i'll|want(?:ed)? to|need to|wish|thinking about|remind|skipped|goal|target|almost|probably|supposed to|(?:have|had|used|hoped?) to|left|remaining|already (?:logged|saved|recorded)|remove|delete|reconcile|charged?|bought|paid|purchase|receipt|instead|correct|change|update|edit|cancel|undo)\b/;
const logRequest = /\b(?:can|could|would|will) you (?:please )?(?:log|save|record) (?:that|it|this)(?: for me)?[.?!]*$/;
const preface = /^(?:(?:yesterday|today|tonight|last night|this (?:morning|evening|afternoon)|at \d{1,2}(?::\d\d)?(?: ?[ap]\.?m\.?)?|just|also|then)[, ]+)*(?:i(?:'ve| have)? )?(?:(?:just|also|literally|actually) )*/;
const assertion = /^(?:my step|ate|eaten|drank|had|snacked|consumed|did|completed|finished|took|napped|dozed|got|walked|ran|went|worked|jogged|biked|cycled|swam|lifted|exercised|log|record|breakfast|lunch|dinner|snack|nap|steps|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b|^\d/;
const note = /^(?:please )?(?:(?:save|make|take|record|add) (?:a )?(?:quick )?)?note\b[,: ]+\S/;
const words = (s: string) => s.trim().toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');

// Prefer the same classifier used by single notes. Require a first-person report,
// an activity verb, or a short counted item before starting another entry.
function classify(text: string): QuickLogKind | undefined | null {
  const body = words(text).replace(intro, '');
  if (note.test(body)) return 'note';
  const kind = quickLogKind(body);
  if (kind === 'note') return;
  // An activity with an unrecognized subject could belong to someone else.
  // Don't attach it to the preceding row, even when both are the same kind.
  return assertion.test(body.replace(preface, '')) ? kind : null;
}

// Dictation often has no punctuation. Keep decimal points and thousands
// separators intact. Look for a new assertion even with no spoken conjunction.
const boundary = /(?:[.,;!]\s+|\n+|\s+(?=(?:and|also|then|plus)\b|i (?:just |also )?(?:did|ate|drank|had|napped|walked|took|ran|got)\b))(?:(?:and(?: (?:also|then))?|also|then|plus)\s+)?/gi;

export function splitQuickLog(text: string): Suggestion[] {
  if (!text.trim() || text.length > 2000) return [];
  const phrase = words(text).replace(intro, '').replace(logRequest, '');
  if (unsafe.test(phrase)) return [];
  // The single-entry parser can read only the suffix of a punctuated spoken
  // total. Leave that wording for manual entry rather than suggest a partial.
  if (/\bsteps\b/.test(phrase) && /\b(?:thousand|hundred)[,.;!]/.test(phrase)) return [];
  const cuts = Array.from(text.matchAll(boundary), m => ({ start: m.index!, end: m.index! + m[0].length }))
    // "and yesterday I ate" begins at yesterday, not at I.
    .filter((cut, i, all) => !i || !/^(?:yesterday|today|tonight|last night|this (?:morning|evening|afternoon))$/i.test(
      text.slice(all[i - 1].end, cut.start).trim()))
    // Keep "three hundred and ten" together.
    .filter(cut => !/\b(?:thousand|hundred)$/i.test(text.slice(0, cut.start)));
  const rows: Suggestion[] = [];
  let from = 0;
  for (let i = 0; i <= cuts.length; i++) {
    const start = i ? cuts[i - 1].end : 0;
    const end = cuts[i]?.start ?? text.length;
    const kind = classify(text.slice(start, end));
    if (kind === null) return [];
    const last = rows[rows.length - 1];
    if (kind && kind !== last?.kind) {
      // Don't interleave new actions into a quoted note or silently choose
      // between repeated categories (particularly two daily step totals).
      if (last?.kind === 'note' || rows.some(row => row.kind === kind)) return [];
      if (last) from = start;
      rows.push({ kind, text: text.slice(from, end).trim() });
    } else if (last) {
      // Keep "eggs and toast" and repeated descriptions of one meal together.
      last.text = text.slice(from, end).trim();
    }
  }
  if (rows.length < 2 || rows.some(row => classify(row.text) !== row.kind
      || (row.kind === 'steps' && !stepTotal(row.text)))) return [];
  return rows;
}
