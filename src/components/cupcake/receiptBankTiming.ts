import type { Coverage, Receipt } from './receiptMatching';

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
});
const importFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function stamp(value?: string | null) {
  // Date-only bank rows do not prove the time of a sync.
  if (!value || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)) return NaN;
  return Date.parse(value);
}

/** checkedAt comes from the saved bank import, never the time this screen opened. */
export function receiptBankTiming(receipt: Pick<Receipt, 'date' | 'createdAt'>, coverage?: Coverage | null) {
  const imported = stamp(coverage?.checkedAt);
  const uploaded = stamp(receipt.createdAt);
  // Use the server's search time to avoid disagreements with the user's clock.
  const evaluated = coverage?.evaluatedAt == null ? Date.now() : stamp(coverage.evaluatedAt);
  const valid = Number.isFinite(imported) && Number.isFinite(evaluated) && imported <= evaluated;
  const stale = valid && evaluated - imported > 86_400_000;
  const newest = coverage?.newestPurchaseDate;
  const newestLabel = newest && /^\d{4}-\d{2}-\d{2}$/.test(newest)
    ? ' · Newest purchase in this search · ' + newest : '';
  const day = receipt.date && /^\d{4}-\d{2}-\d{2}$/.test(receipt.date) ? receipt.date : '';
  const importDay = valid ? dayFormat.format(imported) : '';
  // An older receipt can be uploaded today. Its printed day takes precedence.
  const older = valid && (day && day > importDay || (!day || day === importDay) && imported < uploaded);
  const partial = coverage?.complete !== true;
  return {
    older,
    stamp: (valid ? 'Last bank import · ' + importFormat.format(imported) : 'Bank import time unavailable') + newestLabel,
    heading: older ? 'The charge may still be on its way'
      : stale ? 'Bank history is out of date'
      : partial || !valid ? 'Bank history may be incomplete' : 'No matching purchase found',
    detail: older ? (day && day > importDay ? 'Your bank data predates this receipt.' : 'Your last bank import was before this receipt was saved.')
        + ' This charge may appear after the next bank update.'
      : stale ? 'The last bank import was over 24 hours ago. Check again after the next update.'
      : partial || !valid ? 'Only saved purchases were checked. A new or pending charge may still appear.'
      : 'No match in the imported purchases. Search manually or check again after the charge posts.',
  };
}
