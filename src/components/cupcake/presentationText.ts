/** Display only: full saved descriptions and Markdown remain untouched. */
export function shortMealTitle(description: string) {
  const first = description.trim().split(/(?:\n|(?<=[.!?])\s)/, 1)[0] || 'Logged meal';
  return first.length <= 64 ? first : first.slice(0, 62).replace(/\s+\S*$/, '') + '…';
}
export function sourceLabel(source: string) {
  const labels: Record<string, string> = { 'account-photo-estimate': 'Saved photo estimate', account_photo_estimate: 'Saved photo estimate', description_estimate: 'Meal description estimate', 'manual-entry': 'Entered by you', food_sheet: 'Historical food log' };
  return labels[source] || source;
}
export function textPreview(markdown: string, limit = 120) {
  const text = markdown.replace(/^\s*#{1,6}\s+/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  return text.length <= limit ? text : text.slice(0, limit).trimEnd() + '…';
}
