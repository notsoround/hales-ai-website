export type ThreadSummary = { id: string; title: string; createdAt?: number | string; updatedAt?: number | string };
const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit' });
export function threadLabel(thread: ThreadSummary, index: number) {
  const title = thread.title.trim().replace(/\s+/g, ' ') || 'Conversation';
  const raw = thread.updatedAt ?? thread.createdAt;
  const date = raw === undefined ? NaN : typeof raw === 'number' ? raw * (raw < 1e12 ? 1000 : 1) : Date.parse(raw);
  const when = Number.isFinite(date) ? dateFormat.format(new Date(date)) : `Conversation ${index + 1}`;
  return `${title.length > 52 ? title.slice(0, 50).trimEnd() + '…' : title} · ${when}`;
}
