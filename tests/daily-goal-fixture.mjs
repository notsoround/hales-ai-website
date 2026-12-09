// Synthetic account records for browser tests. The production client never imports this file.
export function dailyGoalReply(storage, owner, body) {
  const key = 'synthetic-daily-goal:' + owner + ':' + body.day;
  const current = JSON.parse(storage.getItem(key) || 'null') ?? { day: body.day, revision: 0, commitment: null };
  if (body.action === 'daily_commitment_get') return { status: 200, value: current };
  if (body.expectedRevision !== current.revision) return { status: 409, value: { error: 'daily_commitment_conflict' } };
  const next = { day: body.day, revision: current.revision + 1,
    commitment: body.commitment === null ? null : { ...body.commitment, day: body.day, updatedAt: Date.now() } };
  storage.setItem(key, JSON.stringify(next));
  return { status: 200, value: next };
}
