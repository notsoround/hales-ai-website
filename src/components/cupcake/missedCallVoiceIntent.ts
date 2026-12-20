export type MissedCallVoiceIntent = { kind: 'review'; count: number | null } | { kind: 'cancel' };

const units = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function spokenCount(text: string): number {
  if (/^[1-9]\d{0,2}$/.test(text)) return Number(text);
  if (text === 'one hundred' || text === 'a hundred') return 100;
  const unit = units.indexOf(text);
  if (unit > 0) return unit;
  const [tensName, unitName, extra] = text.split(/[ -]/);
  const multiple = tens.indexOf(tensName ?? '');
  const remainder = unitName ? units.indexOf(unitName) : 0;
  return multiple >= 2 && remainder >= 0 && remainder <= 9 && !extra ? multiple * 10 + remainder : -1;
}

/** The entire utterance must be a direct command. App controls decide whether anything is saved. */
export function missedCallVoiceIntent(text: string): MissedCallVoiceIntent | null {
  if (text.length > 120) return null;
  const value = text.trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').replace(/[.!]$/, '');
  // Stop an outstanding preview on a retraction. Only the separate app
  // confirmation or verified server receipt can change the stored queue.
  if (/^(?:(?:actually|please|no)[, ]+)*(?:no|wait|stop|hold (?:on|off)|never ?mind|forget (?:it|that)|cancel(?: (?:it|that(?: request)?|the (?:missed call )?review))?)(?:,? please)?[.!?]*$/.test(value)
    || /\b(?:do not|don't|dont|stop) (?:please )?(?:mark|archive|review|do (?:it|that))\b/.test(value)
    || /^(?:actually[, ]+)?(?:leave (?:them|those) (?:alone|unread|unreviewed)|(?:just|only) the (?:last|first|latest|most recent)\b.*)$/.test(value)) {
    return { kind: 'cancel' };
  }
  const prefix = /^(?:can|could|would) you /.exec(value)?.[0];
  const command = prefix ? value.slice(prefix.length).replace(/\?$/, '') : value.replace(/^yes[, ]+/, '');
  const match = /^(?:please )?(archive|mark) ((?:all (?:of )?)?(?:(?:my|the|those) )?(?:[a-z\d-]+ ){0,2})missed call(s?)( reviewed| as reviewed)?( and archive them)?(?:,? please)?$/.exec(command);
  if (!match || (match[1] === 'mark') !== Boolean(match[4]) || (match[1] !== 'mark' && match[5])) return null;
  const qualifier = (match[2] || '').replace(/^all (?:of )?/, '').replace(/^(?:my|the|those) /, '').trim();
  if (!qualifier) return match[3] && (!prefix || match[2]) ? { kind: 'review', count: null } : null;
  const count = spokenCount(qualifier);
  return count > 0 && count <= 100 && (match[3] || count === 1) ? { kind: 'review', count } : null;
}

export function savedMissedCallVoiceIntent(messages: readonly { role: string; message: string }[]): MissedCallVoiceIntent | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const line = messages[index];
    if (line?.role !== 'user') continue;
    const intent = missedCallVoiceIntent(line.message);
    if (intent) return intent;
  }
  return null;
}
